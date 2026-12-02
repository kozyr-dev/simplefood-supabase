import type { SupabaseClient } from "@supabase/supabase-js";
import * as Yup from "yup";
import type { PlacedOrder } from "@/entities/Order";
import type { FieldError } from "@/shared/api";
import type { Database } from "@/shared/api/database.types";
import { clientIp, jsonData, jsonError, readJson, validationDetails } from "@/shared/lib/http";
import type { Mailer } from "@/shared/lib/mail";
import type { VerifyCaptcha } from "@/shared/lib/turnstile/verify";
import { emailField, nameField, phoneField } from "@/shared/lib/validation";
import { orderConfirmation, orderShopNotification } from "./orderEmails";

/*
 * POST /api/orders (S6, S7): the one way to place an order. place_order is
 * executable by service_role only, so the rate limit can't be bypassed
 * through PostgREST. In order: Turnstile, the session, the rate limit, the
 * fields, the RPC (prices from the database), then the emails, after the
 * response.
 */

export interface PlaceOrderDeps {
  verifyCaptcha: VerifyCaptcha;
  /** The signed-in user's id from the verified session (getClaims), or null. */
  userId: () => Promise<string | null>;
  /** The secret key's client. */
  admin: () => SupabaseClient<Database>;
  mailer: () => Mailer;
  /** next/server's after(): runs once the response is sent. */
  after: (task: () => Promise<void>) => void;
}

/** Orders per hour, per account or (guests) per IP: Nest's numbers (S16). */
export const ORDER_LIMIT = 10;

const MAX = (n: number) => `Не більше ${n} символів`;

const schema = Yup.object({
  items: Yup.array()
    .of(
      Yup.object({
        productId: Yup.string().required(),
        quantity: Yup.number().integer().min(1).max(99).required(),
      }).noUnknown(),
    )
    .min(1)
    .max(50)
    .required(),
  name: nameField(),
  email: emailField(),
  phone: phoneField().required(),
  shippingMethod: Yup.mixed<"delivery" | "pickup">().oneOf(["delivery", "pickup"]).required(),
  address: Yup.string()
    .trim()
    .max(500, MAX(500))
    .when("shippingMethod", { is: "delivery", then: (s) => s.required() }),
  comments: Yup.string().trim().max(1000, MAX(1000)),
});

type OrderInput = Yup.InferType<typeof schema>;

/** place_order's errors (message = the code, phase 4) as responses. */
function rpcError(error: { message: string; code?: string; details?: string | null }): Response {
  switch (error.message) {
    case "PRODUCTS_UNAVAILABLE": {
      let lines: FieldError[] = [];
      try {
        lines = JSON.parse(error.details ?? "[]") as FieldError[];
      } catch {
        // Keep the 409 even if the detail can't be read.
      }
      return jsonError(409, "PRODUCTS_UNAVAILABLE", "Some products are not available", lines);
    }
    case "INVALID_ITEMS":
    case "ORDER_TOO_LARGE":
      return jsonError(400, error.message, error.details ?? "Invalid order");
    case "ACCOUNT_INACTIVE":
      return jsonError(401, "ACCOUNT_INACTIVE", "The account can't place orders");
  }
  if (error.code === "23514") return jsonError(400, "BAD_REQUEST", "Invalid order");
  // Never the database's message: log the code only.
  console.error(`[orders] place_order failed: ${error.code ?? "unknown"}`);
  return jsonError(500, "INTERNAL_SERVER_ERROR", "The order could not be placed");
}

export async function handlePlaceOrder(request: Request, deps: PlaceOrderDeps): Promise<Response> {
  const body = await readJson(request);
  if (!body || typeof body !== "object") return jsonError(400, "BAD_REQUEST", "Invalid request body");
  const { captchaToken, asUser, ...fields } = body as Record<string, unknown>;
  const ip = clientIp(request);

  if (!(await deps.verifyCaptcha(captchaToken, ip))) {
    return jsonError(400, "CAPTCHA_FAILED", "The captcha check failed");
  }

  // Never a silent guest order from someone who believes they're signed in
  // (Nest): their session ended in between, so they sign in again.
  const userId = await deps.userId();
  if (asUser === true && !userId) return jsonError(401, "UNAUTHORIZED", "The session has ended");

  const admin = deps.admin();
  const key = userId ? `order:user:${userId}` : `order:ip:${ip}`;
  const limit = await admin.rpc("hit_rate_limit", { p_key: key, p_max: ORDER_LIMIT, p_window: "1 hour" });
  if (limit.error) {
    console.error(`[orders] hit_rate_limit failed: ${limit.error.code ?? "unknown"}`);
    return jsonError(500, "INTERNAL_SERVER_ERROR", "The order could not be placed");
  }
  if (limit.data !== true) return jsonError(429, "TOO_MANY_REQUESTS", "Too many orders; try again later");

  let input: OrderInput;
  try {
    input = await schema.validate(fields, { abortEarly: false, stripUnknown: false });
  } catch (error) {
    if (error instanceof Yup.ValidationError)
      return jsonError(400, "BAD_REQUEST", "Validation failed", validationDetails(error));
    throw error;
  }

  const delivery = input.shippingMethod === "delivery";
  const { data, error } = await admin.rpc("place_order", {
    p_items: input.items,
    p_name: input.name,
    p_email: input.email,
    p_phone: input.phone,
    p_shipping_method: input.shippingMethod,
    ...(delivery && input.address ? { p_address: input.address } : {}),
    ...(input.comments ? { p_comments: input.comments } : {}),
    ...(userId ? { p_user_id: userId } : {}),
  });
  if (error) return rpcError(error);

  const order = data as unknown as PlacedOrder;
  deps.after(async () => {
    const mailer = deps.mailer();
    await mailer.notifyShop("order-shop", orderShopNotification(order, { registered: Boolean(userId) }), order.email);
    await mailer.mailCustomer("order-customer", order.email, orderConfirmation(order));
  });
  return jsonData(201, order);
}

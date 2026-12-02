import type { CreateOrder, PlacedOrder } from "@/entities/Order";
import { postJson, type DataResponse } from "@/shared/api";

export interface PlaceOrderRequest extends CreateOrder {
  captchaToken: string;
  /**
   * The customer believes they're signed in: if their session has ended,
   * the server answers 401 instead of placing a guest's order.
   */
  asUser: boolean;
}

export const checkoutFormApi = {
  /**
   * Places the order through the site's /api/orders, which prices it from
   * the database and links it to the account when there's a session.
   * Throws ApiError: 409 PRODUCTS_UNAVAILABLE names the bad lines.
   */
  placeOrder: async (order: PlaceOrderRequest): Promise<PlacedOrder> =>
    (await postJson<DataResponse<PlacedOrder>>("/api/orders", order)).data,
};

import "server-only";
import type { FieldError } from "@/shared/api";

/*
 * Helpers for the site's route handlers. Errors keep the Nest API's shape
 * (S7), `{error: {status, code, message, details?}}`, which errorFromResponse
 * in shared/api reads.
 */

const NO_STORE = { "Cache-Control": "no-store" };

export function jsonError(status: number, code: string, message: string, details?: FieldError[]): Response {
  return Response.json(
    { error: { status, code, message, ...(details && { details }) } },
    { status, headers: NO_STORE },
  );
}

export function jsonData<T>(status: number, data: T): Response {
  return Response.json({ data }, { status, headers: NO_STORE });
}

export function noContent(): Response {
  return new Response(null, { status: 204, headers: NO_STORE });
}

/**
 * The visitor's IP, for per-IP rate limits. On Vercel the platform sets
 * these headers (it overwrites X-Forwarded-For, so clients can't spoof it).
 * Locally neither is there: every guest shares one key.
 */
export function clientIp(request: Request): string {
  const vercel = request.headers.get("x-vercel-forwarded-for");
  const forwarded = request.headers.get("x-forwarded-for");
  return (vercel ?? forwarded)?.split(",")[0]?.trim() || "local";
}

/** The JSON body, or undefined when it isn't JSON. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

/** yup's errors as `details`, one entry per field (`items.0.quantity`, `address`). */
export function validationDetails(error: {
  path?: string;
  message: string;
  inner: { path?: string; message: string }[];
}): FieldError[] {
  const byField = new Map<string, string[]>();
  for (const inner of error.inner.length ? error.inner : [error]) {
    const field = (inner.path ?? "").replace(/\[(\d+)\]/g, ".$1");
    byField.set(field, [...(byField.get(field) ?? []), inner.message]);
  }
  return [...byField].map(([field, messages]) => ({ field, messages }));
}

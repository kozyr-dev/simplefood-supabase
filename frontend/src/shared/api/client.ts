/*
 * Errors in one shape for the whole site. The site's own route handlers
 * (/api/orders, /api/contact) answer `{error: {status, code, message,
 * details?}}`, as the Nest API did (S7); Supabase's errors are converted to
 * the same ApiError (supabaseErrors.ts), so forms handle both alike.
 */

/** A field a request was refused for, as `details` lists it (`items.2.productId`). */
export interface FieldError {
  field: string;
  messages: string[];
}

/** The error envelope: `{error: {status, code, message, details?}}`. */
interface ErrorBody {
  error?: {
    status?: number;
    code?: string;
    message?: string;
    details?: FieldError[];
  };
}

/**
 * A failed call. `status` 0: the server couldn't be reached. `code` is
 * the route's (`PRODUCTS_UNAVAILABLE`, `TOO_MANY_REQUESTS`...) or Supabase's
 * (`invalid_credentials`, `user_banned`...); see errors.ts for what to show.
 */
export class ApiError extends Error {
  override name = "ApiError";

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: FieldError[] = [],
    /** Seconds to wait, from a 429's Retry-After. */
    readonly retryAfter: number | null = null,
  ) {
    super(message);
  }
}

/** The ApiError for a response that isn't ok, from its error envelope. */
export async function errorFromResponse(response: Response): Promise<ApiError> {
  let body: ErrorBody = {};
  try {
    body = (await response.json()) as ErrorBody;
  } catch {
    // Not JSON (a proxy's error page): the status says enough.
  }
  const retryAfter = Number(response.headers.get("Retry-After"));
  return new ApiError(
    response.status,
    body.error?.code ?? `HTTP_${response.status}`,
    body.error?.message ?? response.statusText,
    body.error?.details ?? [],
    Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
  );
}

/**
 * POSTs JSON to one of the site's own route handlers. The parsed body (or
 * undefined for a 204); ApiError otherwise, status 0 when offline.
 */
export async function postJson<T>(path: string, body: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new ApiError(0, "NETWORK_ERROR", (error as Error).message);
  }
  if (!response.ok) throw await errorFromResponse(response);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

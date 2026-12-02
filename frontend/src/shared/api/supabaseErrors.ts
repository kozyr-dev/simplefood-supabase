import { ApiError } from "./client";

/** What Supabase's auth and data errors have in common. */
interface SupabaseErrorLike {
  message?: string;
  code?: string;
  status?: number;
  name?: string;
}

/** The fields of profiles' checks, by constraint name (for a 23514). */
const CONSTRAINT_FIELDS: Record<string, string> = {
  CHK_profiles_phone: "phone",
  CHK_profiles_name: "name",
};

/**
 * A Supabase error (AuthError from supabase.auth, PostgrestError from a
 * query) as an ApiError, so forms show it with errorMessage()/fieldErrors():
 * - auth errors keep their code (`invalid_credentials`, `same_password`...);
 * - a failed check names its field in `details` (status 400);
 * - a network failure is NETWORK_ERROR, status 0.
 */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const { message = "", code, status, name } = (error ?? {}) as SupabaseErrorLike;

  if (name === "AuthRetryableFetchError" || /fetch failed|failed to fetch|network/i.test(message)) {
    return new ApiError(0, "NETWORK_ERROR", message);
  }
  if (code === "23514") {
    const constraint = Object.keys(CONSTRAINT_FIELDS).find((key) => message.includes(key));
    const details = constraint ? [{ field: CONSTRAINT_FIELDS[constraint], messages: [message] }] : [];
    return new ApiError(400, "CHECK_VIOLATION", message, details);
  }
  return new ApiError(status ?? (code === "over_request_rate_limit" ? 429 : 400), code ?? "UNKNOWN", message);
}

/** Throws the error as an ApiError when there is one. */
export function throwIfError(error: unknown): void {
  if (error) throw toApiError(error);
}

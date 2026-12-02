import { ApiError } from "./client";
import { throwIfError, toApiError } from "./supabaseErrors";

describe("toApiError", () => {
  it("keeps an auth error's code and status", () => {
    expect(
      toApiError({ name: "AuthApiError", status: 400, code: "current_password_invalid", message: "x" }),
    ).toMatchObject({
      status: 400,
      code: "current_password_invalid",
    });
  });

  it("names the field of a failed profiles check (23514)", () => {
    const error = toApiError({
      code: "23514",
      message: 'new row for relation "profiles" violates check constraint "CHK_profiles_phone"',
    });

    expect(error).toMatchObject({ status: 400, code: "CHECK_VIOLATION" });
    expect(error.details.map((d) => d.field)).toEqual(["phone"]);
  });

  it("turns network failures into NETWORK_ERROR, status 0", () => {
    expect(toApiError({ name: "AuthRetryableFetchError", status: 0, message: "Failed to fetch" })).toMatchObject({
      status: 0,
      code: "NETWORK_ERROR",
    });
    expect(toApiError({ message: "TypeError: fetch failed", code: "" })).toMatchObject({ code: "NETWORK_ERROR" });
  });

  it("passes an ApiError through", () => {
    const error = new ApiError(404, "NOT_FOUND", "x");
    expect(toApiError(error)).toBe(error);
  });

  it("counts Supabase's request limit as a 429", () => {
    expect(toApiError({ code: "over_request_rate_limit", message: "x" }).status).toBe(429);
  });
});

describe("throwIfError", () => {
  it("does nothing without an error, throws an ApiError with one", () => {
    expect(() => throwIfError(null)).not.toThrow();
    expect(() => throwIfError({ code: "user_banned", status: 400, message: "x" })).toThrow(ApiError);
  });
});

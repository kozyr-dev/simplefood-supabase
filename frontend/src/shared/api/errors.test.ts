import { ApiError } from "./client";
import { errorMessage, fieldErrors } from "./errors";

describe("errorMessage", () => {
  it.each([
    ["invalid_credentials", "Невірна пошта або пароль."],
    ["user_banned", "Цей обліковий запис заблоковано. Зв’яжіться з нами."],
    ["user_already_exists", "Обліковий запис з цією поштою вже існує."],
    ["current_password_invalid", "Поточний пароль невірний."],
    ["same_password", "Новий пароль збігається з поточним."],
    ["email_not_confirmed", "Спершу підтвердьте пошту: посилання в листі, який ми надіслали."],
    ["captcha_failed", "Перевірка «я не робот» не пройшла. Спробуйте ще раз."],
    ["CAPTCHA_FAILED", "Перевірка «я не робот» не пройшла. Спробуйте ще раз."],
    ["PRODUCTS_UNAVAILABLE", "Деякі страви зараз недоступні."],
    ["NETWORK_ERROR", "Немає зв’язку з сервером. Перевірте інтернет і спробуйте ще раз."],
  ])("explains %s", (code, message) => {
    expect(errorMessage(new ApiError(400, code, "x"))).toBe(message);
  });

  it("explains the built-in mailer's limits (S15 addendum), even as a 429", () => {
    expect(errorMessage(new ApiError(429, "over_email_send_rate_limit", "x"))).toBe(
      "Забагато листів за годину. Спробуйте пізніше.",
    );
    expect(errorMessage(new ApiError(400, "email_address_not_authorized", "x"))).toMatch(/не можемо надіслати лист/);
  });

  it("gives the wait of a 429 in minutes when it's known, a plain 'later' otherwise", () => {
    expect(errorMessage(new ApiError(429, "TOO_MANY_REQUESTS", "x", [], 290))).toBe(
      "Забагато спроб. Спробуйте ще раз за 5 хв.",
    );
    expect(errorMessage(new ApiError(429, "TOO_MANY_REQUESTS", "x"))).toBe("Забагато спроб. Спробуйте пізніше.");
    expect(errorMessage(new ApiError(429, "over_request_rate_limit", "x"))).toBe("Забагато спроб. Спробуйте пізніше.");
  });

  it("falls back for unknown codes and other errors", () => {
    expect(errorMessage(new ApiError(500, "INTERNAL_SERVER_ERROR", "x"), "fallback")).toBe("fallback");
    expect(errorMessage(new Error("boom"))).toBe("Сталася помилка. Спробуйте пізніше.");
  });
});

describe("fieldErrors", () => {
  it("puts a field's code next to that field", () => {
    expect(fieldErrors(new ApiError(422, "user_already_exists", "x"))).toEqual({
      email: "Обліковий запис з цією поштою вже існує.",
    });
    expect(fieldErrors(new ApiError(400, "current_password_invalid", "x"))).toEqual({
      currentPassword: "Поточний пароль невірний.",
    });
    expect(fieldErrors(new ApiError(422, "same_password", "x"))).toEqual({
      newPassword: "Новий пароль збігається з поточним.",
    });
  });

  it("renames a code's field for the form", () => {
    expect(fieldErrors(new ApiError(422, "weak_password", "x"), { password: "newPassword" })).toEqual({
      newPassword: "Пароль закороткий (щонайменше 8 символів).",
    });
  });

  it("lists the fields a 400 names, renamed for the form", () => {
    const error = new ApiError(400, "BAD_REQUEST", "x", [
      { field: "phone", messages: ["bad"] },
      { field: "address", messages: ["bad"] },
    ]);

    expect(fieldErrors(error, { address: "street" })).toEqual({
      phone: "Перевірте це поле.",
      street: "Перевірте це поле.",
    });
  });

  it("is empty when nothing points at a field", () => {
    expect(fieldErrors(new ApiError(500, "INTERNAL_SERVER_ERROR", "x"))).toEqual({});
    expect(fieldErrors(new Error("x"))).toEqual({});
  });
});

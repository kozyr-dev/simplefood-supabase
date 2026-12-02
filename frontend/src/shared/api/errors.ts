import { ApiError } from "./client";

/*
 * What a visitor reads for each error code. The route handlers' codes are
 * UPPER_CASE (as the Nest API's were); Supabase Auth's are snake_case.
 * Their own messages are English and never shown.
 */

const INVALID_LINK = "Посилання недійсне, застаріле або вже використане. Попросіть нове.";
const EMAIL_TAKEN = "Обліковий запис з цією поштою вже існує.";
const WRONG_PASSWORD = "Поточний пароль невірний.";
const WEAK_PASSWORD = "Пароль закороткий (щонайменше 8 символів).";
const CAPTCHA = "Перевірка «я не робот» не пройшла. Спробуйте ще раз.";

const MESSAGES: Record<string, string> = {
  // Supabase Auth (checked against the local stack, 2026-12-02)
  invalid_credentials: "Невірна пошта або пароль.",
  email_not_confirmed: "Спершу підтвердьте пошту: посилання в листі, який ми надіслали.",
  user_banned: "Цей обліковий запис заблоковано. Зв’яжіться з нами.",
  user_already_exists: EMAIL_TAKEN,
  email_exists: EMAIL_TAKEN,
  current_password_invalid: WRONG_PASSWORD,
  current_password_required: "Введіть поточний пароль.",
  same_password: "Новий пароль збігається з поточним.",
  weak_password: WEAK_PASSWORD,
  otp_expired: INVALID_LINK,
  captcha_failed: CAPTCHA,
  // S15 addendum: the built-in mailer, 2 emails an hour, team members only.
  over_email_send_rate_limit: "Забагато листів за годину. Спробуйте пізніше.",
  email_address_not_authorized: "На цю адресу зараз не можемо надіслати лист. Спробуйте іншу або зв’яжіться з нами.",
  // The site's route handlers
  CAPTCHA_FAILED: CAPTCHA,
  PRODUCTS_UNAVAILABLE: "Деякі страви зараз недоступні.",
  ACCOUNT_INACTIVE: "Обліковий запис недоступний. Увійдіть знову або зв’яжіться з нами.",
  UNAUTHORIZED: "Сесія завершилась. Увійдіть знову.",
  ORDER_TOO_LARGE: "Замовлення завелике. Зменште кількість страв.",
  NETWORK_ERROR: "Немає зв’язку з сервером. Перевірте інтернет і спробуйте ще раз.",
};

const FALLBACK = "Сталася помилка. Спробуйте пізніше.";

/** A message for any error a call threw; `fallback` for unknown ones. */
export function errorMessage(error: unknown, fallback = FALLBACK): string {
  if (!(error instanceof ApiError)) return fallback;
  const known = MESSAGES[error.code];
  if (known) return known;
  if (error.status === 429) {
    // hit_rate_limit doesn't say when its window ends: no Retry-After.
    if (error.retryAfter === null) return "Забагато спроб. Спробуйте пізніше.";
    const minutes = Math.max(1, Math.ceil(error.retryAfter / 60));
    return `Забагато спроб. Спробуйте ще раз за ${minutes} хв.`;
  }
  return fallback;
}

/** The field each code belongs to, so a form can show it next to the input. */
const CODE_FIELDS: Record<string, string> = {
  user_already_exists: "email",
  email_exists: "email",
  current_password_invalid: "currentPassword",
  current_password_required: "currentPassword",
  same_password: "newPassword",
  weak_password: "password",
};

/**
 * Formik errors from an error: a code that belongs to a field, or the
 * fields a 400 lists (`details`). `rename` maps those fields to the form's
 * (`password` → `newPassword`). Empty when nothing points at a field: show
 * errorMessage() instead.
 */
export function fieldErrors(error: unknown, rename: Record<string, string> = {}): Record<string, string> {
  if (!(error instanceof ApiError)) return {};
  const field = CODE_FIELDS[error.code];
  if (field) return { [rename[field] ?? field]: MESSAGES[error.code] };
  if (error.status !== 400) return {};
  return Object.fromEntries(error.details.map(({ field: name }) => [rename[name] ?? name, "Перевірте це поле."]));
}

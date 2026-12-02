"use client";

import { JSX, useState } from "react";
import { Formik, Form } from "formik";
import * as Yup from "yup";
import clsx from "clsx";
import { setNewPassword } from "@/features/Auth";
import { ApiError, errorMessage } from "@/shared/api";
import { newPasswordField } from "@/shared/lib/validation";
import { useSessionStatus } from "@/shared/session";
import Button from "@/shared/ui/base/Button/Button";
import { MyTextInput } from "@/shared/ui/forms/FormInputs";

const INVALID_LINK =
  "Посилання недійсне, застаріле або вже використане. Попросіть нове на сторінці входу («Забули ваш пароль?»).";

/**
 * Where a password-reset email leads, through /auth/confirm: the link (1
 * hour, single use) has signed the user in, and this page sets the new
 * password. `linkInvalid`: /auth/confirm couldn't verify the link.
 */
export function ResetPassword({ linkInvalid }: { linkInvalid: boolean }): JSX.Element {
  const status = useSessionStatus();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <section className="page-section section-padding">
      <div className="container mx-auto max-w-xl">
        <div className="section-title">
          <h2>Новий пароль</h2>
        </div>
        {status === "unknown" ? null : done ? (
          <>
            <p>Пароль змінено. На інших пристроях потрібно увійти знову.</p>
            <Button className="button--green" url="/account">
              Особистий кабінет
            </Button>
          </>
        ) : linkInvalid || status !== "authenticated" ? (
          <p>{INVALID_LINK}</p>
        ) : (
          <Formik
            initialValues={{ newPassword: "", confirmation: "" }}
            validationSchema={Yup.object({
              newPassword: newPasswordField(),
              confirmation: Yup.string()
                .oneOf([Yup.ref("newPassword")], "Паролі не збігаються")
                .required("Обов’язкове поле"),
            })}
            onSubmit={async ({ newPassword }): Promise<void> => {
              setError(null);
              try {
                await setNewPassword(newPassword);
                setDone(true);
              } catch (e) {
                // current_password_required: a normal session, not one from a
                // reset link (only those may skip the current password).
                setError(
                  e instanceof ApiError && e.code === "current_password_required" ? INVALID_LINK : errorMessage(e),
                );
              }
            }}
          >
            {({ isSubmitting }) => (
              <Form className="form">
                <div className="form-group">
                  <MyTextInput
                    name="newPassword"
                    type="password"
                    placeholder="Новий пароль (щонайменше 8 символів)"
                    className="form-control"
                    autoComplete="new-password"
                  />
                </div>
                <div className="form-group">
                  <MyTextInput
                    name="confirmation"
                    type="password"
                    placeholder="Новий пароль ще раз"
                    className="form-control"
                    autoComplete="new-password"
                  />
                </div>
                {error && <p className="error-message">{error}</p>}
                <div className="form-submit">
                  <button
                    type="submit"
                    className={clsx("form-submit-btn", { processing: isSubmitting })}
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? "Відправка..." : "Зберегти пароль"}
                  </button>
                </div>
              </Form>
            )}
          </Formik>
        )}
      </div>
    </section>
  );
}

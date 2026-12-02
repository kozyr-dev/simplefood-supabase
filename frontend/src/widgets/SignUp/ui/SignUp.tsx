"use client";

import React, { useState } from "react";
import { Formik, Form } from "formik";
import * as Yup from "yup";
import clsx from "clsx";
import Image from "next/image";
import { resendSignup, useSignUp } from "@/features/Auth";
import { errorMessage, fieldErrors } from "@/shared/api";
import { emailField, nameField, newPasswordField, phoneField } from "@/shared/lib/validation";
import { MyTextInput } from "@/shared/ui/forms/FormInputs";
import { useCaptcha } from "@/shared/ui/forms/Captcha/Captcha";
import useSnackbarHook from "@/shared/hooks/useSnackbarHook";
import styles from "./SignUp.module.scss";

export function SignUp(): React.JSX.Element {
  const { openSnackbar } = useSnackbarHook();
  const signUp = useSignUp();
  const captcha = useCaptcha();
  // The address a confirmation link went to: the form gives way to "check your inbox".
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  const resend = async (e: React.MouseEvent<HTMLAnchorElement>): Promise<void> => {
    e.preventDefault();
    if (!sentTo || !captcha.token) return;
    setResending(true);
    try {
      await resendSignup(sentTo, captcha.token);
      openSnackbar("success", "Надіслали посилання ще раз.");
    } catch (error) {
      openSnackbar("error", errorMessage(error));
    } finally {
      captcha.reset();
      setResending(false);
    }
  };

  if (sentTo) {
    return (
      <>
        <h4 className={styles["title"]}>Реєстрація</h4>
        <p>
          Ми надіслали лист на <strong>{sentTo}</strong>. Відкрийте посилання з нього (воно діє одну годину), щоб
          підтвердити пошту, і ви увійдете до кабінету.
        </p>
        {captcha.widget}
        <p className="gray">
          Не отримали листа?{" "}
          {resending ? (
            "надсилаємо…"
          ) : (
            <a href="#" onClick={resend}>
              Надіслати посилання ще раз
            </a>
          )}
        </p>
      </>
    );
  }

  return (
    <>
      <h4 className={styles["title"]}>Реєстрація</h4>

      <Formik
        initialValues={{ name: "", phone: "", email: "", password: "" }}
        validationSchema={Yup.object({
          // Not unique: customers may share a name; the email is the login.
          name: nameField(),
          phone: phoneField().required("Обов’язкове поле"),
          email: emailField(),
          password: newPasswordField(),
        })}
        onSubmit={async (values, { setErrors }): Promise<void> => {
          if (!captcha.token) return;
          try {
            await signUp({
              name: values.name.trim(),
              email: values.email.trim(),
              phone: values.phone.trim(),
              password: values.password,
              captchaToken: captcha.token,
            });
            // No session yet: the account starts once the email is confirmed.
            setSentTo(values.email.trim());
          } catch (error) {
            const errors = fieldErrors(error);
            if (Object.keys(errors).length) setErrors(errors);
            else openSnackbar("error", errorMessage(error, "Не вдалося зареєструватися."));
          } finally {
            captcha.reset();
          }
        }}
      >
        {({ isSubmitting }) => (
          <Form className="form register-form">
            <div className="form-group">
              <MyTextInput name="name" type="text" placeholder="Iм`я" className="form-control" autoComplete="name" />
            </div>
            <div className="form-group">
              <MyTextInput
                name="email"
                type="email"
                placeholder="Адреса електронної пошти"
                className="form-control"
                autoComplete="email"
              />
            </div>
            <div className="form-group">
              <MyTextInput
                name="phone"
                type="tel"
                placeholder="(111)111-1111"
                className="form-control"
                autoComplete="tel"
              />
            </div>
            <div className="form-group">
              <MyTextInput
                name="password"
                type="password"
                placeholder="Пароль (щонайменше 8 символів)"
                className="form-control"
                autoComplete="new-password"
              />
            </div>
            {captcha.widget}
            <div className="gray">
              <div className={styles["privacy-policy-text"]}>
                <p>
                  Ваші особисті дані будуть використовуватися для спрощення вашої роботи з сайтом, управління доступом
                  до вашого облікового запису та для інших цілей.
                </p>
              </div>
            </div>
            <div className={styles["form-submit"]}>
              <button
                type="submit"
                className={clsx("form-submit-btn", { processing: isSubmitting })}
                disabled={isSubmitting || !captcha.token}
              >
                {isSubmitting ? "Обробка..." : "Реєстрація"}
              </button>
              {isSubmitting && <Image src="/loader.svg" className="spinner" alt="spinner" width="50" height="50" />}
            </div>
          </Form>
        )}
      </Formik>
    </>
  );
}

"use client";

import React, { useEffect, useState } from "react";
import { Formik, Form } from "formik";
import * as Yup from "yup";
import clsx from "clsx";
import MicroModal from "micromodal";
import Image from "next/image";
import { resendSignup, useSignIn } from "@/features/Auth";
import { ApiError, errorMessage } from "@/shared/api";
import { emailField, requiredField } from "@/shared/lib/validation";
import Portal from "@/shared/ui/Portal/Portal";
import { MyTextInput } from "@/shared/ui/forms/FormInputs";
import { useCaptcha } from "@/shared/ui/forms/Captcha/Captcha";
import ModalResetPassword from "@/shared/ui/modals/ModalResetPassword/ModalResetPassword";
import useSnackbarHook from "@/shared/hooks/useSnackbarHook";
import styles from "./SignIn.module.scss";

export function SignIn(): React.JSX.Element {
  const { openSnackbar } = useSnackbarHook();
  const signIn = useSignIn();
  const captcha = useCaptcha();
  // Set when the address isn't confirmed yet: offers the link again.
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    MicroModal.init({
      disableScroll: true,
      disableFocus: true,
      awaitCloseAnimation: true,
      debugMode: false,
    });
  }, []);

  const openLostPasswordPopup = (e: React.MouseEvent<HTMLAnchorElement>): void => {
    e.preventDefault();
    MicroModal.show("forgotPasswordModal");
  };

  const resend = async (e: React.MouseEvent<HTMLAnchorElement>): Promise<void> => {
    e.preventDefault();
    if (!unconfirmed || !captcha.token) return;
    setResending(true);
    try {
      await resendSignup(unconfirmed, captcha.token);
      openSnackbar("success", "Надіслали посилання ще раз. Воно діє одну годину.");
      setUnconfirmed(null);
    } catch (error) {
      openSnackbar("error", errorMessage(error));
    } finally {
      captcha.reset();
      setResending(false);
    }
  };

  return (
    <div>
      <h4 className={styles["title"]}>УВІЙТИ</h4>
      <Formik
        initialValues={{ email: "", password: "" }}
        validationSchema={Yup.object({
          email: emailField(),
          // No length rule: older accounts may have shorter passwords.
          password: requiredField(),
        })}
        onSubmit={async (values): Promise<void> => {
          if (!captcha.token) return;
          setUnconfirmed(null);
          try {
            // The account page follows the session: nothing else to do here.
            await signIn(values.email.trim(), values.password, captcha.token);
          } catch (error) {
            if (error instanceof ApiError && error.code === "email_not_confirmed") setUnconfirmed(values.email.trim());
            openSnackbar("error", errorMessage(error, "Не вдалося увійти."));
          } finally {
            captcha.reset();
          }
        }}
      >
        {({ isSubmitting }) => (
          <Form className="form login-form">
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
                name="password"
                type="password"
                placeholder="Пароль"
                className="form-control"
                autoComplete="current-password"
              />
            </div>
            <p className="gray">Вхід за адресою пошти (ім’я користувача більше не підходить).</p>
            {captcha.widget}
            {unconfirmed && (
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
            )}
            <p className="lost-password">
              <a href="#" onClick={openLostPasswordPopup}>
                Забули ваш пароль?
              </a>
            </p>
            <div className={styles["form-submit"]}>
              <button
                type="submit"
                className={clsx("form-submit-btn", { processing: isSubmitting })}
                disabled={isSubmitting || !captcha.token}
              >
                {isSubmitting ? "Обробка..." : "Увійти"}
              </button>
              {isSubmitting && <Image src="/loader.svg" className="spinner" alt="spinner" width="50" height="50" />}
            </div>
          </Form>
        )}
      </Formik>

      <Portal>
        <ModalResetPassword />
      </Portal>
    </div>
  );
}

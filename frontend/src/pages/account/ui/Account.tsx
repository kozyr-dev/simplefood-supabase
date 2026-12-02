"use client";

import { JSX } from "react";
import { SignIn } from "@/widgets/SignIn";
import { SignUp } from "@/widgets/SignUp";
import { UserInfo } from "@/widgets/UserInfo";
import { ChangePasswordForm } from "@/widgets/ChangePasswordForm";
import { OrderHistory } from "@/widgets/OrderHistory";
import { useUser } from "@/entities/User";
import { useSignOut } from "@/features/Auth";
import { useSessionStatus } from "@/shared/session";
import useSnackbarHook from "@/shared/hooks/useSnackbarHook";
import styles from "./Account.module.scss";

/** `linkInvalid`: an emailed link (confirmation, email change) couldn't be verified. */
export function Account({ linkInvalid = false }: { linkInvalid?: boolean }): JSX.Element {
  const user = useUser();
  const status = useSessionStatus();
  const { openSnackbar } = useSnackbarHook();
  const signOut = useSignOut();

  const logoutHandler = async (e: React.MouseEvent<HTMLAnchorElement>): Promise<void> => {
    e.preventDefault();
    try {
      await signOut();
    } catch {
      openSnackbar("error", "Не вдалося вийти. Спробуйте ще раз.");
    }
  };

  return (
    <section className="page-section section-padding section-account">
      <div className="container mx-auto max-w-6xl">
        <div className="section-title">
          <h2>
            <span>ОСОБИСТИЙ</span> КАБIНЕТ
          </h2>
        </div>
        {linkInvalid && (
          <p className="error-message">
            Посилання з листа недійсне, застаріле або вже використане. Увійдіть, щоб надіслати нове (для нової
            реєстрації: «Надіслати посилання ще раз» після спроби входу).
          </p>
        )}
        {status === "unknown" || (status === "authenticated" && !user) ? (
          // The session is restored after the page loads.
          <p>Завантаження…</p>
        ) : !user ? (
          <div className="flex flex-row gap-10">
            <div className="basis-1/2">
              <SignIn />
            </div>
            <div className="basis-1/2">
              <SignUp />
            </div>
          </div>
        ) : (
          <div className="flex flex-row gap-10">
            <div className="basis-2/3">
              <UserInfo {...user} />
              <OrderHistory />
              <ChangePasswordForm />
            </div>
            <div className="basis-1/3 text-right">
              <a href="#" className={styles["logout-btn"]} onClick={logoutHandler}>
                ВИЙТИ
              </a>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

"use client";

import { JSX, useState } from "react";
import { resendEmailChange } from "@/features/Auth";
import { User } from "@/entities/User";
import { errorMessage } from "@/shared/api";
import Button from "@/shared/ui/base/Button/Button";
import useSnackbarHook from "@/shared/hooks/useSnackbarHook";
import { useCaptcha } from "@/shared/ui/forms/Captcha/Captcha";
import { UserInfoForm } from "@/widgets/UserInfo/ui/UserInfoForm";
import styles from "./UserInfo.module.scss";

/**
 * An email change waiting for confirmation: both the old and the new
 * address got a link, and both must be opened. Offers the links again.
 */
function PendingEmail({ email }: { email: string }): JSX.Element {
  const { openSnackbar } = useSnackbarHook();
  const [sending, setSending] = useState(false);
  // Shown only when asked for: the page needs no captcha otherwise.
  const [asking, setAsking] = useState(false);
  const captcha = useCaptcha();

  const onResend = async (e: React.MouseEvent<HTMLButtonElement>): Promise<void> => {
    e.preventDefault();
    if (!captcha.token) return;
    setSending(true);
    try {
      await resendEmailChange(email, captcha.token);
      openSnackbar("success", "Надіслали посилання ще раз.");
      setAsking(false);
    } catch (error) {
      openSnackbar("error", errorMessage(error));
    } finally {
      captcha.reset();
      setSending(false);
    }
  };

  return (
    // A div, not inside the <p>: the captcha widget is a block.
    <div className="gray">
      нова адреса {email} чекає на підтвердження: відкрийте посилання в обох листах ·{" "}
      {asking ? (
        <>
          {captcha.widget}
          <button
            type="button"
            className="button--small button--plain"
            disabled={sending || !captcha.token}
            onClick={onResend}
          >
            {sending ? "надсилаємо…" : "надіслати ще раз"}
          </button>
        </>
      ) : (
        <a
          href="#"
          onClick={(e) => {
            e.preventDefault();
            setAsking(true);
          }}
        >
          надіслати ще раз
        </a>
      )}
    </div>
  );
}

export function UserInfo(user: User): JSX.Element {
  const [editable, setEditable] = useState(false);

  const makeEditable = (e: React.MouseEvent): void => {
    e.preventDefault();
    setEditable(true);
  };

  return (
    <div className={styles["profile-info"]}>
      <h4>Інформація</h4>

      {editable ? (
        <UserInfoForm user={user} onUpdated={() => setEditable(false)} />
      ) : (
        <>
          <table className={styles["user-details-table"]}>
            <tbody>
              <tr>
                <td>
                  <p className="bold">Ім`я</p>
                </td>
                <td>
                  <p className="username">{user.name}</p>
                </td>
              </tr>
              <tr>
                <td>
                  <p className="bold">Телефон</p>
                </td>
                <td>
                  <p className="phone">{user.phone}</p>
                </td>
              </tr>
              <tr>
                <td>
                  <p className="bold">Email</p>
                </td>
                <td>
                  <p className="email">{user.email}</p>
                  {user.pendingEmail && <PendingEmail email={user.pendingEmail} />}
                </td>
              </tr>
              <tr>
                <td>
                  <p className="bold">Адреса доставки</p>
                </td>
                <td>
                  <p className="address">{user.address}</p>
                </td>
              </tr>
            </tbody>
          </table>
          <Button onClick={makeEditable} className="make-editable-btn button--small button--plain">
            редагувати
          </Button>
        </>
      )}
    </div>
  );
}

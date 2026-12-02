"use client";

import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile";
import { useCallback, useRef, useState, type JSX } from "react";

/*
 * Cloudflare Turnstile, the "I'm not a robot" check. Supabase Auth requires
 * its token on every sign-in, sign-up, reset and resend (config.toml
 * [auth.captcha]); the site's /api/orders and /api/contact check it too
 * (S6). Locally the test site key passes everyone (see .env.example).
 */

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

export interface Captcha {
  /** The current token; null until the check passes, and again once it's used or expired. */
  token: string | null;
  /** The widget, to put inside the form. */
  widget: JSX.Element;
  /**
   * A token is good for one request and 5 minutes: call after every submit,
   * whatever the answer was.
   */
  reset: () => void;
}

export function useCaptcha(): Captcha {
  const ref = useRef<TurnstileInstance | undefined>(undefined);
  const [token, setToken] = useState<string | null>(null);

  const reset = useCallback(() => {
    setToken(null);
    ref.current?.reset();
  }, []);

  const widget = SITE_KEY ? (
    <div className="form-group">
      <Turnstile
        ref={ref}
        siteKey={SITE_KEY}
        onSuccess={setToken}
        onExpire={() => setToken(null)}
        onError={() => setToken(null)}
        options={{ language: "uk", size: "flexible" }}
      />
    </div>
  ) : (
    <p className="error-message">Перевірка «я не робот» не налаштована (NEXT_PUBLIC_TURNSTILE_SITE_KEY).</p>
  );

  return { token, widget, reset };
}

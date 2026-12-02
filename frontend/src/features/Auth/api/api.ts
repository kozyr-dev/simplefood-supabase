import { throwIfError } from "@/shared/api";
import { supabase } from "@/shared/supabase/client";

/*
 * Supabase Auth from the browser. The session lives in cookies (supabase-js
 * refreshes it; proxy.ts does for the server). Every call throws ApiError
 * with Supabase's code (`invalid_credentials`, `same_password`...); see
 * shared/api/errors.ts. Email links lead to /auth/confirm (phase 2's
 * templates), so no call passes a redirect URL.
 */

const auth = () => supabase().auth;

export interface SignUpData {
  name: string;
  email: string;
  phone: string;
  password: string;
  captchaToken: string;
}

const authApi = {
  signIn: async (email: string, password: string, captchaToken: string): Promise<void> => {
    const { error } = await auth().signInWithPassword({ email, password, options: { captchaToken } });
    throwIfError(error);
  },

  /**
   * Creates the account; never signs in (confirmations are on). The name and
   * phone go to the profile through handle_new_user. `existing`: the hosted
   * service may answer an existing address with a user without identities
   * instead of an error; the form treats both alike.
   */
  signUp: async ({ name, email, phone, password, captchaToken }: SignUpData): Promise<void> => {
    const { error } = await auth().signUp({ email, password, options: { data: { name, phone }, captchaToken } });
    throwIfError(error);
  },

  /** The sign-up confirmation again (the link lasts an hour). */
  resendSignup: async (email: string, captchaToken: string): Promise<void> => {
    const { error } = await auth().resend({ type: "signup", email, options: { captchaToken } });
    throwIfError(error);
  },

  /** This device only, as the Nest site's logout (supabase-js defaults to every device). */
  signOut: async (): Promise<void> => {
    const { error } = await auth().signOut({ scope: "local" });
    throwIfError(error);
  },

  /** Checks the current password (require_current_password); every other device is signed out. */
  changePassword: async (currentPassword: string, newPassword: string): Promise<void> => {
    const { error } = await auth().updateUser({ password: newPassword, current_password: currentPassword });
    throwIfError(error);
    await auth().signOut({ scope: "others" });
  },

  /**
   * After a reset link: the link's session may set a password without the
   * current one (phase 2). Every other device is signed out, as Nest's reset.
   */
  setNewPassword: async (newPassword: string): Promise<void> => {
    const { error } = await auth().updateUser({ password: newPassword });
    throwIfError(error);
    await auth().signOut({ scope: "others" });
  },

  /** Both addresses get a link and both must confirm (double_confirm_changes). */
  changeEmail: async (email: string): Promise<void> => {
    const { error } = await auth().updateUser({ email });
    throwIfError(error);
  },

  /** Both links again; Auth wants the captcha here too (checked 2026-12-02). */
  resendEmailChange: async (email: string, captchaToken: string): Promise<void> => {
    const { error } = await auth().resend({ type: "email_change", email, options: { captchaToken } });
    throwIfError(error);
  },

  /** The answer is the same whether or not an account has the address. */
  forgotPassword: async (email: string, captchaToken: string): Promise<void> => {
    const { error } = await auth().resetPasswordForEmail(email, { captchaToken });
    throwIfError(error);
  },
};

export default authApi;

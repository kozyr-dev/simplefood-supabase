import { useSetUser, useUser, userApi, type ProfileChanges, type User } from "@/entities/User";
import authApi from "../api/api";

/*
 * The account's actions. Signing in or out needs no store update here: the
 * session listener (session.ts) sees the change and loads or clears the
 * profile.
 */

export const useSignIn = () => authApi.signIn;
export const useSignUp = () => authApi.signUp;
export const useSignOut = () => authApi.signOut;
export const useChangePassword = () => authApi.changePassword;

export interface ProfileUpdate extends ProfileChanges {
  /** A new address: confirmed from both inboxes before it takes effect. */
  email?: string;
}

/** Saves the profile fields, then asks for an email change if there's one. */
export function useUpdateProfile() {
  const setUser = useSetUser();
  const current = useUser();
  return async ({ email, ...changes }: ProfileUpdate): Promise<User> => {
    let user = current as User;
    if (Object.keys(changes).length) {
      user = await userApi.update(changes);
      setUser(user);
    }
    if (email) {
      await authApi.changeEmail(email);
      user = { ...user, pendingEmail: email };
      setUser(user);
    }
    return user;
  };
}

export const resendSignup = authApi.resendSignup;
export const resendEmailChange = authApi.resendEmailChange;
export const forgotPassword = authApi.forgotPassword;
export const setNewPassword = authApi.setNewPassword;

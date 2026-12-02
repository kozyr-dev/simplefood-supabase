import { act, renderHook } from "@testing-library/react";
import { userApi, useUserStore, type User } from "@/entities/User";
import { ApiError } from "@/shared/api";
import { supabase } from "@/shared/supabase/client";
import { useChangePassword, useSignIn, useSignOut, useSignUp, useUpdateProfile } from "./hooks";

const auth = {
  signInWithPassword: jest.fn(),
  signUp: jest.fn(),
  signOut: jest.fn(),
  updateUser: jest.fn(),
  resend: jest.fn(),
  resetPasswordForEmail: jest.fn(),
};
jest.mock("@/shared/supabase/client", () => ({ supabase: jest.fn() }));
jest.mock("@/entities/User/api/api", () => ({ userApi: { update: jest.fn(), load: jest.fn() } }));

const ok = { data: {}, error: null };

const user: User = {
  id: "u1",
  name: "Олена",
  email: "o@example.com",
  phone: null,
  address: null,
  role: "customer",
  createdAt: "2026-11-16T10:00:00.000Z",
  pendingEmail: null,
};

describe("auth hooks", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (supabase as jest.Mock).mockReturnValue({ auth });
    Object.values(auth).forEach((fn) => fn.mockResolvedValue(ok));
    useUserStore.setState({ user: null });
  });

  it("signs in with the captcha token", async () => {
    await useSignIn()("o@example.com", "secret", "token");

    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: "o@example.com",
      password: "secret",
      options: { captchaToken: "token" },
    });
  });

  it("throws Supabase's error as an ApiError with its code", async () => {
    auth.signInWithPassword.mockResolvedValue({
      data: {},
      error: { name: "AuthApiError", status: 400, code: "invalid_credentials", message: "x" },
    });

    const error = await useSignIn()("o@example.com", "wrong", "token").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: "invalid_credentials" });
  });

  it("signs up with the name and phone for the profile, and the captcha token", async () => {
    await useSignUp()({ name: "Олена", email: "o@example.com", phone: "0671234567", password: "p", captchaToken: "t" });

    expect(auth.signUp).toHaveBeenCalledWith({
      email: "o@example.com",
      password: "p",
      options: { data: { name: "Олена", phone: "0671234567" }, captchaToken: "t" },
    });
  });

  it("signs out this device only (supabase-js defaults to every device)", async () => {
    await useSignOut()();

    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("changes the password with the current one, then signs the other devices out", async () => {
    await useChangePassword()("old secret", "new secret");

    expect(auth.updateUser).toHaveBeenCalledWith({ password: "new secret", current_password: "old secret" });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "others" });
  });

  it("keeps the other devices signed in when the current password is wrong", async () => {
    auth.updateUser.mockResolvedValue({
      data: {},
      error: { status: 400, code: "current_password_invalid", message: "x" },
    });

    await expect(useChangePassword()("wrong", "new secret")).rejects.toMatchObject({
      code: "current_password_invalid",
    });
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("saves the profile fields, then asks Auth for the new email; the change waits for confirmation", async () => {
    useUserStore.setState({ user });
    const saved = { ...user, name: "Олена К." };
    (userApi.update as jest.Mock).mockResolvedValue(saved);
    const { result } = renderHook(() => useUpdateProfile());

    await act(() => result.current({ name: "Олена К.", email: "new@example.com" }));

    expect(userApi.update).toHaveBeenCalledWith({ name: "Олена К." });
    expect(auth.updateUser).toHaveBeenCalledWith({ email: "new@example.com" });
    expect(useUserStore.getState().user).toEqual({ ...saved, pendingEmail: "new@example.com" });
  });
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { userApi, useUserStore, type User } from "@/entities/User";
import { useSessionStore } from "@/shared/session";
import { supabase } from "@/shared/supabase/client";
import { useSessionBootstrap } from "./session";

type Listener = (event: string, session: { user: { id: string; email?: string } } | null) => void;

let listener: Listener = () => undefined;
const unsubscribe = jest.fn();
jest.mock("@/shared/supabase/client", () => ({ supabase: jest.fn() }));
jest.mock("@/entities/User/api/api", () => ({ userApi: { load: jest.fn(), update: jest.fn() } }));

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

function setup() {
  const queryClient = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, ...renderHook(() => useSessionBootstrap(), { wrapper }) };
}

describe("useSessionBootstrap", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (supabase as jest.Mock).mockReturnValue({
      auth: {
        onAuthStateChange: (fn: Listener) => {
          listener = fn;
          return { data: { subscription: { unsubscribe } } };
        },
      },
    });
    useSessionStore.setState({ status: "unknown" });
    useUserStore.setState({ user: null });
  });

  it("is anonymous when the first event has no session", () => {
    setup();

    act(() => listener("INITIAL_SESSION", null));

    expect(useSessionStore.getState().status).toBe("anonymous");
  });

  it("loads the profile once per user, then is authenticated", async () => {
    (userApi.load as jest.Mock).mockResolvedValue(user);
    setup();

    act(() => listener("INITIAL_SESSION", { user: { id: "u1" } }));
    act(() => listener("TOKEN_REFRESHED", { user: { id: "u1" } }));

    await waitFor(() => expect(useSessionStore.getState().status).toBe("authenticated"));
    expect(useUserStore.getState().user).toEqual(user);
    expect(userApi.load).toHaveBeenCalledTimes(1);
  });

  it("reloads the profile after USER_UPDATED (an email change)", async () => {
    (userApi.load as jest.Mock).mockResolvedValue(user);
    setup();

    act(() => listener("SIGNED_IN", { user: { id: "u1" } }));
    await waitFor(() => expect(userApi.load).toHaveBeenCalledTimes(1));
    act(() => listener("USER_UPDATED", { user: { id: "u1" } }));

    await waitFor(() => expect(userApi.load).toHaveBeenCalledTimes(2));
  });

  it("shows signed out rather than loading forever when the profile can't be read", async () => {
    (userApi.load as jest.Mock).mockRejectedValue(new Error("offline"));
    setup();

    act(() => listener("INITIAL_SESSION", { user: { id: "u1" } }));

    await waitFor(() => expect(useSessionStore.getState().status).toBe("anonymous"));
    expect(useUserStore.getState().user).toBeNull();
  });

  it("clears the user and their cached orders on sign-out", () => {
    useUserStore.setState({ user });
    const { queryClient } = setup();
    queryClient.setQueryData(["myOrders", "u1", 1], { data: [] });

    act(() => listener("SIGNED_OUT", null));

    expect(useUserStore.getState().user).toBeNull();
    expect(useSessionStore.getState().status).toBe("anonymous");
    expect(queryClient.getQueryData(["myOrders", "u1", 1])).toBeUndefined();
  });

  it("unsubscribes when unmounted", () => {
    const { unmount } = setup();
    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });
});

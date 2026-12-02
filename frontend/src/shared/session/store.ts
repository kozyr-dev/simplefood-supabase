import { create } from "zustand";

/**
 * - `unknown`: not checked yet (the page just loaded);
 * - `authenticated`: there's a Supabase session;
 * - `anonymous`: none (never signed in, signed out, or it ended).
 *
 * The session itself (tokens) lives in cookies, managed by supabase-js and
 * proxy.ts; SessionBootstrap keeps this status in step with it.
 */
export type SessionStatus = "unknown" | "authenticated" | "anonymous";

export interface SessionState {
  status: SessionStatus;
  setStatus: (status: SessionStatus) => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  status: "unknown",
  setStatus: (status) => set({ status }),
}));

export const useSessionStatus = () => useSessionStore((state) => state.status);

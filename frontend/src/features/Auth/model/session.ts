"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { userApi, useUserStore } from "@/entities/User";
import { useSessionStore } from "@/shared/session";
import { supabase } from "@/shared/supabase/client";

/** localStorage keys of the Strapi site's token and profile (neither is stored any more). */
const LEGACY_KEYS = ["token-storage", "user-storage"];

/**
 * Keeps the session status and the profile in step with Supabase Auth: the
 * first event (INITIAL_SESSION) says whether the cookies hold a session;
 * later ones follow sign-in, sign-out (also from another tab), token
 * refreshes and profile changes. The callback stays quick: the profile is
 * loaded after it returns.
 */
export function useSessionBootstrap(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    try {
      LEGACY_KEYS.forEach((key) => localStorage.removeItem(key));
    } catch {
      // Storage blocked (private mode): nothing was stored either.
    }

    let loadedFor: string | null = null;
    const session = useSessionStore.getState();
    const users = useUserStore.getState();

    const loadProfile = async (authUser: { id: string; email?: string; new_email?: string }) => {
      try {
        users.setUser(await userApi.load(authUser));
        session.setStatus("authenticated");
      } catch {
        // No profile, or offline: shown as signed out rather than loading forever.
        loadedFor = null;
        users.resetUser();
        session.setStatus("anonymous");
      }
    };

    const {
      data: { subscription },
    } = supabase().auth.onAuthStateChange((event, current) => {
      const user = current?.user;
      if (!user) {
        loadedFor = null;
        users.resetUser();
        session.setStatus("anonymous");
        queryClient.removeQueries({ queryKey: ["myOrders"] });
        return;
      }
      if (user.id !== loadedFor || event === "USER_UPDATED") {
        loadedFor = user.id;
        setTimeout(() => void loadProfile(user), 0);
      }
    });

    return () => subscription.unsubscribe();
  }, [queryClient]);
}

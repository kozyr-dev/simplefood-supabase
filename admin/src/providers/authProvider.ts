import { supabaseAuthProvider } from 'ra-supabase-core';
import type { AuthProvider } from 'react-admin';
import { supabase } from './supabase';

/*
 * ra-supabase-core's auth provider, with four methods replaced (its source,
 * 4.0.0, checked 2026-12-02):
 * - login: sends the captcha token, and lets only staff in (customers share
 *   the same Auth accounts);
 * - logout: this device only (its signOut() ends every device);
 * - checkError: signs out on 401 only (it does on any 403, but a 403 here
 *   means "not for your role", as in Nest's admin);
 * - canAccess: Nest's rules, from the JWT's user_role (hides UI only: RLS,
 *   the functions and the Edge Function check every call).
 */

type StaffRole = 'admin' | 'editor';

const STAFF = new Set(['admin', 'editor']);

/** Resources only admins open; editors don't see them in the menu. */
const ADMIN_ONLY = new Set(['users', 'audit-log']);

/** The `user_role` claim (phase 2's hook), or null. */
async function currentRole(): Promise<string | null> {
  const { data } = await supabase.auth.getClaims();
  const role = data?.claims?.user_role;
  return typeof role === 'string' ? role : null;
}

export function canAccessAs(
  role: string | null,
  resource: string,
  action: string,
): boolean {
  if (!role || !STAFF.has(role)) return false;
  if (ADMIN_ONLY.has(resource)) return role === 'admin';
  if (resource === 'contact-messages' && action === 'delete')
    return role === 'admin';
  return true;
}

const base = supabaseAuthProvider(supabase, {
  getIdentity: async (user) => {
    const { data } = await supabase
      .from('profiles')
      .select('name')
      .eq('id', user.id)
      .maybeSingle();
    return { id: user.id, fullName: data?.name ?? user.email ?? '' };
  },
  getPermissions: async () => currentRole(),
});

export const authProvider: AuthProvider = {
  ...base,

  async login({
    email,
    password,
    captchaToken,
  }: {
    email: string;
    password: string;
    captchaToken?: string;
  }) {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
      options: { captchaToken },
    });
    if (error) throw error;
    const role = await currentRole();
    if (!role || !STAFF.has(role)) {
      await supabase.auth.signOut({ scope: 'local' });
      throw new Error('This account has no access to the admin.');
    }
  },

  async logout() {
    await supabase.auth.signOut({ scope: 'local' });
  },

  async checkError(error: { status?: number; name?: string }) {
    if (error?.status === 401 || error?.name === 'AuthSessionMissingError')
      throw error;
  },

  async canAccess({ resource, action }) {
    return canAccessAs(
      (await currentRole()) as StaffRole | null,
      resource,
      action,
    );
  },
};

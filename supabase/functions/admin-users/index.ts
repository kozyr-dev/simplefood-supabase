// Phase 8, step 7: what the admin needs the Auth admin API for. An admin
// blocks or unblocks an account, or emails it a password-reset link.
//
//   POST /functions/v1/admin-users   { action: 'block' | 'unblock' | 'send-reset', userId }
//   204, or { error: { code, message } } with 400 / 401 / 403 / 404 / 500
//
// The same rules as public.set_user_role (phase 3): a fresh admin check (the
// JWT's user_role may be up to 15 minutes old) and never your own account.
// Together they keep an active admin by construction: the caller is one and
// is never the target. (set_user_role also locks the admin rows against two
// admins demoting each other at once; Auth's ban API has no such lock, so
// two admins blocking each other in the same instant would both succeed:
// unban one in Studio then.) Logs carry ids and codes, never emails.
import { withSupabase } from '@supabase/server';

type Action = 'block' | 'unblock' | 'send-reset';
const ACTIONS: readonly Action[] = ['block', 'unblock', 'send-reset'];

/** As the import (phase 6): about a hundred years. */
const BAN = '876000h';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'POST only');

    let body: { action?: unknown; userId?: unknown };
    try {
      body = await req.json();
    } catch {
      return fail(400, 'BAD_REQUEST', 'Invalid request body');
    }
    const action = body.action as Action;
    const userId = typeof body.userId === 'string' ? body.userId : '';
    if (!ACTIONS.includes(action) || !UUID.test(userId)) {
      return fail(400, 'BAD_REQUEST', 'Expected { action, userId }');
    }

    const callerId = ctx.userClaims?.id;
    if (!callerId) return fail(401, 'UNAUTHORIZED', 'Sign in first');

    // 1. A fresh admin check, from the caller's own profile row (RLS: own read).
    const { data: caller } = await ctx.supabase
      .from('profiles')
      .select('role, banned_until')
      .eq('id', callerId)
      .maybeSingle();
    const callerBanned = caller?.banned_until && Date.parse(caller.banned_until) > Date.now();
    if (caller?.role !== 'admin' || callerBanned) {
      return fail(403, 'FORBIDDEN', 'Only an admin can manage accounts');
    }

    // 2. Never your own account.
    if (userId === callerId) {
      return fail(400, 'OWN_ACCOUNT', 'Ask another admin to change your own account');
    }

    const admin = ctx.supabaseAdmin;
    const { data: target, error: targetError } = await admin
      .from('profiles')
      .select('id, email')
      .eq('id', userId)
      .maybeSingle();
    if (targetError) {
      console.error(`[admin-users] profile read failed: ${targetError.code}`);
      return fail(500, 'INTERNAL_ERROR', 'Could not read the account');
    }
    if (!target) return fail(404, 'NOT_FOUND', 'No such account');

    try {
      // 3. The action.
      if (action === 'send-reset') {
        if (!target.email) return fail(400, 'NO_EMAIL', 'The account has no email address');
        // The secret key's call skips the captcha (checked on the local stack).
        const { error } = await admin.auth.resetPasswordForEmail(target.email);
        if (error) return fail(error.status ?? 500, error.code ?? 'AUTH_ERROR', error.message);
      } else {
        const { error } = await admin.auth.admin.updateUserById(userId, {
          ban_duration: action === 'block' ? BAN : 'none',
        });
        if (error) return fail(error.status ?? 500, error.code ?? 'AUTH_ERROR', error.message);
      }
    } catch (error) {
      console.error(`[admin-users] ${action} failed: ${(error as { code?: string }).code ?? 'unknown'}`);
      return fail(500, 'INTERNAL_ERROR', 'The action failed');
    }

    // Who did what to whom, by id: the audit log can't name the actor of a
    // ban (it reaches profiles through Auth's sync trigger).
    console.log(`[admin-users] ${action} by ${callerId} on ${userId}`);
    return new Response(null, { status: 204 });
  }),
};

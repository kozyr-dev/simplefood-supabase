// Phase 8: the admin-users Edge Function against the running local stack
// (`npm run db:start` serves supabase/functions). Needs the seeded accounts
// (admin@, editor@, customer-a@example.com, password123).
//
//   npm run functions:smoke
//
// It creates a throwaway account and deletes it at the end.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

const CAPTCHA = { captchaToken: 'XXXX.DUMMY.TOKEN.XXXX' };

const status = JSON.parse(
  execFileSync('supabase', ['status', '-o', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
);
const { API_URL, PUBLISHABLE_KEY, SECRET_KEY, MAILPIT_URL } = status;
assert.match(API_URL, /^http:\/\/(127\.0\.0\.1|localhost):/, 'local stack only');
const FUNCTION = `${API_URL}/functions/v1/admin-users`;

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const client = () => createClient(API_URL, PUBLISHABLE_KEY, options);
const admin = createClient(API_URL, SECRET_KEY, options);

let passed = 0;
async function step(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

/** A signed-in client for a seeded account. */
async function signIn(email, password = 'password123') {
  const c = client();
  const { error } = await c.auth.signInWithPassword({ email, password, options: CAPTCHA });
  return { c, error };
}

/** Calls the function as `c`; the status and the error code, if any. */
async function call(c, body) {
  const { error } = await c.functions.invoke('admin-users', { body });
  if (!error) return { status: 204 };
  const response = error.context;
  const json = await response?.json?.().catch(() => null);
  return { status: response?.status, code: json?.error?.code ?? json?.code };
}

const stamp = Date.now();
const target = { email: `functions-smoke-${stamp}@example.com`, password: 'target-pass-1' };
let targetId = null;

try {
  const { data, error } = await admin.auth.admin.createUser({
    email: target.email,
    password: target.password,
    email_confirm: true,
  });
  assert.ifError(error);
  targetId = data.user.id;

  const asAdmin = await signIn('admin@example.com');
  assert.ifError(asAdmin.error);
  const asEditor = await signIn('editor@example.com');
  assert.ifError(asEditor.error);
  const asCustomer = await signIn('customer-a@example.com');
  assert.ifError(asCustomer.error);

  await step('no token: 401 (the gateway)', async () => {
    const response = await fetch(FUNCTION, { method: 'POST', body: '{}' });
    assert.equal(response.status, 401);
  });

  await step('a browser preflight gets the CORS headers', async () => {
    const response = await fetch(FUNCTION, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization, apikey, content-type, x-client-info',
      },
    });
    assert.ok(response.status < 300, `status ${response.status}`);
    assert.ok(response.headers.get('access-control-allow-origin'));
    assert.match(response.headers.get('access-control-allow-headers') ?? '', /authorization/i);
  });

  await step('a customer and an editor are refused (403 FORBIDDEN)', async () => {
    for (const { c } of [asCustomer, asEditor]) {
      const result = await call(c, { action: 'block', userId: targetId });
      assert.deepEqual(result, { status: 403, code: 'FORBIDDEN' });
    }
  });

  await step("an admin can't act on their own account (OWN_ACCOUNT)", async () => {
    const { data: me } = await asAdmin.c.auth.getUser();
    const result = await call(asAdmin.c, { action: 'block', userId: me.user.id });
    assert.deepEqual(result, { status: 400, code: 'OWN_ACCOUNT' });
  });

  await step('bad input: 400; an unknown account: 404', async () => {
    assert.equal((await call(asAdmin.c, { action: 'delete', userId: targetId })).status, 400);
    assert.equal((await call(asAdmin.c, { action: 'block', userId: 'x' })).status, 400);
    const unknown = await call(asAdmin.c, {
      action: 'block',
      userId: '00000000-0000-4000-8000-00000000ffff',
    });
    assert.deepEqual(unknown, { status: 404, code: 'NOT_FOUND' });
  });

  await step('block: the account can no longer sign in (user_banned)', async () => {
    assert.deepEqual(await call(asAdmin.c, { action: 'block', userId: targetId }), { status: 204 });
    const { error: signInError } = await signIn(target.email, target.password);
    assert.equal(signInError?.code, 'user_banned');
    const { data: profile } = await admin
      .from('profiles')
      .select('banned_until')
      .eq('id', targetId)
      .single();
    assert.ok(Date.parse(profile.banned_until) > Date.now() + 365 * 24 * 3600 * 1000);
  });

  await step('unblock: it signs in again', async () => {
    assert.deepEqual(await call(asAdmin.c, { action: 'unblock', userId: targetId }), {
      status: 204,
    });
    const { error: signInError } = await signIn(target.email, target.password);
    assert.ifError(signInError);
  });

  await step('send-reset: the reset email arrives', async () => {
    assert.deepEqual(await call(asAdmin.c, { action: 'send-reset', userId: targetId }), {
      status: 204,
    });
    const query = encodeURIComponent(`to:"${target.email}" subject:"Відновлення пароля"`);
    let found = 0;
    for (let i = 0; i < 50 && !found; i += 1) {
      found = (await (await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`)).json()).messages
        .length;
      if (!found) await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert.ok(found, 'reset email in Mailpit');
  });

  console.log(`\nAll ${passed} function checks passed.`);
} finally {
  if (targetId) await admin.auth.admin.deleteUser(targetId);
}

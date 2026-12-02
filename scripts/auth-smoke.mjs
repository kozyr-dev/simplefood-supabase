// End-to-end check of Supabase Auth on the LOCAL stack (phase 2):
// sign-up → confirmation email → verify, the "user_role" claim, a role
// change, password reset, password change, email change, and the seeded
// accounts. Emails are read from Mailpit, and links are verified the way the
// site's /auth/confirm route will (verifyOtp with token_hash).
//
//   npm run db:start && npm run db:reset && npm run auth:smoke
//
// Not in CI: it needs the whole stack (Auth, Mailpit), not just the database.
// Never point it at the remote project: it creates and deletes users.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

// Turnstile's test token (phase 7): config.toml's [auth.captcha] uses
// Cloudflare's always-passing test secret locally.
const CAPTCHA = { captchaToken: 'XXXX.DUMMY.TOKEN.XXXX' };

const status = JSON.parse(
  execFileSync('supabase', ['status', '-o', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
);
const { API_URL, PUBLISHABLE_KEY, SECRET_KEY, MAILPIT_URL } = status;
assert.match(API_URL, /^http:\/\/(127\.0\.0\.1|localhost):/, 'local stack only');

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const client = () => createClient(API_URL, PUBLISHABLE_KEY, options);
const admin = createClient(API_URL, SECRET_KEY, options);

const SITE_CONFIRM = 'http://localhost:3000/auth/confirm?';
const SEEDED = ['admin', 'editor', 'customer-a', 'customer-b'];
const SEEDED_ROLES = {
  admin: 'admin',
  editor: 'editor',
  'customer-a': 'customer',
  'customer-b': 'customer',
};

let passed = 0;
async function step(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

function claims(session) {
  const payload = session.access_token.split('.')[1];
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
}

/** The newest email to `to` whose subject is `subject`, waiting up to 10 s. */
async function email(to, subject) {
  const query = encodeURIComponent(`to:"${to}" subject:"${subject}"`);
  for (let i = 0; i < 50; i += 1) {
    const found = await (await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`)).json();
    if (found.messages.length > 0) {
      return (await fetch(`${MAILPIT_URL}/api/v1/message/${found.messages[0].ID}`)).json();
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`no email "${subject}" to ${to}`);
}

/**
 * Checks an email came from our template (supabase/templates/), not Auth's
 * English default. Auth falls back to the default silently when it can't
 * load a template file (a wrong content_path, or a file replaced while the
 * stack runs: restart it after editing templates).
 */
function assertOurTemplate(message) {
  assert.match(
    message.HTML,
    /<html lang="uk">/,
    `"${message.Subject}" uses our Ukrainian template`,
  );
}

/** The /auth/confirm link of an email: checks it, returns its parameters. */
function confirmLink(message, type, next) {
  assertOurTemplate(message);
  assert.doesNotMatch(message.HTML, /supabase\.co|\/auth\/v1\/verify/, 'no Supabase links');
  const href = message.HTML.match(/href="([^"]+)"/)?.[1]?.replaceAll('&amp;', '&');
  assert.ok(href?.startsWith(SITE_CONFIRM), `links to the site: ${href}`);
  const params = new URL(href).searchParams;
  assert.equal(params.get('type'), type);
  assert.equal(params.get('next'), next);
  assert.ok(params.get('token_hash'));
  return { type, token_hash: params.get('token_hash') };
}

const stamp = Date.now();
const user = {
  email: `smoke-${stamp}@example.com`,
  newEmail: `smoke-${stamp}-new@example.com`,
  password: 'first-password-1',
  linkPassword: 'link-password-1',
  newPassword: 'second-password-2',
  finalPassword: 'third-password-3',
};
let userId;

try {
  await step('sign-up needs a confirmed email: no session yet', async () => {
    const { data, error } = await client().auth.signUp({
      email: user.email,
      password: user.password,
      options: { data: { name: 'Смоук Тест' }, ...CAPTCHA },
    });
    assert.ifError(error);
    assert.equal(data.session, null);
    userId = data.user.id;
  });

  await step('a password shorter than 8 is refused', async () => {
    const { error } = await client().auth.signUp({
      email: `short-${stamp}@example.com`,
      password: 'short7!',
      options: CAPTCHA,
    });
    assert.equal(error?.code, 'weak_password');
  });

  await step('signing in before confirming fails', async () => {
    const { error } = await client().auth.signInWithPassword({
      email: user.email,
      password: user.password,
      options: CAPTCHA,
    });
    assert.equal(error?.code, 'email_not_confirmed');
  });

  let session;
  await step('the confirmation email links to /auth/confirm, and verifyOtp signs in', async () => {
    const link = confirmLink(await email(user.email, 'Підтвердження email'), 'email', '/account');
    const { data, error } = await client().auth.verifyOtp(link);
    assert.ifError(error);
    session = data.session;
  });

  await step('the token carries user_role "customer" and lasts 15 minutes', async () => {
    const c = claims(session);
    assert.equal(c.user_role, 'customer');
    assert.equal(c.role, 'authenticated');
    assert.equal(c.exp - c.iat, 900);
  });

  await step('the profile was created with the sign-up name', async () => {
    const { data, error } = await admin
      .from('profiles')
      .select('name, email, email_confirmed_at')
      .eq('id', userId)
      .single();
    assert.ifError(error);
    assert.equal(data.name, 'Смоук Тест');
    assert.equal(data.email, user.email);
    assert.ok(data.email_confirmed_at);
  });

  await step('a role change shows in the next token (refresh)', async () => {
    const { error } = await admin.from('profiles').update({ role: 'editor' }).eq('id', userId);
    assert.ifError(error);
    const signedIn = client();
    await signedIn.auth.setSession(session);
    const { data, error: refreshError } = await signedIn.auth.refreshSession();
    assert.ifError(refreshError);
    assert.equal(claims(data.session).user_role, 'editor');
    session = data.session;
  });

  await step("a role in user_metadata doesn't count", async () => {
    const signedIn = client();
    await signedIn.auth.setSession(session);
    assert.ifError(
      (await signedIn.auth.updateUser({ data: { user_role: 'admin', role: 'admin' } })).error,
    );
    const { data } = await signedIn.auth.refreshSession();
    assert.equal(claims(data.session).user_role, 'editor');
    assert.equal(claims(data.session).role, 'authenticated');
    session = data.session;
  });

  // require_current_password applies to password sign-ins. A session from an
  // email link (sign-up confirmation, recovery, magic link) may set a new
  // password without the current one: it has just proved it owns the inbox.
  await step('an email-link session may set a password without the current one', async () => {
    assert.ok(claims(session).amr.every((m) => m.method !== 'password'));
    const signedIn = client();
    await signedIn.auth.setSession(session);
    assert.ifError((await signedIn.auth.updateUser({ password: user.linkPassword })).error);
  });

  await step('after a password sign-in, changing the password needs the current one', async () => {
    const signedIn = client();
    const { data, error } = await signedIn.auth.signInWithPassword({
      email: user.email,
      password: user.linkPassword,
      options: CAPTCHA,
    });
    assert.ifError(error);
    assert.ok(claims(data.session).amr.some((m) => m.method === 'password'));
    const missing = await signedIn.auth.updateUser({ password: user.newPassword });
    assert.ok(missing.error, 'refused without current_password');
    const wrong = await signedIn.auth.updateUser({
      password: user.newPassword,
      current_password: 'not-the-password',
    });
    assert.ok(wrong.error, 'refused with a wrong current_password');
    const right = await signedIn.auth.updateUser({
      password: user.newPassword,
      current_password: user.linkPassword,
    });
    assert.ifError(right.error);
    assertOurTemplate(await email(user.email, 'Пароль змінено'));
  });

  await step('password reset: recovery link, new password without the old one', async () => {
    assert.ifError((await client().auth.resetPasswordForEmail(user.email, CAPTCHA)).error);
    const link = confirmLink(
      await email(user.email, 'Відновлення пароля'),
      'recovery',
      '/reset-password',
    );
    const recovering = client();
    const { error } = await recovering.auth.verifyOtp(link);
    assert.ifError(error);
    assert.ifError((await recovering.auth.updateUser({ password: user.finalPassword })).error);
  });

  await step('only the newest password signs in', async () => {
    for (const old of [user.password, user.linkPassword, user.newPassword]) {
      const { error } = await client().auth.signInWithPassword({
        email: user.email,
        password: old,
        options: CAPTCHA,
      });
      assert.equal(error?.code, 'invalid_credentials');
    }
    const { data, error } = await client().auth.signInWithPassword({
      email: user.email,
      password: user.finalPassword,
      options: CAPTCHA,
    });
    assert.ifError(error);
    session = data.session;
  });

  await step('email change: both addresses confirm, the old one gets a notice', async () => {
    const signedIn = client();
    await signedIn.auth.setSession(session);
    assert.ifError((await signedIn.auth.updateUser({ email: user.newEmail })).error);
    const subject = 'Підтвердження зміни email';
    for (const to of [user.email, user.newEmail]) {
      const { error } = await client().auth.verifyOtp(
        confirmLink(await email(to, subject), 'email_change', '/account'),
      );
      assert.ifError(error);
    }
    const { data } = await admin.from('profiles').select('email').eq('id', userId).single();
    assert.equal(data.email, user.newEmail);
    const notice = await email(user.email, 'Адресу email змінено');
    assertOurTemplate(notice);
    assert.doesNotMatch(
      notice.HTML,
      new RegExp(user.newEmail.replace(/[.]/g, '\\.')),
      "the notice doesn't name the new address",
    );
  });

  for (const name of SEEDED) {
    await step(`seeded account ${name}@example.com signs in as ${SEEDED_ROLES[name]}`, async () => {
      const { data, error } = await client().auth.signInWithPassword({
        email: `${name}@example.com`,
        password: 'password123',
        options: CAPTCHA,
      });
      assert.ifError(error);
      assert.equal(claims(data.session).user_role, SEEDED_ROLES[name]);
    });
  }
} finally {
  if (userId) {
    await admin.auth.admin.deleteUser(userId);
  }
}

console.log(`\nAll ${passed} auth checks passed.`);

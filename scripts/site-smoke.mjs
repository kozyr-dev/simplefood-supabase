// Phase 7: the site against the local stack, end to end over HTTP: public
// pages, /auth/confirm, the order and contact route handlers, keep-alive,
// and the data-layer rules the browser relies on. Needs the local stack
// (`npm run db:start`, with the imported or seeded data) and the site
// running on SITE_URL (default http://localhost:3000; `next dev` or
// `next build && next start` in frontend/).
//
//   npm run site:smoke
//
// It creates its own user, orders and contact messages and deletes them at
// the end. Rate limits: each run counts 1 guest order against this machine's
// IP key (10 an hour, S16), so run it at most a few times an hour.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

// Turnstile's test token: the site and Auth use Cloudflare's test secret
// locally, which accepts it.
const TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';
const SITE = (process.env.SITE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');

const status = JSON.parse(
  execFileSync('supabase', ['status', '-o', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
);
const { API_URL, PUBLISHABLE_KEY, SECRET_KEY, MAILPIT_URL } = status;
assert.match(API_URL, /^http:\/\/(127\.0\.0\.1|localhost):/, 'local stack only');

/** CRON_SECRET from frontend/.env.local, if it's there. */
function cronSecret() {
  try {
    const env = readFileSync(new URL('../frontend/.env.local', import.meta.url), 'utf8');
    return env.match(/^CRON_SECRET=(.+)$/m)?.[1]?.trim() || null;
  } catch {
    return null;
  }
}

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const client = () => createClient(API_URL, PUBLISHABLE_KEY, options);
const admin = createClient(API_URL, SECRET_KEY, options);

let passed = 0;
async function step(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

/**
 * The newest email to `to` whose subject contains `subject` (and that
 * `match` accepts), waiting up to 10 s: the site sends its emails after the
 * response (after()), so they may land a moment later.
 */
async function email(to, subject, match = () => true) {
  const query = encodeURIComponent(`to:"${to}" subject:"${subject}"`);
  for (let i = 0; i < 50; i += 1) {
    const found = await (await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`)).json();
    const summary = found.messages.find(match);
    if (summary) return (await fetch(`${MAILPIT_URL}/api/v1/message/${summary.ID}`)).json();
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`no email "${subject}" to ${to}`);
}

/** The site's /auth/confirm link in an email. */
function confirmUrl(message) {
  const href = message.HTML.match(/href="([^"]+)"/)?.[1]?.replaceAll('&amp;', '&');
  assert.ok(href?.startsWith('http://localhost:3000/auth/confirm?'), `links to the site: ${href}`);
  const url = new URL(href);
  return `${SITE}${url.pathname}${url.search}`;
}

/** `name=value` pairs of a response's Set-Cookie headers, for the next request. */
function cookiesOf(response) {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .filter((pair) => !pair.endsWith('='))
    .join('; ');
}

const get = (path, init = {}) => fetch(`${SITE}${path}`, { redirect: 'manual', ...init });
const post = (path, body, cookie) =>
  fetch(`${SITE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });

const stamp = Date.now();
const user = {
  email: `site-smoke-${stamp}@example.com`,
  password: 'site-smoke-pass-1',
  phone: '+380 67 765 43 21',
};
const created = { userId: null, orders: [], contactEmails: [] };
let sessionCookie = '';

try {
  // ---- Public pages -------------------------------------------------------
  const { data: pages } = await client().from('page').select('slug, title');
  const { data: published } = await client()
    .from('blog_post')
    .select('slug')
    .not('published_at', 'is', null)
    .limit(1);

  await step(
    `all ${pages.length} published pages render (200) without /uploads links`,
    async () => {
      assert.ok(pages.length > 0);
      for (const { slug } of pages) {
        const response = await get(slug === 'home' ? '/' : `/${slug}`);
        assert.equal(response.status, 200, `/${slug}`);
        const html = await response.text();
        assert.doesNotMatch(html, /src="\/uploads\//, `/${slug} has no old upload links`);
      }
    },
  );

  await step('Storage images go through next/image (served as WebP)', async () => {
    const html = await (await get('/')).text();
    const src = html
      .match(
        /\/_next\/image\?url=http%3A%2F%2F127\.0\.0\.1%3A54321%2Fstorage%2Fv1%2Fobject%2Fpublic%2Fmedia%2F[^"&]+&amp;w=\d+&amp;q=75/,
      )?.[0]
      ?.replaceAll('&amp;', '&');
    if (!src) {
      console.log(
        '   (skipped: no optimized Storage image on the homepage: next dev serves images unoptimized, and the seed has none)',
      );
      return;
    }
    const image = await get(src, { headers: { accept: 'image/avif,image/webp,*/*' } });
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/webp');
  });

  await step('an unknown page and an unknown post are real 404s', async () => {
    assert.equal((await get('/no-such-page-xyz')).status, 404);
    assert.equal((await get('/news/no-such-post-xyz')).status, 404);
  });

  if (published?.length) {
    await step('a published news post renders (200)', async () => {
      assert.equal((await get(`/news/${published[0].slug}`)).status, 200);
    });
  }

  await step(
    'GET /api/pages/home returns the sanitized page; an unknown slug is a 404',
    async () => {
      const response = await get('/api/pages/home');
      assert.equal(response.status, 200);
      const { data } = await response.json();
      assert.equal(data.slug, 'home');
      assert.ok(data.sections.length > 0);
      assert.doesNotMatch(JSON.stringify(data), /<script|javascript:|onerror=/i);
      const missing = await get('/api/pages/no-such-page-xyz');
      assert.equal(missing.status, 404);
      assert.equal((await missing.json()).error.code, 'NOT_FOUND');
    },
  );

  // ---- Sign-up, /auth/confirm, sessions -------------------------------------
  await step(
    'sign-up stores the phone from the form and sends a link to /auth/confirm',
    async () => {
      const { data, error } = await client().auth.signUp({
        email: user.email,
        password: user.password,
        options: { data: { name: 'Смоук Сайт', phone: user.phone }, captchaToken: TOKEN },
      });
      assert.ifError(error);
      assert.equal(data.session, null, 'no session before confirming');
      created.userId = data.user.id;
      const { data: profile } = await admin
        .from('profiles')
        .select('name, phone')
        .eq('id', data.user.id)
        .single();
      assert.deepEqual(profile, { name: 'Смоук Сайт', phone: user.phone });
    },
  );

  let confirmation;
  await step(
    'the confirmation link signs in and redirects to /account with session cookies',
    async () => {
      confirmation = confirmUrl(await email(user.email, 'Підтвердження email'));
      const response = await get(confirmation.replace(SITE, ''));
      assert.equal(response.status, 307);
      assert.equal(new URL(response.headers.get('location'), SITE).pathname, '/account');
      sessionCookie = cookiesOf(response);
      assert.match(sessionCookie, /sb-[^=]+-auth-token/);
    },
  );

  await step('a used link redirects to ?link=invalid', async () => {
    const response = await get(confirmation.replace(SITE, ''));
    assert.equal(response.status, 307);
    assert.equal(new URL(response.headers.get('location'), SITE).search, '?link=invalid');
  });

  await step('/auth/confirm never redirects off the site', async () => {
    for (const next of ['//evil.example', '/\\evil.example', 'https://evil.example']) {
      const response = await get(
        `/auth/confirm?token_hash=x&type=email&next=${encodeURIComponent(next)}`,
      );
      const location = new URL(response.headers.get('location'), SITE);
      assert.equal(location.origin, SITE, `next=${next}`);
      assert.equal(location.pathname, '/account');
    }
  });

  await step('a reset link signs in and leads to /reset-password', async () => {
    assert.ifError(
      (await client().auth.resetPasswordForEmail(user.email, { captchaToken: TOKEN })).error,
    );
    const link = confirmUrl(await email(user.email, 'Відновлення пароля'));
    assert.equal(new URL(link).searchParams.get('next'), '/reset-password');
    const response = await get(link.replace(SITE, ''));
    assert.equal(new URL(response.headers.get('location'), SITE).pathname, '/reset-password');
    assert.match(cookiesOf(response), /sb-[^=]+-auth-token/);
  });

  // ---- Orders ----------------------------------------------------------------
  const { data: products } = await client()
    .from('product')
    .select('id, price')
    .eq('available', true)
    .order('title')
    .limit(2);
  assert.equal(products.length, 2, 'two available products to order');
  const order = {
    items: [
      { productId: products[0].id, quantity: 2 },
      { productId: products[1].id, quantity: 1 },
    ],
    name: 'Смоук Сайт',
    email: user.email,
    phone: '0671234567',
    shippingMethod: 'delivery',
    address: 'Миколаїв, вул. Тестова, 1',
    captchaToken: TOKEN,
  };

  await step('a guest order is placed (201), priced by the database, with no account', async () => {
    const response = await post('/api/orders', { ...order, asUser: false });
    assert.equal(response.status, 201, await response.clone().text());
    const { data } = await response.json();
    created.orders.push(data.id);
    assert.equal(data.subtotal, products[0].price * 2 + products[1].price);
    const { data: row } = await admin
      .from('customer_order')
      .select('user_id')
      .eq('id', data.id)
      .single();
    assert.equal(row.user_id, null);
    const shop = await email('shop@example.com', String(data.number));
    assert.equal(shop.ReplyTo[0].Address, user.email);
  });

  await step("a signed-in customer's order is linked to the session's account", async () => {
    const response = await post('/api/orders', { ...order, asUser: true }, sessionCookie);
    assert.equal(response.status, 201, await response.clone().text());
    const { data } = await response.json();
    created.orders.push(data.id);
    const { data: row } = await admin
      .from('customer_order')
      .select('user_id')
      .eq('id', data.id)
      .single();
    assert.equal(row.user_id, created.userId);
  });

  await step('"signed in" without a session is refused (401), never a guest order', async () => {
    const response = await post('/api/orders', { ...order, asUser: true });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, 'UNAUTHORIZED');
  });

  await step('no captcha token: refused (400 CAPTCHA_FAILED)', async () => {
    const response = await post('/api/orders', { ...order, captchaToken: '' });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, 'CAPTCHA_FAILED');
  });

  await step('an unavailable product: 409 naming its line', async () => {
    await admin.from('product').update({ available: false }).eq('id', products[1].id);
    try {
      const response = await post('/api/orders', { ...order, asUser: true }, sessionCookie);
      assert.equal(response.status, 409);
      const { error } = await response.json();
      assert.equal(error.code, 'PRODUCTS_UNAVAILABLE');
      assert.deepEqual(
        error.details.map((d) => d.field),
        ['items.1.productId'],
      );
    } finally {
      await admin.from('product').update({ available: true }).eq('id', products[1].id);
    }
  });

  await step('invalid fields: 400 with details per field', async () => {
    const response = await post(
      '/api/orders',
      { ...order, phone: 'x', address: '' },
      sessionCookie,
    );
    assert.equal(response.status, 400);
    const fields = (await response.json()).error.details.map((d) => d.field).sort();
    assert.deepEqual(fields, ['address', 'phone']);
  });

  // ---- "My" data (the rules the account page relies on) ----------------------
  await step(
    '"my orders" as an editor needs the user_id filter: RLS shows staff every order',
    async () => {
      const editor = client();
      const { error } = await editor.auth.signInWithPassword({
        email: 'editor@example.com',
        password: 'password123',
        options: { captchaToken: TOKEN },
      });
      if (error) {
        console.log('   (skipped: no seeded editor account)');
        return;
      }
      const { data: me } = await editor.auth.getUser();
      const all = await editor.from('customer_order').select('id', { count: 'exact', head: true });
      const mine = await editor
        .from('customer_order')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', me.user.id);
      assert.ok(all.count >= 2, 'staff read every order');
      assert.equal(mine.count, 0, "the filtered list is the editor's own");
    },
  );

  await step(
    'a customer can update their own phone; a bad one fails the check (23514)',
    async () => {
      const customer = client();
      assert.ifError(
        (
          await customer.auth.signInWithPassword({
            email: user.email,
            password: user.password,
            options: { captchaToken: TOKEN },
          })
        ).error,
      );
      const ok = await customer
        .from('profiles')
        .update({ phone: '0501112233' })
        .eq('id', created.userId)
        .select('phone')
        .single();
      assert.ifError(ok.error);
      const bad = await customer.from('profiles').update({ phone: 'abc' }).eq('id', created.userId);
      assert.equal(bad.error?.code, '23514');
      assert.match(bad.error.message, /CHK_profiles_phone/);
    },
  );

  // ---- Contact ---------------------------------------------------------------
  const contactEmail = `site-smoke-contact-${stamp}@example.com`;
  created.contactEmails.push(contactEmail);
  const message = {
    name: 'Смоук',
    email: contactEmail,
    message: 'Тестове повідомлення',
    website: '',
    captchaToken: TOKEN,
  };

  await step('a contact message is stored (204) and the shop is emailed', async () => {
    const response = await post('/api/contact', message);
    assert.equal(response.status, 204);
    const { count } = await admin
      .from('contact_submission')
      .select('id', { count: 'exact', head: true })
      .eq('email', contactEmail);
    assert.equal(count, 1);
    const replyTo = (m) => m.ReplyTo?.some((r) => r.Address === contactEmail);
    const shop = await email('shop@example.com', 'Повідомлення', replyTo);
    assert.ok(replyTo(shop));
  });

  await step("a bot's message (honeypot filled) gets 204 and isn't stored", async () => {
    const response = await post('/api/contact', { ...message, website: 'http://spam.example' });
    assert.equal(response.status, 204);
    const { count } = await admin
      .from('contact_submission')
      .select('id', { count: 'exact', head: true })
      .eq('email', contactEmail);
    assert.equal(count, 1);
  });

  await step('the 6th message in an hour from one IP and address is refused (429)', async () => {
    for (let i = 2; i <= 5; i += 1) {
      assert.equal((await post('/api/contact', message)).status, 204, `message ${i}`);
    }
    const response = await post('/api/contact', message);
    assert.equal(response.status, 429);
    assert.equal((await response.json()).error.code, 'TOO_MANY_REQUESTS');
  });

  // ---- Keep-alive ------------------------------------------------------------
  await step('keep-alive refuses without the cron secret, answers 204 with it', async () => {
    assert.equal((await get('/api/keep-alive')).status, 401);
    assert.equal(
      (await get('/api/keep-alive', { headers: { authorization: 'Bearer undefined' } })).status,
      401,
    );
    const secret = cronSecret();
    if (!secret) {
      console.log('   (with the secret: skipped, no CRON_SECRET in frontend/.env.local)');
      return;
    }
    const response = await get('/api/keep-alive', {
      headers: { authorization: `Bearer ${secret}` },
    });
    assert.equal(response.status, 204);
  });

  console.log(`\nAll ${passed} site checks passed.`);
} finally {
  // Orders first (their user_id would only be set null), then the user (its
  // profile cascades), then the contact messages.
  if (created.orders.length) await admin.from('customer_order').delete().in('id', created.orders);
  if (created.userId) await admin.auth.admin.deleteUser(created.userId);
  for (const address of created.contactEmails) {
    await admin.from('contact_submission').delete().eq('email', address);
  }
}

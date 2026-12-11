// Phase 9: probes the DEPLOYED system from outside, as a stranger would: the
// hosted Supabase project, the site and the admin. Needs public values only
// (it refuses a secret key), signs nobody in and creates nothing: every write
// it tries must be refused.
//
//   npm run remote:check
//
// Settings: scripts/.env.remote (see scripts/.env.example). Without SITE_URL
// or ADMIN_URL their checks are skipped, so it can run before Vercel is set
// up. All checks run even when some fail; exit code 1 if any did. Prints
// statuses and codes only, never rows (personal data).
import assert from 'node:assert/strict';

const env = (name) => process.env[name]?.trim().replace(/\/+$/, '') || null;
const SUPABASE = env('REMOTE_SUPABASE_URL');
const KEY = env('REMOTE_PUBLISHABLE_KEY');
const SITE = env('SITE_URL');
const ADMIN = env('ADMIN_URL');

if (!SUPABASE || !KEY) {
  console.error('REMOTE_SUPABASE_URL and REMOTE_PUBLISHABLE_KEY: see scripts/.env.example');
  process.exit(1);
}
if (!KEY.startsWith('sb_publishable_')) {
  console.error('REMOTE_PUBLISHABLE_KEY must be the publishable key (sb_publishable_…)');
  process.exit(1);
}

// Turnstile's test pair: only the always-passing TEST secret accepts the token.
const DUMMY_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';
const TEST_SITE_KEY = '1x00000000000000000000AA';
const NOBODY = '00000000-0000-4000-8000-00000000ffff';
const MEDIA = `${SUPABASE}/storage/v1/object/public/media/`;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

let passed = 0;
let failed = 0;
async function step(name, fn) {
  try {
    const note = await fn();
    passed += 1;
    console.log(`ok   ${name}${note ? ` (${note})` : ''}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}\n       ${error.message.split('\n')[0]}`);
  }
}

const get = (url, init = {}) =>
  fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20_000), ...init });

/** A request to the Supabase project as anon; the status and the JSON body. */
async function anon(path, { method = 'GET', body, headers = {} } = {}) {
  const raw = Buffer.isBuffer(body);
  const response = await get(`${SUPABASE}${path}`, {
    method,
    headers: {
      apikey: KEY,
      ...(body && !raw ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body && !raw ? JSON.stringify(body) : body,
  });
  return { status: response.status, json: await response.json().catch(() => null) };
}

/** Postgres refused it for lack of a privilege: not for some other reason. */
function assertDenied({ status, json }, what) {
  assert.equal(json?.code, '42501', `${what}: expected 42501, got ${status} ${json?.code ?? ''}`);
}

// The database ------------------------------------------------------------

console.log(`Supabase: ${SUPABASE}`);

await step('anon reads no private table and no admin view', async () => {
  const private_ = ['profiles', 'customer_order', 'order_item', 'contact_submission', 'audit_log'];
  const views = ['product', 'blog_post', 'page', 'menu', 'order', 'contact_message', 'user'];
  const all = [...private_, ...views.map((view) => `admin_${view}`), 'admin_audit_log'];
  for (const table of all) assertDenied(await anon(`/rest/v1/${table}?limit=1`), table);
  return `${all.length} refused`;
});

await step('the private schema is not exposed', async () => {
  const { json } = await anon('/rest/v1/rate_limit?limit=1', {
    headers: { 'Accept-Profile': 'private' },
  });
  assert.equal(json?.code, 'PGRST106');
});

// The arguments could not do any harm if a function did run.
await step('anon may not call the trusted and staff functions', async () => {
  const calls = {
    place_order: {
      p_items: [],
      p_name: '',
      p_email: '',
      p_phone: '',
      p_shipping_method: 'pickup',
    },
    submit_contact: { p_name: '', p_email: '', p_message: '' },
    hit_rate_limit: { p_key: 'remote-check', p_max: 1, p_window: '1 second' },
    prune_audit_log: {},
    admin_dashboard: {},
    set_user_role: { p_user_id: NOBODY, p_role: 'customer' },
    reorder_page_sections: { p_page_id: NOBODY, p_ids: [] },
    reorder_menu_items: { p_menu_id: NOBODY, p_group: 'main', p_ids: [] },
    reorder_product_categories: { p_ids: [] },
    set_product_categories: { p_product_id: NOBODY, p_category_ids: [] },
    set_blog_post_categories: { p_post_id: NOBODY, p_category_ids: [] },
  };
  for (const [name, body] of Object.entries(calls)) {
    assertDenied(await anon(`/rest/v1/rpc/${name}`, { method: 'POST', body }), name);
  }
  return `${Object.keys(calls).length} refused`;
});

await step('anon may not write any table', async () => {
  const none = `id=eq.${NOBODY}`;
  const writes = [
    ['POST', 'product', { title: 'remote-check' }],
    ['PATCH', `product?${none}`, { title: 'remote-check' }],
    ['DELETE', `product?${none}`],
    ['PATCH', `page?${none}`, { title: 'remote-check' }],
    ['PATCH', `profiles?${none}`, { role: 'customer' }],
    ['PATCH', `customer_order?${none}`, { status: 'declined' }],
    ['POST', 'contact_submission', { name: 'remote-check' }],
    ['DELETE', `media?${none}`],
  ];
  for (const [method, path, body] of writes) {
    assertDenied(await anon(`/rest/v1/${path}`, { method, body }), `${method} ${path}`);
  }
  return `${writes.length} refused`;
});

await step('the published content is there (the import ran)', async () => {
  const products = await anon('/rest/v1/product?select=id&limit=1');
  assert.equal(products.status, 200);
  assert.equal(products.json.length, 1, 'no products: import first (phase 9, step 3)');
  const home = await anon('/rest/v1/rpc/get_page', { method: 'POST', body: { p_slug: 'home' } });
  assert.ok(home.json?.sections?.length > 0, 'get_page("home") has no sections');
  return `${home.json.sections.length} homepage sections`;
});

await step('drafts and hidden products are invisible', async () => {
  const now = new Date().toISOString();
  const draft = `or=(published_at.is.null,published_at.gt.${now})`;
  for (const path of [
    'product?select=id&available=is.false',
    `page?select=id&${draft}`,
    `blog_post?select=id&${draft}`,
  ]) {
    const { status, json } = await anon(`/rest/v1/${path}&limit=1`);
    assert.equal(status, 200, path);
    assert.deepEqual(json, [], `${path}: rows came back`);
  }
});

// Storage -----------------------------------------------------------------

await step('Storage: anon may not upload to media', async () => {
  const { json } = await anon('/storage/v1/object/media/remote-check.png', {
    method: 'POST',
    body: PNG,
    headers: { 'Content-Type': 'image/png' },
  });
  assert.equal(String(json?.statusCode), '403', `got ${json?.statusCode} ${json?.error}`);
});

await step('Storage: an imported image is public and cached for a year', async () => {
  const { json } = await anon('/rest/v1/media?select=path&limit=1');
  assert.equal(json?.length, 1, 'no media rows: import first');
  const response = await get(`${MEDIA}${json[0].path}`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^image\//);
  assert.match(response.headers.get('cache-control') ?? '', /max-age=31536000/);
});

// Auth --------------------------------------------------------------------

await step('Auth: sign-up is open and needs a confirmed email', async () => {
  const { status, json } = await anon('/auth/v1/settings');
  assert.equal(status, 200);
  assert.equal(json.disable_signup, false, 'sign-up is disabled');
  assert.equal(json.mailer_autoconfirm, false, 'emails are confirmed automatically');
  assert.equal(json.external.email, true);
  assert.equal(json.external.anonymous_users, false);
});

await step('Auth: the captcha is on, with a real secret', async () => {
  const { json } = await anon('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: {
      email: 'nobody@example.com',
      password: 'not-a-password',
      gotrue_meta_security: { captcha_token: DUMMY_TOKEN },
    },
  });
  // The real secret refuses the dummy token; Auth passes on Cloudflare's code.
  const fix = 'push the auth settings with PRODUCTION_AUTH_CAPTCHA_SECRET set (phase 9, step 7)';
  assert.notEqual(
    json?.error_code,
    'invalid_credentials',
    `the captcha is off or has the TEST secret: ${fix}`,
  );
  assert.equal(json?.error_code, 'captcha_failed', `unexpected answer: ${json?.error_code}`);
  assert.doesNotMatch(json.msg, /secret/, `the secret is missing or wrong: ${fix}`);
  assert.match(json.msg, /invalid-input-response/, `unexpected answer: ${json.msg}`);
});

await step('admin-users: refuses callers without a user session', async () => {
  // The gateway lets the publishable key through; the function must not.
  for (const headers of [{}, { Authorization: `Bearer ${KEY}` }]) {
    const { status } = await anon('/functions/v1/admin-users', {
      method: 'POST',
      body: { action: 'unblock', userId: NOBODY },
      headers,
    });
    assert.notEqual(status, 404, 'not deployed (phase 9, step 4)');
    assert.equal(status, 401);
  }
});

// The apps ----------------------------------------------------------------

/** A page's HTML and the JavaScript it loads from its own host. */
async function bundleOf(origin) {
  const response = await get(`${origin}/`);
  assert.equal(response.status, 200, `GET / answered ${response.status}`);
  const html = await response.text();
  const sources = [...html.matchAll(/(?:src|href)="([^"]+\.js[^"]*)"/g)]
    .map((match) => new URL(match[1], `${origin}/`))
    .filter((url) => url.origin === new URL(origin).origin);
  assert.ok(sources.length > 0, 'no scripts in the page');
  const scripts = await Promise.all(
    [...new Set(sources.map(String))].map(async (url) => (await get(url)).text()),
  );
  return { response, html, code: [html, ...scripts].join('\n') };
}

/** What a wrong build-time variable would leave in the browser's code. */
function assertProductionBundle(code) {
  assert.doesNotMatch(code, /sb_secret_[\w-]{8}/, 'A SECRET KEY IS IN THE BUNDLE: revoke it now');
  assert.ok(!code.includes(TEST_SITE_KEY), "Turnstile's TEST site key is in the bundle");
  assert.ok(code.includes(SUPABASE), 'built for another Supabase URL');
}

if (SITE) {
  console.log(`\nSite: ${SITE}`);

  await step('the homepage answers, with images from this project', async () => {
    const { response, html } = await bundleOf(SITE);
    assert.ok(
      html.includes(MEDIA) || html.includes(encodeURIComponent(MEDIA)),
      'no Storage images on the homepage',
    );
    // e.g. "fra1::dub1::…": the edge region, then the function's.
    const region = response.headers.get('x-vercel-id')?.split('::').slice(0, -1).join(' → ');
    return region && `x-vercel-id: ${region}`;
  });

  await step('its bundle has the production values and no secret', async () => {
    assertProductionBundle((await bundleOf(SITE)).code);
  });

  await step('an unknown page is a real 404', async () => {
    assert.equal((await get(`${SITE}/remote-check-no-such-page`)).status, 404);
  });

  await step('keep-alive refuses a caller without the secret', async () => {
    for (const headers of [{}, { Authorization: 'Bearer undefined' }]) {
      assert.equal((await get(`${SITE}/api/keep-alive`, { headers })).status, 401);
    }
  });

  await step('orders and contact refuse a missing and a test captcha token', async () => {
    for (const path of ['/api/orders', '/api/contact']) {
      for (const captchaToken of ['', DUMMY_TOKEN]) {
        const response = await get(`${SITE}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: SITE },
          body: JSON.stringify({ captchaToken }),
        });
        const code = (await response.json().catch(() => null))?.error?.code;
        const which = captchaToken ? 'the test token (is TURNSTILE_SECRET real?)' : 'no token';
        assert.equal(code, 'CAPTCHA_FAILED', `${path}, ${which}: ${response.status} ${code}`);
      }
    }
  });

  await step('a made-up email link ends on this site', async () => {
    const response = await get(`${SITE}/auth/confirm?type=email&token_hash=remote-check`);
    assert.ok([302, 303, 307, 308].includes(response.status), `status ${response.status}`);
    const target = new URL(response.headers.get('location'), SITE);
    assert.equal(target.origin, new URL(SITE).origin);
    assert.match(target.search, /link=invalid/);
  });
} else {
  console.log('\nSite: skipped (no SITE_URL)');
}

if (ADMIN) {
  console.log(`\nAdmin: ${ADMIN}`);

  await step('the app answers, with the headers from admin/vercel.json', async () => {
    const response = await get(`${ADMIN}/`);
    assert.equal(response.status, 200);
    const csp = response.headers.get('content-security-policy') ?? '';
    assert.ok(csp.includes(`connect-src 'self' ${SUPABASE}`), 'no CSP, or for another project');
    assert.ok(csp.includes("frame-ancestors 'none'"));
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  });

  await step('its bundle has the production values and no secret', async () => {
    assertProductionBundle((await bundleOf(ADMIN)).code);
  });
} else {
  console.log('\nAdmin: skipped (no ADMIN_URL)');
}

console.log(`\n${passed} passed, ${failed} failed.`);
process.exitCode = failed ? 1 : 0;

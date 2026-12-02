// End-to-end check of the access rules (phase 3) through the real APIs of
// the LOCAL stack: PostgREST (grants, policies, the schema cache) and
// Storage (bucket limits, storage.objects policies), with the publishable
// key and the accounts from supabase/seed.sql. pgTAP tests the same rules
// inside the database; this checks nothing is lost on the way.
//
//   npm run db:start && npm run db:reset && npm run rls:smoke
//
// Not in CI: it needs the whole stack. Never point it at the remote project.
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
const { API_URL, PUBLISHABLE_KEY, SECRET_KEY } = status;
assert.match(API_URL, /^http:\/\/(127\.0\.0\.1|localhost):/, 'local stack only');

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const anon = createClient(API_URL, PUBLISHABLE_KEY, options);
const service = createClient(API_URL, SECRET_KEY, options);

const ID = {
  admin: '00000000-0000-4000-8000-000000000901',
  editor: '00000000-0000-4000-8000-000000000902',
  customerA: '00000000-0000-4000-8000-000000000903',
  customerB: '00000000-0000-4000-8000-000000000904',
};

async function signIn(name) {
  const client = createClient(API_URL, PUBLISHABLE_KEY, options);
  const { error } = await client.auth.signInWithPassword({
    email: `${name}@example.com`,
    password: 'password123',
    options: CAPTCHA,
  });
  assert.ifError(error);
  return client;
}

let passed = 0;
async function step(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

/** A PostgREST error from a refused grant or policy. */
function assertRefused(result, code = '42501') {
  assert.ok(result.error, 'expected an error');
  assert.equal(result.error.code, code, result.error.message);
}

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const stamp = Date.now();
const uploaded = `smoke/${stamp}.png`;
const orderIds = [];

const customerA = await signIn('customer-a');
const editor = await signIn('editor');
const admin = await signIn('admin');

try {
  // anon --------------------------------------------------------------------

  await step('anon: no orders, no profiles, no contact messages (permission denied)', async () => {
    for (const table of ['customer_order', 'order_item', 'profiles', 'contact_submission']) {
      assertRefused(await anon.from(table).select('id').limit(1));
    }
  });

  await step('anon: published pages only (the draft "delivery" is hidden)', async () => {
    const { data, error } = await anon.from('page').select('slug');
    assert.ifError(error);
    const slugs = data.map((p) => p.slug).sort();
    assert.deepEqual(slugs, ['about', 'home']);
  });

  await step("anon: a draft page's sections are hidden too", async () => {
    const { data, error } = await anon
      .from('page_section')
      .select('id')
      .eq('page_id', '00000000-0000-4000-8000-000000000503');
    assert.ifError(error);
    assert.equal(data.length, 0);
  });

  await step('anon: available products only, and published posts only', async () => {
    const products = await anon.from('product').select('slug');
    assert.ifError(products.error);
    assert.ok(!products.data.some((p) => p.slug === 'medivnyk'), 'unavailable product hidden');
    assert.equal(products.data.length, 5);
    const posts = await anon.from('blog_post').select('slug');
    assert.deepEqual(
      posts.data.map((p) => p.slug),
      ['we-are-open'],
    );
  });

  await step("anon: can't write content", async () => {
    assertRefused(await anon.from('product').update({ title: 'Hacked' }).eq('slug', 'borshch'));
    assertRefused(await anon.from('menu').insert({ key: 'header' }));
  });

  // customer ------------------------------------------------------------------

  await step('customer: sees only their own profile, edits their own name', async () => {
    const { data } = await customerA.from('profiles').select('id');
    assert.deepEqual(
      data.map((p) => p.id),
      [ID.customerA],
    );
    const updated = await customerA
      .from('profiles')
      .update({ name: 'Покупець А' })
      .eq('id', ID.customerA)
      .select('name');
    assert.ifError(updated.error);
    assert.equal(updated.data.length, 1);
  });

  await step("customer: can't make themselves admin (column grant, RPC)", async () => {
    assertRefused(
      await customerA.from('profiles').update({ role: 'admin' }).eq('id', ID.customerA),
    );
    const rpc = await customerA.rpc('set_user_role', { p_user_id: ID.customerA, p_role: 'admin' });
    assertRefused(rpc);
    assert.equal(rpc.error.message, 'FORBIDDEN');
  });

  await step('customer: another profile is invisible and unchanged', async () => {
    const updated = await customerA
      .from('profiles')
      .update({ name: 'Hacked' })
      .eq('id', ID.customerB)
      .select('id');
    assert.ifError(updated.error);
    assert.equal(updated.data.length, 0);
  });

  await step('customer: sees their own orders only', async () => {
    const { data, error } = await service
      .from('customer_order')
      .insert(
        [ID.customerA, ID.customerB].map((user_id) => ({
          user_id,
          name: 'Smoke',
          email: 'smoke@example.com',
          phone: '+380671234567',
          shipping_method: 'pickup',
          subtotal: 100,
        })),
      )
      .select('id, user_id');
    assert.ifError(error);
    orderIds.push(...data.map((o) => o.id));
    const own = await customerA.from('customer_order').select('user_id').in('id', orderIds);
    assert.deepEqual(
      own.data.map((o) => o.user_id),
      [ID.customerA],
    );
    const status = await customerA
      .from('customer_order')
      .update({ status: 'completed' })
      .in('id', orderIds)
      .select('id');
    assert.equal(status.data.length, 0, "can't change the status");
  });

  await step("customer: can't upload media", async () => {
    const { error } = await customerA.storage
      .from('media')
      .upload(`smoke/${stamp}-customer.png`, PNG, { contentType: 'image/png' });
    assert.ok(error, 'upload refused');
  });

  // editor --------------------------------------------------------------------

  await step('editor: sees drafts, edits content', async () => {
    const pages = await editor.from('page').select('slug');
    assert.ok(pages.data.some((p) => p.slug === 'delivery'));
    const { data, error } = await editor
      .from('product')
      .update({ title: 'Борщ український' })
      .eq('slug', 'borshch')
      .select('id');
    assert.ifError(error);
    assert.equal(data.length, 1);
  });

  await step("editor: changes an order's status, nothing else", async () => {
    const ok = await editor
      .from('customer_order')
      .update({ status: 'processing' })
      .eq('id', orderIds[0])
      .select('status');
    assert.ifError(ok.error);
    assert.equal(ok.data[0].status, 'processing');
    assertRefused(
      await editor.from('customer_order').update({ subtotal: 1 }).eq('id', orderIds[0]),
    );
  });

  await step("editor: reads contact messages, can't delete them", async () => {
    const read = await editor.from('contact_submission').select('id');
    assert.ifError(read.error);
    assert.ok(read.data.length >= 2);
    const deleted = await editor
      .from('contact_submission')
      .delete()
      .eq('id', read.data[0].id)
      .select('id');
    assert.equal(deleted.data.length, 0);
  });

  await step('editor: uploads to media; the public URL serves it', async () => {
    const { error } = await editor.storage
      .from('media')
      .upload(uploaded, PNG, { contentType: 'image/png' });
    assert.ifError(error);
    const { data } = anon.storage.from('media').getPublicUrl(uploaded);
    const response = await fetch(data.publicUrl);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/png');
  });

  await step('editor: the bucket refuses SVG and files over 10 MB', async () => {
    const svg = await editor.storage
      .from('media')
      .upload(`smoke/${stamp}.svg`, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), {
        contentType: 'image/svg+xml',
      });
    assert.ok(svg.error, 'SVG refused');
    const big = await editor.storage
      .from('media')
      .upload(`smoke/${stamp}-big.png`, Buffer.alloc(10 * 1024 * 1024 + 1), {
        contentType: 'image/png',
      });
    assert.ok(big.error, 'over 10 MB refused');
  });

  await step("editor: can't change roles", async () => {
    const rpc = await editor.rpc('set_user_role', { p_user_id: ID.customerB, p_role: 'editor' });
    assert.equal(rpc.error?.message, 'FORBIDDEN');
  });

  // admin ---------------------------------------------------------------------

  await step("admin: changes another account's role, not their own", async () => {
    const promoted = await admin.rpc('set_user_role', {
      p_user_id: ID.customerB,
      p_role: 'editor',
    });
    assert.ifError(promoted.error);
    assert.equal(promoted.data.role, 'editor');
    const back = await admin.rpc('set_user_role', { p_user_id: ID.customerB, p_role: 'customer' });
    assert.ifError(back.error);
    const own = await admin.rpc('set_user_role', { p_user_id: ID.admin, p_role: 'customer' });
    assert.equal(own.error?.message, 'OWN_ACCOUNT');
  });

  await step('admin: deletes the uploaded file; the public URL is gone', async () => {
    const { data, error } = await admin.storage.from('media').remove([uploaded]);
    assert.ifError(error);
    assert.equal(data.length, 1);
    const { data: url } = anon.storage.from('media').getPublicUrl(uploaded);
    assert.notEqual((await fetch(url.publicUrl)).status, 200);
  });
} finally {
  if (orderIds.length > 0) {
    await service.from('customer_order').delete().in('id', orderIds);
  }
  await service.storage.from('media').remove([uploaded]);
  await service.from('profiles').update({ name: 'Покупець А' }).eq('id', ID.customerA);
}

console.log(`\nAll ${passed} access checks passed.`);

// End-to-end check of the phase 4 functions through PostgREST on the LOCAL
// stack: who may call what, and the error shape the site's route handlers
// and the admin will map (S7): error.message = the code, error.details =
// the detail (JSON for PRODUCTS_UNAVAILABLE).
//
//   npm run db:start && npm run db:reset && npm run logic:smoke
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

const BORSHCH = '00000000-0000-4000-8000-000000000201';
const MEDIVNYK = '00000000-0000-4000-8000-000000000206'; // unavailable in the seed
const HOME = '00000000-0000-4000-8000-000000000501';
const order = {
  p_name: 'Смоук',
  p_email: 'smoke-order@example.com',
  p_phone: '+380671234567',
  p_shipping_method: 'pickup',
};
const orderIds = [];

const editor = await signIn('editor');
const customer = await signIn('customer-a');

try {
  await step('anon: get_page("home") resolves the seeded page', async () => {
    const { data, error } = await anon.rpc('get_page', { p_slug: 'home' });
    assert.ifError(error);
    assert.equal(data.slug, 'home');
    const featured = data.sections.find((s) => s.type === 'products' && s.source === 'featured');
    assert.ok(featured.products.length > 0);
    assert.ok(featured.products.every((p) => p.available));
  });

  await step('anon: get_page of a draft or unknown slug is null', async () => {
    for (const slug of ['delivery', 'no-such-page']) {
      const { data, error } = await anon.rpc('get_page', { p_slug: slug });
      assert.ifError(error);
      assert.equal(data, null);
    }
  });

  await step("anon and customers can't call place_order or submit_contact", async () => {
    for (const client of [anon, customer]) {
      const placed = await client.rpc('place_order', {
        ...order,
        p_items: [{ productId: BORSHCH, quantity: 1 }],
      });
      assert.equal(placed.error?.code, '42501');
      const contact = await client.rpc('submit_contact', {
        p_name: 'X',
        p_email: 'x@example.com',
        p_message: 'Hi',
      });
      assert.equal(contact.error?.code, '42501');
    }
  });

  await step('service_role: place_order prices from the database', async () => {
    const { data, error } = await service.rpc('place_order', {
      ...order,
      p_items: [{ productId: BORSHCH, quantity: 2 }],
    });
    assert.ifError(error);
    orderIds.push(data.id);
    assert.equal(data.subtotal, 25000);
    assert.equal(data.items[0].unitPrice, 12500);
  });

  await step('PRODUCTS_UNAVAILABLE: message = code, details = the bad lines as JSON', async () => {
    const { error } = await service.rpc('place_order', {
      ...order,
      p_items: [
        { productId: BORSHCH, quantity: 1 },
        { productId: MEDIVNYK, quantity: 1 },
      ],
    });
    assert.equal(error?.message, 'PRODUCTS_UNAVAILABLE');
    assert.deepEqual(JSON.parse(error.details), [
      { field: 'items.1.productId', messages: ['product is not available'] },
    ]);
  });

  await step('INVALID_ITEMS for a client-sent price', async () => {
    const { error } = await service.rpc('place_order', {
      ...order,
      p_items: [{ productId: BORSHCH, quantity: 1, price: 1 }],
    });
    assert.equal(error?.message, 'INVALID_ITEMS');
    assert.equal(error.code, '22023');
  });

  await step('hit_rate_limit: service_role only, counts per key', async () => {
    const key = `smoke:${Date.now()}`;
    const first = await service.rpc('hit_rate_limit', { p_key: key, p_max: 1, p_window: '1 hour' });
    const second = await service.rpc('hit_rate_limit', {
      p_key: key,
      p_max: 1,
      p_window: '1 hour',
    });
    assert.deepEqual([first.data, second.data], [true, false]);
    const anonHit = await anon.rpc('hit_rate_limit', { p_key: key, p_max: 1, p_window: '1 hour' });
    assert.equal(anonHit.error?.code, '42501');
  });

  await step('editor: an order status move the rules refuse → INVALID_TRANSITION', async () => {
    const { error } = await editor
      .from('customer_order')
      .update({ status: 'completed' })
      .eq('id', orderIds[0]);
    assert.equal(error?.message, 'INVALID_TRANSITION');
    assert.equal(error.details, 'An order can\'t go from "new" to "completed"');
  });

  await step(
    'editor: reorder with a stale list → ORDER_MISMATCH; customer → FORBIDDEN',
    async () => {
      const stale = await editor.rpc('reorder_page_sections', { p_page_id: HOME, p_ids: [] });
      assert.equal(stale.error?.message, 'ORDER_MISMATCH');
      const forbidden = await customer.rpc('reorder_page_sections', { p_page_id: HOME, p_ids: [] });
      assert.equal(forbidden.error?.message, 'FORBIDDEN');
    },
  );

  await step('editor: admin_product lists products with category_ids', async () => {
    const { data, error } = await editor.from('admin_product').select('slug, category_ids');
    assert.ifError(error);
    assert.equal(data.length, 6, 'unavailable ones too');
    assert.ok(data.every((p) => Array.isArray(p.category_ids)));
    const forCustomer = await customer.from('admin_product').select('id');
    assert.equal(forCustomer.data.length, 0);
  });
} finally {
  if (orderIds.length > 0) {
    await service.from('customer_order').delete().in('id', orderIds);
  }
}

console.log(`\nAll ${passed} logic checks passed.`);

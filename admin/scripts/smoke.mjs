/*
 * A browser smoke test of the admin app against the local Supabase stack,
 * with the Chrome installed on this machine (puppeteer-core downloads
 * nothing). The site's view of the data is checked through PostgREST, as
 * the site reads it (anonymous, the publishable key).
 *
 * IT CHANGES DATA: a product price and image, the homepage's section order
 * and a new section, the header menu's order, two orders' status, a
 * message, the settings, an account's block (undone), and it uploads
 * images. Run it only against the local stack, then `npm run db:reset` or
 * re-run the phase 6 import.
 *
 *   npm run dev   # http://localhost:5173/, in another terminal
 *   SMOKE_THROWAWAY_DATABASE=yes npm run smoke
 *
 * The seeded accounts (supabase/seed.sql) sign in: admin@, editor@,
 * customer-a@ and customer-b@example.com, password123. The Turnstile test
 * key (VITE_TURNSTILE_SITE_KEY) passes by itself.
 *
 * Exits 1 on the first failed step, or when the page logged an error.
 */
import { execFileSync } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import puppeteer from 'puppeteer-core';

const {
  ADMIN_URL = 'http://localhost:5173/',
  SUPABASE_URL = 'http://127.0.0.1:54321',
  ADMIN_EMAIL = 'admin@example.com',
  EDITOR_EMAIL = 'editor@example.com',
  CUSTOMER_EMAIL = 'customer-a@example.com',
  TARGET_EMAIL = 'customer-b@example.com',
  PASSWORD = 'password123',
  CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  SMOKE_THROWAWAY_DATABASE,
  SCREENSHOTS,
} = process.env;

if (SMOKE_THROWAWAY_DATABASE !== 'yes') {
  console.error(
    'Set SMOKE_THROWAWAY_DATABASE=yes: it writes data (local stack only).',
  );
  process.exit(2);
}
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(SUPABASE_URL)) {
  console.error('The local stack only.');
  process.exit(2);
}

/** The publishable key, from the running stack. */
/** The local stack's keys (the secret one only places this run's test orders). */
const { PUBLISHABLE_KEY, SECRET_KEY } = JSON.parse(
  execFileSync('npx', ['supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    cwd: new URL('../..', import.meta.url),
  }),
);
const options = { auth: { persistSession: false, autoRefreshToken: false } };
/** What a visitor of the site reads. */
const visitor = createClient(SUPABASE_URL, PUBLISHABLE_KEY, options);
/** The admin, from Node: to change an order "in another tab". */
const adminApi = createClient(SUPABASE_URL, PUBLISHABLE_KEY, options);
await adminApi.auth.signInWithPassword({
  email: ADMIN_EMAIL,
  password: PASSWORD,
  options: { captchaToken: 'XXXX.DUMMY.TOKEN.XXXX' },
});

/** Makes every value this run types new, so each form really changes. */
const RUN = String(Date.now()).slice(-6);
const problems = [];
/** 4xx answers steps expect (`method path status`, matched); anything else is a problem. */
const expected = [];
const unexpected = [];

const browser = await puppeteer.launch({
  executablePath: CHROME_PATH,
  headless: true,
});
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 1000 });
function watch(target) {
  target.on('console', (m) => {
    // Failed requests are judged by their responses (below), not this line.
    // react-admin logs a failed save as "HttpError: …": steps that expect
    // one register its response (`expected`), which is what's judged.
    if (
      m.type() === 'error' &&
      !m.text().startsWith('Failed to load resource') &&
      !m.text().startsWith('HttpError:')
    ) {
      problems.push(`console: ${m.text().slice(0, 300)}`);
    }
  });
  target.on('response', (res) => {
    if (res.status() < 400) return;
    const key = `${res.request().method()} ${new URL(res.url()).pathname} ${res.status()}`;
    if (res.status() >= 500 || !expected.some((pattern) => pattern.test(key))) {
      unexpected.push(key);
    }
  });
  target.on('pageerror', (e) =>
    problems.push(`page error: ${e.message.slice(0, 300)}`),
  );
}
watch(page);

let step = 0;
async function check(name, run) {
  step += 1;
  try {
    await run();
    console.log(`ok  ${step}. ${name}`);
    if (SCREENSHOTS)
      await page.screenshot({ path: `${SCREENSHOTS}/${step}.png` });
  } catch (error) {
    console.log(`BAD ${step}. ${name}: ${error.message}`);
    if (SCREENSHOTS)
      await page.screenshot({ path: `${SCREENSHOTS}/${step}-failed.png` });
    await browser.close();
    process.exit(1);
  }
}

const text = (target = page) => target.evaluate(() => document.body.innerText);
const go = (hash) =>
  page.goto(`${ADMIN_URL}#${hash}`, { waitUntil: 'domcontentloaded' });
/** Text on the page, in any case (innerText follows CSS: buttons are upper-case). */
const waitForText = (needle, timeout = 10_000, target = page) =>
  target.waitForFunction(
    (n) => document.body.innerText.toLowerCase().includes(n.toLowerCase()),
    { timeout },
    needle,
  );
/** Clicks the first button or link whose text or aria-label is `label`. */
async function click(label, target = page) {
  const handle = await target.waitForFunction(
    (l) =>
      [
        ...document.querySelectorAll(
          'button, a, [role="button"], [role="menuitem"], li',
        ),
      ].find(
        (el) =>
          !el.disabled &&
          (el.getAttribute('aria-label') === l ||
            el.innerText?.trim().toLowerCase() === l.toLowerCase()),
      ),
    { timeout: 10_000 },
    label,
  );
  await handle.asElement().click();
}
async function fill(selector, value, target = page) {
  await target.waitForSelector(selector);
  await target.focus(selector);
  // Select what is there, so typing replaces it.
  await target.$eval(selector, (el) => el.select());
  await target.keyboard.press('Backspace');
  await target.type(selector, value);
}

/** Signs in on `target`: email, password, the Turnstile test widget, submit. */
async function signIn(target, email) {
  await target.goto(ADMIN_URL, { waitUntil: 'domcontentloaded' });
  await fill('input[name="email"]', email, target);
  await fill('input[name="password"]', PASSWORD, target);
  // The submit button is enabled once Turnstile has passed.
  await target.waitForSelector('button[type="submit"]:not([disabled])', {
    timeout: 20_000,
  });
  await target.click('button[type="submit"]');
}

/** One PostgREST answer as a visitor sees it, or throws. */
async function siteRows(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}
const homeSections = async () =>
  (await siteRows(visitor.rpc('get_page', { p_slug: 'home' }))).sections;

/** A list's first row, clicked on its first cell (the middle may be a link). */
const FIRST_ROW = 'table tbody tr td:first-child';
/** Waits for a list's rows by one of its own columns. */
const listRows = (column) =>
  page.waitForSelector(`table tbody tr td.column-${column}`);
/** The id at the end of the current URL (`#/products/<id>`). */
const currentId = () => page.evaluate(() => location.hash.split('/')[2]);
/** Opens the first row of a list whose text includes `needle`. */
async function openRow(needle) {
  const row = await page.waitForFunction(
    (n) =>
      [...document.querySelectorAll('table tbody tr')].find((tr) =>
        tr.innerText.includes(n),
      ),
    { timeout: 10_000 },
    needle,
  );
  await row.asElement().click();
}
const inputValue = (selector) => page.$eval(selector, (el) => el.value);
async function save() {
  // Not while a dialog (the image picker) is still fading out over it.
  await page.waitForSelector('[role="dialog"]', { hidden: true });
  await page.click('button[type="submit"]');
}

/** A JPEG of `width`×`height`, made with macOS's sips from a 1×1 one. */
const JPEG_1PX = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
  'base64',
);
const scratch = await mkdtemp(join(tmpdir(), 'admin-smoke-'));
async function jpeg(name, width, height) {
  const path = join(scratch, name);
  await writeFile(path, JPEG_1PX);
  execFileSync('sips', ['-z', String(height), String(width), path], {
    stdio: 'ignore',
  });
  return path;
}

// ---------------------------------------------------------------------------

await check('a customer account is refused', async () => {
  await signIn(page, CUSTOMER_EMAIL);
  await waitForText('no access to the admin');
});

await check('signs in as the admin', async () => {
  await signIn(page, ADMIN_EMAIL);
  await waitForText('Latest orders');
});

await check('the dashboard counts orders and messages', async () => {
  const body = await text();
  for (const tile of ['New orders', 'Orders today', 'New messages']) {
    if (!body.includes(tile)) throw new Error(`no "${tile}" tile`);
  }
});

await check('stays signed in after a reload', async () => {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForText('Latest orders');
});

let uploadedName;
await check(
  'uploads a big image: stored at most 2560 px wide, as a new file',
  async () => {
    await go('/media/create');
    uploadedName = `smoke-${RUN}.jpg`;
    const path = await jpeg(uploadedName, 3000, 1500);
    const input = await page.waitForSelector('input[type="file"]');
    await input.uploadFile(path);
    await fill('input[name="alt"]', 'Smoke test image');
    await fill('input[name="folder"]', 'smoke');
    await save();
    await page.waitForFunction(() => location.hash === '#/media', {
      timeout: 15_000,
    });
    await waitForText(uploadedName);
    const [row] = await siteRows(
      visitor
        .from('media')
        .select('path, width, height, mime')
        .eq('name', uploadedName),
    );
    if (row.width !== 2560 || row.height !== 1280)
      throw new Error(`stored ${row.width}×${row.height}`);
    const file = await fetch(
      `${SUPABASE_URL}/storage/v1/object/public/media/${row.path}`,
    );
    if (!file.ok) throw new Error(`the file answers ${file.status}`);
    if (file.headers.get('cache-control') !== 'max-age=31536000') {
      throw new Error(`cache-control ${file.headers.get('cache-control')}`);
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.includes(Buffer.from('Exif')))
      throw new Error('EXIF left in the file');
  },
);

await check(
  'edits a product: price in hryvnias, an image from the picker; the site follows',
  async () => {
    await go('/products');
    await listRows('price');
    await page.click(FIRST_ROW);
    await page.waitForSelector('input[name="price"]');
    const slug = await inputValue('input[name="slug"]');
    const price = `1${RUN.slice(-2)}.50`;
    await fill('input[name="price"]', price);
    await click(
      await page.evaluate(() =>
        document.body.innerText.toLowerCase().includes('change…')
          ? 'Change…'
          : 'Choose…',
      ),
    );
    await waitForText('Choose an image');
    await page.waitForSelector('[role="dialog"] button[title]');
    await page.click('[role="dialog"] button[title]');
    await save();
    await page.waitForFunction(() => location.hash === '#/products', {
      timeout: 10_000,
    });
    const [product] = await siteRows(
      visitor.from('product').select('price, image_id').eq('slug', slug),
    );
    if (product.price !== Number(price.replace('.', ''))) {
      throw new Error(`the site shows ${product.price}, not ${price} ₴`);
    }
    if (!product.image_id) throw new Error('no image on the site');
  },
);

await check(
  "changes a product's categories (set_product_categories)",
  async () => {
    await go('/products');
    await listRows('price');
    await page.click(FIRST_ROW);
    const id = await currentId();
    await page.waitForSelector('input[name="price"]');
    const before = await siteRows(
      visitor
        .from('product_to_category')
        .select('category_id')
        .eq('product_id', id),
    );
    // Remove every chip: the product then has no category.
    // A DOM click: the delete icon is an SVG, which Puppeteer won't click.
    for (let i = 0; i < 20; i += 1) {
      const removed = await page.evaluate(() => {
        const icon = document.querySelector(
          '.MuiAutocomplete-root .MuiChip-deleteIcon',
        );
        icon?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        return Boolean(icon);
      });
      if (!removed) break;
    }
    await save();
    await page.waitForFunction(() => location.hash === '#/products', {
      timeout: 10_000,
    });
    const after = await siteRows(
      visitor
        .from('product_to_category')
        .select('category_id')
        .eq('product_id', id),
    );
    if (after.length !== 0) throw new Error(`still ${after.length} categories`);
    // Put them back, through the same RPC the admin uses.
    const { error } = await adminApi.rpc('set_product_categories', {
      p_product_id: id,
      p_category_ids: before.map((r) => r.category_id),
    });
    if (error) throw new Error(error.message);
  },
);

await check('shows a database check error under its field', async () => {
  await go('/products');
  await listRows('price');
  await page.click(FIRST_ROW);
  await page.waitForSelector('input[name="slug"]');
  expected.push(/^PATCH \/rest\/v1\/product 400$/);
  await fill('input[name="slug"]', 'Not A Slug');
  await save();
  await waitForText('Not allowed here');
});

await check('reorders the homepage sections; the site follows', async () => {
  const before = (await homeSections()).map((s) => s.id);
  await go('/pages?filter=%7B%22q%22%3A%22home%22%7D');
  await openRow('home');
  await waitForText('Sections');
  await page.waitForSelector('button[aria-label="Move down"]:not([disabled])');
  await page.click('button[aria-label="Move down"]:not([disabled])');
  for (let i = 0; i < 50; i += 1) {
    const after = (await homeSections()).map((s) => s.id);
    if (after[0] === before[1] && after[1] === before[0]) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('order unchanged');
});

await check(
  'edits a section: JSON and back, a new title; the site follows',
  async () => {
    await page.click('a[aria-label="Edit"]');
    await page.waitForFunction(() =>
      document.body.innerText.includes('Edit as JSON'),
    );
    const sectionId = await currentId();
    await page.click('.MuiSwitch-input');
    await page.waitForFunction(() =>
      [...document.querySelectorAll('textarea')].some((t) =>
        t.value.trim().startsWith('{'),
      ),
    );
    const json = await page.$$eval('textarea', (all) =>
      all.map((t) => t.value).find((v) => v.trim().startsWith('{')),
    );
    JSON.parse(json);
    await page.click('.MuiSwitch-input');
    await fill('input[name="data.title"]', `Smoke title ${RUN}`);
    await save();
    await waitForText('Sections');
    const section = (await homeSections()).find((s) => s.id === sectionId);
    if (section?.title !== `Smoke title ${RUN}`)
      throw new Error(`the site shows "${section?.title}"`);
  },
);

await check('adds a promo section to the homepage, last', async () => {
  const count = (await homeSections()).length;
  await page.waitForSelector('[role="combobox"]');
  await page.focus('[role="combobox"]');
  await page.keyboard.press('ArrowDown');
  const option = await page.waitForFunction(() =>
    [...document.querySelectorAll('li[role="option"]')].find(
      (li) => li.innerText === 'Promo',
    ),
  );
  await option.evaluate((li) => li.click());
  await page.waitForSelector('[role="listbox"]', { hidden: true });
  await page.waitForSelector('.MuiBackdrop-root', { hidden: true });
  await page.waitForSelector('button[aria-label="Add"]:not([disabled])');
  await page.click('button[aria-label="Add"]');
  await page.waitForSelector('input[name="data.title"]');
  await fill('input[name="data.title"]', `Smoke promo ${RUN}`);
  await save();
  await waitForText('Sections');
  const sections = await homeSections();
  if (sections.length !== count + 1 || sections.at(-1).type !== 'promo') {
    throw new Error('the site does not show the new section last');
  }
});

await check('reorders the header menu; the site follows', async () => {
  const titles = async () =>
    (
      await siteRows(
        visitor
          .from('menu_item')
          .select('title, menu!inner(key)')
          .eq('menu.key', 'header')
          .order('item_group')
          .order('position'),
      )
    )
      .map((r) => r.title)
      .join('|');
  const before = await titles();
  await go('/menus');
  await openRow('header');
  await page.waitForSelector('button[aria-label="Move down"]:not([disabled])');
  await page.click('button[aria-label="Move down"]:not([disabled])');
  for (let i = 0; i < 50; i += 1) {
    if ((await titles()) !== before) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('menu order unchanged');
});

await check(
  'places two test orders and a message (as the site would)',
  async () => {
    // The steps below need two orders in status "new" and an unhandled message.
    const service = createClient(SUPABASE_URL, SECRET_KEY, options);
    const [product] = await siteRows(
      visitor.from('product').select('id').eq('available', true).limit(1),
    );
    for (let i = 0; i < 2; i += 1) {
      const { error } = await service.rpc('place_order', {
        p_items: [{ productId: product.id, quantity: 1 }],
        p_name: `Smoke ${RUN}`,
        p_email: 'smoke@example.com',
        p_phone: '0671234567',
        p_shipping_method: 'pickup',
      });
      if (error) throw new Error(error.message);
    }
    const { error } = await service.rpc('submit_contact', {
      p_name: `Smoke ${RUN}`,
      p_email: 'smoke@example.com',
      p_message: 'A smoke-test message',
    });
    if (error) throw new Error(error.message);
  },
);

await check('moves a new order to processing', async () => {
  await go('/orders?filter=%7B%22status%22%3A%22new%22%7D');
  await listRows('number');
  await page.click(FIRST_ROW);
  await click('Start processing');
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('.MuiChip-label')].some(
        (c) => c.innerText === 'processing',
      ),
    { timeout: 10_000 },
  );
});

await check(
  'an order changed meanwhile (another tab) is not overwritten',
  async () => {
    await go('/orders?filter=%7B%22status%22%3A%22new%22%7D');
    await listRows('number');
    await page.click(FIRST_ROW);
    await page.waitForFunction(() =>
      document.body.innerText.toLowerCase().includes('start processing'),
    );
    const id = await currentId();
    // "Another tab": the same move, from Node.
    const { error } = await adminApi
      .from('customer_order')
      .update({ status: 'processing' })
      .eq('id', id);
    if (error) throw new Error(error.message);
    await click('Decline');
    await page.waitForSelector('[role="dialog"]');
    await click('Confirm');
    await waitForText('changed meanwhile');
  },
);

await check('marks a message handled', async () => {
  await go('/contact-messages');
  await listRows('handled');
  await page.click(FIRST_ROW);
  await click('Mark handled');
  await waitForText('Mark as new');
});

await check('changes the site settings; the site follows', async () => {
  await go('/settings');
  await page.waitForSelector('input[name="phone"]');
  await fill('input[name="phone"]', `+380 44 ${RUN}`);
  await save();
  for (let i = 0; i < 50; i += 1) {
    const [settings] = await siteRows(
      visitor.from('site_settings').select('phone'),
    );
    if (settings.phone === `+380 44 ${RUN}`) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('the site shows the old phone');
});

await check(
  'blocks and unblocks an account (the admin-users function)',
  async () => {
    const [target] = await siteRows(
      adminApi.from('profiles').select('id').eq('email', TARGET_EMAIL),
    );
    // Start unblocked, even after a run that stopped half-way.
    await adminApi.functions.invoke('admin-users', {
      body: { action: 'unblock', userId: target.id },
    });
    const signInError = async () =>
      (
        await createClient(
          SUPABASE_URL,
          PUBLISHABLE_KEY,
          options,
        ).auth.signInWithPassword({
          email: TARGET_EMAIL,
          password: PASSWORD,
          options: { captchaToken: 'XXXX.DUMMY.TOKEN.XXXX' },
        })
      ).error?.code ?? null;
    const stage = async (name, run) => {
      try {
        await run();
      } catch (error) {
        const buttons = await page.evaluate(() =>
          [...document.querySelectorAll('button')]
            .map((b) => b.innerText.trim())
            .filter(Boolean)
            .join(', '),
        );
        throw new Error(
          `${name}: ${error.message} (buttons: ${buttons}; sign-in: ${(await signInError()) ?? 'ok'})`,
        );
      }
    };

    await go(`/users/${target.id}`);
    await stage('the Block button', () => click('Block'));
    await stage('the confirmation', async () => {
      await page.waitForSelector('[role="dialog"]');
      await click('Confirm');
    });
    await stage('blocked', async () => {
      await page.waitForFunction(
        () => document.body.innerText.toLowerCase().includes('unblock'),
        { timeout: 15_000 },
      );
      const code = await signInError();
      if (code !== 'user_banned') throw new Error(`sign-in: ${code ?? 'ok'}`);
    });
    await stage('unblocked', async () => {
      // The confirmation's closing overlay would take the click.
      await page.waitForSelector('[role="dialog"]', { hidden: true });
      await page.waitForSelector('.MuiBackdrop-root', { hidden: true });
      await click('Unblock');
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll('button')].some(
            (b) => b.innerText.trim().toLowerCase() === 'block',
          ),
        { timeout: 15_000 },
      );
      const code = await signInError();
      if (code) throw new Error(`sign-in: ${code}`);
    });
  },
);

await check('the audit log names who changed what (admins only)', async () => {
  const [{ name }] = await siteRows(
    adminApi.from('profiles').select('name').eq('email', ADMIN_EMAIL),
  );
  for (const table of ['product', 'customer_order', 'site_settings']) {
    await go(
      `/audit-log?filter=${encodeURIComponent(JSON.stringify({ table_name: table }))}`,
    );
    await listRows('table_name');
    // The newest entry of the table: this run's change, by this admin.
    const first = await page.$eval('table tbody tr', (tr) => tr.innerText);
    if (!first.includes(name))
      throw new Error(`${table}: the latest entry doesn't name the admin`);
  }
});

await check('an editor sees neither accounts nor the audit log', async () => {
  const context = await browser.createBrowserContext();
  const editor = await context.newPage();
  watch(editor);
  await signIn(editor, EDITOR_EMAIL);
  await waitForText('Latest orders', 15_000, editor);
  const menu = await text(editor);
  if (menu.includes('Accounts')) throw new Error('the editor sees Accounts');
  if (menu.includes('Audit log'))
    throw new Error('the editor sees the audit log');
  await context.close();
});

await browser.close();
if (problems.length || unexpected.length) {
  console.log(
    `BAD the page reported problems:\n  ${[...problems, ...unexpected.map((r) => `unexpected answer: ${r}`)].join('\n  ')}`,
  );
  process.exit(1);
}
console.log('All steps passed, no console errors.');

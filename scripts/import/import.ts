// Phase 6: copies the Nest data (restored from the dump into the staging
// container, scripts/import/source.mjs) into a Supabase project, keeping
// every id, then checks the copy against the source.
//
//   npm run import -- [--dry-run] [--replace] [--check] [--uploads <dir>] [--remote]
//
//   --dry-run   pre-flight only: everything is inserted in a transaction that
//               is rolled back; nothing is written anywhere
//   --replace   replace an earlier import (content tables, the source's users
//               and files); other Auth users are never touched
//   --check     only the checks, against what is already in the target
//   --uploads   the folder with the files (default api/uploads)
//   --remote    allow a target that isn't this machine (phase 9)
//
// Settings: scripts/import/.env.local (see .env.example). Prints counts, ids
// and warnings only: never names, emails, phones, addresses or text.
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import { compareRows, describePgError, sectionOrder } from './lib/checks.ts';
import {
  buildPlan,
  keyOf,
  rowKey,
  TABLES,
  type ImportPlan,
  type Row,
  type SourceData,
  type Table,
} from './lib/map.ts';
import { buildUploadMap, type SourceMedia } from './lib/uploads.ts';

// Timestamps as Postgres prints them: a JS Date would drop the microseconds.
for (const oid of [1082, 1114, 1184]) pg.types.setTypeParser(oid, (value: string) => value);

/** Blocked accounts: Auth has no "forever" (phase 8's admin uses the same). */
const BAN_DURATION = '876000h';
const UPLOAD_CONCURRENCY = 4;

const { values: args } = parseArgs({
  options: {
    'dry-run': { type: 'boolean', default: false },
    replace: { type: 'boolean', default: false },
    check: { type: 'boolean', default: false },
    uploads: { type: 'string', default: 'api/uploads' },
    remote: { type: 'boolean', default: false },
  },
});

function env(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set (scripts/import/.env.local)`);
  return value;
}

function isLocal(url: string): boolean {
  return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(new URL(url).hostname);
}

type Column = { name: string; type: string };
type Columns = Record<Table, Column[]>;

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

async function readSource(source: pg.Client): Promise<SourceData> {
  const data = {} as SourceData;
  for (const table of [...TABLES, 'app_user'] as const) {
    const order = table === 'app_user' ? ['id'] : keyOf(table);
    const { rows } = await source.query(
      `select * from public.${quote(table)} order by ${order.map(quote).join(', ')}`,
    );
    data[table] = rows;
  }
  return data;
}

async function readColumns(target: pg.Client): Promise<Columns> {
  const { rows } = await target.query<{
    table_name: Table;
    column_name: string;
    data_type: string;
  }>(
    `select table_name, column_name, data_type from information_schema.columns
     where table_schema = 'public' and table_name = any($1) order by ordinal_position`,
    [TABLES],
  );
  const columns = Object.fromEntries(TABLES.map((table) => [table, [] as Column[]])) as Columns;
  for (const row of rows)
    columns[row.table_name].push({ name: row.column_name, type: row.data_type });
  return columns;
}

async function insertRow(
  client: pg.Client,
  table: Table,
  columns: Column[],
  row: Row,
): Promise<void> {
  const values = columns.map(({ name, type }) =>
    (type === 'jsonb' || type === 'json') && row[name] != null
      ? JSON.stringify(row[name])
      : row[name],
  );
  const overriding = table === 'customer_order' ? 'overriding system value ' : '';
  await client.query(
    `insert into public.${quote(table)} (${columns.map((c) => quote(c.name)).join(', ')}) ${overriding}values (${columns.map((_, i) => `$${i + 1}`).join(', ')})`,
    values,
  );
}

async function updateProfile(client: pg.Client, user: ImportPlan['users'][number]): Promise<void> {
  const { rowCount } = await client.query(
    'update public.profiles set name = $2, role = $3, phone = $4, address = $5, created_at = $6 where id = $1',
    [user.id, user.name, user.role, user.phone, user.address, user.createdAt],
  );
  if (rowCount !== 1) throw new Error('no profile was created for the account');
}

async function truncateContent(client: pg.Client): Promise<void> {
  await client.query(`truncate table ${TABLES.map((t) => `public.${quote(t)}`).join(', ')}`);
}

async function restartOrderNumbers(client: pg.Client): Promise<void> {
  const { rows } = await client.query<{ next: number }>(
    'select coalesce(max(number), 0) + 1 as next from public.customer_order',
  );
  await client.query(
    `alter table public.customer_order alter column number restart with ${Number(rows[0]!.next)}`,
  );
}

/** The columns written for a table: the target's that the plan fills (pre-flight checks it's all of them). */
function writeColumns(plan: ImportPlan, columns: Columns, table: Table): Column[] {
  const first = plan.tables[table][0] ?? {};
  return columns[table].filter(({ name }) => name in first);
}

// Pre-flight ---------------------------------------------------------------

interface Existing {
  /** Source users already in Auth under the same id. */
  sameId: Set<string>;
}

async function preflight(
  target: pg.Client,
  data: SourceData,
  plan: ImportPlan,
  columns: Columns,
  uploadsDir: string,
): Promise<{ problems: string[]; existing: Existing }> {
  const problems: string[] = [];

  // Columns: nothing from the source may be dropped silently.
  for (const table of TABLES) {
    const known = new Set(columns[table].map((c) => c.name));
    const unknown = new Set(
      plan.tables[table].flatMap((row) => Object.keys(row)).filter((name) => !known.has(name)),
    );
    for (const name of unknown) problems.push(`${table}.${name}: no such column in the target`);
    const missing = columns[table].filter(
      (c) => plan.tables[table].length > 0 && !(c.name in plan.tables[table][0]!),
    );
    for (const column of missing)
      problems.push(`${table}.${column.name}: not filled by the import`);
  }

  // Files: every media row's file; files nobody references are reported.
  for (const file of plan.files) {
    const found = await stat(join(uploadsDir, file.file)).catch(() => null);
    if (!found?.isFile())
      problems.push(`media ${file.mediaId}: its file is not in ${args.uploads}`);
  }
  const referenced = buildUploadMap(data.media as unknown as SourceMedia[]);
  const onDisk = (await readdir(uploadsDir)).filter((name) => !name.startsWith('.'));
  const orphans = onDisk.filter((name) => !referenced.has(name)).length;
  if (orphans > 0)
    plan.warnings.push(
      `${orphans} file(s) in ${args.uploads} belong to no media row: not uploaded`,
    );

  // Target: empty, or --replace.
  for (const table of TABLES) {
    const { rows } = await target.query<{ n: number }>(
      `select count(*)::int as n from public.${quote(table)}`,
    );
    if (rows[0]!.n > 0 && !args.replace) {
      problems.push(
        `target ${table} has ${rows[0]!.n} row(s): use --replace (after \`npm run db:reset\` locally)`,
      );
    }
  }

  // Auth: a source email under another id can't be imported.
  const ids = plan.users.map((u) => u.id);
  const emails = plan.users.map((u) => u.email.toLowerCase());
  const { rows: accounts } = await target.query<{ id: string; email: string }>(
    'select id, lower(email) as email from auth.users where id = any($1::uuid[]) or lower(email) = any($2)',
    [ids, emails],
  );
  const sameId = new Set<string>();
  for (const user of plan.users) {
    const byId = accounts.find((a) => a.id === user.id);
    const byEmail = accounts.find((a) => a.email === user.email.toLowerCase());
    if (byEmail && byEmail.id !== user.id) {
      problems.push(`user ${user.id}: its email belongs to another account (${byEmail.id})`);
    }
    if (byId) {
      sameId.add(user.id);
      if (!args.replace) problems.push(`user ${user.id}: already in Auth: use --replace`);
    }
  }

  // Constraint dry run: everything inserted, every failure collected, then
  // rolled back. Users go straight into auth.users (as seed.sql does), so
  // handle_new_user and the foreign keys run as they will for real.
  if (problems.length === 0) {
    await target.query('begin');
    try {
      if (args.replace) {
        await target.query('delete from auth.users where id = any($1::uuid[])', [ids]);
        await truncateContent(target);
      }
      const attempt = async (
        what: string,
        table: Table | 'profiles' | 'auth.users',
        run: () => Promise<void>,
      ) => {
        await target.query('savepoint row');
        try {
          await run();
          await target.query('release savepoint row');
        } catch (error) {
          await target.query('rollback to savepoint row');
          problems.push(`${what}: ${describePgError(error, table)}`);
        }
      };

      for (const user of plan.users) {
        await attempt(`auth.users ${user.id}`, 'auth.users', async () => {
          await target.query(
            `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
               raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
             values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', lower($2), $3, now(),
               '{"provider":"email","providers":["email"]}', jsonb_build_object('name', $4::text), now(), now())`,
            [user.id, user.email, user.passwordHash, user.name],
          );
        });
        await attempt(`profiles ${user.id}`, 'profiles', () => updateProfile(target, user));
      }
      for (const table of TABLES) {
        const cols = writeColumns(plan, columns, table);
        for (const row of plan.tables[table]) {
          await attempt(`${table} ${rowKey(table, row)}`, table, () =>
            insertRow(target, table, cols, row),
          );
        }
      }
      await restartOrderNumbers(target);

      // Read back inside the transaction: the rows must round-trip exactly.
      if (problems.length === 0) {
        for (const table of TABLES) {
          const { rows } = await target.query(`select * from public.${quote(table)}`);
          problems.push(
            ...compareRows(
              table,
              plan.tables[table],
              rows,
              writeColumns(plan, columns, table).map((c) => c.name),
            ),
          );
        }
      }
    } finally {
      await target.query('rollback');
    }
  }

  return { problems, existing: { sameId } };
}

// Write --------------------------------------------------------------------

async function write(
  target: pg.Client,
  admin: SupabaseClient,
  plan: ImportPlan,
  columns: Columns,
  existing: Existing,
  uploadsDir: string,
): Promise<void> {
  if (args.replace) {
    for (const id of existing.sameId) {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error)
        throw new Error(
          `user ${id}: delete failed: ${error.status} ${error.code ?? ''} ${error.message}`,
        );
    }
    const paths = plan.files.map((f) => f.path);
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await admin.storage.from('media').remove(paths.slice(i, i + 100));
      if (error) throw new Error(`storage: removing earlier files failed: ${error.message}`);
    }
  }

  for (const user of plan.users) {
    const { error } = await admin.auth.admin.createUser({
      id: user.id,
      email: user.email,
      password_hash: user.passwordHash,
      email_confirm: true,
      user_metadata: { name: user.name },
    });
    if (error)
      throw new Error(
        `user ${user.id}: create failed: ${error.status} ${error.code ?? ''} ${error.message}`,
      );
    if (user.blocked) {
      const ban = await admin.auth.admin.updateUserById(user.id, { ban_duration: BAN_DURATION });
      if (ban.error) throw new Error(`user ${user.id}: ban failed: ${ban.error.message}`);
    }
  }
  console.log(
    `  auth users           ${plan.users.length} created (${plan.users.filter((u) => u.blocked).length} banned)`,
  );

  const queue = [...plan.files];
  const worker = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      const body = await readFile(join(uploadsDir, file.file));
      const { error } = await admin.storage.from('media').upload(file.path, body, {
        contentType: file.mime,
        cacheControl: '31536000',
        upsert: true,
      });
      if (error) throw new Error(`media ${file.mediaId}: upload failed: ${error.message}`);
    }
  };
  await Promise.all(Array.from({ length: UPLOAD_CONCURRENCY }, worker));
  console.log(`  storage objects      ${plan.files.length} uploaded`);

  await target.query('begin');
  try {
    if (args.replace) await truncateContent(target);
    for (const user of plan.users) await updateProfile(target, user);
    for (const table of TABLES) {
      const cols = writeColumns(plan, columns, table);
      for (const row of plan.tables[table]) {
        try {
          await insertRow(target, table, cols, row);
        } catch (error) {
          throw new Error(`${table} ${rowKey(table, row)}: ${describePgError(error, table)}`);
        }
      }
    }
    await restartOrderNumbers(target);
    await target.query('commit');
  } catch (error) {
    await target.query('rollback');
    throw new Error(
      `the database transaction failed and was rolled back (users and files are in: fix the cause, then rerun with --replace)\n  ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

// Checks -------------------------------------------------------------------

async function checks(
  target: pg.Client,
  anon: SupabaseClient,
  data: SourceData,
  plan: ImportPlan,
  columns: Columns,
): Promise<string[]> {
  const problems: string[] = [];
  const report = (label: string, value: string | number) =>
    console.log(`  ${label.padEnd(22)} ${value}`);

  // Every row and every column, as planned.
  const targetRows = {} as Record<Table, Row[]>;
  for (const table of TABLES) {
    const { rows } = await target.query(`select * from public.${quote(table)}`);
    targetRows[table] = rows;
    problems.push(
      ...compareRows(
        table,
        plan.tables[table],
        rows,
        writeColumns(plan, columns, table).map((c) => c.name),
      ),
    );
    report(table, `${rows.length} / ${data[table].length}`);
  }

  // Accounts: confirmed, same password hash, banned if blocked, profile as the source.
  const { rows: accounts } = await target.query(
    `select u.id, u.encrypted_password, lower(u.email) as email, u.email_confirmed_at is not null as confirmed,
            coalesce(u.banned_until > now(), false) as banned, p.role::text as role, p.name, p.phone, p.address,
            p.created_at
     from auth.users as u left join public.profiles as p on p.id = u.id
     where u.id = any($1::uuid[])`,
    [plan.users.map((u) => u.id)],
  );
  for (const user of plan.users) {
    const account = accounts.find((a) => a.id === user.id);
    if (!account) {
      problems.push(`user ${user.id}: missing`);
      continue;
    }
    const different = [
      account.encrypted_password !== user.passwordHash && 'password hash',
      account.email !== user.email.toLowerCase() && 'email',
      !account.confirmed && 'not confirmed',
      account.banned !== user.blocked && 'ban',
      account.role !== user.role && 'role',
      account.name !== user.name && 'name',
      account.phone !== user.phone && 'phone',
      account.address !== user.address && 'address',
      account.created_at !== user.createdAt && 'created_at',
    ].filter(Boolean);
    if (different.length > 0) problems.push(`user ${user.id}: different ${different.join(', ')}`);
  }
  report(
    'auth users',
    `${accounts.length} / ${plan.users.length} (same password hashes, roles, bans)`,
  );

  // Files: an object for every media row.
  const { rows: objects } = await target.query<{ name: string }>(
    "select name from storage.objects where bucket_id = 'media'",
  );
  const names = new Set(objects.map((o) => o.name));
  const missingFiles = plan.files.filter((f) => !names.has(f.path));
  for (const file of missingFiles) problems.push(`media ${file.mediaId}: no Storage object`);
  report('storage objects', `${plan.files.length - missingFiles.length} / ${plan.files.length}`);

  // Links: none left to /uploads/, unless reported as unknown files.
  let leftover = 0;
  for (const table of TABLES) {
    for (const { name, type } of columns[table]) {
      if (
        !['text', 'character varying', 'jsonb'].includes(type) ||
        (table === 'media' && name === 'path')
      )
        continue;
      const { rows } = await target.query<{ n: number }>(
        `select count(*)::int as n from public.${quote(table)} where ${quote(name)}::text like '%/uploads/%'`,
      );
      leftover += rows[0]!.n;
    }
  }
  const unknownLinks = plan.warnings.filter((w) => w.includes('files with no media row')).length;
  if (leftover > unknownLinks) problems.push(`${leftover} value(s) still link to /uploads/`);
  report('/uploads/ links left', leftover);

  // Product images, section order.
  const withImage = (rows: Row[]) => rows.filter((r) => r.image_id != null).length;
  if (withImage(targetRows.product) !== withImage(data.product))
    problems.push('products with an image: count differs');
  report('products with image', `${withImage(targetRows.product)} / ${withImage(data.product)}`);
  const expectedOrder = sectionOrder(data.page_section);
  const actualOrder = sectionOrder(targetRows.page_section);
  for (const [page, ids] of expectedOrder) {
    if (JSON.stringify(actualOrder.get(page)) !== JSON.stringify(ids))
      problems.push(`page ${page}: section order differs`);
  }
  report('section order', `${expectedOrder.size} page(s) compared`);

  // Every published page through the publishable key (RLS as anon).
  const { rows: published } = await target.query<{ id: string; slug: string }>(
    'select id, slug from public.page where published_at <= now() order by slug',
  );
  for (const page of published) {
    const { data: result, error } = await anon.rpc('get_page', { p_slug: page.slug });
    const sections = (result as { sections?: unknown[] } | null)?.sections;
    const expected = data.page_section.filter((s) => s.page_id === page.id).length;
    if (error || !result)
      problems.push(`page ${page.id}: get_page failed${error ? `: ${error.message}` : ''}`);
    else if (sections?.length !== expected)
      problems.push(
        `page ${page.id}: get_page returned ${sections?.length} of ${expected} sections`,
      );
  }
  report('get_page (anon)', `${published.length} published page(s)`);

  // Order numbers continue after the imported ones.
  const { rows: sequence } = await target.query<{ name: string; max: number | null }>(
    "select pg_get_serial_sequence('public.customer_order', 'number') as name, (select max(number) from public.customer_order) as max",
  );
  const { name: sequenceName, max } = sequence[0]!;
  const { rows: state } = await target.query<{ next: string }>(
    `select case when is_called then last_value + 1 else last_value end as next from ${sequenceName}`,
  );
  const next = state[0]!.next;
  if (max !== null && Number(next) <= max)
    problems.push(`the next order number (${next}) is not after ${max}`);
  report('next order number', `${next} (imported up to ${max ?? '-'})`);

  return problems;
}

// Main ---------------------------------------------------------------------

async function main(): Promise<void> {
  const supabaseUrl = env('SUPABASE_URL').replace(/\/+$/, '');
  const targetUrl = env('TARGET_DATABASE_URL');
  if (!args.remote && !(isLocal(targetUrl) && isLocal(supabaseUrl))) {
    throw new Error(
      'the target is not this machine: pass --remote to import into a remote project (phase 9)',
    );
  }
  const uploadsDir = resolve(args.uploads);

  const source = new pg.Client({ connectionString: env('SOURCE_DATABASE_URL') });
  const target = new pg.Client({ connectionString: targetUrl });
  const auth = { persistSession: false, autoRefreshToken: false };
  const admin = createClient(supabaseUrl, env('SUPABASE_SECRET_KEY'), { auth });
  const anon = createClient(supabaseUrl, env('SUPABASE_PUBLISHABLE_KEY'), { auth });

  await source.connect();
  await target.connect();
  try {
    for (const client of [source, target]) await client.query("set timezone = 'UTC'");
    const data = await readSource(source);
    const plan = buildPlan(data, supabaseUrl);
    const columns = await readColumns(target);

    if (!args.check) {
      const { problems, existing } = await preflight(target, data, plan, columns, uploadsDir);
      for (const warning of plan.warnings) console.log(`Warning: ${warning}`);
      if (problems.length > 0) {
        console.error(`Pre-flight found ${problems.length} problem(s); nothing was written:`);
        for (const problem of problems) console.error(`  - ${problem}`);
        process.exitCode = 1;
        return;
      }
      if (args['dry-run']) {
        console.log(
          `Dry run: ${plan.users.length} users, ${plan.files.length} files and ${TABLES.map((t) => plan.tables[t].length).reduce((a, b) => a + b)} rows inserted, read back and rolled back. Nothing was written.`,
        );
        return;
      }
      console.log('Importing:');
      await write(target, admin, plan, columns, existing, uploadsDir);
    } else {
      for (const warning of plan.warnings) console.log(`Warning: ${warning}`);
    }

    console.log('Checks (target / source):');
    const problems = await checks(target, anon, data, plan, columns);
    if (problems.length > 0) {
      console.error(`Checks found ${problems.length} problem(s):`);
      for (const problem of problems) console.error(`  - ${problem}`);
      process.exitCode = 1;
    } else {
      console.log('All checks passed.');
    }
  } finally {
    await source.end();
    await target.end();
  }
}

main().catch((error: unknown) => {
  console.error('Import failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

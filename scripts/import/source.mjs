// The import's source database: a throwaway Postgres 18 container restored
// from scripts/import/data/simplefood.dump (phase 6, step 2). It is a copy
// made from the file, never a Nest database (I1): its own name and port, no
// named volume (`--rm` removes it with its anonymous volume), never the
// Compose project `simplefood` (I2).
//
//   node scripts/import/source.mjs up [--dump <file>]   start and restore
//   node scripts/import/source.mjs down                 stop and remove
//
// Postgres 18 because the Nest schema uses uuidv7() defaults; the local
// Supabase stack is 17.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const NAME = 'simplefood-import-source';
const IMAGE = 'postgres:18-alpine';
const PORT = 54399;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { dump: { type: 'string', default: 'scripts/import/data/simplefood.dump' } },
});
const command = positionals[0];

/** docker, with its output shown; throws on failure. */
function docker(args, options = {}) {
  return execFileSync('docker', args, { stdio: ['ignore', 'pipe', 'inherit'], ...options })
    .toString()
    .trim();
}

function running() {
  const result = spawnSync('docker', ['ps', '--quiet', '--filter', `name=^${NAME}$`]);
  return result.stdout.toString().trim() !== '';
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function up() {
  const dump = resolve(values.dump);
  if (!existsSync(dump)) {
    throw new Error(`No dump at ${values.dump}: see phase 6, step 1 of the plan.`);
  }
  if (running()) {
    throw new Error(`${NAME} is already running: \`npm run import:source:down\` first.`);
  }

  docker([
    'run',
    '--detach',
    '--rm',
    '--name',
    NAME,
    '--publish',
    `127.0.0.1:${PORT}:5432`,
    '--env',
    'POSTGRES_PASSWORD=import',
    '--volume',
    `${dirname(dump)}:/data:ro`,
    IMAGE,
  ]);

  // The image's entrypoint restarts Postgres once after initdb: wait until
  // the final server answers twice in a row.
  let ready = 0;
  for (let i = 0; i < 120 && ready < 2; i++) {
    const check = spawnSync('docker', [
      'exec',
      NAME,
      'pg_isready',
      '-U',
      'postgres',
      '-h',
      '127.0.0.1',
    ]);
    ready = check.status === 0 ? ready + 1 : 0;
    await sleep(500);
  }
  if (ready < 2) throw new Error(`${NAME} did not become ready`);

  // pg_restore prints only object names and errors, never row data.
  docker([
    'exec',
    NAME,
    'pg_restore',
    '--username=postgres',
    '--dbname=postgres',
    '--no-owner',
    '--no-privileges',
    '--exit-on-error',
    `/data/${basename(dump)}`,
  ]);

  const version = docker(['exec', NAME, 'postgres', '--version']);
  console.log(`${NAME}: ${version}, restored from ${values.dump}`);
  console.log(`SOURCE_DATABASE_URL=postgresql://postgres:import@127.0.0.1:${PORT}/postgres`);
}

function down() {
  if (!running()) {
    console.log(`${NAME} is not running.`);
    return;
  }
  docker(['stop', NAME]);
  console.log(`${NAME} stopped and removed.`);
}

try {
  if (command === 'up') await up();
  else if (command === 'down') down();
  else {
    console.error('Usage: node scripts/import/source.mjs up [--dump <file>] | down');
    process.exitCode = 2;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

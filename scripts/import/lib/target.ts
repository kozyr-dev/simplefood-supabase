// Where the import may write: everything on this machine, or (with --remote)
// everything on one hosted project, over verified TLS. Messages never quote
// the URLs: they hold the password.

export function isLocal(url: string): boolean {
  return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(new URL(url).hostname);
}

/** Why this target is refused, or null when it's fine. */
export function refuseTarget(
  databaseUrl: string,
  supabaseUrl: string,
  remote: boolean,
): string | null {
  const local = isLocal(databaseUrl);
  if (local !== isLocal(supabaseUrl)) {
    return 'TARGET_DATABASE_URL and SUPABASE_URL are not the same project: one is on this machine';
  }
  if (local) {
    return remote
      ? 'the target is this machine: use `npm run import`, or fix scripts/import/.env.remote'
      : null;
  }
  if (!remote) {
    return 'the target is not this machine: use `npm run import:remote` for the hosted project';
  }
  if (!supabaseUrl.startsWith('https://')) return 'SUPABASE_URL must be https://';
  // `pg` connects WITHOUT encryption unless told otherwise, and sends personal
  // data and password hashes. Supabase's certificate has its own root, so
  // verifying it needs the file from the dashboard.
  const params = new URL(databaseUrl).searchParams;
  if (params.get('sslmode') !== 'verify-full' || !params.get('sslrootcert')) {
    return 'TARGET_DATABASE_URL needs ?sslmode=verify-full&sslrootcert=<file> (see scripts/import/.env.example)';
  }
  return null;
}

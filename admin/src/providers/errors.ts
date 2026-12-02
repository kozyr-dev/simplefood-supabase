import { HttpError } from 'react-admin';

/*
 * One translator for every failed call: PostgREST's `{ code, message,
 * details }`, Auth's and the Edge Function's errors become react-admin
 * HttpErrors with an English message and, where one field is to blame,
 * `body.errors = { field: message }`, which the form shows next to it.
 */

/** What PostgREST (and our functions' raises) answer. */
interface PostgrestBody {
  code?: string;
  message?: string;
  details?: string | null;
}

/** Codes our database functions raise (message = code, details = sentence). */
const RAISED = new Set([
  'ORDER_MISMATCH',
  'INVALID_TRANSITION',
  'FORBIDDEN',
  'OWN_ACCOUNT',
  'NOT_FOUND',
  'HOME_PAGE',
]);

const FALLBACK: Record<string, string> = {
  ORDER_MISMATCH: 'The list changed; reload it and try again.',
  INVALID_TRANSITION: "The order can't move to that status.",
  FORBIDDEN: "Your role can't do this.",
  OWN_ACCOUNT: 'Ask another admin to change your own account.',
  NOT_FOUND: 'Not found.',
  HOME_PAGE: "The homepage can't be renamed or deleted.",
};

/** CHK_<table>_<column>[_rule] → the column. */
const RULE_SUFFIX = /_(not_empty|non_negative|positive|max|length|object)$/;

export function checkColumn(constraint: string, table: string): string | null {
  const prefix = `CHK_${table}_`;
  if (!constraint.startsWith(prefix)) return null;
  return constraint.slice(prefix.length).replace(RULE_SUFFIX, '') || null;
}

/** The constraint name in a Postgres message: `violates … constraint "X"`. */
const constraintOf = (message: string) =>
  /constraint "([^"]+)"/.exec(message)?.[1] ?? null;

/**
 * `table`: the table that was written, to name the column of a failed
 * check. Errors that aren't PostgREST's pass through unchanged.
 */
export function toHttpError(error: unknown, table?: string): unknown {
  if (!(error instanceof HttpError)) return error;
  const body = (error.body ?? {}) as PostgrestBody;
  const code = body.code;
  const message = body.message ?? error.message;
  const status = error.status;
  const fail = (text: string, errors?: Record<string, string>) =>
    new HttpError(text, status, { ...body, errors });

  if (message && RAISED.has(message)) {
    return fail(body.details || FALLBACK[message]);
  }
  if (code === '23505') {
    // UQ_<table>_<column>
    const constraint = constraintOf(message ?? '') ?? '';
    const column = /^UQ_[a-z_]+?_([a-z]+)$/.exec(constraint)?.[1];
    return fail(
      'Already used: choose another value.',
      column ? { [column]: 'Already used' } : undefined,
    );
  }
  if (code === '23514') {
    const constraint = constraintOf(message ?? '');
    if (!constraint) {
      // The section data trigger: its details list what's wrong, without the path.
      return fail(
        body.details
          ? `Invalid section data: ${body.details}`
          : (message ?? 'Invalid data'),
      );
    }
    const column = table ? checkColumn(constraint, table) : null;
    const text = 'Not allowed here: check the value.';
    return fail(
      column ? `${column}: ${text}` : text,
      column ? { [column]: text } : undefined,
    );
  }
  if (code === '23503')
    return fail('A linked record was not found (it may have been deleted).');
  if (code === '42501' || status === 403)
    return fail("Your role can't do this.");
  return error;
}

// Comparisons for the checks (phase 6, step 8) and error descriptions for
// the pre-flight. Messages name tables, ids and columns, never values: the
// data holds names, emails, phones and addresses.
import { rowKey, type Row, type Table } from './map.ts';

/** A value in a comparable form: JSON with sorted keys, null for missing. */
export function normalize(value: unknown): string {
  const sort = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(sort);
    if (item !== null && typeof item === 'object') {
      return Object.fromEntries(
        Object.keys(item)
          .sort()
          .map((key) => [key, sort((item as Row)[key])]),
      );
    }
    return item;
  };
  return JSON.stringify(sort(value ?? null));
}

/**
 * The differences between the rows the import meant to write and the rows
 * in the target: missing, extra, and per-column mismatches (ids and column
 * names only).
 */
export function compareRows(
  table: Table,
  expected: Row[],
  actual: Row[],
  columns: string[],
): string[] {
  const problems: string[] = [];
  const actualByKey = new Map(actual.map((row) => [rowKey(table, row), row]));
  const expectedKeys = new Set(expected.map((row) => rowKey(table, row)));

  for (const row of expected) {
    const key = rowKey(table, row);
    const found = actualByKey.get(key);
    if (!found) {
      problems.push(`${table} ${key}: missing`);
      continue;
    }
    const different = columns.filter(
      (column) => normalize(row[column]) !== normalize(found[column]),
    );
    if (different.length > 0) {
      problems.push(`${table} ${key}: different ${different.join(', ')}`);
    }
  }
  const extra = actual.filter((row) => !expectedKeys.has(rowKey(table, row))).length;
  if (extra > 0) problems.push(`${table}: ${extra} row(s) not in the source`);
  return problems;
}

/** The ids of a table's rows, ordered as a page shows its sections. */
export function sectionOrder(sections: Row[]): Map<string, string[]> {
  const byPage = new Map<string, Row[]>();
  for (const section of sections) {
    const page = String(section.page_id);
    byPage.set(page, [...(byPage.get(page) ?? []), section]);
  }
  return new Map(
    [...byPage].map(([page, rows]) => [
      page,
      rows
        .sort(
          (a, b) =>
            Number(a.position) - Number(b.position) || String(a.id).localeCompare(String(b.id)),
        )
        .map((row) => String(row.id)),
    ]),
  );
}

interface PgError {
  code?: string;
  constraint?: string;
  column?: string;
  message?: string;
  detail?: string;
}

/**
 * A Postgres error without the values it may quote. The message is kept:
 * Postgres puts values only in `detail` ("Key (email)=(…) already exists"),
 * and our own functions put a code in the message. `detail` is shown only
 * for section data (site content), where it names the failing field.
 */
export function describePgError(error: unknown, table: Table | 'profiles' | 'auth.users'): string {
  const e = (typeof error === 'object' && error !== null ? error : {}) as PgError;
  const parts = [
    e.code,
    e.constraint && `constraint ${e.constraint}`,
    e.column && `column ${e.column}`,
    e.message,
  ];
  if (table === 'page_section' && e.detail) parts.push(e.detail);
  return parts.filter(Boolean).join(': ');
}

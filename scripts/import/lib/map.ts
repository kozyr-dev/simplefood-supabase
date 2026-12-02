// Source rows → target rows (phase 6, step 5). Pure: the caller reads and
// writes the databases.
import { toExcerpt } from './excerpt.ts';
import {
  buildUploadMap,
  mediaPath,
  rewriteJson,
  uploadFileName,
  type SourceMedia,
} from './uploads.ts';

export type Row = Record<string, unknown>;

/** The tables copied as they are, in foreign-key order. */
export const TABLES = [
  'media',
  'product_category',
  'product',
  'product_to_category',
  'blog_category',
  'blog_post',
  'blog_post_to_category',
  'menu',
  'menu_item',
  'site_settings',
  'page',
  'page_section',
  'customer_order',
  'order_item',
  'contact_submission',
] as const;
export type Table = (typeof TABLES)[number];

/** Each table's primary key. */
export function keyOf(table: Table): string[] {
  if (table === 'product_to_category') return ['product_id', 'category_id'];
  if (table === 'blog_post_to_category') return ['blog_post_id', 'category_id'];
  return ['id'];
}

/** A row's key as text, for maps and messages (ids only, never values). */
export function rowKey(table: Table, row: Row): string {
  return keyOf(table)
    .map((column) => String(row[column]))
    .join('/');
}

/** The Nest columns that don't exist in the target, per table. */
const DROPPED: Partial<Record<Table, string[]>> = { media: ['url', 'formats'] };

export type SourceData = Record<Table | 'app_user', Row[]>;

export interface ImportUser {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  role: string;
  phone: string | null;
  address: string | null;
  blocked: boolean;
  createdAt: string;
}

export interface ImportFile {
  mediaId: string;
  /** The file in the uploads folder. */
  file: string;
  /** The object key in the `media` bucket. */
  path: string;
  mime: string;
}

export interface ImportPlan {
  tables: Record<Table, Row[]>;
  users: ImportUser[];
  files: ImportFile[];
  /** Ids and counts only. */
  warnings: string[];
}

/** Section data fields that hold ids, as get_page reads them. */
function referencedIds(data: Row): {
  media: string[];
  products: string[];
  productCategories: string[];
  blogCategories: string[];
} {
  const strings = (value: unknown): string[] =>
    (Array.isArray(value) ? value : [value]).filter(
      (item): item is string => typeof item === 'string',
    );
  const items = Array.isArray(data.items) ? (data.items as Row[]) : [];
  return {
    media: [
      ...strings(data.imageId),
      ...strings(data.iconId),
      ...strings(data.placeholderImageId),
      ...strings(data.imageIds),
      ...items.flatMap((item) => strings(item?.iconId)),
    ],
    products: data.source === 'selected' ? strings(data.productIds) : [],
    productCategories: data.source === 'category' ? strings(data.categoryId) : [],
    blogCategories: strings(data.blogCategoryId),
  };
}

export function buildPlan(source: SourceData, supabaseUrl: string): ImportPlan {
  const warnings: string[] = [];
  const media = source.media as unknown as (SourceMedia & Row)[];
  const uploads = buildUploadMap(media);

  const tables = {} as Record<Table, Row[]>;
  for (const table of TABLES) {
    tables[table] = source[table].map((sourceRow) => {
      const row: Row = { ...sourceRow };
      for (const column of DROPPED[table] ?? []) delete row[column];

      if (table === 'media') {
        row.path = mediaPath(sourceRow as unknown as SourceMedia);
        return row;
      }
      if (table === 'blog_post') {
        row.excerpt = toExcerpt(String(sourceRow.text ?? ''));
      }

      // Every text and jsonb value: `/uploads/…` → the Storage URL.
      const rewritten = rewriteJson(row, uploads, supabaseUrl);
      if (rewritten.unknown.length > 0) {
        warnings.push(
          `${table} ${rowKey(table, sourceRow)}: ${rewritten.unknown.length} link(s) to files with no media row, left as they are`,
        );
      }
      return rewritten.value;
    });
  }

  const files = media.map((row) => ({
    mediaId: row.id,
    file: uploadFileName(row.url) as string,
    path: mediaPath(row),
    mime: String(row.mime),
  }));

  const users = source.app_user.map((row) => ({
    id: String(row.id),
    email: String(row.email),
    passwordHash: String(row.password_hash),
    name: String(row.name),
    role: String(row.role),
    phone: (row.phone as string | null) ?? null,
    address: (row.address as string | null) ?? null,
    blocked: row.blocked === true,
    createdAt: String(row.created_at),
  }));

  // References inside section data that the foreign keys can't check.
  const ids = (table: Table) => new Set(source[table].map((row) => String(row.id)));
  const known = {
    media: ids('media'),
    products: ids('product'),
    productCategories: ids('product_category'),
    blogCategories: ids('blog_category'),
  };
  for (const section of source.page_section) {
    const refs = referencedIds((section.data ?? {}) as Row);
    for (const kind of Object.keys(known) as (keyof typeof known)[]) {
      const missing = refs[kind].filter((id) => !known[kind].has(id)).length;
      if (missing > 0) {
        warnings.push(
          `page_section ${String(section.id)}: ${missing} ${kind} id(s) that don't exist`,
        );
      }
    }
  }

  return { tables, users, files, warnings };
}

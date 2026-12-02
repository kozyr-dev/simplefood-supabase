/*
 * Each react-admin resource keeps its name (the URLs #/products stay) and
 * maps to where it's read (a table, or an admin_* view with computed
 * columns) and where it's written. Computed columns never go into a write.
 */

export interface ResourceConfig {
  /** Table or view for getList / getOne / getMany. */
  read: string;
  /** Table for create / update / delete; null: not writable here. */
  write: string | null;
  /** The read source's columns that the write table doesn't have. */
  computed?: readonly string[];
  /** Columns a free-text search (`q`) looks in (ilike). */
  search?: readonly string[];
}

export const RESOURCES: Record<string, ResourceConfig> = {
  products: {
    read: 'admin_product',
    write: 'product',
    computed: ['category_ids'],
    search: ['title'],
  },
  'product-categories': {
    read: 'product_category',
    write: 'product_category',
    search: ['name'],
  },
  pages: {
    read: 'admin_page',
    write: 'page',
    computed: ['state', 'section_count'],
    search: ['title', 'slug'],
  },
  'page-sections': { read: 'page_section', write: 'page_section' },
  menus: { read: 'admin_menu', write: 'menu', computed: ['item_count'] },
  'menu-items': { read: 'menu_item', write: 'menu_item' },
  'blog-posts': {
    read: 'admin_blog_post',
    write: 'blog_post',
    computed: ['category_ids', 'state'],
    search: ['title'],
  },
  'blog-categories': {
    read: 'blog_category',
    write: 'blog_category',
    search: ['name'],
  },
  media: { read: 'media', write: 'media', search: ['name'] },
  orders: {
    read: 'admin_order',
    write: 'customer_order',
    computed: ['item_count'],
    search: ['name', 'phone', 'email'],
  },
  'contact-messages': {
    read: 'admin_contact_message',
    write: 'contact_submission',
    computed: ['handled'],
    search: ['name', 'email', 'message'],
  },
  users: {
    read: 'admin_user',
    // Roles: set_user_role; bans and resets: the admin-users Edge Function.
    write: null,
    computed: ['blocked', 'email_verified'],
    search: ['name', 'email'],
  },
  settings: { read: 'site_settings', write: 'site_settings' },
  'audit-log': {
    read: 'admin_audit_log',
    write: null,
    computed: ['actor_name'],
  },
};

export function configOf(resource: string): ResourceConfig {
  const config = RESOURCES[resource];
  if (!config) throw new Error(`Unknown resource: ${resource}`);
  return config;
}

/** Columns never sent in a write: the id (in the URL) and the computed ones. */
export function writable(
  resource: string,
  data: Record<string, unknown>,
): Record<string, unknown> {
  const skip = new Set(['id', ...(configOf(resource).computed ?? [])]);
  return Object.fromEntries(
    Object.entries(data).filter(([key]) => !skip.has(key)),
  );
}

/**
 * A search term, safe inside PostgREST's `or=(…)`: commas, parentheses,
 * `*`, `:`, quotes and backslashes are its syntax (they'd break or widen the
 * filter), so they become spaces.
 */
export function searchTerm(q: string): string {
  return q
    .replace(/[,()*:"'\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * react-admin's filter for a resource → ra-data-postgrest's (`col@op`):
 * - `q` → `@or: { 'col@ilike': term, … }` over the resource's search
 *   columns (and, for orders, the number when the term is one);
 * - aliases the screens use: orders `from`/`to`, a category on products
 *   and posts (`categoryId` → `category_ids@cs`).
 * Other keys pass through (`status`, `state`, `handled`: eq).
 */
export function toPostgrestFilter(
  resource: string,
  filter: Record<string, unknown> = {},
): Record<string, unknown> {
  const { q, from, to, categoryId, ...rest } = filter;
  const result: Record<string, unknown> = { ...rest };

  const term = typeof q === 'string' ? searchTerm(q) : '';
  const columns = configOf(resource).search ?? [];
  if (term && columns.length) {
    const or: Record<string, unknown> = Object.fromEntries(
      columns.map((c) => [`${c}@ilike`, term]),
    );
    if (resource === 'orders' && /^\d{1,9}$/.test(term)) or['number@eq'] = term;
    result['@or'] = or;
  }

  if (resource === 'orders') {
    if (from) result['created_at@gte'] = from;
    if (to) result['created_at@lt'] = to;
  }
  if (
    typeof categoryId === 'string' &&
    categoryId &&
    (resource === 'products' || resource === 'blog-posts')
  ) {
    result['category_ids@cs'] = `{${categoryId}}`;
  }
  return result;
}

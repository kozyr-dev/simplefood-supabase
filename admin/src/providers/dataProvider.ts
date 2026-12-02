import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseDataProvider } from 'ra-supabase-core';
import {
  HttpError,
  withLifecycleCallbacks,
  type CreateParams,
  type DataProvider,
  type DeleteManyParams,
  type DeleteParams,
  type GetListParams,
  type GetManyParams,
  type GetManyReferenceParams,
  type GetOneParams,
  type RaRecord,
  type UpdateManyParams,
  type UpdateParams,
} from 'react-admin';
import type { Database } from '../database.types';
import { SUPABASE_URL } from '../env';
import { toExcerpt } from '../lib/excerpt';
import { prepareImage } from '../lib/image';
import { toHttpError } from './errors';
import { configOf, toPostgrestFilter, writable } from './resources';
import { supabase } from './supabase';

/*
 * react-admin <-> Supabase. ra-supabase-core (PostgREST, the session's
 * token) does the CRUD; this module adds what it can't:
 * - resource names -> read views and write tables (resources.ts);
 * - search and filter aliases;
 * - the writes that aren't a plain PATCH: media (Storage + row), orders
 *   (status only, conditional), users (set_user_role), categories (RPCs);
 * - lifecycle steps: blog excerpts, new positions, "handled";
 * - errors in react-admin's shape (errors.ts).
 */

type Client = SupabaseClient<Database>;
type Row = Record<string, unknown>;

/** The id react-admin uses for the one settings record. */
export const SETTINGS_ID = 1;

/** A Supabase client error ({ message, code, details }) as an HttpError, translated. */
export function supabaseError(
  error: { message: string; code?: string; details?: string | null },
  status = 400,
  table?: string,
): unknown {
  return toHttpError(new HttpError(error.message, status, { ...error }), table);
}

/** An RPC's data, or its error thrown as a translated HttpError. */
export async function rpc<T>(
  client: Client,
  fn: string,
  args: Row = {},
): Promise<T> {
  // The generated types list each function; the admin calls a few by name.
  const { data, error, status } = await (
    client.rpc as unknown as (
      f: string,
      a: Row,
    ) => Promise<{
      data: T;
      error: { message: string; code?: string; details?: string | null } | null;
      status: number;
    }>
  )(fn, args);
  if (error) throw supabaseError(error, status);
  return data;
}

const sameIds = (a: unknown, b: unknown) =>
  JSON.stringify([...((a as string[]) ?? [])].sort()) ===
  JSON.stringify([...((b as string[]) ?? [])].sort());

/** The RPC that replaces a record's categories, per resource. */
const CATEGORY_RPC: Record<string, { fn: string; idArg: string }> = {
  products: { fn: 'set_product_categories', idArg: 'p_product_id' },
  'blog-posts': { fn: 'set_blog_post_categories', idArg: 'p_post_id' },
};

/**
 * The mapped provider: react-admin's resource names on the outside, the
 * tables and views inside. `base` is ra-supabase-core's provider; `client`
 * the Supabase client (Storage, RPCs, conditional updates).
 */
export function createMappedProvider(
  base: DataProvider,
  client: Client,
): DataProvider {
  const table = (resource: string) => {
    const write = configOf(resource).write;
    if (!write) throw new HttpError(`${resource} can't be edited here`, 405);
    return write;
  };

  /** Runs `fn`, translating its error for the resource's write table. */
  const guarded = async <T>(
    resource: string,
    fn: () => Promise<T>,
  ): Promise<T> => {
    try {
      return await fn();
    } catch (error) {
      throw toHttpError(error, configOf(resource).write ?? undefined);
    }
  };

  const saveCategories = async (
    resource: string,
    id: unknown,
    ids: unknown,
  ) => {
    const target = CATEGORY_RPC[resource];
    if (!target || !Array.isArray(ids)) return;
    try {
      await rpc(client, target.fn, { [target.idArg]: id, p_category_ids: ids });
    } catch (error) {
      throw new HttpError(
        `Saved, but the categories were not: ${(error as Error).message}`,
        (error as HttpError).status ?? 400,
      );
    }
  };

  const createMedia = async (data: Row): Promise<{ data: RaRecord }> => {
    const file = data.file as { rawFile?: File } | File | undefined;
    const raw = file instanceof File ? file : file?.rawFile;
    if (!raw)
      throw new HttpError('Choose an image', 400, {
        errors: { file: 'Required' },
      });
    const image = await prepareImage(raw);
    const id = crypto.randomUUID();
    const path = `${id}.${image.extension}`;
    const bucket = client.storage.from('media');
    const upload = await bucket.upload(path, image.blob, {
      contentType: image.type,
      cacheControl: '31536000',
      upsert: false,
    });
    if (upload.error)
      throw new HttpError(`Upload failed: ${upload.error.message}`, 400);
    try {
      return await base.create('media', {
        data: {
          id,
          path,
          name: raw.name.slice(0, 255) || path,
          mime: image.type,
          size: image.blob.size,
          width: image.width,
          height: image.height,
          alt: (data.alt as string) || null,
          folder: (data.folder as string) || null,
        },
      });
    } catch (error) {
      // No file without a row.
      await bucket.remove([path]);
      throw error;
    }
  };

  const deleteMedia = async (id: unknown, previous?: Row) => {
    const path =
      (previous?.path as string | undefined) ??
      ((await base.getOne('media', { id: id as string })).data.path as string);
    // The object first, then the row (S10).
    const removed = await client.storage.from('media').remove([path]);
    if (removed.error)
      throw new HttpError(
        `The file could not be deleted: ${removed.error.message}`,
        400,
      );
    return base.delete('media', {
      id: id as string,
      previousData: previous as RaRecord,
    });
  };

  /**
   * The saved record as the screens read it. The table's answer lacks the
   * view's computed columns (`handled`, `state`, `category_ids`…): reading
   * them back keeps the screen in step with what the database computed.
   */
  const reread = async (
    resource: string,
    written: RaRecord | Row,
  ): Promise<RaRecord> => {
    const config = configOf(resource);
    if (!config.computed?.length) return written as RaRecord;
    const { data } = await base.getOne(config.read, {
      id: (written as RaRecord).id,
    });
    return data;
  };

  /** Only the status changes, and only from the status the admin saw. */
  const updateOrderStatus = async (
    id: unknown,
    status: unknown,
    previous: unknown,
  ) => {
    const {
      data,
      error,
      status: http,
    } = await client
      .from('customer_order')
      .update({ status: status as Database['public']['Enums']['order_status'] })
      .eq('id', id as string)
      .eq('status', previous as Database['public']['Enums']['order_status'])
      .select('id');
    if (error) throw supabaseError(error, http, 'customer_order');
    if (!data?.length)
      throw new HttpError('The order changed meanwhile: reload it.', 409);
  };

  const provider = {
    getList: (resource: string, params: GetListParams) =>
      guarded(resource, () =>
        base.getList(configOf(resource).read, {
          ...params,
          filter: toPostgrestFilter(resource, params.filter),
        }),
      ),

    getOne: (resource: string, params: GetOneParams) =>
      guarded(resource, () => base.getOne(configOf(resource).read, params)),

    getMany: (resource: string, params: GetManyParams) =>
      guarded(resource, () => base.getMany(configOf(resource).read, params)),

    getManyReference: (resource: string, params: GetManyReferenceParams) =>
      guarded(resource, () =>
        base.getManyReference(configOf(resource).read, {
          ...params,
          filter: toPostgrestFilter(resource, params.filter),
        }),
      ),

    create: (resource: string, params: CreateParams) =>
      guarded(resource, async () => {
        if (resource === 'media') return createMedia(params.data as Row);
        const result = await base.create(table(resource), {
          ...params,
          data: writable(resource, params.data as Row),
        });
        const ids = (params.data as Row).category_ids;
        if (ids !== undefined)
          await saveCategories(resource, result.data.id, ids);
        return { data: await reread(resource, result.data) };
      }),

    update: (resource: string, params: UpdateParams) =>
      guarded(resource, async () => {
        const data = params.data as Row;
        const previous = (params.previousData ?? {}) as Row;

        if (resource === 'orders') {
          if (data.status !== previous.status)
            await updateOrderStatus(params.id, data.status, previous.status);
          return {
            data: { ...previous, status: data.status } as unknown as RaRecord,
          };
        }
        if (resource === 'users') {
          // Only the role is edited here; blocking is an action (admin-users).
          if (data.role === previous.role)
            return { data: previous as RaRecord };
          const profile = await rpc<Row>(client, 'set_user_role', {
            p_user_id: params.id,
            p_role: data.role,
          });
          return { data: { ...previous, ...profile } as RaRecord };
        }

        const result = await base.update(table(resource), {
          ...params,
          data: writable(resource, data),
          previousData: writable(resource, previous) as RaRecord,
        });
        const ids = data.category_ids;
        if (ids !== undefined && !sameIds(ids, previous.category_ids)) {
          await saveCategories(resource, params.id, ids);
        }
        return {
          data: await reread(resource, { ...previous, ...result.data }),
        };
      }),

    updateMany: (resource: string, params: UpdateManyParams) =>
      guarded(resource, () =>
        base.updateMany(table(resource), {
          ...params,
          data: writable(resource, params.data as Row),
        }),
      ),

    delete: (resource: string, params: DeleteParams) =>
      guarded(resource, async () =>
        resource === 'media'
          ? deleteMedia(params.id, params.previousData as Row | undefined)
          : base.delete(table(resource), params),
      ),

    deleteMany: (resource: string, params: DeleteManyParams) =>
      guarded(resource, async () => {
        if (resource !== 'media')
          return base.deleteMany(table(resource), params);
        for (const id of params.ids) await deleteMedia(id);
        return { data: params.ids };
      }),
  };
  // react-admin's methods are generic in the record type; these return the
  // tables' rows as they come.
  return provider as unknown as DataProvider;
}

/** How many rows match: for a new record's position at the end. */
async function countOf(
  provider: DataProvider,
  resource: string,
  filter: Row,
): Promise<number> {
  const { total } = await provider.getList(resource, {
    filter,
    pagination: { page: 1, perPage: 1 },
    sort: { field: 'id', order: 'ASC' },
  });
  return total ?? 0;
}

/** The lifecycle steps, by react-admin resource name. */
export function withAdminCallbacks(provider: DataProvider): DataProvider {
  return withLifecycleCallbacks(provider, [
    {
      // S13: lists show the excerpt, never the text.
      resource: 'blog-posts',
      beforeSave: async (data: Row) =>
        typeof data.text === 'string'
          ? { ...data, excerpt: toExcerpt(data.text) }
          : data,
    },
    {
      // A new section goes last (Nest set it server-side).
      resource: 'page-sections',
      beforeCreate: async (params, dataProvider) => ({
        ...params,
        data: {
          ...params.data,
          position: await countOf(dataProvider, 'page-sections', {
            page_id: params.data.page_id,
          }),
        },
      }),
    },
    {
      // Last in its menu and group.
      resource: 'menu-items',
      beforeCreate: async (params, dataProvider) => ({
        ...params,
        data: {
          ...params.data,
          position: await countOf(dataProvider, 'menu-items', {
            menu_id: params.data.menu_id,
            item_group: params.data.item_group,
          }),
        },
      }),
    },
    {
      // The screens toggle `handled`; the table has `handled_at`.
      resource: 'contact-messages',
      beforeUpdate: async (params) => {
        const data = params.data as Row;
        if (
          data.handled === undefined ||
          data.handled === (params.previousData as Row)?.handled
        )
          return params;
        return {
          ...params,
          data: {
            ...data,
            handled_at: data.handled ? new Date().toISOString() : null,
          },
        };
      },
    },
  ]);
}

const base = supabaseDataProvider({
  instanceUrl: SUPABASE_URL,
  supabaseClient: supabase,
});

export const dataProvider: DataProvider = withAdminCallbacks(
  createMappedProvider(base, supabase),
);

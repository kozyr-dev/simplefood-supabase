import { HttpError, type DataProvider } from 'react-admin';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMappedProvider, withAdminCallbacks } from './dataProvider';

vi.mock('../lib/image', () => ({
  prepareImage: vi.fn(async () => ({
    blob: new Blob(['x'], { type: 'image/webp' }),
    type: 'image/webp',
    extension: 'webp',
    width: 800,
    height: 600,
  })),
}));

/** ra-supabase-core's provider, as a mock: every method resolves its params. */
function mockBase() {
  return {
    getList: vi.fn(async () => ({ data: [], total: 7 })),
    getOne: vi.fn(async () => ({ data: { id: 'm1', path: 'm1.jpg' } })),
    getMany: vi.fn(async () => ({ data: [] })),
    getManyReference: vi.fn(async () => ({ data: [], total: 0 })),
    create: vi.fn(async (_r: string, p: { data: Record<string, unknown> }) => ({
      data: { id: 'new', ...p.data },
    })),
    update: vi.fn(async (_r: string, p: { data: Record<string, unknown> }) => ({
      data: { id: 'p1', ...p.data },
    })),
    updateMany: vi.fn(async () => ({ data: [] })),
    delete: vi.fn(async () => ({ data: { id: 'x' } })),
    deleteMany: vi.fn(async () => ({ data: [] })),
  };
}

/** The bits of the Supabase client the provider uses. */
function mockClient() {
  const bucket = {
    upload: vi.fn(async () => ({ data: {}, error: null })),
    remove: vi.fn(async () => ({ data: [], error: null })),
  };
  const query = {
    rows: [{ id: 'o1' }] as unknown[],
    update: vi.fn(() => query),
    eq: vi.fn(() => query),
    select: vi.fn(async () => ({ data: query.rows, error: null, status: 200 })),
  };
  return {
    bucket,
    query,
    rpc: vi.fn(async () => ({
      data: { id: 'u1', role: 'editor' },
      error: null,
      status: 200,
    })),
    storage: { from: vi.fn(() => bucket) },
    from: vi.fn(() => query),
  };
}

let base: ReturnType<typeof mockBase>;
let client: ReturnType<typeof mockClient>;
let provider: DataProvider;

beforeEach(() => {
  base = mockBase();
  client = mockClient();
  provider = createMappedProvider(
    base as unknown as DataProvider,
    client as never,
  );
});

describe('createMappedProvider', () => {
  it('reads the view, with the search and filters translated', async () => {
    await provider.getList('products', {
      filter: { q: 'borscht', categoryId: 'c1' },
      pagination: { page: 1, perPage: 10 },
      sort: { field: 'title', order: 'ASC' },
    });
    expect(base.getList).toHaveBeenCalledWith(
      'admin_product',
      expect.objectContaining({
        filter: {
          '@or': { 'title@ilike': 'borscht' },
          'category_ids@cs': '{c1}',
        },
      }),
    );
  });

  it('writes the table, without the id and computed columns, and keeps them in the answer', async () => {
    const previous = { id: 'p1', title: 'Old', category_ids: ['c1'] };
    const { data } = await provider.update('products', {
      id: 'p1',
      data: { ...previous, title: 'New' },
      previousData: previous,
    });
    expect(base.update).toHaveBeenCalledWith(
      'product',
      expect.objectContaining({
        data: { title: 'New' },
        previousData: { title: 'Old' },
      }),
    );
    expect(client.rpc).not.toHaveBeenCalled();
    // Read back from the view, for its computed columns.
    expect(base.getOne).toHaveBeenLastCalledWith('admin_product', { id: 'p1' });
    expect(data).toEqual({ id: 'm1', path: 'm1.jpg' });
  });

  it("replaces a product's categories through the RPC when they changed", async () => {
    const previous = { id: 'p1', title: 'A', category_ids: ['c1'] };
    await provider.update('products', {
      id: 'p1',
      data: { ...previous, category_ids: ['c2', 'c1'] },
      previousData: previous,
    });
    expect(client.rpc).toHaveBeenCalledWith('set_product_categories', {
      p_product_id: 'p1',
      p_category_ids: ['c2', 'c1'],
    });
  });

  it("sets a new post's categories after creating it", async () => {
    await provider.create('blog-posts', {
      data: { title: 'Пост', category_ids: ['b1'] },
    });
    expect(base.create).toHaveBeenCalledWith('blog_post', {
      data: { title: 'Пост' },
    });
    expect(client.rpc).toHaveBeenCalledWith('set_blog_post_categories', {
      p_post_id: 'new',
      p_category_ids: ['b1'],
    });
  });

  it("changes an order's status only from the status shown", async () => {
    await provider.update('orders', {
      id: 'o1',
      data: { status: 'processing' },
      previousData: { id: 'o1', status: 'new' },
    });
    expect(client.from).toHaveBeenCalledWith('customer_order');
    expect(client.query.update).toHaveBeenCalledWith({ status: 'processing' });
    expect(client.query.eq).toHaveBeenCalledWith('id', 'o1');
    expect(client.query.eq).toHaveBeenCalledWith('status', 'new');
  });

  it('says "changed meanwhile" when no row had that status any more', async () => {
    client.query.rows = [];
    await expect(
      provider.update('orders', {
        id: 'o1',
        data: { status: 'processing' },
        previousData: { id: 'o1', status: 'new' },
      }),
    ).rejects.toMatchObject({
      status: 409,
      message: 'The order changed meanwhile: reload it.',
    });
  });

  it('changes a role through set_user_role, nothing else of an account', async () => {
    const previous = { id: 'u1', role: 'customer', blocked: false };
    const { data } = await provider.update('users', {
      id: 'u1',
      data: { ...previous, role: 'editor' },
      previousData: previous,
    });
    expect(client.rpc).toHaveBeenCalledWith('set_user_role', {
      p_user_id: 'u1',
      p_role: 'editor',
    });
    expect(base.update).not.toHaveBeenCalled();
    expect(data).toMatchObject({ role: 'editor' });
  });

  it('uploads an image to Storage, then adds its row with the same id', async () => {
    const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
    await provider.create('media', {
      data: { file: { rawFile: file }, alt: 'Борщ' },
    });
    const [path, , options] = client.bucket.upload.mock.calls[0] as unknown as [
      string,
      Blob,
      Record<string, unknown>,
    ];
    expect(path).toMatch(/^[0-9a-f-]{36}\.webp$/);
    expect(options).toEqual({
      contentType: 'image/webp',
      cacheControl: '31536000',
      upsert: false,
    });
    const row = (
      base.create.mock.calls[0] as unknown as [
        string,
        { data: Record<string, unknown> },
      ]
    )[1].data;
    expect(row).toMatchObject({
      path,
      name: 'photo.jpg',
      mime: 'image/webp',
      width: 800,
      height: 600,
      alt: 'Борщ',
    });
    expect(`${String(row.id)}.webp`).toBe(path);
  });

  it('removes the uploaded file when the row fails', async () => {
    base.create.mockRejectedValueOnce(
      new HttpError('x', 400, { code: '23514', message: 'x' }),
    );
    const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
    await expect(
      provider.create('media', { data: { file } }),
    ).rejects.toBeInstanceOf(HttpError);
    const uploaded = (
      client.bucket.upload.mock.calls[0] as unknown as [string]
    )[0];
    expect(client.bucket.remove).toHaveBeenCalledWith([uploaded]);
  });

  it('deletes an image: the file first, then the row', async () => {
    await provider.delete('media', {
      id: 'm1',
      previousData: { id: 'm1', path: 'm1.jpg' },
    });
    expect(client.bucket.remove).toHaveBeenCalledWith(['m1.jpg']);
    expect(base.delete).toHaveBeenCalledWith(
      'media',
      expect.objectContaining({ id: 'm1' }),
    );
    expect(client.bucket.remove.mock.invocationCallOrder[0]).toBeLessThan(
      base.delete.mock.invocationCallOrder[0],
    );
  });

  it('translates database errors for the form', async () => {
    base.update.mockRejectedValueOnce(
      new HttpError('dup', 409, {
        code: '23505',
        message:
          'duplicate key value violates unique constraint "UQ_page_slug"',
      }),
    );
    await expect(
      provider.update('pages', {
        id: 'x',
        data: { id: 'x', slug: 'a' },
        previousData: { id: 'x', slug: 'b' },
      }),
    ).rejects.toMatchObject({ body: { errors: { slug: 'Already used' } } });
  });

  it("refuses writes to what can't be edited", async () => {
    await expect(provider.delete('audit-log', { id: 1 })).rejects.toMatchObject(
      { status: 405 },
    );
  });
});

describe('withAdminCallbacks', () => {
  beforeEach(() => {
    provider = withAdminCallbacks(
      createMappedProvider(base as unknown as DataProvider, client as never),
    );
  });

  it("fills a post's excerpt from its markdown", async () => {
    await provider.create('blog-posts', {
      data: { title: 'Пост', text: '# Осінь\n**Нове** меню' },
    });
    expect(base.create).toHaveBeenCalledWith('blog_post', {
      data: expect.objectContaining({ excerpt: 'Осінь Нове меню' }),
    });
  });

  it("puts a new section last in its page, a new item last in its menu's group", async () => {
    await provider.create('page-sections', {
      data: { page_id: 'pg', type: 'content', data: {} },
    });
    expect(base.getList).toHaveBeenCalledWith(
      'page_section',
      expect.objectContaining({ filter: { page_id: 'pg' } }),
    );
    expect(base.create).toHaveBeenCalledWith('page_section', {
      data: expect.objectContaining({ position: 7 }),
    });

    await provider.create('menu-items', {
      data: { menu_id: 'm', item_group: 'list', title: 'x', link: '/' },
    });
    expect(base.getList).toHaveBeenLastCalledWith(
      'menu_item',
      expect.objectContaining({
        filter: { menu_id: 'm', item_group: 'list' },
      }),
    );
  });

  it('turns "handled" into handled_at', async () => {
    const previous = { id: 'c1', handled: false, handled_at: null };
    await provider.update('contact-messages', {
      id: 'c1',
      data: { ...previous, handled: true },
      previousData: previous,
    });
    const sent = (
      base.update.mock.calls[0] as unknown as [
        string,
        { data: Record<string, unknown> },
      ]
    )[1].data;
    expect(Object.keys(sent)).toEqual(['handled_at']);
    expect(Date.parse(String(sent.handled_at))).not.toBeNaN();
  });
});

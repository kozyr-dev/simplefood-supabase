import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildPlan, rowKey, TABLES, type SourceData } from './map.ts';

const BASE = 'http://127.0.0.1:54321';
const MEDIA = '01a1c669-d86f-7c85-a68e-0ffc5774e600';
const PAGE = '01a1c669-d86f-7c85-a68e-0ffc5774e610';

function source(overrides: Partial<SourceData> = {}): SourceData {
  const empty = Object.fromEntries(
    [...TABLES, 'app_user'].map((t) => [t, []]),
  ) as unknown as SourceData;
  return {
    ...empty,
    media: [
      {
        id: MEDIA,
        url: '/uploads/a_1.png',
        formats: { small: { url: '/uploads/small_a_1.png' } },
        mime: 'image/png',
        name: 'a.png',
        created_at: '2026-01-01 10:00:00.123456+00',
      },
    ],
    ...overrides,
  };
}

describe('buildPlan', () => {
  it('turns media url and formats into path', () => {
    const plan = buildPlan(source(), BASE);
    const row = plan.tables.media[0]!;
    assert.equal(row.path, `${MEDIA}.png`);
    assert.ok(!('url' in row) && !('formats' in row));
    assert.equal(row.created_at, '2026-01-01 10:00:00.123456+00');
    assert.deepEqual(plan.files, [
      { mediaId: MEDIA, file: 'a_1.png', path: `${MEDIA}.png`, mime: 'image/png' },
    ]);
  });

  it('fills the blog excerpt from the markdown', () => {
    const plan = buildPlan(source({ blog_post: [{ id: 'p', text: '# Свіжий **борщ**' }] }), BASE);
    assert.equal(plan.tables.blog_post[0]!.excerpt, 'Свіжий борщ');
  });

  it('rewrites upload links in text and jsonb, and warns (ids only) about unknown files', () => {
    const plan = buildPlan(
      source({
        product: [{ id: 'p1', description: '<img src="/uploads/small_a_1.png">' }],
        page_section: [
          {
            id: 's1',
            page_id: PAGE,
            data: { html: '<img src="http://localhost:1338/uploads/gone.png">' },
          },
        ],
      }),
      BASE,
    );
    assert.equal(
      plan.tables.product[0]!.description,
      `<img src="${BASE}/storage/v1/object/public/media/${MEDIA}.png">`,
    );
    assert.deepEqual(plan.tables.page_section[0]!.data, {
      html: '<img src="http://localhost:1338/uploads/gone.png">',
    });
    assert.deepEqual(plan.warnings, [
      'page_section s1: 1 link(s) to files with no media row, left as they are',
    ]);
  });

  it('maps app_user to an import user', () => {
    const plan = buildPlan(
      source({
        app_user: [
          {
            id: 'u1',
            email: 'Ivan@Example.com',
            password_hash: '$2a$10$x',
            name: 'Іван',
            role: 'customer',
            phone: null,
            address: null,
            blocked: true,
            created_at: '2026-01-01 10:00:00+00',
          },
        ],
      }),
      BASE,
    );
    assert.deepEqual(plan.users, [
      {
        id: 'u1',
        email: 'Ivan@Example.com',
        passwordHash: '$2a$10$x',
        name: 'Іван',
        role: 'customer',
        phone: null,
        address: null,
        blocked: true,
        createdAt: '2026-01-01 10:00:00+00',
      },
    ]);
  });

  it('warns about section references to rows that do not exist', () => {
    const plan = buildPlan(
      source({
        page_section: [
          {
            id: 's1',
            data: {
              imageId: MEDIA,
              items: [{ iconId: 'gone-1' }],
              source: 'selected',
              productIds: ['gone-2', 'gone-3'],
            },
          },
        ],
      }),
      BASE,
    );
    assert.deepEqual(plan.warnings, [
      "page_section s1: 1 media id(s) that don't exist",
      "page_section s1: 2 products id(s) that don't exist",
    ]);
  });

  it('keys link tables by both ids', () => {
    assert.equal(rowKey('product_to_category', { product_id: 'p', category_id: 'c' }), 'p/c');
  });
});

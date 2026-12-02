import { describe, expect, it } from 'vitest';
import { configOf, searchTerm, toPostgrestFilter, writable } from './resources';

describe('resources', () => {
  it('reads views with computed columns, writes the tables', () => {
    expect(configOf('products')).toMatchObject({
      read: 'admin_product',
      write: 'product',
    });
    expect(configOf('contact-messages')).toMatchObject({
      read: 'admin_contact_message',
      write: 'contact_submission',
    });
    expect(configOf('users').write).toBeNull();
    expect(() => configOf('nope')).toThrow('Unknown resource');
  });

  it('never writes the id or a computed column', () => {
    expect(
      writable('products', {
        id: 'p',
        title: 'Борщ',
        category_ids: ['c'],
        price: 100,
      }),
    ).toEqual({ title: 'Борщ', price: 100 });
    expect(
      writable('pages', {
        id: 'x',
        title: 'T',
        state: 'draft',
        section_count: 2,
      }),
    ).toEqual({
      title: 'T',
    });
  });
});

describe('searchTerm', () => {
  it("removes PostgREST's filter syntax from a search", () => {
    expect(searchTerm('borscht,title.eq.x')).toBe('borscht title.eq.x');
    expect(searchTerm('a(b)*c:"d\'e\\f')).toBe('a b c d e f');
    expect(searchTerm('  Борщ   червоний ')).toBe('Борщ червоний');
  });
});

describe('toPostgrestFilter', () => {
  it("searches the resource's columns with ilike, OR-ed", () => {
    expect(toPostgrestFilter('pages', { q: 'menu', state: 'draft' })).toEqual({
      state: 'draft',
      '@or': { 'title@ilike': 'menu', 'slug@ilike': 'menu' },
    });
  });

  it('finds an order by its number too, when the search is one', () => {
    expect(toPostgrestFilter('orders', { q: '42' })['@or']).toEqual({
      'name@ilike': '42',
      'phone@ilike': '42',
      'email@ilike': '42',
      'number@eq': '42',
    });
    expect(
      toPostgrestFilter('orders', { q: 'Ivan' })['@or'],
    ).not.toHaveProperty('number@eq');
  });

  it('maps the date range of orders and the category of products and posts', () => {
    expect(
      toPostgrestFilter('orders', {
        from: '2026-12-01',
        to: '2026-12-02',
        status: 'new',
      }),
    ).toEqual({
      status: 'new',
      'created_at@gte': '2026-12-01',
      'created_at@lt': '2026-12-02',
    });
    expect(toPostgrestFilter('products', { categoryId: 'c1' })).toEqual({
      'category_ids@cs': '{c1}',
    });
    expect(toPostgrestFilter('blog-posts', { categoryId: 'b1' })).toEqual({
      'category_ids@cs': '{b1}',
    });
  });

  it('ignores an empty search and resources without search columns', () => {
    expect(toPostgrestFilter('products', { q: '  ' })).toEqual({});
    expect(toPostgrestFilter('menu-items', { q: 'x', menu_id: 'm' })).toEqual({
      menu_id: 'm',
    });
  });
});

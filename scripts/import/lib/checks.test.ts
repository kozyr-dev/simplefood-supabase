import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareRows, describePgError, normalize, sectionOrder } from './checks.ts';

describe('normalize', () => {
  it('ignores key order and treats undefined as null', () => {
    assert.equal(
      normalize({ b: 1, a: { d: 2, c: [1, { f: 1, e: 0 }] } }),
      normalize({ a: { c: [1, { e: 0, f: 1 }], d: 2 }, b: 1 }),
    );
    assert.equal(normalize(undefined), normalize(null));
  });
});

describe('compareRows', () => {
  const columns = ['id', 'title', 'price'];

  it('finds nothing when the rows match', () => {
    const rows = [{ id: 'a', title: 'Борщ', price: 18900 }];
    assert.deepEqual(compareRows('product', rows, [{ ...rows[0] }], columns), []);
  });

  it('names missing rows, extra rows and different columns, never values', () => {
    const problems = compareRows(
      'product',
      [
        { id: 'a', title: 'Борщ', price: 18900 },
        { id: 'b', title: 'Компот', price: 4500 },
      ],
      [
        { id: 'a', title: 'Борщ!', price: 18900 },
        { id: 'c', title: 'Хліб', price: 1000 },
      ],
      columns,
    );
    assert.deepEqual(problems, [
      'product a: different title',
      'product b: missing',
      'product: 1 row(s) not in the source',
    ]);
    assert.ok(!problems.join().includes('Борщ'));
  });

  it('keys link tables by both ids', () => {
    const problems = compareRows(
      'product_to_category',
      [{ product_id: 'p', category_id: 'c' }],
      [],
      ['product_id', 'category_id'],
    );
    assert.deepEqual(problems, ['product_to_category p/c: missing']);
  });
});

describe('sectionOrder', () => {
  it('orders by position, then id, per page', () => {
    const order = sectionOrder([
      { id: 's3', page_id: 'p1', position: 1 },
      { id: 's2', page_id: 'p1', position: 0 },
      { id: 's1', page_id: 'p1', position: 1 },
      { id: 's4', page_id: 'p2', position: 0 },
    ]);
    assert.deepEqual(
      [...order],
      [
        ['p1', ['s2', 's1', 's3']],
        ['p2', ['s4']],
      ],
    );
  });
});

describe('describePgError', () => {
  const unique = {
    code: '23505',
    constraint: 'UQ_product_slug',
    message: 'duplicate key value violates unique constraint "UQ_product_slug"',
    detail: 'Key (slug)=(borshch) already exists.',
  };

  it('keeps the code, the constraint and the message, not the detail', () => {
    const text = describePgError(unique, 'product');
    assert.match(text, /^23505: constraint UQ_product_slug: duplicate key/);
    assert.ok(!text.includes('borshch'));
  });

  it('shows the detail for section data, which names the failing field', () => {
    const text = describePgError(
      { code: '23514', message: 'Invalid "video" section data', detail: 'url is required' },
      'page_section',
    );
    assert.equal(text, '23514: Invalid "video" section data: url is required');
  });
});

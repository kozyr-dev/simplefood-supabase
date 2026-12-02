import { HttpError } from 'react-admin';
import { describe, expect, it } from 'vitest';
import { checkColumn, toHttpError } from './errors';

const postgrest = (
  status: number,
  body: { code?: string; message?: string; details?: string },
) => new HttpError(body.message ?? 'x', status, body);

const translated = (error: unknown) =>
  error as HttpError & { body: { errors?: Record<string, string> } };

describe('toHttpError', () => {
  it("shows our functions' sentence for their codes", () => {
    const error = translated(
      toHttpError(
        postgrest(400, {
          code: 'P0001',
          message: 'ORDER_MISMATCH',
          details: 'The list has changed; reload it and try again',
        }),
      ),
    );
    expect(error.message).toBe('The list has changed; reload it and try again');
    expect(
      translated(
        toHttpError(postgrest(400, { code: 'P0001', message: 'HOME_PAGE' })),
      ).message,
    ).toMatch(/homepage/);
  });

  it('puts a taken slug next to its field', () => {
    const error = translated(
      toHttpError(
        postgrest(409, {
          code: '23505',
          message:
            'duplicate key value violates unique constraint "UQ_product_category_slug"',
        }),
      ),
    );
    expect(error.body.errors).toEqual({ slug: 'Already used' });
  });

  it("names the column of a failed check, from the write table's constraint name", () => {
    const error = translated(
      toHttpError(
        postgrest(400, {
          code: '23514',
          message:
            'new row for relation "product" violates check constraint "CHK_product_price_max"',
        }),
        'product',
      ),
    );
    expect(Object.keys(error.body.errors ?? {})).toEqual(['price']);
  });

  it("shows the section trigger's list of problems", () => {
    const error = translated(
      toHttpError(
        postgrest(400, {
          code: '23514',
          message: 'Invalid "image-banner" section data',
          details: '"red" does not match "^#[0-9a-fA-F]{6}$"',
        }),
        'page_section',
      ),
    );
    expect(error.message).toBe(
      'Invalid section data: "red" does not match "^#[0-9a-fA-F]{6}$"',
    );
  });

  it('explains a refused role, a missing link, and passes other errors through', () => {
    expect(
      translated(
        toHttpError(
          postgrest(403, { code: '42501', message: 'permission denied' }),
        ),
      ).message,
    ).toBe("Your role can't do this.");
    expect(
      translated(toHttpError(postgrest(409, { code: '23503', message: 'fk' })))
        .message,
    ).toMatch(/not found/);
    const other = new Error('offline');
    expect(toHttpError(other)).toBe(other);
  });
});

describe('checkColumn', () => {
  it('strips the table prefix and the rule suffix', () => {
    expect(checkColumn('CHK_product_title_not_empty', 'product')).toBe('title');
    expect(checkColumn('CHK_menu_item_class_name', 'menu_item')).toBe(
      'class_name',
    );
    expect(checkColumn('CHK_product_weight_positive', 'product')).toBe(
      'weight',
    );
    expect(checkColumn('CHK_page_slug', 'product')).toBeNull();
  });
});

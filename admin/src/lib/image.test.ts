import { describe, expect, it } from 'vitest';
import { fitWithin, rejectReason } from './image';

describe('fitWithin', () => {
  it('keeps images that fit', () => {
    expect(fitWithin(1920, 1080)).toEqual({ width: 1920, height: 1080 });
    expect(fitWithin(2560, 2560)).toEqual({ width: 2560, height: 2560 });
  });

  it('scales the long side down to the limit, keeping the ratio', () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 2560, height: 1920 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 1920, height: 2560 });
    expect(fitWithin(10000, 10, 2560)).toEqual({ width: 2560, height: 3 });
  });
});

describe('rejectReason', () => {
  it('accepts JPEG, PNG and WebP up to 10 MB', () => {
    expect(rejectReason({ type: 'image/jpeg', size: 1 })).toBeNull();
    expect(
      rejectReason({ type: 'image/webp', size: 10 * 1024 * 1024 }),
    ).toBeNull();
  });

  it('refuses other types (SVG included) and big files', () => {
    expect(rejectReason({ type: 'image/svg+xml', size: 1 })).toMatch(
      /JPEG, PNG or WebP/,
    );
    expect(rejectReason({ type: 'image/gif', size: 1 })).toMatch(
      /JPEG, PNG or WebP/,
    );
    expect(
      rejectReason({ type: 'image/png', size: 10 * 1024 * 1024 + 1 }),
    ).toBe('At most 10 MB');
  });
});

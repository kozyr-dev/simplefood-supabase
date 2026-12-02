import { describe, expect, it } from 'vitest';
import { nextStatuses } from './orders';

describe('nextStatuses', () => {
  it('follows the database trigger: new and processing move on, the rest are final', () => {
    expect(nextStatuses('new')).toEqual(['processing', 'declined']);
    expect(nextStatuses('processing')).toEqual(['completed', 'declined']);
    expect(nextStatuses('declined')).toEqual([]);
    expect(nextStatuses('completed')).toEqual([]);
    expect(nextStatuses('unknown')).toEqual([]);
  });
});

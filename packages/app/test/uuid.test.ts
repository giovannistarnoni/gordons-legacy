import { describe, expect, it, vi } from 'vitest';
import { newUuid } from '../src/state/uuid.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('newUuid', () => {
  it('gives a version-4 UUID', () => {
    expect(newUuid()).toMatch(UUID);
  });

  it('gives different ones', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => newUuid()));
    expect(ids.size).toBe(1000);
  });

  it('assembles one from getRandomValues when randomUUID is not there', () => {
    // Plain http on the LAN: randomUUID exists only in a secure context, getRandomValues everywhere.
    const whole = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: (array: Uint8Array<ArrayBuffer>) => whole.getRandomValues(array) });
    try {
      expect(newUuid()).toMatch(UUID);
      expect(newUuid()).not.toBe(newUuid());
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
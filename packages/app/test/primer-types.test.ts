import { describe, expect, it } from 'vitest';
import { primerTypeFor } from '../src/state/primer-types.ts';

describe('primerTypeFor', () => {
  it('places the cartridges the corpus uses', () => {
    expect(primerTypeFor('6.5 Creedmoor')).toBe('large-rifle');
    expect(primerTypeFor('8x57 JS')).toBe('large-rifle');
    expect(primerTypeFor('223 Remington')).toBe('small-rifle');
    expect(primerTypeFor('.44 Remington Magnum')).toBe('large-rifle-magnum');
    expect(primerTypeFor('9mm Luger')).toBe('small-pistol');
  });

  it('matches regardless of case and extra spaces', () => {
    expect(primerTypeFor('  6.5   CREEDMOOR ')).toBe('large-rifle');
  });

  it('is honestly unknown for a cartridge the table does not cover', () => {
    expect(primerTypeFor('6.5 PRC')).toBeUndefined();
    expect(primerTypeFor('')).toBeUndefined();
  });
});

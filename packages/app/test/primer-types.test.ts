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

  it('matches catalogue spellings, abbreviations and punctuation', () => {
    expect(primerTypeFor('.223 Rem. (5.56 x 45 NATO)')).toBe('small-rifle');
    expect(primerTypeFor('5.56x45 mm NATO')).toBe('small-rifle');
    expect(primerTypeFor('.308 Win.')).toBe('large-rifle');
    expect(primerTypeFor('7.62x51')).toBe('large-rifle');
    expect(primerTypeFor('6.5 PRC')).toBe('large-rifle');
    expect(primerTypeFor('9x19 Parabellum')).toBe('small-pistol');
    expect(primerTypeFor('.357 Magnum')).toBe('small-pistol');
    expect(primerTypeFor('.300 Winchester Magnum')).toBe('large-rifle-magnum');
    expect(primerTypeFor('.45 ACP')).toBe('large-pistol');
  });

  it('matches regardless of case and extra spaces', () => {
    expect(primerTypeFor('  6.5   CREEDMOOR ')).toBe('large-rifle');
  });

  it('is honestly unknown for a cartridge the table does not cover', () => {
    expect(primerTypeFor('cartuccia inventata')).toBeUndefined();
    expect(primerTypeFor('')).toBeUndefined();
  });
});

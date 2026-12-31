import { grtTraditional } from '@gordons-legacy/engine';
import { describe, expect, it } from 'vitest';
import { communityComponents } from '../src/state/components.ts';
import { orderByBurnCompletion, recommend } from '../src/state/recommendation.ts';
import type { StockItem } from '../src/state/inventory.ts';

const entries = communityComponents();
const caliberEntry = entries.find((entry) => entry.kind === 'caliber')!;
const projectileEntry = entries.find((entry) => entry.kind === 'projectile')!;
if (caliberEntry.kind !== 'caliber' || projectileEntry.kind !== 'projectile') throw new Error('Missing fixture');
const powders = entries.flatMap((entry) => (entry.kind === 'propellant' ? [entry.value] : []));

function stockItem(partial: Partial<StockItem> & Pick<StockItem, 'kind' | 'name' | 'quantity'>): StockItem {
  return { id: partial.name, updatedAt: '2026-12-31T00:00:00Z', ...partial };
}

describe('orderByBurnCompletion', () => {
  it('puts 100 %-burn in-pressure items first, burnout decreasing from 100 % of the barrel, then incomplete, over-maximum and unscored last', () => {
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }];
    const info = new Map([
      ['a', { burntFractionAtMuzzle: 1, burnoutFractionOfBarrel: 0.5, overMax: false }],
      ['b', { burntFractionAtMuzzle: 1, burnoutFractionOfBarrel: 0.9, overMax: true }],
      ['c', { burntFractionAtMuzzle: 1, burnoutFractionOfBarrel: 0.8, overMax: false }],
      ['d', { burntFractionAtMuzzle: 0.85, burnoutFractionOfBarrel: undefined, overMax: false }],
    ]);
    expect(orderByBurnCompletion(items, (item) => info.get(item.id)).map((item) => item.id))
      .toEqual(['c', 'a', 'd', 'b', 'e']);
    expect(items.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});

describe('recommend', () => {
  it('simulates candidates at the probe fill and reports headroom, fit and stock', () => {
    const baseline = recommend({
      caliber: caliberEntry.value, barrelLength: 0.61, projectile: projectileEntry.value,
      engine: grtTraditional, powders, stock: [],
    });
    expect(baseline.powders.length).toBeGreaterThan(0);
    const first = baseline.powders[0]!;
    const stock: StockItem[] = [
      stockItem({ kind: 'powder', name: 'Shelf powder', quantity: 1, powderModel: { maker: first.maker, product: first.product }, lot: 'L1' }),
      stockItem({ kind: 'primer', name: 'Primer A', quantity: 10, primerType: 'large-rifle' }),
    ];
    const result = recommend({
      caliber: caliberEntry.value, barrelLength: 0.61, projectile: projectileEntry.value,
      engine: grtTraditional, powders, stock,
    });
    expect(result.probeFill).toBe(0.65);
    expect(result.powders.length).toBeGreaterThan(0);
    for (const candidate of result.powders) {
      expect(candidate.chargeMass).toBeGreaterThan(0);
      expect(candidate.velocity).toBeGreaterThan(0);
      expect(candidate.maxPressure).toBeGreaterThan(0);
      expect(candidate.headroom).toBeCloseTo((caliberEntry.value.maxPressure - candidate.maxPressure) / caliberEntry.value.maxPressure, 12);
      expect(candidate.burntFractionAtMuzzle).toBeGreaterThanOrEqual(0);
      expect(candidate.burntFractionAtMuzzle).toBeLessThanOrEqual(1);
      if (candidate.burnoutFractionOfBarrel !== undefined) {
        expect(candidate.burnoutFractionOfBarrel).toBeGreaterThan(0);
        expect(candidate.burnoutFractionOfBarrel).toBeLessThanOrEqual(1);
      }
    }
    // Pressure is a gate: an over-maximum candidate scores below every in-pressure one.
    const overMax = result.powders.filter((candidate) => candidate.headroom < 0);
    const inPressure = result.powders.filter((candidate) => candidate.headroom >= 0);
    if (overMax.length > 0 && inPressure.length > 0) {
      expect(Math.max(...overMax.map((candidate) => candidate.score)))
        .toBeLessThan(Math.min(...inPressure.map((candidate) => candidate.score)));
    }
    // 100 % burn first, burnout decreasing from 100 % of the barrel; in-pressure before over-maximum.
    const firstOverMax = result.powders.findIndex((candidate) => candidate.headroom < 0);
    if (firstOverMax >= 0) {
      expect(result.powders.slice(firstOverMax).every((candidate) => candidate.headroom < 0)).toBe(true);
    }
    for (const group of [inPressure, overMax]) {
      const full = group.filter((candidate) => candidate.burntFractionAtMuzzle >= 0.999);
      const partial = group.filter((candidate) => candidate.burntFractionAtMuzzle < 0.999);
      expect(group.slice(0, full.length)).toEqual(full);
      const burnouts = full.map((candidate) => candidate.burnoutFractionOfBarrel ?? -Infinity);
      expect(burnouts).toEqual([...burnouts].sort((a, b) => b - a));
      const burnt = partial.map((candidate) => candidate.burntFractionAtMuzzle);
      expect(burnt).toEqual([...burnt].sort((a, b) => b - a));
    }
    const stocked = result.powders.find((candidate) => candidate.maker === first.maker && candidate.product === first.product);
    expect(stocked?.inStock).toBe(true);
  });

  it('skips a powder with no bulk density instead of simulating it on a guess', () => {
    const result = recommend({
      caliber: caliberEntry.value, barrelLength: 0.61, projectile: projectileEntry.value,
      engine: grtTraditional, powders: [{ ...powders[0]!, bulkDensity: 0 }], stock: [],
    });
    expect(result.powders).toEqual([]);
  });

  it('lists primers by type match, then quantity, and flags unknown cartridge types', () => {
    const result = recommend({
      caliber: { ...caliberEntry.value, name: '6.5 Creedmoor' }, barrelLength: 0.61, projectile: projectileEntry.value,
      engine: grtTraditional, powders: [], stock: [
        stockItem({ kind: 'primer', name: 'Wrong', quantity: 900, primerType: 'small-rifle' }),
        stockItem({ kind: 'primer', name: 'Right', quantity: 10, primerType: 'large-rifle' }),
        stockItem({ kind: 'primer', name: 'Unknown', quantity: 50 }),
      ],
    });
    expect(result.primerType).toBe('large-rifle');
    expect(result.primers.map(({ item, matchesType }) => [item.name, matchesType])).toEqual([
      ['Right', true], ['Wrong', false], ['Unknown', false],
    ]);
    const unknown = recommend({
      caliber: { ...caliberEntry.value, name: 'Unlisted cartridge' }, barrelLength: 0.61, projectile: projectileEntry.value,
      engine: grtTraditional, powders: [], stock: [stockItem({ kind: 'primer', name: 'Any', quantity: 1, primerType: 'large-rifle' })],
    });
    expect(unknown.primerType).toBeUndefined();
    expect(unknown.primers[0]?.matchesType).toBe(false);
  });
});

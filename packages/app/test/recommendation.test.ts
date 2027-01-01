import { grtTraditional } from '@gordons-legacy/engine';
import { describe, expect, it } from 'vitest';
import { communityComponents } from '../src/state/components.ts';
import { createLoad } from '../src/state/new-load.ts';
import { orderByHeadroom, recommend } from '../src/state/recommendation.ts';
import type { StockItem } from '../src/state/inventory.ts';

const entries = communityComponents();
const projectileEntry = entries.find((entry) => entry.kind === 'projectile')!;
if (projectileEntry.kind !== 'projectile') throw new Error('Missing fixture');
const powders = entries.flatMap((entry) => (entry.kind === 'propellant' ? [entry.value] : []));
// The burnout ≥ 80 % filter can empty a fixture caliber: use the first one that still yields candidates.
const caliberEntry = entries.find((entry) => entry.kind === 'caliber'
  && recommend({ caliber: entry.value, barrelLength: 0.61, projectile: projectileEntry.value, engine: grtTraditional, powders, stock: [] }).powders.length > 0)!;
if (caliberEntry.kind !== 'caliber') throw new Error('Missing fixture');

function stockItem(partial: Partial<StockItem> & Pick<StockItem, 'kind' | 'name' | 'quantity'>): StockItem {
  return { id: partial.name, updatedAt: '2026-12-31T00:00:00Z', ...partial };
}

describe('orderByHeadroom', () => {
  it('orders by headroom ascending to the whole percent (closest to Pmax first), then burnout decreasing from 110 % of the barrel, over-maximum and unscored last', () => {
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }, { id: 'f' }];
    const info = new Map([
      ['a', { headroom: 0.2, burntFractionAtMuzzle: 1, burnoutFractionOfBarrel: 0.5, overMax: false }],
      ['b', { headroom: -0.1, burntFractionAtMuzzle: 1, burnoutFractionOfBarrel: 0.9, overMax: true }],
      ['c', { headroom: 0.054, burntFractionAtMuzzle: 0.92, burnoutFractionOfBarrel: 0.8, overMax: false }],
      ['d', { headroom: 0.051, burntFractionAtMuzzle: 0.85, burnoutFractionOfBarrel: undefined, overMax: false }],
      ['f', { headroom: 0.051, burntFractionAtMuzzle: 1, burnoutFractionOfBarrel: 0.2, overMax: false }],
    ]);
    expect(orderByHeadroom(items, (item) => info.get(item.id)).map((item) => item.id))
      .toEqual(['d', 'c', 'f', 'a', 'b', 'e']);
    expect(items.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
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
    expect(result.probeFill).toBe(1.0);
    expect(result.powders.length).toBeGreaterThan(0);
    for (const candidate of result.powders) {
      expect(candidate.chargeMass).toBeGreaterThan(0);
      expect(candidate.maxChargeMass).toBeGreaterThan(0);
      // The dose never exceeds 100 % of the free space at maximum overall length.
      const dims = caliberEntry.value.caseDimensions;
      const seatingDepth = dims !== undefined && dims.maximumOverallLength > dims.caseLength
        ? dims.caseLength + projectileEntry.value.length - dims.maximumOverallLength : 0;
      const freeVolume = caliberEntry.value.typicalCaseCapacity!
        - (seatingDepth > 0 ? Math.PI * (projectileEntry.value.diameter / 2) ** 2 * seatingDepth : 0);
      expect(candidate.maxChargeMass).toBeLessThanOrEqual(freeVolume * candidate.propellant.bulkDensity + 1e-12);
      expect(candidate.velocity).toBeGreaterThan(0);
      expect(candidate.maxPressure).toBeGreaterThan(0);
      expect(candidate.headroom).toBeCloseTo((caliberEntry.value.maxPressure - candidate.maxPressure) / caliberEntry.value.maxPressure, 12);
      // Velocity and pressure are reported at the maximum dose, never over Pmax.
      expect(candidate.maxPressure).toBeLessThanOrEqual(caliberEntry.value.maxPressure);
      expect(candidate.headroom).toBeGreaterThanOrEqual(0);
      // Still burning at the muzzle with less than 95 % burnt is discarded.
      if (candidate.burnoutFractionOfBarrel === undefined) {
        expect(candidate.burntFractionAtMuzzle).toBeGreaterThanOrEqual(0.95);
      }
      expect(candidate.burntFractionAtMuzzle).toBeLessThanOrEqual(1);
      if (candidate.burnoutFractionOfBarrel !== undefined) {
        expect(candidate.burnoutFractionOfBarrel).toBeGreaterThan(0);
        expect(candidate.burnoutFractionOfBarrel).toBeLessThanOrEqual(1);
      }
      // The maximum dose simulates at or under the standard pressure, even when the probe is over.
      const checkValues: Parameters<typeof createLoad>[4] = {
        maxPressure: caliberEntry.value.maxPressure, sebertFactor: caliberEntry.value.sebertFactor, barrelLength: 0.61,
        shotStartPressure: projectileEntry.value.shotStartPressure, chargeMass: candidate.maxChargeMass, temperature: 294.15,
      };
      if (caliberEntry.value.typicalCaseCapacity !== undefined) checkValues.caseCapacity = caliberEntry.value.typicalCaseCapacity;
      if (caliberEntry.value.caseDimensions?.caseLength !== undefined) {
        checkValues.caseLength = caliberEntry.value.caseDimensions.caseLength;
        checkValues.overallLength = caliberEntry.value.caseDimensions.maximumOverallLength > caliberEntry.value.caseDimensions.caseLength
          ? caliberEntry.value.caseDimensions.maximumOverallLength
          : caliberEntry.value.caseDimensions.caseLength + projectileEntry.value.length;
      }
      if (caliberEntry.value.rifling?.grooveDiameter !== undefined) checkValues.grooveDiameter = caliberEntry.value.rifling.grooveDiameter;
      if (caliberEntry.value.rifling?.effectiveBoreArea !== undefined) checkValues.effectiveBoreArea = caliberEntry.value.rifling.effectiveBoreArea;
      const atMax = createLoad('check', caliberEntry.value, projectileEntry.value, candidate.propellant, checkValues);
      expect(atMax.ok).toBe(true);
      if (atMax.ok) {
        const simulated = grtTraditional.simulate(atMax.value);
        expect(simulated.ok).toBe(true);
        if (simulated.ok) {
          expect(simulated.simulation.maxPressure).toBeLessThanOrEqual(caliberEntry.value.maxPressure);
          expect(simulated.simulation.maxPressure).toBeCloseTo(candidate.maxPressure, 6);
          expect(simulated.simulation.muzzleVelocity).toBeCloseTo(candidate.velocity, 6);
        }
      }
    }
    // Headroom at the maximum dose ascending to the whole percent (closest to Pmax first).
    const headrooms = result.powders.map((candidate) => Math.round(candidate.headroom * 100));
    expect(headrooms).toEqual([...headrooms].sort((a, b) => a - b));
    // Burnout before 80 % of the barrel is excluded; still burning at the muzzle stays when ≥ 95 % is burnt.
    for (const candidate of result.powders) {
      if (candidate.burnoutFractionOfBarrel !== undefined) expect(candidate.burnoutFractionOfBarrel).toBeGreaterThanOrEqual(0.8);
      else expect(candidate.burntFractionAtMuzzle).toBeGreaterThanOrEqual(0.95);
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

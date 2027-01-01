import { readdirSync, readFileSync } from 'node:fs';
import { importGrtPropellant } from '@gordons-legacy/formats';
import { expect, test } from 'vitest';
import { byCombinedFactor, powderFactors, powdersNearBrp } from '../src/analysis/powder-factors.ts';

const folder = new URL('../../formats/test/fixtures/cc0/powders/', import.meta.url);

test.each(readdirSync(folder))('%s: Br, Bp and Brp as GRT stored them', (file) => {
  const text = readFileSync(new URL(file, folder), 'utf8');
  const stored = (name: string) => Number(new RegExp(`name="${name}" value="([^"]*)"`).exec(text)![1]);
  const result = importGrtPropellant(text);
  if (!result.ok) throw new Error(file);
  const factors = powderFactors(result.value);
  // GRT stores them with 4 decimals.
  expect(factors.brisance).toBeCloseTo(stored('Br'), 3);
  expect(factors.progressivity).toBeCloseTo(stored('Bp'), 3);
  expect(factors.combined).toBeCloseTo(stored('Brp'), 3);
});

test('powdersNearBrp keeps the window around the reference, in Brp order, reference included', () => {
  const load = (file: string) => {
    const result = importGrtPropellant(readFileSync(new URL(file, folder), 'utf8'));
    if (!result.ok) throw new Error(file);
    return result.value;
  };
  const files = readdirSync(folder);
  const powders = files.map(load);
  const reference = powders[0]!;
  const near = powdersNearBrp(powders, reference, 0.1);
  expect(near.map(({ propellant }) => propellant)).toContain(reference);
  expect(near.every(({ delta }) => Math.abs(delta) <= 0.1)).toBe(true);
  expect(near.map(({ factors }) => factors.combined)).toEqual([...near.map(({ factors }) => factors.combined)].sort((a, b) => a - b));
  // A powder whose Brp is outside the window is dropped; the reference's own delta is 0.
  expect(near.find(({ propellant }) => propellant === reference)?.delta).toBe(0);
  expect(powdersNearBrp(powders, reference, 0)).toEqual(near.filter(({ delta }) => delta === 0));
  expect(powdersNearBrp(powders, { ...reference, heatCapacityRatio: 1 }, 0.5)).toEqual([]);
  expect(powdersNearBrp(powders, reference, -0.1)).toEqual([]);
  expect(near.length).toBeLessThanOrEqual(powders.length);
});

test('a powder without factors (k of 1 or less) sorts last, and the order stays defined (#32)', () => {
  const powder = (file: string, heatCapacityRatio?: number) => {
    const result = importGrtPropellant(readFileSync(new URL(file, folder), 'utf8'));
    if (!result.ok) throw new Error(file);
    return powderFactors(heatCapacityRatio === undefined ? result.value : { ...result.value, heatCapacityRatio });
  };
  const [first, second] = readdirSync(folder);
  const real = [powder(first!), powder(second!)];
  const none = [powder(first!, 1), powder(first!, 0.9)];
  expect(none.every((factors) => Number.isNaN(factors.combined))).toBe(true);
  const sorted = [none[0]!, real[0]!, none[1]!, real[1]!].sort(byCombinedFactor);
  expect(sorted.slice(0, 2).map((factors) => factors.combined)).toEqual(real.map((factors) => factors.combined).sort((a, b) => a - b));
  expect(sorted.slice(2).every((factors) => Number.isNaN(factors.combined))).toBe(true);
});

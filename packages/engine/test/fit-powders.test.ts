/**
 * The powder-fit machinery (tools/data/fit-powders/): the study's published conditions become fitting
 * cases — the caliber resolves, the printed bullet keys are identified against the GRT catalogue — and
 * the fit runs on them. The numbers the Winchester 748 fit lands on live in the fit JSON the CLI
 * writes and the app's table carries (checked by the app's powder-fits test); what is checked here is
 * the machinery on the real conditions.
 */
import { describe, expect, it } from 'vitest';
import { units } from '@gordons-legacy/formats';
import { fittingPool, powderCases, publishedConditions } from '../../../tools/data/fit-powders/published-cases.ts';
import { decodePrintedKey, identifyProjectile } from '../../../tools/data/fit-powders/bullet-identification.ts';
import { findCaliberCip, resolveCaliberNames } from '../../../tools/data/fit-powders/caliber-resolution.ts';
import { caliberKey, fitFold } from '../../../tools/data/fit-powders/fitting.ts';
import { normalisedName } from '../../../tools/validation/pressure/component-pool.ts';

/** The Winchester 748 cases: every published condition of it, over the community pool and the GRT catalogue. */
function winchester748Cases() {
  const { pool, dropped } = fittingPool();
  expect(dropped).toBe(0);
  return powderCases(publishedConditions(), { maker: 'Winchester', product: '748' }, pool);
}

describe('decodePrintedKey', () => {
  it('reads the weight and the caliber of a printed key', () => {
    const decoded = decodePrintedKey('150 GR. NOS E-TIP (.308)');
    expect(decoded?.massGr).toBe(150);
    // The caliber prints as `(.308)`: inches, the leading zero left off.
    expect(decoded?.diameter).toBeCloseTo(0.308 * units.INCH, 12);
  });

  it('has nothing to say about a key without a printed caliber', () => {
    expect(decodePrintedKey('65 GR. HDY V-MAX')).toBeUndefined();
  });
});

describe('the caliber resolution', () => {
  const pool = fittingPool().pool;

  it('maps the printed names through the alias table', () => {
    const resolved = findCaliberCip(pool, '223 REMINGTON');
    expect('missing' in resolved).toBe(false);
    if ('missing' in resolved) return;
    expect(normalisedName(resolved.found.value.name)).toBe(normalisedName('.223 Rem.'));
    expect(resolved.found.value.standard).toBe('CIP');
  });

  it('resolves 6 mm ARC to the C.I.P. definition, not the community WildCat', () => {
    const deduped = resolveCaliberNames(pool);
    const entries = deduped.calibers.filter((entry) => normalisedName(entry.value.name) === '6mmarc');
    expect(entries).toHaveLength(1);
    expect(entries[0]?.value.standard).toBe('CIP');
    expect(entries[0]?.value.maxPressure).toBe(430e6);
  });

  it('keys the calibers the folds deal by', () => {
    expect(caliberKey('.30-06 Spring.')).toBe('3006spring');
    expect(caliberKey('6 mm ARC')).toBe('6mmarc');
  });
});

describe('identifyProjectile', () => {
  const pool = fittingPool().pool;

  it('takes the record the key names for its length and base', () => {
    const identified = identifyProjectile('150 GR. NOS E-TIP (.308)', 150 * units.GRAIN, pool);
    expect('missing' in identified).toBe(false);
    if ('missing' in identified) return;
    expect(identified.found.name).toBe('150 GR. NOS E-TIP (.308)');
    expect(identified.found.diameter).toBeCloseTo(0.308 * units.INCH, 12);
    expect(identified.note).toContain('E-Tip 59378');
    expect(identified.found.length).toBeGreaterThan(0.02);
  });

  it('takes published dimensions for a bullet the catalogue lacks', () => {
    const identified = identifyProjectile('55 GR. BAR TSX FB (.224)', 55 * units.GRAIN, pool);
    expect('missing' in identified).toBe(false);
    if ('missing' in identified) return;
    expect(identified.found.base.shape).toBe('flat');
    expect(identified.found.length * 39.37).toBeCloseTo(0.794, 2);
    expect(identified.note).toContain('30182');
  });

  it('refuses a record whose figures do not match the key', () => {
    // FTX 30395 is a 160 gr .308 bullet; the key asks .358 — the diameter is outside the 2 % the check allows.
    const only30395 = {
      ...pool,
      projectiles: pool.projectiles.filter((entry) => normalisedName(`${entry.value.maker} ${entry.value.product}`) === 'hornadyftx30395'),
    };
    expect(only30395.projectiles.length).toBeGreaterThan(0);
    const identified = identifyProjectile('160 GR. HDY FTX (.358)', 160 * units.GRAIN, only30395);
    expect('missing' in identified).toBe(true);
  });
});

describe('the Winchester 748 cases', () => {
  const build = winchester748Cases();

  it('turns the 89 published conditions into 81 cases', () => {
    expect(build.cases).toHaveLength(81);
    // The eight 22 ARC rows: no pool holds a 22 ARC definition.
    expect(build.skipped).toHaveLength(8);
    for (const skip of build.skipped) expect(skip.reason).toContain('22 ARC');
  });

  it('identifies the printed bullet keys it needs', () => {
    expect(build.projectiles.size).toBeGreaterThanOrEqual(30);
    for (const c of build.cases) expect(c.load.projectile.length).toBeGreaterThan(0.01);
  });

  it('deals the calibers into usable folds', () => {
    const calibers = new Set(build.cases.map((c) => c.caliber));
    expect(calibers.size).toBe(10);
  });

  it('fits and checks on the real cases', () => {
    const sets = [...new Set(build.cases.map((c) => c.set))].sort();
    const result = fitFold(build.cases, 2, sets, { iterations: 15, pressureWeight: 1, regularise: 0 });
    expect(result).not.toBeNull();
    if (result === null) return;
    expect(result.train.length).toBeGreaterThanOrEqual(6);
    expect(result.test.length).toBeGreaterThanOrEqual(2);
    // The study's conditions carry no fill ratios: the load's own powder record gives the bulk density.
    expect(result.pcdSource).toBe("the load's own powder record");
    expect(result.values.bulkDensity).toBe(971);
    expect(result.values.kappa).toBe(1.23);
    expect(result.values.materialDensity).toBe(1600);
    expect(result.mine.n + result.mine.failed).toBe(result.test.length);
    expect(result.inSample.n + result.inSample.failed).toBe(result.train.length);
  }, 120_000);
});
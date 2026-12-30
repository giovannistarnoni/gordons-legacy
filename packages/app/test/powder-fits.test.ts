import { biVerified, simulateBi } from '@gordons-legacy/engine';
import { importGrtLoad, type Load } from '@gordons-legacy/formats';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { biVerifiedFitted, allPowderFits, powderFitFor } from '../src/state/powder-fits.ts';

/**
 * The powder fits the app bundles (state/powder-fits.ts, data/powder-fits.json): which loads take a
 * fit, by maker and product or alias, and the fitted BI Verified engine that applies them. Two
 * provenances — BallisticaInterna's shipped fits and the fits made from the pressure study's published
 * conditions. The fit values themselves are ported by tools/data/build-powder-fits.ts and stay verbatim
 * from the fit file each record names — what is checked here is the lookup, the shape, the provenance,
 * and that the engine applies.
 */

const load: Load = (() => {
  const result = importGrtLoad(
    readFileSync(new URL('../../formats/test/fixtures/cc0/loads/327_Federal_Magnum_by_dpeppe01_2022.12.12.grtload', import.meta.url), 'utf8'),
  );
  if (!result.ok) throw new Error('fixture');
  return result.value;
})();

describe('the powder fit lookup', () => {
  it('matches on maker and product, exactly', () => {
    const fit = powderFitFor('Norma', '203B');
    expect(fit).toBeDefined();
    expect(fit?.product).toBe('203B');
    expect(fit?.set).toBe('sax');
  });

  it('matches the alias when the load carries BI\'s name instead of GRT\'s', () => {
    // The corpus loads carry GRT's suffix (S070-02); BI fits the powder as S070. Either name matches.
    expect(powderFitFor('Lovex', 'S070-02')?.product).toBe('S070-02');
    expect(powderFitFor('Lovex', 'S070')?.product).toBe('S070-02');
    expect(powderFitFor('Lovex', 'S060-02')?.product).toBe('S060-02');
    expect(powderFitFor('Lovex', 'S060')?.product).toBe('S060-02');
  });

  it('refuses a powder it has no fit for, and one another maker spells alike', () => {
    // F-REX Purple and BP 106 Light Rifle are the uncovered corpus powders: no fit yet.
    expect(powderFitFor('Fiocchi', 'F-REX Purple')).toBeUndefined();
    expect(powderFitFor('B&P', 'BP 106 Light Rifle')).toBeUndefined();
    // The maker must match too: a Norma load is not a Lovex powder.
    expect(powderFitFor('Norma', 'S070')).toBeUndefined();
    expect(powderFitFor('Vihtavuori', 'N110')).toBeDefined();
  });
});

describe('the bundled fits', () => {
  it('holds the 11 corpus powders BI had fitted and the one the study fitted', () => {
    expect(allPowderFits()).toHaveLength(12);
  });

  it('carries the fit constants and a sane shape for every record', () => {
    for (const fit of allPowderFits()) {
      // κ and ρ_c are the fit's fixed constants (upstream docs/MODEL.md); Q_ex stays in the fit range.
      expect(fit.kappa).toBe(1.23);
      expect(fit.materialDensity).toBe(1600);
      expect(fit.Qex).toBeGreaterThan(3.4e6);
      expect(fit.Qex).toBeLessThan(4.4e6);
      expect(fit.z1).toBeGreaterThan(0);
      expect(fit.z2).toBeGreaterThan(fit.z1);
      expect(fit.bulkDensity).toBeGreaterThan(0);
      expect(fit.Ba).toBeGreaterThan(0);
      expect(fit.source.length).toBeGreaterThan(0);
      expect(fit.loadsFit).toBeGreaterThan(0);
    }
  });

  it('names the study fit\'s provenance', () => {
    const fit = powderFitFor('Winchester', '748');
    expect(fit).toBeDefined();
    expect(fit?.set).toBe('hodgdon-annual-manual-2025+hodgdon-m1-garand');
    expect(fit?.source).toBe('tools/data/fit-powders/winchester-748-fit.json');
    expect(fit?.fitStatus).toContain("the study's published conditions");
    // Fold 2 of the ten calibers held out; the bulk density is the load's own powder record's (971).
    expect(fit?.loadsFit).toBe(55);
    expect(fit?.loadsCheck).toBe(26);
    expect(fit?.bulkDensity).toBe(971);
    expect(fit?.handgunShare).toBe(0);
  });
});

describe('the fitted BI Verified engine', () => {
  it('keeps the bare engine\'s id and name, so the setting and the label do not change', () => {
    expect(biVerifiedFitted.id).toBe('bi-verified');
    expect(biVerifiedFitted.name).toBe(biVerified.name);
  });

  it('simulates a load whose powder has a fit with the fit\'s values, and leaves the others alone', () => {
    // The fixture's powder is Federal's; renamed to Norma 203B it takes the 203B fit. The bare engine
    // and the fitted one must then differ — the fit's burn values are not the fixture's.
    const norma = { ...load, propellant: { ...load.propellant, maker: 'Norma', product: '203B' } };
    const bare = biVerified.simulate(norma);
    const fitted = biVerifiedFitted.simulate(norma);
    if (!bare.ok || !fitted.ok) throw new Error('both simulate');
    expect(fitted.simulation.muzzleVelocity).not.toBeCloseTo(bare.simulation.muzzleVelocity, 0);
    expect(fitted.simulation.maxPressure).not.toBeCloseTo(bare.simulation.maxPressure, 0);
    // The same load through the bare engine is the bare engine's own result: the fit changed nothing else.
    expect(biVerified.simulate(norma)).toEqual(bare);
    expect(simulateBi(norma)).toEqual(bare);
  });

  it('applies the study-fitted Winchester 748 too', () => {
    const win748 = { ...load, propellant: { ...load.propellant, maker: 'Winchester', product: '748' } };
    const bare = biVerified.simulate(win748);
    const fitted = biVerifiedFitted.simulate(win748);
    if (!bare.ok || !fitted.ok) throw new Error('both simulate');
    expect(fitted.simulation.muzzleVelocity).not.toBeCloseTo(bare.simulation.muzzleVelocity, 0);
    expect(biVerified.simulate(win748)).toEqual(bare);
  });

  it('leaves a powder without a fit to the load\'s own parameters', () => {
    expect(biVerifiedFitted.simulate(load)).toEqual(biVerified.simulate(load));
  });
});
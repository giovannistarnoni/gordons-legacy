import { readFileSync } from 'node:fs';
import { importGrtLoad, type Load } from '@gordons-legacy/formats';
import { describe, expect, it } from 'vitest';
import { biVerified, simulateBi, toBiInput, type PowderModelFit } from '../src/index.ts';

/**
 * A BallisticaInterna powder fit applied to a load (bi/powder-fit.ts, bi/adapter.ts): the fit replaces
 * the burn values the solver reads, for that simulation only — the load document keeps its own GRT
 * powder parameters. The values below are the ported fit for Norma 203B (the sax set,
 * upstream `data/fits-shipped.json`), verbatim.
 */

const FIT_203B: PowderModelFit = {
  Ba: 0.48906977441328303,
  a0: 3.1351045598008067,
  z1: 0.5414140920132078,
  z2: 0.8149633138508456,
  Qex: 3957000,
  kappa: 1.23,
  materialDensity: 1600,
  bulkDensity: 890,
};

function load(): Load {
  const result = importGrtLoad(
    readFileSync(new URL('../../formats/test/fixtures/cc0/loads/327_Federal_Magnum_by_dpeppe01_2022.12.12.grtload', import.meta.url), 'utf8'),
  );
  if (!result.ok) throw new Error('fixture');
  return result.value;
}

describe('the fit in the solver input', () => {
  it('replaces the eight values the fit carries, and keeps the rest of the load\'s', () => {
    const source = load();
    const own = toBiInput(source);
    const fitted = toBiInput(source, FIT_203B);
    expect(fitted.propellant.Ba).toBe(FIT_203B.Ba);
    expect(fitted.propellant.a0).toBe(FIT_203B.a0);
    expect(fitted.propellant.z1).toBe(FIT_203B.z1);
    expect(fitted.propellant.z2).toBe(FIT_203B.z2);
    expect(fitted.propellant.Qex).toBe(FIT_203B.Qex);
    expect(fitted.propellant.kappa).toBe(FIT_203B.kappa);
    expect(fitted.propellant.materialDensity).toBe(FIT_203B.materialDensity);
    expect(fitted.propellant.bulkDensity).toBe(FIT_203B.bulkDensity);
    // The fit carries none of these: a₁, the temperature coefficients, the covolume and the charge stay.
    expect(fitted.propellant.a1).toBe(own.propellant.a1);
    expect(fitted.propellant.tcc).toBe(own.propellant.tcc);
    expect(fitted.propellant.tch).toBe(own.propellant.tch);
    expect(fitted.propellant.covolume).toBe(own.propellant.covolume);
    expect(fitted.propellant.charge).toBe(own.propellant.charge);
    expect(fitted.propellant.temperature).toBe(own.propellant.temperature);
    // Everything outside the propellant is the same load.
    expect(fitted.projectile).toEqual(own.projectile);
    expect(fitted.cartridge).toEqual(own.cartridge);
  });

  it('changes the simulation, and only through the powder', () => {
    const source = load();
    const bare = simulateBi(source);
    const fitted = simulateBi(source, FIT_203B);
    if (!bare.ok || !fitted.ok) throw new Error('both simulate');
    expect(fitted.simulation.muzzleVelocity).not.toBeCloseTo(bare.simulation.muzzleVelocity, 0);
    expect(fitted.simulation.maxPressure).not.toBeCloseTo(bare.simulation.maxPressure, 0);
    // The bare engine and simulateBi without a fit are the same result.
    expect(biVerified.simulate(source)).toEqual(bare);
  });
});
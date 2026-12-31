import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importGrtLoad, seatingDepth, type Load } from '@gordons-legacy/formats';
import { describe, expect, it } from 'vitest';
import { biVerified, grtTraditional, toBiInput } from '../src/index.ts';

const FIXTURE = join(import.meta.dirname, '../../formats/test/fixtures/cc0/loads/327_Federal_Magnum_by_dpeppe01_2022.12.12.grtload');

function load(): Load {
  const result = importGrtLoad(readFileSync(FIXTURE, 'utf8'));
  if (!result.ok) throw new Error('fixture');
  return result.value;
}

describe('the peak-pressure warning', () => {
  it('warns when the simulated peak exceeds the cartridge maximum, in both engines', () => {
    const over = load();
    // One pascal below the simulated peak: whatever the engines compute, it is over.
    const peak = (engine: typeof grtTraditional) => {
      const result = engine.simulate(load());
      if (!result.ok) throw new Error('fixture did not simulate');
      return result.simulation.maxPressure;
    };
    over.cartridge.maxPressure = peak(grtTraditional) - 1;
    for (const engine of [grtTraditional, biVerified]) {
      const result = engine.simulate(over);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.simulation.warnings).toContain('pressure-above-maximum');
    }
  });

  it('stays silent when the peak is under the published maximum', () => {
    const under = load();
    under.cartridge.maxPressure = 1e12;
    const result = grtTraditional.simulate(under);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.simulation.warnings).not.toContain('pressure-above-maximum');
  });
});

describe('the adapter to the solver input', () => {
  it('maps the load field by field, converting only the temperature', () => {
    const source = load();
    const bi = toBiInput(source);
    expect(bi.cartridge.caseVolume).toBe(source.cartridge.caseCapacity);
    expect(bi.cartridge.caseLength).toBe(source.cartridge.caseLength);
    expect(bi.cartridge.boreArea).toBe(source.cartridge.effectiveBoreArea);
    expect(bi.cartridge.grooveDiameter).toBe(source.cartridge.grooveDiameter);
    expect(bi.cartridge.maxPressure).toBe(source.cartridge.maxPressure);
    expect(bi.cartridge.sebert).toBe(source.cartridge.sebertFactor);
    expect(bi.gun.barrelLength).toBe(source.barrel.length);
    expect(bi.gun.twistLength).toBe(source.barrel.twistLength);
    expect(bi.gun.gunMass).toBe(source.barrel.gunMass ?? 0);
    expect(bi.projectile.mass).toBe(source.projectile.mass);
    expect(bi.projectile.seatingDepth).toBe(seatingDepth(source));
    expect(bi.projectile.startPressure).toBe(source.projectile.shotStartPressure);
    expect(bi.propellant.Ba).toBe(source.propellant.burnModel.vivacity);
    expect(bi.propellant.Qex).toBe(source.propellant.heatOfExplosion);
    expect(bi.propellant.kappa).toBe(source.propellant.heatCapacityRatio);
    expect(bi.propellant.a0).toBe(source.propellant.burnModel.a0);
    expect(bi.propellant.z1).toBe(source.propellant.burnModel.z1);
    expect(bi.propellant.z2).toBe(source.propellant.burnModel.z2);
    expect(bi.propellant.materialDensity).toBe(source.propellant.grainDensity);
    expect(bi.propellant.bulkDensity).toBe(source.propellant.bulkDensity);
    expect(bi.propellant.tcc).toBe(source.propellant.burnModel.coldTemperatureCoefficient);
    expect(bi.propellant.tch).toBe(source.propellant.burnModel.hotTemperatureCoefficient);
    expect(bi.propellant.charge).toBe(source.charge.mass);
    // The load stores kelvin, the solver Celsius.
    expect(bi.propellant.temperature).toBeCloseTo(source.charge.temperature - 273.15, 12);
    expect(bi.propellant.referenceTemperature).toBe(21);
  });

  it('treats GRT\'s semi-spherical hollow base as flat, as both models do', () => {
    const source = load();
    const rounded: Load = {
      ...source,
      projectile: { ...source.projectile, base: { shape: 'hollow-round', length: 0.002, diameterA: 0.007, diameterB: 0.008 } },
    };
    const bi = toBiInput(rounded);
    expect(bi.projectile.tailType).toBe('flat');
    expect(bi.projectile.tailLength).toBe(0.002);
  });

  it('reads a boat-tail through with its cone', () => {
    const source = load();
    const boat: Load = {
      ...source,
      projectile: { ...source.projectile, base: { shape: 'boattail', length: 0.008, diameterA: 0.0078, diameterB: 0.006 } },
    };
    const bi = toBiInput(boat);
    expect(bi.projectile.tailType).toBe('boattail');
    expect(bi.projectile.tailDiameterB).toBe(0.006);
  });
});

describe('the BI verified engine', () => {
  it('simulates a load to the muzzle with a complete curve', () => {
    const result = biVerified.simulate(load());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { simulation } = result;
    expect(simulation.engine).toBe('bi-verified');
    expect(simulation.curve.travel.length).toBe(2000);
    expect(simulation.muzzleVelocity).toBeGreaterThan(0);
    expect(simulation.maxPressure).toBeGreaterThan(simulation.muzzlePressure);
    expect(simulation.maxPressureTravel).toBeGreaterThan(0);
    expect(simulation.caseFill).toBeGreaterThan(0);
    expect(simulation.barrelTime).toBeGreaterThan(0);
    expect(simulation.leadTime).toBeGreaterThan(0);
    for (const values of Object.values(simulation.curve)) expect(values.every(Number.isFinite)).toBe(true);
  });

  it('stays in the same family as GRT Traditional on the same load', () => {
    const source = load();
    const grt = grtTraditional.simulate(source);
    const bi = biVerified.simulate(source);
    expect(grt.ok).toBe(true);
    expect(bi.ok).toBe(true);
    if (!grt.ok || !bi.ok) return;
    // Different models of the same load: same order of magnitude, not parity. The corpus compares them.
    expect(bi.simulation.muzzleVelocity / grt.simulation.muzzleVelocity).toBeCloseTo(1, 0);
    expect(bi.simulation.maxPressure / grt.simulation.maxPressure).toBeCloseTo(1, 0);
  });

  it('refuses what it does not model', () => {
    const source = load();
    const jumped: Load = { ...source, barrel: { ...source.barrel, jumpToLands: 0.001 } };
    const result = biVerified.simulate(jumped);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.problems[0]!.code).toBe('not-modelled');
  });

  it('reports a load that does not fit as the format\'s problem, not a crash', () => {
    const source = load();
    const absurd: Load = { ...source, charge: { ...source.charge, mass: source.charge.mass * 4 } };
    const result = biVerified.simulate(absurd);
    // Either the shared validation or the solver's own check refuses it.
    expect(result.ok).toBe(false);
  });
});
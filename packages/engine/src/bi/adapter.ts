import type { Load } from '@gordons-legacy/formats';
import { seatingDepth } from '@gordons-legacy/formats';
import type { LoadInput, TailType } from '@gordons-legacy/bi-solver';
import type { PowderModelFit } from './powder-fit.ts';

/**
 * A load's document fields as the BI solver reads them. The two formats describe the same quantities in
 * SI already; the adapter maps names and converts the few that differ (the powder temperature, kelvin to
 * Celsius, and the base shape). It is the only place the two vocabularies meet.
 *
 * With a `fit`, the powder's burn values come from the fit instead of the load (powder-fit.ts): the
 * app applies the BallisticaInterna fits through BI Verified, and a load simulated with the fit keeps
 * its own document untouched. The fit carries no temperature coefficients, no covolume and no a₁;
 * those stay the load's.
 */
export function toBiInput(load: Load, fit?: PowderModelFit): LoadInput {
  const { cartridge: c, barrel: b, projectile: p, propellant: w, charge } = load;
  return {
    cartridge: {
      caseVolume: c.caseCapacity,
      caseLength: c.caseLength,
      boreArea: c.effectiveBoreArea,
      grooveDiameter: c.grooveDiameter,
      maxPressure: c.maxPressure,
      sebert: c.sebertFactor,
    },
    gun: {
      barrelLength: b.length,
      twistLength: b.twistLength ?? 0,
      gunMass: b.gunMass ?? 0,
    },
    projectile: {
      diameter: p.diameter,
      mass: p.mass,
      length: p.length,
      seatingDepth: seatingDepth(load),
      // GRT's simulation reads the caliber's ps; the projectile's gpressure is a copy (projectile.ts).
      startPressure: p.shotStartPressure,
      tailType: toTailType(p.base),
      tailLength: p.base.shape === 'flat' ? 0 : p.base.length,
      tailDiameterA: p.base.shape === 'flat' ? 0 : p.base.diameterA,
      tailDiameterB: p.base.shape === 'flat' ? 0 : p.base.diameterB,
    },
    propellant: {
      Ba: fit?.Ba ?? w.burnModel.vivacity,
      Qex: fit?.Qex ?? w.heatOfExplosion,
      kappa: fit?.kappa ?? w.heatCapacityRatio,
      a0: fit?.a0 ?? w.burnModel.a0,
      a1: w.burnModel.a1,
      z1: fit?.z1 ?? w.burnModel.z1,
      z2: fit?.z2 ?? w.burnModel.z2,
      // Kept for the record: the solver derives the covolume from the material density instead.
      covolume: w.covolume,
      materialDensity: fit?.materialDensity ?? w.grainDensity,
      bulkDensity: fit?.bulkDensity ?? w.bulkDensity,
      // GRT's reference temperature is 21 °C in every file seen; the solver hardcodes it too.
      referenceTemperature: 21,
      // The load stores kelvin, the solver works in Celsius.
      temperature: charge.temperature - ZERO_CELSIUS,
      tcc: w.burnModel.coldTemperatureCoefficient,
      tch: w.burnModel.hotTemperatureCoefficient,
      charge: charge.mass,
    },
  };
}

const ZERO_CELSIUS = 273.15;

/**
 * GRT's base codes to the solver's: `hollow-round` (GRT's semi-spherical hollow, code 3) is treated as
 * flat by GRT's own model and falls back to flat upstream too (`TAIL_TYPES` has no entry for 3).
 */
function toTailType(base: Load['projectile']['base']): TailType {
  switch (base.shape) {
    case 'boattail':
      return 'boattail';
    case 'hollow':
      return 'hollow';
    default:
      return 'flat';
  }
}
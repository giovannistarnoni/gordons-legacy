import type { Load } from '@gordons-legacy/formats';
import type { Engine, Simulation, SimulationCurve, SimulationProblem, SimulationResult } from '../engine.ts';
import { CONFIG } from '../grt-traditional/config.ts';
import { grtInputs } from '../grt-traditional/inputs.ts';
import { optimalBarrelTime, recoil } from '../grt-traditional/results.ts';
import { caseFill, validateInputs } from '../grt-traditional/validation.ts';
import { isFiniteSimulation } from '../simulation-check.ts';
import { chamberVolume, type LoadInput, type SimResult } from '@gordons-legacy/bi-solver';
import { simulate as biSimulate } from '@gordons-legacy/bi-solver';
import { toBiInput } from './adapter.ts';
import type { PowderModelFit } from './powder-fit.ts';

/** Points of the resampled curve, as the other engines' grid. */
const CURVE_POINTS = 2000;

/**
 * The BallisticaInterna solver as Gordon's Legacy's second engine: the same equations the upstream
 * project calibrated against measured loads (V0 3.4 % rms, peak pressure 13 % rms, 46 fitted powders —
 * its `docs/MODEL.md`), fed from a load's own GRT powder parameters. The solver treats the GRT
 * vivacity and form-function coefficients as its own inputs, so a load simulates with whatever powder
 * data it carries; the upstream calibration refined the solver's constants, not the powder models.
 * The upstream per-powder fits therefore return as powder models of their own: the app's BI Verified
 * simulates a load whose powder has a fit with the fit's burn values (powder-fit.ts), the bare engine
 * and the CLI keep the load's.
 */
export const biVerified: Engine = {
  id: 'bi-verified',
  name: 'BI Verified (not validated)',
  simulate: (load: Load) => simulateBi(load),
};

/**
 * Simulates a load with the BI solver. With a `fit`, the powder's burn values come from the fit instead
 * of the load's own (powder-fit.ts); the app's BI Verified applies the BallisticaInterna fits that way,
 * and the bare engine and the CLI keep the load's parameters.
 */
export function simulateBi(load: Load, fit?: PowderModelFit): SimulationResult {
  const inputs = grtInputs(load);
  const problems = validateInputs(inputs);
  if (problems.length > 0) return { ok: false, problems };
  // The solver models neither leaks nor a jump to the lands; it would silently ignore them.
  if (inputs.gasLeaks.length > 0 || inputs.jumpToLands > 0) {
    return { ok: false, problems: [{ code: 'not-modelled', path: inputs.gasLeaks.length > 0 ? 'barrel.gasLeaks' : 'barrel.jumpToLands' }] };
  }
  const biInput = toBiInput(load, fit);
  const result = biSimulate(biInput);
  if (result.status !== 'ok') return { ok: false, problems: [biProblem(result)] };
  const simulation = results(load, inputs, biInput, result);
  if (!isFiniteSimulation(simulation)) return { ok: false, problems: [{ code: 'numerical-failure' }] };
  return { ok: true, simulation };
}

/** The solver's coarse status to a problem the app knows. */
function biProblem(result: SimResult): SimulationProblem {
  switch (result.status) {
    case 'charge-too-high':
      return { code: 'charge-exceeds-case', path: 'charge.mass' };
    case 'bullet-stuck':
      return { code: 'projectile-stops', path: 'charge.mass' };
    default:
      return { code: 'not-a-number', ...(result.message === undefined ? {} : { path: result.message }) };
  }
}

function results(load: Load, inputs: ReturnType<typeof grtInputs>, biInput: LoadInput, result: SimResult): Simulation {
  const curve = result.curve;
  const muzzle = curve[curve.length - 1]!;
  let peak = curve[0]!;
  for (const point of curve) if (point.p > peak.p) peak = point;
  const burnout = curve.find((point) => point.z >= 1);
  const chamber = chamberVolume(biInput);
  const seatedBasePosition = biInput.cartridge.caseLength - biInput.projectile.seatingDepth;
  const muzzleEnergy = 0.5 * inputs.projectileMass * muzzle.v * muzzle.v;
  // The solver counts the lead time from 10 % of the peak, as GRT's; the crossing time follows.
  const tenPercentPeakTime = result.barrelTime - result.bulletLeadTime;
  const obt =
    result.bulletLeadTime > 0
      ? optimalBarrelTime(result.bulletLeadTime * 1000, inputs.barrelLength, CONFIG.obtHalfNodes)
      : undefined;
  const gasRecoil = recoil(
    inputs,
    {
      points: [],
      burnoutIndex: 0,
      finalBurntFraction: result.burnt,
      seatedBasePosition,
      travelToMuzzle: result.travel,
      finalChargeMass: biInput.propellant.charge,
      finalChamberVolume: chamber,
      completed: true,
    },
    {
      travel: muzzle.x,
      pressure: muzzle.p / 1e5,
      velocity: muzzle.v,
      burntFraction: muzzle.z,
      projectileEnergy: muzzleEnergy,
      time: muzzle.t * 1000,
    },
    load.barrel.gunMass,
  );
  return {
    engine: 'bi-verified',
    maxPressure: result.maxPressure,
    maxPressureTravel: peak.x,
    muzzleVelocity: result.muzzleVelocity,
    muzzlePressure: result.muzzlePressure,
    barrelTime: result.barrelTime,
    burntFractionAtMuzzle: result.burnt,
    ...(burnout ? { burnout: { travel: burnout.x, pressure: burnout.p } } : {}),
    caseFill: caseFill(inputs, chamber),
    muzzleEnergy,
    efficiency: result.efficiency,
    ...(inputs.twistLength > 0 ? { muzzleSpinRate: result.muzzleVelocity / inputs.twistLength } : {}),
    ...(result.bulletLeadTime > 0
      ? { tenPercentPeakTime, leadTime: result.bulletLeadTime }
      : {}),
    ...(obt ? { optimalBarrelTime: { node: obt.node, time: obt.time / 1000, deviation: obt.deviation } } : {}),
    recoil: gasRecoil,
    seatedBasePosition,
    curve: resample(result.curve, result.travel, inputs.projectileMass),
    warnings: [
      ...(result.maxPressure < 2 * inputs.initialPressure * 1e5 ? ['pressure-too-low' as const] : []),
      ...(result.maxPressure > load.cartridge.maxPressure ? ['pressure-above-maximum' as const] : []),
    ],
  };
}

/** The solver's time-domain samples, linear in travel, on a uniform grid from the seated position to the muzzle. */
function resample(points: SimResult['curve'], travel: number, projectileMass: number): SimulationCurve {
  const curve: SimulationCurve = {
    travel: new Float64Array(CURVE_POINTS),
    pressure: new Float64Array(CURVE_POINTS),
    velocity: new Float64Array(CURVE_POINTS),
    burntFraction: new Float64Array(CURVE_POINTS),
    projectileEnergy: new Float64Array(CURVE_POINTS),
    time: new Float64Array(CURVE_POINTS),
  };
  let index = 0;
  for (let point = 0; point < CURVE_POINTS; point++) {
    const x = (travel * point) / (CURVE_POINTS - 1);
    while (index < points.length - 2 && points[index + 1]!.x < x) index++;
    const a = points[index]!;
    const b = points[Math.min(index + 1, points.length - 1)]!;
    const share = b.x > a.x ? Math.min(1, Math.max(0, (x - a.x) / (b.x - a.x))) : 0;
    const at = (from: number, to: number) => from + (to - from) * share;
    const v = at(a.v, b.v);
    curve.travel[point] = x;
    curve.pressure[point] = at(a.p, b.p);
    curve.velocity[point] = v;
    curve.burntFraction[point] = Math.min(1, at(a.z, b.z));
    curve.projectileEnergy[point] = 0.5 * projectileMass * v * v;
    curve.time[point] = at(a.t, b.t);
  }
  return curve;
}
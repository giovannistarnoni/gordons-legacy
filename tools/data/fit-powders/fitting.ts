/**
 * The fit itself, ported from BallisticaInterna's `scripts/fit-powders.ts` (its `docs/MODEL.md`):
 * Nelder–Mead on a powder's five burn values (Ba, a0, z1, z2, Qex) against measured loads, calibers
 * dealt into thirds (two fit, one checks). κ = 1.23 and ρ_c = 1600 kg/m³ stay fixed; the bulk density
 * comes from the published fill ratios, else from the load's own powder record, else a default.
 *
 * Two differences from upstream, both in the score's units: the cases carry pressures in pascals (the
 * study's conditions do, upstream's measured.json carries bar), and a velocity-only maximum load is
 * anchored the same way — the model's Pmax should lie between 80 and 105 % of the caliber's C.I.P. Pmax.
 */
import { chamberVolume, simulate, withParams, type LoadInput } from '@gordons-legacy/bi-solver';

/** One measured load: what was fired, and what was measured with it. */
export interface Case {
  /** The source the measurement comes from, as the study names it. */
  set: string;
  /** The condition's identifier, which locates the row in its source. */
  job: string;
  /** The caliber's key (lower case, alphanumerics only): the folds deal by it. */
  caliber: string;
  load: LoadInput;
  /** The measured peak pressure, Pa; null for a velocity-only row. */
  p: number | null;
  /** The measured muzzle velocity, m/s. */
  v: number;
  /** The published fill ratio, %; the study's conditions carry none. */
  fill: number | null;
  /** A published maximum load (the condition's identifier ends in `/maximum`). */
  max: boolean;
}

export interface Stats {
  n: number;
  failed: number;
  score: number;
  pp: number;
  vv: number;
  p: number;
  v: number;
  pn: number;
  anchor: number[];
}

export const emptyStats = (): Stats => ({ n: 0, failed: 0, score: 0, pp: 0, vv: 0, p: 0, v: 0, pn: 0, anchor: [] });

export const sumStats = (a: Stats, b: Stats): Stats => ({
  n: a.n + b.n,
  failed: a.failed + b.failed,
  score: a.score + b.score,
  pp: a.pp + b.pp,
  vv: a.vv + b.vv,
  p: a.p + b.p,
  v: a.v + b.v,
  pn: a.pn + b.pn,
  anchor: [...a.anchor, ...b.anchor],
});

/** The folds go by caliber, so the same caliber must have the same key in every set. */
export const caliberKey = (name: string) => name.toLowerCase().replace(/,/g, '.').replace(/[^a-z0-9]/g, '');

/** The solver's parameters every evaluation uses: the defaults, no overrides (upstream's `modelParams`). */
export const modelParams = withParams({});

/** Scores one powder's values over the cases: mean (ΔPmax/5 %)² + (ΔV0/2 %)², failed loads cost 100. */
export function evaluate(cases: Case[], adapt: (l: LoadInput) => LoadInput, pressureWeight: number): Stats {
  const s = emptyStats();
  for (const c of cases) {
    const r = simulate(adapt(c.load), modelParams);
    if (r.status !== 'ok') {
      s.failed++;
      s.score += 100;
      continue;
    }
    const dv = (r.muzzleVelocity / c.v - 1) * 100;
    s.n++;
    s.score += (dv / 2) ** 2;
    s.vv += dv * dv;
    s.v += dv;
    if (c.p) {
      const dp = (r.maxPressure / c.p - 1) * 100;
      s.score += (pressureWeight * dp / 5) ** 2;
      s.pp += dp * dp;
      s.p += dp;
      s.pn++;
    } else if (c.max && c.load.cartridge.maxPressure > 0) {
      const ratio = r.maxPressure / c.load.cartridge.maxPressure;
      s.anchor.push(ratio);
      if (ratio > 1.05) s.score += ((ratio - 1.05) / 0.05) ** 2;
      if (ratio < 0.8) s.score += ((0.8 - ratio) / 0.05) ** 2;
    }
  }
  return s;
}

export const meanScore = (s: Stats) => s.score / Math.max(s.n + s.failed, 1);

/** Nelder–Mead in the unit cube (values outside are clamped by `own`). */
export function nelderMead(f: (x: number[]) => number, x0: number[], iter: number): number[] {
  const d = x0.length;
  let simplex = [x0, ...x0.map((_, i) => x0.map((x, j) => (i === j ? x + (x < 0.8 ? 0.15 : -0.15) : x)))];
  let scores = simplex.map(f);
  for (let it = 0; it < iter; it++) {
    const order = scores.map((s, i) => [s, i] as const).sort((a, b) => a[0] - b[0]).map(([, i]) => i);
    simplex = order.map((i) => simplex[i]!);
    scores = order.map((i) => scores[i]!);
    if (scores[d]! - scores[0]! < 1e-4) break;
    const c = Array.from({ length: d }, (_, j) => simplex.slice(0, d).reduce((s, x) => s + x[j]!, 0) / d);
    const along = (t: number) => c.map((cj, j) => cj + t * (simplex[d]![j]! - cj));
    const r = along(-1);
    const fr = f(r);
    if (fr < scores[0]!) {
      const e = along(-2);
      const fe = f(e);
      [simplex[d], scores[d]] = fe < fr ? [e, fe] : [r, fr];
    } else if (fr < scores[d - 1]!) [simplex[d], scores[d]] = [r, fr];
    else {
      const k = along(0.5);
      const fk = f(k);
      if (fk < scores[d]!) [simplex[d], scores[d]] = [k, fk];
      else
        for (let i = 1; i <= d; i++) {
          simplex[i] = simplex[i]!.map((x, j) => simplex[0]![j]! + 0.5 * (x - simplex[0]![j]!));
          scores[i] = f(simplex[i]!);
        }
    }
  }
  return simplex[scores.indexOf(Math.min(...scores))]!;
}

const clamp = (x: number) => Math.min(Math.max(x, 0), 1);

/** The five fitted values, as BallisticaInterna fits them (upstream `scripts/fit-powders.ts`). */
export interface FittedValues {
  Ba: number;
  a0: number;
  z1: number;
  z2: number;
  Qex: number;
  kappa: number;
  materialDensity: number;
  bulkDensity: number;
}

/** Unit cube → powder values: Ba log-scaled 0.1 … 10, a0 −1 … 5, z1 0.05 … 0.95, z2 between z1 and 0.99. */
export function own(x: number[], pcd: number, qex?: number): FittedValues {
  const z1 = 0.05 + 0.9 * clamp(x[2]!);
  return {
    Ba: 0.1 * Math.pow(100, clamp(x[0]!)),
    a0: -1 + 6 * clamp(x[1]!),
    z1,
    z2: z1 + (0.99 - z1) * clamp(x[3]!),
    Qex: qex ?? (3400 + 1000 * clamp(x[4]!)) * 1e3,
    kappa: 1.23,
    materialDensity: 1600,
    bulkDensity: pcd,
  };
}

/** The optional shape penalty: w · ((a0 − 1)/2)² + ((z1 − 0.5)/0.2)² + ((z2 − 0.8)/0.1)². */
export const shapePenalty = (v: FittedValues, regularise: number) =>
  regularise * (((v.a0 - 1) / 2) ** 2 + ((v.z1 - 0.5) / 0.2) ** 2 + ((v.z2 - 0.8) / 0.1) ** 2);

export const withPowder = (values: Partial<LoadInput['propellant']>) => (l: LoadInput): LoadInput => ({
  ...l,
  propellant: { ...l.propellant, ...values },
});

/** The bulk density of a fit's powder: the median of the training loads' published fill ratios, else the
 *  load's own powder record (the GRT catalogue's bulk density), else the datasheet's, else 950. */
export function bulkDensity(train: Case[], datasheet?: number): { pcd: number; source: string } {
  const pcds = train
    .filter((c) => c.fill)
    .map((c) => c.load.propellant.charge / ((c.fill! / 100) * chamberVolume(c.load)))
    .sort((a, b) => a - b);
  if (pcds.length > 0) return { pcd: pcds[Math.floor(pcds.length / 2)]!, source: 'median of the published fill ratios' };
  const own2 = train[0]?.load.propellant.bulkDensity;
  if (own2) return { pcd: own2, source: "the load's own powder record" };
  if (datasheet) return { pcd: datasheet, source: 'the datasheet' };
  return { pcd: 950, source: 'default' };
}

export interface FoldResult {
  train: Case[];
  test: Case[];
  pcd: number;
  pcdSource: string;
  values: FittedValues;
  mine: Stats;
  inSample: Stats;
  bySet: Map<string, Stats>;
}

/** Fits one powder on the calibers outside the fold and checks it on the calibers of the fold. */
export function fitFold(
  cases: Case[],
  fold: number,
  sets: string[],
  options: { iterations: number; pressureWeight: number; regularise: number; datasheetBulk?: number; datasheetQex?: number },
): FoldResult | null {
  const calibers = [...new Set(cases.map((c) => c.caliber))].sort();
  const held = new Set(calibers.filter((_, i) => i % 3 === fold));
  const train = cases.filter((c) => !held.has(c.caliber));
  const test = cases.filter((c) => held.has(c.caliber));
  if (train.length < 6 || test.length < 2) return null;
  const { pcd, source } = bulkDensity(train, options.datasheetBulk);
  const score = (y: number[]) =>
    meanScore(evaluate(train, withPowder(own(y, pcd, options.datasheetQex)), options.pressureWeight)) + shapePenalty(own(y, pcd, options.datasheetQex), options.regularise);
  // own model: coarse scan of Ba first, then the simplex on all five values (four with the datasheet's Qex)
  let x0 = [0.5, 0.33, 0.5, 0.5, 0.5];
  let bestScan = Infinity;
  for (let u = 0; u <= 1.0001; u += 0.05) {
    const x = [u, 0.33, 0.5, 0.5, 0.5];
    const s = score(x);
    if (s < bestScan) [bestScan, x0] = [s, x];
  }
  const x = nelderMead(score, x0, options.iterations);
  const values = own(x, pcd, options.datasheetQex);
  const bySet = new Map(sets.map((one) => [one, evaluate(test.filter((c) => c.set === one), withPowder(values), options.pressureWeight)]));
  return {
    train,
    test,
    pcd,
    pcdSource: source,
    values,
    mine: evaluate(test, withPowder(values), options.pressureWeight),
    inSample: evaluate(train, withPowder(values), options.pressureWeight),
    bySet,
  };
}

export const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]! : NaN);
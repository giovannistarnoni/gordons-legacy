/**
 * Diffs the GRT Traditional engine's curve with a captured reference, point by point, for a load that
 * `compare.ts` flagged as an outlier.
 *
 *     node curve-diff.ts --references <directory> <file.grtload>
 *
 * Prints the point counts, both engines' peak pressure and muzzle velocity, the first point where the
 * pressure or the velocity differs by more than 1e-9, and a few points around it.
 */
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { importGrtLoad } from '@gordons-legacy/formats';
import { grtTraditional } from '@gordons-legacy/engine';

const { values, positionals } = parseArgs({ options: { references: { type: 'string' } }, allowPositionals: true });
const file = positionals[0];
if (values.references === undefined || file === undefined) {
  console.error('Usage: node curve-diff.ts --references <directory> <file.grtload>');
  process.exit(2);
}
const name = basename(file, '.grtload');
const ref = JSON.parse(readFileSync(join(values.references, `${name}.json`), 'utf8'));
const imported = importGrtLoad(readFileSync(file, 'utf8'));
if (!imported.ok) throw new Error('import failed');
const result = grtTraditional.simulate(imported.value);
if (!result.ok) throw new Error('simulate failed');
const shot = result.simulation;

const gx = ref.curve.position_mm;
const gp = ref.curve.pressure_bar;
const gv = ref.curve.velocity_m_s;
const gz = ref.curve.burntFraction;
const gt = ref.curve.time_ms;
const c = shot.curve;
console.log('points:', gx.length, 'vs', c.travel.length);
console.log('Pmax: grt', ref.results.MaxPressure, '| gl', (shot.maxPressure / 1e5).toPrecision(17));
console.log('v0:   grt', ref.results.MuzzleVelocity, '| gl', shot.muzzleVelocity.toPrecision(17));

const ep = Array.from(c.pressure, (p) => p / 1e5);
const ev = Array.from(c.velocity);
const n = Math.min(gx.length, ep.length);
let firstDiff: number | undefined;
let worst = 0;
let worstI = -1;
for (let i = 0; i < n; i++) {
  const dp = Math.abs(gp[i] - ep[i]!);
  const dv = Math.abs(gv[i] - ev[i]!);
  if (dp > 1e-9 || dv > 1e-9) {
    firstDiff ??= gx[i];
    if (dv > worst) {
      worst = dv;
      worstI = i;
    }
  }
}
console.log('first curve diff at x =', firstDiff, 'mm; worst v diff', worst, 'm/s at x =', worstI >= 0 ? gx[worstI] : '-', 'mm');
if (firstDiff !== undefined) {
  const i0 = gx.findIndex((x: number) => x >= firstDiff);
  for (let i = Math.max(0, i0 - 2); i < Math.min(n, i0 + 6); i++) {
    console.log(
      gx[i].toFixed(4),
      '| p', gp[i].toPrecision(11), ep[i]!.toPrecision(11),
      '| v', gv[i].toPrecision(11), ev[i]!.toPrecision(11),
      '| z', gz[i].toPrecision(7), c.burntFraction[i]!.toPrecision(7),
      '| t', gt[i].toPrecision(9), (c.time[i]! * 1000).toPrecision(9),
    );
  }
}
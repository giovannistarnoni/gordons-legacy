/**
 * Fits a powder's burn values to the pressure study's published conditions of it, the way
 * BallisticaInterna fits its own measured sets (upstream `scripts/fit-powders.ts`, its `docs/MODEL.md`):
 * Nelder–Mead on the five values (Ba, a0, z1, z2, Qex) over the powder's conditions, calibers dealt
 * into thirds (two fit, one checks), κ = 1.23 and ρ_c = 1600 kg/m³ fixed.
 *
 *     node --experimental-strip-types tools/data/fit-powders.ts --powder "Winchester 748" [options]
 *
 *     --cv                  cross-validation: every third of the calibers in turn is held out, the
 *                           powder fitted on the rest and checked on the held-out calibers; the three
 *                           folds are reported together and no fit is written (upstream's --cv)
 *     --fold k              the third of the calibers (0, 1 or 2; default 2) held out for the check;
 *                           without --cv the fold's fit is the shipped one (upstream ships fold 2)
 *     --iter n              Nelder–Mead iterations (default 150)
 *     --pressure-weight w   weight of the pressure deviation in the score (default 1: ΔPmax/5 %)
 *     --regularise w        adds w · ((a0 − 1)/2)² + ((z1 − 0.5)/0.2)² + ((z2 − 0.8)/0.1)² (default 0)
 *     --out FILE            the JSON the run writes (default tools/data/fit-powders/<maker>-<product>-fit.json;
 *                           with --cv, <maker>-<product>-cv-holdout.json, the held-out loads of all folds)
 *     --report FILE         also write the markdown report
 *
 * The cases come from the study's published conditions (fit-powders/published-cases.ts): the caliber
 * resolves through the alias table with the C.I.P. definition preferred, the printed Hodgdon bullet
 * keys are identified against the GRT catalogue, and the shot-start pressure stays the condition's
 * per-construction value (upstream forces the app's by-gun default). The study's conditions carry no
 * fill ratios, so the bulk density comes from the load's own powder record — the GRT catalogue's —
 * else a datasheet, else 950 kg/m³.
 *
 * Score per load: (ΔPmax/5 %)² + (ΔV0/2 %)²; a velocity-only maximum load (the condition's id ends
 * in `/maximum`) is anchored the same way as upstream's: the model's Pmax should lie between 80 and
 * 105 % of the caliber's C.I.P. Pmax. Δ = model − measured, in %.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { units } from '@gordons-legacy/formats';
import { simulate } from '@gordons-legacy/bi-solver';
import { normalisedName } from '../validation/pressure/component-pool.ts';
import { fittingPool, powderCases, publishedConditions } from './fit-powders/published-cases.ts';
import {
  emptyStats,
  fitFold,
  meanScore,
  median,
  modelParams,
  sumStats,
  withPowder,
  type Stats,
} from './fit-powders/fitting.ts';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) {
  const key = process.argv[i]!.replace(/^--/, '');
  const value = process.argv[i + 1];
  if (value === undefined || value.startsWith('--')) args.set(key, '');
  else args.set(key, value), i++;
}
const powderName = args.get('powder');
if (powderName === undefined || powderName === '') {
  console.error('usage: node --experimental-strip-types tools/data/fit-powders.ts --powder "Maker Product" [--cv] [--fold 2] [--iter 150] [--out FILE] [--report FILE]');
  process.exit(1);
}
const nameParts = powderName.split(/\s+/);
const maker = nameParts[0]!;
const product = nameParts.slice(1).join(' ');
const crossValidate = args.has('cv');
const foldArg = Number(args.get('fold') ?? 2);
const iterations = Number(args.get('iter') ?? 150);
const pressureWeight = Number(args.get('pressure-weight') ?? 1);
const regularise = Number(args.get('regularise') ?? 0);
const slug = `${maker}-${product}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const outFile =
  args.get('out') || join(import.meta.dirname, 'fit-powders', crossValidate ? `${slug}-cv-holdout.json` : `${slug}-fit.json`);
const reportFile = args.get('report');

const { pool, dropped } = fittingPool();
const conditions = publishedConditions();
const build = powderCases(conditions, { maker, product }, pool);
const cases = build.cases;
const rows = conditions.filter((c) => normalisedName(`${c.powder.maker} ${c.powder.product}`) === normalisedName(`${maker} ${product}`));
const sets = [...new Set(cases.map((c) => c.set))].sort();

const report: string[] = [
  `# ${maker} ${product} — fitted from the study's published conditions (${new Date().toISOString().slice(0, 10)}${crossValidate ? ', cross-validation' : `, fold ${foldArg}`}${regularise ? `, regularised ${regularise}` : ''}${pressureWeight !== 1 ? `, pressure weight ${pressureWeight}` : ''})`,
  '',
  `${rows.length} conditions carry ${maker} ${product} (${sets.join(', ')}); ${cases.length} become cases.`,
  dropped ? `${dropped} catalogue records failed their format check and stayed out of the pool.` : '',
  '',
];
const skipped = build.skipped;
if (skipped.length > 0) {
  report.push(`## Skipped (${skipped.length})`, '', '| condition | reason |', '|---|---|');
  for (const s of skipped) report.push(`| ${s.job} | ${s.reason} |`);
  report.push('');
}
report.push('## Bullets', '', '| key | identified as |', '|---|---|');
for (const [key, note] of build.projectiles) report.push(`| ${key} | ${note} |`);
report.push('');

const byCaliber = new Map<string, number>();
for (const c of cases) byCaliber.set(c.caliber, (byCaliber.get(c.caliber) ?? 0) + 1);
report.push(`## Calibers (${byCaliber.size})`, '', [...byCaliber].sort().map(([k, n]) => `${k}: ${n}`).join(', '), '');

const rms = (ss: number, n: number) => (n ? Math.sqrt(ss / n).toFixed(1) : '–');
const cell = (s: Stats) =>
  `${s.pn ? `${(s.p / s.pn).toFixed(1)} / ${rms(s.pp, s.pn)}` : `max. loads at ${(median(s.anchor) * 100).toFixed(0)} % of C.I.P.`} | ${(s.v / s.n).toFixed(1)} / ${rms(s.vv, s.n)} | ${meanScore(s).toFixed(2)}${s.failed ? ` (${s.failed} failed)` : ''}`;
const options = { iterations, pressureWeight, regularise };

if (crossValidate) {
  let held = emptyStats();
  let fit = emptyStats();
  let folds = 0;
  const cvBySet = new Map(sets.map((one) => [one, emptyStats()]));
  const heldLoads: {
    set: string;
    job: string;
    caliber: string;
    max: boolean;
    cip_bar: number;
    p_bar: number | null;
    p_calc_bar: number;
    v: number;
    v_calc: number;
  }[] = [];
  for (const fold of [0, 1, 2]) {
    const r = fitFold(cases, fold, sets, options);
    if (!r) continue;
    held = sumStats(held, r.mine);
    fit = sumStats(fit, r.inSample);
    for (const c of r.test) {
      const one = simulate(withPowder(r.values)(c.load), modelParams);
      if (one.status !== 'ok') continue;
      heldLoads.push({
        set: c.set,
        job: c.job,
        caliber: c.caliber,
        max: c.max,
        cip_bar: c.load.cartridge.maxPressure / units.BAR,
        p_bar: c.p ? c.p / units.BAR : null,
        p_calc_bar: one.maxPressure / units.BAR,
        v: c.v,
        v_calc: one.muzzleVelocity,
      });
    }
    for (const [one, st] of r.bySet) cvBySet.set(one, sumStats(cvBySet.get(one)!, st));
    folds++;
  }
  if (folds < 3) {
    console.error(`${maker} ${product}: too few loads (${cases.length}) — only ${folds} of 3 folds fit`);
    process.exit(1);
  }
  report.splice(
    report.length - 1,
    0,
    '## Cross-validation',
    '',
    'Every third caliber in turn is held out, the powder is fitted on the rest and checked on the held-out calibers; all folds together. Δ = model − measured, in %.',
    '',
    '| powder | held-out loads | Pmax mean / rms (held out) | V0 mean / rms (held out) | Pmax rms (fit) | V0 rms (fit) |',
    '|---|---|---|---|---|---|',
    `| ${maker} ${product} | ${held.n} | ${held.pn ? `${(held.p / held.pn).toFixed(1)} / ${rms(held.pp, held.pn)}` : '–'} | ${(held.v / held.n).toFixed(1)} / ${rms(held.vv, held.n)} | ${held.pn ? rms(fit.pp, fit.pn) : '–'} | ${rms(fit.vv, fit.n)} |`,
    '',
    `All folds: held out V0 mean ${(held.v / held.n).toFixed(1)} %, rms ${rms(held.vv, held.n)} % (fit ${rms(fit.vv, fit.n)} %)${held.pn ? `; Pmax mean ${(held.p / held.pn).toFixed(1)} %, rms ${rms(held.pp, held.pn)} % (fit ${rms(fit.pp, fit.pn)} %)` : ''}; ${held.n} loads.`,
    '',
    ...[...cvBySet].map(
      ([one, st]) =>
        `- ${one}: held out ${st.n} loads, V0 mean ${(st.v / st.n).toFixed(1)} %, rms ${rms(st.vv, st.n)} %${st.pn ? `; Pmax mean ${(st.p / st.pn).toFixed(1)} %, rms ${rms(st.pp, st.pn)} % (${st.pn} loads)` : ''}`,
    ),
    '',
  );
  writeFileSync(outFile, `${JSON.stringify(heldLoads, null, 1)}\n`);
} else {
  const r = fitFold(cases, foldArg, sets, options);
  if (r === null) {
    console.error(`${maker} ${product}: too few loads (${cases.length}) for fold ${foldArg}`);
    process.exit(1);
  }
  const { train, test, pcd, pcdSource, values, mine, inSample } = r;
  const shown = `Ba ${values.Ba.toFixed(3)}, a0 ${values.a0.toFixed(2)}, z1 ${values.z1.toFixed(2)}, z2 ${values.z2.toFixed(2)}, Qex ${(values.Qex / 1e3).toFixed(0)}, pcd ${pcd.toFixed(0)} (${pcdSource})`;
  report.splice(
    report.length - 1,
    0,
    '## Fit',
    '',
    '| powder | loads fit / check | Pmax mean / rms | V0 mean / rms | score | values |',
    '|---|---|---|---|---|---|',
    `| ${maker} ${product} | ${train.length} / ${test.length} | ${cell(mine)} | ${shown} |`,
    '',
    `Bulk density: ${pcdSource}.`,
    '',
  );
  const handgunShare = cases.filter((c) => c.load.gun.barrelLength < 0.3).length / cases.length;
  const document = {
    note:
      `Fitted by tools/data/fit-powders.ts from the pressure study's published conditions of ${maker} ${product} ` +
      `(${sets.join(', ')}; tools/validation/pressure/published-conditions.json.gz), the way BallisticaInterna fits ` +
      `its own measured sets: Nelder–Mead on the five burn values, calibers dealt into thirds, fold ${foldArg} held ` +
      'out for the check. Applied by BI Verified only, through packages/app/src/data/powder-fits.json.',
    powder: { maker, product },
    sets,
    loads: { total: cases.length, skipped: skipped.length },
    fit: {
      fold: foldArg,
      Ba: values.Ba,
      a0: values.a0,
      z1: values.z1,
      z2: values.z2,
      Qex: values.Qex,
      kappa: values.kappa,
      materialDensity: values.materialDensity,
      bulkDensity: values.bulkDensity,
      pcdSource,
      regularise,
      pressureWeight,
      iterations,
      loadsFit: train.length,
      loadsCheck: test.length,
      scoreCheck: meanScore(mine),
      handgunShare,
      inSample: { n: inSample.n, failed: inSample.failed, score: inSample.score },
      held: { n: mine.n, failed: mine.failed, score: mine.score },
    },
    projectiles: Object.fromEntries(build.projectiles),
    skipped,
  };
  writeFileSync(outFile, `${JSON.stringify(document, null, 2)}\n`);
  report.push(`Fit: ${outFile}`, '');
}

const text = report.join('\n');
if (reportFile) writeFileSync(reportFile, `${text}\n`);
console.log(text);
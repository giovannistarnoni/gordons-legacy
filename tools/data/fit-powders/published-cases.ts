/**
 * The measured sets from the pressure study's published conditions: every condition of one powder
 * becomes a fitting `Case`, built the way the study builds a simulated load (`conditionLoad`), over a
 * component pool of the community corpus plus the GRT catalogue.
 *
 * Two resolutions stand between a printed condition and a simulated load, and both are recorded here
 * rather than guessed silently:
 *
 * - the caliber (see `caliber-resolution.ts`): the definition the condition's printed name names;
 * - the projectile: the reader's slug keys go through the specification table inside `conditionLoad`;
 *   the printed Hodgdon keys (`160 GR. HDY FTX (.308)`) are identified against the GRT catalogue
 *   (`bullet-identification.ts`) and pooled under the key, so `conditionLoad` finds them by name.
 *
 * A condition any of these cannot resolve is skipped, with its reason; the fit reports them.
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {
  checkCaliber,
  checkProjectile,
  checkPropellant,
} from '@gordons-legacy/formats';
import { toBiInput } from '@gordons-legacy/engine';
import { communityPool, normalisedName, type ComponentPool, type Pooled } from '../../validation/pressure/component-pool.ts';
import { conditionLoad } from '../../validation/pressure/condition-load.ts';
import { projectileSpecification } from '../../validation/pressure/projectile-specifications.ts';
import type { PressureCondition } from '../../validation/pressure/conditions.ts';
import { findCaliberCip, resolveCaliberNames } from './caliber-resolution.ts';
import { identifyProjectile } from './bullet-identification.ts';
import { caliberKey, type Case } from './fitting.ts';

const CONDITIONS = new URL('../../validation/pressure/published-conditions.json.gz', import.meta.url);
const CATALOGUE = new URL('../../../packages/app/src/data/grt-catalogue.json', import.meta.url);

/** The study's conditions, as they were written. */
export function publishedConditions(): PressureCondition[] {
  const data = JSON.parse(gunzipSync(readFileSync(CONDITIONS)).toString('utf8')) as { conditions: PressureCondition[] };
  return data.conditions;
}

/**
 * The component pool the cases are built over: the community corpus, then the GRT catalogue's
 * caliber, powder and projectile records. An entry that fails its format check is dropped and counted.
 */
export function fittingPool(): { pool: ComponentPool; dropped: number } {
  const pool = communityPool();
  const catalogue = JSON.parse(readFileSync(CATALOGUE, 'utf8')) as { document: { kind: string; value: unknown[] } }[];
  let dropped = 0;
  const add = <T>(entries: Pooled<T>[], entries2: unknown[], key: string, check: (value: unknown) => { ok: boolean; value?: T }) => {
    for (const entry of entries2) {
      const result = check(entry);
      if (result.ok && result.value) entries.push({ value: result.value, origin: `grt-catalogue: ${key}` });
      else dropped++;
    }
  };
  const calibers = catalogue.flatMap((doc) => (doc.document.kind === 'grt-calibers' ? doc.document.value : []));
  const powders = catalogue.flatMap((doc) => (doc.document.kind === 'grt-powders' ? doc.document.value : []));
  const projectiles = catalogue.flatMap((doc) => (doc.document.kind === 'grt-projectiles' ? doc.document.value : []));
  add(pool.calibers, calibers, 'calibers', checkCaliber);
  add(pool.powders, powders, 'powders', checkPropellant);
  add(pool.projectiles, projectiles, 'projectiles', checkProjectile);
  return { pool, dropped };
}

export interface CaseBuild {
  cases: Case[];
  skipped: { job: string; reason: string }[];
  /** Where each projectile came from, per condition key, for the report. */
  projectiles: Map<string, string>;
}

/**
 * Every published condition of one powder as a fitting case. The powder is matched by maker and
 * product, both exact after normalisation.
 */
export function powderCases(conditions: PressureCondition[], powder: { maker: string; product: string }, pool: ComponentPool): CaseBuild {
  const wanted = normalisedName(`${powder.maker} ${powder.product}`);
  const rows = conditions.filter((c) => normalisedName(`${c.powder.maker} ${c.powder.product}`) === wanted);
  // conditionLoad looks the caliber up by name and refuses two same-named definitions that differ;
  // the pool resolves that once, the way findCaliberCip does (6 mm ARC: WildCat against C.I.P.).
  pool.calibers = resolveCaliberNames(pool).calibers;
  const cases: Case[] = [];
  const skipped: { job: string; reason: string }[] = [];
  const projectiles = new Map<string, string>();
  const pooled = new Set<string>();
  for (const condition of rows) {
    if (!condition.velocity) {
      skipped.push({ job: condition.id, reason: 'the source gives no velocity' });
      continue;
    }
    const caliber = findCaliberCip(pool, condition.caliber);
    if ('missing' in caliber) {
      skipped.push({ job: condition.id, reason: caliber.missing });
      continue;
    }
    // The printed keys go through the identification table; a slug key the reader mapped needs none,
    // the specification table answers those inside conditionLoad.
    const key = condition.projectile.key;
    if (!projectiles.has(key) && !projectileSpecification(key) && !pooled.has(key)) {
      const identified = identifyProjectile(key, condition.projectile.mass.value, pool);
      if ('missing' in identified) {
        skipped.push({ job: condition.id, reason: identified.missing });
        continue;
      }
      pool.projectiles.push({ value: identified.found, origin: `identified: ${identified.note}` });
      pooled.add(key);
      projectiles.set(key, identified.note);
    }
    // The caliber is resolved here (aliases, C.I.P. preference); conditionLoad's own lookup wants the
    // pool's name, so the condition goes in with the resolved one.
    const built = conditionLoad({ ...condition, caliber: caliber.found.value.name }, pool);
    if ('missing' in built) {
      skipped.push({ job: condition.id, reason: built.missing.join('; ') });
      continue;
    }
    cases.push({
      set: condition.source,
      job: condition.id,
      caliber: caliberKey(caliber.found.value.name),
      load: toBiInput(built.load),
      p: condition.pressure?.value ?? null,
      v: condition.velocity.value,
      fill: null,
      max: condition.id.endsWith('/maximum'),
    });
  }
  return { cases, skipped, projectiles };
}
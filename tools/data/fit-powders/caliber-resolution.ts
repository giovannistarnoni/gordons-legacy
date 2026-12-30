/**
 * The caliber names the published conditions print, against the names the component pool holds. A source
 * prints a caliber however its own table heads it (`223 REMINGTON`, `30-06`, `.30-06 Spring. HXP 77`);
 * the pool holds the C.I.P. or community definition under GRT's name. The table maps each printed name
 * (normalised) to the pool's name, once, here.
 *
 * `6 mm ARC` is the one printed name two definitions share: the community corpus holds a WildCat
 * definition under that name and the GRT catalogue the C.I.P. one. The C.I.P. definition wins — the
 * condition's chamber is the C.I.P. cartridge, and a WildCat capacity would misstate the case.
 */
import type { CaliberDefinition } from '@gordons-legacy/formats';
import { normalisedName, type ComponentPool, type Pooled, type Resolution } from '../../validation/pressure/component-pool.ts';

/** Printed name, normalised → the pool's name for its definition. */
const CALIBER_ALIASES: Record<string, string> = {
  '3006springhxp77': '.30-06 Spring.',
  '3006': '.30-06 Spring.',
  '223remington': '.223 Rem.',
  '6mmremington': '6 mm Rem.',
  '3030winchester': '.30-30 Win.',
  '35remington': '.35 Rem.',
};

/**
 * The definition a printed caliber names: the alias first, then an exact normalised match; where the
 * community corpus and the GRT catalogue both hold the name, the C.I.P. standard wins. What the
 * definition is physically, everything but its metadata — two candidates of the same name agree on this
 * or the condition is refused, as `findCaliber` refuses them.
 */
export function findCaliberCip(pool: ComponentPool, printed: string): Resolution<CaliberDefinition> {
  const target = CALIBER_ALIASES[normalisedName(printed)] ?? printed;
  const matches = pool.calibers.filter((entry) => normalisedName(entry.value.name) === normalisedName(target));
  if (matches.length === 0) return { missing: `caliber definition "${printed}" is not in the component pool` };
  const cip = matches.filter((entry) => entry.value.standard === 'CIP');
  const use = cip.length > 0 ? cip : matches;
  const [first, ...others] = use;
  if (first === undefined) return { missing: `caliber definition "${printed}" is not in the component pool` };
  const different = others.filter((entry) => physical(entry.value) !== physical(first.value));
  if (different.length > 0)
    return {
      missing: `caliber definition "${printed}" is ambiguous: ${[first, ...different].map((entry) => `${entry.value.name} (${entry.origin})`).join(', ')} differ`,
    };
  return { found: first };
}

function physical(definition: CaliberDefinition): string {
  const { info: _info, unmapped: _unmapped, alternativeNames: _alt, ...rest } = definition;
  return JSON.stringify(rest);
}

/**
 * The pool with same-named caliber definitions resolved to one, so `conditionLoad`'s own name lookup
 * — which refuses two definitions that differ physically under one name — sees the same definition
 * `findCaliberCip` resolves. `6 mm ARC` is the collision: the community corpus holds the WildCat
 * definition under that name, the GRT catalogue the C.I.P. one. The C.I.P. definition wins, as above;
 * groups that agree physically keep their first entry.
 */
export function resolveCaliberNames(pool: ComponentPool): ComponentPool {
  const groups = new Map<string, Pooled<CaliberDefinition>[]>();
  for (const entry of pool.calibers) {
    const key = normalisedName(entry.value.name);
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  const calibers: Pooled<CaliberDefinition>[] = [];
  for (const group of groups.values()) {
    const cip = group.filter((entry) => entry.value.standard === 'CIP');
    calibers.push((cip.length > 0 ? cip : group)[0]!);
  }
  return { ...pool, calibers };
}
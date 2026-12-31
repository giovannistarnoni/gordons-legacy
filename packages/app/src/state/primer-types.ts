import type { PrimerType } from './inventory.ts';

/**
 * Which primer pocket a cartridge takes, by cartridge name. The load format carries no primer
 * information (a load says nothing of its primer), so this table is the app's only source: it covers
 * the cartridges the maintainer's corpus uses, and every other cartridge is honestly unknown rather
 * than guessed. A recommendation that cannot place a cartridge says so and lists every primer on the
 * shelf instead of ranking by a type it invented.
 */
const PRIMER_TYPE_BY_CARTRIDGE: Readonly<Record<string, PrimerType>> = {
  '6.5 creedmoor': 'large-rifle',
  '6.5x55': 'large-rifle',
  '6.5x55 mm swedish mauser': 'large-rifle',
  '308 winchester': 'large-rifle',
  '8x57 js': 'large-rifle',
  '8×57 js': 'large-rifle',
  '223 remington': 'small-rifle',
  '5.56x45': 'small-rifle',
  '5.56x45 mm nato': 'small-rifle',
  '300 blackout': 'small-rifle',
  '300 aac blackout': 'small-rifle',
  '.44 remington magnum': 'large-rifle-magnum',
  '44 remington magnum': 'large-rifle-magnum',
  '9mm luger': 'small-pistol',
  '9x19 parabellum': 'small-pistol',
  '.45 acp': 'large-pistol',
  '45 auto rimless': 'large-pistol',
};

function key(name: string): string {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

/** The primer type a cartridge takes, or undefined when the table does not cover it. */
export function primerTypeFor(cartridgeName: string): PrimerType | undefined {
  return PRIMER_TYPE_BY_CARTRIDGE[key(cartridgeName)];
}

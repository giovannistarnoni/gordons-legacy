import type { PrimerType } from './inventory.ts';

/**
 * Which primer pocket a cartridge takes, by cartridge name. The load format carries no primer
 * information (a load says nothing of its primer), so this table is the app's only source of the
 * pocket: it covers the common rifle and pistol cartridges, and every other cartridge is honestly
 * unknown rather than guessed. A recommendation that cannot place a cartridge says so and lists
 * every primer on the shelf instead of ranking by a type it invented.
 *
 * Keys are normalised (lowercase, letters and digits only), so `.223 Rem. (5.56 x 45 NATO)`,
 * `223 Remington` and `5.56x45` all reach the same entry. Both the abbreviated and the spelled-out
 * names are listed, because catalogue names use both.
 */
const PRIMER_TYPE_BY_CARTRIDGE: Readonly<Record<string, PrimerType>> = {
  // Small rifle.
  '223rem': 'small-rifle', '223remington': 'small-rifle', '223rem556x45nato': 'small-rifle',
  '556x45': 'small-rifle', '556x45mm': 'small-rifle', '556x45mmnato': 'small-rifle', '556nato': 'small-rifle',
  '222rem': 'small-rifle', '222remington': 'small-rifle', '243win': 'small-rifle', '243winchester': 'small-rifle',
  '6mmcreedmoor': 'small-rifle', '6mmrem': 'small-rifle', '6mmremington': 'small-rifle', '6mmbr': 'small-rifle',
  '65grendel': 'small-rifle', '6grendel': 'small-rifle', '6x45': 'small-rifle', '6x45mm': 'small-rifle',
  '6x47': 'small-rifle', '6x47mm': 'small-rifle', '762x39': 'small-rifle', '762x39mm': 'small-rifle',
  '300blackout': 'small-rifle', '300aacblackout': 'small-rifle', '300aac': 'small-rifle', '300blk': 'small-rifle',
  '224valkyrie': 'small-rifle', '204ruger': 'small-rifle', '22hornet': 'small-rifle',
  '17rem': 'small-rifle', '17remington': 'small-rifle', '221fireball': 'small-rifle',
  '22250rem': 'small-rifle', '22250remington': 'small-rifle', '220swift': 'small-rifle', '30carbine': 'small-rifle',
  // Large rifle.
  '308win': 'large-rifle', '308winchester': 'large-rifle', '762x51': 'large-rifle', '762x51mm': 'large-rifle',
  '762x51mrnato': 'large-rifle', '762x51mmnato': 'large-rifle', '762x51nato': 'large-rifle',
  '65creedmoor': 'large-rifle', '65x55': 'large-rifle', '65x55mm': 'large-rifle',
  '65x55mmswedishmauser': 'large-rifle', '65x55swedishmauser': 'large-rifle', '65swede': 'large-rifle',
  '65x55se': 'large-rifle', '65prc': 'large-rifle', '857js': 'large-rifle', '8x57js': 'large-rifle',
  '857mm': 'large-rifle', '8x57mm': 'large-rifle', '857jsgur': 'large-rifle', '8x57jsgur': 'large-rifle',
  '3006springfield': 'large-rifle', '3006': 'large-rifle', '270win': 'large-rifle', '270winchester': 'large-rifle',
  '2506rem': 'large-rifle', '2506remington': 'large-rifle', '257roberts': 'large-rifle',
  '7x57': 'large-rifle', '7x57mm': 'large-rifle', '7x57mmmauser': 'large-rifle', '303british': 'large-rifle',
  '338marlin': 'large-rifle', '35remington': 'large-rifle', '458winchester': 'large-rifle',
  // Large rifle magnum.
  '7mmremmag': 'large-rifle-magnum', '7remmag': 'large-rifle-magnum', '7mmremingtonmagnum': 'large-rifle-magnum',
  '300winmag': 'large-rifle-magnum', '300winmagnum': 'large-rifle-magnum', '300winchestermagnum': 'large-rifle-magnum',
  '300rum': 'large-rifle-magnum', '300remultragmagnum': 'large-rifle-magnum', '338winmag': 'large-rifle-magnum',
  '338winmagnum': 'large-rifle-magnum', '338lapuamag': 'large-rifle-magnum', '338lapua': 'large-rifle-magnum',
  '243winmag': 'large-rifle-magnum', '243winmagnum': 'large-rifle-magnum', '270winmag': 'large-rifle-magnum',
  '270winmagnum': 'large-rifle-magnum', '375hhmag': 'large-rifle-magnum', '375hhmagnum': 'large-rifle-magnum',
  '375hollandhoppemagnum': 'large-rifle-magnum', '458winmag': 'large-rifle-magnum', '458winmagnum': 'large-rifle-magnum',
  '44remmag': 'large-rifle-magnum', '44remingtonmagnum': 'large-rifle-magnum', '44magnum': 'large-rifle-magnum',
  '454casull': 'large-rifle-magnum', '480ruger': 'large-rifle-magnum', '338rum': 'large-rifle-magnum',
  '7mmstw': 'large-rifle-magnum', '7mmshorttacticalmagnum': 'large-rifle-magnum', '300prc': 'large-rifle-magnum',
  '28nosler': 'large-rifle-magnum', '284winmag': 'large-rifle-magnum', '50bmg': 'large-rifle-magnum',
  // Small pistol.
  '9mmluger': 'small-pistol', '9x19': 'small-pistol', '9x19mm': 'small-pistol', '9x19parabellum': 'small-pistol', '9x19mmparabellum': 'small-pistol',
  '9mmparabellum': 'small-pistol', '380acp': 'small-pistol', '380auto': 'small-pistol', '32acp': 'small-pistol',
  '32auto': 'small-pistol', '38special': 'small-pistol', '38spl': 'small-pistol', '357magnum': 'small-pistol',
  '357mag': 'small-pistol', '357remingtonmagnum': 'small-pistol', '40sw': 'small-pistol',
  '40smithwesson': 'small-pistol', '9x18': 'small-pistol', '9x18mm': 'small-pistol',
  '9x18mmmakarov': 'small-pistol', '9mmmakarov': 'small-pistol', '762x25': 'small-pistol', '762x25mm': 'small-pistol',
  '762x25mmtokarev': 'small-pistol', '25acp': 'small-pistol', '38super': 'small-pistol',
  // Large pistol.
  '45acp': 'large-pistol', '45auto': 'large-pistol', '45autormless': 'large-pistol', '10mm': 'large-pistol',
  '10mmauto': 'large-pistol', '44special': 'large-pistol', '44spl': 'large-pistol', '41magnum': 'large-pistol',
  '41remingtonmagnum': 'large-pistol', '460sw': 'large-pistol', '460smithwesson': 'large-pistol',
  '45colt': 'large-pistol', '50ae': 'large-pistol',
};

/** Lowercase letters and digits only, so punctuation and spacing never decide a match. */
function key(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** The primer type a cartridge takes, or undefined when the table does not cover it. */
export function primerTypeFor(cartridgeName: string): PrimerType | undefined {
  return PRIMER_TYPE_BY_CARTRIDGE[key(cartridgeName)];
}

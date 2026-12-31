import type { Engine } from '@gordons-legacy/engine';
import type { CaliberDefinition, Propellant, Projectile } from '@gordons-legacy/formats';
import { createLoad, type NewLoadValues } from './new-load.ts';
import { powderFitFor } from './powder-fits.ts';
import type { StockItem } from './inventory.ts';
import { primerTypeFor } from './primer-types.ts';

/**
 * Powder and primer suggestions for a gun and a projectile, computed locally before any AI is asked.
 *
 * Every candidate powder is simulated at a probe charge — 110 % of the case volume filled by bulk
 * density — with the engine the user selected, and scored on what the simulation and the shelf can
 * say: pressure inside the cartridge maximum (over it, excluded outright), burn completion just
 * before the muzzle at that probe charge, a validated powder fit, and stock enough for a hundred
 * rounds — and the candidates are ordered by burnout position from beyond the muzzle (110 % of
 * the barrel) decreasing, inside that gate. The
 * ranking is the fallback when no AI service is configured or answers, and the numbers
 * an AI service is given to order: it never sees a charge it could invent, and the draft it leads
 * to still carries the probe charge as a starting point, not a recommendation to load. Burn
 * completion belongs to powder, charge and barrel together, so the probe charge makes it a
 * comparison between powders for this cartridge, not a promise about a final load.
 */

/** Probe charge fill: 110 % of the case volume, by the powder's bulk density — overfilled, so part of the charge can still be burning outside the barrel. */
const PROBE_FILL = 1.1;
/** Stock counts as available when it covers this many rounds at the probe charge. */
const ROUNDS_FOR_STOCK = 100;

export interface PowderCandidate {
  /** Maker and product, the powder's identity in the component library. */
  maker: string;
  product: string;
  /** The propellant model, as the component library holds it. */
  propellant: Propellant;
  /** The probe charge simulated, kg. */
  chargeMass: number;
  /** Simulated muzzle velocity at the probe charge, m/s. */
  velocity: number;
  /** Simulated peak pressure at the probe charge, Pa. */
  maxPressure: number;
  /** (Cartridge maximum − simulated peak) / cartridge maximum. Negative: over the maximum. */
  headroom: number;
  /** Fraction of the charge burnt when the projectile leaves the muzzle, 0 to 1, at the probe charge. */
  burntFractionAtMuzzle: number;
  /** Where burning finished, as a fraction of the barrel length; undefined when not burnt by the muzzle. */
  burnoutFractionOfBarrel: number | undefined;
  /** Whether a bundled powder fit covers this powder. */
  hasFit: boolean;
  /** Whether the shelf holds this powder (by model, then by name) enough for a hundred rounds. */
  inStock: boolean;
  /** Local score, higher is better; the order an AI ranking replaces. */
  score: number;
}

export interface PrimerSuggestion {
  item: StockItem;
  /** Whether the item's recorded type is the cartridge's type; false when either is unknown. */
  matchesType: boolean;
}

export interface Recommendation {
  powders: PowderCandidate[];
  primers: PrimerSuggestion[];
  /** The primer type the cartridge takes, or undefined when the table does not cover it. */
  primerType: ReturnType<typeof primerTypeFor>;
  /** The probe charge fill used, for the draft and the display. */
  probeFill: number;
}

export interface RecommendationRequest {
  caliber: CaliberDefinition;
  barrelLength: number;
  projectile: Projectile;
  engine: Engine;
  powders: readonly Propellant[];
  stock: readonly StockItem[];
}

function probeChargeMass(caliber: CaliberDefinition, propellant: Propellant): number | undefined {
  const capacity = caliber.typicalCaseCapacity;
  if (capacity === undefined || !(capacity > 0) || !(propellant.bulkDensity > 0)) return undefined;
  return PROBE_FILL * capacity * propellant.bulkDensity;
}

function probeValues(caliber: CaliberDefinition, projectile: Projectile, barrelLength: number, chargeMass: number): Partial<NewLoadValues> {
  // Only defined fields are passed: a definition without dimensions yields a failed parse, and the
  // candidate is skipped rather than simulated on invented geometry.
  const values: Partial<NewLoadValues> = {
    maxPressure: caliber.maxPressure,
    sebertFactor: caliber.sebertFactor,
    barrelLength,
    shotStartPressure: projectile.shotStartPressure,
    chargeMass,
    temperature: 294.15,
  };
  if (caliber.typicalCaseCapacity !== undefined) values.caseCapacity = caliber.typicalCaseCapacity;
  if (caliber.caseDimensions?.caseLength !== undefined) {
    values.caseLength = caliber.caseDimensions.caseLength;
    values.overallLength = caliber.caseDimensions.caseLength + projectile.length;
  }
  if (caliber.rifling?.grooveDiameter !== undefined) values.grooveDiameter = caliber.rifling.grooveDiameter;
  if (caliber.rifling?.effectiveBoreArea !== undefined) values.effectiveBoreArea = caliber.rifling.effectiveBoreArea;
  return values;
}

/** Whether a stock item is this powder: by recorded model first, then by maker and product in its name. */
function stockForPowder(propellant: Propellant, stock: readonly StockItem[]): StockItem | undefined {
  const byModel = stock.find((item) => item.kind === 'powder' && item.powderModel?.maker === propellant.maker && item.powderModel.product === propellant.product);
  if (byModel) return byModel;
  const key = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
  const wanted = key(`${propellant.maker} ${propellant.product}`);
  return stock.find((item) => item.kind === 'powder' && key(item.name) === wanted);
}

/**
 * Local score, highest first. Pressure is a gate, not a trade-off: a candidate over the cartridge
 * maximum at the probe charge ranks below every in-pressure one, whatever its fit or stock.
 * Next comes burn completion at the probe charge — burnt (nearly) fully just before the muzzle is
 * the useful end of the barrel; burning out far earlier wastes expansion, and charge still burning
 * at the muzzle means the powder is too slow for this charge and barrel. Fit and stock decide
 * between candidates that are otherwise alike.
 */
function scoreCandidate(candidate: Omit<PowderCandidate, 'score'>): number {
  if (candidate.headroom < 0) return -100 + (candidate.hasFit ? 25 : 0) + (candidate.inStock ? 15 : 0);
  let score = 50;
  if (candidate.burntFractionAtMuzzle >= 0.98 && candidate.burnoutFractionOfBarrel !== undefined && candidate.burnoutFractionOfBarrel >= 0.85) score += 30;
  else if (candidate.burntFractionAtMuzzle >= 0.95) score += 20;
  else if (candidate.burntFractionAtMuzzle >= 0.9) score += 10;
  else if (candidate.burntFractionAtMuzzle < 0.75) score -= 20;
  if (candidate.burnoutFractionOfBarrel !== undefined && candidate.burnoutFractionOfBarrel < 0.6) score -= 10;
  if (candidate.headroom >= 0.1 && candidate.headroom <= 0.4) score += 10;
  else if (candidate.headroom > 0.5) score -= 5;
  if (candidate.hasFit) score += 25;
  if (candidate.inStock) score += 15;
  return score;
}

/** The ordering facts for one powder: burn completion at the probe charge and the pressure gate. */
export interface PowderOrderInfo {
  /** Fraction of the charge burnt at the muzzle, 0 to 1, at the probe charge. */
  burntFractionAtMuzzle: number;
  /** Where burning finished, as a fraction of the barrel length; undefined when not burnt by the muzzle. */
  burnoutFractionOfBarrel: number | undefined;
  /** Whether the simulated peak pressure is over the cartridge maximum. */
  overMax: boolean;
}

/**
 * Burnout position as a fraction of the barrel length, for ordering. A candidate still burning
 * at the muzzle has its burnout beyond the barrel (just outside it, at 110 % and beyond), so it
 * ranks above every in-barrel burnout: its key sits above 1, rising with the fraction already
 * burnt at the muzzle — the closer to finishing, the sooner the burnout.
 */
function burnoutPosition(info: PowderOrderInfo): number {
  return info.burnoutFractionOfBarrel ?? 1 + info.burntFractionAtMuzzle;
}

/**
 * Items in burnout-position order, starting from 110 % of the barrel and decreasing: in-pressure
 * items first, then candidates still burning at the muzzle (burnout beyond the barrel) by
 * decreasing burnt fraction, then candidates burnt by the muzzle by decreasing burnout position
 * (finishing closest to the muzzle first). Items without burn facts go last, ties in their
 * original order. The pressure gate outranks burn — a powder over the maximum never jumps an
 * in-pressure one.
 */
export function orderByBurnCompletion<T>(items: readonly T[], infoFor: (item: T) => PowderOrderInfo | undefined): T[] {
  return items
    .map((item, index) => ({ item, index, info: infoFor(item) }))
    .sort((a, b) => {
      if ((a.info?.overMax === false) !== (b.info?.overMax === false)) return a.info?.overMax === false ? -1 : 1;
      if (a.info === undefined || b.info === undefined) return a.info === undefined ? (b.info === undefined ? a.index - b.index : 1) : -1;
      return burnoutPosition(b.info) - burnoutPosition(a.info) ||
        b.info.burntFractionAtMuzzle - a.info.burntFractionAtMuzzle || a.index - b.index;
    })
    .map(({ item }) => item);
}

/** Simulates every candidate powder at the probe charge and ranks them; primers by type, then quantity. */
export function recommend(request: RecommendationRequest): Recommendation {
  const { caliber, barrelLength, projectile, engine, powders, stock } = request;
  const candidates: PowderCandidate[] = [];
  for (const propellant of powders) {
    const chargeMass = probeChargeMass(caliber, propellant);
    if (chargeMass === undefined || !(barrelLength > 0)) continue;
    const result = createLoad('recommendation', caliber, projectile, propellant, probeValues(caliber, projectile, barrelLength, chargeMass));
    if (!result.ok) continue;
    const simulated = engine.simulate(result.value);
    if (!simulated.ok) continue;
    const item = stockForPowder(propellant, stock);
    const candidate = {
      maker: propellant.maker,
      product: propellant.product,
      propellant,
      chargeMass,
      velocity: simulated.simulation.muzzleVelocity,
      maxPressure: simulated.simulation.maxPressure,
      headroom: (caliber.maxPressure - simulated.simulation.maxPressure) / caliber.maxPressure,
      burntFractionAtMuzzle: simulated.simulation.burntFractionAtMuzzle,
      burnoutFractionOfBarrel: simulated.simulation.burnout === undefined ? undefined : simulated.simulation.burnout.travel / barrelLength,
      hasFit: powderFitFor(propellant.maker, propellant.product) !== undefined,
      inStock: item !== undefined && item.quantity >= ROUNDS_FOR_STOCK * chargeMass,
    };
    // Pressure containment is hard: a candidate over the cartridge maximum at the probe charge
    // never enters the ranking — the bar stay within the caliber's specifications.
    if (candidate.headroom < 0) continue;
    candidates.push({ ...candidate, score: scoreCandidate(candidate) });
  }
  // Burnout position from beyond the muzzle (110 % of the barrel) decreasing.
  const ordered = orderByBurnCompletion(candidates, (candidate) => ({
    burntFractionAtMuzzle: candidate.burntFractionAtMuzzle,
    burnoutFractionOfBarrel: candidate.burnoutFractionOfBarrel,
    overMax: candidate.headroom < 0,
  }));
  const primerType = primerTypeFor(caliber.name);
  const primers = stock
    .filter((item) => item.kind === 'primer')
    .map((item) => ({ item, matchesType: primerType !== undefined && item.primerType === primerType }))
    .sort((a, b) => Number(b.matchesType) - Number(a.matchesType) || b.item.quantity - a.item.quantity);
  return { powders: ordered, primers, primerType, probeFill: PROBE_FILL };
}

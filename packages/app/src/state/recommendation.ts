import type { Engine } from '@gordons-legacy/engine';
import type { CaliberDefinition, Propellant, Projectile } from '@gordons-legacy/formats';
import { createLoad, type NewLoadValues } from './new-load.ts';
import { powderFitFor } from './powder-fits.ts';
import type { StockItem } from './inventory.ts';
import { primerTypeFor } from './primer-types.ts';

/**
 * Powder and primer suggestions for a gun and a projectile, computed locally before any AI is asked.
 *
 * Every candidate powder is simulated at a probe charge — 65 % of the case volume filled by bulk
 * density — with the engine the user selected, and scored on what the simulation and the shelf can
 * say: a validated powder fit, stock enough for a hundred rounds, and a peak pressure inside the
 * cartridge maximum. The ranking is the fallback when no AI service is configured or answers, and the
 * numbers an AI service is given to order: it never sees a charge it could invent, and the draft it
 * leads to still carries the probe charge as a starting point, not a recommendation to load.
 */

/** Probe charge fill: 65 % of the case volume, by the powder's bulk density. */
const PROBE_FILL = 0.65;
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

function scoreCandidate(candidate: Omit<PowderCandidate, 'score'>): number {
  let score = 50;
  if (candidate.hasFit) score += 25;
  if (candidate.inStock) score += 15;
  if (candidate.headroom < 0) score -= 30;
  else if (candidate.headroom >= 0.1 && candidate.headroom <= 0.4) score += 10;
  else if (candidate.headroom > 0.5) score -= 5;
  return score;
}

/**
 * Items in compatibility order: highest score first, items without a score last, ties in their
 * original order. The powder list uses this so a toggle can reorder without recomputing anything.
 */
export function orderByCompatibilityScore<T>(items: readonly T[], scoreFor: (item: T) => number | undefined): T[] {
  return items
    .map((item, index) => ({ item, index, score: scoreFor(item) }))
    .sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity) || a.index - b.index)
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
      hasFit: powderFitFor(propellant.maker, propellant.product) !== undefined,
      inStock: item !== undefined && item.quantity >= ROUNDS_FOR_STOCK * chargeMass,
    };
    candidates.push({ ...candidate, score: scoreCandidate(candidate) });
  }
  candidates.sort((a, b) => b.score - a.score || b.velocity - a.velocity);
  const primerType = primerTypeFor(caliber.name);
  const primers = stock
    .filter((item) => item.kind === 'primer')
    .map((item) => ({ item, matchesType: primerType !== undefined && item.primerType === primerType }))
    .sort((a, b) => Number(b.matchesType) - Number(a.matchesType) || b.item.quantity - a.item.quantity);
  return { powders: candidates, primers, primerType, probeFill: PROBE_FILL };
}

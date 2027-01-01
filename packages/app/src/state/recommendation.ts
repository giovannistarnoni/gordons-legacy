import type { Engine, Simulation } from '@gordons-legacy/engine';
import type { CaliberDefinition, Propellant, Projectile } from '@gordons-legacy/formats';
import { createLoad, type NewLoadValues } from './new-load.ts';
import { powderFitFor } from './powder-fits.ts';
import type { StockItem } from './inventory.ts';
import { primerTypeFor } from './primer-types.ts';

/**
 * Powder and primer suggestions for a gun and a projectile, computed locally before any AI is asked.
 *
 * Every candidate powder is simulated at a probe charge — 100 % of the free space at maximum
 * overall length, filled by bulk density — with the engine the user selected, and scored on what the simulation and the shelf can
 * say: burn completion just before the muzzle at that probe charge, a validated powder fit, and
 * stock enough for a hundred rounds — and the candidates are ordered by headroom at the
 * maximum dose, ascending to the whole percent (closest to the cartridge maximum first),
 * then by burnout position decreasing from 110 % of the barrel. At the probe charge a candidate
 * burning out before 80 % of the barrel is discarded outright, as is one still burning at the
 * muzzle with less than 95 % of the charge burnt (at most 5 % may leave unburnt). For each remaining candidate the largest charge
 * simulated at or under the cartridge's standard pressure is then found by bisection, capped at
 * 100 % of the free space at the cartridge's maximum overall length (case capacity minus the
 * projectile's intrusion), and carried as its maximum dose: picking a powder reports that dose
 * and the maximum overall length into the new load, as a starting point to check against
 * published data, never as a recommendation to load. The ranking is the fallback when no AI service is configured or
 * answers, and the numbers an AI service is given to order: it never sees a charge it could
 * invent. Burn completion belongs to powder, charge and barrel together, so the probe charge
 * makes it a comparison between powders for this cartridge, not a promise about a final load.
 */

/** Probe charge fill: 100 % of the free space at maximum overall length, by the powder's bulk density — a full case, so part of the charge can still be burning outside the barrel. */
const PROBE_FILL = 1.0;
/** Bisection stops when the bracket is this narrow, relative to the in-pressure end. */
const DOSE_TOLERANCE = 0.002;
/** Burnt fraction at the muzzle required when burning is still unfinished at the muzzle (no burnout inside the barrel): at most 5 % of the charge may leave unburnt. */
const MINIMUM_BURNT_WHEN_STILL_BURNING = 0.95;
/** Burnout before this fraction of the barrel length discards a candidate outright; still burning at the muzzle is beyond it. */
const MINIMUM_BURNOUT_FRACTION = 0.8;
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
  /** Largest charge simulated at or under the cartridge's standard pressure, kg, fitting in the free space at maximum overall length. */
  maxChargeMass: number;
  /** Simulated muzzle velocity at the maximum dose, m/s. */
  velocity: number;
  /** Simulated peak pressure at the maximum dose, Pa; at or under the cartridge maximum. */
  maxPressure: number;
  /** (Cartridge maximum − simulated peak at the maximum dose) / cartridge maximum. */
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

function probeChargeMass(caliber: CaliberDefinition, projectile: Projectile, propellant: Propellant): number | undefined {
  const freeVolume = availablePowderVolume(caliber, projectile);
  if (freeVolume === undefined || !(freeVolume > 0) || !(propellant.bulkDensity > 0)) return undefined;
  return PROBE_FILL * freeVolume * propellant.bulkDensity;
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
    // Seat at the maximum overall length when the standard gives one: the finished cartridge
    // the dose must fit, and the seating the engine simulates.
    const maximumOverallLength = caliber.caseDimensions.maximumOverallLength;
    values.overallLength = maximumOverallLength > caliber.caseDimensions.caseLength
      ? maximumOverallLength : caliber.caseDimensions.caseLength + projectile.length;
  }
  if (caliber.rifling?.grooveDiameter !== undefined) values.grooveDiameter = caliber.rifling.grooveDiameter;
  if (caliber.rifling?.effectiveBoreArea !== undefined) values.effectiveBoreArea = caliber.rifling.effectiveBoreArea;
  return values;
}

/** Simulates one charge mass for a candidate; undefined when the load cannot be built or simulated. */
function simulateCharge(
  caliber: CaliberDefinition, projectile: Projectile, propellant: Propellant, barrelLength: number, engine: Engine, chargeMass: number,
): Simulation | undefined {
  const result = createLoad('recommendation', caliber, projectile, propellant, probeValues(caliber, projectile, barrelLength, chargeMass));
  if (!result.ok) return undefined;
  const simulated = engine.simulate(result.value);
  return simulated.ok ? simulated.simulation : undefined;
}

/**
 * Free space for powder at the cartridge's maximum overall length, m³: the case capacity minus
 * the cylinder of projectile seated inside the case at that length. Without dimensions the
 * whole capacity is the bound — 100 % of the case, never more. Undefined without a capacity.
 */
function availablePowderVolume(caliber: CaliberDefinition, projectile: Projectile): number | undefined {
  const capacity = caliber.typicalCaseCapacity;
  if (capacity === undefined || !(capacity > 0)) return undefined;
  const dimensions = caliber.caseDimensions;
  if (dimensions === undefined || !(dimensions.caseLength > 0) || !(dimensions.maximumOverallLength > dimensions.caseLength)
    || !(projectile.length > 0) || !(projectile.diameter > 0)) return capacity;
  const seatingDepth = dimensions.caseLength + projectile.length - dimensions.maximumOverallLength;
  if (!(seatingDepth > 0)) return capacity;
  const intrusion = Math.PI * (projectile.diameter / 2) ** 2 * seatingDepth;
  return Math.max(0, capacity - intrusion);
}

/**
 * The maximum dose: the largest charge mass whose simulated peak stays at or under the
 * cartridge's standard pressure and that fits in the free space at maximum overall length,
 * found by bisection on the charge. The probe charge brackets one end; the other is the
 * space cap when the probe is in pressure and within the space, or a halved probe (or the
 * space cap) when it is over or above the space. Pressure rises with the charge, so the
 * in-pressure end of the final bracket is the dose. Undefined when no positive charge
 * simulates within the standard and the space.
 */
function maxChargeWithinPressure(
  caliber: CaliberDefinition, projectile: Projectile, propellant: Propellant, barrelLength: number, engine: Engine,
  probeChargeMass: number, probePressure: number,
): number | undefined {
  const spaceCap = availablePowderVolume(caliber, projectile);
  if (spaceCap === undefined || !(spaceCap > 0) || !(propellant.bulkDensity > 0)) return undefined;
  const spaceMass = spaceCap * propellant.bulkDensity;
  const withinStandard = (chargeMass: number): boolean => {
    const simulation = simulateCharge(caliber, projectile, propellant, barrelLength, engine, chargeMass);
    return simulation !== undefined && simulation.maxPressure <= caliber.maxPressure;
  };
  let low: number;
  let high: number;
  if (probePressure <= caliber.maxPressure && probeChargeMass <= spaceMass) {
    low = probeChargeMass;
    high = spaceMass;
    if (high <= low) return low;
    if (withinStandard(high)) return high;
  } else {
    high = Math.min(probeChargeMass, spaceMass);
    if (withinStandard(high)) return high;
    const floor = high * 0.001;
    low = high / 2;
    while (low > floor && !withinStandard(low)) {
      high = low;
      low /= 2;
    }
    if (!withinStandard(low)) return undefined;
  }
  while (high - low > DOSE_TOLERANCE * low) {
    const middle = (low + high) / 2;
    if (withinStandard(middle)) low = middle; else high = middle;
  }
  return low;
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
  if (candidate.burntFractionAtMuzzle >= 0.98 && candidate.burnoutFractionOfBarrel !== undefined && candidate.burnoutFractionOfBarrel >= 0.8) score += 30;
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

/** The ordering facts for one powder: headroom at the maximum dose, burn completion at the probe charge, and the pressure gate. */
export interface PowderOrderInfo {
  /** (Cartridge maximum − simulated peak at the maximum dose) / cartridge maximum. */
  headroom: number;
  /** Fraction of the charge burnt at the muzzle, 0 to 1, at the probe charge. */
  burntFractionAtMuzzle: number;
  /** Where burning finished, as a fraction of the barrel length; undefined when not burnt by the muzzle. */
  burnoutFractionOfBarrel: number | undefined;
  /** Whether the simulated peak pressure is over the cartridge maximum. */
  overMax: boolean;
  /** Largest charge simulated within the standard pressure, kg, when the dose search found one. */
  maxChargeMass?: number;
}

/**
 * Burnout position as a fraction of the barrel length, for ordering, capped at 110 % of the
 * barrel: a candidate still burning at the muzzle sits at 1.1 — just outside the barrel — and
 * ranks above every in-barrel burnout. Ties at 1.1 fall through to the burnt fraction.
 */
function burnoutPosition(info: PowderOrderInfo): number {
  return info.burnoutFractionOfBarrel ?? 1.1;
}

/**
 * Items by headroom at the maximum dose, ascending to the whole percent shown in the table —
 * closest to the cartridge maximum first — then by burnout position decreasing from 110 % of
 * the barrel: still burning at the muzzle first, then finishing closest to the muzzle. Items
 * without facts go last, ties in their original order. The pressure gate outranks both: an
 * over-maximum item never jumps an in-pressure one, whatever its headroom.
 */
export function orderByHeadroom<T>(items: readonly T[], infoFor: (item: T) => PowderOrderInfo | undefined): T[] {
  return items
    .map((item, index) => ({ item, index, info: infoFor(item) }))
    .sort((a, b) => {
      if ((a.info?.overMax === false) !== (b.info?.overMax === false)) return a.info?.overMax === false ? -1 : 1;
      if (a.info === undefined || b.info === undefined) return a.info === undefined ? (b.info === undefined ? a.index - b.index : 1) : -1;
      return Math.round(a.info.headroom * 100) - Math.round(b.info.headroom * 100) ||
        burnoutPosition(b.info) - burnoutPosition(a.info) ||
        b.info.burntFractionAtMuzzle - a.info.burntFractionAtMuzzle || a.index - b.index;
    })
    .map(({ item }) => item);
}

/** Simulates every candidate powder at the probe charge and ranks them; primers by type, then quantity. */
export function recommend(request: RecommendationRequest): Recommendation {
  const { caliber, barrelLength, projectile, engine, powders, stock } = request;
  const candidates: PowderCandidate[] = [];
  for (const propellant of powders) {
    const chargeMass = probeChargeMass(caliber, projectile, propellant);
    if (chargeMass === undefined || !(barrelLength > 0)) continue;
    const simulation = simulateCharge(caliber, projectile, propellant, barrelLength, engine, chargeMass);
    if (simulation === undefined) continue;
    // Burnout before 80 % of the barrel: discarded, dose search included. Still burning at
    // the muzzle has no burnout inside the barrel, so it is kept only when at most 5 % of
    // the charge is still unburnt at the muzzle.
    if (simulation.burnout !== undefined) {
      if (simulation.burnout.travel / barrelLength < MINIMUM_BURNOUT_FRACTION) continue;
    } else if (simulation.burntFractionAtMuzzle < MINIMUM_BURNT_WHEN_STILL_BURNING) continue;
    // The dose is the maximum within the standard pressure; a powder with no such dose
    // (not even a halved probe) never enters the ranking, whatever the probe showed.
    const maxChargeMass = maxChargeWithinPressure(caliber, projectile, propellant, barrelLength, engine, chargeMass, simulation.maxPressure);
    if (maxChargeMass === undefined) continue;
    // Velocity and pressure are shown at the maximum dose, never at the probe: by
    // construction the peak stays at or under the standard, so no candidate displays
    // a pressure over Pmax. Burn facts stay at the probe, as the second ordering key.
    const atMax = simulateCharge(caliber, projectile, propellant, barrelLength, engine, maxChargeMass);
    if (atMax === undefined) continue;
    const item = stockForPowder(propellant, stock);
    const candidate = {
      maker: propellant.maker,
      product: propellant.product,
      propellant,
      chargeMass,
      maxChargeMass,
      velocity: atMax.muzzleVelocity,
      maxPressure: atMax.maxPressure,
      headroom: (caliber.maxPressure - atMax.maxPressure) / caliber.maxPressure,
      burntFractionAtMuzzle: simulation.burntFractionAtMuzzle,
      burnoutFractionOfBarrel: simulation.burnout === undefined ? undefined : simulation.burnout.travel / barrelLength,
      hasFit: powderFitFor(propellant.maker, propellant.product) !== undefined,
      inStock: item !== undefined && item.quantity >= ROUNDS_FOR_STOCK * maxChargeMass,
    };
    candidates.push({ ...candidate, score: scoreCandidate(candidate) });
  }
  // Headroom at the maximum dose ascending (closest to Pmax first), then burnout position.
  const ordered = orderByHeadroom(candidates, (candidate) => ({
    headroom: candidate.headroom,
    burntFractionAtMuzzle: candidate.burntFractionAtMuzzle,
    burnoutFractionOfBarrel: candidate.burnoutFractionOfBarrel,
    overMax: false,
    maxChargeMass: candidate.maxChargeMass,
  }));
  const primerType = primerTypeFor(caliber.name);
  const primers = stock
    .filter((item) => item.kind === 'primer')
    .map((item) => ({ item, matchesType: primerType !== undefined && item.primerType === primerType }))
    .sort((a, b) => Number(b.matchesType) - Number(a.matchesType) || b.item.quantity - a.item.quantity);
  return { powders: ordered, primers, primerType, probeFill: PROBE_FILL };
}

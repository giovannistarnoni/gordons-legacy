import type { Engine, PowderModelFit } from '@gordons-legacy/engine';
import { biVerified, simulateBi } from '@gordons-legacy/engine';
import fits from '../data/powder-fits.json' with { type: 'json' };

/**
 * The powder fits the app bundles (`data/powder-fits.json`, made by `tools/data/build-powder-fits.ts`)
 * and the BI Verified engine that applies them. Two provenances, named by each record's `source`:
 * BallisticaInterna's shipped fits (the reference's `data/fits-shipped.json`) and the fits made from
 * the pressure study's published conditions (`tools/data/fit-powders.ts`, its `tools/data/fit-powders/`).
 *
 * A load matches a fit on its powder's maker and product (or alias), exactly: GRT's names are canonical
 * in the loads, and the table is small enough to audit. The fit replaces the burn values the BI solver
 * reads — Ba, a₀, z₁, z₂, Q_ex, κ and the two densities — for that simulation only; the load document
 * keeps its own GRT powder parameters, which GRT Traditional keeps simulating with (the fits were
 * validated on BI's solver, upstream `docs/MODEL.md`).
 *
 * The CLI and the bare `biVerified` engine do not apply the fits: the comparison tools simulate the
 * loads as they were made, with the powder parameters the loads carry.
 */
export interface PowderFitRecord extends PowderModelFit {
  maker: string;
  /** The product name the corpus loads carry, GRT's naming. */
  product: string;
  /** The name BI fits the powder under, when it differs (Lovex's `-02` suffix is GRT's). */
  aliases?: string[];
  /** The measured set the fit came from: upstream's set name, or the study's condition sources. */
  set: string;
  /** The fit file the values were copied from: upstream's fits JSON, or the study fit's JSON. */
  source: string;
  /** The `fit_status` note for the powder: upstream's own, or the study fit's summary. */
  fitStatus: string;
  /** The sources behind the powder's row. */
  sources: string;
  handgunShare: number;
  scoreCheck: number;
  loadsFit: number;
  loadsCheck: number;
}

const RECORDS: readonly PowderFitRecord[] = (fits as { fits: PowderFitRecord[] }).fits;

/** Every bundled fit, as the table holds them (a test reads the whole table this way). */
export function allPowderFits(): readonly PowderFitRecord[] {
  return RECORDS;
}

/**
 * The fit for a powder, by maker and product (then alias), or undefined. Case-sensitive: the names are
 * GRT's own, as the loads carry them.
 */
export function powderFitFor(maker: string, product: string): PowderFitRecord | undefined {
  const ofMaker = RECORDS.filter((record) => record.maker === maker);
  return ofMaker.find((record) => record.product === product) ?? ofMaker.find((record) => record.aliases?.includes(product));
}

/**
 * BI Verified that applies the bundled fits: the engine the app resolves for the `bi-verified` setting
 * (engine-choice.ts), so every view and assistant simulates with the fit when the load's powder has one.
 * Same id and name as the bare engine — the setting stores ids, and the interface labels the engine,
 * not the fit (the powder-fit note next to the warning banner says which model a load took).
 */
export const biVerifiedFitted: Engine = {
  id: biVerified.id,
  name: biVerified.name,
  simulate: (load) => simulateBi(load, powderFitFor(load.propellant.maker, load.propellant.product)),
};
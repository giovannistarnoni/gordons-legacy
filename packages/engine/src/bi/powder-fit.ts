/**
 * A powder's fitted burn model, as BallisticaInterna fits it (upstream `data/fits-shipped.json`, its
 * `docs/MODEL.md`): Nelder–Mead on the maker's measured loads, cross-validated by caliber thirds. The
 * engine package defines the shape; the app bundles the fits (`data/powder-fits.json`) and decides
 * which load takes one.
 *
 * Only BI Verified applies them. GRT Traditional reproduces GRT on the load's own powder parameters
 * (parity 54/54), and the fits were validated on BI's solver — lending them to GRT Traditional would
 * be an unvalidated cross-application. The load document is never rewritten: the fit replaces the
 * values the adapter reads, for that simulation only.
 */
export interface PowderModelFit {
  /** Dynamic vivacity at the reference temperature of 21 °C (GRT `Ba`). */
  Ba: number;
  /** Progressive/degressive coefficient of the form function (GRT `a0`). */
  a0: number;
  /** Burnt fraction where progressive burning turns primary-degressive (GRT `z1`). */
  z1: number;
  /** Burnt fraction where primary-degressive turns secondary-degressive (GRT `z2`). */
  z2: number;
  /** Specific heat of explosion, J/kg (GRT `Qex`). */
  Qex: number;
  /** Ratio of specific heats of the powder gas; the fits ship 1.23 for every powder. */
  kappa: number;
  /** Density of the powder material itself, kg/m³ (GRT `pc`); the fits ship 1600 for every powder. */
  materialDensity: number;
  /** Bulk density of the poured powder, kg/m³ (GRT `pcd`); from the fill ratios or the datasheet. */
  bulkDensity: number;
}
import { biVerified, grtTraditional, researchEngine, type Engine } from '@gordons-legacy/engine';
import { biVerifiedFitted } from './powder-fits.ts';

/**
 * Which interior-ballistics engine computes the numbers the user sees (docs/model/research-engine.md).
 *
 * The engines are interchangeable — a load in, a simulated shot out — so the choice is a setting, kept
 * with the other settings and applied to every view at once: a figure in the editor, the review, the
 * comparison and the printed report all come from the same engine, never a mixture.
 *
 * GRT Traditional reproduces the tool the imported loads were made with; the others (R1, BI Verified)
 * model the same physics differently and are labelled "not validated" in their own name, with a warning
 * in the interface. None has been established against measured firings. Changing the engine changes the
 * numbers; it does not make any of them a safe charge.
 *
 * BI Verified resolves to the fitted variant (powder-fits.ts): it applies the BallisticaInterna powder
 * fits a load's powder has, the load's own parameters staying with GRT Traditional.
 */
export const ENGINES: readonly Engine[] = [grtTraditional, researchEngine, biVerified];

/** The engine a new installation uses: GRT Traditional, the one the imported loads were made with. */
export const DEFAULT_ENGINE = grtTraditional;

/** The engine with this id, or the default one when the id is unknown — a setting can outlive an engine. */
export function engineById(id: string): Engine {
  const engine = ENGINES.find((engine) => engine.id === id) ?? DEFAULT_ENGINE;
  return engine.id === biVerified.id ? biVerifiedFitted : engine;
}

/**
 * Whether the engine is one of the alternatives to GRT Traditional, whose results carry a warning in the
 * interface. The alternatives exist to model the load differently and to offer a second opinion; none is
 * the better-validated engine.
 */
export function isResearchEngine(engine: Engine): boolean {
  return engine.id !== grtTraditional.id;
}

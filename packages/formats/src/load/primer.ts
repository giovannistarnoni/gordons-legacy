/**
 * The primer a load was worked up with, as the user records it. Descriptive only: the engines take
 * no primer input, so this changes no simulation number — it says which primer the charge was
 * developed with, so the load can be reproduced. Pocket size and strength decide only whether a
 * primer fits a cartridge's pocket, never a safe charge.
 */

/** Primer pocket size and strength: the type a cartridge's primer pocket takes. */
export type PrimerType = 'large-rifle' | 'small-rifle' | 'large-pistol' | 'small-pistol' | 'large-rifle-magnum' | 'small-rifle-magnum';

export const PRIMER_TYPES: readonly PrimerType[] = ['large-rifle', 'small-rifle', 'large-pistol', 'small-pistol', 'large-rifle-magnum', 'small-rifle-magnum'];

export interface Primer {
  /** The maker, as printed on the box, for example `CCI`. */
  maker: string;
  /** The maker's product number, for example `200`. */
  product: string;
  /** The pocket size and strength the primer fits. */
  type: PrimerType;
  /** The lot on the container, as printed. Absent: not recorded. */
  lot?: string;
}

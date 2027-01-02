import type { PrimerType } from './inventory.ts';

/**
 * The primer models the app knows, by maker and product, each with the pocket type it fits.
 * This is factual catalogue data (maker listings), not load data: a primer's type decides only
 * whether it fits a cartridge's pocket, never a safe charge. A model here fills the warehouse
 * entry's type and ranks shelf primers in recommendations, and the load editor offers these
 * models when the user records the primer a load was worked up with; recording it changes no
 * simulation number.
 */
export interface PrimerModel {
  maker: string;
  product: string;
  /** The pocket size and strength the primer fits. */
  type: PrimerType;
}

export const PRIMER_MODELS: readonly PrimerModel[] = [
  { maker: 'CCI', product: '200', type: 'large-rifle' },
  { maker: 'CCI', product: '250', type: 'large-rifle-magnum' },
  { maker: 'CCI', product: '400', type: 'small-rifle' },
  { maker: 'CCI', product: '450', type: 'small-rifle-magnum' },
  { maker: 'CCI', product: '41', type: 'small-rifle-magnum' },
  { maker: 'CCI', product: 'BR-2', type: 'small-rifle-magnum' },
  { maker: 'CCI', product: 'BR-4', type: 'large-rifle-magnum' },
  { maker: 'CCI', product: '500', type: 'small-pistol' },
  { maker: 'CCI', product: '550', type: 'small-pistol' },
  { maker: 'CCI', product: '300', type: 'large-pistol' },
  { maker: 'CCI', product: '350', type: 'large-pistol' },
  { maker: 'Federal', product: '205', type: 'large-rifle' },
  { maker: 'Federal', product: '215', type: 'large-rifle-magnum' },
  { maker: 'Federal', product: '205M', type: 'large-rifle-magnum' },
  { maker: 'Federal', product: '210M', type: 'large-rifle-magnum' },
  { maker: 'Federal', product: '200', type: 'small-rifle' },
  { maker: 'Federal', product: '100', type: 'small-pistol' },
  { maker: 'Federal', product: '150', type: 'large-pistol' },
  { maker: 'Federal', product: '155', type: 'large-pistol' },
  { maker: 'Winchester', product: 'WLR', type: 'large-rifle' },
  { maker: 'Winchester', product: 'WLRM', type: 'large-rifle-magnum' },
  { maker: 'Winchester', product: 'WSR', type: 'small-rifle' },
  { maker: 'Winchester', product: 'WSP', type: 'small-pistol' },
  { maker: 'Winchester', product: 'WLP', type: 'large-pistol' },
  { maker: 'Remington', product: '9½', type: 'large-rifle' },
  { maker: 'Remington', product: '9½ Magnum', type: 'large-rifle-magnum' },
  { maker: 'Remington', product: '6½', type: 'small-rifle' },
  { maker: 'Remington', product: '2½', type: 'small-pistol' },
  { maker: 'Remington', product: '1', type: 'large-pistol' },
  { maker: 'S&B', product: 'Large Rifle', type: 'large-rifle' },
  { maker: 'S&B', product: 'Small Rifle', type: 'small-rifle' },
  { maker: 'S&B', product: 'Large Pistol', type: 'large-pistol' },
  { maker: 'S&B', product: 'Small Pistol', type: 'small-pistol' },
  { maker: 'S&B', product: 'Magnum Large Rifle', type: 'large-rifle-magnum' },
  { maker: 'S&B', product: 'Magnum Small Rifle', type: 'small-rifle-magnum' },
  { maker: 'Fiocchi', product: '100', type: 'large-rifle' },
  { maker: 'Fiocchi', product: '200', type: 'small-rifle' },
  { maker: 'Fiocchi', product: '300', type: 'large-pistol' },
  { maker: 'Fiocchi', product: '400', type: 'small-pistol' },
  { maker: 'Cheddite', product: 'LR', type: 'large-rifle' },
  { maker: 'Cheddite', product: 'SR', type: 'small-rifle' },
  { maker: 'Cheddite', product: 'LP', type: 'large-pistol' },
  { maker: 'Cheddite', product: 'SP', type: 'small-pistol' },
];

function modelKey(maker: string, product: string): string {
  return `${maker.trim().toLowerCase()}|${product.trim().toLowerCase()}`;
}

/** The catalogue model for a maker and product, case-insensitively, or undefined when unknown. */
export function primerModelFor(maker: string, product: string): PrimerModel | undefined {
  const wanted = modelKey(maker, product);
  return PRIMER_MODELS.find((model) => modelKey(model.maker, model.product) === wanted);
}

/** Every catalogue model that fits a pocket type, in catalogue order. */
export function primerModelsOfType(type: PrimerType): PrimerModel[] {
  return PRIMER_MODELS.filter((model) => model.type === type);
}

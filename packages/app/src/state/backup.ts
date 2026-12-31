import { checkFirearm, parseLoad, serializeLoad } from '@gordons-legacy/formats';
import type { ComponentEntry, ComponentLibrary } from './components.ts';
import type { FirearmEntry, FirearmLibrary } from './firearms.ts';
import { checkStockItem, type Inventory, type StockItem } from './inventory.ts';
import type { Library, LibraryEntry } from './library.ts';

/**
 * The user's own data in one file: every load of the library, every gun, the stock and the user's own
 * components. It is what stands between the user and a browser that clears its storage, so it carries
 * everything the browser holds. Published components need no backup: they come with the app.
 *
 * Version 1 held loads only, version 2 loads and guns, version 3 added the stock; all still restore.
 */
export const BACKUP_FORMAT = 'gordons-legacy.library';
export const BACKUP_VERSION = 4;

export function writeBackup(loads: readonly LibraryEntry[], firearms: readonly FirearmEntry[], stock: readonly StockItem[] = [], components: readonly ComponentEntry[] = []): string {
  const document = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    loads: loads.map(({ name, updatedAt, load }) => ({ name, updatedAt, load: JSON.parse(serializeLoad(load)) as unknown })),
    firearms: firearms.map(({ updatedAt, firearm }) => ({ updatedAt, firearm })),
    stock: stock.map(({ id: _id, ...item }) => item),
    // Only the user's own: the published ones are re-delivered by the app and the repository.
    components: components.filter((entry) => entry.source.origin === 'user'),
  };
  return JSON.stringify(document, null, 1);
}

/** What a restore did: everything is added as new entries, nothing is overwritten. */
export interface RestoreResult {
  /** Records successfully committed to storage. */
  added: number;
  /** Invalid records or failed writes; one for an unreadable/unsupported envelope. */
  failed: number;
}

export async function readBackup(text: string, library: Library, firearms: FirearmLibrary, inventory?: Inventory, components?: ComponentLibrary): Promise<RestoreResult> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { added: 0, failed: 1 };
  }
  // Validate the whole envelope before any writes, including the fields required by its version.
  if (!record(parsed) || parsed.format !== BACKUP_FORMAT || (parsed.version !== 1 && parsed.version !== 2 && parsed.version !== 3 && parsed.version !== 4)
    || !Array.isArray(parsed.loads) || (parsed.version !== 1 && !Array.isArray(parsed.firearms))
    || ((parsed.version === 3 || parsed.version === 4) && !Array.isArray(parsed.stock))
    || (parsed.version === 4 && !Array.isArray(parsed.components))) {
    return { added: 0, failed: 1 };
  }
  let added = 0;
  let failed = 0;
  for (const item of parsed.loads) {
    if (!record(item)) { failed++; continue; }
    const result = parseLoad(JSON.stringify(item.load));
    if (result.ok && typeof item.name === 'string') {
      try {
        await library.save(item.name, result.value);
        added++;
      } catch { failed++; }
    } else {
      failed++;
    }
  }
  for (const item of (parsed.version !== 1 && Array.isArray(parsed.firearms) ? parsed.firearms : [])) {
    if (!record(item)) { failed++; continue; }
    const result = checkFirearm(item.firearm);
    if (result.ok) {
      try {
        await firearms.save(result.value);
        added++;
      } catch { failed++; }
    } else {
      failed++;
    }
  }
  for (const item of (Array.isArray(parsed.stock) ? parsed.stock : [])) {
    const stockItem = checkStockItem(item);
    if (!stockItem || !inventory) { failed++; continue; }
    try {
      await inventory.save(stockItem);
      added++;
    } catch { failed++; }
  }
  for (const item of (Array.isArray(parsed.components) ? parsed.components : [])) {
    if (!record(item) || !components) { failed++; continue; }
    try {
      if (await components.restore(item as ComponentEntry)) added++;
      else failed++;
    } catch { failed++; }
  }
  return { added, failed };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

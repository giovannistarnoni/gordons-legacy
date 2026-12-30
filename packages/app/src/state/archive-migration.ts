import type { RecordStore } from './indexed-db.ts';

/**
 * The one-time move of a browser's archive to the server (`remote-storage.ts`): every entry the
 * browser still holds that the server does not is written there, and then removed from the browser, so
 * that the archive lives in one place and every device reads the same loads and guns. Entries the
 * server already holds — written there since, by another device — are that one's; the browser's copy
 * of them goes with the rest, its storage emptied.
 *
 * Returns how many entries were moved. A refused read or write throws, and the caller tries again at
 * the next start: nothing is lost, because the browser's copy is emptied only once its entries are up.
 */
export async function migrateLocalArchive<T extends { id: string }>(remote: RecordStore<T>, local: RecordStore<T>): Promise<number> {
  const held = new Set((await remote.list()).map((entry) => entry.id));
  const entries = await local.list();
  const missing = entries.filter((entry) => !held.has(entry.id));
  // Written only where nothing is stored yet: an entry that appeared on the server meanwhile is that
  // device's, not the browser's.
  await remote.putAllIf(missing, (stored) => stored === undefined);
  // Every entry leaves the browser, held or moved: the archive lives in one place.
  for (const entry of entries) await local.remove(entry.id);
  return missing.length;
}
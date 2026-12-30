import type { RecordStore } from './indexed-db.ts';
import { revisionOf } from './entry-revision.ts';

/** The header the archive API reads for its compare-and-swap (tools/server/archive-api.py). */
const EXPECTED_REVISION = 'X-Expected-Revision';

/**
 * A `RecordStore` over the archive API on the server (`/api/<store>`), where the user's loads and guns
 * live instead of in each browser's IndexedDB. The server holds one JSON record per id; this adapter
 * gives the same interface the IndexedDB one does, so `Library` and `FirearmLibrary` do not know the
 * difference.
 *
 * The predicates of `putIf`/`putAllIf`/`update` cannot travel over HTTP, so the compare-and-swap runs
 * on revisions instead, which is what every predicate here checks (#32): the stored record is read,
 * the predicate applied to it, and the write carries the revision it was read at
 * (`X-Expected-Revision`, empty when none was stored); the server refuses with 409 if the record moved
 * on in between. A refused conditional write resolves as the IndexedDB one does — `false`, or nothing
 * written for `update` — rather than throwing; a refusal of the archive itself throws.
 */
export function remoteStorage<T extends { id: string; revision?: string }>(
  store: string,
  fetchImpl: typeof fetch = fetch,
): RecordStore<T> {
  const url = (path: string) => `/api/${store}${path}`;

  const failed = async (response: Response, action: string): Promise<never> => {
    throw new Error(`The archive refused the ${action} of ${store} (HTTP ${response.status}).`);
  };

  /** The record stored under the id, or undefined when there is none. */
  const fetchRecord = async (id: string): Promise<unknown> => {
    const response = await fetchImpl(url(`/${encodeURIComponent(id)}`));
    if (response.status === 404) return undefined;
    if (!response.ok) await failed(response, `read of ${id}`);
    return response.json();
  };

  /**
   * Writes the record, carrying `expected` — the revision it was read at, empty for none — when the
   * write is conditional. Resolves whether it was written: 409 means the stored record moved on.
   */
  const writeRecord = async (record: T, expected: string | undefined): Promise<boolean> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (expected !== undefined) headers[EXPECTED_REVISION] = expected;
    const response = await fetchImpl(url(`/${encodeURIComponent(record.id)}`), {
      method: 'PUT',
      headers,
      body: JSON.stringify(record),
    });
    if (response.status === 409) return false;
    if (!response.ok) await failed(response, `write of ${record.id}`);
    return true;
  };

  const api: RecordStore<T> = {
    list: async () => {
      const response = await fetchImpl(url(''));
      if (!response.ok) await failed(response, 'list');
      const records: unknown = await response.json();
      if (!Array.isArray(records)) throw new Error(`The archive answered with something that is not a list of ${store} records.`);
      // Records with no usable key are dropped here, as `keyedRecords` drops them from IndexedDB.
      return records.filter((record): record is T =>
        typeof record === 'object' && record !== null && typeof (record as { id?: unknown }).id === 'string');
    },
    put: async (record) => {
      await writeRecord(record, undefined);
    },
    putAll: async (records) => {
      for (const record of records) await writeRecord(record, undefined);
    },
    putIf: async (record, unchanged) => {
      const stored = await fetchRecord(record.id);
      if (!unchanged(stored)) return false;
      return writeRecord(record, revisionOf(stored) ?? '');
    },
    putAllIf: async (records, unchanged) => {
      if (records.length === 0) return true;
      // The whole list is read first and every predicate applied, as one transaction would: a refusal
      // anywhere writes nothing. Two devices writing at once are settled by the revisions, not here.
      const held = new Map((await api.list()).map((entry) => [entry.id, entry]));
      if (!records.every((record) => unchanged(held.get(record.id), record))) return false;
      for (const record of records) {
        if (!(await writeRecord(record, revisionOf(held.get(record.id)) ?? ''))) return false;
      }
      return true;
    },
    update: async (id, change) => {
      const stored = await fetchRecord(id);
      const written = change(stored);
      if (written === undefined) return undefined;
      // The record must still be the one `change` was made of: a write landing in between aborts the
      // transaction below, and here the change is simply not written.
      return (await writeRecord(written, revisionOf(stored) ?? '')) ? written : undefined;
    },
    remove: async (id) => {
      const response = await fetchImpl(url(`/${encodeURIComponent(id)}`), { method: 'DELETE' });
      // Removing what is not stored removes nothing, as in IndexedDB.
      if (!response.ok && response.status !== 404) await failed(response, `removal of ${id}`);
    },
  };
  return api;
}
import { serializeLoad, type Load } from '@gordons-legacy/formats';
import type { DocumentStore } from './documents.ts';
import type { Library, LibraryEntry } from './library.ts';

/**
 * Saves each document's requested snapshots in order. A second first-save must wait for the library
 * id assigned by the first; otherwise a double click creates two entries. Other documents can save
 * independently. Failed writes reject normally and do not block a later retry.
 *
 * Returns the entry as saved, so the caller archives that snapshot: re-reading the document afterwards
 * would archive edits made since the save, and the archive would hold work the library does not.
 */
export function documentSaver(store: DocumentStore, library: Pick<Library, 'save'>): (id: number) => Promise<LibraryEntry | undefined> {
  const pending = new Map<number, Promise<LibraryEntry | undefined>>();
  return (id) => {
    const document = store.documents.find((candidate) => candidate.id === id);
    if (!document) return Promise.resolve(undefined);
    const name = document.name.replace(/\.json$/i, '');
    const savedText = serializeLoad(document.load);
    const load = JSON.parse(savedText) as Load;
    const previous = pending.get(id) ?? Promise.resolve(undefined);
    const saving = previous.catch(() => undefined).then(async () => {
      const current = store.documents.find((candidate) => candidate.id === id);
      if (!current) return undefined;
      const target = current.libraryId === undefined ? undefined : { id: current.libraryId, revision: current.libraryRevision };
      const entry = await library.save(name, load, target);
      store.markSaved(id, savedText, entry);
      return entry;
    });
    pending.set(id, saving);
    return saving.finally(() => { if (pending.get(id) === saving) pending.delete(id); });
  };
}

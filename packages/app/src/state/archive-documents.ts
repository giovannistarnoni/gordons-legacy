/**
 * The documents folder on the server (`/api/documents`, tools/server/archive-api.py): every load the
 * app saves is also written here as a JSON file, and the app's Open-from-archive dialog reads, opens
 * and removes them. The folder is the archive seen as files; the library (remote-storage.ts) is the
 * same archive seen as records.
 */

/** One file of the archive, as the server lists it. */
export interface ArchiveDocument {
  /** The file's name, `.json` included. */
  name: string;
  /** Its size in bytes. */
  size: number;
  /** When it was last written, ISO 8601, UTC. */
  modified: string;
}

const BASE = '/api/documents';

/** The name a load is archived under: its name, `.json` included, with the characters a name may hold. */
export function archiveFileName(name: string): string {
  return `${name.replace(/\.json$/i, '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/g, '') || 'load'}.json`;
}

/** Every file of the archive, as the server lists them. */
export async function listArchiveDocuments(fetchImpl: typeof fetch = fetch): Promise<ArchiveDocument[]> {
  const response = await fetchImpl(BASE);
  if (!response.ok) throw new Error(`The archive refused the listing of its documents (HTTP ${response.status}).`);
  const documents: unknown = await response.json();
  if (!Array.isArray(documents)) throw new Error('The archive answered with something that is not a list of documents.');
  return documents.filter((document): document is ArchiveDocument =>
    typeof document === 'object' && document !== null && typeof (document as { name?: unknown }).name === 'string');
}

/** The text of one archived document; rejects when the archive refuses or the name is not there. */
export async function readArchiveDocument(name: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const response = await fetchImpl(`${BASE}/${encodeURIComponent(name)}`);
  if (!response.ok) throw new Error(`The archive refused the read of ${name} (HTTP ${response.status}).`);
  return response.text();
}

/** Writes the text to the archive under `name`, replacing what is there. */
export async function saveArchiveDocument(name: string, text: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  const response = await fetchImpl(`${BASE}/${encodeURIComponent(name)}`, { method: 'PUT', body: text });
  if (!response.ok) throw new Error(`The archive refused the write of ${name} (HTTP ${response.status}).`);
}

/** Removes one archived document; removing what is not there removes nothing. */
export async function removeArchiveDocument(name: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  const response = await fetchImpl(`${BASE}/${encodeURIComponent(name)}`, { method: 'DELETE' });
  if (!response.ok && response.status !== 404) throw new Error(`The archive refused the removal of ${name} (HTTP ${response.status}).`);
}
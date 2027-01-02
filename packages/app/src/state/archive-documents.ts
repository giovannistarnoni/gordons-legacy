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

/**
 * The name a load is archived under: its name, `.json` included, with the characters a name may hold.
 * Characters a file name may not hold are escaped as `_XX` (hex), not flattened to `_`: two loads
 * named `a/b` and `a_b` must not land on the same file and overwrite each other. The server accepts
 * at most 120 characters; a longer name is cut and given a hash of the whole name, so two long names
 * that agree up to the cut still differ.
 */
export function archiveFileName(name: string): string {
  const stem = name.replace(/\.json$/i, '');
  const trailing = stem.match(/[. ]+$/)?.[0].length ?? 0;
  const escaped = [...stem].map((char, index) => {
    const code = char.codePointAt(0)!;
    // The trailing run of dots and spaces is escaped too: stripping it, as before, made `a.` and
    // `a` the same file. Interior dots and spaces stay as they are, as the files already hold them.
    const isTrailing = index >= stem.length - trailing;
    return code < 0x20 || '<>:"/\\|?*'.includes(char) || (isTrailing && (char === '.' || char === ' '))
      ? `_${code.toString(16).toUpperCase().padStart(2, '0')}` : char;
  }).join('');
  if (escaped.length <= 106) return `${escaped || 'load'}.json`;
  let hash = 0x811c9dc5;
  for (const char of stem) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0;
  // 106 + dash + 8 hex + `.json` = 120, the server's limit.
  return `${escaped.slice(0, 106)}-${hash.toString(16).padStart(8, '0')}.json`;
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

/**
 * Renames one archived document to `target` (`.json` included), moving the file on the server
 * without rewriting it. Refuses (the archive answers 409) when `target` is already taken, and
 * (404) when `name` is not there.
 */
export async function renameArchiveDocument(name: string, target: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  const response = await fetchImpl(`${BASE}/${encodeURIComponent(name)}/rename`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: target }),
  });
  if (!response.ok) throw new Error(`The archive refused the rename of ${name} to ${target} (HTTP ${response.status}).`);
}

/** Removes one archived document; removing what is not there removes nothing. */
export async function removeArchiveDocument(name: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  const response = await fetchImpl(`${BASE}/${encodeURIComponent(name)}`, { method: 'DELETE' });
  if (!response.ok && response.status !== 404) throw new Error(`The archive refused the removal of ${name} (HTTP ${response.status}).`);
}
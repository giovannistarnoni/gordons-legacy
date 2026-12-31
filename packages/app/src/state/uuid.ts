/**
 * Random identifiers: entry ids, revisions, sync sessions.
 *
 * `crypto.randomUUID` is the natural one, but it exists only in a secure context — and the app is served
 * over plain http on the LAN (http://192.168.0.101), where it is `undefined` while
 * `crypto.getRandomValues` still works (found 2026-12-31: every library save threw before writing
 * anything, "browser storage unavailable or full"). So a version-4 UUID is assembled from
 * getRandomValues whenever randomUUID is not there.
 */
export function newUuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const at = (index: number) => bytes[index] as number;
  bytes[6] = (at(6) & 0x0f) | 0x40; // version 4
  bytes[8] = (at(8) & 0x3f) | 0x80; // variant 1
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
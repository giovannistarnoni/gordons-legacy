import { describe, expect, it } from 'vitest';
import {
  archiveFileName,
  listArchiveDocuments,
  readArchiveDocument,
  removeArchiveDocument,
  renameArchiveDocument,
  saveArchiveDocument,
  type ArchiveDocument,
} from '../src/state/archive-documents.ts';

/** The documents API in memory: a folder of files answering the requests the client makes. */
function fakeArchive() {
  const files = new Map<string, string>();
  let broken = false;
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input), 'http://lan');
    const name = decodeURIComponent(url.pathname.split('/').filter((part) => part !== '')[2] ?? '');
    const respond = (status: number, body?: string) => new Response(body ?? null, { status });
    if (broken) return respond(500);
    if (init?.method === undefined || init.method === 'GET') {
      if (name === '') {
        return respond(200, JSON.stringify([...files].map(([fileName, text]) => ({ name: fileName, size: text.length, modified: '2026-12-30T00:00:00Z' }))));
      }
      const text = files.get(name);
      return text === undefined ? respond(404, '{"error":"no document"}') : respond(200, text);
    }
    if (init.method === 'POST' && url.pathname.endsWith('/rename')) {
      const target = (JSON.parse(String(init.body)) as { name?: string }).name;
      if (!files.has(name)) return respond(404, '{"error":"no document"}');
      if (typeof target !== 'string' || !target.endsWith('.json')) return respond(400, '{"error":"bad name"}');
      if (target !== name && files.has(target)) return respond(409, '{"error":"name taken"}');
      if (target !== name) {
        files.set(target, files.get(name)!);
        files.delete(name);
      }
      return respond(200, JSON.stringify({ name: target }));
    }
    if (init.method === 'DELETE') {
      files.delete(name);
      return new Response(null, { status: 204 });
    }
    files.set(name, String(init.body));
    return respond(201);
  };
  return { files, fetchImpl, break: () => { broken = true; } };
}

describe('archiveFileName', () => {
  it('adds .json once, and tames the characters a file name may not hold', () => {
    expect(archiveFileName('308 Win 168gr')).toBe('308 Win 168gr.json');
    expect(archiveFileName('308 Win 168gr.json')).toBe('308 Win 168gr.json');
    expect(archiveFileName('a/b:c')).toBe('a_2Fb_3Ac.json');
    expect(archiveFileName('a.')).toBe('a_2E.json');
  });

  it('never maps two different names to one file', () => {
    expect(archiveFileName('a/b')).not.toBe(archiveFileName('a_b'));
    expect(archiveFileName('a.')).not.toBe(archiveFileName('a'));
    expect(archiveFileName('a ')).not.toBe(archiveFileName('a'));
    const longA = `${'x'.repeat(130)}A`;
    const longB = `${'x'.repeat(130)}B`;
    expect(archiveFileName(longA)).not.toBe(archiveFileName(longB));
    expect(archiveFileName(longA).length).toBeLessThanOrEqual(120);
    expect(archiveFileName(longA)).toBe(archiveFileName(longA));
  });
});

describe('the documents client', () => {
  it('lists, writes, reads and removes a document', async () => {
    const archive = fakeArchive();
    await saveArchiveDocument('carica.json', '{"format":"gordons-legacy.load"}', archive.fetchImpl);
    const documents = await listArchiveDocuments(archive.fetchImpl);
    expect(documents).toEqual([{ name: 'carica.json', size: '{"format":"gordons-legacy.load"}'.length, modified: '2026-12-30T00:00:00Z' }]);
    expect(await readArchiveDocument('carica.json', archive.fetchImpl)).toBe('{"format":"gordons-legacy.load"}');
    await removeArchiveDocument('carica.json', archive.fetchImpl);
    expect(await listArchiveDocuments(archive.fetchImpl)).toEqual([]);
  });

  it('writes under a name with spaces, which travel as %20', async () => {
    const archive = fakeArchive();
    await saveArchiveDocument('308 Win.json', 'testo', archive.fetchImpl);
    expect([...archive.files.keys()]).toEqual(['308 Win.json']);
    expect(await readArchiveDocument('308 Win.json', archive.fetchImpl)).toBe('testo');
  });

  it('drops from the list whatever the server lists without a name', async () => {
    const archive = fakeArchive();
    const oneStep: typeof fetch = async (input, init) => {
      const response = await archive.fetchImpl(input, init);
      if (init?.method === undefined && response.ok) return new Response('[{"size":3},{"name":"ok.json"}]', { status: 200 });
      return response;
    };
    expect(await listArchiveDocuments(oneStep)).toEqual([{ name: 'ok.json' } as ArchiveDocument]);
  });

  it('throws when the archive refuses', async () => {
    const archive = fakeArchive();
    archive.break();
    await expect(listArchiveDocuments(archive.fetchImpl)).rejects.toThrow(/HTTP 500/);
    await expect(readArchiveDocument('a.json', archive.fetchImpl)).rejects.toThrow(/HTTP 500/);
    await expect(saveArchiveDocument('a.json', 'x', archive.fetchImpl)).rejects.toThrow(/HTTP 500/);
    await expect(removeArchiveDocument('a.json', archive.fetchImpl)).rejects.toThrow(/HTTP 500/);
  });

  it('removing what is not there removes nothing', async () => {
    const archive = fakeArchive();
    await expect(removeArchiveDocument('manca.json', archive.fetchImpl)).resolves.toBeUndefined();
  });

  it('renames a document without changing its content', async () => {
    const archive = fakeArchive();
    await saveArchiveDocument('vecchio.json', '{"format":"gordons-legacy.load"}', archive.fetchImpl);
    await renameArchiveDocument('vecchio.json', 'nuovo nome.json', archive.fetchImpl);
    expect(await listArchiveDocuments(archive.fetchImpl)).toEqual([
      { name: 'nuovo nome.json', size: '{"format":"gordons-legacy.load"}'.length, modified: '2026-12-30T00:00:00Z' },
    ]);
    expect(await readArchiveDocument('nuovo nome.json', archive.fetchImpl)).toBe('{"format":"gordons-legacy.load"}');
    await expect(readArchiveDocument('vecchio.json', archive.fetchImpl)).rejects.toThrow(/HTTP 404/);
  });

  it('refuses a rename onto a name already taken, or of a file that is not there', async () => {
    const archive = fakeArchive();
    await saveArchiveDocument('uno.json', '1', archive.fetchImpl);
    await saveArchiveDocument('due.json', '2', archive.fetchImpl);
    await expect(renameArchiveDocument('uno.json', 'due.json', archive.fetchImpl)).rejects.toThrow(/HTTP 409/);
    await expect(renameArchiveDocument('manca.json', 'tre.json', archive.fetchImpl)).rejects.toThrow(/HTTP 404/);
    expect([...archive.files.keys()].sort()).toEqual(['due.json', 'uno.json']);
  });
});
import { describe, expect, it } from 'vitest';
import { remoteStorage } from '../src/state/remote-storage.ts';

/** A stored record of the fake archive below. */
interface Entry {
  id: string;
  revision?: string;
  name?: string;
}

/**
 * The archive API in memory, answering the requests `remoteStorage` makes: one record per id, the
 * compare-and-swap on `X-Expected-Revision` (an empty value means none must be stored), 409 on a
 * mismatch. `break()` makes the archive refuse everything, as a stopped service does.
 */
function fakeArchive() {
  const records = new Map<string, Entry>();
  let broken = false;
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input), 'http://lan');
    const id = url.pathname.split('/').filter((part) => part !== '')[2]; // api / <store> / <id>
    const respond = (status: number, body?: unknown) =>
      new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (broken) return respond(500, { error: 'broken' });
    if (init?.method === undefined || init.method === 'GET') {
      if (id === undefined) return respond(200, [...records.values()]);
      const stored = records.get(id);
      return stored === undefined ? respond(404, { error: 'no record' }) : respond(200, stored);
    }
    if (init.method === 'DELETE') {
      if (id !== undefined) records.delete(id);
      return new Response(null, { status: 204 });
    }
    // PUT
    const record = JSON.parse(String(init.body)) as Entry;
    const expected = (init.headers as Record<string, string>)['X-Expected-Revision'];
    const stored = records.get(record.id);
    if (expected !== undefined) {
      const movedOn = expected === '' ? stored !== undefined : (stored?.revision ?? null) !== expected;
      if (movedOn) return respond(409, { error: 'the record changed since it was read' });
    }
    records.set(record.id, record);
    return respond(stored === undefined ? 201 : 200, record);
  };
  return { records, fetchImpl, break: () => { broken = true; }, store: <T extends Entry>() => remoteStorage<T>('library', fetchImpl) };
}

/**
 * A fetch that lets another device's save land before every write: `land` replaces the stored record,
 * so a conditional write that read it beforehand arrives with a revision the record has left.
 */
function landing(inner: typeof fetch, land: () => void): typeof fetch {
  return async (input, init) => {
    if (init?.method === 'PUT') land();
    return inner(input, init);
  };
}

describe('remoteStorage', () => {
  it('writes a record and reads the list back', async () => {
    const archive = fakeArchive();
    const store = archive.store<Entry>();
    await store.put({ id: 'a', name: 'first', revision: 'r1' });
    await store.put({ id: 'b', name: 'second', revision: 'r2' });
    expect(await store.list()).toEqual([
      { id: 'a', name: 'first', revision: 'r1' },
      { id: 'b', name: 'second', revision: 'r2' },
    ]);
  });

  it('drops from the list whatever has no usable id, as IndexedDB does', async () => {
    const archive = fakeArchive();
    archive.records.set('junk', { name: 'no id' } as unknown as Entry);
    const store = archive.store<Entry>();
    expect(await store.list()).toEqual([]);
  });

  it('throws when the archive refuses', async () => {
    const archive = fakeArchive();
    archive.break();
    const store = archive.store<Entry>();
    await expect(store.list()).rejects.toThrow(/HTTP 500/);
    await expect(store.put({ id: 'a' })).rejects.toThrow(/HTTP 500/);
  });

  describe('putIf', () => {
    it('writes where nothing is stored', async () => {
      const archive = fakeArchive();
      const store = archive.store<Entry>();
      const written = await store.putIf({ id: 'a', revision: 'r1' }, (stored) => stored === undefined);
      expect(written).toBe(true);
      expect(archive.records.get('a')?.revision).toBe('r1');
    });

    it('writes over a record still at the revision the edit started from', async () => {
      const archive = fakeArchive();
      archive.records.set('a', { id: 'a', revision: 'r1', name: 'stored' });
      const store = archive.store<Entry>();
      const written = await store.putIf(
        { id: 'a', revision: 'r2', name: 'edit' },
        (stored) => (stored as Entry | undefined)?.revision === 'r1',
      );
      expect(written).toBe(true);
      expect(archive.records.get('a')?.name).toBe('edit');
    });

    it('refuses when the predicate refuses, without writing', async () => {
      const archive = fakeArchive();
      archive.records.set('a', { id: 'a', revision: 'r1' });
      const store = archive.store<Entry>();
      const written = await store.putIf({ id: 'a', revision: 'r2' }, () => false);
      expect(written).toBe(false);
      expect(archive.records.get('a')?.revision).toBe('r1');
    });

    it('is refused by the archive when the record changes between the read and the write', async () => {
      const archive = fakeArchive();
      archive.records.set('a', { id: 'a', revision: 'r1' });
      const store = remoteStorage<Entry>(
        'library',
        landing(archive.fetchImpl, () => archive.records.set('a', { id: 'a', revision: 'r9' })),
      );
      const written = await store.putIf({ id: 'a', revision: 'r2' }, (stored) => (stored as Entry)?.revision === 'r1');
      expect(written).toBe(false);
      expect(archive.records.get('a')?.revision).toBe('r9');
    });
  });

  describe('putAllIf', () => {
    it('writes all or none', async () => {
      const archive = fakeArchive();
      archive.records.set('b', { id: 'b', revision: 'other' });
      const store = archive.store<Entry>();
      const written = await store.putAllIf(
        [{ id: 'a', revision: 'r1' }, { id: 'b', revision: 'r2' }],
        (stored) => (stored as Entry | undefined)?.revision !== 'other',
      );
      expect(written).toBe(false);
      expect(archive.records.has('a')).toBe(false);
      expect(archive.records.get('b')?.revision).toBe('other');
    });

    it('writes nothing for an empty list', async () => {
      const archive = fakeArchive();
      const store = archive.store<Entry>();
      expect(await store.putAllIf([], () => false)).toBe(true);
    });
  });

  describe('update', () => {
    it('writes what a change makes of what is stored', async () => {
      const archive = fakeArchive();
      archive.records.set('a', { id: 'a', revision: 'r1', name: 'stored' });
      const store = archive.store<Entry>();
      const written = await store.update('a', (stored) => ({ ...(stored as Entry), name: 'changed', revision: 'r2' }));
      expect(written?.name).toBe('changed');
      expect(archive.records.get('a')?.revision).toBe('r2');
    });

    it('writes nothing when the change returns undefined', async () => {
      const archive = fakeArchive();
      archive.records.set('a', { id: 'a', revision: 'r1' });
      const store = archive.store<Entry>();
      expect(await store.update('a', () => undefined)).toBeUndefined();
      expect(archive.records.get('a')?.revision).toBe('r1');
    });

    it('writes nothing when the record changes between the read and the write', async () => {
      const archive = fakeArchive();
      archive.records.set('a', { id: 'a', revision: 'r1' });
      const store = remoteStorage<Entry>(
        'library',
        landing(archive.fetchImpl, () => archive.records.set('a', { id: 'a', revision: 'r9' })),
      );
      const written = await store.update('a', (stored) => ({ ...(stored as Entry), revision: 'r2' }));
      expect(written).toBeUndefined();
      expect(archive.records.get('a')?.revision).toBe('r9');
    });
  });

  it('removes a record, and removing what is not stored removes nothing', async () => {
    const archive = fakeArchive();
    archive.records.set('a', { id: 'a', revision: 'r1' });
    const store = archive.store<Entry>();
    await store.remove('a');
    expect(archive.records.has('a')).toBe(false);
    await expect(store.remove('a')).resolves.toBeUndefined();
  });
});
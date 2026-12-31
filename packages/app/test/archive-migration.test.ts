import { describe, expect, it } from 'vitest';
import { memoryStore } from '../src/state/indexed-db.ts';
import { migrateLocalArchive } from '../src/state/archive-migration.ts';

interface Entry {
  id: string;
  name: string;
}

describe('migrateLocalArchive', () => {
  it('moves the entries the browser holds and empties the browser', async () => {
    const remote = memoryStore<Entry>();
    const local = memoryStore<Entry>();
    await local.put({ id: 'a', name: 'first' });
    await local.put({ id: 'b', name: 'second' });
    expect(await migrateLocalArchive(remote, local)).toBe(2);
    expect((await remote.list()).map((entry) => entry.name).sort()).toEqual(['first', 'second']);
    expect(await local.list()).toEqual([]);
  });

  it('leaves an entry the server already holds to the server, and drops the browser\'s copy', async () => {
    const remote = memoryStore<Entry>();
    const local = memoryStore<Entry>();
    await remote.put({ id: 'a', name: 'the server\'s newer one' });
    await local.put({ id: 'a', name: 'the browser\'s older one' });
    await local.put({ id: 'b', name: 'only in the browser' });
    expect(await migrateLocalArchive(remote, local)).toBe(1);
    expect(await remote.list()).toEqual([
      { id: 'a', name: "the server's newer one" },
      { id: 'b', name: 'only in the browser' },
    ]);
    expect(await local.list()).toEqual([]);
  });

  it('keeps the browser\'s copy when a write is refused, instead of dropping it unseen', async () => {
    const remote = memoryStore<Entry>();
    const local = memoryStore<Entry>();
    await local.put({ id: 'a', name: 'first' });
    const failing = { ...remote, putAllIf: async () => { throw new Error('archive refused'); } };
    await expect(migrateLocalArchive(failing, local)).rejects.toThrow('archive refused');
    expect(await local.list()).toEqual([{ id: 'a', name: 'first' }]);
  });

  it('moves nothing the second time, and nothing at all from empty storages', async () => {
    const remote = memoryStore<Entry>();
    const local = memoryStore<Entry>();
    await local.put({ id: 'a', name: 'first' });
    expect(await migrateLocalArchive(remote, local)).toBe(1);
    expect(await migrateLocalArchive(remote, local)).toBe(0);
    expect(await migrateLocalArchive(memoryStore<Entry>(), memoryStore<Entry>())).toBe(0);
  });
});
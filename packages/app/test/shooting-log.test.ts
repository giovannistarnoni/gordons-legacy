import { describe, expect, it } from 'vitest';
import { memoryStore } from '../src/state/indexed-db.ts';
import { EntryConflict } from '../src/state/entry-revision.ts';
import { measuredShotCount, ShootingLog, sessionTotals, sortSessions, type ShootingSession } from '../src/state/shooting-log.ts';

async function log(): Promise<ShootingLog> {
  const diary = new ShootingLog(memoryStore<ShootingSession>(), () => new Date('2027-01-01T12:00:00Z'));
  await diary.ready;
  return diary;
}

const session = { date: '2027-01-01', loadTitle: '6,5 Creedmoor TTSX 120', firearm: 'Tikka T3X Ace Game', rounds: 20, note: 'Range, calm' };

describe('the shooting diary', () => {
  it('saves a session and lists it newest first', async () => {
    const diary = await log();
    await diary.save({ ...session, date: '2026-12-20', rounds: 10 });
    await diary.save({ ...session, date: '2027-01-01', rounds: 20 });
    expect(sortSessions(diary.entries).map((entry) => entry.date)).toEqual(['2027-01-01', '2026-12-20']);
    expect(sessionTotals(diary.entries)).toEqual({ sessions: 2, rounds: 30, loaded: 0 });
  });

  it('edits at the revision it opened and refuses a stale edit', async () => {
    const diary = await log();
    const id = await diary.save(session);
    const stored = diary.entries.find((entry) => entry.id === id)!;
    await diary.save({ ...stored, rounds: 25 });
    expect(diary.entries.find((entry) => entry.id === id)!.rounds).toBe(25);
    await expect(diary.save({ ...stored, rounds: 30 })).rejects.toBeInstanceOf(EntryConflict);
    expect(diary.entries.find((entry) => entry.id === id)!.rounds).toBe(25);
  });

  it('records cartridges loaded and measurements for the load', async () => {
    const diary = await log();
    const id = await diary.save({
      ...session, loaded: 60,
      measurements: [{ title: 'Range day', showInReport: true, charges: [{
        label: 'Charge 1', note: '', chargeMass: 0.0029, showInReport: true,
        shots: [{ velocity: 830, pressure: 4300e5, label: '', note: '' }, { velocity: 828, label: '', note: '' }],
      }] }],
    });
    const stored = diary.entries.find((entry) => entry.id === id)!;
    expect(stored.loaded).toBe(60);
    expect(stored.measurements?.[0]?.charges[0]?.shots).toHaveLength(2);
    expect(measuredShotCount(stored)).toBe(2);
    expect(sessionTotals(diary.entries)).toEqual({ sessions: 1, rounds: 20, loaded: 60 });
  });

  it('saves a session without rounds fired', async () => {
    const diary = await log();
    const id = await diary.save({ date: '2027-01-01', loadTitle: '6,5 Creedmoor TTSX 120', firearm: 'Tikka T3X Ace Game', note: 'Loaded only' });
    const stored = diary.entries.find((entry) => entry.id === id)!;
    expect(stored.rounds).toBeUndefined();
    expect(sessionTotals(diary.entries)).toEqual({ sessions: 1, rounds: 0, loaded: 0 });
  });

  it('removes a session', async () => {
    const diary = await log();
    const id = await diary.save(session);
    await diary.remove(id);
    expect(diary.entries).toEqual([]);
  });
});

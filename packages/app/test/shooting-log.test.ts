import { readFileSync } from 'node:fs';
import { importGrtLoad, type Load } from '@gordons-legacy/formats';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../src/state/indexed-db.ts';
import { EntryConflict } from '../src/state/entry-revision.ts';
import { loadRecord, measuredShotCount, ShootingLog, sessionTotals, sortSessions, type ShootingSession } from '../src/state/shooting-log.ts';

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

  it('snapshots a load for the batch record, with the simulation figures', async () => {
    const imported = importGrtLoad(
      readFileSync(new URL('../../formats/test/fixtures/cc0/loads/327_Federal_Magnum_by_dpeppe01_2022.12.12.grtload', import.meta.url), 'utf8'));
    if (!imported.ok) throw new Error('fixture');
    const load: Load = imported.value;
    const record = loadRecord(load, {
      engine: 'grt-traditional', maxPressure: 4200e5, maxPressureTravel: 0.04, muzzleVelocity: 850,
      muzzlePressure: 500e5, barrelTime: 0.0012, burntFractionAtMuzzle: 0.99, muzzleEnergy: 2800,
      caseFill: 0.9, efficiency: 0.5, recoil: { energy: 100, momentum: 10 },
    } as unknown as Parameters<typeof loadRecord>[1]);
    expect(record.cartridge).toBe(load.cartridge.name);
    expect(record.chargeMass).toBe(load.charge.mass);
    expect(record.chargeTemperature).toBe(load.charge.temperature);
    expect(record.projectile).toBe(load.projectile.name);
    expect(record.projectileMass).toBe(load.projectile.mass);
    expect(record.overallLength).toBe(load.cartridge.overallLength);
    expect(record.caseCapacity).toBe(load.cartridge.caseCapacity);
    expect(record.barrelName).toBe(load.barrel.name);
    expect(record.barrelLength).toBe(load.barrel.length);
    expect(record.maxPressure).toBe(load.cartridge.maxPressure);
    expect(record.simulatedMuzzleVelocity).toBe(850);
    expect(record.simulatedPeakPressure).toBe(4200e5);
    expect(record.engine).toBe('grt-traditional');
    expect(loadRecord(load).simulatedMuzzleVelocity).toBeUndefined();
  });

  it('keeps a batch record on reload and drops a damaged one', async () => {
    const diary = await log();
    const record = {
      cartridge: '6.5 Creedmoor', powderMaker: 'Lovex', powderProduct: 'S070-02',
      chargeMass: 0.002947, chargeTemperature: 288.15, projectile: 'Barnes, TTSX 120',
      projectileMaker: 'Barnes', projectileProduct: 'TTSX', projectileMass: 0.0077758692,
      projectileDiameter: 0.00671, overallLength: 0.086, caseLength: 0.05, caseCapacity: 3.486e-6,
      barrelName: 'Tikka T3X Ace Game', barrelLength: 0.6096, maxPressure: 4350e5,
    };
    const id = await diary.save({ ...session, loaded: 50, record });
    await diary.refresh();
    expect(diary.entries.find((entry) => entry.id === id)!.record).toEqual(record);
    const damaged = await diary.save({ ...session, date: '2026-12-20', record: { ...record, chargeMass: -1 } as never });
    await diary.refresh();
    expect(diary.entries.find((entry) => entry.id === damaged)!.record).toBeUndefined();
    expect(diary.entries).toHaveLength(2);
  });
});

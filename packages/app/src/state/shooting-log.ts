import type { Load, MeasurementSeries } from '@gordons-legacy/formats';
import type { Simulation } from '@gordons-legacy/engine';
import type { RecordStore } from './indexed-db.ts';
import { EntryConflict, isRevision, newRevision } from './entry-revision.ts';
import { storedReading } from './stored-reading.ts';
import { newUuid } from './uuid.ts';

/**
 * The shooting diary: one entry per range session, against the loads in the library. A session is a
 * fact about a day at the range — which load, in which gun, how many rounds — not a simulation, so it
 * lives apart from the load documents and from the chronograph measurements attached to them. It lives
 * on the server archive (store `sessions`, `remote-storage.ts`), like loads and guns.
 */

export interface ShootingSession {
  id: string;
  /** The day the session took place, ISO date `YYYY-MM-DD`. */
  date: string;
  /** The library entry the load was chosen from, when it was. Absent: recorded by title only. */
  loadId?: string;
  /** The load's title as recorded; kept even if the library entry is later removed or renamed. */
  loadTitle: string;
  /** The gun's name as recorded, or free text when the gun is not in the library. */
  firearm: string;
  /** Rounds fired in the session, when recorded. */
  rounds?: number;
  /** Cartridges of this load prepared (loaded) for the session, when recorded. */
  loaded?: number;
  /** Chronograph measurements taken for this load in the session, in the load's own format. */
  measurements?: MeasurementSeries[];
  /**
   * The load as it was when the batch was recorded, in SI: a snapshot, so the record keeps every
   * figure even if the library load is edited later. Written by the batch window (app-shell.ts);
   * sessions added by hand have none.
   */
  record?: LoadRecord;
  /** Free-text note: range, conditions, results. */
  note: string;
  /** When the entry was last saved, ISO 8601. */
  updatedAt: string;
  /** Made anew at every write; an edit replaces the entry only at the revision it opened (entry-revision.ts). */
  revision?: string;
}

/**
 * A load frozen at the moment a batch of it was made: the components, the geometry and the
 * simulation that went with them. All quantities in SI base units, as in the load itself.
 */
export interface LoadRecord {
  /** The cartridge's name. */
  cartridge: string;
  powderMaker: string;
  powderProduct: string;
  /** Powder mass, kg. */
  chargeMass: number;
  /** Powder temperature at firing, K. */
  chargeTemperature: number;
  /** The projectile's name as in the load. */
  projectile: string;
  projectileMaker: string;
  projectileProduct: string;
  /** Projectile mass, kg. */
  projectileMass: number;
  /** Projectile diameter, m. */
  projectileDiameter: number;
  /** Cartridge overall length, m. */
  overallLength: number;
  /** Case length, m. */
  caseLength: number;
  /** Case water capacity, m³. */
  caseCapacity: number;
  /** The gun's name as in the load's barrel. */
  barrelName: string;
  /** Barrel length, m. */
  barrelLength: number;
  /** Rifling twist, m per turn, when given. */
  twistLength?: number;
  /** Gun mass, kg, when given. */
  gunMass?: number;
  /** The cartridge standard's maximum pressure, Pa. */
  maxPressure: number;
  /** Simulated muzzle velocity, m/s, when the simulation succeeded. */
  simulatedMuzzleVelocity?: number;
  /** Simulated peak pressure, Pa, when the simulation succeeded. */
  simulatedPeakPressure?: number;
  /** The engine that produced the simulated figures. */
  engine?: string;
}

/** The snapshot of a load for a diary record, with the simulation's figures when there are any. */
export function loadRecord(load: Load, simulation?: Simulation): LoadRecord {
  return {
    cartridge: load.cartridge.name,
    powderMaker: load.propellant.maker,
    powderProduct: load.propellant.product,
    chargeMass: load.charge.mass,
    chargeTemperature: load.charge.temperature,
    projectile: load.projectile.name,
    projectileMaker: load.projectile.maker,
    projectileProduct: load.projectile.product,
    projectileMass: load.projectile.mass,
    projectileDiameter: load.projectile.diameter,
    overallLength: load.cartridge.overallLength,
    caseLength: load.cartridge.caseLength,
    caseCapacity: load.cartridge.caseCapacity,
    barrelName: load.barrel.name,
    barrelLength: load.barrel.length,
    ...(load.barrel.twistLength === undefined ? {} : { twistLength: load.barrel.twistLength }),
    ...(load.barrel.gunMass === undefined ? {} : { gunMass: load.barrel.gunMass }),
    maxPressure: load.cartridge.maxPressure,
    ...(simulation === undefined ? {} : {
      simulatedMuzzleVelocity: simulation.muzzleVelocity,
      simulatedPeakPressure: simulation.maxPressure,
      engine: simulation.engine,
    }),
  };
}

export type ShootingLogStorage = RecordStore<ShootingSession>;

export class ShootingLog {
  entries: ShootingSession[] = [];
  /** Settles once the stored sessions are first read. */
  readonly ready: Promise<void>;
  /** Resolves once the sessions are read, reading them again if the first reading failed. */
  readonly whenRead: () => Promise<void>;
  private readonly storage: ShootingLogStorage;
  private readonly listeners = new Set<() => void>();
  private readonly now: () => Date;

  constructor(storage: ShootingLogStorage, now: () => Date = () => new Date()) {
    this.storage = storage;
    this.now = now;
    const reading = storedReading(() => storage.list().then((entries) => {
      this.entries = entries.flatMap(checked);
      this.changed();
    }));
    this.ready = reading.first;
    this.whenRead = reading.settled;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Saves a session, new when it has no id yet; returns its id. An entry with an id is an edit of the
   * revision it carries: another tab's newer entry is not overwritten, and the log is read again so
   * that the next try starts from it (`EntryConflict`).
   */
  async save(session: Omit<ShootingSession, 'id' | 'updatedAt'> & { id?: string }): Promise<string> {
    await this.whenRead();
    const entry: ShootingSession = { ...session, id: session.id ?? newUuid(), updatedAt: this.now().toISOString(), revision: newRevision() };
    if (session.id === undefined) await this.storage.put(entry);
    else if (!(await this.storage.putIf(entry, (stored) => isRevision(stored, session.revision)))) await this.conflict(session.loadTitle);
    this.entries = [...this.entries.filter((candidate) => candidate.id !== entry.id), entry];
    this.changed();
    return entry.id;
  }

  async remove(id: string): Promise<void> {
    await this.whenRead();
    await this.storage.remove(id);
    this.entries = this.entries.filter((entry) => entry.id !== id);
    this.changed();
  }

  /** Reads the stored sessions again, as `Inventory.refresh` does. */
  async refresh(): Promise<void> {
    await this.whenRead();
    this.entries = (await this.storage.list()).flatMap(checked);
    this.changed();
  }

  /** Reads the log again, so that the next try starts from what is stored, and refuses the write. */
  private async conflict(loadTitle: string): Promise<never> {
    await this.refresh();
    throw new EntryConflict(loadTitle);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}

/** The sessions newest first: by day, then by last save for two sessions on one day. */
export function sortSessions(sessions: readonly ShootingSession[]): ShootingSession[] {
  return [...sessions].sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
}

/** How many sessions, and how many rounds fired and cartridges loaded in total, for the summary. */
export function sessionTotals(sessions: readonly ShootingSession[]): { sessions: number; rounds: number; loaded: number } {
  return {
    sessions: sessions.length,
    rounds: sessions.reduce((sum, session) => sum + (session.rounds ?? 0), 0),
    loaded: sessions.reduce((sum, session) => sum + (session.loaded ?? 0), 0),
  };
}

/** How many shots the session's measurements hold. */
export function measuredShotCount(session: ShootingSession): number {
  return (session.measurements ?? []).reduce(
    (sum, series) => sum + series.charges.reduce((chargeSum, charge) => chargeSum + charge.shots.length, 0), 0);
}

/** A stored session, or nothing: an entry written by an older version or damaged on disk is checked. */
function checked(entry: ShootingSession): ShootingSession[] {
  if (typeof entry !== 'object' || entry === null || typeof entry.id !== 'string' || entry.id === '') return [];
  if (!isIsoDate(entry.date) || typeof entry.loadTitle !== 'string' || entry.loadTitle === '') return [];
  if (typeof entry.firearm !== 'string') return [];
  const rounds = typeof entry.rounds === 'number' && Number.isFinite(entry.rounds) && entry.rounds >= 0
    ? { rounds: Math.floor(entry.rounds) } : {};
  const loadId = typeof entry.loadId === 'string' && entry.loadId !== '' ? { loadId: entry.loadId } : {};
  const loaded = typeof entry.loaded === 'number' && Number.isFinite(entry.loaded) && entry.loaded >= 0
    ? { loaded: Math.floor(entry.loaded) } : {};
  const measurements = checkedMeasurements(entry.measurements);
  const record = checkedLoadRecord(entry.record);
  const updatedAt = typeof entry.updatedAt === 'string' && entry.updatedAt !== '' ? entry.updatedAt : new Date(0).toISOString();
  const revision = typeof entry.revision === 'string' ? { revision: entry.revision } : {};
  return [{
    id: entry.id, date: entry.date, ...loadId, loadTitle: entry.loadTitle,
    firearm: entry.firearm, ...rounds, ...loaded,
    ...(measurements === undefined ? {} : { measurements }),
    ...(record === undefined ? {} : { record }),
    note: typeof entry.note === 'string' ? entry.note : '',
    updatedAt, ...revision,
  }];
}

/** Stored measurement series, or undefined when none is usable: a damaged series is dropped, not kept. */
function checkedMeasurements(value: unknown): MeasurementSeries[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const series = value.flatMap((entry): MeasurementSeries[] => {
    if (typeof entry !== 'object' || entry === null || typeof (entry as MeasurementSeries).title !== 'string' || !Array.isArray((entry as MeasurementSeries).charges)) return [];
    const charges = (entry as MeasurementSeries).charges.flatMap((charge): MeasurementSeries['charges'] => {
      if (typeof charge !== 'object' || charge === null || !Number.isFinite(charge.chargeMass) || charge.chargeMass < 0 || !Array.isArray(charge.shots)) return [];
      const shots = charge.shots.flatMap((shot) => {
        if (typeof shot !== 'object' || shot === null || !Number.isFinite(shot.velocity) || shot.velocity < 0) return [];
        return [{ velocity: shot.velocity, ...(typeof shot.pressure === 'number' && Number.isFinite(shot.pressure) && shot.pressure >= 0 ? { pressure: shot.pressure } : {}), label: typeof shot.label === 'string' ? shot.label : '', note: typeof shot.note === 'string' ? shot.note : '' }];
      });
      if (shots.length === 0) return [];
      return [{ label: typeof charge.label === 'string' ? charge.label : '', note: typeof charge.note === 'string' ? charge.note : '', chargeMass: charge.chargeMass, showInReport: charge.showInReport === true, shots }];
    });
    return charges.length === 0 ? [] : [{ title: (entry as MeasurementSeries).title, showInReport: (entry as MeasurementSeries).showInReport === true, charges }];
  });
  return series.length === 0 ? undefined : series;
}

/** A stored load snapshot, or undefined when damaged: a record without its core figures is dropped. */
function checkedLoadRecord(value: unknown): LoadRecord | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as LoadRecord;
  const finite = (number: unknown): number | undefined =>
    typeof number === 'number' && Number.isFinite(number) && number >= 0 ? number : undefined;
  const chargeMass = finite(record.chargeMass);
  const chargeTemperature = finite(record.chargeTemperature);
  const projectileMass = finite(record.projectileMass);
  const projectileDiameter = finite(record.projectileDiameter);
  const overallLength = finite(record.overallLength);
  const caseLength = finite(record.caseLength);
  const caseCapacity = finite(record.caseCapacity);
  const barrelLength = finite(record.barrelLength);
  const maxPressure = finite(record.maxPressure);
  if (typeof record.cartridge !== 'string' || record.cartridge === '' || typeof record.projectile !== 'string'
    || chargeMass === undefined || chargeTemperature === undefined || projectileMass === undefined
    || projectileDiameter === undefined || overallLength === undefined || caseLength === undefined
    || caseCapacity === undefined || barrelLength === undefined || maxPressure === undefined) return undefined;
  const twistLength = finite(record.twistLength);
  const gunMass = finite(record.gunMass);
  const simulatedMuzzleVelocity = finite(record.simulatedMuzzleVelocity);
  const simulatedPeakPressure = finite(record.simulatedPeakPressure);
  return {
    cartridge: record.cartridge,
    powderMaker: typeof record.powderMaker === 'string' ? record.powderMaker : '',
    powderProduct: typeof record.powderProduct === 'string' ? record.powderProduct : '',
    chargeMass, chargeTemperature,
    projectile: record.projectile,
    projectileMaker: typeof record.projectileMaker === 'string' ? record.projectileMaker : '',
    projectileProduct: typeof record.projectileProduct === 'string' ? record.projectileProduct : '',
    projectileMass, projectileDiameter, overallLength, caseLength, caseCapacity,
    barrelName: typeof record.barrelName === 'string' ? record.barrelName : '',
    barrelLength,
    ...(twistLength === undefined ? {} : { twistLength }),
    ...(gunMass === undefined ? {} : { gunMass }),
    maxPressure,
    ...(simulatedMuzzleVelocity === undefined ? {} : { simulatedMuzzleVelocity }),
    ...(simulatedPeakPressure === undefined ? {} : { simulatedPeakPressure }),
    ...(typeof record.engine === 'string' && record.engine !== '' ? { engine: record.engine } : {}),
  };
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

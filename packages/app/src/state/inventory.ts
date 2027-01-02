import { PRIMER_TYPES, type Load, type PrimerType } from '@gordons-legacy/formats';

export { PRIMER_TYPES, type PrimerType };
import type { RecordStore } from './indexed-db.ts';
import { EntryConflict, isRevision, newRevision } from './entry-revision.ts';
import { storedReading } from './stored-reading.ts';
import { newUuid } from './uuid.ts';

/**
 * The reloader's stock (issues #10 and #21): powders, primers, projectiles and cases, each with the
 * quantity on the shelf and the level under which it should be bought again. Recording a batch of a load
 * takes what the batch used off the shelf. It lives on the server archive (store `inventory`,
 * `remote-storage.ts`), like loads and guns, and goes into the same backup file.
 */

export type StockKind = 'powder' | 'primer' | 'projectile' | 'case';

export const STOCK_KINDS: readonly StockKind[] = ['powder', 'primer', 'projectile', 'case'];

/** One thing on the shelf. */
export interface StockItem {
  id: string;
  kind: StockKind;
  /** As the user names it; a powder or projectile named like a load's is matched to it. */
  name: string;
  /** Powder: kg. Primers, projectiles and cases: a count. */
  quantity: number;
  /** Same unit as the quantity: at or below it, the item is listed as low. Absent: never. */
  lowStock?: number;
  /** Primers only: the pocket size and strength the primer fits. Absent: not recorded. */
  primerType?: PrimerType;
  /** Primers only: the primer model this stock is, by maker and product (state/primer-catalog.ts). Absent: matched by type only. */
  primerModel?: { maker: string; product: string };
  /** Powders only: the powder model this stock is, by maker and product, so a recommendation can match it exactly. Absent: matched by name only. */
  powderModel?: { maker: string; product: string };
  /** Projectiles only: the projectile model this stock is, by maker and product, so a batch matches it even when its shelf name differs. Absent: matched by name only. */
  projectileModel?: { maker: string; product: string };
  /** The lot on the container, as printed. Absent: not recorded. */
  lot?: string;
  /** When the entry was last saved, ISO 8601. */
  updatedAt: string;
  /** Made anew at every write; an edit or a batch changes the item only at the revision it read (entry-revision.ts). */
  revision?: string;
}

export type InventoryStorage = RecordStore<StockItem>;

/** One thing a batch used: the item and how much of it, in the item's unit. */
export interface Use {
  id: string;
  amount: number;
}

export class Inventory {
  entries: StockItem[] = [];
  /** Settles once the stored items are first read. */
  readonly ready: Promise<void>;
  /**
   * Resolves once the items are read, reading them again if the first reading failed. Every write waits
   * for it: a write made before the first reading returned (a backup restored at startup) was then
   * replaced in `entries` by that reading's older list, and vanished from the view and the next backup (#32).
   */
  readonly whenRead: () => Promise<void>;
  private readonly storage: InventoryStorage;
  private readonly listeners = new Set<() => void>();
  private readonly now: () => Date;

  constructor(storage: InventoryStorage, now: () => Date = () => new Date()) {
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
   * Saves an item, new when it has no id yet; returns its id. An item with an id is an edit of the
   * revision it carries: another tab's newer count is not overwritten, and the shelf is read again so
   * that the next try starts from it (`EntryConflict`, #32).
   */
  async save(item: Omit<StockItem, 'id' | 'updatedAt'> & { id?: string }): Promise<string> {
    await this.whenRead();
    const entry: StockItem = { ...item, id: item.id ?? newUuid(), updatedAt: this.now().toISOString(), revision: newRevision() };
    if (item.id === undefined) await this.storage.put(entry);
    else if (!(await this.storage.putIf(entry, (stored) => isRevision(stored, item.revision)))) await this.conflict(item.name);
    this.entries = [...this.entries.filter((candidate) => candidate.id !== entry.id), entry];
    this.changed();
    return entry.id;
  }

  /**
   * Takes an item from another device (sync/), keeping its id and date: it replaces the stored item of
   * the same id only when it is newer than that one, compared in the write's own transaction (as
   * `Library.receive`). Returns whether it was taken.
   */
  async receive(item: StockItem): Promise<boolean> {
    await this.whenRead();
    const [checkedItem] = checked(item);
    // Dates are compared as instants, and one that isn't a date is refused (library.ts, `receive`).
    const time = checkedItem ? Date.parse(checkedItem.updatedAt) : Number.NaN;
    if (!checkedItem || !Number.isFinite(time) || !(typeof item.updatedAt === 'string' && Number.isFinite(Date.parse(item.updatedAt)))) return false;
    const received: StockItem = { ...checkedItem, revision: newRevision() };
    const older = (stored: unknown) => {
      const date = (stored as { updatedAt?: unknown } | undefined)?.updatedAt;
      return !(typeof date === 'string' && Date.parse(date) >= time);
    };
    if (!(await this.storage.putIf(received, older))) return false;
    this.entries = [...this.entries.filter((entry) => entry.id !== received.id), received];
    this.changed();
    return true;
  }

  async remove(id: string): Promise<void> {
    await this.whenRead();
    await this.storage.remove(id);
    this.entries = this.entries.filter((entry) => entry.id !== id);
    this.changed();
  }

  /**
   * Takes a batch's uses off the shelf. A quantity never goes below zero: a shelf that held less than the
   * batch used was miscounted, and zero is the truth that remains. Each count is taken from the revision
   * this tab read: a batch recorded meanwhile in another tab is not counted away (`EntryConflict`, #32).
   */
  async use(uses: readonly Use[]): Promise<void> {
    await this.whenRead();
    const updatedAt = this.now().toISOString();
    // Two uses of one item are one use of their sum: each written alone would undo the other.
    const totals = new Map<string, number>();
    for (const { id, amount } of uses) if (amount > 0) totals.set(id, (totals.get(id) ?? 0) + amount);
    const read = new Map<string, StockItem>();
    const changed = [...totals].flatMap(([id, amount]) => {
      const item = this.entries.find((entry) => entry.id === id);
      if (!item) return [];
      read.set(id, item);
      return [{ ...item, quantity: Math.max(0, item.quantity - amount), updatedAt, revision: newRevision() }];
    });
    if (changed.length === 0) return;
    // All at once or not at all: a batch half taken off the shelf would be taken off again on a retry.
    const unchanged = (stored: unknown, item: StockItem) => isRevision(stored, read.get(item.id)?.revision);
    if (!(await this.storage.putAllIf(changed, unchanged))) await this.conflict(changed.map((item) => item.name).join(', '));
    this.entries = this.entries.map((entry) => changed.find((item) => item.id === entry.id) ?? entry);
    this.changed();
  }

  /** Reads the stored items again, as `Library.refresh` does. */
  async refresh(): Promise<void> {
    await this.whenRead();
    this.entries = (await this.storage.list()).flatMap(checked);
    this.changed();
  }

  /** Reads the shelf again, so that the next try starts from what is stored, and refuses the write. */
  private async conflict(name: string): Promise<never> {
    await this.refresh();
    throw new EntryConflict(name);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}

/** The items at or below their low-stock level. */
export function lowStock(items: readonly StockItem[]): StockItem[] {
  return items.filter((item) => item.lowStock !== undefined && item.quantity <= item.lowStock);
}

/** How much of one kind is on the shelf: how many items, and their quantities summed (kg for powder, a count for the rest). */
export interface StockKindTotal {
  kind: StockKind;
  items: number;
  total: number;
}

/** The warehouse's totals, one per kind in `STOCK_KINDS` order, for the summary above the list. */
export function stockTotals(items: readonly StockItem[]): StockKindTotal[] {
  return STOCK_KINDS.map((kind) => {
    const ofKind = items.filter((item) => item.kind === kind);
    return { kind, items: ofKind.length, total: ofKind.reduce((sum, item) => sum + item.quantity, 0) };
  });
}

/** The warehouse's kind filter: every kind, or one of them. */
export type StockKindFilter = 'all' | StockKind;

/**
 * The items the warehouse shows: of the chosen kind, and containing every word of the
 * search in the name, the lot, or a powder's maker and product.
 */
export function filterStock(items: readonly StockItem[], text: string, kind: StockKindFilter): StockItem[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((item) => (kind === 'all' || item.kind === kind)
    && words.every((word) => [item.name, item.lot ?? '', item.powderModel?.maker ?? '', item.powderModel?.product ?? '',
      item.primerModel?.maker ?? '', item.primerModel?.product ?? '',
      item.projectileModel?.maker ?? '', item.projectileModel?.product ?? '']
      .join(' ').toLowerCase().includes(word)));
}

/**
 * Items in category order (`STOCK_KINDS`: powder, primer, projectile, case), by name within a
 * kind. A batch records what a load uses category by category, so the list is shown that way
 * whatever order the items were added to the shelf in. The input order is left untouched.
 */
export function itemsInKindOrder(items: readonly StockItem[]): StockItem[] {
  return [...items].sort((a, b) =>
    STOCK_KINDS.indexOf(a.kind) - STOCK_KINDS.indexOf(b.kind)
    || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
}

/** Lower case, letters and digits only, to match `Hodgdon H4350` with `hodgdon h-4350`. */
function key(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * What a batch of `rounds` of a load uses, as far as the shelf's names tell: the powder named like the
 * load's (rounds × charge), the projectile named like the load's (one a round) and, when the load
 * records one, its primer (one a round). A load says nothing of its case, so cases are left to the
 * person recording the batch.
 */
export function batchUses(load: Load, rounds: number, items: readonly StockItem[]): Use[] {
  const powder = key(`${load.propellant.maker} ${load.propellant.product}`);
  const projectile = key(load.projectile.name);
  const uses: Use[] = [];
  // The powder is the one named like the load's, or the one whose maker and product say so,
  // even when its shelf name is written differently.
  const powderItem = items.find((item) => item.kind === 'powder'
    && (key(item.name) === powder || (item.powderModel !== undefined && key(`${item.powderModel.maker} ${item.powderModel.product}`) === powder)));
  if (powderItem) uses.push({ id: powderItem.id, amount: rounds * load.charge.mass });
  const projectileModel = key(`${load.projectile.maker} ${load.projectile.product}`);
  const projectileItem = items.find((item) => item.kind === 'projectile'
    && (key(item.name) === projectile
      || (projectileModel !== '' && item.projectileModel !== undefined && key(`${item.projectileModel.maker} ${item.projectileModel.product}`) === projectileModel)));
  if (projectileItem) uses.push({ id: projectileItem.id, amount: rounds });
  if (load.primer) {
    const primer = key(`${load.primer.maker} ${load.primer.product}`);
    const primerItem = items.find((item) => item.kind === 'primer'
      && (key(item.name) === primer
        || (item.primerModel !== undefined && key(`${item.primerModel.maker} ${item.primerModel.product}`) === primer)));
    if (primerItem) uses.push({ id: primerItem.id, amount: rounds });
  }
  return uses;
}

/** A stored item, or nothing: an entry written by an older version or damaged on disk is checked (#32). */
function checked(entry: StockItem): StockItem[] {
  if (typeof entry !== 'object' || entry === null || typeof entry.id !== 'string' || entry.id === '') return [];
  const kind = STOCK_KINDS.includes(entry.kind) ? entry.kind : undefined;
  if (kind === undefined || typeof entry.name !== 'string' || !Number.isFinite(entry.quantity)) return [];
  const lowStock = typeof entry.lowStock === 'number' && Number.isFinite(entry.lowStock) ? entry.lowStock : undefined;
  // Details belong to one kind each: a primer type on a powder, or a powder model on a primer, is
  // dropped rather than carried, so a recommendation never reads a kind's detail as another's.
  const primerType = kind === 'primer' && PRIMER_TYPES.includes(entry.primerType as PrimerType) ? (entry.primerType as PrimerType) : undefined;
  const primerModel =
    kind === 'primer' && typeof entry.primerModel === 'object' && entry.primerModel !== null &&
    typeof entry.primerModel.maker === 'string' && entry.primerModel.maker !== '' &&
    typeof entry.primerModel.product === 'string' && entry.primerModel.product !== ''
      ? { maker: entry.primerModel.maker, product: entry.primerModel.product }
      : undefined;
  const powderModel =
    kind === 'powder' && typeof entry.powderModel === 'object' && entry.powderModel !== null &&
    typeof entry.powderModel.maker === 'string' && entry.powderModel.maker !== '' &&
    typeof entry.powderModel.product === 'string' && entry.powderModel.product !== ''
      ? { maker: entry.powderModel.maker, product: entry.powderModel.product }
      : undefined;
  const projectileModel =
    kind === 'projectile' && typeof entry.projectileModel === 'object' && entry.projectileModel !== null &&
    typeof entry.projectileModel.maker === 'string' && entry.projectileModel.maker !== '' &&
    typeof entry.projectileModel.product === 'string' && entry.projectileModel.product !== ''
      ? { maker: entry.projectileModel.maker, product: entry.projectileModel.product }
      : undefined;
  const lot = typeof entry.lot === 'string' && entry.lot !== '' ? entry.lot : undefined;
  const updatedAt = typeof entry.updatedAt === 'string' && entry.updatedAt !== '' ? entry.updatedAt : new Date(0).toISOString();
  const revision = typeof entry.revision === 'string' ? { revision: entry.revision } : {};
  return [{
    id: entry.id, kind, name: entry.name, quantity: Math.max(0, entry.quantity),
    ...(lowStock === undefined ? {} : { lowStock }),
    ...(primerType === undefined ? {} : { primerType }),
    ...(primerModel === undefined ? {} : { primerModel }),
    ...(powderModel === undefined ? {} : { powderModel }),
    ...(projectileModel === undefined ? {} : { projectileModel }),
    ...(lot === undefined ? {} : { lot }),
    updatedAt, ...revision,
  }];
}

/** A stored item as the backup carries it: everything but the store's own id. */
export function checkStockItem(value: unknown): Omit<StockItem, 'id' | 'updatedAt'> | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const [item] = checked({ ...(value as StockItem), id: 'backup' });
  if (!item) return undefined;
  const { id: _id, updatedAt: _updatedAt, revision: _revision, ...rest } = item;
  return rest;
}

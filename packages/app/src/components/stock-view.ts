import { html, LitElement, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import { icon } from '../icons/icons.ts';
import { filterStock, lowStock, PRIMER_TYPES, STOCK_KINDS, stockTotals, type PrimerType, type StockItem, type StockKind, type StockKindFilter } from '../state/inventory.ts';
import { displayUnit, formatEditable, parseNumber } from '../units/units.ts';
import type { UiContext } from './context.ts';
import './stock-item-dialog.ts';

/**
 * `<gl-stock-view>`: the stock on the shelf (issues #10, #21), in the library view below the guns. Every
 * cell is edited in place and saved when it is left, and the guided form (stock-item-dialog.ts) adds
 * or fully edits an item in one go. Rows are keyed by item, so that a row moving in the
 * order after a rename keeps its own inputs, focus included. Inputs show the stored value live: an edit
 * refused (another tab changed the item first) goes back to what is stored, not the text typed (#32). Fires `save-stock` with an item (no `id` for a new
 * one) and `remove-stock` with an id; the shell keeps the stock.
 */
export class StockView extends LitElement {
  static override properties = {
    items: { attribute: false },
    context: { attribute: false },
    powderModels: { attribute: false },
    projectileModels: { attribute: false },
    filter: { state: true },
    kindFilter: { state: true },
    addKind: { state: true },
    editing: { state: true },
  };

  declare items: StockItem[];
  declare context: UiContext;
  /** Powder models of the component catalogue, offered as suggestions for a powder's maker and product. */
  declare powderModels: readonly { maker: string; product: string }[];
  /** Projectiles of the component catalogue, searched when a projectile is stocked. */
  declare projectileModels: readonly { name: string; maker: string; product: string }[];
  /** Words every shown item must contain, in its name, lot, or powder model. */
  declare filter: string;
  /** The kind shown, or every kind. */
  declare kindFilter: StockKindFilter;
  /** The kind the "Add an item" button creates. */
  declare addKind: StockKind;
  /** The item in the guided add/edit form (stock-item-dialog.ts), or none; a new one has no `id` yet. */
  declare editing: (StockItem | Omit<StockItem, 'id'>) | undefined;

  constructor() {
    super();
    this.items = [];
    this.powderModels = [];
    this.projectileModels = [];
    this.filter = '';
    this.kindFilter = 'all';
    this.addKind = 'powder';
    this.editing = undefined;
  }

  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  protected override render() {
    const { t } = this.context;
    const low = lowStock(this.items);
    const sorted = filterStock(this.items, this.filter, this.kindFilter)
      .sort((a, b) => STOCK_KINDS.indexOf(a.kind) - STOCK_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    const makers = [...new Set(this.powderModels.map((model) => model.maker))];
    const products = [...new Set(this.powderModels.map((model) => model.product))];
    return html`
      <section class="stock">
        <header class="library-head">
          <h2>${icon('propellant')} ${t('stock.title')}</h2>
          <span class="spacer"></span>
          <label class="stock-add-kind">
            <select aria-label=${t('stock.kind')} @change=${(event: Event) => (this.addKind = (event.target as HTMLSelectElement).value as StockKind)}>
              ${STOCK_KINDS.map((kind) => html`<option value=${kind} ?selected=${kind === this.addKind}>${t(`stock.kind.${kind}`)}</option>`)}
            </select>
          </label>
          <button @click=${() => (this.editing = { kind: this.addKind, name: '', quantity: 0, updatedAt: '' })}>${icon('add')} ${t('stock.add')}</button>
        </header>
        <p class="note">${t('stock.help')}</p>
        <div class="stock-controls">
          <input
            type="search"
            class="stock-filter"
            placeholder=${t('stock.filter')}
            aria-label=${t('stock.filter')}
            .value=${this.filter}
            @input=${(event: Event) => (this.filter = (event.target as HTMLInputElement).value)}
          />
          <select aria-label=${t('stock.kind')} @change=${(event: Event) => (this.kindFilter = (event.target as HTMLSelectElement).value as StockKindFilter)}>
            <option value="all" ?selected=${this.kindFilter === 'all'}>${t('stock.allKinds')} (${this.items.length})</option>
            ${STOCK_KINDS.map((kind) => html`<option value=${kind} ?selected=${kind === this.kindFilter}>${t(`stock.kind.${kind}`)} (${this.items.filter((item) => item.kind === kind).length})</option>`)}
          </select>
        </div>
        <div class="stock-summary" role="status">
          <span class="stock-summary-title">${t('stock.summary')}</span>
          <span>${t('stock.summaryItems', { count: String(this.items.length) })}</span>
          ${stockTotals(this.items).map(({ kind, items: count, total }) => html`<span>${t(`stock.kind.${kind}`)}: ${t('stock.summaryItems', { count: String(count) })} · ${this.totalShown(kind, total)}</span>`)}
          <span class="stock-summary-low">${t('stock.summaryLow', { count: String(low.length) })}</span>
        </div>
        ${low.length > 0 ? html`<p class="warning" role="status">${t('stock.low', { names: low.map((item) => item.name || t(`stock.kind.${item.kind}`)).join(', ') })}</p>` : nothing}
        ${sorted.length === 0
          ? html`<p class="empty-message">${t(this.items.length === 0 ? 'stock.empty' : 'stock.noMatch')}</p>`
          : html`<div class="table-scroll"><table class="data-table stock-table">
              <thead><tr>
                <th>${t('stock.kind')}</th><th>${t('field.name')}</th><th class="number">${t('stock.quantity')}</th>
                <th class="number">${t('stock.lowLevel')}</th><td></td>
              </tr></thead>
              <tbody>${repeat(sorted, (item) => item.id, (item) => html`${this.renderRow(item, low.includes(item))}${this.renderDetail(item)}`)}</tbody>
            </table></div>`}
        <datalist id="stock-powder-makers">${makers.map((maker) => html`<option value=${maker}></option>`)}</datalist>
        <datalist id="stock-powder-products">${products.map((product) => html`<option value=${product}></option>`)}</datalist>
        <datalist id="stock-projectile-makers">${[...new Set(this.projectileModels.map((model) => model.maker))].map((maker) => html`<option value=${maker}></option>`)}</datalist>
        <datalist id="stock-projectile-products">${[...new Set(this.projectileModels.map((model) => model.product))].map((product) => html`<option value=${product}></option>`)}</datalist>
        <gl-stock-item-dialog .open=${this.editing !== undefined} .draft=${this.editing} .powderModels=${this.powderModels} .projectileModels=${this.projectileModels} .context=${this.context}
          @close=${() => (this.editing = undefined)}></gl-stock-item-dialog>
      </section>
    `;
  }

  private renderRow(item: StockItem, isLow: boolean) {
    const { t } = this.context;
    const name = item.name || t(`stock.kind.${item.kind}`);
    return html`<tr class=${isLow ? 'low' : ''}>
      <td>
        <select aria-label=${t('stock.kind')} @change=${(event: Event) => this.fire('save-stock', { ...item, kind: (event.target as HTMLSelectElement).value as StockKind })}>
          ${STOCK_KINDS.map((kind) => html`<option value=${kind} ?selected=${kind === item.kind}>${t(`stock.kind.${kind}`)}</option>`)}
        </select>
      </td>
      <td>
        <input type="text" aria-label=${t('field.name')} .value=${live(item.name)}
          @change=${(event: Event) => this.fire('save-stock', { ...item, name: (event.target as HTMLInputElement).value.trim() })} />
      </td>
      <td class="number">${this.amountInput(item, 'quantity')}</td>
      <td class="number">${this.amountInput(item, 'lowStock')}</td>
      <td class="row-actions">
        <button aria-label=${t('stock.edit', { name })} title=${t('stock.edit', { name })} @click=${() => (this.editing = item)}>
          ${icon('edit')}
        </button>
        <button class="remove" aria-label=${t('stock.remove', { name })} title=${t('stock.remove', { name })}
          @click=${() => { if (window.confirm(t('library.confirmRemove', { name }))) this.fire('remove-stock', item.id); }}>
          ${icon('close')}
        </button>
      </td>
    </tr>`;
  }

  /** Kind-specific details on a second row: a primer's type, a powder's or projectile's model, and any lot. */
  private renderDetail(item: StockItem) {
    const { t } = this.context;
    if (item.kind !== 'primer' && item.kind !== 'powder' && item.kind !== 'projectile') return nothing;
    return html`<tr class="stock-detail"><td colspan="5">
      ${item.kind === 'primer' ? html`<label>${t('stock.primerType')}
        <select aria-label=${t('stock.primerType')} @change=${(event: Event) => {
          const value = (event.target as HTMLSelectElement).value;
          const { primerType: _ignored, ...rest } = item;
          const next: StockItem = value === '' ? rest : { ...rest, primerType: value as PrimerType };
          this.fire('save-stock', next);
        }}>
          <option value="" ?selected=${item.primerType === undefined}>${t('stock.primerTypeUnknown')}</option>
          ${PRIMER_TYPES.map((type) => html`<option value=${type} ?selected=${type === item.primerType}>${t(`stock.primerType.${type}`)}</option>`)}
        </select></label>` : item.kind === 'projectile' ? html`
        <label>${t('stock.projectileMaker')}
          <input type="text" list="stock-projectile-makers" aria-label=${t('stock.projectileMaker')} .value=${live(item.projectileModel?.maker ?? '')}
            @change=${(event: Event) => this.fire('save-stock', { ...item, projectileModel: { maker: (event.target as HTMLInputElement).value.trim(), product: item.projectileModel?.product ?? '' } })} /></label>
        <label>${t('stock.projectileProduct')}
          <input type="text" list="stock-projectile-products" aria-label=${t('stock.projectileProduct')} .value=${live(item.projectileModel?.product ?? '')}
            @change=${(event: Event) => this.fire('save-stock', { ...item, projectileModel: { maker: item.projectileModel?.maker ?? '', product: (event.target as HTMLInputElement).value.trim() } })} /></label>` : html`
        <label>${t('stock.powderMaker')}
          <input type="text" list="stock-powder-makers" aria-label=${t('stock.powderMaker')} .value=${live(item.powderModel?.maker ?? '')}
            @change=${(event: Event) => this.fire('save-stock', { ...item, powderModel: { maker: (event.target as HTMLInputElement).value.trim(), product: item.powderModel?.product ?? '' } })} /></label>
        <label>${t('stock.powderProduct')}
          <input type="text" list="stock-powder-products" aria-label=${t('stock.powderProduct')} .value=${live(item.powderModel?.product ?? '')}
            @change=${(event: Event) => this.fire('save-stock', { ...item, powderModel: { maker: item.powderModel?.maker ?? '', product: (event.target as HTMLInputElement).value.trim() } })} /></label>`}
      <label>${t('stock.lot')}
        <input type="text" aria-label=${t('stock.lot')} .value=${live(item.lot ?? '')}
          @change=${(event: Event) => {
            const value = (event.target as HTMLInputElement).value.trim();
            const { lot: _ignoredLot, ...rest } = item;
            const next: StockItem = value === '' ? rest : { ...rest, lot: value };
            this.fire('save-stock', next);
          }} /></label>
    </td></tr>`;
  }

  /** A kind's total in the item's unit: powder by the chosen mass unit, the rest a count. */
  private totalShown(kind: StockKind, total: number): string {
    const unit = kind === 'powder' ? displayUnit('powderStock', this.context.units) : undefined;
    return unit ? `${formatEditable(unit.fromSi(total), unit.decimals)} ${unit.symbol}` : String(total);
  }

  /** A quantity in the item's unit: powder by the chosen mass unit, the rest a count. */
  private amountInput(item: StockItem, field: 'quantity' | 'lowStock') {
    const { t } = this.context;
    const unit = item.kind === 'powder' ? displayUnit('powderStock', this.context.units) : undefined;
    const value = item[field];
    const shown = value === undefined ? '' : unit ? formatEditable(unit.fromSi(value), unit.decimals) : String(value);
    return html`<input type="text" inputmode="decimal" class="amount" aria-label=${t(field === 'quantity' ? 'stock.quantity' : 'stock.lowLevel')} .value=${live(shown)}
      @change=${(event: Event) => {
        const input = event.target as HTMLInputElement;
        const text = input.value.trim();
        if (text === '' && field === 'lowStock') {
          const { lowStock: _lowStock, ...rest } = item;
          this.fire('save-stock', rest);
          return;
        }
        const typed = parseNumber(text);
        if (typed === undefined || typed < 0) {
          input.value = shown; // not a quantity: the stored one stays
          return;
        }
        this.fire('save-stock', { ...item, [field]: unit ? unit.toSi(typed) : Math.round(typed) });
      }} />${unit ? html` <span class="unit">${unit.symbol}</span>` : nothing}`;
  }

  private fire(type: 'save-stock' | 'remove-stock', detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true }));
  }
}

customElements.define('gl-stock-view', StockView);

import { html, LitElement, nothing } from 'lit';
import { PRIMER_TYPES, STOCK_KINDS, type PrimerType, type StockItem, type StockKind } from '../state/inventory.ts';
import { PRIMER_MODELS, primerModelFor } from '../state/primer-catalog.ts';
import { displayUnit, formatEditable, parseNumber } from '../units/units.ts';
import type { UiContext } from './context.ts';

/**
 * `<gl-stock-item-dialog>`: the guided addition (or full edit) of one warehouse item, in a single
 * form. The kind is chosen first and the fields follow it: a powder asks for maker and product
 * (suggested from the component catalogue) and a mass, a primer for its maker and product (from the
 * primer catalogue, which sets its type) or its type alone, a projectile like a powder for maker and
 * product (suggested from the component catalogue) and a count, picked from the catalogue by search so
 * name, maker and product are taken from the entry together, the rest for a count;
 * the lot and the buy-again level are common. Submits `save-stock` with the whole item — no `id`
 * for a new one, the stored `id` and `revision` for an edit — and closes. The shell keeps the stock.
 */
export class StockItemDialog extends LitElement {
  static override properties = {
    open: { attribute: false }, draft: { attribute: false }, powderModels: { attribute: false },
    projectileModels: { attribute: false }, context: { attribute: false },
    kind: { state: true }, invalid: { state: true }, projectileSearch: { state: true }, nameText: { state: true },
    projectileMaker: { state: true }, projectileProduct: { state: true },
  };

  declare open: boolean;
  /** The item being added (no `id`) or edited (stored `id` and `revision` carried). */
  declare draft: (StockItem | Omit<StockItem, 'id'>) | undefined;
  declare powderModels: readonly { maker: string; product: string }[];
  /** Projectiles of the component catalogue, searched when a projectile is stocked. */
  declare projectileModels: readonly { name: string; maker: string; product: string }[];
  declare context: UiContext;
  /** The kind the form shows; follows the draft when it opens, then the user's choice. */
  declare kind: StockKind;
  /** The name or a quantity was missing or not a number: the form stays open and says so. */
  declare invalid: boolean;
  /** Words filtering the projectile search, as typed. */
  declare projectileSearch: string;
  /** The name field's text, so picking a catalogue projectile survives re-renders. */
  declare nameText: string;
  /** The maker and product fields' text for a projectile, so picking a catalogue entry survives re-renders. */
  declare projectileMaker: string;
  declare projectileProduct: string;

  constructor() {
    super();
    this.open = false;
    this.draft = undefined;
    this.powderModels = [];
    this.projectileModels = [];
    this.kind = 'powder';
    this.invalid = false;
    this.projectileSearch = '';
    this.nameText = '';
    this.projectileMaker = '';
    this.projectileProduct = '';
  }

  protected override createRenderRoot(): HTMLElement { return this; }

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('open') && this.open && this.draft) {
      this.kind = this.draft.kind;
      this.invalid = false;
      this.projectileSearch = '';
      this.nameText = this.draft.name;
      this.projectileMaker = this.draft.projectileModel?.maker ?? '';
      this.projectileProduct = this.draft.projectileModel?.product ?? '';
    }
  }

  protected override updated(): void {
    const dialog = this.querySelector('dialog');
    if (this.open && !dialog?.open) dialog?.showModal();
    if (!this.open && dialog?.open) dialog.close();
  }

  private close = (): void => {
    this.querySelector('dialog')?.close();
    this.dispatchEvent(new Event('close'));
  };

  private save = (event: SubmitEvent): void => {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const value = (name: string) => (form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement).value.trim();
    const name = value('name');
    const quantity = parseNumber(value('quantity'));
    const unit = this.kind === 'powder' ? displayUnit('powderStock', this.context.units) : undefined;
    if (name === '' || quantity === undefined || quantity < 0) {
      this.invalid = true;
      return;
    }
    const { primerType: _primerType, primerModel: _primerModel, powderModel: _powderModel, projectileModel: _projectileModel, lowStock: _lowStock, lot: _lot, updatedAt: _updatedAt, ...rest } = this.draft ?? { kind: this.kind, name: '', quantity: 0, updatedAt: '' };
    const item: Omit<StockItem, 'id' | 'updatedAt'> & { id?: string } = {
      ...rest,
      kind: this.kind,
      name,
      quantity: unit ? unit.toSi(quantity) : Math.round(quantity),
    };
    const lowText = value('lowStock');
    if (lowText !== '') {
      const low = parseNumber(lowText);
      if (low !== undefined && low >= 0) item.lowStock = unit ? unit.toSi(low) : Math.round(low);
    }
    if (this.kind === 'primer') {
      // A catalogue model fixes the type; a free-typed primer keeps the type chosen by hand.
      const model = primerModelFor(value('maker'), value('product'));
      if (model) {
        item.primerModel = { maker: model.maker, product: model.product };
        item.primerType = model.type;
      } else {
        const type = value('primerType') as PrimerType | '';
        if (type !== '') item.primerType = type;
      }
    }
    if (this.kind === 'powder') {
      const maker = value('maker');
      const product = value('product');
      if (maker !== '' && product !== '') item.powderModel = { maker, product };
    }
    if (this.kind === 'projectile') {
      const maker = value('maker');
      const product = value('product');
      if (maker !== '' && product !== '') item.projectileModel = { maker, product };
    }
    const lot = value('lot');
    if (lot !== '') item.lot = lot;
    this.dispatchEvent(new CustomEvent('save-stock', { detail: item, bubbles: true }));
    this.close();
  };

  /**
   * The projectile search: type words and pick a catalogue entry; name, maker and product take the
   * entry's exactly, so recording a batch of a load with that projectile takes this stock off the
   * shelf (state/inventory.ts `batchUses`). Free typing in the fields still works.
   */
  private projectileSearchField() {
    const { t } = this.context;
    const words = this.projectileSearch.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    const results = words.length === 0 ? [] : this.projectileModels
      .filter((model) => words.every((word) => `${model.name} ${model.maker} ${model.product}`.toLocaleLowerCase().includes(word)))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .slice(0, 10);
    return html`
      <label>${t('stock.projectileSearch')}
        <input type="search" aria-label=${t('stock.projectileSearch')} placeholder=${t('stock.projectileSearch')}
          .value=${this.projectileSearch} @input=${(event: Event) => (this.projectileSearch = (event.target as HTMLInputElement).value)} /></label>
      ${words.length === 0 ? html`<p class="note">${t('stock.projectileSearchHelp')}</p>` : results.length === 0
        ? html`<p class="empty-message">${t('stock.projectileNoMatch')}</p>`
        : html`<div class="stock-projectile-results">${results.map((model) => html`
            <button type="button" class="stock-projectile-result" @click=${() => {
              this.nameText = model.name;
              this.projectileMaker = model.maker;
              this.projectileProduct = model.product;
              this.projectileSearch = '';
            }}>
              <strong>${model.name}</strong><span>${model.maker}${model.product ? ` · ${model.product}` : ''}</span>
            </button>`)}</div>`}`;
  }

  private amountValue(field: 'quantity' | 'lowStock'): string {
    const value = this.draft?.[field];
    if (value === undefined) return '';
    const unit = this.kind === 'powder' ? displayUnit('powderStock', this.context.units) : undefined;
    return unit ? formatEditable(unit.fromSi(value), unit.decimals) : String(value);
  }

  protected override render() {
    const { t } = this.context;
    const draft = this.draft;
    const unit = this.kind === 'powder' ? displayUnit('powderStock', this.context.units) : undefined;
    const makers = [...new Set(this.powderModels.map((model) => model.maker))];
    const products = [...new Set(this.powderModels.map((model) => model.product))];
    return html`
      <dialog class="stock-item-dialog" aria-labelledby="stock-item-heading" @close=${() => this.dispatchEvent(new Event('close'))}>
        <header class="new-load-heading">
          <h2 id="stock-item-heading" tabindex="-1">${t(draft === undefined || !('id' in draft) ? 'stock.add' : 'stock.edit', { name: draft?.name ?? '' })}</h2>
          <button aria-label=${t('choice.cancel')} @click=${this.close}>×</button>
        </header>
        <form @submit=${this.save}>
          <label>${t('stock.kind')}
            <select name="kind" @change=${(event: Event) => {
              this.kind = (event.target as HTMLSelectElement).value as StockKind;
              this.projectileSearch = '';
              this.nameText = draft?.name ?? '';
              this.projectileMaker = draft?.projectileModel?.maker ?? '';
              this.projectileProduct = draft?.projectileModel?.product ?? '';
            }}>
              ${STOCK_KINDS.map((kind) => html`<option value=${kind} ?selected=${kind === this.kind}>${t(`stock.kind.${kind}`)}</option>`)}
            </select></label>
          <label>${t('field.name')}
            <input name="name" type="text" required .value=${this.nameText}
              @input=${(event: Event) => (this.nameText = (event.target as HTMLInputElement).value)} /></label>
          ${this.kind === 'projectile' ? html`${this.projectileSearchField()}
            <label>${t('stock.projectileMaker')}
              <input name="maker" type="text" list="stock-item-projectile-makers" .value=${this.projectileMaker}
                @input=${(event: Event) => (this.projectileMaker = (event.target as HTMLInputElement).value)} /></label>
            <label>${t('stock.projectileProduct')}
              <input name="product" type="text" list="stock-item-projectile-products" .value=${this.projectileProduct}
                @input=${(event: Event) => (this.projectileProduct = (event.target as HTMLInputElement).value)} /></label>` : nothing}
          ${this.kind === 'powder' ? html`
            <label>${t('stock.powderMaker')}
              <input name="maker" type="text" list="stock-item-powder-makers" .value=${draft?.powderModel?.maker ?? ''} /></label>
            <label>${t('stock.powderProduct')}
              <input name="product" type="text" list="stock-item-powder-products" .value=${draft?.powderModel?.product ?? ''} /></label>` : nothing}
          ${this.kind === 'primer' ? html`
            <label>${t('stock.primerMaker')}
              <input name="maker" type="text" list="stock-item-primer-makers" .value=${draft?.primerModel?.maker ?? ''} /></label>
            <label>${t('stock.primerProduct')}
              <input name="product" type="text" list="stock-item-primer-products" .value=${draft?.primerModel?.product ?? ''} /></label>
            <label>${t('stock.primerType')}
              <select name="primerType">
                <option value="" ?selected=${draft?.primerType === undefined}>${t('stock.primerTypeUnknown')}</option>
                ${PRIMER_TYPES.map((type) => html`<option value=${type} ?selected=${type === draft?.primerType}>${t(`stock.primerType.${type}`)}</option>`)}
              </select></label>` : nothing}
          <label>${t('stock.quantity')}
            <input name="quantity" type="text" inputmode="decimal" required .value=${this.amountValue('quantity')} />
            ${unit ? html`<span class="unit">${unit.symbol}</span>` : nothing}</label>
          <label>${t('stock.lowLevel')}
            <input name="lowStock" type="text" inputmode="decimal" .value=${this.amountValue('lowStock')} />
            ${unit ? html`<span class="unit">${unit.symbol}</span>` : nothing}</label>
          <label>${t('stock.lot')}
            <input name="lot" type="text" .value=${draft?.lot ?? ''} /></label>
          ${this.invalid ? html`<p class="error" role="alert">${t('stock.itemInvalid')}</p>` : nothing}
          <div class="dialog-actions">
            <button type="button" @click=${this.close}>${t('choice.cancel')}</button>
            <span class="spacer"></span>
            <button type="submit">${t('settings.save')}</button>
          </div>
        </form>
        <datalist id="stock-item-powder-makers">${makers.map((maker) => html`<option value=${maker}></option>`)}</datalist>
        <datalist id="stock-item-powder-products">${products.map((product) => html`<option value=${product}></option>`)}</datalist>
        <datalist id="stock-item-primer-makers">${[...new Set(PRIMER_MODELS.map((model) => model.maker))].map((maker) => html`<option value=${maker}></option>`)}</datalist>
        <datalist id="stock-item-primer-products">${[...new Set(PRIMER_MODELS.map((model) => model.product))].map((product) => html`<option value=${product}></option>`)}</datalist>
        <datalist id="stock-item-projectile-makers">${[...new Set(this.projectileModels.map((model) => model.maker))].map((maker) => html`<option value=${maker}></option>`)}</datalist>
        <datalist id="stock-item-projectile-products">${[...new Set(this.projectileModels.map((model) => model.product))].map((product) => html`<option value=${product}></option>`)}</datalist>
      </dialog>`;
  }
}

customElements.define('gl-stock-item-dialog', StockItemDialog);

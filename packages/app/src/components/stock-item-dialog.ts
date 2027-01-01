import { html, LitElement, nothing } from 'lit';
import { PRIMER_TYPES, STOCK_KINDS, type PrimerType, type StockItem, type StockKind } from '../state/inventory.ts';
import { PRIMER_MODELS, primerModelFor } from '../state/primer-catalog.ts';
import { displayUnit, formatEditable, parseNumber } from '../units/units.ts';
import type { UiContext } from './context.ts';

/**
 * `<gl-stock-item-dialog>`: the guided addition (or full edit) of one warehouse item, in a single
 * form. The kind is chosen first and the fields follow it: a powder asks for maker and product
 * (suggested from the component catalogue) and a mass, a primer for its maker and product (from the
 * primer catalogue, which sets its type) or its type alone, the rest for a count;
 * the lot and the buy-again level are common. Submits `save-stock` with the whole item — no `id`
 * for a new one, the stored `id` and `revision` for an edit — and closes. The shell keeps the stock.
 */
export class StockItemDialog extends LitElement {
  static override properties = {
    open: { attribute: false }, draft: { attribute: false }, powderModels: { attribute: false }, context: { attribute: false },
    kind: { state: true }, invalid: { state: true },
  };

  declare open: boolean;
  /** The item being added (no `id`) or edited (stored `id` and `revision` carried). */
  declare draft: (StockItem | Omit<StockItem, 'id'>) | undefined;
  declare powderModels: readonly { maker: string; product: string }[];
  declare context: UiContext;
  /** The kind the form shows; follows the draft when it opens, then the user's choice. */
  declare kind: StockKind;
  /** The name or a quantity was missing or not a number: the form stays open and says so. */
  declare invalid: boolean;

  constructor() {
    super();
    this.open = false;
    this.draft = undefined;
    this.powderModels = [];
    this.kind = 'powder';
    this.invalid = false;
  }

  protected override createRenderRoot(): HTMLElement { return this; }

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('open') && this.open && this.draft) {
      this.kind = this.draft.kind;
      this.invalid = false;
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
    const { primerType: _primerType, primerModel: _primerModel, powderModel: _powderModel, lowStock: _lowStock, lot: _lot, updatedAt: _updatedAt, ...rest } = this.draft ?? { kind: this.kind, name: '', quantity: 0, updatedAt: '' };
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
    const lot = value('lot');
    if (lot !== '') item.lot = lot;
    this.dispatchEvent(new CustomEvent('save-stock', { detail: item, bubbles: true }));
    this.close();
  };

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
            <select name="kind" @change=${(event: Event) => (this.kind = (event.target as HTMLSelectElement).value as StockKind)}>
              ${STOCK_KINDS.map((kind) => html`<option value=${kind} ?selected=${kind === this.kind}>${t(`stock.kind.${kind}`)}</option>`)}
            </select></label>
          <label>${t('field.name')}
            <input name="name" type="text" required .value=${draft?.name ?? ''} /></label>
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
      </dialog>`;
  }
}

customElements.define('gl-stock-item-dialog', StockItemDialog);

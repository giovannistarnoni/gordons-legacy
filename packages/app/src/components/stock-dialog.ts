import { html, LitElement } from 'lit';
import type { StockItem } from '../state/inventory.ts';
import type { UiContext } from './context.ts';
import './stock-view.ts';

/**
 * `<gl-stock-dialog>`: the warehouse as its own interface, opened from the toolbar. It holds the
 * same `<gl-stock-view>` the library shows below the guns — search, kind filter, in-place editing,
 * powder-model suggestions — so the shelf is editable from either place. `save-stock` and
 * `remove-stock` bubble through to the shell, which keeps the stock.
 */
export class StockDialog extends LitElement {
  static override properties = {
    open: { attribute: false }, items: { attribute: false }, powderModels: { attribute: false },
    projectileModels: { attribute: false }, context: { attribute: false },
  };

  declare open: boolean;
  declare items: StockItem[];
  declare powderModels: readonly { maker: string; product: string }[];
  declare projectileModels: readonly { name: string; maker: string; product: string }[];
  declare context: UiContext;

  constructor() {
    super();
    this.open = false;
    this.items = [];
    this.powderModels = [];
    this.projectileModels = [];
  }

  protected override createRenderRoot(): HTMLElement { return this; }

  protected override updated(): void {
    const dialog = this.querySelector('dialog');
    if (this.open && !dialog?.open) dialog?.showModal();
    if (!this.open && dialog?.open) dialog.close();
  }

  private close = (): void => {
    this.querySelector('dialog')?.close();
    this.dispatchEvent(new Event('close'));
  };

  protected override render() {
    const { t } = this.context;
    return html`
      <dialog class="stock-dialog" aria-labelledby="stock-heading" @close=${() => this.dispatchEvent(new Event('close'))}>
        <header class="new-load-heading">
          <h2 id="stock-heading" tabindex="-1">${t('stock.title')}</h2>
          <button aria-label=${t('choice.cancel')} @click=${this.close}>×</button>
        </header>
        <div class="stock-dialog-body">
          <gl-stock-view .items=${this.items} .powderModels=${this.powderModels} .projectileModels=${this.projectileModels} .context=${this.context}></gl-stock-view>
        </div>
      </dialog>`;
  }
}

customElements.define('gl-stock-dialog', StockDialog);

import { PRIMER_TYPES, type Load, type Primer, type PrimerType } from '@gordons-legacy/formats';
import { html, LitElement, nothing } from 'lit';
import type { MessageKey } from '../i18n/i18n.ts';
import { icon } from '../icons/icons.ts';
import { PRIMER_MODELS, type PrimerModel } from '../state/primer-catalog.ts';
import { primerTypeFor } from '../state/primer-types.ts';
import type { UiContext } from './context.ts';

const TYPE_LABELS: Record<PrimerType, MessageKey> = {
  'large-rifle': 'primer.type.large-rifle',
  'small-rifle': 'primer.type.small-rifle',
  'large-pistol': 'primer.type.large-pistol',
  'small-pistol': 'primer.type.small-pistol',
  'large-rifle-magnum': 'primer.type.large-rifle-magnum',
  'small-rifle-magnum': 'primer.type.small-rifle-magnum',
};

/**
 * Chooses the primer a load was worked up with, from the known primer models or by hand.
 * Models fitting the cartridge's primer pocket (when the pocket is known) are offered first;
 * recording a primer changes no simulation number. Fires `choose-primer` with the primer, or
 * with `undefined` to remove it, and `close`.
 */
export class PrimerPicker extends LitElement {
  static override properties = {
    open: { type: Boolean },
    load: { attribute: false },
    context: { attribute: false },
    filter: { state: true },
    onlyExpected: { state: true },
    customMaker: { state: true },
    customProduct: { state: true },
    customType: { state: true },
  };

  declare open: boolean;
  declare load: Load;
  declare context: UiContext;
  declare filter: string;
  declare onlyExpected: boolean;
  declare customMaker: string;
  declare customProduct: string;
  declare customType: PrimerType;
  private wasOpen = false;

  constructor() {
    super();
    this.open = false;
    this.filter = '';
    this.onlyExpected = true;
    this.customMaker = '';
    this.customProduct = '';
    this.customType = 'large-rifle';
  }

  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  protected override updated(): void {
    const dialog = this.querySelector('dialog');
    if (this.open && dialog && !dialog.open) dialog.showModal();
    if (!this.open && dialog?.open) dialog.close();
    if (this.open && !this.wasOpen) {
      const expected = primerTypeFor(this.load.cartridge.name);
      if (expected) this.customType = expected;
    }
    this.wasOpen = this.open;
  }

  protected override render() {
    const { t } = this.context;
    const expected = primerTypeFor(this.load.cartridge.name);
    const needle = this.filter.trim().toLowerCase();
    const models = PRIMER_MODELS.filter(
      (model) =>
        (!this.onlyExpected || !expected || model.type === expected) &&
        (!needle || `${model.maker} ${model.product}`.toLowerCase().includes(needle)),
    );
    return html`
      <dialog class="primer-picker" @close=${() => (this.open = false)}>
        <header class="picker-head">
          <h2>${icon('primer')} ${t('components.choosePrimerTitle')}</h2>
          <input
            type="search"
            placeholder=${t('components.filter')}
            aria-label=${t('components.filter')}
            .value=${this.filter}
            @input=${(event: Event) => (this.filter = (event.target as HTMLInputElement).value)}
          />
          <span class="spacer"></span>
          <button aria-label=${t('app.close')} @click=${() => (this.open = false)}>${icon('close')}</button>
        </header>
        ${expected
          ? html`<label>
              <input type="checkbox" ?checked=${this.onlyExpected} @change=${(event: Event) => (this.onlyExpected = (event.target as HTMLInputElement).checked)} />
              ${t('primerPicker.onlyExpected', { type: t(TYPE_LABELS[expected]) })}
            </label>`
          : html`<p class="primer-picker-note">${t('primerPicker.unknownPocket')}</p>`}
        ${models.length === 0
          ? html`<p>${t('primerPicker.noMatch')}</p>`
          : html`<table class="primer-picker-table">
              <tbody>
                ${models.map(
                  (model) => html`
                    <tr>
                      <td>${model.maker} ${model.product}</td>
                      <td>${t(TYPE_LABELS[model.type])}</td>
                      <td>
                        <button @click=${() => this.choose(model)}>${t('components.chooseShort')}</button>
                      </td>
                    </tr>
                  `,
                )}
              </tbody>
            </table>`}
        <fieldset class="primer-picker-custom">
          <legend>${t('primerPicker.custom')}</legend>
          <input
            type="text"
            placeholder=${t('field.primerMaker')}
            aria-label=${t('field.primerMaker')}
            .value=${this.customMaker}
            @input=${(event: Event) => (this.customMaker = (event.target as HTMLInputElement).value)}
          />
          <input
            type="text"
            placeholder=${t('field.primerProduct')}
            aria-label=${t('field.primerProduct')}
            .value=${this.customProduct}
            @input=${(event: Event) => (this.customProduct = (event.target as HTMLInputElement).value)}
          />
          <select
            aria-label=${t('field.primerType')}
            @change=${(event: Event) => (this.customType = (event.target as HTMLSelectElement).value as PrimerType)}
          >
            ${PRIMER_TYPES.map(
              (type) => html`<option value=${type} ?selected=${type === this.customType}>${t(TYPE_LABELS[type])}</option>`,
            )}
          </select>
          <button ?disabled=${!this.customMaker.trim() || !this.customProduct.trim()} @click=${this.chooseCustom}>
            ${t('components.chooseShort')}
          </button>
        </fieldset>
        ${this.load.primer
          ? html`<button @click=${() => this.emit(undefined)}>${t('primerPicker.clear')}</button>`
          : nothing}
      </dialog>
    `;
  }

  private choose(model: PrimerModel): void {
    this.emit({ maker: model.maker, product: model.product, type: model.type });
  }

  private chooseCustom(): void {
    const maker = this.customMaker.trim();
    const product = this.customProduct.trim();
    if (!maker || !product) return;
    this.emit({ maker, product, type: this.customType });
  }

  private emit(primer: Primer | undefined): void {
    this.dispatchEvent(new CustomEvent('choose-primer', { detail: primer, bubbles: true }));
    this.open = false;
  }
}

customElements.define('gl-primer-picker', PrimerPicker);

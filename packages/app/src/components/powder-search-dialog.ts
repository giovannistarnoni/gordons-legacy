import { html, LitElement, nothing } from 'lit';
import { powderFactors, powdersNearBrp } from '../analysis/powder-factors.ts';
import { originLabel, type ComponentEntry } from '../state/components.ts';
import { displayUnit } from '../units/units.ts';
import type { UiContext } from './context.ts';

type PowderEntry = Extract<ComponentEntry, { kind: 'propellant' }>;

/**
 * `<gl-powder-search-dialog>`: GRT's parametric powder search as a tool of its own, without a load:
 * pick a reference powder and a Brp window, and see every catalogue powder inside it, in Brp order
 * (analysis/powder-factors.ts). The same search narrows the guided new-load flow's propellant step.
 * Read-only: a powder at the same level is not a substitute, so picking one here starts nothing.
 */
export class PowderSearchDialog extends LitElement {
  static override properties = {
    open: { attribute: false },
    entries: { attribute: false },
    context: { attribute: false },
    referenceId: { state: true },
    tolerance: { state: true },
    filter: { state: true },
  };

  declare open: boolean;
  declare entries: ComponentEntry[];
  declare context: UiContext;
  /** The reference powder entry, by id; undefined until one is picked. */
  declare referenceId: string | undefined;
  /** Relative Brp window around the reference, 0 to 1. */
  declare tolerance: number;
  declare filter: string;

  constructor() {
    super();
    this.open = false;
    this.entries = [];
    this.referenceId = undefined;
    this.tolerance = 0.1;
    this.filter = '';
  }

  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('open') && this.open) {
      this.referenceId = undefined;
      this.tolerance = 0.1;
      this.filter = '';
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

  private powders(): PowderEntry[] {
    return this.entries
      .filter((entry): entry is PowderEntry => entry.kind === 'propellant')
      .sort((a, b) => `${a.value.maker} ${a.value.product}`.localeCompare(`${b.value.maker} ${b.value.product}`, undefined, { numeric: true }));
  }

  private sourceText(entry: PowderEntry) {
    const { t } = this.context;
    return entry.source.origin === 'user'
      ? html`<span class="level-badge">${t('components.yours')}</span> ${entry.source.date}`
      : html`<span class="level-badge note" title=${entry.source.file}>${t(originLabel(entry.source))}</span> ${entry.source.author} ${entry.source.date}`;
  }

  protected override render() {
    const { t, number } = this.context;
    const powders = this.powders();
    const reference = powders.find((entry) => entry.id === this.referenceId);
    const rows = reference === undefined ? [] : powdersNearBrp(powders.map((entry) => entry.value), reference.value, this.tolerance)
      .map(({ propellant, factors, delta }) => ({ entry: powders.find((entry) => entry.value === propellant)!, factors, delta }))
      .filter(({ entry }) => this.filter.toLocaleLowerCase().trim().split(/\s+/)
        .every((word) => `${entry.value.maker} ${entry.value.product} ${entry.value.lot} ${entry.source.author}`.toLocaleLowerCase().includes(word)));
    return html`
      <dialog class="powder-search-dialog" aria-labelledby="powder-search-heading" @close=${this.close}>
        <header class="new-load-heading">
          <h2 id="powder-search-heading" tabindex="-1">${t('powderSearch.title')}</h2>
          <button aria-label=${t('choice.cancel')} @click=${this.close}>×</button>
        </header>
        <p class="note">${t('powderSearch.help')}</p>
        <p class="warning">${t('powderSearch.notice')}</p>
        <div class="picker-options">
          <label>${t('powderSearch.reference')}
            <select aria-label=${t('powderSearch.reference')} .value=${this.referenceId ?? ''}
              @change=${(event: Event) => {
                const id = (event.target as HTMLSelectElement).value;
                this.referenceId = id === '' ? undefined : id;
              }}>
              <option value="" ?selected=${this.referenceId === undefined}>${t('components.choosePowder')}</option>
              ${powders.map((entry) => html`<option value=${entry.id} ?selected=${entry.id === this.referenceId}>${entry.value.maker} ${entry.value.product}</option>`)}
            </select>
          </label>
          <label>±
            <input type="number" min="1" max="100" step="1" .value=${String(Math.round(this.tolerance * 100))}
              @change=${(event: Event) => (this.tolerance = Math.min(1, Math.max(0.01, Number((event.target as HTMLInputElement).value) / 100)))} />
            %
          </label>
          <input type="search" class="stock-filter" placeholder=${t('components.filter')} aria-label=${t('components.filter')}
            .value=${this.filter} @input=${(event: Event) => (this.filter = (event.target as HTMLInputElement).value)} />
          ${reference === undefined ? nothing : html`<span class="note">${t('components.similarTo', {
            powder: `${reference.value.maker} ${reference.value.product}`,
            brp: number(powderFactors(reference.value).combined, 3),
          })}</span>`}
        </div>
        ${reference === undefined ? html`<p class="empty-message">${t('powderSearch.chooseReference')}</p>` : rows.length === 0
          ? html`<p class="empty-message">${t('powderSearch.noMatch')}</p>`
          : html`<div class="table-scroll"><table class="data-table picker-table">
              <thead><tr>
                <th>${t('group.propellant')}</th><th>${t('components.source')}</th>
                <th title=${t('components.brpHelp')}>Brp</th><th>${t('powderSearch.versusReference')}</th>
                <th>Br</th><th>Bp</th><th>Ba</th><th>a0</th><th>z1</th>
                <th>${t('field.heatOfExplosion')} (${displayUnit('specificEnergy', this.context.units).symbol})</th>
              </tr></thead>
              <tbody>${rows.map(({ entry, factors, delta }) => html`<tr>
                <td class="name">${entry.value.maker} ${entry.value.product}${entry.value.lot ? html` <span class="note">${entry.value.lot}</span>` : nothing}</td>
                <td>${this.sourceText(entry)}</td>
                <td>${number(factors.combined, 3)}</td>
                <td>${deltaText(delta, this.context)}</td>
                <td>${number(factors.brisance, 3)}</td>
                <td>${number(factors.progressivity, 3)}</td>
                <td>${number(entry.value.burnModel.vivacity, 3)}</td>
                <td>${number(entry.value.burnModel.a0, 3)}</td>
                <td>${number(entry.value.burnModel.z1, 3)}</td>
                <td>${number(displayUnit('specificEnergy', this.context.units).fromSi(entry.value.heatOfExplosion), 0)}</td>
              </tr>`)}</tbody>
            </table></div>`}
      </dialog>`;
  }
}

function deltaText(delta: number, context: UiContext): string {
  if (Math.abs(delta) < 0.0005) return '0 %';
  return `${delta > 0 ? '+' : '−'}${context.number(Math.abs(delta) * 100, 1)} %`;
}

customElements.define('gl-powder-search-dialog', PowderSearchDialog);

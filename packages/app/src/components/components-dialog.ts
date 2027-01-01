import { html, LitElement, nothing } from 'lit';
import { icon } from '../icons/icons.ts';
import { filterComponents, originLabel, type ComponentBrowseKind, type ComponentEntry } from '../state/components.ts';
import { newUuid } from '../state/uuid.ts';
import { displayUnit } from '../units/units.ts';
import type { UiContext } from './context.ts';
import './component-edit-dialog.ts';

/**
 * `<gl-components-dialog>`: the powders and projectiles of the catalogue in one place, to look
 * at without opening a load. Published entries are read-only: the edit button on them opens a
 * copy saved as the user's own. The user's own entries are edited in place and removed from
 * here; both go to the server archive (state/components.ts). Fires `save-component` (from the
 * edit form) and `remove-component` with an id, bubbling to the shell.
 */
export class ComponentsDialog extends LitElement {
  static override properties = {
    open: { attribute: false },
    entries: { attribute: false },
    context: { attribute: false },
    filter: { state: true },
    kindFilter: { state: true },
    editing: { state: true },
  };

  declare open: boolean;
  declare entries: ComponentEntry[];
  declare context: UiContext;
  declare filter: string;
  declare kindFilter: ComponentBrowseKind;
  /** The entry in the edit form (a user's own, or a copy of a published one), or none. */
  declare editing: ComponentEntry | undefined;

  constructor() {
    super();
    this.open = false;
    this.entries = [];
    this.filter = '';
    this.kindFilter = 'all';
    this.editing = undefined;
  }

  protected override createRenderRoot(): HTMLElement {
    return this;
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

  private edit(entry: ComponentEntry): void {
    if (entry.kind === 'caliber') return;
    if (entry.source.origin === 'user') {
      this.editing = entry;
      return;
    }
    // A published entry is copied as the user's own first: the catalogue stays untouched.
    const source = { origin: 'user' as const, file: '', author: '', date: new Date().toISOString().slice(0, 10) };
    this.editing = entry.kind === 'propellant'
      ? { id: newUuid(), kind: 'propellant', source, value: structuredClone(entry.value) }
      : { id: newUuid(), kind: 'projectile', source, value: structuredClone(entry.value) };
  }

  private removeEntry(id: string): void {
    this.dispatchEvent(new CustomEvent('remove-component', { detail: id, bubbles: true }));
  }

  private sourceText(entry: ComponentEntry) {
    const { t } = this.context;
    return entry.source.origin === 'user'
      ? html`<span class="level-badge">${t('components.yours')}</span> ${entry.source.date}`
      : html`<span class="level-badge note">${t(originLabel(entry.source))}</span> ${entry.source.author} ${entry.source.date}`;
  }

  protected override render() {
    const { t } = this.context;
    const shown = filterComponents(this.entries, this.filter, this.kindFilter);
    const count = (kind: ComponentBrowseKind) => (kind === 'all' ? this.entries.filter((entry) => entry.kind !== 'caliber').length : this.entries.filter((entry) => entry.kind === kind).length);
    return html`
      <dialog class="components-dialog" aria-labelledby="components-heading" @close=${() => this.dispatchEvent(new Event('close'))}>
        <header class="new-load-heading">
          <h2 id="components-heading" tabindex="-1">${t('components.browser.title')}</h2>
          <button aria-label=${t('choice.cancel')} @click=${this.close}>×</button>
        </header>
        <p class="note">${t('components.browser.help')}</p>
        <div class="stock-controls">
          <input
            type="search"
            class="stock-filter"
            placeholder=${t('components.filter')}
            aria-label=${t('components.filter')}
            .value=${this.filter}
            @input=${(event: Event) => (this.filter = (event.target as HTMLInputElement).value)}
          />
          <select aria-label=${t('components.browser.title')} @change=${(event: Event) => (this.kindFilter = (event.target as HTMLSelectElement).value as ComponentBrowseKind)}>
            <option value="all" ?selected=${this.kindFilter === 'all'}>${t('components.browser.all')} (${count('all')})</option>
            <option value="propellant" ?selected=${this.kindFilter === 'propellant'}>${t('components.browser.powders')} (${count('propellant')})</option>
            <option value="projectile" ?selected=${this.kindFilter === 'projectile'}>${t('components.browser.projectiles')} (${count('projectile')})</option>
          </select>
        </div>
        <div class="components-dialog-body">
          ${shown.length === 0
            ? html`<p class="empty-message">${t('components.browser.noMatch')}</p>`
            : html`${this.kindFilter !== 'projectile' ? this.renderPowders(shown) : nothing}${this.kindFilter !== 'propellant' ? this.renderProjectiles(shown) : nothing}`}
        </div>
        <gl-component-edit-dialog .open=${this.editing !== undefined} .draft=${this.editing} .context=${this.context}
          @close=${() => (this.editing = undefined)}></gl-component-edit-dialog>
      </dialog>`;
  }

  private actions(entry: ComponentEntry) {
    const { t } = this.context;
    const name = entry.kind === 'propellant' ? `${entry.value.maker} ${entry.value.product}`.trim() : entry.kind === 'projectile' ? entry.value.name : '';
    const editLabel = entry.source.origin === 'user' ? t('components.browser.edit', { name }) : t('components.browser.copy');
    return html`<td class="actions">
      <button class="icon-only" aria-label=${editLabel} title=${editLabel} @click=${() => this.edit(entry)}>${icon('edit')}</button>
      ${entry.source.origin === 'user' ? html`<button class="icon-only" aria-label=${t('components.browser.remove')} title=${t('components.browser.remove')} @click=${() => this.removeEntry(entry.id)}>${icon('close')}</button>` : nothing}
    </td>`;
  }

  private renderPowders(shown: ComponentEntry[]) {
    const { t, number } = this.context;
    const rows = shown
      .filter((entry): entry is Extract<ComponentEntry, { kind: 'propellant' }> => entry.kind === 'propellant')
      .sort((a, b) => `${a.value.maker} ${a.value.product}`.localeCompare(`${b.value.maker} ${b.value.product}`, undefined, { numeric: true }));
    if (rows.length === 0) return nothing;
    return html`<div class="table-scroll"><table class="data-table picker-table">
      <thead><tr>
        <th>${t('group.propellant')}</th><th>${t('components.source')}</th>
        <th>Ba</th><th>a0</th><th>z1</th>
        <th>${t('field.heatOfExplosion')} (${displayUnit('specificEnergy', this.context.units).symbol})</th>
        <th>${t('field.bulkDensity')} (${displayUnit('density', this.context.units).symbol})</th><td></td>
      </tr></thead>
      <tbody>${rows.map((entry) => html`<tr>
        <td class="name">${entry.value.maker} ${entry.value.product}${entry.value.lot ? html` <span class="note">${entry.value.lot}</span>` : nothing}</td>
        <td>${this.sourceText(entry)}</td>
        <td>${number(entry.value.burnModel.vivacity, 3)}</td>
        <td>${number(entry.value.burnModel.a0, 3)}</td>
        <td>${number(entry.value.burnModel.z1, 3)}</td>
        <td>${number(displayUnit('specificEnergy', this.context.units).fromSi(entry.value.heatOfExplosion), 0)}</td>
        <td>${number(displayUnit('density', this.context.units).fromSi(entry.value.bulkDensity), 0)}</td>
        ${this.actions(entry)}
      </tr>`)}</tbody>
    </table></div>`;
  }

  private renderProjectiles(shown: ComponentEntry[]) {
    const { t, quantity, number } = this.context;
    const rows = shown
      .filter((entry): entry is Extract<ComponentEntry, { kind: 'projectile' }> => entry.kind === 'projectile')
      .sort((a, b) => a.value.diameter - b.value.diameter || a.value.mass - b.value.mass);
    if (rows.length === 0) return nothing;
    const lengthUnit = displayUnit('length', this.context.units);
    return html`<div class="table-scroll"><table class="data-table picker-table">
      <thead><tr>
        <th>${t('group.projectile')}</th><th>${t('components.source')}</th>
        <th>${t('field.diameter')} (${lengthUnit.symbol})</th><th>${t('field.mass')}</th>
        <th>${t('field.length')} (${lengthUnit.symbol})</th><th>${t('field.base')}</th><th>BC G1</th><th>BC G7</th><td></td>
      </tr></thead>
      <tbody>${rows.map((entry) => html`<tr>
        <td class="name">${entry.value.name}</td>
        <td>${this.sourceText(entry)}</td>
        <td>${number(lengthUnit.fromSi(entry.value.diameter), lengthUnit.decimals + 1)}</td>
        <td>${quantity(entry.value.mass, 'projectileMass')}</td>
        <td>${number(lengthUnit.fromSi(entry.value.length), lengthUnit.decimals)}</td>
        <td>${t(`base.${entry.value.base.shape}`)}</td>
        <td>${entry.value.ballisticCoefficientG1 === undefined ? '' : quantity(entry.value.ballisticCoefficientG1, 'ballisticCoefficient')}</td>
        <td>${entry.value.ballisticCoefficientG7 === undefined ? '' : quantity(entry.value.ballisticCoefficientG7, 'ballisticCoefficient')}</td>
        ${this.actions(entry)}
      </tr>`)}</tbody>
    </table></div>`;
  }
}

customElements.define('gl-components-dialog', ComponentsDialog);

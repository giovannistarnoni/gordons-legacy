import { html, LitElement, nothing } from 'lit';
import type { MeasurementSeries } from '@gordons-legacy/formats';
import type { LibraryEntry } from '../state/library.ts';
import type { FirearmEntry } from '../state/firearms.ts';
import type { ShootingSession } from '../state/shooting-log.ts';
import { displayUnit, formatEditable, parseNumber } from '../units/units.ts';
import type { UiContext } from './context.ts';

/** One measured shot as typed: display-unit texts, converted to SI on save. */
interface ShotDraft { velocity: string; pressure: string; }
/** One charge mass with its shots as typed. */
interface ChargeDraft { label: string; chargeMass: string; shots: ShotDraft[]; }
/** One measurement series as typed. */
interface SeriesDraft { title: string; charges: ChargeDraft[]; }

/**
 * `<gl-shooting-session-dialog>`: the guided entry (or edit) of one range session, in a single
 * form. The load is picked from the library when it is there — its title and id are then kept
 * with the session — or typed by hand; the gun is picked from the gun library, or typed
 * by hand. The session also records how many cartridges of the load were prepared (`loaded`) and
 * the chronograph measurements taken for it, entered by hand as series of charges and shots
 * (velocity, and pressure when measured), in the load's own measurement format. Submits
 * `save-session` with the whole session — no `id` for a new one, the stored `id` and `revision`
 * for an edit — and closes. The shell keeps the diary.
 */
export class ShootingSessionDialog extends LitElement {
  static override properties = {
    open: { attribute: false }, draft: { attribute: false }, loads: { attribute: false },
    firearms: { attribute: false }, context: { attribute: false },
    invalid: { state: true }, seriesDraft: { state: true }, loadFilter: { state: true },
  };

  declare open: boolean;
  /** The session being added (undefined) or edited (stored `id` and `revision` carried). */
  declare draft: ShootingSession | undefined;
  declare loads: LibraryEntry[];
  declare firearms: FirearmEntry[];
  declare context: UiContext;
  /** What was wrong at the last save: the session fields, or a measurement number. */
  declare invalid: 'session' | 'measurements' | undefined;
  /** The measurement series being edited, in display units. */
  declare seriesDraft: SeriesDraft[];
  /** Text filtering the load picker, so a long library can be searched instead of scrolled. */
  declare loadFilter: string;

  constructor() {
    super();
    this.open = false;
    this.draft = undefined;
    this.loads = [];
    this.firearms = [];
    this.invalid = undefined;
    this.seriesDraft = [];
    this.loadFilter = '';
  }

  protected override createRenderRoot(): HTMLElement { return this; }

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('open') && this.open) {
      this.invalid = undefined;
      this.seriesDraft = (this.draft?.measurements ?? []).map((series) => ({
        title: series.title,
        charges: series.charges.map((charge) => ({
          label: charge.label,
          chargeMass: formatEditable(displayUnit('chargeMass', this.context.units).fromSi(charge.chargeMass), displayUnit('chargeMass', this.context.units).decimals),
          shots: charge.shots.map((shot) => ({
            velocity: formatEditable(displayUnit('velocity', this.context.units).fromSi(shot.velocity), displayUnit('velocity', this.context.units).decimals),
            pressure: shot.pressure === undefined ? '' : formatEditable(displayUnit('pressure', this.context.units).fromSi(shot.pressure), displayUnit('pressure', this.context.units).decimals),
          })),
        })),
      }));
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

  /** Reads the measurement series as SI, or undefined when there is nothing usable. */
  private readMeasurements(loadTitle: string): MeasurementSeries[] | undefined {
    const series: MeasurementSeries[] = [];
    for (const draft of this.seriesDraft) {
      const charges: MeasurementSeries['charges'] = [];
      for (const chargeDraft of draft.charges) {
        const shots: MeasurementSeries['charges'][number]['shots'] = [];
        for (const shotDraft of chargeDraft.shots) {
          if (shotDraft.velocity.trim() === '' && shotDraft.pressure.trim() === '') continue;
          const velocity = parseNumber(shotDraft.velocity);
          if (velocity === undefined || velocity < 0) { this.invalid = 'measurements'; return undefined; }
          let pressure: number | undefined;
          if (shotDraft.pressure.trim() !== '') {
            const parsed = parseNumber(shotDraft.pressure);
            if (parsed === undefined || parsed < 0) { this.invalid = 'measurements'; return undefined; }
            pressure = displayUnit('pressure', this.context.units).toSi(parsed);
          }
          shots.push({ velocity: displayUnit('velocity', this.context.units).toSi(velocity), ...(pressure === undefined ? {} : { pressure }), label: '', note: '' });
        }
        if (shots.length === 0) continue;
        if (chargeDraft.chargeMass.trim() === '') { this.invalid = 'measurements'; return undefined; }
        const mass = parseNumber(chargeDraft.chargeMass);
        if (mass === undefined || mass < 0) { this.invalid = 'measurements'; return undefined; }
        charges.push({ label: chargeDraft.label.trim(), note: '', chargeMass: displayUnit('chargeMass', this.context.units).toSi(mass), showInReport: true, shots });
      }
      if (charges.length > 0) series.push({ title: draft.title.trim() === '' ? loadTitle : draft.title.trim(), showInReport: true, charges });
    }
    return series.length === 0 ? undefined : series;
  }

  private save = (event: SubmitEvent): void => {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const value = (name: string) => (form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value.trim();
    const date = value('date');
    const loadId = value('loadId');
    const loadTitle = loadId === '' ? value('loadTitle') : (this.loads.find((entry) => entry.id === loadId)?.name ?? value('loadTitle'));
    const firearmId = value('firearmId');
    const firearm = firearmId === '' ? value('firearm') : (this.firearms.find((entry) => entry.id === firearmId)?.firearm.name ?? value('firearm'));
    const roundsText = value('rounds');
    const rounds = roundsText === '' ? undefined : parseNumber(roundsText);
    const loadedText = value('loaded');
    const loaded = loadedText === '' ? undefined : parseNumber(loadedText);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || loadTitle === '' || firearm === ''
      || (rounds !== undefined && (rounds < 0 || !Number.isInteger(rounds)))
      || (loaded !== undefined && (loaded < 0 || !Number.isInteger(loaded)))) {
      this.invalid = 'session';
      return;
    }
    const measurements = this.readMeasurements(loadTitle);
    if (this.invalid === 'measurements') return;
    const session: Omit<ShootingSession, 'id' | 'updatedAt'> & { id?: string; revision?: string } = {
      date, loadTitle, firearm, note: value('note'),
      ...(loadId === '' ? {} : { loadId }),
      ...(rounds === undefined ? {} : { rounds }),
      ...(loaded === undefined ? {} : { loaded }),
      ...(measurements === undefined ? {} : { measurements }),
      // The snapshot the batch window wrote is not edited here: keep it as it was.
      ...(this.draft?.record === undefined ? {} : { record: this.draft.record }),
      ...(this.draft ? { id: this.draft.id, revision: this.draft.revision } : {}),
    };
    this.dispatchEvent(new CustomEvent('save-session', { detail: session, bubbles: true }));
    this.close();
  };

  private updateSeries = (index: number, update: (series: SeriesDraft) => SeriesDraft): void => {
    this.seriesDraft = this.seriesDraft.map((series, i) => (i === index ? update(series) : series));
  };

  protected override render() {
    const { t } = this.context;
    const draft = this.draft;
    const today = new Date().toISOString().slice(0, 10);
    const chargeUnit = displayUnit('chargeMass', this.context.units);
    const velocityUnit = displayUnit('velocity', this.context.units);
    const pressureUnit = displayUnit('pressure', this.context.units);
    const sortedLoads = [...this.loads].sort((a, b) => a.name.localeCompare(b.name));
    const sortedFirearms = [...this.firearms].sort((a, b) => a.firearm.name.localeCompare(b.firearm.name));
    const selectedFirearm = sortedFirearms.find((entry) => entry.firearm.name === draft?.firearm);
    const needle = this.loadFilter.trim().toLowerCase();
    // The load already chosen stays listed, so filtering can never silently drop the selection.
    const matchingLoads = needle === '' ? sortedLoads : sortedLoads.filter((entry) => entry.name.toLowerCase().includes(needle) || entry.id === draft?.loadId);
    return html`
      <dialog class="shooting-session-dialog" aria-labelledby="shooting-session-heading" @close=${() => this.dispatchEvent(new Event('close'))}>
        <header class="new-load-heading">
          <h2 id="shooting-session-heading" tabindex="-1">${t(draft ? 'shooting.edit' : 'shooting.add', { load: draft?.loadTitle ?? '' })}</h2>
          <button aria-label=${t('choice.cancel')} @click=${this.close}>×</button>
        </header>
        <form @submit=${this.save}>
          <label>${t('shooting.date')}
            <input name="date" type="date" required .value=${draft?.date ?? today} /></label>
          <label class="wide">${t('shooting.loadSearch')}
            <input type="search" placeholder=${t('shooting.loadSearch')} aria-label=${t('shooting.loadSearch')}
              .value=${this.loadFilter} @input=${(event: Event) => (this.loadFilter = (event.target as HTMLInputElement).value)} /></label>
          <label class="wide">${t('shooting.loadFromLibrary')}
            <select name="loadId">
              <option value="" ?selected=${draft?.loadId === undefined}>${t('shooting.loadFreeText')}</option>
              ${matchingLoads.map((entry) => html`<option value=${entry.id} ?selected=${entry.id === draft?.loadId}>${entry.name}</option>`)}
              ${matchingLoads.length === 0 ? html`<option disabled>${t('shooting.noMatch')}</option>` : nothing}
            </select></label>
          <label class="wide">${t('shooting.load')}
            <input name="loadTitle" type="text" .value=${draft?.loadId === undefined ? (draft?.loadTitle ?? '') : ''} /></label>
          <label class="wide">${t('shooting.firearmFromLibrary')}
            <select name="firearmId">
              <option value="" ?selected=${selectedFirearm === undefined}>${t('shooting.firearmFreeText')}</option>
              ${sortedFirearms.map((entry) => html`<option value=${entry.id} ?selected=${entry.id === selectedFirearm?.id}>${entry.firearm.name}${entry.firearm.cartridge ? ` · ${entry.firearm.cartridge}` : ''}</option>`)}
            </select></label>
          <label class="wide">${t('shooting.firearm')}
            <input name="firearm" type="text" .value=${selectedFirearm === undefined ? (draft?.firearm ?? '') : ''} /></label>
          <label>${t('shooting.loaded')}
            <input name="loaded" type="text" inputmode="numeric" .value=${draft?.loaded === undefined ? '' : String(draft.loaded)} /></label>
          <label>${t('shooting.rounds')}
            <input name="rounds" type="text" inputmode="numeric" .value=${draft?.rounds === undefined ? '' : String(draft.rounds)} /></label>
          <label class="wide">${t('shooting.note')}
            <textarea name="note" rows="3" .value=${draft?.note ?? ''}></textarea></label>
          <fieldset>
            <legend>${t('shooting.measurements')}</legend>
            ${this.seriesDraft.map((series, seriesIndex) => html`
              <div class="measurement-series">
                <label>${t('shooting.seriesTitle')}
                  <input type="text" .value=${series.title}
                    @change=${(event: Event) => this.updateSeries(seriesIndex, (current) => ({ ...current, title: (event.target as HTMLInputElement).value }))} /></label>
                ${series.charges.map((charge, chargeIndex) => html`
                  <div class="measurement-charge">
                    <label>${t('shooting.chargeLabel')}
                      <input type="text" .value=${charge.label}
                        @change=${(event: Event) => this.updateSeries(seriesIndex, (current) => ({ ...current, charges: current.charges.map((item, i) => i === chargeIndex ? { ...item, label: (event.target as HTMLInputElement).value } : item) }))} /></label>
                    <label>${t('field.chargeMass')} (${chargeUnit.symbol})
                      <input type="text" inputmode="decimal" .value=${charge.chargeMass}
                        @change=${(event: Event) => this.updateSeries(seriesIndex, (current) => ({ ...current, charges: current.charges.map((item, i) => i === chargeIndex ? { ...item, chargeMass: (event.target as HTMLInputElement).value } : item) }))} /></label>
                    ${charge.shots.map((shot, shotIndex) => html`
                      <div class="measurement-shot">
                        <label>${t('shooting.velocity')} (${velocityUnit.symbol})
                          <input type="text" inputmode="decimal" .value=${shot.velocity}
                            @change=${(event: Event) => this.updateSeries(seriesIndex, (current) => ({ ...current, charges: current.charges.map((item, i) => i === chargeIndex ? { ...item, shots: item.shots.map((entry, j) => j === shotIndex ? { ...entry, velocity: (event.target as HTMLInputElement).value } : entry) } : item) }))} /></label>
                        <label>${t('shooting.pressure')} (${pressureUnit.symbol})
                          <input type="text" inputmode="decimal" .value=${shot.pressure}
                            @change=${(event: Event) => this.updateSeries(seriesIndex, (current) => ({ ...current, charges: current.charges.map((item, i) => i === chargeIndex ? { ...item, shots: item.shots.map((entry, j) => j === shotIndex ? { ...entry, pressure: (event.target as HTMLInputElement).value } : entry) } : item) }))} /></label>
                        <button type="button" @click=${() => this.updateSeries(seriesIndex, (current) => ({ ...current, charges: current.charges.map((item, i) => i === chargeIndex ? { ...item, shots: item.shots.filter((_, j) => j !== shotIndex) } : item) }))}>×</button>
                      </div>`)}
                    <button type="button" @click=${() => this.updateSeries(seriesIndex, (current) => ({ ...current, charges: current.charges.map((item, i) => i === chargeIndex ? { ...item, shots: [...item.shots, { velocity: '', pressure: '' }] } : item) }))}>${t('shooting.addShot')}</button>
                    <button type="button" @click=${() => this.updateSeries(seriesIndex, (current) => ({ ...current, charges: current.charges.filter((_, i) => i !== chargeIndex) }))}>×</button>
                  </div>`)}
                <button type="button" @click=${() => this.updateSeries(seriesIndex, (current) => ({ ...current, charges: [...current.charges, { label: '', chargeMass: '', shots: [{ velocity: '', pressure: '' }] }] }))}>${t('shooting.addCharge')}</button>
                <button type="button" @click=${() => (this.seriesDraft = this.seriesDraft.filter((_, i) => i !== seriesIndex))}>×</button>
              </div>`)}
            <button type="button" @click=${() => (this.seriesDraft = [...this.seriesDraft, { title: '', charges: [{ label: '', chargeMass: '', shots: [{ velocity: '', pressure: '' }] }] }])}>${t('shooting.addSeries')}</button>
          </fieldset>
          ${this.invalid === 'session' ? html`<p class="error" role="alert">${t('shooting.sessionInvalid')}</p>` : nothing}
          ${this.invalid === 'measurements' ? html`<p class="error" role="alert">${t('shooting.measurementsInvalid')}</p>` : nothing}
          <div class="dialog-actions">
            <button type="button" @click=${this.close}>${t('choice.cancel')}</button>
            <span class="spacer"></span>
            <button type="submit">${t('settings.save')}</button>
          </div>
        </form>
      </dialog>`;
  }
}

customElements.define('gl-shooting-session-dialog', ShootingSessionDialog);

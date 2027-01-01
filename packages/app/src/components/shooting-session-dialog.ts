import { html, LitElement, nothing } from 'lit';
import type { LibraryEntry } from '../state/library.ts';
import type { FirearmEntry } from '../state/firearms.ts';
import type { ShootingSession } from '../state/shooting-log.ts';
import { parseNumber } from '../units/units.ts';
import type { UiContext } from './context.ts';

/**
 * `<gl-shooting-session-dialog>`: the guided entry (or edit) of one range session, in a single
 * form. The load is picked from the library when it is there — its title and id are then kept
 * with the session — or typed by hand; the gun is picked from the gun library by name, or typed
 * by hand. Submits `save-session` with the whole session — no `id` for a new one, the stored
 * `id` and `revision` for an edit — and closes. The shell keeps the diary.
 */
export class ShootingSessionDialog extends LitElement {
  static override properties = {
    open: { attribute: false }, draft: { attribute: false }, loads: { attribute: false },
    firearms: { attribute: false }, context: { attribute: false }, invalid: { state: true },
  };

  declare open: boolean;
  /** The session being added (undefined) or edited (stored `id` and `revision` carried). */
  declare draft: ShootingSession | undefined;
  declare loads: LibraryEntry[];
  declare firearms: FirearmEntry[];
  declare context: UiContext;
  /** The date, load, gun or rounds were missing or not a number: the form stays open and says so. */
  declare invalid: boolean;

  constructor() {
    super();
    this.open = false;
    this.draft = undefined;
    this.loads = [];
    this.firearms = [];
    this.invalid = false;
  }

  protected override createRenderRoot(): HTMLElement { return this; }

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('open') && this.open) this.invalid = false;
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
    const value = (name: string) => (form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value.trim();
    const date = value('date');
    const loadId = value('loadId');
    const loadTitle = loadId === '' ? value('loadTitle') : (this.loads.find((entry) => entry.id === loadId)?.name ?? value('loadTitle'));
    const firearm = value('firearm');
    const rounds = parseNumber(value('rounds'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || loadTitle === '' || firearm === '' || rounds === undefined || rounds < 0 || !Number.isInteger(rounds)) {
      this.invalid = true;
      return;
    }
    const session: Omit<ShootingSession, 'id' | 'updatedAt'> & { id?: string; revision?: string } = {
      date, loadTitle, firearm, rounds, note: value('note'),
      ...(loadId === '' ? {} : { loadId }),
      ...(this.draft ? { id: this.draft.id, revision: this.draft.revision } : {}),
    };
    this.dispatchEvent(new CustomEvent('save-session', { detail: session, bubbles: true }));
    this.close();
  };

  protected override render() {
    const { t } = this.context;
    const draft = this.draft;
    const today = new Date().toISOString().slice(0, 10);
    return html`
      <dialog class="shooting-session-dialog" aria-labelledby="shooting-session-heading" @close=${() => this.dispatchEvent(new Event('close'))}>
        <header class="new-load-heading">
          <h2 id="shooting-session-heading" tabindex="-1">${t(draft ? 'shooting.edit' : 'shooting.add', { load: draft?.loadTitle ?? '' })}</h2>
          <button aria-label=${t('choice.cancel')} @click=${this.close}>×</button>
        </header>
        <form @submit=${this.save}>
          <label>${t('shooting.date')}
            <input name="date" type="date" required .value=${draft?.date ?? today} /></label>
          <label>${t('shooting.loadFromLibrary')}
            <select name="loadId">
              <option value="" ?selected=${draft?.loadId === undefined}>${t('shooting.loadFreeText')}</option>
              ${this.loads.map((entry) => html`<option value=${entry.id} ?selected=${entry.id === draft?.loadId}>${entry.name}</option>`)}
            </select></label>
          <label>${t('shooting.load')}
            <input name="loadTitle" type="text" .value=${draft?.loadId === undefined ? (draft?.loadTitle ?? '') : ''} /></label>
          <label>${t('shooting.firearm')}
            <input name="firearm" type="text" list="shooting-session-firearms" required .value=${draft?.firearm ?? ''} /></label>
          <label>${t('shooting.rounds')}
            <input name="rounds" type="text" inputmode="numeric" required .value=${draft === undefined ? '' : String(draft.rounds)} /></label>
          <label>${t('shooting.note')}
            <textarea name="note" rows="3" .value=${draft?.note ?? ''}></textarea></label>
          ${this.invalid ? html`<p class="error" role="alert">${t('shooting.sessionInvalid')}</p>` : nothing}
          <div class="dialog-actions">
            <button type="button" @click=${this.close}>${t('choice.cancel')}</button>
            <span class="spacer"></span>
            <button type="submit">${t('settings.save')}</button>
          </div>
        </form>
        <datalist id="shooting-session-firearms">${this.firearms.map((entry) => html`<option value=${entry.firearm.name}></option>`)}</datalist>
      </dialog>`;
  }
}

customElements.define('gl-shooting-session-dialog', ShootingSessionDialog);

import { html, LitElement, nothing } from 'lit';
import { icon } from '../icons/icons.ts';
import type { LibraryEntry } from '../state/library.ts';
import type { FirearmEntry } from '../state/firearms.ts';
import { measuredShotCount, sessionTotals, sortSessions, type ShootingSession } from '../state/shooting-log.ts';
import type { UiContext } from './context.ts';
import './shooting-session-dialog.ts';

/**
 * `<gl-shooting-log-dialog>`: the shooting diary as its own interface, opened from the toolbar.
 * Sessions are listed newest first with a summary above them; adding or editing one opens the
 * guided form (`shooting-session-dialog.ts`). `save-session` and `remove-session` bubble through
 * to the shell, which keeps the diary on the server archive (state/shooting-log.ts).
 */
export class ShootingLogDialog extends LitElement {
  static override properties = {
    open: { attribute: false }, sessions: { attribute: false }, loads: { attribute: false },
    firearms: { attribute: false }, context: { attribute: false },
    filter: { state: true }, editing: { state: true },
  };

  declare open: boolean;
  declare sessions: ShootingSession[];
  declare loads: LibraryEntry[];
  declare firearms: FirearmEntry[];
  declare context: UiContext;
  declare filter: string;
  /** The session in the form, or undefined for a new one; `noForm` when the form is closed. */
  declare editing: ShootingSession | 'new' | undefined;

  constructor() {
    super();
    this.open = false;
    this.sessions = [];
    this.loads = [];
    this.firearms = [];
    this.filter = '';
    this.editing = undefined;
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

  private removeSession(id: string): void {
    this.dispatchEvent(new CustomEvent('remove-session', { detail: id, bubbles: true }));
  }

  protected override render() {
    const { t, quantity } = this.context;
    const totals = sessionTotals(this.sessions);
    const needle = this.filter.trim().toLowerCase();
    const shown = sortSessions(this.sessions).filter((session) =>
      needle === '' || `${session.date} ${session.loadTitle} ${session.firearm} ${session.note}`.toLowerCase().includes(needle));
    return html`
      <dialog class="shooting-log-dialog" aria-labelledby="shooting-heading" @close=${() => this.dispatchEvent(new Event('close'))}>
        <header class="new-load-heading">
          <h2 id="shooting-heading" tabindex="-1">${t('shooting.title')}</h2>
          <button aria-label=${t('choice.cancel')} @click=${this.close}>×</button>
        </header>
        <p class="note">${t('shooting.help')}</p>
        <div class="stock-summary" role="status">
          <span class="stock-summary-title">${t('shooting.summary')}</span>
          <span>${t('shooting.summarySessions', { count: String(totals.sessions) })}</span>
          <span>${t('shooting.summaryRounds', { count: String(totals.rounds) })}</span>
          <span>${t('shooting.summaryLoaded', { count: String(totals.loaded) })}</span>
        </div>
        <div class="stock-controls">
          <input
            type="search"
            class="stock-filter"
            placeholder=${t('shooting.filter')}
            aria-label=${t('shooting.filter')}
            .value=${this.filter}
            @input=${(event: Event) => (this.filter = (event.target as HTMLInputElement).value)}
          />
          <button @click=${() => (this.editing = 'new')}>${t('shooting.add')}</button>
        </div>
        ${shown.length === 0
          ? html`<p class="empty-message">${t(this.sessions.length === 0 ? 'shooting.empty' : 'shooting.noMatch')}</p>`
          : html`<div class="table-scroll"><table class="data-table">
              <thead><tr>
                <th>${t('shooting.date')}</th><th>${t('shooting.load')}</th><th>${t('shooting.firearm')}</th>
                <th>${t('shooting.loaded')}</th><th>${t('shooting.rounds')}</th><th>${t('shooting.record')}</th><th>${t('shooting.measurements')}</th><th>${t('shooting.note')}</th><td></td>
              </tr></thead>
              <tbody>${shown.map((session) => html`<tr>
                <td>${session.date}</td>
                <td class="name">${session.loadTitle}</td>
                <td>${session.firearm}</td>
                <td>${session.loaded === undefined ? '' : session.loaded}</td>
                <td>${session.rounds === undefined ? '' : session.rounds}</td>
                <td>${session.record === undefined ? '' : `${session.record.powderMaker} ${session.record.powderProduct} · ${quantity(session.record.chargeMass, 'chargeMass')} · ${session.record.projectile}${session.record.simulatedMuzzleVelocity === undefined ? '' : ` · ${quantity(session.record.simulatedMuzzleVelocity, 'velocity')}`}`}</td>
                <td>${measuredShotCount(session) === 0 ? '' : t('shooting.measurementsCount', { count: String(measuredShotCount(session)) })}</td>
                <td>${session.note}</td>
                <td class="actions">
                  <button class="icon-only" aria-label=${t('shooting.edit', { load: session.loadTitle })} title=${t('shooting.edit', { load: session.loadTitle })} @click=${() => (this.editing = session)}>${icon('edit')}</button>
                  <button class="icon-only" aria-label=${t('shooting.remove', { load: session.loadTitle })} title=${t('shooting.remove', { load: session.loadTitle })} @click=${() => this.removeSession(session.id)}>${icon('close')}</button>
                </td>
              </tr>`)}</tbody>
            </table></div>`}
        ${this.editing === undefined ? nothing : html`
          <gl-shooting-session-dialog .open=${true} .draft=${this.editing === 'new' ? undefined : this.editing}
            .loads=${this.loads} .firearms=${this.firearms} .context=${this.context}
            @close=${() => (this.editing = undefined)}></gl-shooting-session-dialog>`}
      </dialog>`;
  }
}

customElements.define('gl-shooting-log-dialog', ShootingLogDialog);

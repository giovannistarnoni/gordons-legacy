import { html, LitElement, nothing } from 'lit';
import type { Engine } from '@gordons-legacy/engine';
import type { ComponentEntry } from '../state/components.ts';
import type { StockItem } from '../state/inventory.ts';
import { loadLlmSettings, rankWithLlm, saveLlmSettings, type LlmRankedCandidate, type LlmSettings } from '../state/llm.ts';
import { recommend, type PowderCandidate, type Recommendation } from '../state/recommendation.ts';
import type { UiContext } from './context.ts';

/**
 * `<gl-recommendation-dialog>`: powder and primer suggestions for the gun and projectile already
 * chosen in the new-load wizard. The local engine simulates every candidate powder at a probe
 * charge and ranks it; an optional AI service may re-order the list, but only with the numbers it
 * was given. Picking a powder selects it in the wizard and goes to review — the probe charge is a
 * starting point to check against published data, never a charge to load.
 */
export class RecommendationDialog extends LitElement {
  static override properties = {
    open: { attribute: false }, entries: { attribute: false }, stock: { attribute: false },
    engine: { attribute: false }, caliberId: { attribute: false }, projectileId: { attribute: false },
    barrelLength: { attribute: false }, context: { attribute: false },
    busy: { state: true }, rankedByAi: { state: true }, aiFailed: { state: true },
    settings: { state: true }, showSettings: { state: true },
  };

  declare open: boolean;
  declare entries: ComponentEntry[];
  declare stock: StockItem[];
  declare engine: Engine;
  declare caliberId: string | undefined;
  declare projectileId: string | undefined;
  declare barrelLength: number | undefined;
  declare context: UiContext;
  declare busy: boolean;
  declare rankedByAi: boolean;
  declare aiFailed: boolean;
  declare settings: LlmSettings | undefined;
  declare showSettings: boolean;
  private recommendation: Recommendation | undefined;
  private aiRanked: LlmRankedCandidate[] | undefined;

  constructor() {
    super();
    this.open = false;
    this.entries = [];
    this.stock = [];
    this.engine = undefined as unknown as Engine;
    this.busy = false;
    this.rankedByAi = false;
    this.aiFailed = false;
    this.showSettings = false;
  }

  protected override createRenderRoot(): HTMLElement { return this; }

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('open') && this.open) {
      this.rankedByAi = false;
      this.aiFailed = false;
      this.aiRanked = undefined;
      this.settings = loadLlmSettings(globalThis.localStorage);
      this.compute();
    }
  }

  protected override updated(): void {
    const dialog = this.querySelector('dialog');
    if (this.open && !dialog?.open) dialog?.showModal();
    if (!this.open && dialog?.open) dialog.close();
  }

  private compute(): void {
    const caliber = this.entries.find((entry) => entry.id === this.caliberId);
    const projectile = this.entries.find((entry) => entry.id === this.projectileId);
    if (caliber?.kind !== 'caliber' || projectile?.kind !== 'projectile' || this.barrelLength === undefined || !this.engine) {
      this.recommendation = undefined;
      return;
    }
    this.recommendation = recommend({
      caliber: caliber.value,
      barrelLength: this.barrelLength,
      projectile: projectile.value,
      engine: this.engine,
      powders: this.entries.flatMap((entry) => (entry.kind === 'propellant' ? [entry.value] : [])),
      stock: this.stock,
    });
  }

  private askAi = async (): Promise<void> => {
    if (!this.settings || !this.recommendation) return;
    this.busy = true;
    const ranked = await rankWithLlm(this.settings, this.recommendation);
    this.busy = false;
    if (ranked) {
      this.aiRanked = ranked;
      this.rankedByAi = true;
      this.aiFailed = false;
    } else {
      this.aiFailed = true;
    }
  };

  private saveSettings = (event: SubmitEvent): void => {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const settings: LlmSettings = {
      endpoint: (form.elements.namedItem('endpoint') as HTMLInputElement).value.trim(),
      model: (form.elements.namedItem('model') as HTMLInputElement).value.trim(),
      apiKey: (form.elements.namedItem('apiKey') as HTMLInputElement).value.trim(),
    };
    if (!settings.endpoint || !settings.model || !settings.apiKey) return;
    saveLlmSettings(globalThis.localStorage, settings);
    this.settings = settings;
    this.showSettings = false;
  };

  private pick(candidate: PowderCandidate): void {
    const entry = this.entries.find((entry) => entry.kind === 'propellant' && entry.value.maker === candidate.maker && entry.value.product === candidate.product);
    if (entry) this.dispatchEvent(new CustomEvent('pick-powder', { detail: { id: entry.id }, bubbles: true }));
    this.close();
  }

  private close = (): void => { this.querySelector('dialog')?.close(); this.dispatchEvent(new Event('close')); };

  protected override render() {
    const { t, quantity } = this.context;
    const powders = this.aiRanked ?? this.recommendation?.powders ?? [];
    return html`
      <dialog class="recommendation-dialog" aria-labelledby="recommendation-heading" @close=${() => this.dispatchEvent(new Event('close'))}>
        <header class="new-load-heading">
          <h2 id="recommendation-heading" tabindex="-1">${t('recommendation.title')}</h2>
          <button aria-label=${t('choice.cancel')} @click=${this.close}>×</button>
        </header>
        <p class="warning" role="status">${t('recommendation.safety')}</p>
        ${!this.recommendation ? html`<p class="empty-message">${t('recommendation.noInputs')}</p>` : html`
          <p class="note">${t('recommendation.probe', { fill: String(Math.round(this.recommendation.probeFill * 100)) })}</p>
          ${this.settings === undefined
            ? html`<p><button @click=${() => { this.showSettings = !this.showSettings; }}>${t('recommendation.configureAi')}</button></p>`
            : html`<p>
                <button @click=${this.askAi} ?disabled=${this.busy}>${this.busy ? t('recommendation.asking') : t('recommendation.askAi')}</button>
                <button @click=${() => { this.showSettings = !this.showSettings; }}>${t('recommendation.configureAi')}</button>
              </p>`}
          ${this.showSettings ? html`<form class="recommendation-settings" @submit=${this.saveSettings}>
            <label>${t('recommendation.endpoint')}
              <input name="endpoint" type="url" required .value=${this.settings?.endpoint ?? ''} /></label>
            <label>${t('recommendation.model')}
              <input name="model" type="text" required .value=${this.settings?.model ?? ''} /></label>
            <label>${t('recommendation.apiKey')}
              <input name="apiKey" type="password" autocomplete="off" required .value=${this.settings?.apiKey ?? ''} /></label>
            <button type="submit">${t('recommendation.saveSettings')}</button>
          </form>` : nothing}
          ${this.rankedByAi ? html`<p class="note">${t('recommendation.rankedByAi')}</p>` : nothing}
          ${this.aiFailed ? html`<p class="warning" role="status">${t('recommendation.aiFailed')}</p>` : nothing}
          ${powders.length === 0
            ? html`<p class="empty-message">${t('recommendation.noPowders')}</p>`
            : html`<table class="data-table">
                <thead><tr><th>${t('group.propellant')}</th><th class="number">${t('results.velocity')}</th>
                  <th class="number">${t('results.peakPressure')}</th><th class="number">${t('recommendation.headroom')}</th>
                  <th>${t('recommendation.fit')}</th><th>${t('recommendation.inStock')}</th><th></th></tr></thead>
                <tbody>${powders.map((candidate) => html`<tr>
                  <td>${candidate.maker} ${candidate.product}
                    ${'reason' in candidate && candidate.reason ? html`<br><small>${candidate.reason}</small>` : nothing}</td>
                  <td class="number">${quantity(candidate.velocity, 'velocity')}</td>
                  <td class="number">${quantity(candidate.maxPressure, 'pressure')}</td>
                  <td class="number">${Math.round(candidate.headroom * 100)} %</td>
                  <td>${candidate.hasFit ? t('recommendation.yes') : t('recommendation.no')}</td>
                  <td>${candidate.inStock ? t('recommendation.yes') : t('recommendation.no')}</td>
                  <td><button @click=${() => this.pick(candidate)}>${t('recommendation.use')}</button></td>
                </tr>`)}</tbody>
              </table>`}
          <h3>${t('recommendation.primers')}</h3>
          ${this.recommendation.primerType === undefined ? html`<p class="note">${t('recommendation.primerUnknown')}</p>` : nothing}
          ${this.recommendation.primers.length === 0
            ? html`<p class="empty-message">${t('recommendation.noPrimers')}</p>`
            : html`<ul>${this.recommendation.primers.map(({ item, matchesType }) => html`<li>
                ${item.name}${item.primerType ? ` (${t(`stock.primerType.${item.primerType}`)})` : ''} — ${t('stock.quantity')}: ${item.quantity}
                ${matchesType ? ` · ${t('recommendation.primerMatches')}` : nothing}
              </li>`)}</ul>`}
        `}
        <footer class="dialog-actions"><span class="spacer"></span>
          <button @click=${this.close}>${t('choice.cancel')}</button>
        </footer>
      </dialog>`;
  }
}

customElements.define('gl-recommendation-dialog', RecommendationDialog);

import { html, LitElement } from 'lit';
import { clearLlmSettings, loadLlmSettings, saveLlmSettings, type LlmSettings } from '../state/llm.ts';
import type { UiContext } from './context.ts';

/**
 * `<gl-settings-dialog>`: the application's configuration, opened from the toolbar. The AI API
 * fields live here — one place for them, not inside the recommendation dialog that uses them.
 * Empty means the server's own AI (Strata, proxied by the archive API with the key kept on the
 * server); a saved endpoint, model and key in this browser take precedence over it.
 */
export class SettingsDialog extends LitElement {
  static override properties = {
    open: { attribute: false }, context: { attribute: false }, saved: { state: true },
  };

  declare open: boolean;
  declare context: UiContext;
  declare saved: LlmSettings | undefined;

  constructor() { super(); this.open = false; this.saved = undefined; }
  protected override createRenderRoot(): HTMLElement { return this; }

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('open') && this.open) this.saved = loadLlmSettings(globalThis.localStorage);
  }

  protected override updated(): void {
    const dialog = this.querySelector('dialog');
    if (this.open && !dialog?.open) dialog?.showModal();
    if (!this.open && dialog?.open) dialog.close();
  }

  private save = (event: SubmitEvent): void => {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const settings: LlmSettings = {
      endpoint: (form.elements.namedItem('endpoint') as HTMLInputElement).value.trim(),
      model: (form.elements.namedItem('model') as HTMLInputElement).value.trim(),
      apiKey: (form.elements.namedItem('apiKey') as HTMLInputElement).value.trim(),
    };
    if (!settings.endpoint || !settings.model || !settings.apiKey) return;
    saveLlmSettings(globalThis.localStorage, settings);
    this.saved = settings;
    this.dispatchEvent(new CustomEvent('llm-change', { detail: settings }));
    this.close();
  };

  private useServerDefault = (): void => {
    clearLlmSettings(globalThis.localStorage);
    this.saved = undefined;
    this.dispatchEvent(new CustomEvent('llm-change', { detail: undefined }));
    this.close();
  };

  private close = (): void => {
    this.querySelector('dialog')?.close();
    this.dispatchEvent(new Event('close'));
  };

  protected override render() {
    const { t } = this.context;
    return html`
      <dialog class="settings-dialog" aria-labelledby="settings-heading" @close=${() => this.dispatchEvent(new Event('close'))}>
        <header class="new-load-heading">
          <h2 id="settings-heading" tabindex="-1">${t('settings.title')}</h2>
          <button aria-label=${t('choice.cancel')} @click=${this.close}>×</button>
        </header>
        <h3>${t('settings.ai')}</h3>
        <p class="note">${t('settings.note')}</p>
        <form class="recommendation-settings" @submit=${this.save}>
          <label>${t('recommendation.endpoint')}
            <input name="endpoint" type="url" required .value=${this.saved?.endpoint ?? ''} /></label>
          <label>${t('recommendation.model')}
            <input name="model" type="text" required .value=${this.saved?.model ?? ''} /></label>
          <label>${t('recommendation.apiKey')}
            <input name="apiKey" type="password" autocomplete="off" required .value=${this.saved?.apiKey ?? ''} /></label>
          <div class="dialog-actions">
            <button type="button" @click=${this.useServerDefault}>${t('settings.serverDefault')}</button>
            <span class="spacer"></span>
            <button type="submit">${t('settings.save')}</button>
          </div>
        </form>
        <footer class="dialog-actions"><span class="spacer"></span>
          <button @click=${this.close}>${t('choice.cancel')}</button>
        </footer>
      </dialog>`;
  }
}

customElements.define('gl-settings-dialog', SettingsDialog);

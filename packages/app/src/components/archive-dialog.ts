import { html, LitElement, nothing } from 'lit';
import { headerRow } from '../dom.ts';
import { icon } from '../icons/icons.ts';
import { listArchiveDocuments, removeArchiveDocument, type ArchiveDocument } from '../state/archive-documents.ts';
import type { UiContext } from './context.ts';

/**
 * The archive folder on the server (`archive-documents.ts`): every load the app has saved, kept there
 * as a JSON file. Opening one reads it and fires `open-document` with its name, and the shell puts it
 * in a tab; saving a load writes it here again (app-shell). The list is read anew every time the
 * dialog opens, so it shows what the folder holds now.
 */
export class ArchiveDialog extends LitElement {
  static override properties = {
    open: { attribute: false },
    context: { attribute: false },
    documents: { state: true },
    error: { state: true },
  };

  /** Hides the dialog when false. */
  declare open: boolean;
  declare context: UiContext;
  /** The files of the archive, or undefined while they are read (or after a refusal). */
  declare documents: ArchiveDocument[] | undefined;
  declare error: string;

  constructor() {
    super();
    this.documents = undefined;
    this.error = '';
  }

  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  protected override updated(): void {
    const dialog = this.querySelector('dialog');
    if (this.open && !dialog?.open) {
      dialog?.showModal();
      void this.reload();
    }
    if (!this.open && dialog?.open) dialog.close();
  }

  protected override render() {
    const { t } = this.context;
    return html`
      <dialog aria-labelledby="archive-heading" @cancel=${(event: Event) => {
        event.preventDefault();
        this.close();
      }}>
        <h2 id="archive-heading">${t('archive.title')}</h2>
        <p>${t('archive.help')}</p>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${this.documents === undefined
          ? html`<p class="empty-message">${t('archive.reading')}</p>`
          : this.documents.length === 0
            ? html`<p class="empty-message">${t('archive.empty')}</p>`
            : html`<table class="data-table">
                <thead>${headerRow([t('field.name'), t('archive.modified'), ''])}</thead>
                <tbody>
                  ${this.documents.map((document) => html`<tr>
                    <td>
                      <button class="link" title=${t('archive.open', { name: document.name })} @click=${() => this.openDocument(document.name)}>
                        ${document.name}
                      </button>
                    </td>
                    <td class="number">${new Date(document.modified).toLocaleString()}</td>
                    <td>
                      <button
                        class="remove"
                        aria-label=${t('archive.remove', { name: document.name })}
                        title=${t('archive.remove', { name: document.name })}
                        @click=${() => void this.removeDocument(document.name)}
                      >
                        ${icon('close')}
                      </button>
                    </td>
                  </tr>`)}
                </tbody>
              </table>`}
        <div class="dialog-actions">
          <button @click=${() => void this.reload()}>${t('archive.refresh')}</button>
          <button @click=${() => this.close()}>${t('archive.close')}</button>
        </div>
      </dialog>
    `;
  }

  private async reload(): Promise<void> {
    this.error = '';
    this.documents = undefined;
    try {
      this.documents = await listArchiveDocuments();
    } catch {
      this.error = this.context.t('archive.failed');
    }
  }

  private async removeDocument(name: string): Promise<void> {
    try {
      await removeArchiveDocument(name);
      await this.reload();
    } catch {
      this.error = this.context.t('archive.failed');
    }
  }

  private openDocument(name: string): void {
    this.dispatchEvent(new CustomEvent<string>('open-document', { detail: name }));
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent('close-dialog'));
  }
}

customElements.define('gl-archive-dialog', ArchiveDialog);
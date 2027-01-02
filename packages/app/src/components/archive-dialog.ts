import { html, LitElement, nothing } from 'lit';
import { headerRow } from '../dom.ts';
import { icon } from '../icons/icons.ts';
import { archiveFileName, listArchiveDocuments, removeArchiveDocument, renameArchiveDocument, type ArchiveDocument } from '../state/archive-documents.ts';
import type { UiContext } from './context.ts';

/**
 * The archive folder on the server (`archive-documents.ts`): every load the app has saved, kept there
 * as a JSON file. Opening one reads it and fires `open-document` with its name, and the shell puts it
 * in a tab; saving a load writes it here again (app-shell). A file can be renamed in place (the
 * server moves it, content untouched) and removed. The list is read anew every time the dialog
 * opens, so it shows what the folder holds now.
 */
export class ArchiveDialog extends LitElement {
  static override properties = {
    open: { attribute: false },
    context: { attribute: false },
    documents: { state: true },
    error: { state: true },
    editingName: { state: true },
    renameDraft: { state: true },
  };

  /** Hides the dialog when false. */
  declare open: boolean;
  declare context: UiContext;
  /** The files of the archive, or undefined while they are read (or after a refusal). */
  declare documents: ArchiveDocument[] | undefined;
  declare error: string;
  /** The file being renamed, or undefined when no rename is in progress. */
  declare editingName: string | undefined;
  /** The new name being typed, without `.json` (added back by `archiveFileName`). */
  declare renameDraft: string;

  constructor() {
    super();
    this.documents = undefined;
    this.error = '';
    this.editingName = undefined;
    this.renameDraft = '';
  }

  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  protected override updated(changed: Map<string, unknown>): void {
    const dialog = this.querySelector('dialog');
    if (this.open && !dialog?.open) {
      dialog?.showModal();
      void this.reload();
    }
    if (!this.open && dialog?.open) dialog.close();
    if (this.editingName && changed.has('editingName')) {
      const input = this.querySelector<HTMLInputElement>('.rename-input');
      input?.focus();
      input?.select();
    }
  }

  protected override render() {
    const { t } = this.context;
    return html`
      <dialog class="archive-dialog" aria-labelledby="archive-heading" @cancel=${(event: Event) => {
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
                      ${this.editingName === document.name
                        ? html`<input
                            class="rename-input"
                            type="text"
                            value=${this.renameDraft}
                            title=${t('archive.renameHelp')}
                            aria-label=${t('archive.rename', { name: document.name })}
                            @input=${(event: Event) => { this.renameDraft = (event.target as HTMLInputElement).value; }}
                            @keydown=${(event: KeyboardEvent) => {
                              if (event.key === 'Enter') { event.preventDefault(); void this.confirmRename(); }
                              if (event.key === 'Escape') this.cancelRename();
                            }}
                          />`
                        : html`<button class="link" title=${t('archive.open', { name: document.name })} @click=${() => this.openDocument(document.name)}>
                            ${document.name}
                          </button>`}
                    </td>
                    <td class="number">${new Date(document.modified).toLocaleString()}</td>
                    <td>
                      ${this.editingName === document.name
                        ? html`<span class="archive-actions"><button
                            class="rename-confirm"
                            aria-label=${t('archive.rename', { name: document.name })}
                            title=${t('archive.rename', { name: document.name })}
                            @click=${() => void this.confirmRename()}
                          >
                            ${icon('save')}
                          </button>
                          <button
                            class="remove"
                            aria-label=${t('archive.close')}
                            title=${t('archive.close')}
                            @click=${() => this.cancelRename()}
                          >
                            ${icon('close')}
                          </button></span>`
                        : html`<span class="archive-actions"><button
                            class="rename"
                            aria-label=${t('archive.rename', { name: document.name })}
                            title=${t('archive.rename', { name: document.name })}
                            @click=${() => this.startRename(document.name)}
                          >
                            ${icon('edit')}
                          </button>
                          <button
                            class="remove"
                            aria-label=${t('archive.remove', { name: document.name })}
                            title=${t('archive.remove', { name: document.name })}
                            @click=${() => void this.removeDocument(document.name)}
                          >
                            ${icon('close')}
                          </button></span>`}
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

  private startRename(name: string): void {
    this.error = '';
    this.editingName = name;
    this.renameDraft = name.replace(/\.json$/i, '');
  }

  private cancelRename(): void {
    this.editingName = undefined;
    this.renameDraft = '';
  }

  private async confirmRename(): Promise<void> {
    if (!this.editingName) return;
    const draft = this.renameDraft.trim();
    if (!draft) return;
    const target = archiveFileName(draft);
    if (target === this.editingName) {
      this.cancelRename();
      return;
    }
    try {
      await renameArchiveDocument(this.editingName, target);
      const from = this.editingName;
      this.cancelRename();
      // The file is renamed; the shell follows the rename with the library entry that
      // archives under the old file name, so the two never drift apart.
      this.dispatchEvent(new CustomEvent<{ from: string; to: string; name: string }>('rename-document', {
        detail: { from, to: target, name: draft },
      }));
      await this.reload();
    } catch {
      this.error = this.context.t('archive.renameFailed');
    }
  }

  private async reload(): Promise<void> {
    this.error = '';
    this.editingName = undefined;
    this.renameDraft = '';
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
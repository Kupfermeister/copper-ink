import { Modal, type App } from 'obsidian';

/** Characters not allowed in a note name; each is replaced by "-". */
export const ILLEGAL_NAME_CHARS = /[\\/:*?"<>|#^[\]]/g;

/** Modal asking for the name of a new handwritten note. */
export class NewNoteModal extends Modal {
  exists: (name: string) => boolean;
  onName: (name: string) => void;

  constructor(app: App, exists: (name: string) => boolean, onName: (name: string) => void) {
    super(app);
    this.exists = exists;
    this.onName = onName;
  }

  override onOpen(): void {
    this.titleEl.setText('New handwritten note');
    const input = this.contentEl.createEl('input', {
      type: 'text',
      attr: { placeholder: 'Name', autocapitalize: 'sentences' },
    });
    input.style.width = '100%';
    const warning = this.contentEl.createDiv({ cls: 'mod-warning' });
    const button = this.contentEl
      .createDiv({ cls: 'modal-button-container' })
      .createEl('button', { text: 'Create', cls: 'mod-cta' });
    const submit = (): void => {
      const name = input.value.replace(ILLEGAL_NAME_CHARS, '-').trim();
      if (!name) {
        warning.setText('Enter a name.');
        return;
      }
      if (this.exists(name)) {
        warning.setText('A note with this name already exists here.');
        return;
      }
      this.close();
      this.onName(name);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
    });
    button.addEventListener('click', submit);
    window.setTimeout(() => input.focus(), 50);
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}

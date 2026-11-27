import { icon } from '../tools/kit/icons.ts';

export interface BrowserTab {
  id: string;
  title: string;
  active: boolean;
}

export interface BrowserEntry {
  name: string;
  path: string;
}

export interface BrowserListing {
  parent: string | null;
  folders: BrowserEntry[];
  notes: BrowserEntry[];
}

/** A vault folder with the handwritten notes in it and below it (folders without any are left out). */
export interface BrowserFolder {
  name: string;
  path: string;
  folders: BrowserFolder[];
  notes: BrowserEntry[];
}

/** What the browser sheet needs from the host: the open tabs and the vault's folders/notes. */
export interface BrowserFiles {
  tabs(): BrowserTab[];
  activate(id: string): void;
  closeTab(id: string): void;
  newTab(folder: string): void;
  list(folder: string): BrowserListing;
  open(path: string, newTab: boolean): void;
  newNote(folder: string): void;
  /** The whole vault as a tree (for the corner browser). */
  tree?(): BrowserFolder;
  /** Path of the note open in this editor. */
  current?: string;
}

/**
 * Notes and tabs inside the editor: the open notes as tabs on top, and below them the vault's folders and handwritten
 * notes. Tap a note to open it (here, or in a new tab with the "+" beside it); a tab switches to that note.
 */
export function openBrowser(root: HTMLElement, files: BrowserFiles, startFolder: string): () => void {
  const wrap = document.createElement('div');
  wrap.className = 'pn-sheet pn-browser-wrap';
  const card = document.createElement('div');
  card.className = 'pn-sheet-card pn-browser';
  wrap.append(card);
  let folder = startFolder;

  const close = (): void => wrap.remove();
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  const btn = (cls: string, text: string, fn: () => void): HTMLButtonElement => {
    const b = el('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
    });
    return b;
  };

  function render(): void {
    card.replaceChildren();
    const tabs = el('div', 'pn-browser-tabs');
    for (const t of files.tabs()) {
      const b = btn(`pn-browser-tab${t.active ? ' is-active' : ''}`, t.title, () => {
        close();
        if (!t.active) files.activate(t.id);
      });
      if (!t.active) {
        const x = el('span', 'pn-browser-x', '\xD7');
        x.addEventListener('click', (e) => {
          e.stopPropagation();
          files.closeTab(t.id);
          render();
        });
        b.append(x);
      }
      tabs.append(b);
    }
    tabs.append(
      btn('pn-browser-tab pn-browser-newtab', '+ New tab', () => {
        close();
        files.newTab(folder);
      }),
    );

    const listing = files.list(folder);
    const path = el('div', 'pn-browser-path');
    path.append(icon('back', 16), el('span', '', folder === '' ? 'Vault' : folder));
    path.addEventListener('click', () => {
      if (listing.parent !== null) {
        folder = listing.parent;
        render();
      }
    });
    path.classList.toggle('is-root', listing.parent === null);

    const list = el('div', 'pn-browser-list');
    for (const f of listing.folders) {
      const row = btn('pn-browser-row is-folder', f.name, () => {
        folder = f.path;
        render();
      });
      row.prepend(icon('right', 16));
      list.append(row);
    }
    for (const f of listing.notes) {
      const row = el('div', 'pn-browser-row is-note');
      row.append(
        btn('pn-browser-open', f.name, () => {
          close();
          files.open(f.path, false);
        }),
        btn('pn-browser-plus', '+', () => {
          close();
          files.open(f.path, true);
        }),
      );
      (row.querySelector('.pn-browser-plus') as HTMLElement).title = 'Open in a new tab';
      list.append(row);
    }
    if (listing.folders.length === 0 && listing.notes.length === 0) {
      list.append(el('div', 'pn-menu-hint', 'No handwritten notes in this folder.'));
    }
    const foot = el('div', 'pn-browser-foot');
    foot.append(
      btn('pn-chip', 'New note here', () => {
        close();
        files.newNote(folder);
      }),
      btn('pn-chip', 'Close', close),
    );
    card.append(tabs, path, list, foot);
  }

  wrap.addEventListener('pointerdown', (e) => {
    if (e.target === wrap) {
      e.preventDefault();
      close();
    }
  });
  render();
  root.append(wrap);
  return close;
}

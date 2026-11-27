import type { BrowserFiles, BrowserFolder } from './browser.ts';
import { icon } from '../tools/kit/icons.ts';

/** Folders opened in the tree, kept while the app runs (across notes). */
const expanded = new Set<string>();

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/** Every folder above `path` ('' = vault root). */
function ancestors(path: string): string[] {
  const parts = path.split('/').slice(0, -1);
  const out = [''];
  for (let i = 1; i <= parts.length; i++) out.push(parts.slice(0, i).join('/'));
  return out;
}

/**
 * The notes tree in the top right corner: a button that unfolds every vault folder holding handwritten notes, the
 * current note's folders open. Tap a note to switch to it, "+" opens it in a new tab.
 */
export function createNotesTree(corner: HTMLElement, root: HTMLElement, files: BrowserFiles): () => void {
  const tree = files.tree;
  if (!tree) return () => {};
  const btn = el('button', 'pn-btn pn-glass pn-tree-btn');
  btn.type = 'button';
  btn.title = 'Notes';
  btn.setAttribute('aria-label', 'Notes');
  btn.append(icon('page'));
  corner.append(btn);
  let panel: HTMLElement | null = null;
  if (files.current) for (const a of ancestors(files.current)) expanded.add(a);

  const close = (): void => {
    panel?.remove();
    panel = null;
    btn.classList.remove('is-active');
    document.removeEventListener('pointerdown', onOutside, true);
  };
  const onOutside = (e: PointerEvent): void => {
    const t = e.target as Node | null;
    if (panel && t && !panel.contains(t) && !btn.contains(t)) close();
  };

  function folderRows(f: BrowserFolder, depth: number, into: HTMLElement): void {
    for (const sub of f.folders) {
      const open = expanded.has(sub.path);
      const row = el('button', `pn-tree-row is-folder${open ? ' is-open' : ''}`);
      row.type = 'button';
      row.style.paddingLeft = `${8 + depth * 16}px`;
      row.append(icon(open ? 'down' : 'right', 14), el('span', 'pn-tree-name', sub.name));
      row.addEventListener('click', () => {
        if (open) expanded.delete(sub.path);
        else expanded.add(sub.path);
        render();
      });
      into.append(row);
      if (open) folderRows(sub, depth + 1, into);
    }
    for (const n of f.notes) {
      const row = el('div', `pn-tree-row is-note${n.path === files.current ? ' is-current' : ''}`);
      row.style.paddingLeft = `${8 + depth * 16 + 18}px`;
      const name = el('button', 'pn-tree-name', n.name);
      name.type = 'button';
      name.addEventListener('click', () => {
        close();
        if (n.path !== files.current) files.open(n.path, false);
      });
      const plus = el('button', 'pn-tree-plus', '+');
      plus.type = 'button';
      plus.title = 'Open in a new tab';
      plus.addEventListener('click', () => {
        close();
        files.open(n.path, true);
      });
      row.append(name, plus);
      into.append(row);
    }
  }

  let scroll = 0;
  function render(): void {
    if (!panel || !tree) return;
    const list = panel.querySelector('.pn-tree-list');
    if (list) scroll = list.scrollTop;
    panel.replaceChildren();
    const head = el('div', 'pn-tree-head');
    head.append(el('div', 'pn-pop-title', 'Notes'));
    const vault = tree();
    const body = el('div', 'pn-tree-list');
    const top = el('button', `pn-tree-row is-folder is-root${expanded.has('') ? ' is-open' : ''}`);
    top.type = 'button';
    top.append(icon(expanded.has('') ? 'down' : 'right', 14), el('span', 'pn-tree-name', 'Vault'));
    top.addEventListener('click', () => {
      if (expanded.has('')) expanded.delete('');
      else expanded.add('');
      render();
    });
    body.append(top);
    if (expanded.has('')) folderRows(vault, 1, body);
    if (vault.folders.length === 0 && vault.notes.length === 0) body.append(el('div', 'pn-menu-hint', 'No handwritten notes yet.'));
    panel.append(head, body);
    body.scrollTop = scroll;
  }

  btn.addEventListener('click', () => {
    if (panel) {
      close();
      return;
    }
    panel = el('div', 'pn-popover pn-tree');
    btn.classList.add('is-active');
    root.append(panel);
    render();
    document.addEventListener('pointerdown', onOutside, true);
  });

  return () => {
    close();
    btn.remove();
  };
}

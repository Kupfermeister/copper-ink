// Keyboard shortcuts and image paste of the editor (window listeners, capture phase).
import type { LassoTool } from '../../tools/lasso.ts';
import type { ToolRegistry } from '../../tools/registry.ts';
import type { Toolbar } from '../../ui/toolbar/toolbar.ts';
import type { PageMode } from '../pageMode.ts';

export interface KeyDeps {
  registry: ToolRegistry;
  lasso: LassoTool;
  toolbar: Toolbar;
  pageMode: PageMode;
  undo: () => void;
  redo: () => void;
  back: () => Promise<void>;
}

const typingIn = (target: EventTarget | null): boolean => {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
};

export function createKeyHandler(deps: KeyDeps): (e: KeyboardEvent) => void {
  const { registry, lasso } = deps;
  return (e) => {
    if (typingIn(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'z') {
      if (e.shiftKey) deps.redo();
      else deps.undo();
    } else if (mod && key === 'y') deps.redo();
    else {
      if (mod || e.altKey) return;
      if (key === 'p') registry.setActive('pen');
      else if (key === 'h') registry.setActive('highlighter');
      else if (key === 'e') registry.setActive('eraser');
      else if (key === 'l') registry.setActive('lasso');
      else if ((key === 'delete' || key === 'backspace') && lasso.hasSelection()) lasso.deleteSelection();
      else if (e.key === 'Escape') {
        if (!(deps.toolbar.dismiss() || deps.pageMode.dismiss())) void deps.back();
      } else return;
    }
    e.preventDefault();
    e.stopPropagation();
  };
}

/** Pastes an image from the clipboard while focus is inside `root`. */
export function createPasteHandler(root: HTMLElement, addImage: (file: File) => void): (e: ClipboardEvent) => void {
  return (e) => {
    if (typingIn(e.target)) return;
    const focused = document.activeElement;
    if (!root.isConnected || !focused || !root.contains(focused)) return;
    const file =
      Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/')) ??
      Array.from(e.clipboardData?.items ?? [])
        .find((i) => i.kind === 'file' && i.type.startsWith('image/'))
        ?.getAsFile() ??
      null;
    if (file) {
      e.preventDefault();
      addImage(file);
    }
  };
}

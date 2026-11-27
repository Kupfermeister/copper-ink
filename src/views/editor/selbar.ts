// The floating bar above (or below) a lasso selection: Delete, Duplicate, Delete markers.
import type { createViewport } from '../../render/viewport.ts';
import type { LassoTool } from '../../tools/lasso.ts';
import { icon } from '../../tools/kit/icons.ts';

type Viewport = ReturnType<typeof createViewport>;

export const clampRange = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Mounts the bar into root; returns the function that places (or hides) it for the current selection. */
export function createSelbar(root: HTMLElement, lasso: LassoTool, vp: Viewport): () => void {
  const selbar = document.createElement('div');
  selbar.className = 'pn-selbar';
  selbar.hidden = true;
  const btn = (ic: 'trash' | 'plus' | 'highlighter', label: string, fn: () => void): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pn-selbar-btn';
    b.append(icon(ic, 18), document.createTextNode(label));
    b.addEventListener('click', fn);
    return b;
  };
  const del = btn('trash', 'Delete', () => lasso.deleteSelection());
  const dup = btn('plus', 'Duplicate', () => lasso.duplicateSelection());
  // Only offered when the selection holds highlighter ink.
  const markers = btn('highlighter', 'Delete markers', () => lasso.deleteMarkers());
  selbar.append(del, dup, markers);
  root.append(selbar);
  return function placeSelbar(): void {
    const sel = lasso.selection();
    selbar.hidden = !sel;
    if (!sel) return;
    markers.hidden = !lasso.hasMarkers();
    const r = vp.viewRect(sel.bounds);
    const s = { x: (r.x - vp.x) * vp.zoom, y: (r.y - vp.y) * vp.zoom };
    const w = r.w * vp.zoom;
    const h = r.h * vp.zoom;
    const bw = selbar.offsetWidth || 280;
    const above = s.y - 56;
    selbar.style.left = `${clampRange(s.x + w / 2 - bw / 2, 8, vp.width - bw - 8)}px`;
    selbar.style.top = `${above > 112 ? above : Math.min(s.y + h + 12, vp.height - 56)}px`;
  };
}

// The floating "Delete" bar above (or below) a lasso selection.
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
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'pn-selbar-btn';
  del.append(icon('trash', 18), document.createTextNode('Delete'));
  del.addEventListener('click', () => lasso.deleteSelection());
  selbar.append(del);
  root.append(selbar);
  return function placeSelbar(): void {
    const sel = lasso.selection();
    selbar.hidden = !sel;
    if (!sel) return;
    const r = vp.viewRect(sel.bounds);
    const s = { x: (r.x - vp.x) * vp.zoom, y: (r.y - vp.y) * vp.zoom };
    const w = r.w * vp.zoom;
    const h = r.h * vp.zoom;
    const bw = selbar.offsetWidth || 96;
    const above = s.y - 56;
    selbar.style.left = `${clampRange(s.x + w / 2 - bw / 2, 8, vp.width - bw - 8)}px`;
    selbar.style.top = `${above > 112 ? above : Math.min(s.y + h + 12, vp.height - 56)}px`;
  };
}

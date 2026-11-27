// Dirty-rect bookkeeping of the renderer's patch layer, and the debug flash of redrawn areas.
import type { InkDoc, InkLayer, Item, Rect } from '../../core/types.ts';
import { inflateRect, rectsIntersect, unionRect } from '../../core/geometry.ts';
import { pageOrigin } from '../../core/layout.ts';

/** World rect waiting to be redrawn into the patch layer. */
export interface DirtyRect {
  r: Rect;
  l: InkLayer;
}

/** A redrawn world rect shown on the overlay for a moment (debug "show dirty"). */
export interface DirtyFlash {
  r: Rect;
  t: number;
  l: InkLayer;
}

/** Queues r, merging it into an overlapping entry; more than `max` entries collapse into one union. */
export function pushDirty(queue: DirtyRect[], l: InkLayer, r: Rect | null | undefined, max: number): void {
  if (!r || !(r.w >= 0 && r.h >= 0)) return;
  for (let i = 0; i < queue.length; i++)
    if (rectsIntersect(queue[i].r, r)) {
      queue[i].r = unionRect(queue[i].r, r);
      return;
    }
  queue.push({ r: { x: r.x, y: r.y, w: r.w, h: r.h }, l });
  if (queue.length > max) {
    let u: Rect | null = null;
    for (const d of queue) u = unionRect(u, d.r);
    queue.length = 0;
    queue.push({ r: u as Rect, l });
  }
}

/** World rect a stroke covers on page `pageIndex` (2 units of margin), or null. */
export function itemDirtyRect(doc: InkDoc, pageIndex: number, item: Item): Rect | null {
  if (pageIndex < 0 || item.kind !== 'stroke') return null;
  const o = pageOrigin(doc, pageIndex);
  return inflateRect({ x: item.bbox.x + o.x, y: item.bbox.y + o.y, w: item.bbox.w, h: item.bbox.h }, 2);
}

/** Records a patched world rect: merged into the first one it overlaps, else appended. */
export function addPatched(patched: Rect[], r: Rect): void {
  let merged = false;
  for (let i = 0; i < patched.length; i++)
    if (rectsIntersect(patched[i], r)) {
      patched[i] = unionRect(patched[i], r);
      merged = true;
      break;
    }
  if (!merged) patched.push(r);
}

const FLASH_RGB: Record<InkLayer, string> = {
  glowmul: '170, 90, 255',
  glowadd: '170, 90, 255',
  glow: '200, 120, 255',
  normal: '255, 64, 64',
  multiply: '64, 160, 255',
  add: '255, 190, 0',
};

/** Fading boxes over recently redrawn areas; ctx is world -> device. */
export function drawDirtyFlashes(
  c: CanvasRenderingContext2D,
  flashes: readonly DirtyFlash[],
  now: number,
  zoom: number,
  flashMs: number,
): void {
  const D = FLASH_RGB;
  c.lineWidth = 1 / zoom;
  for (const f of flashes) {
    const a = 1 - (now - f.t) / flashMs;
    c.fillStyle = `rgba(${D[f.l]}, ${0.12 * a})`;
    c.strokeStyle = `rgba(${D[f.l]}, ${0.7 * a})`;
    c.fillRect(f.r.x, f.r.y, f.r.w, f.r.h);
    c.strokeRect(f.r.x, f.r.y, f.r.w, f.r.h);
  }
}

// Live ink and overlay callbacks of the renderer, and the hidden-id set diff.
import type { LiveInk, Rect } from '../../core/types.ts';
import { rectsIntersect } from '../../core/geometry.ts';

/** Draws on the overlay canvas; ctx is world -> device. */
export type OverlayDraw<V> = (ctx: CanvasRenderingContext2D, vp: V) => void;

/** True when some live ink's bounds touch r (its pixels there are still in flux). */
export function liveTouches<V>(lives: readonly LiveInk<V>[], r: Rect): boolean {
  for (const live of lives) {
    const b = live.bounds();
    if (b && rectsIntersect(b, r)) return true;
  }
  return false;
}

/** Runs each overlay callback in its own save/restore. */
export function drawOverlays<V>(c: CanvasRenderingContext2D, overlays: readonly OverlayDraw<V>[], vp: V): void {
  for (const d of overlays) {
    c.save();
    d(c, vp);
    c.restore();
  }
}

/** Ids hidden before and not now, then ids hidden now and not before. */
export function hiddenChanges(prev: ReadonlySet<string>, next: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const id of prev) if (!next.has(id)) out.push(id);
  for (const id of next) if (!prev.has(id)) out.push(id);
  return out;
}

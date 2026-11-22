import type { Item, Rect } from '../core/types.ts';
import type { Blend } from '../core/paint.ts';
import { drawItems } from './strokes.ts';

/**
 * Draws one layer of a page's strokes (ctx in world space). `origin` is the page's top-left in world space; `clip`
 * (world space, usually the page rect) both clips the drawing and narrows `area` before culling. Returns the number
 * of strokes drawn, 0 when area and clip do not overlap.
 */
export function drawPageInk(
  ctx: CanvasRenderingContext2D,
  items: Iterable<Item>,
  origin: { x: number; y: number },
  clip: Rect | null,
  layer: Blend,
  hidden: ReadonlySet<string> | null | undefined,
  area: Rect,
): number {
  let x0 = area.x,
    y0 = area.y,
    x1 = area.x + area.w,
    y1 = area.y + area.h;
  if (clip) {
    x0 = Math.max(x0, clip.x);
    y0 = Math.max(y0, clip.y);
    x1 = Math.min(x1, clip.x + clip.w);
    y1 = Math.min(y1, clip.y + clip.h);
  }
  if (x1 < x0 || y1 < y0) return 0;
  const cull: Rect = { x: x0 - origin.x, y: y0 - origin.y, w: x1 - x0, h: y1 - y0 };
  ctx.save();
  ctx.translate(origin.x, origin.y);
  if (clip) {
    ctx.beginPath();
    ctx.rect(clip.x - origin.x, clip.y - origin.y, clip.w, clip.h);
    ctx.clip();
  }
  const n = drawItems(ctx, items, layer, hidden, cull);
  ctx.restore();
  return n;
}

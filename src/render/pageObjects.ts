import { contentSize, fontOf, objectsHidden, objectsOf, type PageObject } from '../core/objects.ts';
import type { Page } from '../core/types.ts';
import { turnsRight } from '../core/layout.ts';
import { dataImage } from './pageImage.ts';
import { layoutText } from './textLayout.ts';

/** Color of [[wiki link]] text. */
export const LINK_COLOR = '#2563eb';

/** Draws one object; ctx is in page coords. `scale` = device px per page unit (small pictures use a thumbnail). */
export function drawObject(
  ctx: CanvasRenderingContext2D,
  o: PageObject,
  page: Page,
  W: number,
  H: number,
  onLoad?: () => void,
  scale = Infinity,
): void {
  ctx.save();
  if (o.turned && turnsRight()) {
    ctx.translate(o.x, o.y + o.h);
    ctx.rotate(-Math.PI / 2);
  } else if (o.turned) {
    ctx.translate(o.x + o.w, o.y);
    ctx.rotate(Math.PI / 2);
  } else ctx.translate(o.x, o.y);
  const box = contentSize(o);
  if (o.type === 'image') {
    const im = dataImage(o.data, onLoad, box.w * scale);
    if (im) ctx.drawImage(im, 0, 0, box.w, box.h);
  } else {
    const t = layoutText(o, page, W, H);
    ctx.textBaseline = 'alphabetic';
    t.lines.forEach((line, i) => {
      const base = t.baselines[i];
      for (const seg of line) {
        ctx.font = fontOf(o, 1, seg);
        ctx.fillStyle = seg.link ? LINK_COLOR : o.color;
        ctx.fillText(seg.text, seg.x, base);
        if (o.underline || seg.u || seg.link)
          ctx.fillRect(seg.x, base + o.size * 0.12, seg.w, Math.max(0.6, o.size * 0.06));
      }
    });
  }
  ctx.restore();
}

/** All objects of a page, clipped to it; ctx is in page coords. */
export function drawPageObjects(
  ctx: CanvasRenderingContext2D,
  page: Page,
  W: number,
  H: number,
  onLoad?: () => void,
  scale = Infinity,
): void {
  const list = objectsOf(page);
  if (list.length === 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();
  for (const o of list) if (!objectsHidden.has(o.id)) drawObject(ctx, o, page, W, H, onLoad, scale);
  ctx.restore();
}

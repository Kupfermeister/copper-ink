import type { Command, Page, Point, Rect, Unsub } from '../core/types.ts';
import { CompositeCommand } from '../core/commands/composite.ts';
import { AddPageCommand } from '../core/commands/pages.ts';
import { newId } from '../core/doc.ts';
import { locate, pageOrigin } from '../core/layout.ts';
import { SetObjectsCommand, objectsOf, type ImageObject } from '../core/objects.ts';
import { storeTheme, themeOf } from '../core/theme.ts';
import { renderPageToCanvas } from '../render/staticRender.ts';
import type { InputPoint, Tool, ToolContext } from './tool.ts';

export const MIN_SNIP_SIDE = 24;
export const SNIP_MAX_PX = 1600;
export const SNIP_MARGIN = 40;
export const SNIP_ACCENT = '59, 130, 246';

interface SnipStart {
  page: Page;
  index: number;
  local: Point;
}

/**
 * Screenshots inside the editor: drag a rectangle over a page and what is under it, ink included, lands as an image
 * on the next page in reading order; at the end a new page is made below.
 */
export function createSnipTool(ctx: ToolContext, say: (text: string) => void): Tool {
  const { doc, vp, renderer } = ctx;
  let start: SnipStart | null = null;
  let box: Rect | null = null;
  let unsub: Unsub | null = null;

  const draw = (c: CanvasRenderingContext2D, view: { zoom: number }): void => {
    if (!start || !box) return;
    const o = pageOrigin(doc, start.index);
    const px = 1 / view.zoom;
    c.save();
    c.translate(o.x, o.y);
    c.fillStyle = `rgba(${SNIP_ACCENT}, 0.14)`;
    c.fillRect(box.x, box.y, box.w, box.h);
    c.lineWidth = 2 * px;
    c.setLineDash([7 * px, 5 * px]);
    c.strokeStyle = `rgb(${SNIP_ACCENT})`;
    c.strokeRect(box.x, box.y, box.w, box.h);
    c.restore();
  };

  const clampTo = (v: number, hi: number): number => Math.max(0, Math.min(hi, v));
  const rectOf = (a: Point, b: Point): Rect => {
    const { pageWidth: W, pageHeight: H } = doc.data;
    const x0 = clampTo(Math.min(a.x, b.x), W);
    const x1 = clampTo(Math.max(a.x, b.x), W);
    const y0 = clampTo(Math.min(a.y, b.y), H);
    const y1 = clampTo(Math.max(a.y, b.y), H);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  };

  function localOf(p: InputPoint): Point | null {
    if (!start) return null;
    const o = pageOrigin(doc, start.index);
    return { x: p.x - o.x, y: p.y - o.y };
  }

  function finish(): void {
    const s = start;
    const r = box;
    start = null;
    box = null;
    unsub?.();
    unsub = null;
    renderer.requestOverlay();
    if (!s || !r || r.w < MIN_SNIP_SIDE || r.h < MIN_SNIP_SIDE) return;

    // The region at up to SNIP_MAX_PX wide, then upright as seen on screen (turned pages are turned).
    const pxW = Math.min(SNIP_MAX_PX, Math.max(200, r.w * 2));
    const flat = renderPageToCanvas(doc, s.index, pxW, 1, ctx.settings().additiveDark, r);
    let out = flat;
    if (vp.turned) {
      out = document.createElement('canvas');
      out.width = flat.height;
      out.height = flat.width;
      const c = out.getContext('2d') as CanvasRenderingContext2D;
      if (vp.turnedRight) {
        c.translate(out.width, 0);
        c.rotate(Math.PI / 2);
      } else {
        c.translate(0, out.height);
        c.rotate(-Math.PI / 2);
      }
      c.drawImage(flat, 0, 0);
    }
    const data = out.toDataURL('image/jpeg', 0.92);
    const px = out.width;
    const py = out.height;
    out.width = out.height = 0;
    if (out !== flat) flat.width = flat.height = 0;

    // Reading order: columns left to right, each top to bottom.
    const order = doc.data.pages.slice().sort((a, b) => a.col - b.col || a.row - b.row);
    const next = order[order.indexOf(s.page) + 1];
    const cmds: Command[] = [];
    let target: Page | undefined = next;
    if (!next) {
      const last = order[order.length - 1] as Page;
      const add = new AddPageCommand(last.id, 'below', last.paper);
      const stored = storeTheme(themeOf(last));
      if (stored) add.page.extra.theme = stored;
      cmds.push(add);
      target = add.page;
    }
    const page = target as Page;

    // Top left of the page, as wide as the shot but never wider than the page allows.
    const { pageWidth: W, pageHeight: H } = doc.data;
    const turned = vp.turned;
    const across = turned ? H : W;
    const wide = Math.min(r.w, across - 2 * SNIP_MARGIN);
    const high = (wide * py) / px;
    const w = turned ? high : wide;
    const h = turned ? wide : high;
    const x = turned && !vp.turnedRight ? W - SNIP_MARGIN - w : SNIP_MARGIN;
    const y = vp.turnedRight ? H - SNIP_MARGIN - h : SNIP_MARGIN;
    const obj: ImageObject = { type: 'image', id: newId(), x, y, w, h, turned, data, px, py };
    cmds.push(new SetObjectsCommand('Screenshot', page.id, [...objectsOf(page), obj]));
    ctx.history.exec(new CompositeCommand('Screenshot', cmds));
    say(next ? 'Screenshot on the next page' : 'Screenshot on a new page below');
  }

  return {
    id: 'snip',
    label: 'Screenshot',
    icon: 'scan',
    ui: { color: false, sizes: false },
    activate() {},
    deactivate() {
      this.cancel();
    },
    down(pts) {
      const p = pts[0];
      if (!p) return;
      const hit = locate(doc, p);
      if (!hit) return;
      start = { page: hit.page, index: hit.index, local: hit.local };
      box = { x: hit.local.x, y: hit.local.y, w: 0, h: 0 };
      unsub = renderer.addOverlay(draw);
    },
    move(pts) {
      const p = pts[pts.length - 1];
      const l = p && localOf(p);
      if (!start || !l) return;
      box = rectOf(start.local, l);
      renderer.requestOverlay();
    },
    up(pts) {
      const p = pts[pts.length - 1];
      const l = p && localOf(p);
      if (start && l) box = rectOf(start.local, l);
      finish();
    },
    cancel() {
      start = null;
      box = null;
      unsub?.();
      unsub = null;
      renderer.requestOverlay();
    },
  };
}

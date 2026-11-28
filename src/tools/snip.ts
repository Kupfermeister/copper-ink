import type { Page, Point, Rect, Unsub } from '../core/types.ts';
import { newId } from '../core/doc.ts';
import { locate, pageOrigin } from '../core/layout.ts';
import { SetObjectsCommand, objectsOf, type ImageObject } from '../core/objects.ts';
import { renderPageToCanvas } from '../render/staticRender.ts';
import type { InputPoint, Tool, ToolContext } from './tool.ts';

export const MIN_SNIP_SIDE = 24;
export const SNIP_MAX_PX = 3200;
/** Device px of the shot per device px it covers on screen (sharper than the screen, so zooming in stays crisp). */
export const SNIP_OVERSAMPLE = 2;
export const SNIP_MARGIN = 40;
export const SNIP_ACCENT = '59, 130, 246';

interface SnipStart {
  page: Page;
  index: number;
  local: Point;
}

export interface SnipTool extends Tool {
  /** Called with the new image once a shot is placed. */
  onPlaced: (pageId: string, id: string) => void;
}

/**
 * Screenshots inside the editor: drag a rectangle over a page and what is under it, ink included, lands as an image
 * right there, on top of what it shows (selected, to be dragged where it should go).
 */
export function createSnipTool(ctx: ToolContext, say: (text: string) => void): SnipTool {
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

    // The region as sharp as the screen showed it (times SNIP_OVERSAMPLE), at most SNIP_MAX_PX wide.
    const pxW = Math.min(SNIP_MAX_PX, Math.max(400, r.w * vp.zoom * vp.dpr * SNIP_OVERSAMPLE));
    const flat = renderPageToCanvas(doc, s.index, pxW, 1, ctx.settings().additiveDark, r);
    const data = flat.toDataURL('image/jpeg', 0.95);
    const px = flat.width;
    const py = flat.height;
    flat.width = flat.height = 0;
    // Where it was taken, in page coords (on turned pages too: the picture is the page region as it is).
    const obj: ImageObject = { type: 'image', id: newId(), x: r.x, y: r.y, w: r.w, h: r.h, turned: false, data, px, py };
    ctx.history.exec(new SetObjectsCommand('Screenshot', s.page.id, [...objectsOf(s.page), obj]));
    say('Screenshot placed: drag it where it should go');
    tool.onPlaced(s.page.id, obj.id);
  }

  const tool: SnipTool = {
    onPlaced: () => {},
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
  return tool;
}

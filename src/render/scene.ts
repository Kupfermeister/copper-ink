import type { InkDoc, LiveInk, Rect } from '../core/types.ts';
import type { SoloLayer } from '../settings/types.ts';
import { rectsIntersect, inflateRect } from '../core/geometry.ts';
import { pageRect, pageOrigin } from '../core/layout.ts';
import { BLEND_ORDER } from '../core/paint.ts';
import { themeOf } from '../core/theme.ts';
import { pageImage } from './pageImage.ts';
import { drawPageInk } from './pageInk.ts';
import { drawPageObjects } from './pageObjects.ts';
import { PAPER_SHADOW_EXTENT, drawPaper } from './paper.ts';
import { hasLayer } from './strokes.ts';

/** Offscreen canvases reused across frames for the blended ink layers. */
export interface Scratch {
  a: HTMLCanvasElement | null;
  b: HTMLCanvasElement | null;
}

/** World -> device transform [a, b, c, d, e, f] as for setTransform. */
export type SceneMatrix = readonly number[];

export interface SceneOptions<V = unknown> {
  hidden: ReadonlySet<string> | null | undefined;
  additiveDark: number;
  solo: SoloLayer;
  lives: readonly LiveInk<V>[];
  vp: V | null;
  dpr: number;
  /** Per page index: callback for when its image finishes loading. */
  onLoad: (index: number) => (() => void) | undefined;
  scratch: Scratch;
}

export interface VisiblePage {
  i: number;
  r: Rect | null;
}

export function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Copper Ink: canvas 2D context unavailable');
  return ctx;
}

/** Never shrinks: a smaller request keeps the bigger canvas. */
export function growCanvas(canvas: HTMLCanvasElement | null, w: number, h: number): HTMLCanvasElement {
  const c = canvas ?? document.createElement('canvas');
  if (c.width < w) c.width = w;
  if (c.height < h) c.height = h;
  return c;
}

export function freeScratch(s: Scratch): void {
  for (const c of [s.a, s.b]) if (c) c.width = c.height = 0;
  s.a = s.b = null;
}

/** Pages whose rect (plus shadow) meets `area`; the canvas layout yields page 0 with a null rect. */
export function visiblePages(doc: InkDoc, area: Rect): VisiblePage[] {
  const out: VisiblePage[] = [];
  if (doc.layout === 'canvas') {
    if (doc.data.pages.length > 0) out.push({ i: 0, r: null });
    return out;
  }
  for (let i = 0; i < doc.data.pages.length; i++) {
    const r = pageRect(doc, i);
    // pageRect is non-null outside the canvas layout.
    if (rectsIntersect(inflateRect(r as Rect, PAPER_SHADOW_EXTENT), area)) out.push({ i, r });
  }
  return out;
}

export function hasContent(doc: InkDoc, area: Rect): boolean {
  if (doc.layout === 'canvas') return doc.data.pages.length > 0;
  for (let i = 0; i < doc.data.pages.length; i++)
    if (rectsIntersect(inflateRect(pageRect(doc, i) as Rect, PAPER_SHADOW_EXTENT), area)) return true;
  return false;
}

/**
 * Draws world rect `area` into ctx: paper, page images and objects, then each ink layer. `m` maps world -> device;
 * `dev` is the device-px rect being drawn (the blend layers are composed through scratch canvases of its size).
 * Returns the number of strokes drawn.
 */
export function drawScene<V>(
  ctx: CanvasRenderingContext2D,
  doc: InkDoc,
  area: Rect,
  m: SceneMatrix,
  dev: Rect,
  opts: SceneOptions<V>,
): number {
  const scale = Math.hypot(m[0], m[1]),
    zoom = scale / opts.dpr,
    pages = visiblePages(doc, area),
    showPaper = opts.solo === 'all' || opts.solo === 'paper';
  ctx.save();
  ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
  if (showPaper)
    for (const { i, r } of pages) {
      const page = doc.data.pages[i];
      drawPaper(ctx, r, page.paper, area, zoom, r !== null, themeOf(page));
      if (!r) continue;
      const onLoad = opts.onLoad(i);
      const img = pageImage(page, onLoad, r.w * scale);
      if (img) ctx.drawImage(img, r.x, r.y, r.w, r.h);
      ctx.save();
      ctx.translate(r.x, r.y);
      drawPageObjects(ctx, page, r.w, r.h, onLoad);
      ctx.restore();
    }
  ctx.restore();

  let drawn = 0;
  const w = Math.max(1, Math.ceil(dev.w)),
    h = Math.max(1, Math.ceil(dev.h));
  for (const layer of BLEND_ORDER) {
    if (opts.solo !== 'all' && opts.solo !== layer) continue;
    const inkPages = pages.filter(({ i }) => hasLayer(doc.data.pages[i].items, layer));
    const lives = opts.lives.filter((l) => {
      if (l.layer !== layer) return false;
      const b = l.bounds();
      return !!b && rectsIntersect(b, area);
    });
    if (inkPages.length === 0 && lives.length === 0) continue;

    const paint = (c: CanvasRenderingContext2D, dx: number, dy: number): void => {
      c.setTransform(m[0], m[1], m[2], m[3], m[4] - dx, m[5] - dy);
      for (const { i, r } of inkPages)
        drawn += drawPageInk(c, doc.data.pages[i].items, pageOrigin(doc, i), r, layer, opts.hidden, area);
      for (const l of lives) {
        c.save();
        if (opts.vp) l.draw(c, opts.vp);
        c.restore();
      }
    };

    if (layer === 'normal') {
      ctx.save();
      paint(ctx, 0, 0);
      ctx.restore();
      continue;
    }

    opts.scratch.a = growCanvas(opts.scratch.a, w, h);
    const a = context2d(opts.scratch.a);
    a.setTransform(1, 0, 0, 1, 0, 0);
    a.globalCompositeOperation = 'source-over';
    a.clearRect(0, 0, w, h);
    a.save();
    paint(a, dev.x, dev.y);
    a.restore();
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (layer === 'add') {
      // Additive ink darkens what lies below first (multiply by a gray mask of its coverage), then adds itself.
      opts.scratch.b = growCanvas(opts.scratch.b, w, h);
      const b = context2d(opts.scratch.b);
      const g = Math.round(255 * (1 - opts.additiveDark));
      b.setTransform(1, 0, 0, 1, 0, 0);
      b.globalCompositeOperation = 'source-over';
      b.clearRect(0, 0, w, h);
      b.drawImage(opts.scratch.a, 0, 0, w, h, 0, 0, w, h);
      b.globalCompositeOperation = 'source-in';
      b.fillStyle = `rgb(${g},${g},${g})`;
      b.fillRect(0, 0, w, h);
      b.globalCompositeOperation = 'source-over';
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(opts.scratch.b, 0, 0, w, h, dev.x, dev.y, w, h);
      ctx.globalCompositeOperation = 'lighter';
    } else ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(opts.scratch.a, 0, 0, w, h, dev.x, dev.y, w, h);
    ctx.restore();
  }
  return drawn;
}

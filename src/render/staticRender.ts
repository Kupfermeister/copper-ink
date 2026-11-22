import type { InkDoc, Rect } from '../core/types.ts';
import { inflateRect } from '../core/geometry.ts';
import { contentBounds, pageSize } from '../core/layout.ts';
import { themeOf } from '../core/theme.ts';
import { pageImage } from './pageImage.ts';
import { drawPageInk } from './pageInk.ts';
import { drawPageObjects } from './pageObjects.ts';
import { drawPaper } from './paper.ts';
import { hasLayer } from './strokes.ts';

/** iOS refuses canvases above 16 Mpx (and caps total canvas memory); keep sides under every browser's limit too. */
const MAX_PIXELS = 16777216;
const MAX_SIDE = 16384;
const ORIGIN = { x: 0, y: 0 };

/** Area to render, in the page's local coords: the page, or content bounds + margin (min 1 page-width wide). */
function renderRegion(doc: InkDoc, pageIndex: number): Rect {
  const { pageWidth } = doc.data;
  if (doc.layout === 'pages') {
    const s = pageSize(doc, doc.data.pages[pageIndex]);
    return { x: 0, y: 0, w: s.w, h: s.h };
  }
  const r = inflateRect(contentBounds(doc), 24);
  return r.w >= pageWidth ? r : { x: r.x - (pageWidth - r.w) / 2, y: r.y, w: pageWidth, h: r.h };
}

/**
 * Renders one page (paper + ink) to a new canvas `cssWidth` CSS px wide; height follows the aspect of
 * `area` (default: the page's render region). Caller frees it (width = height = 0).
 */
export function renderPageToCanvas(
  doc: InkDoc,
  pageIndex: number,
  cssWidth: number,
  dpr: number,
  additiveDark = 0.2,
  area?: Rect,
): HTMLCanvasElement {
  const page = doc.data.pages[pageIndex];
  if (!page) throw new RangeError(`Copper Ink: page ${pageIndex} does not exist`);
  const region = renderRegion(doc, pageIndex);
  const view = area ?? region;
  const cssW = Math.max(1, cssWidth);
  const cssH = Math.max(1, (cssW * view.h) / view.w);
  const scale = Math.min(
    dpr > 0 ? dpr : 1,
    Math.sqrt(MAX_PIXELS / (cssW * cssH)),
    MAX_SIDE / cssW,
    MAX_SIDE / cssH,
  );

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(cssW * scale));
  canvas.height = Math.max(1, Math.round(cssH * scale));
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = canvas.height = 0;
    throw new Error('Copper Ink: canvas 2D context unavailable');
  }

  const zoom = cssW / view.w;
  const s = zoom * scale;
  ctx.setTransform(s, 0, 0, s, -view.x * s, -view.y * s);
  const bounds = doc.layout === 'pages' ? region : null;
  drawPaper(ctx, bounds, page.paper, view, zoom, false, themeOf(page));
  const im = pageImage(page);
  if (im) ctx.drawImage(im, region.x, region.y, region.w, region.h);
  if (doc.layout === 'pages') drawPageObjects(ctx, page, region.w, region.h);
  drawPageInk(ctx, page.items, ORIGIN, bounds, 'normal', null, view);
  // Multiply and additive ink: drawn on their own bitmap (strokes overwrite each other), then blended in.
  for (const layer of ['multiply', 'add'] as const) {
    if (!hasLayer(page.items, layer)) continue;
    const top = document.createElement('canvas');
    top.width = canvas.width;
    top.height = canvas.height;
    const tctx = top.getContext('2d');
    if (!tctx) continue;
    tctx.setTransform(s, 0, 0, s, -view.x * s, -view.y * s);
    drawPageInk(tctx, page.items, ORIGIN, bounds, layer, null, view);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (layer === 'add') {
      // Additive ink first darkens what is below it a little, as on screen.
      const shade = document.createElement('canvas');
      shade.width = canvas.width;
      shade.height = canvas.height;
      const sctx = shade.getContext('2d');
      if (sctx) {
        const g = Math.round(255 * (1 - additiveDark));
        sctx.drawImage(top, 0, 0);
        sctx.globalCompositeOperation = 'source-in';
        sctx.fillStyle = `rgb(${g},${g},${g})`;
        sctx.fillRect(0, 0, shade.width, shade.height);
        ctx.globalCompositeOperation = 'multiply';
        ctx.drawImage(shade, 0, 0);
      }
      shade.width = shade.height = 0;
    }
    ctx.globalCompositeOperation = layer === 'multiply' ? 'multiply' : 'lighter';
    ctx.drawImage(top, 0, 0);
    ctx.restore();
    top.width = top.height = 0;
  }
  return canvas;
}

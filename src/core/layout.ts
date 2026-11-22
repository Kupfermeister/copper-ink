import type { InkDoc, Page, Point, Rect } from './types.ts';
import { unionRect } from './geometry.ts';

/** Gap between grid tracks (both axes), world units. */
const PAGE_GAP = 16;

/**
 * Pages sit in a grid whose tracks size themselves: a column is as wide as its widest page, a row as tall as its
 * tallest. Every page has the same size (doc.pageWidth x pageHeight).
 */
export interface Grid {
  colX: number[];
  colW: number[];
  rowY: number[];
  rowH: number[];
}

export interface Located {
  page: Page;
  index: number;
  local: Point;
}

export const gridCache = new WeakMap<InkDoc, { hash: number; n: number; grid: Grid }>();
export const turnedDocs = new WeakSet<InkDoc>();

/**
 * Turned pages are shown rotated 90° left (Viewport): next-row pages must then come out below on screen and next-column
 * ones to the right, which in world space means rows run along -x and columns along +y.
 */
export function setTurned(doc: InkDoc, on: boolean, right = false): void {
  if (on && doc.layout === 'pages') turnedDocs.add(doc);
  else turnedDocs.delete(doc);
  if (on && right) rightDocs.add(doc);
  else rightDocs.delete(doc);
  turnRight = on && right;
  gridCache.delete(doc);
}

export const isTurned = (doc: InkDoc): boolean => turnedDocs.has(doc);
/** Turned 90° right instead of left: rows then run along +x and columns along -y. */
export const rightDocs = new WeakSet<InkDoc>();
export const isTurnedRight = (doc: InkDoc): boolean => turnedDocs.has(doc) && rightDocs.has(doc);
/** Direction of the last turn set (one editor at a time); objects use it to draw their content upright. */
let turnRight = false;
export const turnsRight = (): boolean => turnRight;

/** World offset from a page's rect to the grid cell (dc, dr) away. */
export function cellOffset(doc: InkDoc, r: Rect, dc: number, dr: number): Point {
  if (isTurnedRight(doc)) return { x: dr * (r.w + PAGE_GAP), y: -dc * (r.h + PAGE_GAP) };
  return isTurned(doc)
    ? { x: -dr * (r.w + PAGE_GAP), y: dc * (r.h + PAGE_GAP) }
    : { x: dc * (r.w + PAGE_GAP), y: dr * (r.h + PAGE_GAP) };
}

export function pageSize(doc: InkDoc, _page?: Page): { w: number; h: number } {
  return { w: doc.data.pageWidth, h: doc.data.pageHeight };
}

export function grid(doc: InkDoc): Grid {
  const pages = doc.data.pages;
  let hash = 17;
  for (const p of pages) hash = (hash * 31 + p.col * 7919 + p.row * 104729) | 0;
  const hit = gridCache.get(doc);
  if (hit && hit.hash === hash && hit.n === pages.length) return hit.grid;
  const colW: number[] = [];
  const rowH: number[] = [];
  for (const p of pages) {
    const s = pageSize(doc, p);
    const turned = isTurned(doc);
    colW[p.col] = Math.max(colW[p.col] ?? 0, turned ? s.h : s.w);
    rowH[p.row] = Math.max(rowH[p.row] ?? 0, turned ? s.w : s.h);
  }
  // Fills holes (sparse slots) with 0 as a side effect.
  const track = (sizes: number[], gap: number): number[] => {
    const at: number[] = [];
    let x = 0;
    for (let i = 0; i < sizes.length; i++) {
      at[i] = x;
      if (sizes[i]) x += sizes[i] + gap;
      else sizes[i] = 0;
    }
    return at;
  };
  const g: Grid = { colX: track(colW, PAGE_GAP), colW, rowY: track(rowH, PAGE_GAP), rowH };
  gridCache.set(doc, { hash, n: pages.length, grid: g });
  return g;
}

/** World position of a page's top-left. Canvas: (0,0). */
export function pageOrigin(doc: InkDoc, index: number): Point {
  const p = doc.data.pages[index];
  if (doc.layout === 'canvas' || !p) return { x: 0, y: 0 };
  const g = grid(doc);
  if (isTurnedRight(doc)) return { x: g.rowY[p.row], y: -g.colX[p.col] - pageSize(doc, p).h };
  return isTurned(doc)
    ? { x: -g.rowY[p.row] - pageSize(doc, p).w, y: g.colX[p.col] }
    : { x: g.colX[p.col] + (g.colW[p.col] - pageSize(doc, p).w) / 2, y: g.rowY[p.row] };
}

/** World rect of a page; null for the canvas layout (unbounded). */
export function pageRect(doc: InkDoc, index: number): Rect | null {
  const p = doc.data.pages[index];
  if (doc.layout === 'canvas' || !p) return null;
  const o = pageOrigin(doc, index);
  const s = pageSize(doc, p);
  return { x: o.x, y: o.y, w: s.w, h: s.h };
}

/** Page under a world point. Canvas: always page 0. Pages: null in gaps / outside pages (edges inclusive). */
export function locate(doc: InkDoc, world: Point): Located | null {
  const pages = doc.data.pages;
  if (doc.layout === 'canvas') return pages[0] ? { page: pages[0], index: 0, local: { x: world.x, y: world.y } } : null;
  for (let i = 0; i < pages.length; i++) {
    const r = pageRect(doc, i) as Rect;
    const lx = world.x - r.x;
    const ly = world.y - r.y;
    if (lx >= 0 && ly >= 0 && lx <= r.w && ly <= r.h) return { page: pages[i], index: i, local: { x: lx, y: ly } };
  }
  return null;
}

/** Pages: union of all page rects. Canvas: union of stroke bboxes, or {0,0,0,0} when empty. */
export function contentBounds(doc: InkDoc): Rect {
  let r: Rect | null = null;
  if (doc.layout === 'pages') {
    doc.data.pages.forEach((_, i) => {
      r = unionRect(r, pageRect(doc, i) as Rect);
    });
  } else {
    for (const it of doc.data.pages[0]?.items ?? []) if (it.kind === 'stroke') r = unionRect(r, it.bbox);
  }
  return r ?? { x: 0, y: 0, w: 0, h: 0 };
}

/** Index of the page nearest to a world point; 0 for canvas. */
export function pageIndexAt(doc: InkDoc, world: Point): number {
  if (doc.layout === 'canvas') return 0;
  let best = 0;
  let bestD = Infinity;
  doc.data.pages.forEach((_, i) => {
    const r = pageRect(doc, i) as Rect;
    const dx = Math.max(r.x - world.x, 0, world.x - r.x - r.w);
    const dy = Math.max(r.y - world.y, 0, world.y - r.y - r.h);
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

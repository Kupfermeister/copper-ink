// Whole-page pictures beneath the sharp tiles, so no page ever shows a white gap: a small blurry backup of every page,
// and a sharper one of the page in view and its neighbours. They are painted in bands within a frame budget into a
// new canvas, and only swapped in when complete.
import type { InkDoc, Rect } from '../../core/types.ts';
import type { Settings } from '../../settings/types.ts';
import type { createViewport } from '../viewport.ts';
import type { Scratch } from '../scene.ts';
import { inflateRect, rectsIntersect } from '../../core/geometry.ts';
import { pageIndexAt, pageRect } from '../../core/layout.ts';
import { PAPER_SHADOW_EXTENT } from '../paper.ts';
import { drawScene, freeScratch } from '../scene.ts';
import { context } from './canvases.ts';

type Viewport = ReturnType<typeof createViewport>;

/** Pixel cap of one sharp page picture (about 14 MB). */
export const BASE_MAX_PX = 3.5e6;
/** Pages either side of the one in view that get a sharp picture. */
export const BASE_NEIGHBOURS = 1;
/** Pixel cap of one backup, and of all backups together. */
export const BACKUP_MAX_PX = 3.5e5;
export const BACKUP_TOTAL_PX = 8e6;
/** Most pixels painted per band (one drawScene call). */
const BAND_PX = 4e5;
/**
 * A band is sized so it takes about this long (ms) by the time the last bands of this picture took: heavy pages are
 * painted in thin slices, so no single slice stalls a frame. While the view moves the slices are thinner still.
 */
const BAND_MS = 6;
const BAND_MS_MOVING = 1.5;
const MIN_ROWS = 4;
/** A sharp picture is redrawn at a new scale only when it is off by more than this ratio. */
const RESCALE_RATIO = 1.5;

interface Raster {
  id: string;
  /** World rect covered (the page plus its shadow). */
  r: Rect;
  s: number;
  /** Picture on screen (null until the first one is complete). */
  c: HTMLCanvasElement | null;
  /** Picture being painted, band by band; swapped in when `row` reaches its height. */
  next: HTMLCanvasElement | null;
  nextS: number;
  row: number;
  /** Small world rects changed since `c` was painted. */
  dirty: Rect[];
  /** Measured cost of painting this picture, ms per 1000 device px (starts with a guess). */
  msPerKpx: number;
  /** The whole picture needs painting again (content changed widely, or a page image loaded). */
  redo: boolean;
}

export interface BaseHost {
  doc: InkDoc;
  vp: Viewport;
  settings: () => Settings;
  hidden(): ReadonlySet<string>;
  onLoad(i: number): () => void;
}

export function createPageBase(h: BaseHost) {
  const { doc, vp } = h;
  const sharp = new Map<string, Raster>();
  const backup = new Map<string, Raster>();
  const scratch: Scratch = { a: null, b: null };

  const rectOf = (i: number): Rect | null => {
    const r = pageRect(doc, i);
    return r ? inflateRect(r, PAPER_SHADOW_EXTENT) : null;
  };
  const fitScale = (): number => (vp.width > 0 ? vp.fitZoom() * vp.dpr : 1);
  const sharpScale = (r: Rect): number => Math.max(0.05, Math.min(fitScale(), Math.sqrt(BASE_MAX_PX / (r.w * r.h))));
  function backupScale(r: Rect): number {
    const n = Math.max(1, doc.data.pages.length);
    const px = Math.min(BACKUP_MAX_PX, BACKUP_TOTAL_PX / n);
    return Math.max(0.02, Math.min(fitScale() / 2, Math.sqrt(px / (r.w * r.h))));
  }

  function midIndex(): number {
    return pageIndexAt(doc, vp.screenToWorld({ x: vp.width / 2, y: vp.height / 2 }));
  }

  function freeRaster(set: Map<string, Raster>, b: Raster): void {
    if (b.c) b.c.width = b.c.height = 0;
    if (b.next) b.next.width = b.next.height = 0;
    set.delete(b.id);
  }

  function ensure(set: Map<string, Raster>, i: number, s: number): void {
    const id = doc.data.pages[i].id;
    const r = rectOf(i);
    if (!r) return;
    const b = set.get(id);
    if (!b) {
      set.set(id, { id, r, s, c: null, next: null, nextS: s, row: 0, dirty: [], redo: true, msPerKpx: 0.1 });
      return;
    }
    b.r = r;
    if (!b.next && (s / b.s > RESCALE_RATIO || b.s / s > RESCALE_RATIO)) {
      b.s = s;
      b.redo = true;
    }
  }

  /** Matches the pictures to the pages: a backup for every page, sharp ones around the view. */
  function sync(): void {
    const n = doc.data.pages.length;
    if (doc.layout === 'canvas' || n === 0 || vp.width <= 0) return;
    const want = new Set<string>();
    const mid = midIndex();
    for (let i = Math.max(0, mid - BASE_NEIGHBOURS); i <= Math.min(n - 1, mid + BASE_NEIGHBOURS); i++) {
      want.add(doc.data.pages[i].id);
      ensure(sharp, i, sharpScale(rectOf(i) as Rect));
    }
    for (const b of [...sharp.values()]) if (!want.has(b.id)) freeRaster(sharp, b);
    const ids = new Set<string>();
    for (let i = 0; i < n; i++) {
      ids.add(doc.data.pages[i].id);
      const r = rectOf(i);
      if (r && !backup.has(doc.data.pages[i].id)) ensure(backup, i, backupScale(r));
    }
    for (const b of [...backup.values()]) if (!ids.has(b.id)) freeRaster(backup, b);
  }

  /** Paints device rect `dev` of a picture at scale s (world rect `r` at its origin). */
  function paintRect(c: HTMLCanvasElement, r: Rect, s: number, dev: Rect): void {
    const world = { x: r.x + dev.x / s, y: r.y + dev.y / s, w: dev.w / s, h: dev.h / s };
    const ctx = context(c);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(dev.x, dev.y, dev.w, dev.h);
    ctx.clip();
    ctx.clearRect(dev.x, dev.y, dev.w, dev.h);
    drawScene<Viewport>(ctx, doc, world, [s, 0, 0, s, -r.x * s, -r.y * s], dev, {
      hidden: h.hidden(),
      additiveDark: h.settings().additiveDark,
      solo: h.settings().debugOptions.soloLayer,
      lives: [],
      vp: null,
      dpr: vp.dpr,
      onLoad: h.onLoad,
      scratch,
    });
    ctx.restore();
  }

  /** One step of work on a picture; returns whether the picture on screen changed. */
  function step(b: Raster, moving: boolean): boolean {
    if (b.redo && !b.next) {
      const W = Math.max(1, Math.ceil(b.r.w * b.s));
      const H = Math.max(1, Math.ceil(b.r.h * b.s));
      b.next = document.createElement('canvas');
      b.next.width = W;
      b.next.height = H;
      b.nextS = b.s;
      b.row = 0;
      b.redo = false;
      b.dirty.length = 0;
    }
    if (b.next) {
      const W = b.next.width;
      const want = ((moving ? BAND_MS_MOVING : BAND_MS) / Math.max(1e-4, b.msPerKpx)) * 1000;
      const rows = Math.max(MIN_ROWS, Math.floor(Math.min(BAND_PX, want) / W));
      const y = b.row;
      const hgt = Math.min(rows, b.next.height - y);
      const t0 = performance.now();
      paintRect(b.next, b.r, b.nextS, { x: 0, y, w: W, h: hgt });
      const ms = performance.now() - t0;
      // Cost per pixel, smoothed (bands differ: a slice of margin is cheaper than one full of writing).
      b.msPerKpx = b.msPerKpx * 0.5 + ((ms / Math.max(1, W * hgt)) * 1000) * 0.5;
      b.row += hgt;
      if (b.row < b.next.height) return false;
      if (b.c) b.c.width = b.c.height = 0;
      b.c = b.next;
      b.next = null;
      return true;
    }
    if (b.c && b.dirty.length > 0) {
      const s = b.s;
      for (const d of b.dirty.splice(0)) {
        const x0 = Math.max(0, Math.floor((d.x - b.r.x) * s) - 1);
        const y0 = Math.max(0, Math.floor((d.y - b.r.y) * s) - 1);
        const x1 = Math.min(b.c.width, Math.ceil((d.x + d.w - b.r.x) * s) + 1);
        const y1 = Math.min(b.c.height, Math.ceil((d.y + d.h - b.r.y) * s) + 1);
        if (x1 > x0 && y1 > y0) paintRect(b.c, b.r, s, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      }
      return true;
    }
    return false;
  }

  const busy = (b: Raster): boolean => b.redo || !!b.next || b.dirty.length > 0;

  /** Pictures in work order: backups of visible pages without one, sharp ones (page in view first), other backups. */
  function order(): Raster[] {
    const view = vp.worldRect({ x: vp.x, y: vp.y, w: vp.width / vp.zoom, h: vp.height / vp.zoom });
    const seen = (b: Raster): boolean => rectsIntersect(b.r, view);
    const out: Raster[] = [];
    for (const b of backup.values()) if (!b.c && seen(b)) out.push(b);
    const mid = doc.data.pages[midIndex()]?.id;
    const s = [...sharp.values()].sort((a, b) => Number(b.id === mid) - Number(a.id === mid));
    out.push(...s);
    for (const b of backup.values()) if (b.c || !seen(b)) out.push(b);
    return out.filter(busy);
  }

  return {
    /**
     * Paints until `deadline`. While the view moves (`interacting`) only backups of visible pages that have none yet
     * are painted, so a gesture never waits for a big picture. Returns whether the picture on screen changed.
     */
    work(deadline: number, interacting: boolean): boolean {
      sync();
      let changed = false;
      for (const b of order()) {
        if (performance.now() >= deadline) break;
        if (interacting && (b.c || sharp.get(b.id) === b)) continue;
        while (busy(b) && performance.now() < deadline) if (step(b, interacting)) changed = true;
      }
      if (!this.pending()) freeScratch(scratch);
      return changed;
    },
    pending(): boolean {
      for (const b of sharp.values()) if (busy(b)) return true;
      for (const b of backup.values()) if (busy(b)) return true;
      return false;
    },
    /** Blits the pictures of the pages meeting world rect `view`; ctx holds the world -> device transform. */
    draw(ctx: CanvasRenderingContext2D, view: Rect, skip: (r: Rect) => boolean): void {
      for (const b of backup.values()) {
        if (!b.c || !rectsIntersect(b.r, view)) continue;
        const s = sharp.get(b.id);
        if ((s && s.c) || skip(b.r)) continue;
        ctx.drawImage(b.c, b.r.x, b.r.y, b.r.w, b.r.h);
      }
      for (const b of sharp.values())
        if (b.c && rectsIntersect(b.r, view) && !skip(b.r)) ctx.drawImage(b.c, b.r.x, b.r.y, b.r.w, b.r.h);
    },
    /** Content in world rect `r` changed (or all of every page). */
    invalidate(r?: Rect): void {
      for (const set of [sharp, backup])
        for (const b of set.values()) {
          if (r && !rectsIntersect(r, b.r)) continue;
          if (!r || b.dirty.length >= 8 || r.w * r.h > 0.25 * b.r.w * b.r.h) b.redo = true;
          else b.dirty.push(r);
          // A picture half painted misses this change: start it over.
          if (b.next && r) b.row = 0;
        }
    },
    invalidatePage(i: number): void {
      const id = doc.data.pages[i]?.id ?? '';
      for (const set of [sharp, backup]) {
        const b = set.get(id);
        if (b) b.redo = true;
      }
    },
    /** Page rects moved (pages added, removed or turned): pictures follow their page and are painted again. */
    relayout(): void {
      for (const set of [sharp, backup])
        for (const b of [...set.values()]) {
          const i = doc.pageIndex(b.id);
          const r = i >= 0 ? rectOf(i) : null;
          if (!r) freeRaster(set, b);
          else {
            b.r = r;
            b.redo = true;
          }
        }
    },
    bytes(): number {
      let n = 0;
      for (const set of [sharp, backup])
        for (const b of set.values()) {
          if (b.c) n += b.c.width * b.c.height * 4;
          if (b.next) n += b.next.width * b.next.height * 4;
        }
      return n;
    },
    destroy(): void {
      for (const set of [sharp, backup]) for (const b of [...set.values()]) freeRaster(set, b);
      freeScratch(scratch);
    },
  };
}

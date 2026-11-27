// Whole-page rasters of the page in view and its neighbours: always there beneath the sharp tiles, so a page never
// shows up empty and its background (paper, scan, objects) is loaded before it scrolls in.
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

/** Pixel cap of one page raster (about 14 MB). */
export const BASE_MAX_PX = 3.5e6;
/** Pages either side of the one in view that are kept rendered. */
export const BASE_NEIGHBOURS = 1;
/** A raster is redrawn at a new scale only when it is off by more than this ratio. */
const RESCALE_RATIO = 1.3;

interface Base {
  id: string;
  /** World rect covered (the page plus its shadow). */
  r: Rect;
  s: number;
  c: HTMLCanvasElement;
  ready: boolean;
  /** World rects still to redraw; 'all' = the whole page. */
  dirty: Rect[] | 'all';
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
  const bases = new Map<string, Base>();
  const scratch: Scratch = { a: null, b: null };

  function rectOf(i: number): Rect | null {
    const r = pageRect(doc, i);
    return r ? inflateRect(r, PAPER_SHADOW_EXTENT) : null;
  }

  /** Device px per world unit: the page at fit-to-width, capped in pixels. */
  function scaleFor(r: Rect): number {
    const fit = vp.width > 0 ? vp.fitZoom() * vp.dpr : 1;
    return Math.max(0.05, Math.min(fit, Math.sqrt(BASE_MAX_PX / (r.w * r.h))));
  }

  function wanted(): number[] {
    const n = doc.data.pages.length;
    if (doc.layout === 'canvas' || n === 0 || vp.width <= 0) return [];
    const mid = pageIndexAt(doc, vp.screenToWorld({ x: vp.width / 2, y: vp.height / 2 }));
    const out: number[] = [mid];
    for (let d = 1; d <= BASE_NEIGHBOURS; d++) {
      if (mid + d < n) out.push(mid + d);
      if (mid - d >= 0) out.push(mid - d);
    }
    return out;
  }

  function free(b: Base): void {
    b.c.width = b.c.height = 0;
    bases.delete(b.id);
  }

  /** Matches the rasters to the pages around the view; returns whether anything was added or dropped. */
  function sync(): boolean {
    const want = wanted();
    const ids = new Set(want.map((i) => doc.data.pages[i].id));
    let changed = false;
    for (const b of [...bases.values()])
      if (!ids.has(b.id)) {
        free(b);
        changed = true;
      }
    for (const i of want) {
      const id = doc.data.pages[i].id;
      const r = rectOf(i);
      if (!r) continue;
      const s = scaleFor(r);
      let b = bases.get(id);
      if (b) {
        b.r = r;
        if (s / b.s > RESCALE_RATIO || b.s / s > RESCALE_RATIO) {
          b.s = s;
          b.dirty = 'all';
        }
        continue;
      }
      b = { id, r, s, c: document.createElement('canvas'), ready: false, dirty: 'all' };
      bases.set(id, b);
      changed = true;
    }
    return changed;
  }

  /** Redraws world rect `area` (or the whole page) of a raster. */
  function paint(b: Base, area: Rect | null): void {
    const i = doc.pageIndex(b.id);
    if (i < 0) return;
    const s = b.s;
    const W = Math.max(1, Math.ceil(b.r.w * s));
    const H = Math.max(1, Math.ceil(b.r.h * s));
    const whole = !area || b.c.width !== W || b.c.height !== H;
    if (b.c.width !== W || b.c.height !== H) {
      // Drawn into a new canvas so the old picture stays up until this one is complete.
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      if (b.ready) b.c.width = b.c.height = 0;
      b.c = c;
    }
    let x0 = 0;
    let y0 = 0;
    let x1 = W;
    let y1 = H;
    if (!whole && area) {
      x0 = Math.max(0, Math.floor((area.x - b.r.x) * s) - 1);
      y0 = Math.max(0, Math.floor((area.y - b.r.y) * s) - 1);
      x1 = Math.min(W, Math.ceil((area.x + area.w - b.r.x) * s) + 1);
      y1 = Math.min(H, Math.ceil((area.y + area.h - b.r.y) * s) + 1);
      if (x1 <= x0 || y1 <= y0) return;
    }
    const dev = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    const world = { x: b.r.x + x0 / s, y: b.r.y + y0 / s, w: dev.w / s, h: dev.h / s };
    const ctx = context(b.c);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(dev.x, dev.y, dev.w, dev.h);
    ctx.clip();
    ctx.clearRect(dev.x, dev.y, dev.w, dev.h);
    drawScene<Viewport>(ctx, doc, world, [s, 0, 0, s, -b.r.x * s, -b.r.y * s], dev, {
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

  return {
    /**
     * Keeps the rasters up to date. A whole page is drawn only when the view is still, except the page in view when it
     * has none yet. Returns whether the picture changed.
     */
    work(interacting: boolean): boolean {
      sync();
      let made = false;
      const mid = wanted()[0];
      const midId = mid === undefined ? '' : doc.data.pages[mid].id;
      for (const b of bases.values()) {
        if (b.dirty === 'all') {
          if (interacting && (b.ready || b.id !== midId)) continue;
          paint(b, null);
          b.dirty = [];
          b.ready = true;
          made = true;
          // One whole page per frame.
          break;
        }
        if (b.dirty.length > 0) {
          for (const r of b.dirty.splice(0)) paint(b, r);
          made = true;
        }
      }
      if (!this.pending()) freeScratch(scratch);
      return made;
    },
    pending(): boolean {
      for (const b of bases.values()) if (b.dirty === 'all' || b.dirty.length > 0) return true;
      return false;
    },
    /** Blits the ready rasters; ctx must hold the world -> device transform. */
    draw(ctx: CanvasRenderingContext2D): void {
      for (const b of bases.values()) if (b.ready) ctx.drawImage(b.c, b.r.x, b.r.y, b.r.w, b.r.h);
    },
    /** Content in world rect `r` changed (or all of every page). */
    invalidate(r?: Rect): void {
      for (const b of bases.values()) {
        if (r && !rectsIntersect(r, b.r)) continue;
        if (!r || b.dirty === 'all') b.dirty = 'all';
        else if (b.dirty.length >= 8) b.dirty = 'all';
        else b.dirty.push(r);
      }
    },
    invalidatePage(i: number): void {
      const b = bases.get(doc.data.pages[i]?.id ?? '');
      if (b) b.dirty = 'all';
    },
    /** Page rects moved (pages added, removed or turned): rasters follow their page and redraw. */
    relayout(): void {
      for (const b of [...bases.values()]) {
        const i = doc.pageIndex(b.id);
        const r = i >= 0 ? rectOf(i) : null;
        if (!r) free(b);
        else {
          b.r = r;
          b.dirty = 'all';
        }
      }
    },
    bytes(): number {
      let n = 0;
      for (const b of bases.values()) n += b.c.width * b.c.height * 4;
      return n;
    },
    destroy(): void {
      for (const b of [...bases.values()]) free(b);
      freeScratch(scratch);
    },
  };
}

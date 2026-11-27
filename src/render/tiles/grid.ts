import type { Rect } from '../../core/types.ts';
import { MAX_COVER_CELLS, tileKey } from './keys.ts';

/** What the grid needs from its owner: canvas allocation, drawing a view rect into a tile, content probing, a clock. */
export interface TileHost<C> {
  create(px: number): C;
  free(c: C): void;
  draw(c: C, rect: Rect, scale: number): void;
  hasContent(rect: Rect): boolean;
  now(): number;
}

export interface TileView extends Rect {
  /** Device pixels per view unit. */
  scale: number;
  interacting: boolean;
  prefetch: boolean;
}

export interface Tile<C> {
  key: number;
  l: number;
  tx: number;
  ty: number;
  x: number;
  y: number;
  /** View-space side length. */
  s: number;
  c: C;
  /** When the fade-in started; -Infinity = no fade (shown at once). */
  born: number;
  /** The content changed: still drawn (nothing ever blinks away) until its redraw replaces it. */
  stale: boolean;
  used: number;
}

interface Job {
  l: number;
  tx: number;
  ty: number;
  prio: number;
  d: number;
}

export interface TileDrawOp<C> {
  c: C;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  alpha: number;
}

export interface TileGridOptions {
  tilePx: number;
  levelsPerOctave: number;
  maxBytes: number;
  /** Fade-in of a sharper tile over what was there (ms). Content redraws never fade. */
  fadeMs: number;
}

export interface TileStats {
  tiles: number;
  bytes: number;
  stale: number;
  queued: number;
  fading: number;
  avgMs: number;
}

/** Job priorities: stale on screen (content changed), missing on screen, prefetch around the screen. */
const STALE = 0;
const MISSING = 1;
const PREFETCH = 2;
/** A level is kept while the view's scale stays within this ratio range of it (no redraw for small zooms). */
export const KEEP_MIN = 0.6;
export const KEEP_MAX = 1.3;
/** While the fingers move, the level only changes once it is off by more than this ratio. */
export const KEEP_INTERACTING = 2.5;

/**
 * Sharp raster tiles over view space; level l has scale 2^(l / levelsPerOctave). Tiles are only ever replaced by
 * finished ones: a new tile fades in over what is beneath (older levels, the page backup), which stays until the
 * fade is over; a content redraw
 * swaps at once. Tiles of other levels stay beneath the target level until it covers them.
 */
export class TileGrid<C> {
  readonly o: TileGridOptions;
  readonly tiles = new Map<number, Tile<C>>();
  view: TileView = { x: 0, y: 0, w: 0, h: 0, scale: 1, interacting: false, prefetch: false };
  tgt = 0;
  hasView = false;
  /** Tiles drawn by the last work() call. */
  lastMade = 0;
  /** Running mean of one tile's draw time (ms), to keep within frame budgets. */
  avgMs = 4;
  private jobs: Job[] = [];
  private jobAt = 0;
  private dirty = true;
  private frame = 0;
  private content = new Map<number, boolean>();
  private ops: TileDrawOp<C>[] = [];
  private probe: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private evictList: Tile<C>[] | null = null;

  constructor(
    readonly host: TileHost<C>,
    o: Partial<TileGridOptions> = {},
  ) {
    this.o = { tilePx: 256, levelsPerOctave: 2, maxBytes: 80 * 1048576, fadeMs: 1000, ...o };
  }

  scaleOf(l: number): number {
    return 2 ** (l / this.o.levelsPerOctave);
  }
  size(l: number): number {
    return this.o.tilePx / this.scaleOf(l);
  }
  /** Smallest level at least as sharp as `scale`. */
  ideal(scale: number): number {
    return Math.min(48, Math.max(-48, Math.ceil(this.o.levelsPerOctave * Math.log2(Math.max(1e-9, scale)) - 1e-9)));
  }

  setView(v: TileView): void {
    const p = this.view;
    const moved = !this.hasView || p.x !== v.x || p.y !== v.y || p.w !== v.w || p.h !== v.h || p.scale !== v.scale;
    let l = this.tgt;
    if (!this.hasView) l = this.ideal(v.scale);
    else {
      const ratio = v.scale / this.scaleOf(this.tgt);
      const lo = v.interacting ? 1 / KEEP_INTERACTING : KEEP_MIN;
      const hi = v.interacting ? KEEP_INTERACTING : KEEP_MAX;
      if (ratio < lo || ratio > hi) l = this.ideal(v.scale);
    }
    if (moved || l !== this.tgt || p.prefetch !== v.prefetch || p.interacting !== v.interacting) this.dirty = true;
    this.view = { ...v };
    this.tgt = l;
    this.hasView = true;
  }

  private visible(t: { x: number; y: number; s: number }): boolean {
    const v = this.view;
    return t.x < v.x + v.w && t.x + t.s > v.x && t.y < v.y + v.h && t.y + t.s > v.y;
  }

  private hasContent(l: number, tx: number, ty: number): boolean {
    const k = tileKey(l, tx, ty);
    let has = this.content.get(k);
    if (has === undefined) {
      const s = this.size(l);
      const r = this.probe;
      r.x = tx * s;
      r.y = ty * s;
      r.w = s;
      r.h = s;
      has = this.host.hasContent(r);
      if (this.content.size > 1e5) this.content.clear();
      this.content.set(k, has);
    }
    return has;
  }

  private alpha(t: Tile<C>, now: number): number {
    const a = (now - t.born) / this.o.fadeMs;
    return a >= 1 ? 1 : a <= 0 ? 0 : a;
  }

  /** Every cell of `r` at level `l` that has content holds a tile (fresh and fully faded in, with `fresh`). */
  covers(l: number, r: Rect, fresh: boolean, now = this.host.now()): boolean {
    const s = this.size(l);
    const x0 = Math.floor(r.x / s);
    const y0 = Math.floor(r.y / s);
    const x1 = Math.ceil((r.x + r.w) / s) - 1;
    const y1 = Math.ceil((r.y + r.h) / s) - 1;
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > MAX_COVER_CELLS) return false;
    for (let ty = y0; ty <= y1; ty++)
      for (let tx = x0; tx <= x1; tx++) {
        const t = this.tiles.get(tileKey(l, tx, ty));
        if (t) {
          if (fresh && (t.stale || this.alpha(t, now) < 1)) return false;
        } else if (this.hasContent(l, tx, ty)) return false;
      }
    return true;
  }

  /** True when the target level shows fresh, opaque tiles over all of `r`. */
  covered(r: Rect): boolean {
    return this.hasView && this.covers(this.tgt, r, true);
  }

  private queueCells(r: Rect, prio: number, cx: number, cy: number): void {
    const l = this.tgt;
    const s = this.size(l);
    const x0 = Math.floor(r.x / s);
    const y0 = Math.floor(r.y / s);
    const x1 = Math.ceil((r.x + r.w) / s) - 1;
    const y1 = Math.ceil((r.y + r.h) / s) - 1;
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4096) return;
    for (let ty = y0; ty <= y1; ty++)
      for (let tx = x0; tx <= x1; tx++) {
        const t = this.tiles.get(tileKey(l, tx, ty));
        if (t && !t.stale) continue;
        if (!t && !this.hasContent(l, tx, ty)) continue;
        const p = t ? STALE : prio;
        this.jobs.push({ l, tx, ty, prio: p, d: Math.hypot((tx + 0.5) * s - cx, (ty + 0.5) * s - cy) });
      }
  }

  private rebuild(): void {
    this.dirty = false;
    this.jobs.length = 0;
    this.jobAt = 0;
    const v = this.view;
    if (v.w <= 0 || v.h <= 0) return;
    const cx = v.x + v.w / 2;
    const cy = v.y + v.h / 2;
    this.queueCells(v, MISSING, cx, cy);
    if (v.prefetch && !v.interacting)
      this.queueCells({ x: v.x - v.w / 4, y: v.y - v.h / 2, w: v.w * 1.5, h: v.h * 2 }, PREFETCH, cx, cy);
    this.jobs.sort((a, b) => a.prio - b.prio || a.d - b.d);
  }

  private maxTiles(): number {
    return Math.max(16, Math.floor(this.o.maxBytes / (this.o.tilePx * this.o.tilePx * 4)));
  }

  /** Tiles that may go, best first: off screen (oldest first), then fallbacks the target level hides. Built once per work(). */
  private evictOrder(now: number): Tile<C>[] {
    if (this.evictList) return this.evictList;
    const off: Tile<C>[] = [];
    const under: Tile<C>[] = [];
    for (const t of this.tiles.values()) {
      if (!this.visible(t)) off.push(t);
      else if (t.l !== this.tgt && this.covers(this.tgt, this.clip(t), true, now)) under.push(t);
    }
    off.sort((a, b) => a.used - b.used);
    this.evictList = off.concat(under).reverse();
    return this.evictList;
  }

  private makeRoom(now: number): boolean {
    const max = this.maxTiles();
    const list = this.evictOrder(now);
    while (this.tiles.size >= max && list.length > 0) {
      const t = list.pop() as Tile<C>;
      if (this.tiles.get(t.key) === t) this.drop(t);
    }
    return this.tiles.size < max;
  }

  private clip(t: Tile<C>): Rect {
    const v = this.view;
    const x = Math.max(t.x, v.x);
    const y = Math.max(t.y, v.y);
    return { x, y, w: Math.max(0, Math.min(t.x + t.s, v.x + v.w) - x), h: Math.max(0, Math.min(t.y + t.s, v.y + v.h) - y) };
  }

  private drop(t: Tile<C>): void {
    this.host.free(t.c);
    this.tiles.delete(t.key);
  }

  /** Draws one tile into a fresh canvas and only then puts it up: fading in when it is new, at once for content changes. */
  private render(j: Job, now: number): void {
    const k = tileKey(j.l, j.tx, j.ty);
    const old = this.tiles.get(k);
    const s = this.size(j.l);
    const c = this.host.create(this.o.tilePx);
    const t0 = this.host.now();
    this.host.draw(c, { x: j.tx * s, y: j.ty * s, w: s, h: s }, this.scaleOf(j.l));
    this.avgMs = this.avgMs * 0.8 + (this.host.now() - t0) * 0.2;
    let born = -Infinity;
    if (old) {
      // A content redraw replaces the picture at once (the change itself is already on the patch layer).
      this.host.free(old.c);
    } else if (this.visible({ x: j.tx * s, y: j.ty * s, s }) && this.o.fadeMs > 0) born = now;
    this.tiles.set(k, { key: k, l: j.l, tx: j.tx, ty: j.ty, x: j.tx * s, y: j.ty * s, s, c, born, stale: false, used: this.frame });
  }

  /**
   * Renders queued tiles until `deadline`. A tile is only started when it is expected to fit (while the view is
   * still, at least one per call). Returns true while jobs remain.
   */
  work(deadline: number): boolean {
    this.lastMade = 0;
    if (!this.hasView) return false;
    this.frame++;
    this.evictList = null;
    if (this.dirty) this.rebuild();
    const now = this.host.now();
    let made = 0;
    while (this.jobAt < this.jobs.length) {
      const j = this.jobs[this.jobAt];
      const prefetch = j.prio >= PREFETCH;
      const t = this.host.now();
      const forced = made === 0 && !this.view.interacting && !prefetch;
      if (!forced && t + this.avgMs >= deadline) break;
      this.jobAt++;
      const old = this.tiles.get(tileKey(j.l, j.tx, j.ty));
      if (old && !old.stale) continue;
      if (!old && !this.makeRoom(now) && prefetch) {
        this.jobAt = this.jobs.length;
        break;
      }
      this.render(j, now);
      made++;
    }
    // Fallback tiles the target level now fully shows over are let go of.
    if (made > 0)
      for (const t of [...this.tiles.values()])
        if (t.l !== this.tgt && this.visible(t) && this.covers(this.tgt, this.clip(t), true, now)) this.drop(t);
    this.lastMade = made;
    return this.jobAt < this.jobs.length;
  }

  /** Whether more frames are needed: queued work, or a tile on screen still fading in. */
  needsFrames(now = this.host.now()): boolean {
    if (this.dirty || this.jobAt < this.jobs.length) return true;
    return this.fading(now) > 0;
  }

  private fading(now: number): number {
    let n = 0;
    for (const t of this.tiles.values()) if (t.born > -Infinity && this.visible(t) && this.alpha(t, now) < 1) n++;
    return n;
  }

  /** Whether work() has anything it could do now (false while only fades run or the view moves). */
  hasJobs(): boolean {
    return this.dirty || this.jobAt < this.jobs.length;
  }

  /** The frame's blit list in device px: fallback levels (coarse first), then the target level on top, fading in. */
  drawList(now = this.host.now()): TileDrawOp<C>[] {
    const ops = this.ops;
    ops.length = 0;
    if (!this.hasView) return ops;
    const v = this.view;
    const shown: Tile<C>[] = [];
    for (const t of this.tiles.values()) if (this.visible(t)) shown.push(t);
    const tgt = this.tgt;
    const rank = (l: number): number => (l === tgt ? 1e4 : l);
    shown.sort((a, b) => rank(a.l) - rank(b.l));
    for (const t of shown) {
      t.used = this.frame;
      const a = this.alpha(t, now);
      if (a >= 1 && t.born > -Infinity) t.born = -Infinity;
      const dx = Math.round((t.x - v.x) * v.scale);
      const dy = Math.round((t.y - v.y) * v.scale);
      const dw = Math.round((t.x + t.s - v.x) * v.scale) - dx;
      const dh = Math.round((t.y + t.s - v.y) * v.scale) - dy;
      if (a > 0) ops.push({ c: t.c, dx, dy, dw, dh, alpha: a });
    }
    return ops;
  }

  /** Marks tiles over `r` (or all) stale; they stay drawn until redrawn. `layout`: page rects moved too. */
  invalidate(r?: Rect, layout = false): void {
    if (!r || layout) this.content.clear();
    for (const t of this.tiles.values())
      if (!r || (t.x < r.x + r.w && t.x + t.s > r.x && t.y < r.y + r.h && t.y + t.s > r.y)) t.stale = true;
    this.dirty = true;
  }

  /** Drops every tile (the view space itself changed, e.g. the pages turned). */
  reset(): void {
    for (const t of [...this.tiles.values()]) this.drop(t);
    this.content.clear();
    this.dirty = true;
  }

  stats(): TileStats {
    let stale = 0;
    for (const t of this.tiles.values()) if (t.stale) stale++;
    return {
      tiles: this.tiles.size,
      bytes: this.tiles.size * this.o.tilePx * this.o.tilePx * 4,
      stale,
      queued: this.jobs.length - this.jobAt,
      fading: this.fading(this.host.now()),
      avgMs: Math.round(this.avgMs * 10) / 10,
    };
  }

  destroy(): void {
    this.reset();
    this.jobs.length = 0;
    this.ops.length = 0;
  }
}

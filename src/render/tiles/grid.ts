import type { Rect } from '../../core/types.ts';
import { KEEP_LEVEL_RATIO, MAX_COVER_CELLS, tileKey } from './keys.ts';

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
}

export interface TileGridOptions {
  tilePx: number;
  levelsPerOctave: number;
  maxBytes: number;
}

export interface TileStats {
  tiles: number;
  bytes: number;
  stale: number;
  queued: number;
}

/** Job priorities: missing on screen, stale on screen, prefetch around the screen. */
const MISSING = 0;
const STALE = 1;
const PREFETCH = 2;

/**
 * Sharp raster tiles over view space; level l has scale 2^(l / levelsPerOctave). The rule that keeps the screen
 * steady: a tile is only ever replaced by a finished one. Stale tiles stay up until redrawn, and tiles of other levels
 * (from before a zoom) are drawn beneath the target level until it covers them.
 */
export class TileGrid<C> {
  readonly o: TileGridOptions;
  readonly tiles = new Map<number, Tile<C>>();
  view: TileView = { x: 0, y: 0, w: 0, h: 0, scale: 1, interacting: false, prefetch: false };
  tgt = 0;
  hasView = false;
  /** Tiles drawn by the last work() call. */
  lastMade = 0;
  private jobs: Job[] = [];
  private jobAt = 0;
  private dirty = true;
  private frame = 0;
  private content = new Map<number, boolean>();
  private ops: TileDrawOp<C>[] = [];
  private probe: Rect = { x: 0, y: 0, w: 0, h: 0 };

  constructor(
    readonly host: TileHost<C>,
    o: Partial<TileGridOptions> = {},
  ) {
    this.o = { tilePx: 256, levelsPerOctave: 4, maxBytes: 96 * 1048576, ...o };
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
    let l = this.ideal(v.scale);
    if (this.hasView) {
      // A slightly too sharp level is kept; while the fingers move, tiles are only scaled until an octave off.
      if (l < this.tgt && v.scale / this.scaleOf(this.tgt) >= KEEP_LEVEL_RATIO) l = this.tgt;
      if (v.interacting && Math.abs(l - this.tgt) < this.o.levelsPerOctave) l = this.tgt;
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

  /** Every cell of `r` at level `l` that has content holds a tile (fresh ones only with `fresh`). */
  covers(l: number, r: Rect, fresh: boolean): boolean {
    const s = this.size(l);
    const x0 = Math.floor(r.x / s);
    const y0 = Math.floor(r.y / s);
    const x1 = Math.ceil((r.x + r.w) / s) - 1;
    const y1 = Math.ceil((r.y + r.h) / s) - 1;
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > MAX_COVER_CELLS) return false;
    for (let ty = y0; ty <= y1; ty++)
      for (let tx = x0; tx <= x1; tx++) {
        const t = this.tiles.get(tileKey(l, tx, ty));
        if (t ? fresh && t.stale : this.hasContent(l, tx, ty)) return false;
      }
    return true;
  }

  /** True when the target level has fresh tiles over all of `r` (the patch layer may then let go of it). */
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
        const p = t ? Math.max(prio, STALE) : prio;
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
    // A cell queued twice (screen + ring) keeps its first, higher-priority entry.
    this.jobs.sort((a, b) => a.prio - b.prio || a.d - b.d);
  }

  private maxTiles(): number {
    return Math.max(16, Math.floor(this.o.maxBytes / (this.o.tilePx * this.o.tilePx * 4)));
  }

  /** Frees tiles until one more fits: off-screen ones first (oldest first), then hidden-beneath fallbacks. */
  private makeRoom(soft: boolean): boolean {
    const max = this.maxTiles();
    if (this.tiles.size < max) return true;
    const off: Tile<C>[] = [];
    const under: Tile<C>[] = [];
    for (const t of this.tiles.values()) {
      if (t.used === this.frame) continue;
      if (!this.visible(t)) off.push(t);
      else if (t.l !== this.tgt) under.push(t);
    }
    off.sort((a, b) => a.used - b.used);
    // Fallbacks the target level already hides go before those still showing through.
    const showing = new Map<Tile<C>, number>();
    for (const t of under) showing.set(t, this.covers(this.tgt, this.clip(t), false) ? 0 : 1);
    under.sort((a, b) => (showing.get(a) ?? 0) - (showing.get(b) ?? 0) || a.used - b.used);
    const order = soft ? off : off.concat(under);
    for (const t of order) {
      if (this.tiles.size < max) break;
      this.drop(t);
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

  /** Draws one tile into a fresh canvas and only then swaps it in. */
  private render(j: Job): void {
    const k = tileKey(j.l, j.tx, j.ty);
    const old = this.tiles.get(k);
    const s = this.size(j.l);
    const c = this.host.create(this.o.tilePx);
    this.host.draw(c, { x: j.tx * s, y: j.ty * s, w: s, h: s }, this.scaleOf(j.l));
    if (old) this.host.free(old.c);
    this.tiles.set(k, { key: k, l: j.l, tx: j.tx, ty: j.ty, x: j.tx * s, y: j.ty * s, s, c, stale: false, used: this.frame });
  }

  /** Renders queued tiles until `deadline` (at least one screen tile per call); returns true while jobs remain. */
  work(deadline: number): boolean {
    this.lastMade = 0;
    if (!this.hasView) return false;
    this.frame++;
    if (this.dirty) this.rebuild();
    let made = 0;
    while (this.jobAt < this.jobs.length) {
      const j = this.jobs[this.jobAt];
      const prefetch = j.prio >= PREFETCH;
      if (this.host.now() >= deadline && (made > 0 || prefetch)) break;
      this.jobAt++;
      const t = this.tiles.get(tileKey(j.l, j.tx, j.ty));
      if (t && !t.stale) continue;
      if (!t && !this.makeRoom(prefetch)) {
        if (prefetch) {
          this.jobAt = this.jobs.length;
          break;
        }
      }
      this.render(j);
      made++;
    }
    // Fallback tiles the target level now fully covers are let go of.
    if (made > 0)
      for (const t of [...this.tiles.values()])
        if (t.l !== this.tgt && this.visible(t) && this.covers(this.tgt, this.clip(t), false)) this.drop(t);
    this.lastMade = made;
    return this.jobAt < this.jobs.length;
  }

  needsFrames(): boolean {
    return this.dirty || this.jobAt < this.jobs.length;
  }

  /** The frame's blit list in device px: fallback levels (coarse first), then the target level on top. */
  drawList(): TileDrawOp<C>[] {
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
      const dx = Math.round((t.x - v.x) * v.scale);
      const dy = Math.round((t.y - v.y) * v.scale);
      ops.push({
        c: t.c,
        dx,
        dy,
        dw: Math.round((t.x + t.s - v.x) * v.scale) - dx,
        dh: Math.round((t.y + t.s - v.y) * v.scale) - dy,
      });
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
    };
  }

  destroy(): void {
    this.reset();
    this.jobs.length = 0;
    this.ops.length = 0;
  }
}

import type { Rect } from '../../core/types.ts';
import { KEEP_LEVEL_RATIO, tileKey } from './keys.ts';
import { cellsOf, coveredByAny, forceAnchor, levelCovers, readyLevels, rebuild, renderTile, runJobs } from './schedule.ts';
import { buildDrawList, fadeAlpha, fadingRects, invalidateTiles, trySwap } from './swap.ts';
import { evict, evictable, removeTile } from './evict.ts';

/** What the cache needs from its owner: canvas allocation, drawing a world rect into a tile, content probing, a clock. */
export interface TileHost<C> {
  create(px: number): C;
  free(c: C): void;
  draw(c: C, rect: Rect, scale: number): void;
  hasContent(rect: Rect): boolean;
  now(): number;
}

export interface TileView extends Rect {
  /** Device pixels per world unit. */
  scale: number;
  interacting: boolean;
  prefetch?: boolean;
}

export interface Tile<C> {
  key: number;
  l: number;
  tx: number;
  ty: number;
  x: number;
  y: number;
  /** World side length. */
  s: number;
  c: C | null;
  /** Replacement canvas drawn during an atomic refresh, swapped in by trySwap. */
  next: C | null;
  readyAt: number;
  fades: boolean;
  stale: boolean;
  used: number;
  idx: number;
  want: number;
}

export interface TileJob {
  l: number;
  tx: number;
  ty: number;
  d: number;
  prio: number;
}

export interface TileDrawOp<C> {
  c: C;
  l: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  alpha: number;
}

export interface TileCacheOptions {
  tilePx: number;
  levelsPerOctave: number;
  fadeMs: number;
  maxBytes: number;
  minLevel: number;
  maxLevel: number;
  fineWindow: number;
}

export interface TileStats {
  tiles: number;
  bytes: number;
  fading: number;
  stale: number;
}

/** Multi-level cache of fixed-size raster tiles; level l has scale 2^(l / levelsPerOctave). */
export class TileCache<C> {
  map = new Map<number, Tile<C>>();
  all: Tile<C>[] = [];
  view: TileView = { x: 0, y: 0, w: 0, h: 0, scale: 1, interacting: false };
  tgt = 0;
  hasView = false;
  frame = 0;
  gen = 0;
  jobs: TileJob[] = [];
  jobPool: TileJob[] = [];
  jobAt = 0;
  dirty = true;
  checkAnchor = true;
  ops: TileDrawOp<C>[] = [];
  opPool: TileDrawOp<C>[] = [];
  fadingNow = 0;
  dead = false;
  levelCount = new Map<number, number>();
  levelsTmp: number[] = [];
  contentCache = new Map<number, boolean>();
  scratch: Rect = { x: 0, y: 0, w: 0, h: 0 };
  sub: Rect = { x: 0, y: 0, w: 0, h: 0 };
  clipR: Rect = { x: 0, y: 0, w: 0, h: 0 };
  atomic = false;
  /** A finer level kept drawable while zooming out, until the target level covers the view. */
  pinL = -1;
  quiet = false;
  canvases = 0;
  fadingTmp: Tile<C>[] = [];
  cand: Tile<C>[] = [];
  candAt = 0;
  candFrame = -1;
  lastMade = 0;
  listTmp: Tile<C>[] = [];
  o: TileCacheOptions;

  constructor(
    readonly host: TileHost<C>,
    t: Partial<TileCacheOptions> = {},
  ) {
    this.o = {
      tilePx: 256,
      levelsPerOctave: 4,
      fadeMs: 0,
      maxBytes: 67108864,
      minLevel: -48,
      maxLevel: 48,
      fineWindow: 8,
      ...t,
    };
  }
  scaleOf(level: number): number {
    return 2 ** (level / this.o.levelsPerOctave);
  }
  ideal(scale: number): number {
    const t = Math.ceil(this.o.levelsPerOctave * Math.log2(Math.max(1e-9, scale)) - 1e-9);
    return Math.min(this.o.maxLevel, Math.max(this.o.minLevel, t));
  }
  target(): number {
    return this.tgt;
  }
  /** Coarsest useful level: one tile spans the whole view. */
  anchor(): number {
    const e = Math.max(this.view.w, this.view.h, 1e-9);
    const t = Math.floor(this.o.levelsPerOctave * Math.log2(this.o.tilePx / e));
    return Math.max(this.o.minLevel, Math.min(this.tgt, t));
  }
  size(level: number): number {
    return this.o.tilePx / this.scaleOf(level);
  }
  setView(e: TileView): void {
    const t = this.view;
    const same = this.hasView && t.x === e.x && t.y === e.y && t.w === e.w && t.h === e.h && t.scale === e.scale;
    const prefetchChanged = !!t.prefetch != !!e.prefetch;
    this.view = {
      x: e.x,
      y: e.y,
      w: e.w,
      h: e.h,
      scale: e.scale,
      interacting: e.interacting,
      prefetch: e.prefetch,
    };
    if (!same) this.quiet = false;
    let i = this.ideal(e.scale);
    if (this.hasView && i < this.tgt && e.scale / this.scaleOf(this.tgt) >= KEEP_LEVEL_RATIO) i = this.tgt;
    // While the fingers move, the tiles on screen are only scaled: no new level until the zoom is off by an octave.
    if (this.hasView && e.interacting && Math.abs(i - this.tgt) < this.o.levelsPerOctave) i = this.tgt;
    const levelChanged = i !== this.tgt || !this.hasView;
    if (this.hasView && i < this.tgt) {
      if (this.pinL < 0) {
        const a = i + this.o.fineWindow;
        const l = this.tgt + this.o.fineWindow;
        for (const u of this.all)
          if (u.c && u.l > a && u.l <= l && u.l > this.pinL && this.visible(u)) this.pinL = u.l;
      }
    } else if (this.hasView && i > this.tgt && this.pinL >= 0 && this.pinL <= i + this.o.fineWindow) {
      this.pinL = -1;
    }
    this.tgt = i;
    this.hasView = true;
    if (!same || levelChanged) {
      this.dirty = true;
      this.checkAnchor = true;
    } else if (prefetchChanged) {
      this.dirty = true;
    }
  }
  visible(e: Tile<C>): boolean {
    const t = this.view;
    return e.x < t.x + t.w && e.x + e.s > t.x && e.y < t.y + t.h && e.y + e.s > t.y;
  }
  drawable(level: number): boolean {
    return level <= this.tgt + this.o.fineWindow || level === this.pinL;
  }
  /**
   * Levels shown behind the target: the coarse anchor (one tile spans the view) and the one ready level closest to the
   * target (finer wins: it is sharper), so never more than three layers are drawn.
   */
  backups(): Set<number> {
    const out = this.backupTmp;
    out.clear();
    out.add(this.anchor());
    if (this.pinL >= 0) out.add(this.pinL);
    let best = Number.NaN;
    for (const l of this.readyLevels(this.tgt)) {
      if (l === this.pinL) continue;
      if (Number.isNaN(best) || Math.abs(l - this.tgt) < Math.abs(best - this.tgt) || (Math.abs(l - this.tgt) === Math.abs(best - this.tgt) && l > best)) best = l;
    }
    if (!Number.isNaN(best)) out.add(best);
    return out;
  }
  backupTmp = new Set<number>();
  alpha(e: Tile<C>, now: number): number {
    return fadeAlpha(this, e, now);
  }
  levelCovers(level: number, r: Rect, now: number, needOpaque: boolean, needFresh: boolean): boolean {
    return levelCovers(this, level, r, now, needOpaque, needFresh);
  }
  /** Memoized host.hasContent for one tile cell. */
  content(level: number, tx: number, ty: number): boolean {
    const r = tileKey(level, tx, ty);
    let i = this.contentCache.get(r);
    if (i === undefined) {
      const s = this.size(level);
      const a = this.scratch;
      a.x = tx * s;
      a.y = ty * s;
      a.w = s;
      a.h = s;
      i = this.host.hasContent(a);
      if (this.contentCache.size > 2e5) this.contentCache.clear();
      this.contentCache.set(r, i);
    }
    return i;
  }
  countLevel(level: number, delta: number): void {
    const o = (this.levelCount.get(level) ?? 0) + delta;
    if (o <= 0) this.levelCount.delete(level);
    else this.levelCount.set(level, o);
  }
  readyLevels(exclude: number): number[] {
    return readyLevels(this, exclude);
  }
  coveredByAny(r: Rect, now: number, exclude: number, cell: number, needOpaque = true): boolean {
    return coveredByAny(this, r, now, exclude, cell, needOpaque);
  }
  clipToView(e: Tile<C>): Rect {
    const t = this.view;
    const o = Math.max(e.x, t.x);
    const r = Math.max(e.y, t.y);
    const i = Math.min(e.x + e.s, t.x + t.w);
    const s = Math.min(e.y + e.s, t.y + t.h);
    const a = this.clipR;
    a.x = o;
    a.y = r;
    a.w = Math.max(0, i - o);
    a.h = Math.max(0, s - r);
    return a;
  }
  bytesPerTile(): number {
    return this.o.tilePx * this.o.tilePx * 4;
  }
  bytes(): number {
    return this.canvases * this.bytesPerTile();
  }
  make(): C {
    this.canvases++;
    return this.host.create(this.o.tilePx);
  }
  release(c: C): void {
    this.canvases--;
    this.host.free(c);
  }
  remove(e: Tile<C>): void {
    removeTile(this, e);
  }
  render(level: number, tx: number, ty: number, noFade: boolean): Tile<C> {
    return renderTile(this, level, tx, ty, noFade);
  }
  fadingRects(now: number, out: Tile<C>[]): void {
    fadingRects(this, now, out);
  }
  evictable(e: Tile<C>, now: number, fading: Tile<C>[]): boolean {
    return evictable(this, e, now, fading);
  }
  evict(need: number, soft: boolean): boolean {
    return evict(this, need, soft);
  }
  cellsOf(level: number, r: Rect, prio: number, cx: number, cy: number, acceptStale: boolean): void {
    cellsOf(this, level, r, prio, cx, cy, acceptStale);
  }
  rebuild(): void {
    rebuild(this);
  }
  forceAnchor(): number {
    return forceAnchor(this);
  }
  /** Runs render jobs until `deadline`; returns true while jobs remain. */
  work(deadline: number): boolean {
    return runJobs(this, deadline);
  }
  trySwap(): number {
    return trySwap(this);
  }
  drawList(now: number): TileDrawOp<C>[] {
    return buildDrawList(this, now);
  }
  needsFrames(now: number): boolean {
    if (this.dirty || this.checkAnchor || this.jobAt < this.jobs.length) return true;
    for (const t of this.all) if (t.c && t.fades && this.visible(t) && this.alpha(t, now) < 1) return true;
    return false;
  }
  covered(r: Rect, now: number): boolean {
    return this.hasView ? this.levelCovers(this.tgt, r, now, true, true) : false;
  }
  invalidate(r?: Rect, hard = false): void {
    invalidateTiles(this, r, hard);
  }
  reset(): void {
    while (this.all.length > 0) this.remove(this.all[this.all.length - 1]);
    this.contentCache.clear();
    this.atomic = false;
    this.pinL = -1;
    this.dirty = true;
    this.checkAnchor = true;
  }
  stats(): TileStats {
    let e = 0;
    for (const t of this.all) if (t.stale) e++;
    return { tiles: this.all.length, bytes: this.bytes(), fading: this.fadingNow, stale: e };
  }
  destroy(): void {
    this.reset();
    this.dead = true;
    this.jobs.length = 0;
    this.ops.length = 0;
  }
}

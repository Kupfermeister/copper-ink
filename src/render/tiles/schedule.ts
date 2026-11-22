import type { Rect } from '../../core/types.ts';
import type { Tile, TileCache, TileJob } from './cache.ts';
import { MAX_COVER_CELLS, tileKey } from './keys.ts';

/**
 * True when level `level` has a ready tile for every cell of `r` that has content.
 * `needOpaque` also requires finished fades; `needFresh` rejects stale tiles.
 */
export function levelCovers<C>(
  cache: TileCache<C>,
  level: number,
  r: Rect,
  now: number,
  needOpaque: boolean,
  needFresh: boolean,
): boolean {
  const s = cache.size(level);
  const a = Math.floor(r.x / s);
  const l = Math.floor(r.y / s);
  const u = Math.ceil((r.x + r.w) / s) - 1;
  const d = Math.ceil((r.y + r.h) / s) - 1;
  if ((u - a + 1) * (d - l + 1) > MAX_COVER_CELLS) return false;
  for (let c = l; c <= d; c++)
    for (let f = a; f <= u; f++) {
      const p = cache.map.get(tileKey(level, f, c));
      if (p && p.c) {
        if ((needOpaque && cache.alpha(p, now) < 1) || (needFresh && p.stale)) return false;
        continue;
      }
      if (cache.content(level, f, c)) return false;
    }
  return true;
}

export function readyLevels<C>(cache: TileCache<C>, exclude: number): number[] {
  const t = cache.levelsTmp;
  t.length = 0;
  for (const o of cache.levelCount.keys()) if (o !== exclude && cache.drawable(o)) t.push(o);
  return t.sort((o, r) => o - r);
}

/** Whether the drawable levels other than `exclude` cover `r`, together, at `cell` granularity. */
export function coveredByAny<C>(
  cache: TileCache<C>,
  r: Rect,
  now: number,
  exclude: number,
  cell: number,
  needOpaque = true,
): boolean {
  const s = cache.readyLevels(exclude);
  if (s.length === 0) return false;
  for (const d of s) if (cache.levelCovers(d, r, now, needOpaque, false)) return true;
  if (s.length === 1) return false;
  const a = Math.min(64, Math.max(1, Math.ceil(r.w / cell)));
  const l = Math.min(64, Math.max(1, Math.ceil(r.h / cell)));
  const u = cache.sub;
  for (let d = 0; d < l; d++)
    for (let c = 0; c < a; c++) {
      u.x = r.x + (r.w * c) / a;
      u.y = r.y + (r.h * d) / l;
      u.w = r.w / a;
      u.h = r.h / l;
      let f = false;
      for (let p = s.length - 1; p >= 0 && !f; p--) f = cache.levelCovers(s[p], u, now, needOpaque, false);
      if (!f) return false;
    }
  return true;
}

function takeJob<C>(cache: TileCache<C>): TileJob {
  return cache.jobPool.pop() ?? { l: 0, tx: 0, ty: 0, d: 0, prio: 0 };
}

/** Queues a job for every cell of `r` at `level` with content but no ready tile (stale ones count as ready when `acceptStale`). */
export function cellsOf<C>(
  cache: TileCache<C>,
  level: number,
  r: Rect,
  prio: number,
  cx: number,
  cy: number,
  acceptStale: boolean,
): void {
  const a = cache.size(level);
  const l = Math.floor(r.x / a);
  const u = Math.floor(r.y / a);
  const d = Math.ceil((r.x + r.w) / a) - 1;
  const c = Math.ceil((r.y + r.h) / a) - 1;
  if ((d - l + 1) * (c - u + 1) > 4096) return;
  for (let f = u; f <= c; f++)
    for (let p = l; p <= d; p++) {
      const m = cache.map.get(tileKey(level, p, f));
      if (m && m.c && (acceptStale || !m.stale)) {
        if (prio === 3) m.want = cache.gen;
        continue;
      }
      if (!m && !cache.content(level, p, f)) continue;
      const h = takeJob(cache);
      h.l = level;
      h.tx = p;
      h.ty = f;
      h.prio = prio;
      h.d = Math.hypot((p + 0.5) * a - cx, (f + 0.5) * a - cy);
      cache.jobs.push(h);
    }
}

/** Rebuilds the job queue: stale visible tiles, the view at the target level, then prefetch rings. */
export function rebuild<C>(cache: TileCache<C>): void {
  cache.dirty = false;
  for (const r of cache.jobs) cache.jobPool.push(r);
  cache.jobs.length = 0;
  cache.jobAt = 0;
  cache.gen++;
  const e = cache.view;
  if (!cache.hasView || e.w <= 0 || e.h <= 0) return;
  const t = e.x + e.w / 2;
  const o = e.y + e.h / 2;
  for (const r of cache.all)
    if (r.c && r.stale && !r.next && cache.visible(r) && cache.drawable(r.l)) {
      if (r.l !== cache.tgt && cache.levelCovers(cache.tgt, cache.clipToView(r), Number.POSITIVE_INFINITY, true, false))
        continue;
      const i = takeJob(cache);
      i.l = r.l;
      i.tx = r.tx;
      i.ty = r.ty;
      i.prio = r.l === cache.tgt ? 1 : 1.5;
      i.d = Math.hypot(r.x + r.s / 2 - t, r.y + r.s / 2 - o);
      cache.jobs.push(i);
    }
  cache.cellsOf(cache.tgt, e, 2, t, o, true);
  if (e.prefetch && !e.interacting) {
    const r = Math.max(e.w, e.h);
    const i = cache.anchor();
    cache.cellsOf(cache.tgt, { x: e.x - e.w / 2, y: e.y - e.h / 2, w: e.w * 2, h: e.h * 2 }, 3, t, o, true);
    const s = { x: e.x - 3 * r, y: e.y - 3 * r, w: e.w + 6 * r, h: e.h + 6 * r };
    cache.cellsOf(i, s, 3.1, t, o, true);
    const a = Math.max(cache.o.minLevel, i - cache.o.levelsPerOctave);
    if (a !== i) cache.cellsOf(a, s, 3.2, t, o, true);
    const l = Math.max(cache.o.minLevel, cache.tgt - cache.o.levelsPerOctave);
    if (l !== cache.tgt) cache.cellsOf(l, e, 3.3, t, o, true);
  }
  cache.jobs.sort((r, i) => r.prio - i.prio || r.d - i.d);
}

/** When nothing covers the view, synchronously renders the anchor level over it; returns tiles made. */
export function forceAnchor<C>(cache: TileCache<C>): number {
  cache.checkAnchor = false;
  const e = cache.view;
  if (e.w <= 0 || e.h <= 0) return 0;
  const t = cache.host.now();
  if (cache.coveredByAny(e, t, Number.NaN, cache.size(cache.tgt), false)) return 0;
  const o = cache.anchor();
  const r = cache.size(o);
  let i = 0;
  for (let s = Math.floor(e.y / r); s <= Math.ceil((e.y + e.h) / r) - 1; s++)
    for (let a = Math.floor(e.x / r); a <= Math.ceil((e.x + e.w) / r) - 1; a++) {
      const l = cache.map.get(tileKey(o, a, s));
      if (l && l.c) continue;
      if (cache.content(o, a, s)) {
        cache.evict(1, false);
        cache.render(o, a, s, true);
        i++;
      }
    }
  return i;
}

/** Draws (or redraws) one tile; a fresh tile fades in when older levels already cover its visible part. */
export function renderTile<C>(cache: TileCache<C>, level: number, tx: number, ty: number, noFade: boolean): Tile<C> {
  const i = tileKey(level, tx, ty);
  let s = cache.map.get(i);
  const a = cache.host.now();
  if (s && s.c && cache.atomic && s.stale && s.l === cache.tgt) {
    if (!s.next) s.next = cache.make();
    cache.host.draw(s.next, { x: s.x, y: s.y, w: s.s, h: s.s }, cache.scaleOf(level));
    s.used = cache.frame;
    return s;
  }
  if (s && s.c) {
    if (s.next) {
      cache.release(s.next);
      s.next = null;
    }
    cache.host.draw(s.c, { x: s.x, y: s.y, w: s.s, h: s.s }, cache.scaleOf(level));
    s.stale = false;
    s.used = cache.frame;
    return s;
  }
  const l = cache.size(level);
  if (!s) {
    s = {
      key: i,
      l: level,
      tx,
      ty,
      x: tx * l,
      y: ty * l,
      s: l,
      c: null,
      next: null,
      readyAt: 0,
      fades: false,
      stale: false,
      used: cache.frame,
      idx: cache.all.length,
      want: 0,
    };
    cache.map.set(i, s);
    cache.all.push(s);
  }
  let u = false;
  if (!noFade && !cache.quiet && cache.visible(s)) {
    const c = cache.clipToView(s);
    u = c.w > 0 && c.h > 0 && cache.coveredByAny(c, a, level, l / 4);
  }
  const d = cache.make();
  cache.host.draw(d, { x: s.x, y: s.y, w: l, h: l }, cache.scaleOf(level));
  s.c = d;
  cache.countLevel(level, 1);
  s.stale = false;
  s.fades = u;
  s.readyAt = u ? cache.host.now() : a - cache.o.fadeMs;
  s.used = cache.frame;
  return s;
}

/** Runs render jobs until `deadline` (screen jobs first, prefetch only within budget); returns true while jobs remain. */
export function runJobs<C>(cache: TileCache<C>, deadline: number): boolean {
  if (cache.dead || !cache.hasView) return false;
  cache.frame++;
  let t = 0;
  if (cache.dirty) cache.rebuild();
  if (cache.checkAnchor && cache.coveredByAny(cache.view, cache.host.now(), Number.NaN, cache.size(cache.tgt), false))
    cache.checkAnchor = false;
  const o = cache.checkAnchor;
  let r = 0;
  while (cache.jobAt < cache.jobs.length) {
    const i = cache.jobs[cache.jobAt];
    const s = i.prio >= 3;
    if (cache.host.now() >= deadline && (r > 0 || s || o)) break;
    cache.jobAt++;
    const a = cache.map.get(tileKey(i.l, i.tx, i.ty));
    if (a && a.c && (!a.stale || a.next)) continue;
    if (s) {
      if (!cache.evict(1, true)) {
        while (cache.jobAt < cache.jobs.length && cache.jobs[cache.jobAt].prio >= 3) cache.jobAt++;
        continue;
      }
    } else if (!(a && a.c)) cache.evict(1, false);
    const l = cache.render(i.l, i.tx, i.ty, false);
    if (s) l.want = cache.gen;
    t++;
    if (!s) r++;
  }
  if (cache.checkAnchor) t += cache.forceAnchor();
  if (cache.atomic) t += cache.trySwap();
  cache.evict(0, false);
  cache.lastMade = t;
  return cache.jobAt < cache.jobs.length;
}

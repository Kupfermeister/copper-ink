import type { Rect } from '../../core/types.ts';
import type { Tile, TileCache, TileDrawOp } from './cache.ts';

/** Fade-in opacity of a tile at time `now`. */
export function fadeAlpha<C>(cache: TileCache<C>, e: Tile<C>, now: number): number {
  if (!e.fades || cache.o.fadeMs <= 0) return 1;
  const o = (now - e.readyAt) / cache.o.fadeMs;
  return o >= 1 ? 1 : o <= 0 ? 0 : o;
}

/** Collects the visible tiles still fading in. */
export function fadingRects<C>(cache: TileCache<C>, now: number, out: Tile<C>[]): void {
  out.length = 0;
  for (const o of cache.all) if (o.c && o.fades && cache.visible(o) && cache.alpha(o, now) < 1) out.push(o);
}

/**
 * Atomic refresh: once every visible stale target tile has its replacement drawn,
 * swaps all replacements in at once; returns how many were swapped.
 */
export function trySwap<C>(cache: TileCache<C>): number {
  for (const t of cache.all) if (t.c && t.stale && !t.next && t.l === cache.tgt && cache.visible(t)) return 0;
  let e = 0;
  for (const t of cache.all)
    if (t.next) {
      if (t.c) cache.release(t.c);
      t.c = t.next;
      t.next = null;
      t.stale = false;
      e++;
    }
  cache.atomic = false;
  cache.dirty = true;
  return e;
}

/** Marks tiles in `r` (or all) stale; a full invalidation refreshes atomically unless `hard`. */
export function invalidateTiles<C>(cache: TileCache<C>, r: Rect | undefined, hard: boolean): void {
  if (!r && hard) {
    cache.contentCache.clear();
    for (let i = cache.all.length - 1; i >= 0; i--) {
      const t = cache.all[i];
      if (t.c) t.stale = true;
      else cache.remove(t);
    }
    cache.dirty = true;
    cache.checkAnchor = true;
    return;
  }
  if (!r) {
    cache.contentCache.clear();
    cache.atomic = true;
    cache.quiet = true;
  }
  const o = cache.host.now();
  for (let k = cache.all.length - 1; k >= 0; k--) {
    const i = cache.all[k];
    if (r && !(i.x < r.x + r.w && i.x + i.s > r.x && i.y < r.y + r.h && i.y + i.s > r.y)) continue;
    if (!i.c) {
      cache.remove(i);
      continue;
    }
    // A full refresh drops tiles that will not be shown before the swap.
    if (
      !r &&
      (!(cache.hasView && cache.visible(i) && cache.drawable(i.l)) ||
        (i.l !== cache.tgt && cache.levelCovers(cache.tgt, cache.clipToView(i), o, true, false)))
    ) {
      cache.remove(i);
      continue;
    }
    i.stale = true;
  }
  cache.dirty = true;
  cache.checkAnchor = true;
}

/** Builds the frame's blit list: drawable visible tiles not hidden under the target level, coarse to fine. */
export function buildDrawList<C>(cache: TileCache<C>, now: number): TileDrawOp<C>[] {
  for (const a of cache.ops) cache.opPool.push(a);
  cache.ops.length = 0;
  cache.fadingNow = 0;
  if (!cache.hasView || cache.dead) return cache.ops;
  const t = cache.view;
  const o = cache.tgt;
  const r = cache.levelCovers(o, t, now, true, false);
  if (r) cache.pinL = -1;
  // Coarser levels first, then finer, the target level last (on top).
  const rank = (a: number): number => (a < o ? a : a > o ? 1e3 + a : 1e4);
  const s = cache.listTmp;
  s.length = 0;
  const backs = r ? null : cache.backups();
  for (const a of cache.all) {
    if (!a.c || !cache.drawable(a.l) || !cache.visible(a)) continue;
    if (a.l !== o && backs && !backs.has(a.l)) continue;
    if (a.l !== o && (r || cache.levelCovers(o, cache.clipToView(a), now, true, false))) continue;
    s.push(a);
  }
  s.sort((a, l) => rank(a.l) - rank(l.l));
  for (const a of s) {
    const l = cache.alpha(a, now);
    if (l < 1) cache.fadingNow++;
    if (l <= 0) continue;
    a.used = cache.frame;
    const u = cache.opPool.pop() ?? { c: a.c!, l: 0, dx: 0, dy: 0, dw: 0, dh: 0, alpha: 0 };
    const d = Math.round((a.x - t.x) * t.scale);
    const c = Math.round((a.y - t.y) * t.scale);
    u.c = a.c!;
    u.l = a.l;
    u.dx = d;
    u.dy = c;
    u.dw = Math.round((a.x + a.s - t.x) * t.scale) - d;
    u.dh = Math.round((a.y + a.s - t.y) * t.scale) - c;
    u.alpha = l;
    cache.ops.push(u);
  }
  return cache.ops;
}

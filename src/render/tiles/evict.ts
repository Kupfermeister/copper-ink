import type { Tile, TileCache } from './cache.ts';

/** Frees a tile's canvases and drops it (swap-remove from `all`). */
export function removeTile<C>(cache: TileCache<C>, e: Tile<C>): void {
  if (e.c) {
    cache.release(e.c);
    cache.countLevel(e.l, -1);
  }
  if (e.next) cache.release(e.next);
  e.c = null;
  e.next = null;
  cache.map.delete(e.key);
  const t = cache.all.pop()!;
  if (t !== e) {
    cache.all[e.idx] = t;
    t.idx = e.idx;
  }
  cache.dirty = true;
}

/** A tile may go when it is not shown, or when the target level fully covers it and no fading tile overlaps it. */
export function evictable<C>(cache: TileCache<C>, e: Tile<C>, now: number, fading: Tile<C>[]): boolean {
  if (!e.c || !cache.hasView || !cache.visible(e) || !cache.drawable(e.l)) return true;
  if (e.l === cache.tgt || e.l === cache.anchor()) return false;
  // Levels that are no longer a backup layer are never drawn, so they can go.
  if (!cache.backups().has(e.l)) return true;
  for (const r of fading)
    if (r === e || (r.x < e.x + e.s && r.x + r.s > e.x && r.y < e.y + e.s && r.y + r.s > e.y)) return false;
  return cache.levelCovers(cache.tgt, cache.clipToView(e), now, true, false);
}

/**
 * Frees least-recently-used evictable tiles until `need` more canvases fit the byte budget.
 * `soft` (prefetch) spares visible and currently wanted tiles. Returns whether they fit.
 */
export function evict<C>(cache: TileCache<C>, need: number, soft: boolean): boolean {
  const o = cache.bytesPerTile();
  const r = Math.floor(cache.o.maxBytes / o);
  if (cache.canvases + need <= r) return true;
  const i = cache.host.now();
  const s = cache.cand;
  // Candidates are gathered once per frame and consumed from candAt on.
  if (cache.candFrame !== cache.frame) {
    cache.candFrame = cache.frame;
    cache.candAt = 0;
    s.length = 0;
    cache.fadingRects(i, cache.fadingTmp);
    for (const a of cache.all) if (a.c && cache.evictable(a, i, cache.fadingTmp)) s.push(a);
    s.sort((a, l) => a.used - l.used);
  }
  for (let a = cache.candAt; a < s.length && cache.canvases + need > r; a++) {
    const l = s[a];
    if (!l.c || cache.map.get(l.key) !== l) {
      if (a === cache.candAt) cache.candAt++;
      continue;
    }
    if (soft && (cache.visible(l) || l.want === cache.gen)) continue;
    if (l.used !== cache.frame) {
      cache.remove(l);
      if (a === cache.candAt) cache.candAt++;
    }
  }
  return cache.canvases + need <= r;
}

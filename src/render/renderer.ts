import type { Debug, InkDoc, Item, LiveInk, Rect } from '../core/types.ts';
import type { Settings } from '../settings/types.ts';
import type { createViewport } from './viewport.ts';
import type { Scratch } from './scene.ts';
import type { DirtyFlash, DirtyRect } from './renderer/dirty.ts';
import type { OverlayDraw } from './renderer/liveLayer.ts';
import { inflateRect } from '../core/geometry.ts';
import { pageRect } from '../core/layout.ts';
import { blendOf } from '../core/paint.ts';
import { themeOf } from '../core/theme.ts';
import { PAPER_SHADOW_EXTENT } from './paper.ts';
import { freeScratch } from './scene.ts';
import { itemDirtyRect, pushDirty } from './renderer/dirty.ts';
import { hiddenChanges } from './renderer/liveLayer.ts';
import { renderOverlay } from './renderer/debugOverlay.ts';
import { context, layerCanvas } from './renderer/canvases.ts';
import { createPatchLayer } from './renderer/patchLayer.ts';
import { createTiles } from './renderer/tileSource.ts';
import { createPageBase } from './renderer/pageBase.ts';

export { context, layerCanvas } from './renderer/canvases.ts';
export { TILE_POOL_MAX } from './renderer/tileSource.ts';

type Viewport = ReturnType<typeof createViewport>;

export const MAX_DPR = 3;
export const NONE: ReadonlySet<string> = new Set();
/** Above this many queued dirty rects they are merged into one. */
export const MAX_RECTS = 6;
export const DIRTY_FLASH_MS = 350;
/** Quiet time after the last change before tiles are prefetched. */
export const IDLE_MS = 150;
/**
 * Zoomed out below this share of the fit-to-width zoom, pages are shown from their page pictures only: sharp tiles of many
 * pages at once cost more than a frame, and are freed (memory). FAR_LEAVE is the way back in (no flicker at the edge).
 */
export const FAR_ENTER = 0.45;
export const FAR_LEAVE = 0.55;

/**
 * Three canvases: compose (tiles of the whole scene, drawn by the tile cache), patch (exact redraws of changed areas
 * on top, until the tiles beneath catch up) and overlay (UI, debug), then the input surface.
 */
export function createRenderer(
  container: HTMLElement,
  doc: InkDoc,
  vp: Viewport,
  settings: () => Settings,
  debug: Debug,
) {
  const root = document.createElement('div');
  root.className = 'pn-render';
  root.style.cssText = 'position:absolute;inset:0;overflow:hidden;isolation:isolate;';
  const compose = layerCanvas('compose');
  const patch = layerCanvas('patch');
  const overlay = layerCanvas('overlay');
  const surface = document.createElement('div');
  surface.className = 'pn-surface';
  surface.style.cssText = 'position:absolute;inset:0;touch-action:none;-webkit-tap-highlight-color:transparent;';
  root.append(compose, patch, overlay, surface);
  container.appendChild(root);
  const composeCtx = context(compose);
  const overCtx = context(overlay);

  let destroyed = false;
  let raf = 0;
  let bw = 0;
  let bh = 0;
  let cssW = 0;
  let cssH = 0;
  let hidden: ReadonlySet<string> = NONE;
  const lives: LiveInk<Viewport>[] = [];
  const overlays: OverlayDraw<Viewport>[] = [];
  let overlayDirty = false;
  let overlayHas = false;
  let interacting = false;
  let composeDirty = true;
  let lastChange = 0;
  let idleTimer = 0;
  /** View the patch layer was last drawn for. */
  let rx = NaN;
  let ry = NaN;
  let rz = NaN;
  const turnOf = (): number => (vp.turned ? (vp.turnedRight ? 2 : 1) : 0);
  let farOut = false;
  let turned = turnOf();
  const flashes: DirtyFlash[] = [];
  const queue: DirtyRect[] = [];
  const tileScratch: Scratch = { a: null, b: null };
  const patchLayer = createPatchLayer({
    patch,
    doc,
    vp,
    settings,
    debug,
    lives,
    flashes,
    queue,
    size: () => ({ bw, bh, cssW, cssH }),
    hidden: () => hidden,
    onLoad: (i) => onLoad(i),
    covered: (r) => tiles.covered(r),
    markDirty: (l, r) => markDirty(l, r),
  });
  const { patched } = patchLayer;

  function paperRect(i: number): Rect | null {
    if (doc.layout === 'canvas' || i < 0 || i >= doc.data.pages.length) return null;
    const r = pageRect(doc, i);
    return r ? inflateRect(r, PAPER_SHADOW_EXTENT) : null;
  }

  const loadCbs: (() => void)[] = [];
  const onLoad = (i: number): (() => void) => {
    let cb = loadCbs[i];
    if (!cb) {
      cb = () => {
        if (destroyed) return;
        const r = paperRect(i);
        if (r) tiles.invalidate(vp.viewRect(r));
        else tiles.invalidate();
        base.invalidatePage(i);
        composeDirty = true;
        schedule();
      };
      loadCbs[i] = cb;
    }
    return cb;
  };

  const { tiles, pool } = createTiles({ doc, vp, settings, hidden: () => hidden, onLoad, scratch: tileScratch });
  const base = createPageBase({ doc, vp, settings, hidden: () => hidden, onLoad });

  function markDirty(l: DirtyRect['l'], r: Rect | null | undefined): void {
    pushDirty(queue, l, r, MAX_RECTS);
  }

  function markItem(pageIndex: number, it: Item): void {
    const r = itemDirtyRect(doc, pageIndex, it);
    if (r) {
      markDirty(it.kind === 'stroke' ? blendOf(it.color) : 'normal', r);
      tiles.invalidate(vp.viewRect(r));
      base.invalidate(r);
      composeDirty = true;
    }
  }

  function touched(): void {
    lastChange = performance.now();
  }

  const unsubDoc = doc.onChange((c) => {
    touched();
    if (c.type === 'items') {
      const i = doc.pageIndex(c.pageId);
      for (const it of c.added) markItem(i, it);
      for (const it of c.removed) markItem(i, it);
    } else if (c.type === 'paper' && paperRect(doc.pageIndex(c.pageId))) {
      const r = paperRect(doc.pageIndex(c.pageId)) as Rect;
      tiles.invalidate(vp.viewRect(r));
      base.invalidate(r);
      composeDirty = true;
    } else {
      loadCbs.length = 0;
      tiles.invalidate(undefined, true);
      base.relayout();
      patchLayer.clear();
      composeDirty = true;
    }
    schedule();
  });
  const unsubVp = vp.onChange(() => {
    touched();
    schedule();
  });

  function schedule(): void {
    if (raf === 0 && !destroyed && bw > 0) raf = window.requestAnimationFrame(frame);
  }

  function drawOverlay(now: number): void {
    const res = renderOverlay(overCtx, vp, overlays, flashes, now, bw, bh, DIRTY_FLASH_MS);
    overlayDirty = res.dirty;
    overlayHas = res.has;
  }

  function composeTiles(now: number): void {
    composeDirty = false;
    const c = composeCtx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.clearRect(0, 0, bw, bh);
    // Bottom up: plain white pages, the page backups, then the sharp tiles (older zoom levels beneath, new ones fading in).
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = interacting ? 'low' : 'high';
    c.fillStyle = '#fff';
    if (doc.layout === 'canvas') c.fillRect(0, 0, bw, bh);
    else {
      vp.applyTo(c);
      // Each page in its own paper color (a dark page never flashes white before its picture is there).
      for (let i = 0; i < doc.data.pages.length; i++) {
        const r = pageRect(doc, i);
        if (!r) continue;
        c.fillStyle = themeOf(doc.data.pages[i]).paper;
        c.fillRect(r.x, r.y, r.w, r.h);
      }
      const view = vp.worldRect({ x: vp.x, y: vp.y, w: cssW / vp.zoom, h: cssH / vp.zoom });
      // A page the sharp tiles already cover completely needs no backup beneath.
      base.draw(c, view, (r) => {
        const v = vp.viewRect(r);
        const x = Math.max(v.x, vp.x);
        const y = Math.max(v.y, vp.y);
        const w = Math.min(v.x + v.w, vp.x + cssW / vp.zoom) - x;
        const h = Math.min(v.y + v.h, vp.y + cssH / vp.zoom) - y;
        return w > 0 && h > 0 && tiles.covered({ x, y, w, h });
      });
      c.setTransform(1, 0, 0, 1, 0, 0);
    }
    for (const op of tiles.drawList(now)) {
      c.globalAlpha = op.alpha;
      c.drawImage(op.c, op.dx, op.dy, op.dw, op.dh);
    }
    c.globalAlpha = 1;
  }

  /** One more frame once the view has been quiet for IDLE_MS, so the tiles can prefetch. */
  function scheduleIdle(now: number): void {
    if (idleTimer !== 0 || destroyed) return;
    const delay = Math.max(0, IDLE_MS - (now - lastChange)) + 5;
    idleTimer = window.setTimeout(() => {
      idleTimer = 0;
      schedule();
    }, delay);
  }

  function frame(): void {
    raf = 0;
    if (destroyed || bw === 0) return;
    const now = performance.now();
    // Live ink advances first; it may commit itself (marking its strokes dirty) or leave.
    for (const live of lives.slice()) {
      const r = live.update(now);
      if (r && lives.includes(live)) markDirty(live.layer, r);
    }
    if (turnOf() !== turned) {
      turned = turnOf();
      tiles.reset();
      base.relayout();
      patchLayer.clear();
    }
    const moved = vp.x !== rx || vp.y !== ry || vp.zoom !== rz;
    // Fingers on the glass, or the camera still gliding after them: only cheap work this frame.
    const moving = interacting || vp.chasing();
    if (!moving) patchLayer.resume();
    if (doc.layout === 'pages' && vp.width > 0) {
      const share = vp.zoom / vp.fitZoom();
      const far = farOut ? share < FAR_LEAVE : share < FAR_ENTER;
      if (far !== farOut) {
        farOut = far;
        // Their memory goes back; the backups show the pages meanwhile.
        if (far) tiles.reset();
        composeDirty = true;
      }
    }
    const prefetch = !moving && lives.length === 0 && now - lastChange >= IDLE_MS && !farOut;
    tiles.setView({
      x: vp.x,
      y: vp.y,
      w: cssW / vp.zoom,
      h: cssH / vp.zoom,
      scale: vp.zoom * vp.dpr,
      interacting: moving,
      prefetch,
    });
    if (moved) {
      rx = vp.x;
      ry = vp.y;
      rz = vp.zoom;
      composeDirty = true;
      if (overlayHas || overlays.length > 0) overlayDirty = true;
      // The patch layer is in the old view: redraw (in the new one) what the tiles do not cover yet.
      patchLayer.rebase(now, moving);
    }
    // Frame budget for drawing new pictures: small while the view moves or ink is live, so gestures stay smooth.
    const busy = moving || lives.length > 0;
    const t0 = performance.now();
    if (base.work(t0 + (busy ? 2 : 4), busy)) composeDirty = true;
    if (!farOut) {
      tiles.work(performance.now() + (busy ? 3 : 6));
      if (tiles.lastMade > 0) composeDirty = true;
    }
    if (!farOut && tiles.needsFrames(now)) composeDirty = true;
    if (debug.enabled) debug.sample('render.full', performance.now() - t0);
    if (composeDirty) composeTiles(now);
    if (queue.length > 0) {
      const t1 = performance.now();
      let n = 0;
      for (const d of queue.splice(0)) n += patchLayer.draw(d.r, d.l, now);
      if (debug.enabled) {
        debug.sample('render.dirty', performance.now() - t1);
        debug.gauge('render.strokes', n);
      }
    }
    if (patched.length > 0) patchLayer.retire(now);
    if (debug.enabled) {
      const st = tiles.stats();
      debug.gauge('render.tiles', st.tiles);
      debug.gauge('render.tileMB', Math.round(st.bytes / 1048576));
      debug.gauge('render.baseMB', Math.round(base.bytes() / 1048576));
      debug.gauge('render.queued', st.queued);
      debug.gauge('render.fading', st.fading);
      debug.gauge('render.tileAvgMs', st.avgMs);
    }
    if (overlayDirty || flashes.length > 0) drawOverlay(now);
    if (
      (!farOut && tiles.needsFrames(now)) ||
      (base.pending() && !interacting && lives.length === 0) ||
      patched.length > 0 ||
      queue.length > 0 ||
      lives.some((v) => v.animating()) ||
      overlayDirty
    )
      schedule();
    else if (!prefetch && !interacting && lives.length === 0) scheduleIdle(now);
  }

  function markId(id: string): void {
    const f = doc.findItem(id);
    if (f) markItem(doc.pageIndex(f.page.id), f.item);
  }

  return {
    surface,
    resize(): void {
      if (destroyed) return;
      cssW = root.clientWidth;
      cssH = root.clientHeight;
      const d = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      bw = Math.round(cssW * d);
      bh = Math.round(cssH * d);
      for (const c of [compose, overlay]) {
        c.width = bw;
        c.height = bh;
        c.style.width = `${cssW}px`;
        c.style.height = `${cssH}px`;
      }
      vp.setSize(cssW, cssH, d);
      patchLayer.clear();
      patchLayer.release();
      overlayDirty = true;
      composeDirty = true;
      rx = NaN;
      schedule();
    },
    addLive(live: LiveInk<Viewport>): void {
      if (lives.includes(live)) return;
      lives.push(live);
      touched();
      markDirty(live.layer, live.bounds());
      schedule();
    },
    removeLive(live: LiveInk<Viewport>): void {
      const i = lives.indexOf(live);
      if (i < 0) return;
      lives.splice(i, 1);
      markDirty(live.layer, live.bounds());
      schedule();
    },
    requestFrame(): void {
      schedule();
    },
    setHidden(ids: ReadonlySet<string>): void {
      const next = ids.size > 0 ? ids : NONE;
      const changed = hiddenChanges(hidden, next);
      hidden = next;
      for (const id of changed) markId(id);
      if (changed.length > 0) {
        touched();
        schedule();
      }
    },
    setInteracting(on: boolean): void {
      if (on !== interacting) {
        interacting = on;
        schedule();
      }
    },
    addOverlay(draw: OverlayDraw<Viewport>): () => void {
      overlays.push(draw);
      overlayDirty = true;
      schedule();
      return () => {
        const i = overlays.indexOf(draw);
        if (i >= 0) overlays.splice(i, 1);
        overlayDirty = true;
        schedule();
      };
    },
    requestOverlay(): void {
      overlayDirty = true;
      schedule();
    },
    /** Redraw one world rect (e.g. an object picked up or put down) instead of everything. */
    invalidateArea(r: Rect): void {
      touched();
      markDirty('normal', r);
      tiles.invalidate(vp.viewRect(r));
      base.invalidate(r);
      composeDirty = true;
      schedule();
    },
    invalidate(): void {
      tiles.invalidate(undefined, true);
      base.invalidate();
      patchLayer.clear();
      composeDirty = true;
      schedule();
    },
    destroy(): void {
      destroyed = true;
      if (raf) window.cancelAnimationFrame(raf);
      window.clearTimeout(idleTimer);
      tiles.destroy();
      base.destroy();
      for (const c of pool) c.width = c.height = 0;
      pool.length = 0;
      unsubDoc();
      unsubVp();
      freeScratch(tileScratch);
      patchLayer.destroy();
      for (const c of [compose, patch, overlay]) c.width = c.height = 0;
      root.remove();
    },
  };
}

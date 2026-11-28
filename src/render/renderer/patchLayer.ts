// The renderer's patch layer: exact redraws of changed areas on top of the tiles, until the tiles beneath catch up.
import type { Debug, InkDoc, LiveInk, Rect } from '../../core/types.ts';
import type { Settings } from '../../settings/types.ts';
import type { createViewport } from '../viewport.ts';
import type { Scratch, SceneMatrix } from '../scene.ts';
import type { DirtyFlash, DirtyRect } from './dirty.ts';
import { inflateRect, rectsIntersect } from '../../core/geometry.ts';
import { drawScene, freeScratch } from '../scene.ts';
import { addPatched } from './dirty.ts';
import { liveTouches } from './liveLayer.ts';
import { context } from './canvases.ts';

type Viewport = ReturnType<typeof createViewport>;

export interface PatchHost {
  patch: HTMLCanvasElement;
  doc: InkDoc;
  vp: Viewport;
  settings: () => Settings;
  debug: Debug;
  lives: readonly LiveInk<Viewport>[];
  flashes: DirtyFlash[];
  queue: DirtyRect[];
  /** Backing-store size (device px) and CSS size of the view. */
  size(): { bw: number; bh: number; cssW: number; cssH: number };
  hidden(): ReadonlySet<string>;
  onLoad(i: number): () => void;
  /** True when the tiles fully cover this view rect. */
  covered(r: Rect, now: number): boolean;
  markDirty(l: DirtyRect['l'], r: Rect | null | undefined): void;
}

export function createPatchLayer(h: PatchHost) {
  const { patch, doc, vp, lives, queue } = h;
  let patchCtx: CanvasRenderingContext2D | null = null;
  patch.width = patch.height = 0;
  /** World rects drawn into the patch layer, waiting for the tiles to cover them. */
  const patched: Rect[] = [];
  const patchScratch: Scratch = { a: null, b: null };
  const opts = (): Settings['debugOptions'] => h.settings().debugOptions;

  /** Patch canvas, given a backing store on first use (it holds none while empty). */
  function patchContext(): CanvasRenderingContext2D {
    const { bw, bh, cssW, cssH } = h.size();
    if (!patchCtx || patch.width !== bw || patch.height !== bh) {
      patch.width = bw;
      patch.height = bh;
      patch.style.width = `${cssW}px`;
      patch.style.height = `${cssH}px`;
      patchCtx = context(patch);
    }
    return patchCtx;
  }

  function releasePatch(): void {
    if (patch.width !== 0) {
      patch.width = patch.height = 0;
      patchCtx = null;
      freeScratch(patchScratch);
    }
  }

  function clearPatch(): void {
    patched.length = 0;
    queue.length = 0;
    if (patchCtx) {
      const { bw, bh } = h.size();
      patchCtx.setTransform(1, 0, 0, 1, 0, 0);
      patchCtx.clearRect(0, 0, bw, bh);
    }
  }

  /** World rect -> device px rect of the view (1 px margin), or null when off screen. */
  function deviceRect(r: Rect): Rect | null {
    const { bw, bh } = h.size();
    const s = vp.zoom * vp.dpr;
    const v = vp.viewRect(r);
    const x0 = Math.max(0, Math.floor((v.x - vp.x) * s) - 1);
    const y0 = Math.max(0, Math.floor((v.y - vp.y) * s) - 1);
    const x1 = Math.min(bw, Math.ceil((v.x + v.w - vp.x) * s) + 1);
    const y1 = Math.min(bh, Math.ceil((v.y + v.h - vp.y) * s) + 1);
    return x1 <= x0 || y1 <= y0 ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  function viewMatrix(): SceneMatrix {
    const s = vp.zoom * vp.dpr;
    return vp.matrix(vp.x, vp.y, s);
  }

  function worldOfDevice(d: Rect): Rect {
    const s = vp.zoom * vp.dpr;
    return vp.worldRect({ x: vp.x + d.x / s, y: vp.y + d.y / s, w: d.w / s, h: d.h / s });
  }

  /** Redraws one dirty world rect into the patch layer, device-pixel aligned. Returns strokes drawn. */
  function drawPatch(r: Rect, l: DirtyRect['l'], now: number): number {
    const dev = deviceRect(r);
    if (!dev) return 0;
    const ctx = patchContext();
    const area = worldOfDevice(dev);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(dev.x, dev.y, dev.w, dev.h);
    ctx.clip();
    ctx.clearRect(dev.x, dev.y, dev.w, dev.h);
    const n = drawScene<Viewport>(ctx, doc, area, viewMatrix(), dev, {
      hidden: h.hidden(),
      additiveDark: h.settings().additiveDark,
      solo: opts().soloLayer,
      lives,
      vp,
      dpr: vp.dpr,
      onLoad: h.onLoad,
      scratch: patchScratch,
    });
    ctx.restore();
    addPatched(patched, area);
    if (opts().showDirty && h.debug.enabled) h.flashes.push({ r: area, t: now, l });
    return n;
  }

  /** Drops patched areas the tiles now cover, re-queueing neighbours whose margin the clear cut into. */
  function retirePatches(now: number): void {
    for (let i = patched.length - 1; i >= 0; i--) {
      const r = patched[i];
      if (liveTouches(lives, r) || !h.covered(vp.viewRect(r), now)) continue;
      const dev = deviceRect(r);
      patched.splice(i, 1);
      if (dev && patchCtx) {
        patchCtx.setTransform(1, 0, 0, 1, 0, 0);
        patchCtx.clearRect(dev.x, dev.y, dev.w, dev.h);
        for (const p of patched)
          if (rectsIntersect(inflateRect(p, 2 / (vp.zoom * vp.dpr)), r)) h.markDirty('normal', p);
      }
    }
    if (patched.length === 0 && queue.length === 0) releasePatch();
  }

  /** Patched areas set aside while the view moves (redrawn once it stops). */
  const deferred: Rect[] = [];

  /**
   * The patch layer is in the old view: redraw (in the new one) what the tiles do not cover yet. While the view moves
   * (`moving`) that redraw waits: exact redraws of whole areas every frame were what made zooming lag. The page
   * pictures underneath already show the change.
   */
  function rebase(now: number, moving = false): void {
    const keep: Rect[] = [];
    for (const r of patched) if (liveTouches(lives, r) || !h.covered(vp.viewRect(r), now)) keep.push(r);
    patched.length = 0;
    if (patchCtx) {
      const { bw, bh } = h.size();
      patchCtx.setTransform(1, 0, 0, 1, 0, 0);
      patchCtx.clearRect(0, 0, bw, bh);
    }
    for (const r of keep) {
      if (moving && !liveTouches(lives, r)) deferred.push(r);
      else h.markDirty('normal', r);
    }
    if (keep.length === 0 && queue.length === 0 && deferred.length === 0) releasePatch();
  }

  /** The view stopped: what waited gets its exact redraw. */
  function resume(): void {
    for (const r of deferred.splice(0)) h.markDirty('normal', r);
  }

  return {
    patched,
    clear: clearPatch,
    release: releasePatch,
    draw: drawPatch,
    retire: retirePatches,
    rebase,
    resume,
    destroy(): void {
      freeScratch(patchScratch);
      patchCtx = null;
    },
  };
}

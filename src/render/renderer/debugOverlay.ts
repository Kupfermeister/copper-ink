// The renderer's overlay canvas pass: overlay callbacks (tool UI, debug points/boxes/touches) and dirty flashes.
import type { DirtyFlash } from './dirty.ts';
import type { OverlayDraw } from './liveLayer.ts';
import { drawDirtyFlashes } from './dirty.ts';
import { drawOverlays } from './liveLayer.ts';

export interface OverlayView {
  readonly zoom: number;
  applyTo(ctx: CanvasRenderingContext2D): void;
}

export interface OverlayResult {
  /** Something must be redrawn next frame (flashes still fading). */
  dirty: boolean;
  /** The overlay shows anything at all. */
  has: boolean;
}

/** Clears and redraws the overlay; drops flashes older than flashMs (mutates `flashes`). */
export function renderOverlay<V extends OverlayView>(
  c: CanvasRenderingContext2D,
  vp: V,
  overlays: readonly OverlayDraw<V>[],
  flashes: DirtyFlash[],
  now: number,
  w: number,
  h: number,
  flashMs: number,
): OverlayResult {
  let dirty = false;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, w, h);
  while (flashes.length > 0 && now - flashes[0].t > flashMs) flashes.shift();
  const has = overlays.length > 0 || flashes.length > 0;
  if (!has) return { dirty, has };
  vp.applyTo(c);
  drawOverlays(c, overlays, vp);
  if (flashes.length > 0) {
    drawDirtyFlashes(c, flashes, now, vp.zoom, flashMs);
    dirty = true;
  }
  return { dirty, has };
}

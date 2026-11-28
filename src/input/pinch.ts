import { PINCH_MIN_RADIUS } from '../core/constants.ts';
import type { Point } from '../core/types.ts';

/** What a pinch drives: usually the camera/viewport. */
export interface PinchTarget {
  panBy(dx: number, dy: number): void;
  zoomAt(center: Point, factor: number): void;
}

/**
 * Tracks a multi-finger gesture as centroid motion (pan) plus mean finger
 * spread relative to the spread at the last rebase (zoom).
 */
export class PinchTracker {
  cx = 0;
  cy = 0;
  r0 = 0;
  ratio = 1;
  n = 0;

  /** Restart from the current fingers, e.g. when a finger is added or lifted. */
  rebase(points: readonly Point[]): void {
    this.n = points.length;
    const c = centroid(points);
    this.cx = c.x;
    this.cy = c.y;
    this.r0 = this.n >= 2 ? meanSpread(points, c) : 0;
    this.ratio = 1;
  }

  apply(target: PinchTarget, points: readonly Point[]): void {
    // A finger came or went since the last rebase: its centroid and spread mean something else now (applying them
    // made the view jump and zoom out when a finger lifted). Start over from here instead.
    if (points.length !== this.n) {
      this.rebase(points);
      return;
    }
    const c = centroid(points);
    const dx = c.x - this.cx;
    const dy = c.y - this.cy;
    if (dx !== 0 || dy !== 0) target.panBy(dx, dy);
    this.cx = c.x;
    this.cy = c.y;
    if (this.n >= 2 && this.r0 > PINCH_MIN_RADIUS) {
      const ratio = Math.max(meanSpread(points, c), 1) / this.r0;
      if (ratio !== this.ratio) target.zoomAt(c, ratio / this.ratio);
      this.ratio = ratio;
    }
  }
}

export function centroid(points: readonly Point[]): Point {
  let sx = 0;
  let sy = 0;
  for (const p of points) {
    sx += p.x;
    sy += p.y;
  }
  const count = Math.max(points.length, 1);
  return { x: sx / count, y: sy / count };
}

export function meanSpread(points: readonly Point[], center: Point): number {
  let total = 0;
  for (const p of points) total += Math.hypot(p.x - center.x, p.y - center.y);
  return points.length > 0 ? total / points.length : 0;
}

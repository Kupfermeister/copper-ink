import { Trace } from './trace.ts';

export interface Sample {
  x: number;
  y: number;
}

/** How many kept points back a backtrack may rewind to. */
export const REWIND_LOOKBACK = 48;

/**
 * A stroke while it is drawn: one polyline through the pen's path, ending exactly at the pen. A point is kept only once
 * the pen is `minDist` from the last kept one, so the line has few segments from the start and pen jitter never widens
 * it. When the pen jumps back over its own line, the trace is rewound to the nearest earlier point.
 */
export class LiveStroke {
  readonly minDist: number;
  readonly trace = new Trace();
  /** Newest pen position (the line's end), when it is not a kept point itself. */
  pen: Sample | null = null;
  rewinds = 0;
  /** A lone sample that looked like a backtrack, held until the next batch shows its direction. */
  held: Sample | null = null;

  constructor(minDist: number) {
    this.minDist = minDist;
  }

  get n(): number {
    return this.trace.n;
  }

  add(pts: readonly Sample[]): void {
    const t = this.held ? [this.held, ...pts] : pts;
    this.held = null;
    const tr = this.trace;
    const first = t[0];
    if (first && tr.n > 1) {
      const last = tr.n - 1;
      const dLast = Math.hypot(first.x - tr.x[last], first.y - tr.y[last]);
      if (dLast > 2 * this.minDist) {
        let best = last;
        let bestD = dLast;
        for (let u = last - 1; u >= Math.max(0, last - REWIND_LOOKBACK); u--) {
          const d = Math.hypot(first.x - tr.x[u], first.y - tr.y[u]);
          if (d < bestD) {
            bestD = d;
            best = u;
          }
        }
        if (best < last && bestD < dLast / 2) {
          if (t.length === 1) {
            this.held = first;
            return;
          }
          const end = t[t.length - 1];
          // Rewind only when the batch heads the same way the dropped stretch went.
          if ((tr.x[last] - tr.x[best]) * (end.x - first.x) + (tr.y[last] - tr.y[best]) * (end.y - first.y) > 0) {
            tr.truncate(best + 1);
            this.pen = null;
            this.rewinds++;
          }
        }
      }
    }
    for (const p of t) this.pen = this.trace.push(p.x, p.y, this.minDist) ? null : p;
  }

  /** The finished line (flat xy, 1-6-1 smoothed except at corners) and its corners. */
  finalLine(cornerW: number, cornerTurn: number): { xy: Float64Array; corners: number[] } {
    const tr = this.trace;
    if (this.held) {
      this.pen = this.held;
      this.held = null;
    }
    if (this.pen) {
      tr.push(this.pen.x, this.pen.y, 0);
      this.pen = null;
    }
    const n = tr.n;
    const xy = new Float64Array(2 * n);
    for (let l = 0; l < n; l++) {
      xy[2 * l] = tr.x[l];
      xy[2 * l + 1] = tr.y[l];
    }
    const corners = tr.corners(cornerW, cornerTurn);
    const isCorner = new Set(corners);
    for (let l = 1; l + 1 < n; l++) {
      if (!isCorner.has(l)) {
        xy[2 * l] = (tr.x[l - 1] + 6 * tr.x[l] + tr.x[l + 1]) / 8;
        xy[2 * l + 1] = (tr.y[l - 1] + 6 * tr.y[l] + tr.y[l + 1]) / 8;
      }
    }
    return { xy, corners };
  }
}

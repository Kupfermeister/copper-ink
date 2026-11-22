/** A point that `pointAt` writes into. */
export interface TracePoint {
  x: number;
  y: number;
}

/** The pen's path as a polyline with arclength, plus its sharp corners (found when the stroke is finished). */
export class Trace {
  x: number[] = [];
  y: number[] = [];
  /** Arclength at each sample. */
  c: number[] = [];

  get n(): number {
    return this.x.length;
  }

  get length(): number {
    return this.c.length > 0 ? this.c[this.c.length - 1] : 0;
  }

  /** Adds a sample unless it is closer than `minDist` to the last one. Returns whether it was added. */
  push(x: number, y: number, minDist: number): boolean {
    const n = this.x.length;
    let c = 0;
    if (n > 0) {
      const d = Math.hypot(x - this.x[n - 1], y - this.y[n - 1]);
      if (d === 0 || d < minDist) return false;
      c = this.c[n - 1] + d;
    }
    this.x.push(x);
    this.y.push(y);
    this.c.push(c);
    return true;
  }

  /** Keeps only the first `n` samples. */
  truncate(n: number): void {
    this.x.length = n;
    this.y.length = n;
    this.c.length = n;
  }

  /** Point on the polyline at arclength s (clamped). */
  pointAt(s: number, out: TracePoint): void {
    const { x, y, c } = this;
    let lo = 0;
    let hi = c.length - 1;
    if (hi <= 0) {
      out.x = x[0] ?? 0;
      out.y = y[0] ?? 0;
      return;
    }
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (c[mid] <= s) lo = mid;
      else hi = mid;
    }
    const d = c[hi] - c[lo];
    const f = d > 0 ? Math.min(1, Math.max(0, (s - c[lo]) / d)) : 0;
    out.x = x[lo] + (x[hi] - x[lo]) * f;
    out.y = y[lo] + (y[hi] - y[lo]) * f;
  }

  /** Angle between the directions arriving at and leaving sample j, measured over `w` of line on each side. */
  turnAt(j: number, w: number): number {
    const cj = this.c[j];
    if (cj < w || this.length - cj < w) return 0;
    this.pointAt(cj - w, TURN_A);
    this.pointAt(cj + w, TURN_B);
    const ux = this.x[j] - TURN_A.x;
    const uy = this.y[j] - TURN_A.y;
    const vx = TURN_B.x - this.x[j];
    const vy = TURN_B.y - this.y[j];
    const den = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    return den > 0 ? Math.acos(Math.min(1, Math.max(-1, (ux * vx + uy * vy) / den))) : 0;
  }

  /** Sharp corners, ascending sample indexes: samples turning more than `minTurn` (radians), the sharpest within `w`. */
  corners(w: number, minTurn: number): number[] {
    const { c } = this;
    const n = c.length;
    const turn = c.map((_, j) => this.turnAt(j, w));
    const out: number[] = [];
    for (let j = 0; j < n; j++) {
      const tj = turn[j];
      let corner = tj > minTurn;
      for (let k = j - 1; corner && k >= 0 && c[j] - c[k] <= w; k--) if (turn[k] >= tj) corner = false;
      for (let k = j + 1; corner && k < n && c[k] - c[j] <= w; k++) if (turn[k] > tj) corner = false;
      const last = out[out.length - 1];
      if (corner && (last === undefined || c[j] - c[last] > w)) out.push(j);
    }
    return out;
  }
}

/** Scratch points for `turnAt` (shared, so no allocation per sample). */
export const TURN_A: TracePoint = { x: 0, y: 0 };
export const TURN_B: TracePoint = { x: 0, y: 0 };

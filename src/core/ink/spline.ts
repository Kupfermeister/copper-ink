/**
 * The stroke curve: a centripetal Catmull-Rom spline through the stored knots. The curve passes through every knot,
 * so the error of a stored stroke is easy to measure and rounding a knot moves the line by at most that rounding.
 * Centripetal parametrization never loops or overshoots at tight turns. A corner knot ends one smooth run and starts
 * the next: the curve may turn sharply there. Each piece is converted to a cubic Bézier, drawn natively by canvas.
 */

/** Flat [p0x,p0y, c1x,c1y, c2x,c2y, p1x,p1y] per piece. A single knot gives no pieces (it is a dot). */
export type Beziers = Float64Array;

/** The subset of a canvas path that tracePath draws into (core stays DOM-free). */
export interface PathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
}

/**
 * Bézier pieces through knots (flat xy, n points). `isCorner(i)` marks interior knots where the curve may turn sharply.
 * The ends (and both sides of a corner) behave as if the line continued straight past them.
 */
export function toBeziers(k: ArrayLike<number>, n: number, isCorner: (i: number) => boolean): Beziers {
  const out = new Float64Array(Math.max(0, n - 1) * 8);
  for (let i = 0; i + 1 < n; i++) {
    const x1 = k[2 * i];
    const y1 = k[2 * i + 1];
    const x2 = k[2 * i + 2];
    const y2 = k[2 * i + 3];
    // Neighbours; a missing one (end / corner) is the mirror image of the far knot.
    const hasPrev = i > 0 && !isCorner(i);
    const hasNext = i + 2 < n && !isCorner(i + 1);
    const x0 = hasPrev ? k[2 * i - 2] : 2 * x1 - x2;
    const y0 = hasPrev ? k[2 * i - 1] : 2 * y1 - y2;
    const x3 = hasNext ? k[2 * i + 4] : 2 * x2 - x1;
    const y3 = hasNext ? k[2 * i + 5] : 2 * y2 - y1;
    // d = |segment|^0.5 (centripetal).
    const d1 = Math.sqrt(Math.hypot(x1 - x0, y1 - y0));
    const d2 = Math.sqrt(Math.hypot(x2 - x1, y2 - y1));
    const d3 = Math.sqrt(Math.hypot(x3 - x2, y3 - y2));
    const o = i * 8;
    out[o] = x1;
    out[o + 1] = y1;
    out[o + 6] = x2;
    out[o + 7] = y2;
    if (d2 < 1e-9) {
      out[o + 2] = x1;
      out[o + 3] = y1;
      out[o + 4] = x2;
      out[o + 5] = y2;
      continue;
    }
    if (d1 < 1e-9) {
      out[o + 2] = x1;
      out[o + 3] = y1;
    } else {
      const a = d1 * d1;
      const b = d2 * d2;
      const m = 2 * a + 3 * d1 * d2 + b;
      const den = 3 * d1 * (d1 + d2);
      out[o + 2] = (a * x2 - b * x0 + m * x1) / den;
      out[o + 3] = (a * y2 - b * y0 + m * y1) / den;
    }
    if (d3 < 1e-9) {
      out[o + 4] = x2;
      out[o + 5] = y2;
    } else {
      const a = d3 * d3;
      const b = d2 * d2;
      const m = 2 * a + 3 * d3 * d2 + b;
      const den = 3 * d3 * (d3 + d2);
      out[o + 4] = (a * x1 - b * x3 + m * x2) / den;
      out[o + 5] = (a * y1 - b * y3 + m * y2) / den;
    }
  }
  return out;
}

/** Bézier pieces of a stored knot list with a sorted corner index list. */
export function beziersOf(knots: ArrayLike<number>, corners: ArrayLike<number>): Beziers {
  const set = corners.length > 0 ? new Set(Array.from(corners)) : null;
  return toBeziers(knots, knots.length / 2, set ? (i) => set.has(i) : () => false);
}

/** Appends the curve to a path: native cubics, exact at any zoom. A single knot becomes a tiny segment (a dot). */
export function tracePath(path: PathSink, knots: ArrayLike<number>, bz: Beziers): void {
  if (knots.length < 2) return;
  path.moveTo(knots[0], knots[1]);
  if (bz.length === 0) {
    path.lineTo(knots[0] + 0.01, knots[1]); // zero-length subpaths draw no cap in WebKit
    return;
  }
  for (let o = 0; o < bz.length; o += 8) {
    path.bezierCurveTo(bz[o + 2], bz[o + 3], bz[o + 4], bz[o + 5], bz[o + 6], bz[o + 7]);
  }
}

/** Point on piece `o` (offset into bz) at t. */
export function bezierAt(bz: Beziers, o: number, t: number, out: { x: number; y: number }): void {
  const s = 1 - t;
  const a = s * s * s;
  const b = 3 * s * s * t;
  const c = 3 * s * t * t;
  const d = t * t * t;
  out.x = a * bz[o] + b * bz[o + 2] + c * bz[o + 4] + d * bz[o + 6];
  out.y = a * bz[o + 1] + b * bz[o + 3] + c * bz[o + 5] + d * bz[o + 7];
}

/**
 * Samples the curve as a polyline (flat xy) within `tol` of it. With `param`, each sample's position is pushed as
 * piece + t (0..pieces). A single knot gives one point.
 */
export function flattenBeziers(knots: ArrayLike<number>, bz: Beziers, tol: number, param?: number[]): number[] {
  const out: number[] = [];
  if (knots.length < 2) return out;
  out.push(knots[0], knots[1]);
  param?.push(0);
  const at = { x: 0, y: 0 };
  const t2 = Math.max(tol, 1e-6);
  for (let o = 0, k = 0; o < bz.length; o += 8, k++) {
    // Max deviation of a cubic from its chord is bounded by 3/4 of the largest second difference of its controls.
    const ddx = Math.max(Math.abs(bz[o] - 2 * bz[o + 2] + bz[o + 4]), Math.abs(bz[o + 2] - 2 * bz[o + 4] + bz[o + 6]));
    const ddy = Math.max(Math.abs(bz[o + 1] - 2 * bz[o + 3] + bz[o + 5]), Math.abs(bz[o + 3] - 2 * bz[o + 5] + bz[o + 7]));
    const dd = Math.hypot(ddx, ddy);
    const steps = Math.min(512, Math.max(1, Math.ceil(Math.sqrt((0.75 * dd) / t2))));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      bezierAt(bz, o, t, at);
      out.push(at.x, at.y);
      param?.push(k + t);
    }
  }
  return out;
}

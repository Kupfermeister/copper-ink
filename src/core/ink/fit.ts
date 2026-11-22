import { bezierAt, toBeziers } from './spline.ts';

export interface Fit {
  /** Knot positions, flat xy, already rounded to the grid. */
  knots: Float64Array;
  /** Knot indexes that are corners, ascending. */
  corners: number[];
  /** Sample index (into the fitted polyline) each knot came from, ascending. */
  index: number[];
  /** Largest distance between the stored curve and the polyline, doc units. */
  error: number;
}

/**
 * The fewest knots whose curve stays within `tol` of the polyline `xy` (n samples), with the knots rounded to a grid
 * of `step` before every error check, so the error is that of the curve that will actually be stored and reloaded.
 * `cornerAt` are sample indexes that must become corner knots.
 *
 * Start from a coarse Douglas-Peucker guess, add a knot at the worst sample of every piece that is too far off until
 * all fit, then try to drop each knot again (adding knots changes the neighbours' tangents, so some become redundant).
 */
export function fitKnots(xy: ArrayLike<number>, n: number, cornerAt: Iterable<number>, tol: number, step: number): Fit {
  const q = (v: number): number => Math.round(v / step) * step + 0;
  if (n === 0) return { knots: new Float64Array(0), corners: [], index: [], error: 0 };
  let far = 0;
  for (let i = 1; i < n; i++) far = Math.max(far, Math.hypot(xy[2 * i] - xy[0], xy[2 * i + 1] - xy[1]));
  if (n === 1 || far <= tol) {
    return { knots: Float64Array.of(q(xy[0]), q(xy[1])), corners: [], index: [0], error: far };
  }

  const required = new Set<number>([0, n - 1]);
  const cornerSet = new Set<number>();
  for (const c of cornerAt) {
    if (c > 0 && c < n - 1) {
      required.add(c);
      cornerSet.add(c);
    }
  }
  const req = [...required].sort((a, b) => a - b);
  let idx: number[] = [];
  for (let r = 0; r + 1 < req.length; r++) {
    const part = douglasPeucker(xy, req[r], req[r + 1], tol);
    if (r > 0) part.shift();
    idx.push(...part);
  }

  /** Error of piece k of the knot list `ix`, and the sample where it is worst. */
  const pieceError = (ix: number[], k: number): { err: number; worst: number } => {
    // Only the knots around piece k matter: k-1 .. k+2.
    const a = Math.max(0, k - 1);
    const z = Math.min(ix.length - 1, k + 2);
    const kn: number[] = [];
    for (let j = a; j <= z; j++) kn.push(q(xy[2 * ix[j]]), q(xy[2 * ix[j] + 1]));
    const bz = toBeziers(kn, z - a + 1, (j) => cornerSet.has(ix[a + j]));
    return pieceDeviation(xy, ix[k], ix[k + 1], bz, (k - a) * 8, tol);
  };

  for (let round = 0; round < 64; round++) {
    const add: number[] = [];
    for (let k = 0; k + 1 < idx.length; k++) {
      if (idx[k + 1] - idx[k] < 2) continue;
      const { err, worst } = pieceError(idx, k);
      if (err > tol && worst > idx[k] && worst < idx[k + 1]) add.push(worst);
    }
    if (add.length === 0) break;
    idx = [...new Set([...idx, ...add])].sort((a, b) => a - b);
  }

  // Drop knots that are no longer needed: the three pieces around a removed knot must all still fit.
  for (let k = 1; k + 1 < idx.length; ) {
    if (required.has(idx[k])) {
      k++;
      continue;
    }
    const without = idx.slice(0, k).concat(idx.slice(k + 1));
    let ok = true;
    for (let p = Math.max(0, k - 2); ok && p <= Math.min(without.length - 2, k); p++) ok = pieceError(without, p).err <= tol;
    if (ok) idx = without;
    else k++;
  }

  // Rounding can make neighbours coincide: drop exact duplicates (never a corner or an end).
  const knots: number[] = [];
  const index: number[] = [];
  const corners: number[] = [];
  for (let k = 0; k < idx.length; k++) {
    const x = q(xy[2 * idx[k]]);
    const y = q(xy[2 * idx[k] + 1]);
    const L = knots.length;
    if (L > 0 && knots[L - 2] === x && knots[L - 1] === y && !required.has(idx[k])) continue;
    if (cornerSet.has(idx[k])) corners.push(index.length);
    knots.push(x, y);
    index.push(idx[k]);
  }
  let error = 0;
  for (let k = 0; k + 1 < index.length; k++) error = Math.max(error, pieceError(index, k).err);
  return { knots: Float64Array.from(knots), corners, index, error };
}

/** Douglas-Peucker indexes on samples a..z (inclusive), ascending. */
export function douglasPeucker(xy: ArrayLike<number>, a0: number, z0: number, tol: number): number[] {
  const keep = new Set<number>([a0, z0]);
  const stack = [a0, z0];
  while (stack.length > 0) {
    const z = stack.pop() as number;
    const a = stack.pop() as number;
    let best = -1;
    let at = -1;
    for (let i = a + 1; i < z; i++) {
      const d = segDist(xy[2 * i], xy[2 * i + 1], xy[2 * a], xy[2 * a + 1], xy[2 * z], xy[2 * z + 1]);
      if (d > best) {
        best = d;
        at = i;
      }
    }
    if (best > tol) {
      keep.add(at);
      stack.push(a, at, at, z);
    }
  }
  return [...keep].sort((x, y) => x - y);
}

/** Reused output point for bezierAt. */
export const FIT_SCRATCH = { x: 0, y: 0 };

/**
 * Two-way distance between samples a..z of the polyline and the Bézier piece at offset o: the worst sample's distance
 * to the curve, and the worst curve point's distance to the polyline (catches bulges between samples).
 */
export function pieceDeviation(xy: ArrayLike<number>, a: number, z: number, bz: Float64Array, o: number, tol: number): { err: number; worst: number } {
  const len = Math.hypot(bz[o + 2] - bz[o], bz[o + 3] - bz[o + 1]) + Math.hypot(bz[o + 4] - bz[o + 2], bz[o + 5] - bz[o + 3])
    + Math.hypot(bz[o + 6] - bz[o + 4], bz[o + 7] - bz[o + 5]);
  const steps = Math.min(128, Math.max(4, Math.ceil(len / Math.max(tol, 1e-6))));
  const cx = new Float64Array(steps + 1);
  const cy = new Float64Array(steps + 1);
  for (let i = 0; i <= steps; i++) {
    bezierAt(bz, o, i / steps, FIT_SCRATCH);
    cx[i] = FIT_SCRATCH.x;
    cy[i] = FIT_SCRATCH.y;
  }
  // Both sides run in the same direction, so each nearest-segment search starts where the previous one ended and
  // looks only a little around it; only a point that seems out of tolerance gets the exhaustive search.
  let err = 0;
  let worst = a;
  let jc = 0;
  for (let i = a; i <= z; i++) {
    const px = xy[2 * i];
    const py = xy[2 * i + 1];
    let d = Infinity;
    const j0 = Math.max(0, jc - 2);
    const j1 = Math.min(steps, jc + 6);
    for (let j = j0; j < j1; j++) {
      const e = segDist(px, py, cx[j], cy[j], cx[j + 1], cy[j + 1]);
      if (e < d) {
        d = e;
        jc = j;
      }
    }
    if (d > tol) {
      for (let j = 0; j < steps; j++) {
        const e = segDist(px, py, cx[j], cy[j], cx[j + 1], cy[j + 1]);
        if (e < d) {
          d = e;
          jc = j;
        }
      }
    }
    if (d > err) {
      err = d;
      worst = i;
    }
  }
  let ic = a;
  for (let j = 1; j < steps; j++) {
    let d = Infinity;
    const i0 = Math.max(a, ic - 2);
    const i1 = Math.min(z, ic + 6);
    for (let i = i0; i < i1; i++) {
      const e = segDist(cx[j], cy[j], xy[2 * i], xy[2 * i + 1], xy[2 * i + 2], xy[2 * i + 3]);
      if (e < d) {
        d = e;
        ic = i;
      }
    }
    if (d > tol) {
      for (let i = a; i < z; i++) {
        const e = segDist(cx[j], cy[j], xy[2 * i], xy[2 * i + 1], xy[2 * i + 2], xy[2 * i + 3]);
        if (e < d) {
          d = e;
          ic = i;
        }
      }
    }
    if (d > err) {
      err = d;
      worst = Math.min(z - 1, Math.max(a + 1, ic + 1));
    }
  }
  return { err, worst };
}

export function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const l2 = vx * vx + vy * vy;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * vx + (py - ay) * vy) / l2)) : 0;
  return Math.hypot(ax + t * vx - px, ay + t * vy - py);
}

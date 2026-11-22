import type { Rect, StrokeItem } from '../types.ts';
import { beziersOf, flattenBeziers, type Beziers } from './spline.ts';

/** Flattening tolerance for hit-testing / cutting, doc units. */
export const FLAT_TOL = 0.04;

const bzCache = new WeakMap<StrokeItem, Beziers>();
const polyCache = new WeakMap<StrokeItem, Float64Array>();

/** The item's curve pieces (items are immutable, so this is cached per object). */
export function strokeBeziers(s: StrokeItem): Beziers {
  let b = bzCache.get(s);
  if (!b) {
    b = beziersOf(s.knots, s.corners);
    bzCache.set(s, b);
  }
  return b;
}

/** The item's curve as a dense polyline, flat xy (one point for a dot). Cached. */
export function strokePolyline(s: StrokeItem): Float64Array {
  let p = polyCache.get(s);
  if (!p) {
    p = Float64Array.from(flattenBeziers(s.knots, strokeBeziers(s), FLAT_TOL));
    polyCache.set(s, p);
  }
  return p;
}

/**
 * Bounds of the drawn stroke: the curve's control points (a Bezier never leaves their hull)
 * inflated by width/2 + 1.
 */
export function computeStrokeBBox(knots: ArrayLike<number>, corners: ArrayLike<number>, width: number): Rect {
  if (knots.length < 2) return { x: 0, y: 0, w: 0, h: 0 };
  let x0 = knots[0];
  let y0 = knots[1];
  let x1 = x0;
  let y1 = y0;
  const bz = beziersOf(knots, corners);
  for (let i = 0; i < bz.length; i += 2) {
    const x = bz[i];
    const y = bz[i + 1];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const pad = width / 2 + 1;
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
}

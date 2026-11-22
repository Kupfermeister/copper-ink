import type { Point, StrokeItem } from '../types.ts';
import { pointSegDistSq, segSegDistSq } from '../geometry.ts';
import { strokePolyline } from './shape.ts';

/**
 * Does the capsule (segment a→b, radius r) touch the stroke, i.e. is the distance from the
 * capsule axis to the stroke's centerline <= r + stroke.width / 2? A 1-point stroke is a dot.
 */
export function strokeHitsCapsule(stroke: StrokeItem, a: Point, b: Point, r: number): boolean {
  const reach = r + stroke.width / 2;
  if (!(reach >= 0)) return false;
  const limit = reach * reach;
  const poly = strokePolyline(stroke);
  const n = poly.length >> 1;
  if (n === 0) return false;
  if (n === 1) return pointSegDistSq(poly[0], poly[1], a.x, a.y, b.x, b.y) <= limit;
  for (let i = 1; i < n; i++)
    if (segSegDistSq(poly[2 * i - 2], poly[2 * i - 1], poly[2 * i], poly[2 * i + 1], a.x, a.y, b.x, b.y) <= limit)
      return true;
  return false;
}

/**
 * Cuts a flat xy polyline exactly at the edge of the capsule a→b of radius `reach`.
 * Returns the surviving pieces (flat xy), or null if the capsule misses the polyline.
 */
export function cutPoints(pts: ArrayLike<number>, a: Point, b: Point, reach: number): number[][] | null {
  const n = pts.length >> 1;
  if (n === 0 || !(reach >= 0)) return null;
  const limit = reach * reach;
  const inside = (i: number): boolean => pointSegDistSq(pts[2 * i], pts[2 * i + 1], a.x, a.y, b.x, b.y) <= limit;
  if (n === 1) return inside(0) ? [] : null;
  const lerpAt = (i: number, t: number): number[] => [
    pts[2 * i] + (pts[2 * i + 2] - pts[2 * i]) * t,
    pts[2 * i + 1] + (pts[2 * i + 3] - pts[2 * i + 1]) * t,
  ];
  const pointAt = (i: number): number[] => [pts[2 * i], pts[2 * i + 1]];
  const pieces: number[][] = [];
  let cur: number[] = [];
  let hit = false;
  if (inside(0)) hit = true;
  else cur.push(...pointAt(0));
  for (let i = 0; i < n - 1; i++) {
    const iv = capsuleInterval(pts[2 * i], pts[2 * i + 1], pts[2 * i + 2], pts[2 * i + 3], a, b, limit);
    if (!iv) {
      cur.push(...pointAt(i + 1));
      continue;
    }
    hit = true;
    if (iv[0] > 0) {
      if (cur.length === 0) cur.push(...pointAt(i));
      cur.push(...lerpAt(i, iv[0]));
    }
    if (cur.length > 0) pieces.push(cur);
    cur = iv[1] < 1 ? [...lerpAt(i, iv[1]), ...pointAt(i + 1)] : [];
  }
  if (cur.length > 0) pieces.push(cur);
  return hit ? pieces : null;
}

/**
 * Interval of t in [0,1] where P + t(Q-P) is within the capsule (squared radius `limit`), or null.
 * Distance to a segment is convex in t: ternary search for the minimum, then bisect each edge.
 */
function capsuleInterval(
  px: number,
  py: number,
  qx: number,
  qy: number,
  a: Point,
  b: Point,
  limit: number,
): [number, number] | null {
  const distAt = (t: number): number => pointSegDistSq(px + (qx - px) * t, py + (qy - py) * t, a.x, a.y, b.x, b.y);
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 28; k++) {
    const m1 = lo + (hi - lo) / 3;
    const m2 = hi - (hi - lo) / 3;
    if (distAt(m1) < distAt(m2)) hi = m2;
    else lo = m1;
  }
  const mid = (lo + hi) / 2;
  if (distAt(mid) > limit) return null;
  let start = 0;
  if (distAt(0) > limit) {
    let l = 0;
    let r = mid;
    for (let k = 0; k < 24; k++) {
      const m = (l + r) / 2;
      if (distAt(m) > limit) l = m;
      else r = m;
    }
    start = r;
  }
  let end = 1;
  if (distAt(1) > limit) {
    let l = mid;
    let r = 1;
    for (let k = 0; k < 24; k++) {
      const m = (l + r) / 2;
      if (distAt(m) > limit) r = m;
      else l = m;
    }
    end = l;
  }
  return [start, end];
}

// Precise erasing of a fill: the outline is redrawn around the eraser, so the cut follows the eraser's edge instead
// of a straight line bridging the gap. Cutting right through a fill leaves separate fills.
import type { Point } from '../types.ts';
import { pointSegDistSq } from '../geometry.ts';
import { cutPoints } from './capsule.ts';

/** Points per full turn of an eraser arc (the default; the precise eraser tip may set its own). */
export const ARC_STEPS = 32;
const TAU = Math.PI * 2;

/** Twice the signed area of a closed flat xy ring. */
function ringArea(ring: ArrayLike<number>): number {
  const n = ring.length >> 1;
  let a = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) a += ring[2 * j] * ring[2 * i + 1] - ring[2 * i] * ring[2 * j + 1];
  return a;
}

/** Point on the edge of capsule a-b (radius `reach`) seen from its middle `m` at angle `t` (the capsule is convex). */
function edgeAt(m: Point, t: number, a: Point, b: Point, reach: number): [number, number] {
  const dx = Math.cos(t);
  const dy = Math.sin(t);
  const limit = reach * reach;
  let lo = 0;
  let hi = reach + Math.hypot(b.x - a.x, b.y - a.y) / 2 + 1e-6;
  for (let k = 0; k < 24; k++) {
    const mid = (lo + hi) / 2;
    if (pointSegDistSq(m.x + dx * mid, m.y + dy * mid, a.x, a.y, b.x, b.y) <= limit) lo = mid;
    else hi = mid;
  }
  return [m.x + dx * hi, m.y + dy * hi];
}

/**
 * Cuts a fill's closed outline (flat x,y list) with the eraser capsule a-b of radius `reach`. Returns what is left
 * as outlines (the parts outside the eraser joined along its edge; several when the cut goes right through), [] when
 * nothing is left, or null when untouched.
 */
export function cutFill(
  ring: ArrayLike<number>,
  a: Point,
  b: Point,
  reach: number,
  arcSteps = ARC_STEPS,
): number[][] | null {
  const n = ring.length >> 1;
  if (n < 3) return cutPoints(ring, a, b, reach) ? [] : null;
  // Closed: the last point joins the first.
  const closed = Array.from(ring);
  closed.push(ring[0], ring[1]);
  const parts = cutPoints(closed, a, b, reach);
  if (!parts) return null;
  const pieces = parts.filter((p) => p.length >= 4);
  if (pieces.length === 0) return [];
  // The piece running over the start of the ring continues into the first one.
  const first = pieces[0];
  const last = pieces[pieces.length - 1];
  if (pieces.length > 1 && first[0] === closed[0] && first[1] === closed[1] && last[last.length - 2] === closed[0]) {
    pieces[0] = last.slice(0, -2).concat(first);
    pieces.pop();
  }
  // Walk the eraser's edge from where the outline goes in to the next place it comes out, the way that keeps the
  // fill on the same side (against the outline's turning direction).
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const dir = ringArea(ring) > 0 ? -1 : 1;
  const angle = (x: number, y: number): number => Math.atan2(y - m.y, x - m.x);
  const starts = pieces.map((p) => angle(p[0], p[1]));
  const used = new Array<boolean>(pieces.length).fill(false);
  const out: number[][] = [];
  for (let s0 = 0; s0 < pieces.length; s0++) {
    if (used[s0]) continue;
    const res: number[] = [];
    let i = s0;
    // Each piece is used once, so this ends.
    while (!used[i]) {
      used[i] = true;
      const p = pieces[i];
      for (let k = 0; k < p.length; k++) res.push(p[k]);
      const te = angle(p[p.length - 2], p[p.length - 1]);
      let next = s0;
      let best = Infinity;
      for (let j = 0; j < pieces.length; j++) {
        if (used[j] && j !== s0) continue;
        let d = (dir * (starts[j] - te)) % TAU;
        if (d < 0) d += TAU;
        if (d < best) {
          best = d;
          next = j;
        }
      }
      const steps = Math.ceil((best / TAU) * arcSteps);
      for (let k = 1; k < steps; k++) res.push(...edgeAt(m, te + (dir * best * k) / steps, a, b, reach));
      i = next;
    }
    const thin = thinRing(res, reach / 8);
    // Crumbs smaller than a sliver of the eraser are dropped.
    if (thin.length >= 6 && Math.abs(ringArea(thin)) / 2 > reach * reach * 0.05) out.push(thin);
  }
  return out;
}

/**
 * Drops points closer than `gap` to the last kept one, so repeated cuts do not pile up points along the eraser's
 * path (each pass adds a new arc).
 */
export function thinRing(xy: readonly number[], gap: number): number[] {
  const n = xy.length >> 1;
  if (n < 4) return xy.slice();
  const g2 = gap * gap;
  const out: number[] = [xy[0], xy[1]];
  for (let i = 1; i < n; i++) {
    const x = xy[2 * i];
    const y = xy[2 * i + 1];
    const dx = x - out[out.length - 2];
    const dy = y - out[out.length - 1];
    if (dx * dx + dy * dy >= g2) out.push(x, y);
  }
  return out;
}

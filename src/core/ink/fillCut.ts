// Precise erasing of a fill: the outline is redrawn around the eraser, so the cut follows the eraser's edge instead
// of a straight line bridging the gap.
import type { Point } from '../types.ts';
import { cutPoints } from './capsule.ts';

/** Points per full turn of an eraser arc. */
const ARC_STEPS = 32;

function insideRing(ring: ArrayLike<number>, x: number, y: number): boolean {
  let inside = false;
  const n = ring.length >> 1;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[2 * i];
    const yi = ring[2 * i + 1];
    const xj = ring[2 * j];
    const yj = ring[2 * j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Point of segment a-b nearest to p. */
function nearestOnSeg(a: Point, b: Point, p: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = dx * dx + dy * dy;
  const t = l > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return { x: a.x + dx * t, y: a.y + dy * t };
}

/** Arc from e to s around the eraser, on the side that lies inside the fill (it carves the bite out). */
function arc(ring: ArrayLike<number>, e: Point, s: Point, a: Point, b: Point, reach: number): number[] {
  const c = nearestOnSeg(a, b, { x: (e.x + s.x) / 2, y: (e.y + s.y) / 2 });
  const a0 = Math.atan2(e.y - c.y, e.x - c.x);
  let a1 = Math.atan2(s.y - c.y, s.x - c.x);
  // The two ways round: pick the one whose middle is inside the original outline.
  let sweep = a1 - a0;
  if (sweep > Math.PI) sweep -= 2 * Math.PI;
  if (sweep < -Math.PI) sweep += 2 * Math.PI;
  const mid = a0 + sweep / 2;
  if (!insideRing(ring, c.x + Math.cos(mid) * reach, c.y + Math.sin(mid) * reach)) sweep -= Math.sign(sweep || 1) * 2 * Math.PI;
  a1 = a0 + sweep;
  const steps = Math.max(2, Math.ceil((Math.abs(sweep) / (2 * Math.PI)) * ARC_STEPS));
  const out: number[] = [];
  for (let k = 1; k < steps; k++) {
    const t = a0 + ((a1 - a0) * k) / steps;
    out.push(c.x + Math.cos(t) * reach, c.y + Math.sin(t) * reach);
  }
  return out;
}

/**
 * Cuts a fill's closed outline (flat x,y list) with the eraser capsule a-b of radius `reach`. Returns the new outline
 * (the parts outside the eraser joined by arcs along its edge), [] when nothing is left, or null when untouched.
 */
export function cutFill(ring: ArrayLike<number>, a: Point, b: Point, reach: number): number[] | null {
  const n = ring.length >> 1;
  if (n < 3) return cutPoints(ring, a, b, reach) ? [] : null;
  // Closed: the last point joins the first.
  const closed = Array.from(ring);
  closed.push(ring[0], ring[1]);
  const parts = cutPoints(closed, a, b, reach);
  if (!parts) return null;
  const pieces = parts.filter((p) => p.length >= 2);
  if (pieces.length === 0) return [];
  // The piece running over the start of the ring continues into the first one.
  const first = pieces[0];
  const last = pieces[pieces.length - 1];
  if (pieces.length > 1 && first[0] === closed[0] && first[1] === closed[1] && last[last.length - 2] === closed[0]) {
    pieces[0] = [...last.slice(0, -2), ...first];
    pieces.pop();
  }
  const out: number[] = [];
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    out.push(...p);
    const q = pieces[(i + 1) % pieces.length];
    const e = { x: p[p.length - 2], y: p[p.length - 1] };
    const s = { x: q[0], y: q[1] };
    out.push(...arc(ring, e, s, a, b, reach));
  }
  return out.length >= 6 ? out : [];
}

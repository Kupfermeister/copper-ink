/** A lasso polygon vertex. */
export interface PolyPoint {
  readonly x: number;
  readonly y: number;
}

/** Strict crossing test of segment (ax,ay)-(bx,by) against (cx,cy)-(dx,dy); touching does not count. */
export function segmentsCross(
  ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, dx: number, dy: number,
): boolean {
  const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/**
 * Fraction (by length) of a flat [x0,y0,x1,y1,...] polyline lying inside the polygon.
 * Segments with one end inside count half.
 */
export function insideFraction(poly: readonly PolyPoint[], pts: ArrayLike<number>): number {
  const n = pts.length / 2;
  if (n === 1) return inPolygon(poly, pts[0], pts[1]) ? 1 : 0;
  let insideLen = 0;
  let totalLen = 0;
  let prevIn = inPolygon(poly, pts[0], pts[1]);
  for (let i = 1; i < n; i++) {
    const curIn = inPolygon(poly, pts[2 * i], pts[2 * i + 1]);
    const len = Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
    totalLen += len;
    insideLen += prevIn && curIn ? len : prevIn !== curIn ? len / 2 : 0;
    prevIn = curIn;
  }
  return totalLen > 0 ? insideLen / totalLen : prevIn ? 1 : 0;
}

/** True if any polyline point is inside the polygon or any polyline segment crosses a polygon edge. */
export function touchesPolygon(poly: readonly PolyPoint[], pts: ArrayLike<number>): boolean {
  const n = pts.length / 2;
  for (let i = 0; i < n; i++) if (inPolygon(poly, pts[2 * i], pts[2 * i + 1])) return true;
  for (let i = 1; i < n; i++)
    for (let r = 0, j = poly.length - 1; r < poly.length; j = r++)
      if (segmentsCross(pts[2 * i - 2], pts[2 * i - 1], pts[2 * i], pts[2 * i + 1], poly[r].x, poly[r].y, poly[j].x, poly[j].y))
        return true;
  return false;
}

/** Even-odd ray-casting point-in-polygon test. */
export function inPolygon(poly: readonly PolyPoint[], x: number, y: number): boolean {
  let inside = false;
  for (let r = 0, j = poly.length - 1; r < poly.length; j = r++) {
    const a = poly[r];
    const b = poly[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

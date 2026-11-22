/** A point; in a quad, 0..1 of the source unless noted. */
export type QuadPt = { x: number; y: number };

/** Anything with pixel dimensions (a canvas, an image). */
export interface Sized {
  width: number;
  height: number;
}

/**
 * Corners (0..1, TL, TR, BR, BL) of the largest axis-aligned crop of a w×h source rotated by `deg` degrees,
 * expressed back in the unrotated source and clamped to 0..1.
 */
export function levelQuad(w: number, h: number, deg: number): QuadPt[] {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const ac = Math.abs(cos);
  const as = Math.abs(sin);
  const k = Math.min(w / (w * ac + h * as), h / (w * as + h * ac));
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([sx, sy]) => {
    const px = (sx * w * k) / 2;
    const py = (sy * h * k) / 2;
    return {
      x: Math.max(0, Math.min(1, (w / 2 + px * cos - py * sin) / w)),
      y: Math.max(0, Math.min(1, (h / 2 + px * sin + py * cos) / h)),
    };
  });
}

/** Homography taking the unit square to quad (a,b,c,d = (0,0),(1,0),(1,1),(0,1)). */
export function squareToQuad(q: QuadPt[]): number[] {
  const [a, b, c, d] = q;
  const sx = a.x - b.x + c.x - d.x;
  const sy = a.y - b.y + c.y - d.y;
  const dx1 = b.x - c.x;
  const dx2 = d.x - c.x;
  const dy1 = b.y - c.y;
  const dy2 = d.y - c.y;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = den !== 0 ? (sx * dy2 - dx2 * sy) / den : 0;
  const h = den !== 0 ? (dx1 * sy - sx * dy1) / den : 0;
  return [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y, g, h];
}

/** Scale (relative to fit) at which `img`, turned by `r.turn`, covers the W×H page. */
export const fillRatio = (img: Sized, r: { turn: number }, W: number, H: number): number => {
  // A quarter turn swaps which side has to reach which page edge.
  const quarter = Math.abs(r.turn) % 180 === 90;
  const cw = img.width;
  const ch = img.height;
  const base = Math.min(W / cw, H / ch);
  return Math.max(W / (quarter ? ch : cw), H / (quarter ? cw : ch)) / base;
};

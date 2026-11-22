import { BUCKETS, InkCodecError, MAX_Q } from './codecShared.ts';
import type { BitIO, EnumModel, IntModel, Prob } from './rangeCoder.ts';

/** The part of the codec's model set that knot coding touches (structural, so inkCodec's Models fits). */
export interface KnotModels {
  corner: Prob[];
  predictor: EnumModel;
  start: IntModel[];
  res: IntModel[][];
}

/** Previous stroke's last knot (doc units). */
export interface KnotCursor {
  x: number;
  y: number;
}

export const bitLength = (v: number): number => {
  let n = 0;
  let a = Math.abs(v);
  while (a >= 1 && n < BUCKETS - 2) {
    a = Math.floor(a / 2);
    n++;
  }
  return n;
};

/** Grid position predicted for knot i from the already coded ones (integer arithmetic only). */
export function predict(mode: number, q: number[], i: number, axis: number): number {
  const p1 = q[2 * (i - 1) + axis];
  if (i < 2 || mode === 0) return p1;
  const d = p1 - q[2 * (i - 2) + axis];
  return mode === 1 ? p1 + d : p1 + Math.round(d / 2) + 0;
}

/** Rough cost (bits) of coding the residuals with a predictor; used to pick the cheapest one per stroke. */
export function cost(mode: number, q: number[], n: number): number {
  let bits = 0;
  for (let i = 1; i < n; i++)
    for (let a = 0; a < 2; a++) bits += 2 * Math.log2(Math.abs(q[2 * i + a] - predict(mode, q, i, a)) + 1) + 1;
  return bits;
}

/** Codes one stroke's geometry (both directions). `q` holds grid coordinates; the decoder fills it. */
export function codeKnots(
  io: BitIO,
  m: KnotModels,
  cur: KnotCursor,
  prec: number,
  n: number,
  q: number[],
  corners: number[],
  encoding: boolean,
): void {
  const step = 2 ** -prec;
  let was = 0;
  for (let i = 1; i + 1 < n; i++) {
    was = io.bit(m.corner[was], encoding && corners.includes(i) ? 1 : 0);
    if (was === 1 && !encoding) corners.push(i);
  }
  let mode = 0;
  if (encoding && n > 2) {
    let best = Infinity;
    for (let k = 0; k < 3; k++) {
      const c = cost(k, q, n);
      if (c < best) {
        best = c;
        mode = k;
      }
    }
  }
  if (n > 2 && ((mode = m.predictor.code(io, mode)), mode > 2)) throw new InkCodecError('unknown knot predictor');
  for (let a = 0; a < 2; a++) {
    const base = Math.round((a === 0 ? cur.x : cur.y) / step) + 0;
    const r = m.start[a].code(io, encoding ? q[a] - base : 0);
    if (!encoding) q[a] = base + r;
  }
  for (let i = 1; i < n; i++)
    for (let a = 0; a < 2; a++) {
      const prevStep = i >= 2 ? q[2 * (i - 1) + a] - q[2 * (i - 2) + a] : NaN;
      const ctx = Number.isNaN(prevStep) ? BUCKETS - 1 : bitLength(prevStep);
      const p = predict(mode, q, i, a);
      const r = m.res[a][ctx].code(io, encoding ? q[2 * i + a] - p : 0);
      if (!encoding) q[2 * i + a] = p + r;
    }
  for (let i = 0; i < 2 * n; i++) if (!(Math.abs(q[i]) <= MAX_Q)) throw new InkCodecError('coordinate out of range');
}

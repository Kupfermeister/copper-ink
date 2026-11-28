import { computeStrokeBBox } from '../core/ink/shape.ts';
import { inkWidth } from '../core/paint.ts';
import type { Item, StrokeItem } from '../core/types.ts';
import { BRUSHES, BUCKETS, InkCodecError, MAX_PREC, MAX_Q, ROUND } from './codecShared.ts';
import { codeKnots } from './knotCoding.ts';
import {
  EnumModel,
  IntModel,
  RangeDecoder,
  RangeDecoderError,
  RangeEncoder,
  UIntModel,
  decIO,
  encIO,
  prob,
  type BitIO,
  type Prob,
} from './rangeCoder.ts';

/**
 * One page's items as a single range-coded stream (format 2). Everything is modelled, nothing is byte-aligned:
 *
 *   count                              items on the page
 *   per item: kind bit                 0 = stroke, 1 = opaque blob (an item kind this build doesn't know)
 *   stroke:   same-style bit           brush, color, width, tip and grid equal to the previous stroke's
 *             [style]                  brush (2 bits), palette index, width·16, tip shape, angle·10, thin·16, follow, prec
 *             knots − 1
 *             knot geometry            see knotCoding.ts
 *   blob:     code, length, bytes      kept byte for byte
 */

export interface Style {
  brush: number;
  color: number;
  width: number;
  shape: number;
  angle: number;
  thin: number;
  follow: number;
  prec: number;
}

interface Cursor {
  /** Previous stroke's last knot (doc units) and style. */
  x: number;
  y: number;
  style: Style | null;
}

export const sameStyle = (a: Style, b: Style): boolean =>
  a.brush === b.brush &&
  a.color === b.color &&
  a.width === b.width &&
  a.shape === b.shape &&
  a.angle === b.angle &&
  a.thin === b.thin &&
  a.follow === b.follow &&
  a.prec === b.prec;

export class Models {
  count: UIntModel;
  kind: Prob;
  same: Prob;
  brush: EnumModel;
  color: UIntModel;
  width: UIntModel;
  shape: Prob;
  angle: IntModel;
  thin: UIntModel;
  follow: Prob;
  prec: UIntModel;
  knots: UIntModel;
  corner: Prob[];
  predictor: EnumModel;
  start: IntModel[];
  res: IntModel[][];
  blobCode: UIntModel;
  blobLen: UIntModel;
  byte: EnumModel;

  constructor() {
    this.count = new UIntModel();
    this.kind = prob();
    this.same = prob();
    this.brush = new EnumModel(2);
    this.color = new UIntModel();
    this.width = new UIntModel();
    this.shape = prob();
    this.angle = new IntModel();
    this.thin = new UIntModel();
    this.follow = prob();
    this.prec = new UIntModel();
    this.knots = new UIntModel();
    this.corner = [prob(), prob()];
    this.predictor = new EnumModel(2);
    this.start = [new IntModel(), new IntModel()];
    this.res = [0, 1].map(() => Array.from({ length: BUCKETS }, () => new IntModel()));
    this.blobCode = new UIntModel();
    this.blobLen = new UIntModel();
    this.byte = new EnumModel(8);
  }
}

export function styleOf(s: StrokeItem, colorIndex: (c: string) => number): Style {
  const brush = BRUSHES.indexOf(s.brush);
  if (brush < 0) throw new InkCodecError(`unknown brush "${s.brush}"`);
  const tip = s.tip ?? ROUND;
  const st: Style = {
    brush,
    color: colorIndex(s.color),
    width: Math.round(s.width * 16),
    shape: tip.shape === 'nib' ? 1 : 0,
    angle: Math.round(tip.angle * 10),
    thin: Math.round(tip.thin * 16),
    follow: tip.follow ? 1 : 0,
    prec: s.prec,
  };
  if (
    !(
      Number.isSafeInteger(st.width) &&
      st.width >= 0 &&
      Number.isSafeInteger(st.thin) &&
      st.thin >= 0 &&
      Number.isSafeInteger(st.angle)
    )
  )
    throw new InkCodecError('invalid width/tip');
  if (!(Number.isInteger(s.prec) && s.prec >= 0 && s.prec <= MAX_PREC)) throw new InkCodecError(`invalid prec ${s.prec}`);
  return st;
}

/** Codes a style in place (the decoder gets the fields filled in). */
export function codeStyle(io: BitIO, m: Models, s: Style): void {
  s.brush = m.brush.code(io, s.brush);
  s.color = m.color.code(io, s.color);
  s.width = m.width.code(io, s.width);
  s.shape = io.bit(m.shape, s.shape);
  s.angle = m.angle.code(io, s.angle);
  s.thin = m.thin.code(io, s.thin);
  s.follow = io.bit(m.follow, s.follow);
  s.prec = m.prec.code(io, s.prec);
}

export function encodeItems(items: readonly Item[], colorIndex: (c: string) => number): Uint8Array {
  const enc = new RangeEncoder();
  const io = encIO(enc);
  const m = new Models();
  const cur: Cursor = { x: 0, y: 0, style: null };
  m.count.code(io, items.length);
  items.forEach((item, at) => {
    try {
      if (item.kind === 'unknown') {
        io.bit(m.kind, 1);
        if (!(Number.isInteger(item.code) && item.code >= 0 && item.code <= 65535))
          throw new InkCodecError(`invalid item code ${item.code}`);
        m.blobCode.code(io, item.code);
        m.blobLen.code(io, item.bytes.length);
        for (const b of item.bytes) m.byte.code(io, b);
        return;
      }
      io.bit(m.kind, 0);
      const st = styleOf(item, colorIndex);
      const same = cur.style !== null && sameStyle(cur.style, st);
      io.bit(m.same, same ? 1 : 0);
      if (!same) codeStyle(io, m, st);
      cur.style = st;
      const n = item.knots.length / 2;
      if (!(Number.isInteger(n) && n >= 1)) throw new InkCodecError(`invalid knots length ${item.knots.length}`);
      const scale = 2 ** st.prec;
      const q: number[] = new Array<number>(2 * n);
      for (let i = 0; i < 2 * n; i++) {
        const v = item.knots[i] * scale;
        if (!(Number.isSafeInteger(v) && Math.abs(v) <= MAX_Q))
          throw new InkCodecError(`knot ${item.knots[i]} is not on its grid (prec ${st.prec}) or out of range`);
        q[i] = v + 0;
      }
      for (let k = 0; k < item.corners.length; k++) {
        const c = item.corners[k];
        if (!(Number.isInteger(c) && c > 0 && c < n - 1 && (k === 0 || c > item.corners[k - 1])))
          throw new InkCodecError('invalid corners');
      }
      m.knots.code(io, n - 1);
      codeKnots(io, m, cur, st.prec, n, q, item.corners.slice(), true);
      cur.x = item.knots[2 * n - 2];
      cur.y = item.knots[2 * n - 1];
    } catch (e) {
      throw new InkCodecError(`item ${at} (${item.id}): ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  return enc.finish();
}

/** Decodes a page stream. `newId` gives item ids. Throws InkCodecError on anything malformed. */
export function decodeItems(bytes: Uint8Array, colors: readonly string[], newId: () => string): Item[] {
  try {
    const dec = new RangeDecoder(bytes);
    const io = decIO(dec);
    const m = new Models();
    const cur: Cursor = { x: 0, y: 0, style: null };
    // Every item takes at least a few bits; a count beyond that is garbage (checked before looping).
    const budget = bytes.length * 64 + 64;
    const count = m.count.code(io, 0);
    if (count > budget) throw new InkCodecError(`${count} items do not fit ${bytes.length} bytes`);
    let knotsLeft = bytes.length * 64 + 256;
    const items: Item[] = [];
    for (let at = 0; at < count; at++) {
      if (io.bit(m.kind, 0) === 1) {
        const code = m.blobCode.code(io, 0);
        const len = m.blobLen.code(io, 0);
        if (code > 65535 || len > bytes.length * 8 + 8) throw new InkCodecError(`item ${at}: bad blob`);
        const data = new Uint8Array(len);
        for (let i = 0; i < len; i++) data[i] = m.byte.code(io, 0);
        items.push({ kind: 'unknown', id: newId(), code, bytes: data });
        continue;
      }
      let st: Style;
      if (io.bit(m.same, 0) === 1) {
        if (!cur.style) throw new InkCodecError(`item ${at}: no previous style`);
        st = cur.style;
      } else {
        st = { brush: 0, color: 0, width: 0, shape: 0, angle: 0, thin: 0, follow: 0, prec: 0 };
        codeStyle(io, m, st);
        if (st.brush >= BRUSHES.length) throw new InkCodecError(`item ${at}: unknown brush ${st.brush}`);
        if (st.color >= colors.length) throw new InkCodecError(`item ${at}: color index ${st.color} out of range`);
        if (st.prec > MAX_PREC) throw new InkCodecError(`item ${at}: bad prec`);
        cur.style = st;
      }
      const n = m.knots.code(io, 0) + 1;
      knotsLeft -= n;
      if (knotsLeft < 0) throw new InkCodecError(`item ${at}: ${n} knots do not fit ${bytes.length} bytes`);
      const q: number[] = new Array<number>(2 * n).fill(0);
      const corners: number[] = [];
      codeKnots(io, m, cur, st.prec, n, q, corners, false);
      const step = 2 ** -st.prec;
      const knots = new Float64Array(2 * n);
      for (let i = 0; i < 2 * n; i++) knots[i] = q[i] * step + 0;
      cur.x = knots[2 * n - 2];
      cur.y = knots[2 * n - 1];
      const width = st.width / 16;
      const stroke: StrokeItem = {
        kind: 'stroke',
        id: newId(),
        brush: BRUSHES[st.brush],
        color: colors[st.color],
        width,
        knots,
        corners,
        prec: st.prec,
        tip: {
          shape: st.shape === 1 ? 'nib' : 'round',
          angle: st.angle / 10,
          thin: st.thin / 16,
          follow: st.follow === 1,
        },
        bbox: computeStrokeBBox(knots, corners, inkWidth(colors[st.color], width)),
      };
      items.push(stroke);
    }
    if (dec.unread < 0) throw new InkCodecError('ink stream is truncated');
    if (dec.unread > 4) throw new InkCodecError(`${dec.unread} unexpected trailing bytes`);
    return items;
  } catch (e) {
    throw e instanceof RangeDecoderError ? new InkCodecError(e.message) : e;
  }
}

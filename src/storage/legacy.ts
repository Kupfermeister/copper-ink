import { inflateSync } from 'fflate';
import type { BrushKind, Item, StrokeItem, Tip } from '../core/types.ts';
import { fitKnots } from '../core/ink/fit.ts';
import { computeStrokeBBox } from '../core/ink/shape.ts';

/**
 * Format 1 (v0.1 – v0.3): a page's `ink` was raw DEFLATE of records `code u8, len varint, payload`. Strokes stored
 * the control points of a quadratic B-spline as zigzag-varint deltas in 1/16 units. They are converted on load: the
 * old curve is sampled and refitted as knots (within LEGACY_TOL), so they render and save like any new stroke.
 */

const LEGACY_QUANT = 16;
const LEGACY_PREC = 4;
const LEGACY_TOL = 0.1;
const BRUSHES1: readonly BrushKind[] = ['pen', 'highlighter'];
const BRUSHES2: readonly BrushKind[] = ['pen', 'highlighter', 'fill'];
const MAX_QCOORD = 2 ** 50;

export class LegacyError extends Error {}

const fail = (msg: string): never => {
  throw new LegacyError(msg);
};

export function decodeLegacyItems(deflated: Uint8Array, colors: readonly string[], newId: () => string): Item[] {
  let stream: Uint8Array;
  try {
    stream = inflateSync(deflated);
  } catch (e) {
    return fail(`ink is not a valid deflate stream (${e instanceof Error ? e.message : String(e)})`);
  }
  const items: Item[] = [];
  const r = new Reader(stream, 0, stream.length);
  while (r.remaining > 0) {
    const at = items.length;
    const code = r.u8();
    const payload = r.sub(r.varint());
    items.push(decodeItem(code, payload, colors, newId, at));
  }
  return items;
}

function decodeItem(code: number, r: Reader, colors: readonly string[], newId: () => string, at: number): Item {
  if ((code === 1 || code === 2) && r.remaining > 0) {
    const list = code === 1 ? BRUSHES1 : BRUSHES2;
    const brush = r.peek();
    if (brush < list.length) {
      r.u8();
      const where = `item ${at} (stroke)`;
      const color = r.varint();
      if (color >= colors.length) fail(`${where}: color index ${color} out of range`);
      const width = r.varint() / LEGACY_QUANT;
      let tip: Tip | undefined;
      if (code === 2) {
        const shape = r.u8();
        if (shape > 1) fail(`${where}: unknown tip shape ${shape}`);
        const angle = r.zigzag() / 10;
        const thin = r.varint() / LEGACY_QUANT;
        const follow = (r.u8() & 1) === 1;
        tip = { shape: shape === 1 ? 'nib' : 'round', angle, thin, follow };
      }
      const n = r.varint();
      if (n < 1) fail(`${where}: no points`);
      const per = code === 1 ? 3 : 2;
      if (n * per > r.remaining) fail(`${where}: ${n} points do not fit ${r.remaining} bytes`);
      const p = new Float64Array(n * 2);
      let x = 0;
      let y = 0;
      let pr = 0;
      for (let i = 0; i < n; i++) {
        x += r.zigzag();
        y += r.zigzag();
        if (code === 1) {
          pr += r.zigzag();
          if (!(pr >= 0 && pr <= 255)) fail(`${where}: pressure out of range`);
        }
        if (!(Math.abs(x) <= MAX_QCOORD && Math.abs(y) <= MAX_QCOORD)) fail(`${where}: coordinate out of range`);
        p[2 * i] = x / LEGACY_QUANT;
        p[2 * i + 1] = y / LEGACY_QUANT;
      }
      if (r.remaining !== 0) fail(`${where}: ${r.remaining} unexpected trailing bytes`);
      const dense = flattenQuadSpline(p, n);
      const fit = fitKnots(dense, dense.length / 2, [], LEGACY_TOL, 2 ** -LEGACY_PREC);
      const s: StrokeItem = {
        kind: 'stroke',
        id: newId(),
        brush: list[brush],
        color: colors[color],
        width,
        knots: fit.knots,
        corners: fit.corners,
        prec: LEGACY_PREC,
        tip,
        bbox: computeStrokeBBox(fit.knots, fit.corners, width),
      };
      return s;
    }
  }
  return { kind: 'unknown', id: newId(), code, bytes: r.rest() };
}

/** The format-1 curve: control point k owns a quadratic from the midpoint before it to the midpoint after it. */
function flattenQuadSpline(p: Float64Array, n: number): number[] {
  const out = [p[0], p[1]];
  if (n === 1) return out;
  for (let k = 0; k < n; k++) {
    const a = Math.max(0, k - 1);
    const c = Math.min(n - 1, k + 1);
    const ax = (p[2 * a] + p[2 * k]) / 2;
    const ay = (p[2 * a + 1] + p[2 * k + 1]) / 2;
    const ex = (p[2 * k] + p[2 * c]) / 2;
    const ey = (p[2 * k + 1] + p[2 * c + 1]) / 2;
    const cx = p[2 * k];
    const cy = p[2 * k + 1];
    const dev = Math.hypot(ax - 2 * cx + ex, ay - 2 * cy + ey) / 4;
    const steps = Math.min(64, Math.max(1, Math.ceil(Math.sqrt(dev / 0.01))));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      const x = u * u * ax + 2 * u * t * cx + t * t * ex;
      const y = u * u * ay + 2 * u * t * cy + t * t * ey;
      if (x !== out[out.length - 2] || y !== out[out.length - 1]) out.push(x, y);
    }
  }
  return out;
}

class Reader {
  private pos: number;
  constructor(private readonly buf: Uint8Array, start: number, private readonly end: number) {
    this.pos = start;
  }
  get remaining(): number {
    return this.end - this.pos;
  }
  peek(): number {
    if (this.pos >= this.end) fail('unexpected end of data');
    return this.buf[this.pos];
  }
  u8(): number {
    if (this.pos >= this.end) fail('unexpected end of data');
    return this.buf[this.pos++];
  }
  varint(): number {
    let value = 0;
    let scale = 1;
    for (let i = 0; i < 8; i++) {
      if (this.pos >= this.end) fail('unexpected end of data in varint');
      const b = this.buf[this.pos++];
      value += (b & 0x7f) * scale;
      if (b < 0x80) {
        if (value > Number.MAX_SAFE_INTEGER) fail('varint out of range');
        return value;
      }
      scale *= 128;
    }
    return fail('varint too long');
  }
  zigzag(): number {
    const v = this.varint();
    return v % 2 === 0 ? v / 2 : -(v + 1) / 2;
  }
  sub(len: number): Reader {
    if (len > this.remaining) fail(`record length ${len} exceeds the remaining ${this.remaining} bytes`);
    const s = new Reader(this.buf, this.pos, this.pos + len);
    this.pos += len;
    return s;
  }
  rest(): Uint8Array {
    const out = this.buf.slice(this.pos, this.end);
    this.pos = this.end;
    return out;
  }
}

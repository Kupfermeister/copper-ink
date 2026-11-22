/**
 * Adaptive binary range coder (the LZMA design): every bit is coded with a probability that learns from the bits
 * before it, so frequent patterns cost a fraction of a bit. Integer-only arithmetic, hence bit-identical on every
 * JavaScript engine (a file written on the iPad decodes the same on the desktop).
 */

/** A learning probability (of a 0 bit, out of 2048), shared by encoder and decoder in the same order. */
export type Prob = { p: number };
export const prob = (): Prob => ({ p: 1024 });

export class RangeEncoder {
  low: number;
  range: number;
  cache: number;
  cacheSize: number;
  out: number[];

  constructor() {
    this.low = 0;
    this.range = 4294967295;
    this.cache = 0;
    this.cacheSize = 1;
    this.out = [];
  }

  bit(m: Prob, b: number): void {
    const bound = (this.range >>> 11) * m.p;
    if (b === 0) {
      this.range = bound;
      m.p += (2048 - m.p) >> 5;
    } else {
      this.low += bound;
      this.range -= bound;
      m.p -= m.p >> 5;
    }
    while (this.range < 16777216) {
      this.range = (this.range * 256) >>> 0;
      this.shiftLow();
    }
  }

  shiftLow(): void {
    if (this.low < 4278190080 || this.low >= 4294967296) {
      const carry = this.low >= 4294967296 ? 1 : 0;
      let temp = this.cache;
      do {
        this.out.push((temp + carry) & 255);
        temp = 255;
      } while (--this.cacheSize !== 0);
      this.cache = (this.low >>> 24) & 255;
    }
    this.cacheSize++;
    this.low = (this.low & 16777215) * 256;
  }

  finish(): Uint8Array {
    for (let i = 0; i < 5; i++) this.shiftLow();
    // The first byte is always 0 (the coder's initial cache); it is not stored.
    return Uint8Array.from(this.out.slice(1));
  }
}

export class RangeDecoderError extends Error {}

export class RangeDecoder {
  buf: Uint8Array;
  range: number;
  code: number;
  pos: number;

  constructor(buf: Uint8Array) {
    this.buf = buf;
    this.range = 4294967295;
    this.code = 0;
    this.pos = 0;
    for (let i = 0; i < 4; i++) this.code = (this.code * 256 + this.byte()) >>> 0;
  }

  byte(): number {
    // The encoder's flush means a valid stream is never read more than a few bytes past its end.
    if (this.pos >= this.buf.length + 4) throw new RangeDecoderError('unexpected end of data');
    return this.pos < this.buf.length ? this.buf[this.pos++] : (this.pos++, 0);
  }

  bit(m: Prob): number {
    const bound = (this.range >>> 11) * m.p;
    let b: number;
    if (this.code < bound) {
      this.range = bound;
      m.p += (2048 - m.p) >> 5;
      b = 0;
    } else {
      this.code -= bound;
      this.range -= bound;
      m.p -= m.p >> 5;
      b = 1;
    }
    while (this.range < 16777216) {
      this.range = (this.range * 256) >>> 0;
      this.code = (this.code * 256 + this.byte()) >>> 0;
    }
    return b;
  }

  /** Bytes the encoder wrote that were not read (a valid stream ends with exactly 0..4 of them). */
  get unread(): number {
    return this.buf.length - this.pos;
  }
}

/** Either side of the coder, so one model description encodes and decodes. */
export interface BitIO {
  /** Encoder: codes `b` and returns it. Decoder: ignores `b` and returns the decoded bit. */
  bit(m: Prob, b: number): number;
}

export const encIO = (e: RangeEncoder): BitIO => ({ bit: (m, b) => (e.bit(m, b), b) });
export const decIO = (d: RangeDecoder): BitIO => ({ bit: (m) => d.bit(m) });

/** Max bit length of a coded integer (values up to 2^52). */
export const MAX_BITS = 52;

/**
 * Non-negative integers, Elias-gamma style: the bit length in unary, then the bits below the leading one. Every bit
 * has its own learning probability (per bit length and position), created lazily on first use.
 */
export class UIntModel {
  len: Prob[];
  bits: Prob[][];

  constructor() {
    this.len = [];
    this.bits = [];
  }

  code(io: BitIO, v: number): number {
    // x = v + 1 has a leading 1 at bit `nb`.
    const x = v + 1;
    let nb = 0;
    if (x > 0) for (; nb < MAX_BITS && 2 ** (nb + 1) <= x; ) nb++;
    let n = 0;
    const len = this.len;
    for (; n < MAX_BITS && io.bit((len[n] ??= prob()), n < nb ? 1 : 0) === 1; ) n++;
    const bits = this.bits;
    const probs = (bits[n] ??= Array.from({ length: n }, prob));
    let r = 1;
    for (let j = n - 1; j >= 0; j--) {
      const b = io.bit(probs[n - 1 - j], Math.floor(x / 2 ** j) % 2);
      r = r * 2 + b;
    }
    return r - 1;
  }
}

/** Signed integers: magnitude + a learning sign bit. */
export class IntModel {
  mag: UIntModel;
  sign: Prob;

  constructor() {
    this.mag = new UIntModel();
    this.sign = prob();
  }

  code(io: BitIO, v: number): number {
    const m = this.mag.code(io, Math.abs(v));
    return m === 0 ? 0 : io.bit(this.sign, v < 0 ? 1 : 0) === 1 ? -m : m;
  }
}

/** Small enumerations (< 2^bits values) as a binary tree of learning probabilities. */
export class EnumModel {
  nbits: number;
  tree: Prob[];

  constructor(nbits: number) {
    this.nbits = nbits;
    this.tree = Array.from({ length: 1 << nbits }, prob);
  }

  code(io: BitIO, v: number): number {
    let node = 1;
    for (let i = this.nbits - 1; i >= 0; i--) node = node * 2 + io.bit(this.tree[node], (v >> i) & 1);
    return node - (1 << this.nbits);
  }
}

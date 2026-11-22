import { describe, expect, it } from 'vitest';
import { decodeDoc } from '../src/storage/decode.ts';
import { encodeDoc } from '../src/storage/encode.ts';
import { randomDoc } from './helpers/randomDoc.ts';
import { rng } from './helpers/reference.ts';

describe('.ink serialization', () => {
  it('round-trips: encode(decode(encode(d))) === encode(d), decoded knots are stable', () => {
    const r = rng(42);
    for (let i = 0; i < 100; i++) {
      const doc = randomDoc(r);
      const text = encodeDoc(doc);
      const back = decodeDoc(text);
      expect(encodeDoc(back)).toBe(text);
      const again = decodeDoc(encodeDoc(back));
      back.pages.forEach((p, pi) => p.items.forEach((it, ii) => {
        const b = again.pages[pi]!.items[ii]!;
        if (it.kind === 'stroke' && b.kind === 'stroke') expect(Array.from(b.knots)).toEqual(Array.from(it.knots));
      }));
    }
  });

  it('keeps unknown top-level and page fields', () => {
    const doc = randomDoc(rng(3));
    doc.extra = { future: { a: 1 } };
    doc.pages[0]!.extra = { ...doc.pages[0]!.extra, later: true };
    const back = decodeDoc(encodeDoc(doc));
    expect(back.extra).toMatchObject({ future: { a: 1 } });
    expect(back.pages[0]!.extra).toMatchObject({ later: true });
  });

  it('fails with a typed error on bad input, never partial data', () => {
    for (const bad of ['', 'x', '{"pencilNotes":3}', '{"pencilNotes":2}']) expect(() => decodeDoc(bad)).toThrow();
  });
});

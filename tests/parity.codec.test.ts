// The .ink codec must produce byte-identical files to Pencil Notes v0.6.0 and decode the same data.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DocData } from '../src/core/types.ts';
import { decodeDoc } from '../src/storage/decode.ts';
import { encodeDoc } from '../src/storage/encode.ts';
import { randomDoc } from './helpers/randomDoc.ts';
import { loadReference, rng, seedRandom } from './helpers/reference.ts';

const ref = loadReference();
const refEncode = ref.encodeDoc as unknown as (d: DocData) => string;
const refDecode = ref.decodeDoc as unknown as (t: string) => DocData;

function decodeBoth(text: string, seed: number): [DocData, DocData] {
  let restore = seedRandom(seed);
  const a = refDecode(text);
  restore();
  restore = seedRandom(seed);
  const b = decodeDoc(text);
  restore();
  return [a, b];
}

describe('codec parity with v0.6.0', () => {
  it('encodes random docs to the same text and decodes them to the same data', () => {
    const r = rng(1234);
    for (let i = 0; i < 150; i++) {
      const doc = randomDoc(r);
      const text = refEncode(doc);
      expect(encodeDoc(doc)).toBe(text);
      const [a, b] = decodeBoth(text, i);
      expect(b).toEqual(a);
      expect(encodeDoc(b)).toBe(refEncode(a));
    }
  });

  it('rejects the same broken inputs with the same messages', () => {
    const cases = ['', '   ', 'nope', '{}', '{"pencilNotes":99}', '{"pencilNotes":2,"layout":"x"}',
      '{"pencilNotes":2,"layout":"pages","pageWidth":794,"pageHeight":1123,"colors":[],"pages":[{"id":"a","ink":"!!"}]}'];
    for (const c of cases) {
      let refErr = '', newErr = '';
      try { refDecode(c); } catch (e) { refErr = `${(e as Error).name}:${(e as Error).message}:${String((e as { code?: string }).code)}`; }
      try { decodeDoc(c); } catch (e) { newErr = `${(e as Error).name}:${(e as Error).message}:${String((e as { code?: string }).code)}`; }
      expect(newErr.replaceAll("Copper Ink", "Pencil Notes"), c).toBe(refErr); // only the brand differs
    }
  });

  // Local only: the real notes in the Obbi vault (read-only).
  const vault = path.join(os.homedir(), 'iCloudDrive', 'iCloud~md~obsidian', 'Obbi');
  const notes = fs.existsSync(vault) ? fs.readdirSync(vault, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ink')) : [];
  it.skipIf(!notes.length)(`decodes the ${notes.length} vault notes identically`, () => {
    notes.forEach((f, i) => {
      const text = fs.readFileSync(path.join(vault, f), 'utf8');
      const [a, b] = decodeBoth(text, i);
      expect(b, f).toEqual(a);
      expect(encodeDoc(b), f).toBe(refEncode(a));
    });
  }, 120_000);
});

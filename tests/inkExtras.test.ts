// Fill erasing keeps outlines round the eraser (and never blows up); glow colors are three plain strokes on their
// own layers; settings v22 folds the glow pen into the ballpoint.
import { describe, expect, it } from 'vitest';
import { cutFill } from '../src/core/ink/fillCut.ts';
import { BLEND_ORDER, formatPaint, glowHaze, parsePaint } from '../src/core/paint.ts';
import { mergeSettings } from '../src/settings/migrate.ts';
import { decodeDoc } from '../src/storage/decode.ts';
import { encodeDoc } from '../src/storage/encode.ts';
import { glowSpecs } from '../src/tools/pen.ts';
import { randomDoc } from './helpers/randomDoc.ts';
import { rng } from './helpers/reference.ts';

const square = [0, 0, 100, 0, 100, 100, 0, 100];

function disk(n: number, r: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(100 + r * Math.cos((i / n) * Math.PI * 2), 100 + r * Math.sin((i / n) * Math.PI * 2));
  return out;
}

describe('fill erasing', () => {
  it('leaves an untouched fill alone', () => {
    expect(cutFill(square, { x: 300, y: 300 }, { x: 300, y: 300 }, 10)).toBeNull();
  });

  it('bites a round notch out of an edge instead of bridging it', () => {
    const out = cutFill(square, { x: 50, y: 0 }, { x: 50, y: 0 }, 20);
    expect(out?.length).toBe(1);
    const pts = (out as number[][])[0];
    // Every point keeps the eraser's distance (the outline runs round its edge), none left inside it.
    for (let i = 0; i < pts.length; i += 2) expect(Math.hypot(pts[i] - 50, pts[i + 1]) >= 19.9).toBe(true);
    // The notch reaches 20 into the square below the eraser's center.
    const deepest = Math.max(...pts.filter((_, i) => i % 2 === 1 && Math.abs(pts[i - 1] - 50) < 2));
    expect(deepest).toBeGreaterThan(19);
  });

  it('erases a fill the eraser covers completely', () => {
    expect(cutFill(square, { x: 50, y: 50 }, { x: 50, y: 50 }, 200)).toEqual([]);
  });

  it('falls apart into two fills when cut right through', () => {
    const out = cutFill(disk(200, 80), { x: 0, y: 100 }, { x: 200, y: 100 }, 10) as number[][];
    expect(out.length).toBe(2);
    for (const ring of out) {
      const ys = ring.filter((_, i) => i % 2 === 1);
      // Each half stays on its side of the cut.
      expect(Math.min(...ys) >= 89.9 || Math.max(...ys) <= 110.1).toBe(true);
    }
  });

  it('stays small while the eraser scribbles over it (this used to crash the app)', () => {
    let rings: number[][] = [disk(400, 80)];
    const at = (k: number) => ({ x: 100 + 70 * Math.sin(k / 30), y: 100 + 70 * Math.cos(k / 47) });
    let prev = at(0);
    for (let k = 1; k < 800; k++) {
      const p = at(k);
      rings = rings.flatMap((r) => cutFill(r, prev, p, 8) ?? [r]);
      prev = p;
    }
    expect(rings.reduce((n, r) => n + r.length / 2, 0)).toBeLessThan(3000);
  });
});

describe('glow colors', () => {
  it('parse and format as "#core+#ring"', () => {
    const p = parsePaint('#FFFFFF+#8B5CF6');
    expect(p).toMatchObject({ hex: '#ffffff', ring: '#8b5cf6', blend: 'normal' });
    expect(formatPaint(p)).toBe('#ffffff+#8b5cf6');
  });

  it('draw the core, a ring twice and a haze three times as wide, ring and haze under normal ink', () => {
    const [haze, ring, core] = glowSpecs('#ffffff+#8b5cf6', '#8b5cf6', 2, false);
    expect([haze.width, ring.width, core.width]).toEqual([6, 4, 2]);
    expect(core.color).toBe('#ffffff');
    expect(ring.color).toBe('#8b5cf6/glow');
    const order = (c: string) => BLEND_ORDER.indexOf(parsePaint(c).blend);
    expect(order(haze.color)).toBeLessThan(order(ring.color));
    expect(order(ring.color)).toBeLessThan(order(core.color));
  });

  it('haze: lighter and multiplied on light paper, darker and added on dark paper', () => {
    const light = glowHaze('#8b5cf6', false);
    const dark = glowHaze('#8b5cf6', true);
    expect(light.endsWith('/glowmul')).toBe(true);
    expect(dark.endsWith('/glowadd')).toBe(true);
    expect(parseInt(light.slice(1, 3), 16)).toBeGreaterThan(0x8b);
    expect(parseInt(dark.slice(1, 3), 16)).toBeLessThan(0x8b);
  });

  it('glow strokes survive the .ink format', () => {
    const doc = randomDoc(rng(7));
    const page = doc.pages[0]!;
    const stroke = page.items.find((it) => it.kind === 'stroke');
    expect(stroke).toBeTruthy();
    if (stroke?.kind !== 'stroke') return;
    page.items = [{ ...stroke, color: '#8b5cf6/glow' }, { ...stroke, id: 'h', color: '#c5adfb/glowmul' }];
    const back = decodeDoc(encodeDoc(doc)).pages[0]!.items;
    expect(back.map((it) => (it.kind === 'stroke' ? it.color : ''))).toEqual(['#8b5cf6/glow', '#c5adfb/glowmul']);
  });
});

describe('settings v22', () => {
  it('turns the glow pen colors into ballpoint glow colors', () => {
    const s = mergeSettings({
      settingsVersion: 21,
      tools: { glow: { color: '#8b5cf6', size: 2, inner: '#ff4fd8' } },
      presets: { pen: { colors: ['#111111', '#2563eb'], tips: [] }, glow: { colors: ['#8b5cf6', '#22d3ee'], tips: [] } },
    });
    expect(s.presets.pen.colors).toEqual(['#111111', '#2563eb', '#ff4fd8+#8b5cf6', '#ff4fd8+#22d3ee']);
    expect(s.settingsVersion).toBe(22);
  });
});

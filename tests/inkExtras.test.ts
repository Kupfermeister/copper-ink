// Fill erasing keeps outlines round the eraser (and never blows up); a glow stroke is one stroke painted on three
// layers; palette colors are short; settings v23 drops the old colors.
import { describe, expect, it } from 'vitest';
import { cutFill } from '../src/core/ink/fillCut.ts';
import { expandHex, shortHex } from '../src/core/color.ts';
import { BLEND_ORDER, formatPaint, inkLayers, inkPaint, inkWidth, layerStyle, parsePaint } from '../src/core/paint.ts';
import { resolvePaint, THEMES } from '../src/core/theme.ts';
import { DEFAULT_SETTINGS } from '../src/settings/defaults.ts';
import { mergeSettings } from '../src/settings/migrate.ts';
import { decodeDoc } from '../src/storage/decode.ts';
import { encodeDoc } from '../src/storage/encode.ts';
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

  it('one glow stroke paints a core, a ring 4× and a haze 8× as wide, ring and haze under normal ink', () => {
    const c = '#ffffff+#8b5cf6';
    const [haze, ring, core] = inkLayers(c);
    expect([haze, ring, core]).toEqual(['glowmul', 'glow', 'normal']);
    expect(layerStyle(c, 2, core)).toEqual({ hex: '#ffffff', width: 2 });
    expect(layerStyle(c, 2, ring)).toEqual({ hex: '#8b5cf6', width: 8 });
    // The haze is the ring color itself (the marker layer is see-through already).
    expect(layerStyle(c, 2, haze)).toEqual({ hex: '#8b5cf6', width: 16 });
    expect(inkWidth(c, 2)).toBe(16);
    expect(BLEND_ORDER.indexOf(haze)).toBeLessThan(BLEND_ORDER.indexOf(ring));
    expect(BLEND_ORDER.indexOf(ring)).toBeLessThan(BLEND_ORDER.indexOf(core));
  });

  it('a glow tip resolves per page: haze multiplied on light paper, added on dark paper', () => {
    const glow = inkPaint('#85f', 'glow', '#fff');
    expect(glow).toBe('#ffffff+#8855ff');
    expect(resolvePaint(glow, THEMES.light)).toBe('#ffffff+#8855ff');
    expect(resolvePaint(glow, THEMES.dark)).toBe('#ffffff+#8855ff/glowadd');
    expect(inkLayers(resolvePaint(glow, THEMES.dark))[0]).toBe('glowadd');
  });
});

describe('short palette colors', () => {
  it('expand and round to one digit per channel', () => {
    expect(expandHex('#eb0')).toBe('#eebb00');
    expect(shortHex('#8b5cf6')).toBe('#85e');
    expect(shortHex('#ffffff')).toBe('#fff');
  });

  it('become stored paints through the tip ink type and the page', () => {
    expect(resolvePaint(inkPaint('#000', 'normal'), THEMES.light)).toBe('#000000');
    expect(resolvePaint(inkPaint('#000', 'normal'), THEMES.dark)).toBe('#ffffff');
    expect(resolvePaint(inkPaint('#eb0', 'overlay'), THEMES.light)).toBe('#eebb00/multiply');
    expect(resolvePaint(inkPaint('#eb0', 'overlay'), THEMES.dark)).toBe('#eebb00/add');
  });
});

describe('glow strokes', () => {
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

describe('settings v22 + v23', () => {
  it('ends with short default colors and a glow tip', () => {
    const s = mergeSettings({
      settingsVersion: 21,
      tools: { glow: { color: '#8b5cf6', size: 2, inner: '#ff4fd8' } },
      presets: { pen: { colors: ['#111111', '#2563eb'], tips: [] }, glow: { colors: ['#8b5cf6', '#22d3ee'], tips: [] } },
    });
    // v23 then drops the old colors again and gives the ballpoint a glow tip instead.
    expect(s.presets.pen.colors).toEqual(DEFAULT_SETTINGS.presets.pen.colors);
    expect(s.presets.pen.tips.some((t) => t.ink === 'glow')).toBe(true);
    expect(s.settingsVersion).toBe(23);
  });
});

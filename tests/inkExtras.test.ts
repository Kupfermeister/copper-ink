// Fill erasing keeps an outline round the eraser; the glow pen is three plain strokes.
import { describe, expect, it } from 'vitest';
import { cutFill } from '../src/core/ink/fillCut.ts';
import { glowSpecs } from '../src/tools/pen.ts';

const square = [0, 0, 100, 0, 100, 100, 0, 100];

describe('fill erasing', () => {
  it('leaves an untouched fill alone', () => {
    expect(cutFill(square, { x: 300, y: 300 }, { x: 300, y: 300 }, 10)).toBeNull();
  });

  it('bites a round notch out of an edge instead of bridging it', () => {
    const out = cutFill(square, { x: 50, y: 0 }, { x: 50, y: 0 }, 20);
    expect(out).not.toBeNull();
    const pts = out as number[];
    // Every new point keeps the eraser's distance (the outline runs round its edge), none left inside it.
    for (let i = 0; i < pts.length; i += 2) expect(Math.hypot(pts[i] - 50, pts[i + 1]) >= 19.9).toBe(true);
    // The notch reaches 20 into the square below the eraser's center.
    const deepest = Math.max(...pts.filter((_, i) => i % 2 === 1 && Math.abs(pts[i - 1] - 50) < 2));
    expect(deepest).toBeGreaterThan(19);
  });

  it('erases a fill the eraser covers completely', () => {
    expect(cutFill(square, { x: 50, y: 50 }, { x: 50, y: 50 }, 200)).toEqual([]);
  });
});

describe('glow pen', () => {
  it('is a wide darker additive glow, the pen color, and the core on top', () => {
    const [glow, mid, core] = glowSpecs('#8b5cf6', '#ff4fd8', 2);
    expect(glow.color.endsWith('/add')).toBe(true);
    expect(glow.width).toBe(8);
    expect(mid.color).toBe('#8b5cf6');
    expect(mid.width).toBe(4);
    expect(core.color).toBe('#ff4fd8');
    expect(core.width).toBe(2);
    // Darker than the pen color.
    expect(parseInt(glow.color.slice(1, 3), 16)).toBeLessThan(0x8b);
  });
});

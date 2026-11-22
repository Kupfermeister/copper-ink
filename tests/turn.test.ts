import { describe, expect, it } from 'vitest';
import { createDoc, newDocData, newPage } from '../src/core/doc.ts';
import { pageRect, setTurned } from '../src/core/layout.ts';
import { createViewport } from '../src/render/viewport.ts';

function setup(right: boolean) {
  const data = newDocData('pages', 'blank');
  data.pages.push(newPage('blank', 0, 1), newPage('blank', 1, 0));
  const doc = createDoc(data);
  setTurned(doc, true, right);
  const vp = createViewport(doc);
  vp.setSize(1000, 700, 1);
  vp.fitWidth();
  return { doc, vp };
}

describe('wide pages turned left and right', () => {
  for (const right of [false, true]) {
    const side = right ? 'right' : 'left';
    it(`${side}: screen <-> world round trip`, () => {
      const { vp } = setup(right);
      for (const s of [{ x: 0, y: 0 }, { x: 321, y: 654 }, { x: 999, y: 1 }]) {
        const back = vp.worldToScreen(vp.screenToWorld(s));
        expect(back.x).toBeCloseTo(s.x, 6);
        expect(back.y).toBeCloseTo(s.y, 6);
      }
    });
    it(`${side}: the next row is below on screen and the next column to the right`, () => {
      const { doc, vp } = setup(right);
      const mid = (i: number) => {
        const r = pageRect(doc, i)!;
        return vp.worldToScreen({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
      };
      expect(mid(1).y).toBeGreaterThan(mid(0).y);
      expect(mid(1).x).toBeCloseTo(mid(0).x, 6);
      expect(mid(2).x).toBeGreaterThan(mid(0).x);
      // Pages are wide on screen.
      const r = vp.viewRect(pageRect(doc, 0)!);
      expect(r.w).toBeGreaterThan(r.h);
    });
  }
});

describe('zoom stays on the pages', () => {
  it('a huge pinch step at the edge cannot throw the view away', () => {
    const { vp } = setup(false);
    for (let i = 0; i < 40; i++) vp.zoomAt({ x: 990, y: 690 }, 50);
    const c = vp.screenToWorld({ x: 500, y: 350 });
    expect(Number.isFinite(c.x) && Number.isFinite(c.y)).toBe(true);
    expect(vp.outOfBounds() ? vp.zoom : 0).toBeLessThan(20);
  });
});

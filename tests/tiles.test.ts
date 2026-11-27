// The tile grid keeps the screen steady: tiles are only replaced by finished ones, older levels stay beneath.
import { describe, expect, it } from 'vitest';
import type { Rect } from '../src/core/types.ts';
import { TileGrid, type TileView } from '../src/render/tiles/grid.ts';
import { classifyTouch, type TouchContext } from '../src/input/palm.ts';

interface Fake {
  id: number;
  freed: boolean;
}

let clock = 0;
function grid(maxBytes = 64 * 1048576, fadeMs = 0) {
  let n = 0;
  const g = new TileGrid<Fake>(
    {
      create: () => ({ id: ++n, freed: false }),
      free: (c) => {
        c.freed = true;
      },
      draw: () => {
        clock += 1;
      },
      hasContent: (r: Rect) => r.x < 2000 && r.y < 4000 && r.x + r.w > 0 && r.y + r.h > 0,
      now: () => clock,
    },
    { maxBytes, fadeMs },
  );
  return g;
}

const view = (x: number, y: number, scale: number, extra: Partial<TileView> = {}): TileView => ({
  x,
  y,
  w: 1024 / scale,
  h: 768 / scale,
  scale,
  interacting: false,
  prefetch: false,
  ...extra,
});

const drain = (g: TileGrid<Fake>): void => {
  for (let i = 0; i < 100 && g.work(Infinity); i++);
};

describe('tile grid', () => {
  it('fills the view at the target level', () => {
    const g = grid();
    g.setView(view(0, 0, 1));
    drain(g);
    expect(g.covered({ x: 0, y: 0, w: 1024, h: 768 })).toBe(true);
    expect(g.drawList().length).toBeGreaterThan(0);
  });

  it('keeps stale tiles drawn until their redraw is done', () => {
    const g = grid();
    g.setView(view(0, 0, 1));
    drain(g);
    const before = g.drawList().length;
    g.invalidate();
    expect(g.drawList().length).toBe(before);
    expect(g.covered({ x: 0, y: 0, w: 100, h: 100 })).toBe(false);
    drain(g);
    expect(g.covered({ x: 0, y: 0, w: 100, h: 100 })).toBe(true);
  });

  it('a zoom keeps the old level on screen until the new one covers it', () => {
    const g = grid();
    g.setView(view(0, 0, 1));
    drain(g);
    const oldLevel = g.tgt;
    g.setView(view(0, 0, 2));
    // Nothing rendered yet at the new level: the old level still covers the whole new view.
    expect(g.tgt).not.toBe(oldLevel);
    expect(g.covers(oldLevel, { x: 0, y: 0, w: 512, h: 384 }, true)).toBe(true);
    expect(g.drawList().length).toBeGreaterThan(0);
    g.work(-Infinity); // one tile only
    expect(g.drawList().length).toBeGreaterThan(0);
    drain(g);
    for (const t of g.tiles.values()) if (t.l !== g.tgt) expect(t.c.freed).toBe(false);
    expect(g.covered({ x: 0, y: 0, w: 512, h: 384 })).toBe(true);
  });

  it('a pan never frees the tiles still on screen, even over budget', () => {
    const g = grid(40 * 256 * 256 * 4);
    g.setView(view(0, 0, 1));
    drain(g);
    for (let y = 0; y < 3000; y += 150) {
      g.setView(view(0, y, 1));
      g.work(-Infinity);
      for (const op of g.drawList()) expect(op.c.freed).toBe(false);
    }
  });
});

describe('tile fades', () => {
  it('a sharper level fades in over the old one, which stays until the fade is over', () => {
    const g = grid(64 * 1048576, 1000);
    g.setView(view(0, 0, 1));
    drain(g);
    clock += 2000;
    g.drawList();
    const oldLevel = g.tgt;
    g.setView(view(0, 0, 3));
    drain(g);
    // Just drawn: new tiles are see-through, the old level is still there beneath them.
    const ops = g.drawList();
    expect(ops.some((o) => o.alpha < 1)).toBe(true);
    expect([...g.tiles.values()].some((t) => t.l === oldLevel)).toBe(true);
    expect(g.covered({ x: 0, y: 0, w: 300, h: 200 })).toBe(false);
    expect(g.needsFrames()).toBe(true);
    clock += 1000;
    expect(g.drawList().every((o) => o.alpha === 1)).toBe(true);
    expect(g.covered({ x: 0, y: 0, w: 300, h: 200 })).toBe(true);
  });

  it('a content redraw swaps at once (no fade)', () => {
    const g = grid(64 * 1048576, 1000);
    g.setView(view(0, 0, 1));
    drain(g);
    clock += 2000;
    g.drawList();
    g.invalidate({ x: 0, y: 0, w: 10, h: 10 });
    drain(g);
    expect(g.drawList().every((o) => o.alpha === 1)).toBe(true);
  });

  it('draws nothing new while the fingers move once a tile is known to be slow', () => {
    const g = grid();
    g.setView(view(0, 0, 1));
    drain(g);
    g.avgMs = 50;
    g.setView(view(0, 2000, 1, { interacting: true }));
    g.work(clock + 4);
    expect(g.lastMade).toBe(0);
  });
});

describe('palm rejection', () => {
  const base: TouchContext = {
    penActive: false,
    size: 10,
    sizeReliable: true,
    palmSizePx: 0,
    live: 0,
    client: { x: 900, y: 300 },
    winH: 1000,
    t: 1000,
    penUp: { t: 900, pos: { x: 100, y: 300 } },
    palmRejectionMs: 400,
    palms: 0,
    hover: null,
  };
  it('holds a far touch after writing only with palmAnywhere', () => {
    expect(classifyTouch(base).action).toBe('accept');
    expect(classifyTouch({ ...base, anywhere: true })).toEqual({ action: 'hold', why: 'afterPen' });
  });
  it('lets a second finger through (pinch is never blocked)', () => {
    expect(classifyTouch({ ...base, anywhere: true, live: 1 }).action).toBe('accept');
  });
  it('ignores every touch while the pen is down', () => {
    expect(classifyTouch({ ...base, penActive: true }).action).toBe('ignore');
  });
});

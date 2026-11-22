// The renderer's tile cache: pooled canvases, each drawn with the whole scene of its rect.
import type { InkDoc, Rect } from '../../core/types.ts';
import type { Settings } from '../../settings/types.ts';
import type { createViewport } from '../viewport.ts';
import type { Scratch, SceneMatrix } from '../scene.ts';
import { drawScene, hasContent } from '../scene.ts';
import { TileCache } from '../tiles/cache.ts';
import { context } from './canvases.ts';

type Viewport = ReturnType<typeof createViewport>;

/** Freed tile canvases kept for reuse. */
export const TILE_POOL_MAX = 12;

export interface TileHost {
  doc: InkDoc;
  vp: Viewport;
  settings: () => Settings;
  hidden(): ReadonlySet<string>;
  onLoad(i: number): () => void;
  scratch: Scratch;
}

export function createTiles(h: TileHost): { tiles: TileCache<HTMLCanvasElement>; pool: HTMLCanvasElement[] } {
  const { doc, vp } = h;
  function tileMatrix(r: Rect, s: number): SceneMatrix {
    return vp.turned ? [0, -s, s, 0, -r.x * s, -r.y * s] : [s, 0, 0, s, -r.x * s, -r.y * s];
  }

  const pool: HTMLCanvasElement[] = [];
  const tiles = new TileCache<HTMLCanvasElement>({
    create(px) {
      const c = pool.pop() ?? document.createElement('canvas');
      if (c.width !== px || c.height !== px) {
        c.width = px;
        c.height = px;
      }
      return c;
    },
    free(c) {
      if (pool.length < TILE_POOL_MAX) pool.push(c);
      else c.width = c.height = 0;
    },
    draw(c, r, s) {
      const ctx = context(c);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, c.width, c.height);
      const area = vp.worldRect(r);
      drawScene<Viewport>(
        ctx,
        doc,
        area,
        tileMatrix(r, s),
        { x: 0, y: 0, w: c.width, h: c.height },
        {
          hidden: h.hidden(),
          additiveDark: h.settings().additiveDark,
          solo: h.settings().debugOptions.soloLayer,
          lives: [],
          vp: null,
          dpr: vp.dpr,
          onLoad: h.onLoad,
          scratch: h.scratch,
        },
      );
    },
    hasContent(r) {
      return hasContent(doc, vp.worldRect(r));
    },
    now: () => performance.now(),
  });
  return { tiles, pool };
}

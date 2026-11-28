// A stroke the object eraser took: it falls apart into its points, which shrink away over half a second (decimation:
// the dots go at slightly different times, so the line thins out before it is gone).
import type { InkLayer, LiveInk, Point, Rect, StrokeItem } from '../../core/types.ts';
import { blendOf, inkLayers, layerStyle } from '../../core/paint.ts';
import { strokePolyline } from '../../core/ink/shape.ts';

/** How long an erased stroke takes to shrink away. */
export const FADE_MS = 500;
/** Share of FADE_MS by which a dot may start shrinking late. */
const STAGGER = 0.45;

/** Points of a polyline about `gap` apart (flat xy), always with its ends. */
export function dotsAlong(poly: ArrayLike<number>, gap: number): number[] {
  const n = poly.length >> 1;
  if (n === 0) return [];
  const out = [poly[0], poly[1]];
  let lastX = poly[0];
  let lastY = poly[1];
  for (let i = 1; i < n; i++) {
    const x = poly[2 * i];
    const y = poly[2 * i + 1];
    let d = Math.hypot(x - lastX, y - lastY);
    while (d >= gap) {
      const f = gap / d;
      lastX += (x - lastX) * f;
      lastY += (y - lastY) * f;
      out.push(lastX, lastY);
      d = Math.hypot(x - lastX, y - lastY);
    }
  }
  if (n > 1) out.push(poly[2 * n - 2], poly[2 * n - 1]);
  return out;
}

/** Fixed pseudo-random delay in [0, 1) for dot i, so every frame shrinks the same dots. */
const delayOf = (i: number): number => {
  const v = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return v - Math.floor(v);
};

export class FadeInk implements LiveInk {
  readonly layer: InkLayer;
  readonly layers: readonly InkLayer[];
  private readonly world: Rect;
  private readonly dots: number[];
  private t = 0;
  private done = false;

  constructor(
    readonly stroke: StrokeItem,
    private readonly origin: Point,
    private readonly clip: Rect | null,
    private readonly start: number,
    private readonly onDone: (ink: FadeInk) => void,
  ) {
    this.layer = blendOf(stroke.color);
    this.layers = inkLayers(stroke.color);
    const b = stroke.bbox;
    this.world = { x: b.x + origin.x, y: b.y + origin.y, w: b.w, h: b.h };
    // Dots overlap by half, so at the start they read as the line itself.
    this.dots = dotsAlong(strokePolyline(stroke), Math.max(0.5, stroke.width * 0.5));
  }

  update(now: number): Rect | null {
    if (this.done) return null;
    this.t = Math.min(1, Math.max(0, (now - this.start) / FADE_MS));
    if (this.t >= 1) {
      this.done = true;
      this.onDone(this);
    }
    return this.world;
  }

  animating(): boolean {
    return !this.done;
  }

  bounds(): Rect {
    return this.world;
  }

  draw(ctx: CanvasRenderingContext2D, _vp?: unknown, layer: InkLayer = this.layer): void {
    if (this.done) return;
    if (this.clip) {
      ctx.beginPath();
      ctx.rect(this.clip.x, this.clip.y, this.clip.w, this.clip.h);
      ctx.clip();
    }
    ctx.translate(this.origin.x, this.origin.y);
    const s = this.stroke;
    // Nibs and fills shrink as dots of their width too: the point is that the ink visibly dissolves.
    const { hex, width } = layerStyle(s.color, s.width, layer);
    ctx.fillStyle = hex;
    const path = new Path2D();
    const d = this.dots;
    for (let i = 0; i < d.length; i += 2) {
      const local = (this.t - STAGGER * delayOf(i >> 1)) / (1 - STAGGER);
      const k = Math.min(1, Math.max(0, local));
      // Quadratic ease-in: dots hold their size briefly, then vanish.
      const r = (width / 2) * (1 - k * k);
      if (r <= 0.05) continue;
      path.moveTo(d[i] + r, d[i + 1]);
      path.arc(d[i], d[i + 1], r, 0, Math.PI * 2);
    }
    ctx.fill(path);
  }
}

// A stroke the object eraser took: it stays live for a moment, getting thinner and paler until it is gone.
import type { InkLayer, LiveInk, Point, Rect, StrokeItem } from '../../core/types.ts';
import { blendOf } from '../../core/paint.ts';
import { itemShape, paintShape } from '../../render/strokes.ts';

/** How long an erased stroke takes to fade away. */
export const FADE_MS = 1000;

export class FadeInk implements LiveInk {
  readonly layer: InkLayer;
  private readonly world: Rect;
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
    const b = stroke.bbox;
    this.world = { x: b.x + origin.x, y: b.y + origin.y, w: b.w, h: b.h };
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

  draw(ctx: CanvasRenderingContext2D): void {
    if (this.done) return;
    // Ease out: quick at first, then it lingers faintly.
    const k = 1 - (1 - this.t) * (1 - this.t);
    if (this.clip) {
      ctx.beginPath();
      ctx.rect(this.clip.x, this.clip.y, this.clip.w, this.clip.h);
      ctx.clip();
    }
    ctx.translate(this.origin.x, this.origin.y);
    ctx.globalAlpha = 1 - k;
    const s = this.stroke;
    paintShape(ctx, itemShape(s), { ...s, width: s.width * (1 - 0.7 * k) }, 1);
    ctx.globalAlpha = 1;
  }
}

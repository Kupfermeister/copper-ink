// One stroke on screen, from the first pen sample until it is in the document.
import type { LiveStroke, Sample } from '../../core/ink/liveStroke.ts';
import { strokeBeziers } from '../../core/ink/shape.ts';
import { flattenBeziers } from '../../core/ink/spline.ts';
import { blendOf, inkLayers, inkWidth, isNib, type Blend, type StrokeSpec } from '../../core/paint.ts';
import type { LiveInk, Point, Rect, StrokeItem } from '../../core/types.ts';
import type { StrokeTuning } from '../../settings/types.ts';
import { appendPolyline, paintItem, paintShape, polylineShape } from '../../render/strokes.ts';
import {
  CORNER_TURN,
  CORNER_TURN_ZOOMED_OUT,
  CORNER_W_PX,
  CORNER_W_PX_ZOOMED_OUT,
  storeLine,
} from './fitting.ts';

export const smoothstep = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** Points of the predicted tail curve from the last settled midpoint to the pen. */
export const TAIL_STEPS = 4;
export const FILL_MORPH_MS = 200;
export const MORPH_MS = 200;

/** Bounds of points [from, to) of xs/ys plus an optional extra point, or null. */
export function boundsOf(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  from: number,
  to: number,
  extra: Point | null,
): Rect | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = Math.max(0, from); i < to; i++) {
    const x = xs[i];
    const y = ys[i];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (extra) {
    x0 = Math.min(x0, extra.x);
    x1 = Math.max(x1, extra.x);
    y0 = Math.min(y0, extra.y);
    y1 = Math.max(y1, extra.y);
  }
  return x0 <= x1 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

export function union(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** Page-local rect moved by `o` and padded by `d`. */
export const grow = (r: Rect | null, d: number, o: Point): Rect | null =>
  r ? { x: r.x + o.x - d, y: r.y + o.y - d, w: r.w + 2 * d, h: r.h + 2 * d } : null;

type InkState = 'drawing' | 'morph' | 'done';

/**
 * Drawn into its ink layer with the same paint function as a committed stroke.
 *   drawing  the live stroke: settled line plus a predicted tail to the pen
 *   morph    pen up: what was on screen glides into the stored curve
 *   done     drawn exactly as the stored item, until it is committed
 */
export class StrokeInk implements LiveInk {
  readonly layer: Blend;
  readonly layers: readonly Blend[];
  state: InkState = 'drawing';
  item: StrokeItem | null = null;
  private line = new Path2D();
  private lineEnd = 0;
  private tail: number[] = [];
  private shownN = 0;
  private shownRewinds = 0;
  private shownPen: Sample | null = null;
  private all: Rect | null = null;
  // Morph: where each sample of the stored curve was on screen at pen-up (from), the stored curve (to), and now (cur).
  private from: Float64Array = new Float64Array(0);
  private to: Float64Array = new Float64Array(0);
  private cur: Float64Array = new Float64Array(0);
  private start = 0;
  private dur = 0;
  private e = 0;
  private readonly pad: number;

  constructor(
    readonly live: LiveStroke,
    readonly spec: StrokeSpec,
    readonly pageId: string,
    readonly origin: Point,
    readonly clip: Rect | null,
    readonly zoom: number,
    private readonly onDone: () => void,
  ) {
    this.layer = blendOf(spec.color);
    this.layers = inkLayers(spec.color);
    const extent = isNib(spec)
      ? spec.width / 2 + Math.max(spec.tip?.thin ?? 0, 0.25)
      : inkWidth(spec.color, spec.width) / 2;
    this.pad = extent + 2 / zoom;
  }

  update(now: number): Rect | null {
    if (this.state === 'drawing') return this.updateDrawing();
    if (this.state === 'morph') {
      const all = this.all;
      this.e = this.dur > 0 ? smoothstep((now - this.start) / this.dur) : 1;
      const len = this.cur.length;
      for (let i = 0; i < len; i++) this.cur[i] = this.from[i] + (this.to[i] - this.from[i]) * this.e;
      if (this.e >= 1) {
        this.state = 'done';
        this.onDone();
      }
      return all;
    }
    return null;
  }

  private updateDrawing(): Rect | null {
    const live = this.live;
    const t = live.trace;
    const n = t.n;
    const pen = live.pen;
    const rewound = live.rewinds !== this.shownRewinds;
    if (rewound) {
      this.shownRewinds = live.rewinds;
      this.line = new Path2D();
      this.lineEnd = 0;
      this.shownN = 0;
    } else if (n === this.shownN && pen === this.shownPen) return null;
    // A rewind may have removed ink anywhere, so everything shown so far is dirty.
    const before = rewound ? this.all : null;
    const prevPen = this.shownPen;
    const dirty = grow(
      union(boundsOf(t.x, t.y, this.shownN - 2, n, pen), prevPen ? { x: prevPen.x, y: prevPen.y, w: 0, h: 0 } : null),
      this.pad,
      this.origin,
    );
    const tail = this.tail;
    tail.length = 0;
    if (isNib(this.spec)) {
      for (let i = 0; i < n; i++) tail.push(t.x[i], t.y[i]);
      if (pen) tail.push(pen.x, pen.y);
    } else {
      const line = this.line;
      for (let c = this.lineEnd; c < n; c++) {
        if (c === 0) appendPolyline(line, [t.x[0], t.y[0]], 0, 1, true);
        else if (c === 1) line.lineTo((t.x[0] + t.x[1]) / 2, (t.y[0] + t.y[1]) / 2);
        else line.quadraticCurveTo(t.x[c - 1], t.y[c - 1], (t.x[c - 1] + t.x[c]) / 2, (t.y[c - 1] + t.y[c]) / 2);
      }
      this.lineEnd = n;
      if (n > 1 || pen) {
        const cx = t.x[n - 1];
        const cy = t.y[n - 1];
        const ax = n > 1 ? (t.x[n - 2] + cx) / 2 : cx;
        const ay = n > 1 ? (t.y[n - 2] + cy) / 2 : cy;
        const bx = pen ? pen.x : cx;
        const by = pen ? pen.y : cy;
        for (let w = 1; w <= TAIL_STEPS; w++) {
          const v = w / TAIL_STEPS;
          const u = 1 - v;
          tail.push(u * u * ax + 2 * v * u * cx + v * v * bx, u * u * ay + 2 * v * u * cy + v * v * by);
        }
      }
    }
    this.shownN = n;
    this.shownPen = pen;
    this.all = union(this.all, dirty);
    return union(before, dirty);
  }

  /** Pen up: fit the stored item and start morphing the on-screen line into it. */
  finish(now: number, tuning: StrokeTuning): void {
    const live = this.live;
    const zoomedOut = this.zoom < 1;
    const { xy, corners } = live.finalLine(
      (zoomedOut ? CORNER_W_PX_ZOOMED_OUT : CORNER_W_PX) / this.zoom,
      zoomedOut ? CORNER_TURN_ZOOMED_OUT : CORNER_TURN,
    );
    const count = xy.length / 2;
    const { item, fit } = storeLine(xy, corners, this.spec, this.zoom, tuning);
    this.item = item;
    // Arc length along the drawn line at each point.
    const arc = new Float64Array(count);
    for (let v = 1; v < count; v++) arc[v] = arc[v - 1] + Math.hypot(xy[2 * v] - xy[2 * v - 2], xy[2 * v + 1] - xy[2 * v - 1]);
    const param: number[] = [];
    const flat = flattenBeziers(item.knots, strokeBeziers(item), 0.05 / this.zoom, param);
    const m = flat.length / 2;
    const from = new Float64Array(2 * m);
    const to = new Float64Array(2 * m);
    let maxMove = 0;
    for (let v = 0; v < m; v++) {
      // Map the curve parameter to the drawn line by arc length within the fitted piece.
      const piece = Math.min(fit.index.length - 2, Math.floor(param[v]));
      let s = 0;
      if (piece >= 0) {
        const f = param[v] - piece;
        const a = fit.index[piece];
        const z = fit.index[piece + 1];
        const target = arc[a] + (arc[z] - arc[a]) * f;
        for (s = a; s < z && arc[s + 1] < target; ) s++;
        const seg = arc[Math.min(count - 1, s + 1)] - arc[s];
        s += seg > 0 ? Math.min(1, (target - arc[s]) / seg) : 0;
      }
      const k = Math.floor(s);
      const k1 = Math.min(count - 1, k + 1);
      const fr = s - k;
      from[2 * v] = xy[2 * k] + (xy[2 * k1] - xy[2 * k]) * fr;
      from[2 * v + 1] = xy[2 * k + 1] + (xy[2 * k1 + 1] - xy[2 * k + 1]) * fr;
      to[2 * v] = flat[2 * v];
      to[2 * v + 1] = flat[2 * v + 1];
      maxMove = Math.max(maxMove, Math.hypot(to[2 * v] - from[2 * v], to[2 * v + 1] - from[2 * v + 1]));
    }
    this.from = from;
    this.to = to;
    this.cur = from.slice();
    this.start = now;
    if (this.spec.brush === 'fill') this.dur = FILL_MORPH_MS;
    else this.dur = maxMove * this.zoom < 0.05 ? 0 : MORPH_MS;
    this.e = 0;
    this.state = 'morph';
    const extent = (pts: Float64Array): Rect | null => {
      let r: Rect | null = null;
      for (let i = 0; i < pts.length; i += 2) r = union(r, { x: pts[i], y: pts[i + 1], w: 0, h: 0 });
      return r;
    };
    this.all = union(
      this.all,
      union(grow(extent(from), this.pad, this.origin), grow(extent(to), this.pad, this.origin)),
    );
  }

  complete(): void {
    if (this.state === 'morph') this.state = 'done';
  }

  animating(): boolean {
    return this.state === 'morph';
  }

  bounds(): Rect | null {
    return this.all;
  }

  draw(ctx: CanvasRenderingContext2D, _vp?: unknown, layer: Blend = this.layer): void {
    if (this.clip) {
      ctx.beginPath();
      ctx.rect(this.clip.x, this.clip.y, this.clip.w, this.clip.h);
      ctx.clip();
    }
    ctx.translate(this.origin.x, this.origin.y);
    const spec = this.spec;
    if (this.state === 'done' && this.item) {
      paintItem(ctx, this.item, layer);
      return;
    }
    // The fill brush is drawn as a pen line (closed into a shape while morphing).
    const paint: StrokeSpec = spec.brush === 'fill' ? { ...spec, brush: 'pen' } : spec;
    if (this.state === 'morph') {
      const count = this.cur.length / 2;
      const shape = polylineShape(this.cur, count, paint, spec.brush === 'fill');
      paintShape(ctx, shape, paint, this.e, layer);
      return;
    }
    const shape = isNib(paint)
      ? polylineShape(this.tail, this.tail.length / 2, paint)
      : polylineShape(this.tail, this.tail.length / 2, paint, false, this.line);
    paintShape(ctx, shape, paint, 1, layer);
  }
}

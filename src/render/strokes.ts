import type { Item, Rect, StrokeItem, Tip } from '../core/types.ts';
import { strokeBeziers, strokePolyline } from '../core/ink/shape.ts';
import { tracePath } from '../core/ink/spline.ts';
import { GLOW_RING, inkLayers, isGlowPaint, isHazeLayer, isNib, layerStyle } from '../core/paint.ts';
import type { Blend, StrokeSpec } from '../core/paint.ts';

/**
 * A stroke's outline geometry. Round tips: the centre line, stroked `width` wide with round caps and joins. Nibs: the
 * nib swept along the line (filled, then outlined `thin` wide). `closed` (fill brush): the centre line closed into a
 * shape that gets filled too.
 */
export interface StrokeShape {
  line: Path2D;
  nib: boolean;
  closed: Path2D | null;
}

/** Shape of a polyline (flat xy, `count` points); the live stroke and the eraser's leftovers use this. */
export function polylineShape(
  xy: ArrayLike<number>,
  count: number,
  spec: StrokeSpec,
  closed = false,
  base?: Path2D,
): StrokeShape {
  const nib = isNib(spec);
  const line = base ? new Path2D(base) : new Path2D();
  if (nib) appendNib(line, xy, 0, count, spec.width, spec.tip as Tip);
  else appendPolyline(line, xy, 0, count, !base);
  let shape: Path2D | null = null;
  if (closed && count > 2) {
    shape = new Path2D();
    appendPolyline(shape, xy, 0, count, true);
    shape.closePath();
  }
  return { line, nib, closed: shape };
}

/** Polyline points from..to-1 onto a path; `start` begins a new subpath (else it continues the current one). */
export function appendPolyline(path: Path2D, xy: ArrayLike<number>, from: number, to: number, start: boolean): void {
  if (to <= from) return;
  if (start) path.moveTo(xy[2 * from], xy[2 * from + 1]);
  else path.lineTo(xy[2 * from], xy[2 * from + 1]);
  let moved = false;
  for (let i = from + 1; i < to; i++) {
    path.lineTo(xy[2 * i], xy[2 * i + 1]);
    moved ||= xy[2 * i] !== xy[2 * from] || xy[2 * i + 1] !== xy[2 * from + 1];
  }
  // Zero-length subpaths draw no cap in WebKit.
  if (!moved && start && to - from === 1) path.lineTo(xy[2 * from] + 0.01, xy[2 * from + 1]);
}

/**
 * The nib swept along points from..to-1. The sweep is split into runs where the nib turns the same way relative to
 * the motion; each run is one closed polygon (one side forward, the other back), wound by the run's turn sign.
 */
export function appendNib(
  path: Path2D,
  xy: ArrayLike<number>,
  from: number,
  to: number,
  width: number,
  tip: Tip,
): void {
  const n = to - from;
  if (n <= 0) return;
  const thin = Math.max(tip.thin, 0.25);
  const half = Math.max(0, width - thin) / 2;
  const base = (tip.angle * Math.PI) / 180;
  const total = xy.length >> 1;
  const axis = (i: number): [number, number] => {
    let a = base;
    if (tip.follow) {
      const j0 = Math.max(0, i - 1);
      const j1 = Math.min(total - 1, i + 1);
      const ddx = xy[2 * j1] - xy[2 * j0];
      const ddy = xy[2 * j1 + 1] - xy[2 * j0 + 1];
      if (ddx !== 0 || ddy !== 0) a += Math.atan2(ddy, ddx);
    }
    return [Math.cos(a) * half, Math.sin(a) * half];
  };
  if (n === 1) {
    const [hx, hy] = axis(from);
    const x = xy[2 * from];
    const y = xy[2 * from + 1];
    path.moveTo(x + hx, y + hy);
    path.lineTo(x - hx + 0.001, y - hy);
    path.closePath();
    return;
  }
  let runStart = from;
  let sign = 0;
  const run = (a: number, b: number, s: number): void => {
    const plus: number[] = [];
    const minus: number[] = [];
    for (let i = a; i <= b; i++) {
      const [hx, hy] = axis(i);
      plus.push(xy[2 * i] + hx, xy[2 * i + 1] + hy);
      minus.push(xy[2 * i] - hx, xy[2 * i + 1] - hy);
    }
    const fwd = s >= 0 ? plus : minus;
    const back = s >= 0 ? minus : plus;
    path.moveTo(fwd[0], fwd[1]);
    for (let i = 2; i < fwd.length; i += 2) path.lineTo(fwd[i], fwd[i + 1]);
    for (let i = back.length - 2; i >= 0; i -= 2) path.lineTo(back[i], back[i + 1]);
    path.closePath();
  };
  for (let i = from; i + 1 < to; i++) {
    const [hx, hy] = axis(i);
    const cross = (xy[2 * i + 2] - xy[2 * i]) * hy - (xy[2 * i + 3] - xy[2 * i + 1]) * hx;
    const s = cross > 0 ? 1 : cross < 0 ? -1 : 0;
    if (s !== 0 && sign !== 0 && s !== sign) {
      run(runStart, i, sign);
      runStart = i;
    }
    if (s !== 0) sign = s;
  }
  run(runStart, to - 1, sign);
}

/**
 * Paints a shape opaque. ctx in the stroke's coordinate space. `fillAlpha` fades the fill brush's area in. `layer`
 * picks which of a glow stroke's three lines (core, ring, haze) this is.
 */
export function paintShape(
  ctx: CanvasRenderingContext2D,
  shape: StrokeShape,
  spec: StrokeSpec,
  fillAlpha = 1,
  layer: Blend = 'normal',
): void {
  const { hex, width } = layerStyle(spec.color, spec.width, layer);
  if (isHazeLayer(layer) && isGlowPaint(spec.color)) {
    paintHaze(ctx, shape, hex, spec.width * GLOW_RING, width);
    return;
  }
  ctx.fillStyle = hex;
  ctx.strokeStyle = hex;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (shape.closed && fillAlpha > 0) {
    const a0 = ctx.globalAlpha;
    ctx.globalAlpha = a0 * fillAlpha;
    ctx.fill(shape.closed);
    ctx.globalAlpha = a0;
  }
  if (shape.nib) {
    ctx.fill(shape.line);
    ctx.lineWidth = Math.max(spec.tip?.thin ?? 0, 0.25);
  } else ctx.lineWidth = width;
  ctx.stroke(shape.line);
}

/**
 * A glow's haze: ONE soft line, opaque at the ring and fading to nothing at `outer` wide. It is the blurred shadow of
 * the ring-wide line; the line itself is drawn far off the canvas, so only its shadow lands (shadows are measured in
 * device px, whatever the transform).
 */
export function paintHaze(ctx: CanvasRenderingContext2D, shape: StrokeShape, hex: string, inner: number, outer: number): void {
  const m = ctx.getTransform();
  const scale = Math.hypot(m.a, m.b) || 1;
  const det = m.a * m.d - m.b * m.c;
  if (!det) return;
  const D = 1e5;
  ctx.save();
  // The user-space move that lands D device px to the left (undone by the shadow's offset).
  ctx.translate((m.d * -D) / det, (-m.b * -D) / det);
  ctx.shadowColor = hex;
  ctx.shadowOffsetX = D;
  ctx.shadowOffsetY = 0;
  ctx.shadowBlur = Math.max(1, ((outer - inner) / 2) * scale);
  ctx.strokeStyle = hex;
  ctx.lineWidth = inner;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(shape.line);
  ctx.restore();
}

export const shapeCache = new WeakMap<StrokeItem, StrokeShape>();

/** Shape of a committed item from its stored curve, cached per item object (items are immutable). */
export function itemShape(item: StrokeItem): StrokeShape {
  let s = shapeCache.get(item);
  if (!s) {
    if (isNib(item)) {
      const poly = strokePolyline(item);
      s = polylineShape(poly, poly.length >> 1, item);
    } else {
      const line = new Path2D();
      tracePath(line, item.knots, strokeBeziers(item));
      let closed: Path2D | null = null;
      if (item.brush === 'fill' && item.knots.length > 4) {
        closed = new Path2D();
        tracePath(closed, item.knots, strokeBeziers(item));
        closed.closePath();
      }
      s = { line, nib: false, closed };
    }
    shapeCache.set(item, s);
  }
  return s;
}

export function paintItem(ctx: CanvasRenderingContext2D, item: StrokeItem, layer: Blend = 'normal'): void {
  paintShape(ctx, itemShape(item), item, 1, layer);
}

/**
 * Draws one layer of a page's stroke items in z-order (ctx in page-local space), skipping hidden ids and items
 * outside `cull`. Returns the number of strokes drawn.
 */
export function drawItems(
  ctx: CanvasRenderingContext2D,
  items: Iterable<Item>,
  layer: Blend,
  hidden?: ReadonlySet<string> | null,
  cull?: Rect | null,
): number {
  let n = 0;
  for (const it of items) {
    if (it.kind !== 'stroke' || hidden?.has(it.id) || !inkLayers(it.color).includes(layer)) continue;
    const b = it.bbox;
    if (cull && (b.x > cull.x + cull.w || b.y > cull.y + cull.h || b.x + b.w < cull.x || b.y + b.h < cull.y)) continue;
    paintItem(ctx, it, layer);
    n++;
  }
  return n;
}

/** Does any stroke on this page live on `layer`? */
export function hasLayer(items: readonly Item[], layer: Blend): boolean {
  return items.some((it) => it.kind === 'stroke' && inkLayers(it.color).includes(layer));
}

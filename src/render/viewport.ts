import { ZOOM_LIMITS } from '../core/constants.ts';
import { Emitter } from '../core/emitter.ts';
import { contentBounds, isTurned, isTurnedRight, setTurned } from '../core/layout.ts';
import type { InkDoc, Point, Rect, Unsub, ViewState } from '../core/types.ts';

/** fitWidth never zooms in beyond this (a wide desktop window would otherwise blow the page up). */
export const FIT_MAX_ZOOM = 3;
/** Screen px left on each side of the page when fitting its width. */
export const FIT_MARGIN = 10;
/** Rubber band: how far past a limit the view can be stretched (screen px / log zoom). */
export const RUBBER_PX = 130;
export const RUBBER_ZOOM = 0.3;
/** Time constant of the glide back inside the limits, ms. */
export const SETTLE_MS = 70;
/**
 * Smoothed camera (setSmooth): the fingers move a target and the view slides after it. The lag shrinks with the square
 * of the gap, so small jitter is smoothed away while big, fast moves are followed almost at once.
 */
export const SMOOTH_TAU_MS = 55;
export const SMOOTH_GAP_PX = 42;
/** The glide back inside the limits (the rubber band letting go). */
export const RUBBER_BACK_MS = 110;
/** Zoomed out as far as allowed, a page is this share of its fit-to-width size. */
export const MIN_ZOOM_SHARE = 0.08;
/** Largest zoom factor a single pinch / wheel event may apply. */
export const MAX_ZOOM_STEP = 1.35;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function finiteOr(v: number | undefined, fallback: number): number {
  return v !== undefined && Number.isFinite(v) ? v : fallback;
}

interface Ranges {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/**
 * Camera over the doc's world space. The view may go anywhere as long as the middle of the screen is on the area the
 * pages span. Past the limits panBy / zoomAt get heavier (rubber band), and settle() glides back inside.
 */
export function createViewport(doc: InkDoc) {
  const limits = ZOOM_LIMITS[doc.layout];
  const changes = new Emitter<void>();
  let x = 0;
  let y = 0;
  let zoom = 1;
  let width = 0;
  let height = 0;
  let dpr = 1;

  /*
   * The camera works in "view space": world space, turned 90° left when the pages are turned. (x, y) is the view-space
   * point at screen (0,0); only world <-> view conversions know about the turn.
   */
  const toView = (w: Point): Point =>
    isTurnedRight(doc) ? { x: -w.y, y: w.x } : isTurned(doc) ? { x: w.y, y: -w.x } : { x: w.x, y: w.y };
  const viewRect = (r: Rect): Rect =>
    isTurnedRight(doc)
      ? { x: -(r.y + r.h), y: r.x, w: r.h, h: r.w }
      : isTurned(doc)
        ? { x: r.y, y: -(r.x + r.w), w: r.h, h: r.w }
        : { x: r.x, y: r.y, w: r.w, h: r.h };
  const worldRect = (v: Rect): Rect =>
    isTurnedRight(doc)
      ? { x: v.y, y: -(v.x + v.w), w: v.h, h: v.w }
      : isTurned(doc)
        ? { x: -(v.y + v.h), y: v.x, w: v.h, h: v.w }
        : { x: v.x, y: v.y, w: v.w, h: v.h };
  /** Canvas matrix from world to device px for a view rect starting at (vx, vy), s device px per unit. */
  const matrix = (vx: number, vy: number, s: number): [number, number, number, number, number, number] =>
    isTurnedRight(doc)
      ? [0, s, -s, 0, -vx * s, -vy * s]
      : isTurned(doc)
        ? [0, -s, s, 0, -vx * s, -vy * s]
        : [s, 0, 0, s, -vx * s, -vy * s];
  const fitZoom = (): number =>
    clamp(
      (width - 2 * FIT_MARGIN) / (isTurned(doc) ? doc.data.pageHeight : doc.data.pageWidth),
      limits.min,
      Math.min(FIT_MAX_ZOOM, limits.max),
    );
  const minZoom = (): number =>
    doc.layout === 'pages' && width > 0 ? Math.max(limits.min, fitZoom() * MIN_ZOOM_SHARE) : limits.min;

  /** Allowed x and y range at zoom z: the middle of the screen stays on the pages. */
  function ranges(z: number): Ranges {
    if (doc.layout !== 'pages' || width <= 0 || height <= 0)
      return { x0: -Infinity, x1: Infinity, y0: -Infinity, y1: Infinity };
    const c = viewRect(contentBounds(doc));
    const mx = width / (2 * z);
    const my = height / (2 * z);
    return { x0: c.x - mx, x1: c.x + c.w - mx, y0: c.y - my, y1: c.y + c.h - my };
  }

  function store(nx: number, ny: number, nz: number, resized = false): void {
    if (!resized && nx === x && ny === y && nz === zoom) return;
    x = nx;
    y = ny;
    zoom = nz;
    changes.emit();
  }

  /** Clamps and stores the camera; emits when anything changed (or `resized`, since the size already did). */
  function update(nx: number, ny: number, nz: number, resized = false): void {
    nz = clamp(nz, minZoom(), limits.max);
    const r = ranges(nz);
    stopChase();
    store(clamp(nx, r.x0, r.x1), clamp(ny, r.y0, r.y1), nz, resized);
    tx = x;
    ty = y;
    tz = zoom;
  }

  /* The smoothed camera: (tx, ty, tz) is where input wants the view; the view chases it every frame. */
  let smooth = false;
  let tx = 0;
  let ty = 0;
  let tz = 1;
  let chaseRaf = 0;
  let chaseT = 0;
  /** The chase is the glide back inside the limits (slower, like a rubber band letting go). */
  let returning = false;
  function stopChase(): void {
    if (chaseRaf) window.cancelAnimationFrame(chaseRaf);
    chaseRaf = 0;
    returning = false;
  }
  function chaseStep(now: number): void {
    const dt = Math.min(Math.max(now - chaseT, 1), 50);
    chaseT = now;
    const gap = Math.hypot(tx - x, ty - y) * zoom + Math.abs(Math.log(tz / zoom)) * Math.max(width, height) * 0.5;
    const tau = returning ? RUBBER_BACK_MS : SMOOTH_TAU_MS / (1 + (gap / SMOOTH_GAP_PX) ** 2);
    const k = 1 - Math.exp(-dt / tau);
    const done = gap < 0.15;
    // Zoom in log space; x and y so that the screen point the zoom is about stays put.
    const nz = done ? tz : zoom * (tz / zoom) ** k;
    const fx = focus ? focus.x : width / 2;
    const fy = focus ? focus.y : height / 2;
    let nx = done ? tx : x + (tx - x) * k;
    let ny = done ? ty : y + (ty - y) * k;
    if (!done && nz !== zoom) {
      // Where the target keeps the focus point, at the zoom reached now.
      const ax = tx + fx / tz;
      const ay = ty + fy / tz;
      const bx = x + fx / zoom;
      const by = y + fy / zoom;
      nx = bx + (ax - bx) * k - fx / nz;
      ny = by + (ay - by) * k - fy / nz;
    }
    store(nx, ny, nz);
    if (done) {
      chaseRaf = 0;
      returning = false;
    } else chaseRaf = window.requestAnimationFrame(chaseStep);
  }
  function chase(): void {
    if (chaseRaf) return;
    chaseT = performance.now();
    chaseRaf = window.requestAnimationFrame(chaseStep);
  }

  /**
   * A push of `d` from `v`: full inside [lo, hi]; past a limit the stretch p follows p = M * raw / (M + raw), so it
   * never gets past M (screen units: value * unit).
   */
  function rubber(v: number, d: number, lo: number, hi: number, unit: number, M: number): number {
    const sign = d > 0 ? 1 : -1;
    const room = ((d > 0 ? hi : lo) - v) * sign;
    if (d === 0 || Math.abs(d) <= room) return d;
    const inside = Math.max(0, room);
    const p0 = Math.min(0.999 * M, Math.max(0, -room) * unit);
    const raw = p0 / (1 - p0 / M) + (Math.abs(d) - inside) * unit;
    return sign * (inside + ((M * raw) / (M + raw) - p0) / unit);
  }

  /** Screen point of the last zoom, so the glide back zooms around it. */
  let focus: Point | null = null;
  let settleRaf = 0;
  function stopSettle(): void {
    if (settleRaf) window.cancelAnimationFrame(settleRaf);
    settleRaf = 0;
  }

  return {
    get x() {
      return x;
    },
    get y() {
      return y;
    },
    get zoom() {
      return zoom;
    },
    get width() {
      return width;
    },
    get height() {
      return height;
    },
    get dpr() {
      return dpr;
    },

    setSize(w: number, h: number, d: number): void {
      if (!(w >= 0 && h >= 0 && d > 0) || !Number.isFinite(w + h + d) || (w === width && h === height && d === dpr))
        return;
      let nx = x;
      let ny = y;
      // Before the first real size there is no on-screen center to preserve.
      if (width > 0 && height > 0) {
        nx += (width - w) / (2 * zoom);
        ny += (height - h) / (2 * zoom);
      }
      width = w;
      height = h;
      dpr = d;
      update(nx, ny, zoom, true);
    },

    screenToWorld(s: Point): Point {
      const u = s.x / zoom + x;
      const v = s.y / zoom + y;
      return isTurnedRight(doc) ? { x: v, y: -u } : isTurned(doc) ? { x: -v, y: u } : { x: u, y: v };
    },

    worldToScreen(w: Point): Point {
      const v = toView(w);
      return { x: (v.x - x) * zoom, y: (v.y - y) * zoom };
    },

    visibleWorld(): Rect {
      return worldRect({ x, y, w: width / zoom, h: height / zoom });
    },

    panBy(dx: number, dy: number): void {
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
      if (smooth) {
        returning = false;
        const r = ranges(tz);
        tx += rubber(tx, -dx / tz, r.x0, r.x1, tz, RUBBER_PX);
        ty += rubber(ty, -dy / tz, r.y0, r.y1, tz, RUBBER_PX);
        chase();
        return;
      }
      const r = ranges(zoom);
      store(
        x + rubber(x, -dx / zoom, r.x0, r.x1, zoom, RUBBER_PX),
        y + rubber(y, -dy / zoom, r.y0, r.y1, zoom, RUBBER_PX),
        zoom,
      );
      tx = x;
      ty = y;
      tz = zoom;
    },

    zoomAt(screen: Point, factor: number): void {
      if (!(factor > 0) || !Number.isFinite(factor) || !Number.isFinite(screen.x) || !Number.isFinite(screen.y)) return;
      // One event never zooms by more than this (fingers merging or landing again can make the spread jump).
      factor = clamp(factor, 1 / MAX_ZOOM_STEP, MAX_ZOOM_STEP);
      // Smooth: the zoom goes onto the target, and the view follows.
      const z0 = smooth ? tz : zoom;
      const x0 = smooth ? tx : x;
      const y0 = smooth ? ty : y;
      const lf = rubber(Math.log(z0), Math.log(factor), Math.log(minZoom()), Math.log(limits.max), 1, RUBBER_ZOOM);
      const nz = z0 * Math.exp(lf);
      focus = { x: clamp(screen.x, 0, width), y: clamp(screen.y, 0, height) };
      // The zoom point is kept, but the view never leaves the pages by more than the rubber band.
      const r = ranges(nz);
      const m = RUBBER_PX / nz;
      const nx = clamp(x0 + screen.x / z0 - screen.x / nz, r.x0 - m, r.x1 + m);
      const ny = clamp(y0 + screen.y / z0 - screen.y / nz, r.y0 - m, r.y1 + m);
      if (smooth) {
        returning = false;
        tx = nx;
        ty = ny;
        tz = nz;
        chase();
        return;
      }
      store(nx, ny, nz);
      tx = x;
      ty = y;
      tz = zoom;
    },

    settle(): void {
      stopSettle();
      if (smooth) {
        // Back inside the limits from where the view is heading, with the rubber band's softer glide.
        const z = clamp(tz, minZoom(), limits.max);
        const f = focus ?? { x: width / 2, y: height / 2 };
        const rr = ranges(z);
        const nx = clamp(tx + f.x / tz - f.x / z, rr.x0, rr.x1);
        const ny = clamp(ty + f.y / tz - f.y / z, rr.y0, rr.y1);
        if (nx === tx && ny === ty && z === tz) return;
        tx = nx;
        ty = ny;
        tz = z;
        returning = true;
        chase();
        return;
      }
      const nz = clamp(zoom, minZoom(), limits.max);
      // Zooming back keeps the point under the fingers where it is (else the middle of the screen).
      const fx = focus ? focus.x : width / 2;
      const fy = focus ? focus.y : height / 2;
      focus = null;
      const cx = x + fx / zoom - fx / nz;
      const cy = y + fy / zoom - fy / nz;
      const r = ranges(nz);
      const gx = clamp(cx, r.x0, r.x1);
      const gy = clamp(cy, r.y0, r.y1);
      if (gx === x && gy === y && nz === zoom) return;
      let last = performance.now();
      const step = (now: number): void => {
        const k = 1 - Math.exp(-Math.min(now - last, 50) / SETTLE_MS);
        last = now;
        const done = Math.hypot(gx - x, gy - y) * zoom < 0.2 && Math.abs(nz / zoom - 1) < 5e-4;
        store(done ? gx : x + (gx - x) * k, done ? gy : y + (gy - y) * k, done ? nz : zoom * (nz / zoom) ** k);
        settleRaf = done ? 0 : window.requestAnimationFrame(step);
      };
      settleRaf = window.requestAnimationFrame(step);
    },

    /** Stops the view where it is (the settle glide, and the smooth chase too). */
    stopSettle(): void {
      stopSettle();
      if (chaseRaf) {
        stopChase();
        tx = x;
        ty = y;
        tz = zoom;
      }
    },

    /** The smoothed camera is still gliding toward its target (or back inside the limits). */
    chasing(): boolean {
      return chaseRaf !== 0;
    },

    /** Input moves a target the view slides after (fingers, wheel, inertia); see SMOOTH_TAU_MS. */
    setSmooth(on: boolean): void {
      smooth = on;
      if (!on) {
        stopChase();
        tx = x;
        ty = y;
        tz = zoom;
      }
    },

    /** Out of the limits, judged where the view is heading. */
    outOfBounds(): boolean {
      const [ax, ay, az] = smooth ? [tx, ty, tz] : [x, y, zoom];
      const r = ranges(az);
      return ax < r.x0 || ax > r.x1 || ay < r.y0 || ay > r.y1 || az < minZoom() || az > limits.max;
    },

    get(): ViewState {
      return { x, y, zoom };
    },

    /** Where the view is heading (the smoothed camera lags behind input; equal to get() when it is not chasing). */
    target(): ViewState {
      return smooth ? { x: tx, y: ty, zoom: tz } : { x, y, zoom };
    },

    /** Also re-clamps when called with {} (e.g. after the content shrank). */
    set(s: Partial<ViewState>): void {
      const nz = s.zoom !== undefined && Number.isFinite(s.zoom) && s.zoom > 0 ? s.zoom : zoom;
      update(finiteOr(s.x, x), finiteOr(s.y, y), nz);
    },

    fitWidth(): void {
      if (doc.layout === 'canvas') {
        update(-24, -72, 1);
        return;
      }
      const nz = fitZoom();
      const c = viewRect(contentBounds(doc));
      update(c.x + c.w / 2 - width / (2 * nz), c.y - 72 / nz, nz);
    },

    get turned() {
      return isTurned(doc);
    },
    /** Turned pages turn right instead of left. */
    get turnedRight() {
      return isTurnedRight(doc);
    },
    setTurned(on: boolean, right = false): void {
      setTurned(doc, on, right);
      changes.emit();
    },
    matrix,
    viewRect,
    worldRect,
    fitZoom,

    applyTo(ctx: CanvasRenderingContext2D): void {
      const [a, b, c, d, e, f] = matrix(x, y, zoom * dpr);
      ctx.setTransform(a, b, c, d, e, f);
    },

    onChange(fn: () => void): Unsub {
      return changes.on(fn);
    },
  };
}

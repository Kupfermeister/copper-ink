import type { PageTheme } from '../core/theme.ts';
import type { PaperStyle, Rect } from '../core/types.ts';

export const PAPER_COLOR = '#ffffff';
export const PATTERN_COLOR = 'rgba(70, 90, 130, 0.18)';
/** World units per millimetre (96 / 25.4): pages are A4 (210 x 297 mm) at 96 dpi = 794 x 1123 units. */
export const MM = 3.7795275590551185;
/**
 * Real-paper spacing: lined = 7 mm (college ruled), grid = 5 mm squares (DIN "kariert"),
 * dots = 5 mm dot grid. Lined paper's first line sits two rows below the page top.
 */
export const PAPER_SPACING: Record<'lined' | 'grid' | 'dots', number> = { lined: 7 * MM, grid: 5 * MM, dots: 5 * MM };
/** How far (CSS px) the page shadow reaches beyond the page rect; for visibility tests. */
export const PAPER_SHADOW_EXTENT = 16;

export const SHADOW_COLOR = 'rgba(0, 0, 0, 0.14)';
export const SHADOW_BLUR_PX = 12;
export const SHADOW_OFFSET_Y_PX = 2;
export const MIN_PATTERN_PX = 6;
export const LINE_PX = 1;
export const DOT_PX = 2;
export const LINED_FIRST_ROW = 2;

type PatternStyle = Exclude<PaperStyle, 'blank'>;

/**
 * Draws paper. rect = page world rect (fill + subtle shadow + pattern clipped to the page), or null for the
 * infinite canvas (fill + pattern over `visible`). ctx pre-transformed world → device. Pattern lines stay
 * ~1 CSS px regardless of zoom; skip the pattern when spacing * zoom < 6 px. `theme` supplies paper and pattern colors.
 */
export function drawPaper(
  ctx: CanvasRenderingContext2D,
  rect: Rect | null,
  style: PaperStyle,
  visible: Rect,
  zoom: number,
  shadow: boolean,
  theme?: PageTheme,
): void {
  const accent = theme?.accent ?? PATTERN_COLOR;
  ctx.save();
  ctx.fillStyle = theme?.paper ?? PAPER_COLOR;
  if (rect) {
    if (shadow) {
      // Shadow blur/offset are in device px and ignore the transform.
      const tm = ctx.getTransform();
      const dpr = Math.hypot(tm.a, tm.b) / zoom;
      ctx.save();
      ctx.shadowColor = SHADOW_COLOR;
      ctx.shadowBlur = SHADOW_BLUR_PX * dpr;
      ctx.shadowOffsetY = SHADOW_OFFSET_Y_PX * dpr;
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      ctx.restore();
    } else {
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    }
  } else {
    const pad = 1 / zoom; // covers the anti-aliased edge of the view
    ctx.fillRect(visible.x - pad, visible.y - pad, visible.w + 2 * pad, visible.h + 2 * pad);
  }
  if (style !== 'blank' && PAPER_SPACING[style] * zoom >= MIN_PATTERN_PX) {
    if (rect && ctx.getTransform().a === 0) drawTurnedPattern(ctx, rect, style, zoom, accent);
    else drawPattern(ctx, rect, style, visible, zoom, accent);
  }
  ctx.restore();
}

/** The pattern of a whole page: y of its rows and x of its columns, page coords. */
export function patternLines(style: PatternStyle, w: number, h: number): { rows: number[]; cols: number[] } {
  const S = PAPER_SPACING[style];
  const centered = style !== 'lined';
  const offX = centered ? (w % S) / 2 : 0;
  const offY = centered ? (h % S) / 2 : 0;
  const line = (off: number, extent: number, first: number): number[] => {
    const out: number[] = [];
    for (let k = first; off + k * S < extent; k++) out.push(off + k * S);
    return out;
  };
  return {
    rows: line(offY, h, style === 'lined' ? LINED_FIRST_ROW : offY > 1 ? 0 : 1),
    cols: line(offX, w, offX > 1 ? 0 : 1),
  };
}

/** Turned pages: the pixel-snapped path below assumes an unrotated transform, so these lines are drawn in world units. */
export function drawTurnedPattern(
  ctx: CanvasRenderingContext2D,
  page: Rect,
  style: PatternStyle,
  zoom: number,
  color: string,
): void {
  const { rows, cols } = patternLines(style, page.w, page.h);
  ctx.fillStyle = color;
  ctx.beginPath();
  if (style === 'dots') {
    const d = DOT_PX / zoom;
    for (const y of rows) for (const x of cols) ctx.rect(page.x + x - d / 2, page.y + y - d / 2, d, d);
  } else {
    const lw = LINE_PX / zoom;
    for (const y of rows) ctx.rect(page.x, page.y + y - lw / 2, page.w, lw);
    if (style === 'grid') for (const x of cols) ctx.rect(page.x + x - lw / 2, page.y, lw, page.h);
  }
  ctx.fill();
}

/** Inclusive index range [lo, hi] of pattern rows/columns k (at origin + off + k * spacing). */
export interface Span {
  lo: number;
  hi: number;
}

/**
 * Rows/columns inside [from, to] (world), relative to `origin`. On a page (extent > 0) only lines strictly inside
 * the page and at index >= first; on the infinite canvas (extent = Infinity) every multiple of the spacing.
 */
export function span(origin: number, extent: number, first: number, from: number, to: number, S: number, off: number): Span {
  return {
    lo: Math.max(first, Math.ceil((from - origin - off) / S)),
    hi: Math.min(Math.ceil((extent - off) / S) - 1, Math.floor((to - origin - off) / S)),
  };
}

/** Pattern drawn in device space, snapped to whole device pixels so lines stay crisp at any zoom. */
export function drawPattern(
  ctx: CanvasRenderingContext2D,
  page: Rect | null,
  style: PatternStyle,
  visible: Rect,
  zoom: number,
  color: string,
): void {
  const m = ctx.getTransform();
  const sx = m.a;
  const sy = m.d;
  const S = PAPER_SPACING[style];
  const ox = page ? page.x : 0;
  const oy = page ? page.y : 0;
  const x0 = page ? Math.max(page.x, visible.x) : visible.x;
  const y0 = page ? Math.max(page.y, visible.y) : visible.y;
  const x1 = page ? Math.min(page.x + page.w, visible.x + visible.w) : visible.x + visible.w;
  const y1 = page ? Math.min(page.y + page.h, visible.y + visible.h) : visible.y + visible.h;
  // Device-px bounds, rounded inwards so the pattern never bleeds over the anti-aliased page edge.
  const left = Math.ceil(x0 * sx + m.e);
  const right = Math.floor(x1 * sx + m.e);
  const top = Math.ceil(y0 * sy + m.f);
  const bottom = Math.floor(y1 * sy + m.f);
  if (right <= left || bottom <= top) return;

  const dpr = sx / zoom;
  // Grid and dots are centered on the page so the margins match; lined paper starts at the top.
  const centered = style !== 'lined' && page !== null;
  const offX = centered && page ? (page.w % S) / 2 : 0;
  const offY = centered && page ? (page.h % S) / 2 : 0;
  const firstOf = (off: number): number => (page ? (off > 1 ? 0 : 1) : -Infinity);
  const rowsSpan = span(oy, page ? page.h : Infinity, style === 'lined' && page ? LINED_FIRST_ROW : firstOf(offY), y0, y1, S, offY);
  const colsSpan = span(ox, page ? page.w : Infinity, firstOf(offX), x0, x1, S, offX);
  const devX = (k: number): number => (ox + offX + k * S) * sx + m.e;
  const devY = (k: number): number => (oy + offY + k * S) * sy + m.f;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = color;
  ctx.beginPath();
  if (style === 'dots') {
    const d = Math.max(1, Math.round(DOT_PX * dpr));
    for (let j = rowsSpan.lo; j <= rowsSpan.hi; j++) {
      const y = Math.round(devY(j) - d / 2);
      for (let i = colsSpan.lo; i <= colsSpan.hi; i++) ctx.rect(Math.round(devX(i) - d / 2), y, d, d);
    }
  } else {
    const lw = Math.max(1, Math.round(LINE_PX * dpr));
    for (let j = rowsSpan.lo; j <= rowsSpan.hi; j++) ctx.rect(left, Math.round(devY(j) - lw / 2), right - left, lw);
    if (style === 'grid') {
      for (let i = colsSpan.lo; i <= colsSpan.hi; i++) ctx.rect(Math.round(devX(i) - lw / 2), top, lw, bottom - top);
    }
  }
  ctx.fill();
}

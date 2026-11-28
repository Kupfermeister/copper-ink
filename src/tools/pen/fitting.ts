// Pen fit parameters: how closely the stored curve follows the drawn line, its knot grid, and the stored tip.
import { newId } from '../../core/doc.ts';
import { fitKnots, type Fit } from '../../core/ink/fit.ts';
import { computeStrokeBBox } from '../../core/ink/shape.ts';
import { inkWidth, type StrokeSpec } from '../../core/paint.ts';
import type { StrokeItem, Tip } from '../../core/types.ts';
import type { StrokeTuning } from '../../settings/types.ts';
import { ROUND } from '../../storage/codecShared.ts';

/** Fit tolerance never exceeds this share of the stroke width. */
export const FIT_WIDTH_FACTOR = 0.25;
/** The knot grid step is at most this share of the fit tolerance. */
export const GRID_SHARE = 0.75;
export const CORNER_TURN = (50 * Math.PI) / 180;
export const CORNER_W_PX = 3;
/** Same knobs when drawing zoomed out (zoom < 1). */
export const FIT_WIDTH_FACTOR_ZOOMED_OUT = 0.35;
export const CORNER_W_PX_ZOOMED_OUT = 7;
export const CORNER_TURN_ZOOMED_OUT = (70 * Math.PI) / 180;

/** Max stored-curve error (doc units) for a stroke drawn at `zoom`. Zoomed out there is no 0.02 floor. */
export function fitTolerance(width: number, zoom: number, t: StrokeTuning): number {
  return zoom < 1
    ? Math.min(t.fitTolPx / zoom, width * FIT_WIDTH_FACTOR_ZOOMED_OUT)
    : Math.max(0.02, Math.min(t.fitTolPx / zoom, width * FIT_WIDTH_FACTOR));
}

/** Knot grid exponent for a tolerance: the coarsest power-of-two grid within GRID_SHARE of it. */
export function gridPrec(tol: number): number {
  return Math.min(12, Math.max(0, Math.ceil(-Math.log2(Math.max(1e-6, tol * GRID_SHARE)))));
}

/** Tip rounded the way the file stores it, so a reloaded stroke renders identically. */
export function storedTip(tip: Tip | undefined): Tip {
  const e = tip ?? ROUND;
  return {
    shape: e.shape,
    angle: Math.round(e.angle * 10) / 10,
    thin: Math.round(e.thin * 16) / 16,
    follow: e.follow,
  };
}

/** A nib tip turned a quarter, when `turned` (angles stay in 0..180). */
export const turnedTip = (tip: Tip | undefined, turned: boolean | undefined): Tip | undefined =>
  tip && turned && tip.shape === 'nib' ? { ...tip, angle: (tip.angle + 90) % 180 } : tip;

/** A finished stroke as fitted for storage, plus what the debug panel wants to know about it. */
export function storeLine(
  xy: ArrayLike<number>,
  corners: Iterable<number>,
  spec: StrokeSpec,
  zoom: number,
  t: StrokeTuning,
): { item: StrokeItem; fit: Fit; tol: number } {
  const tol = fitTolerance(spec.width, zoom, t);
  const prec = gridPrec(tol);
  const fit = fitKnots(xy, xy.length / 2, corners, tol, 2 ** -prec);
  return {
    item: {
      kind: 'stroke',
      id: newId(),
      brush: spec.brush,
      color: spec.color,
      width: spec.width,
      knots: fit.knots,
      corners: fit.corners,
      prec,
      tip: spec.tip,
      bbox: computeStrokeBBox(fit.knots, fit.corners, inkWidth(spec.color, spec.width)),
    },
    fit,
    tol,
  };
}

import type { GestureAction, InkType, LassoMode, TipPreset } from '../../settings/types.ts';
import type { IconName } from '../../tools/kit/icons.ts';

/** How a tip lays its color down (the ballpoint also glows). */
export const INK_TYPES: [InkType, IconName, string][] = [
  ['normal', 'solid', 'Solid'],
  ['overlay', 'highlighter', 'Overlay'],
];
export const PEN_INK_TYPES: [InkType, IconName, string][] = [...INK_TYPES, ['glow', 'glow', 'Glow']];

export const GESTURES: [GestureAction, string][] = [
  ['undo', 'Undo'],
  ['redo', 'Redo'],
  ['eraser', 'Eraser'],
  ['eraserOnce', 'Eraser, 1 stroke'],
  ['lasso', 'Lasso'],
  ['none', 'Nothing'],
];

export const LASSO_MODES: [LassoMode, string, string, IconName][] = [
  ['touch', 'Touching', 'Selects every stroke the loop touches, even slightly.', 'lassoTouch'],
  ['threshold', 'Partly', 'Selects strokes that are partly inside the loop. Tap again to set how much.', 'lassoPartly'],
  ['contain', 'Inside', 'Selects only strokes completely inside the loop.', 'lassoInside'],
];

/** CSS variables that draw a tip preview (see .pn-tipdot): a ball, or a chisel as a rotated rectangle / line. */
/**
 * `range`: smallest and largest size among the tool's tips. The previews then spread over the whole box (on a log
 * scale), so every tip looks as big as it is next to the others, not just "above or below average".
 */
export function tipVars(t: TipPreset, max: number, box: number, range?: [number, number]): Record<string, string> {
  let k = Math.sqrt(t.size / max);
  if (range && range[1] > range[0] * 1.01) {
    const f = Math.log(t.size / range[0]) / Math.log(range[1] / range[0]);
    k = 0.18 + 0.82 * Math.max(0, Math.min(1, f));
  } else if (range) k = Math.max(0.35, k);
  const w = Math.max(3, Math.min(box, 4 + (box - 4) * k));
  if (t.shape === 'round') return { '--w': `${w}px`, '--h': `${w}px`, '--r': '0deg', '--br': '50%' };
  const h = Math.max(2, Math.min(w, (t.thin * w) / t.size));
  return { '--w': `${w}px`, '--h': `${h}px`, '--r': `${t.angle}deg`, '--br': `${Math.min(h / 2, 3)}px` };
}

import type { GestureAction, LassoMode, TipPreset } from '../../settings/types.ts';

/** How a color paints: solid, or as an overlay. */
export type ColorType = 'normal' | 'overlay';

export const COLOR_TYPES: [ColorType, string][] = [
  ['normal', 'Solid'],
  ['overlay', 'Overlay'],
];

export const GESTURES: [GestureAction, string][] = [
  ['undo', 'Undo'],
  ['redo', 'Redo'],
  ['eraser', 'Eraser'],
  ['eraserOnce', 'Eraser, 1 stroke'],
  ['lasso', 'Lasso'],
  ['none', 'Nothing'],
];

export const LASSO_MODES: [LassoMode, string, string][] = [
  ['touch', 'Touching', 'Selects every stroke the loop touches, even slightly.'],
  ['threshold', 'Partly', 'Selects strokes that are partly inside the loop. Tap again to set how much.'],
  ['contain', 'Inside', 'Selects only strokes completely inside the loop.'],
];

/** CSS variables that draw a tip preview (see .pn-tipdot): a ball, or a chisel as a rotated rectangle / line. */
export function tipVars(t: TipPreset, max: number, box: number): Record<string, string> {
  const w = Math.max(3, Math.min(box, 4 + (box - 4) * Math.sqrt(t.size / max)));
  if (t.shape === 'round') return { '--w': `${w}px`, '--h': `${w}px`, '--r': '0deg', '--br': '50%' };
  const h = Math.max(2, Math.min(w, (t.thin * w) / t.size));
  return { '--w': `${w}px`, '--h': `${h}px`, '--r': `${t.angle}deg`, '--br': `${Math.min(h / 2, 3)}px` };
}

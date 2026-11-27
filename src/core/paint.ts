import type { BrushKind, InkLayer, Paint, Tip } from './types.ts';

/* Paint strings: "#rrggbb[aa][/normal|multiply|add|overlay]". The suffix picks the ink layer. */

/** Which ink layer a stroke lives on. Ink is always opaque; the layers blend with what is below them. */
export type Blend = InkLayer;
export const BLEND_ORDER: readonly Blend[] = ['normal', 'multiply', 'add'];
/**
 * Opacity of the whole multiply and add (marker) layers. They blend truly: multiply never brightens (white is
 * invisible), add never darkens (black is invisible).
 */
export const MARKER_ALPHA = 0.6;

// Files written by earlier versions may carry an alpha byte ("#rrggbbaa"); it is ignored.
export const PAINT_RE = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?(?:\/(normal|multiply|add|overlay))?$/;
export const paints = new Map<string, Paint>();

export function parsePaint(color: string): Paint {
  let p = paints.get(color);
  if (!p) {
    const m = PAINT_RE.exec(color.toLowerCase());
    // "overlay" is drawn on the multiply layer; the flag lets the theme resolve its color.
    p = m
      ? m[2] === 'overlay'
        ? { hex: `#${m[1]}`, blend: 'multiply', overlay: true }
        : { hex: `#${m[1]}`, blend: (m[2] as Blend | undefined) ?? 'normal' }
      : { hex: color, blend: 'normal' };
    paints.set(color, p);
  }
  return p;
}

export function formatPaint(p: Paint): string {
  return `${p.hex.toLowerCase()}${p.overlay ? '/overlay' : p.blend === 'normal' ? '' : `/${p.blend}`}`;
}

export const blendOf = (color: string): Blend => parsePaint(color).blend;

/** The parts of a stroke that decide how it is painted. */
export interface StrokeSpec {
  brush: BrushKind;
  color: string;
  width: number;
  tip?: Tip;
}

export const isNib = (spec: StrokeSpec): boolean => spec.brush !== 'fill' && spec.tip?.shape === 'nib';

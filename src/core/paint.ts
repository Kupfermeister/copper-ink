import { hexToHsv, hsvToHex, mixHex } from './color.ts';
import type { BrushKind, InkLayer, Paint, Tip } from './types.ts';

/* Paint strings: "#rrggbb[aa][/normal|multiply|add|overlay|glow|glowmul|glowadd]". The suffix picks the ink layer.
   Glow colors (pen presets only): "#core+#ring"; the pen stores them as three plain strokes (glowSpecs). */

/** Which ink layer a stroke lives on. Ink is always opaque; the layers blend with what is below them. */
export type Blend = InkLayer;
/** Bottom to top: the glow pen's haze and ring under all normal ink, the markers above it. */
export const BLEND_ORDER: readonly Blend[] = ['glowmul', 'glowadd', 'glow', 'normal', 'multiply', 'add'];
/**
 * Opacity of the whole multiply and add (marker) layers. They blend truly: multiply never brightens (white is
 * invisible), add never darkens (black is invisible).
 */
export const MARKER_ALPHA = 0.6;

/** How a whole layer goes onto what is below it: null = drawn straight, else at MARKER_ALPHA with this operation. */
export function layerComposite(l: Blend): 'multiply' | 'lighter' | null {
  return l === 'multiply' || l === 'glowmul' ? 'multiply' : l === 'add' || l === 'glowadd' ? 'lighter' : null;
}

// Files written by earlier versions may carry an alpha byte ("#rrggbbaa"); it is ignored.
export const PAINT_RE = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?(?:\/(normal|multiply|add|overlay|glow|glowmul|glowadd))?$/;
/** A glow color: core and ring. */
export const GLOW_RE = /^(#[0-9a-f]{6})\+(#[0-9a-f]{6})$/;
export const paints = new Map<string, Paint>();

export function parsePaint(color: string): Paint {
  let p = paints.get(color);
  if (!p) {
    const lower = color.toLowerCase();
    const m = PAINT_RE.exec(lower);
    const g = m ? null : GLOW_RE.exec(lower);
    // "overlay" is drawn on the multiply layer; the flag lets the theme resolve its color.
    p = m
      ? m[2] === 'overlay'
        ? { hex: `#${m[1]}`, blend: 'multiply', overlay: true }
        : { hex: `#${m[1]}`, blend: (m[2] as Blend | undefined) ?? 'normal' }
      : g
        ? { hex: g[1], blend: 'normal', ring: g[2] }
        : { hex: color, blend: 'normal' };
    paints.set(color, p);
  }
  return p;
}

export function formatPaint(p: Paint): string {
  if (p.ring) return `${p.hex.toLowerCase()}+${p.ring.toLowerCase()}`;
  return `${p.hex.toLowerCase()}${p.overlay ? '/overlay' : p.blend === 'normal' ? '' : `/${p.blend}`}`;
}

export const blendOf = (color: string): Blend => parsePaint(color).blend;

/** Highlighter-like ink (the multiply and add layers). */
export const isMarkerLayer = (l: Blend): boolean => l === 'multiply' || l === 'add';

/** The glow pen's layers below normal ink. */
export const isGlowLayer = (l: Blend): boolean => l === 'glow' || l === 'glowmul' || l === 'glowadd';

/**
 * The haze under a glow ring, with its layer: on light paper lighter than the ring and multiplied, on dark paper
 * darker than the ring and added. Either way it reads as a soft see-through glow.
 */
export function glowHaze(ring: string, darkPaper: boolean): string {
  const hex = parsePaint(ring).hex;
  if (!darkPaper) return `${mixHex(hex, '#ffffff', 0.5)}/glowmul`;
  const hsv = hexToHsv(hex);
  return `${hsv ? hsvToHex({ ...hsv, v: hsv.v * 0.55 }) : hex}/glowadd`;
}

/** The parts of a stroke that decide how it is painted. */
export interface StrokeSpec {
  brush: BrushKind;
  color: string;
  width: number;
  tip?: Tip;
}

export const isNib = (spec: StrokeSpec): boolean => spec.brush !== 'fill' && spec.tip?.shape === 'nib';

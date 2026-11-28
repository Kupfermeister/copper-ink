import { expandHex } from './color.ts';
import type { BrushKind, InkLayer, Paint, Tip } from './types.ts';

/* Paint strings: "#rrggbb[aa][/normal|multiply|add|overlay|glow|glowmul|glowadd]". The suffix picks the ink layer.
   Palette colors are short "#rgb"; the tip's ink type (solid, overlay, glow) turns them into a paint (inkPaint).
   A glow stroke is ONE stroke "#core+#ring[/glowadd]": drawn three times, the core on the normal layer, the ring
   GLOW_RING times as wide on the glow layer and the haze GLOW_HAZE times as wide on a marker layer below that. The haze
   fades from opaque at the line to clear at its edge (HAZE_STEPS nested lines). */

/** Which ink layer a stroke lives on. Ink is always opaque; the layers blend with what is below them. */
export type Blend = InkLayer;
/** How a tip lays its color down: covering, see-through like a marker, or glowing. */
export type InkType = 'normal' | 'overlay' | 'glow';
/** Bottom to top: the glow haze and ring under all normal ink, the markers above it. */
export const BLEND_ORDER: readonly Blend[] = ['glowmul', 'glowadd', 'glow', 'normal', 'multiply', 'add'];
/**
 * Opacity of the whole multiply and add (marker) layers. They blend truly: multiply never brightens (white is
 * invisible), add never darkens (black is invisible).
 */
export const MARKER_ALPHA = 0.6;
/** A glow stroke's ring and haze, as multiples of its width. */
export const GLOW_RING = 3;
export const GLOW_HAZE = 8;
/** The haze is HAZE_STEPS lines, each narrower and laid over the last at HAZE_ALPHA: denser toward the middle. */
export const HAZE_STEPS = 6;
export const HAZE_ALPHA = 0.32;

/** Is this one of a glow stroke's haze layers? */
export const isHazeLayer = (l: InkLayer): boolean => l === 'glowmul' || l === 'glowadd';

/** How a whole layer goes onto what is below it: null = drawn straight, else at MARKER_ALPHA with this operation. */
export function layerComposite(l: Blend): 'multiply' | 'lighter' | null {
  return l === 'multiply' || l === 'glowmul' ? 'multiply' : l === 'add' || l === 'glowadd' ? 'lighter' : null;
}

// Files written by earlier versions may carry an alpha byte ("#rrggbbaa"); it is ignored.
export const PAINT_RE = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?(?:\/(normal|multiply|add|overlay|glow|glowmul|glowadd))?$/;
/** A glow paint: core, ring and (dark paper) the haze layer. */
export const GLOW_RE = /^(#[0-9a-f]{6})\+(#[0-9a-f]{6})(?:\/(glowmul|glowadd))?$/;
export const paints = new Map<string, Paint>();

/** "#rgb" anywhere in a paint string becomes "#rrggbb". */
const expandAll = (s: string): string =>
  s.replace(/#([0-9a-f]{3})(?![0-9a-f])/g, (h) => expandHex(h) ?? h);

export function parsePaint(color: string): Paint {
  let p = paints.get(color);
  if (!p) {
    const lower = expandAll(color.toLowerCase());
    const m = PAINT_RE.exec(lower);
    const g = m ? null : GLOW_RE.exec(lower);
    // "overlay" is drawn on the multiply layer; the flag lets the theme resolve its color.
    p = m
      ? m[2] === 'overlay'
        ? { hex: `#${m[1]}`, blend: 'multiply', overlay: true }
        : { hex: `#${m[1]}`, blend: (m[2] as Blend | undefined) ?? 'normal' }
      : g
        ? { hex: g[1], blend: 'normal', ring: g[2], haze: g[3] === 'glowadd' ? 'glowadd' : 'glowmul' }
        : { hex: color, blend: 'normal' };
    paints.set(color, p);
  }
  return p;
}

export function formatPaint(p: Paint): string {
  if (p.ring) return `${p.hex.toLowerCase()}+${p.ring.toLowerCase()}${p.haze === 'glowadd' ? '/glowadd' : ''}`;
  return `${p.hex.toLowerCase()}${p.overlay ? '/overlay' : p.blend === 'normal' ? '' : `/${p.blend}`}`;
}

/** A palette color drawn with a tip's ink type: the paint string before the page theme resolves it. */
export function inkPaint(color: string, ink: InkType | undefined, core = '#fff'): string {
  const hex = expandHex(color) ?? parsePaint(color).hex;
  if (ink === 'overlay') return `${hex}/overlay`;
  if (ink === 'glow') return `${expandHex(core) ?? '#ffffff'}+${hex}`;
  return hex;
}

/** The layer a stroke is listed under (a glow stroke: its core's). */
export const blendOf = (color: string): Blend => parsePaint(color).blend;

/** Every layer a stroke paints into, bottom to top. */
export function inkLayers(color: string): readonly Blend[] {
  const p = parsePaint(color);
  return p.ring ? [p.haze ?? 'glowmul', 'glow', 'normal'] : [p.blend];
}

export const isGlowPaint = (color: string): boolean => !!parsePaint(color).ring;

/** The color and line width a stroke paints into one of its layers. */
export function layerStyle(color: string, width: number, layer: Blend): { hex: string; width: number } {
  const p = parsePaint(color);
  if (!p.ring || layer === 'normal') return { hex: p.hex, width };
  return { hex: p.ring, width: width * (layer === 'glow' ? GLOW_RING : GLOW_HAZE) };
}

/** The widest line a stroke paints (its bounds and redraw area follow it). */
export const inkWidth = (color: string, width: number): number => (isGlowPaint(color) ? width * GLOW_HAZE : width);

/** Highlighter-like ink (the multiply and add layers). */
export const isMarkerLayer = (l: Blend): boolean => l === 'multiply' || l === 'add';

/** The glow layers below normal ink. */
export const isGlowLayer = (l: Blend): boolean => l === 'glow' || l === 'glowmul' || l === 'glowadd';

/** The parts of a stroke that decide how it is painted. */
export interface StrokeSpec {
  brush: BrushKind;
  color: string;
  width: number;
  tip?: Tip;
}

export const isNib = (spec: StrokeSpec): boolean => spec.brush !== 'fill' && spec.tip?.shape === 'nib';

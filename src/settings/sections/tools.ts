// Section "Tools": per-tool state (tools.*) and the palette presets (presets.*).
// Lives in settings (rank 0) because settings may not import tools (rank 3).
import type { InkType } from '../types.ts';

/** Pen tip geometry. Round = circle of the tool size. Nib = rectangle size × thin at `angle`, optionally turning with the stroke. */
export interface ToolTip {
  shape: 'round' | 'nib';
  /** Degrees. */
  angle: number;
  /** Nib short side, doc units. */
  thin: number;
  follow: boolean;
  /** How the color goes down (absent = solid). */
  ink?: InkType;
  /** Glow tips: the core color (short "#rgb"); the palette color is the ring. */
  core?: string;
}

export interface ToolSettings {
  color: string;
  /** pens: width in doc units. eraser: radius in screen px. */
  size: number;
  tip?: ToolTip;
  /** Eraser: whole strokes, or cut exactly at the eraser edge. */
  eraseMode?: 'object' | 'precise';
  /** Eraser: erases highlighter ink only. */
  eraseMarkers?: boolean;
  /** Precise eraser: leftover pieces at most this long (screen px) are erased too. */
  eraseCrumbs?: number;
  /** Precise eraser: points per turn of the outline a fill gets round the eraser (higher = rounder). */
  eraseFillSteps?: number;
  /** The former glow pen's core color (v21); v22 folds the glow pen into the ballpoint's glow colors. */
  inner?: string;
}

/** A tip profile. Ball: a circle of `size`. Chisel (nib): a line `size` wide and `thin` thick, turned by `angle` degrees. */
export interface TipPreset {
  shape: 'round' | 'nib';
  size: number;
  thin: number;
  angle: number;
  /** Pen tips: how the color goes down (absent = solid). */
  ink?: InkType;
  /** Glow tips: the core color (short "#rgb"). */
  core?: string;
  /** Eraser tips only: whole strokes, or cut exactly at the eraser edge. */
  erase?: 'object' | 'precise';
  /** Eraser tips only: erase highlighter ink only. */
  markers?: boolean;
  /** Precise eraser tips: leftover pieces at most this long (screen px) are erased too. */
  crumbs?: number;
  /** Precise eraser tips: points per turn of a cut fill's new outline. */
  fillSteps?: number;
}

export interface ToolPresets {
  colors: string[];
  tips: TipPreset[];
}

export const ball = (size: number): TipPreset => ({ shape: 'round', size, thin: size, angle: 0 });
export const eraserTip = (size: number, erase: 'object' | 'precise'): TipPreset => ({ ...ball(size), erase });
export const chisel = (size: number, thin: number, angle: number): TipPreset => ({ shape: 'nib', size, thin, angle });
/** A tip laying its color down as an overlay (marker) or a glow. */
export const overlayTip = (t: TipPreset): TipPreset => ({ ...t, ink: 'overlay' });
export const glowTip = (size: number, core = '#fff'): TipPreset => ({ ...ball(size), ink: 'glow', core });

/* Palette colors are short "#rgb" (v23). The first ballpoint color "#000" follows the page (black / white). */

/** Default tools.* (key order is the saved data.json order). */
export const DEFAULT_TOOLS: Record<string, ToolSettings> = {
  pen: { color: '#000', size: 2, tip: { shape: 'round', angle: 0, thin: 2, follow: false } },
  feather: { color: '#000', size: 4.5, tip: { shape: 'nib', angle: 145, thin: 0.8, follow: false } },
  highlighter: {
    color: '#eb0',
    size: 18,
    tip: { shape: 'nib', angle: 105, thin: 5, follow: false, ink: 'overlay' },
  },
  fill: { color: '#26e', size: 2 },
  eraser: { color: '#000', size: 18, eraseMode: 'object' },
  lasso: { color: '#000', size: 1 },
  objects: { color: '#000', size: 18 },
  // v21, appended to keep the saved key order. The glow pen itself is gone since v22 (glow is a ballpoint tip).
  glow: { color: '#85f', size: 2, inner: '#f4d', tip: { shape: 'round', angle: 0, thin: 2, follow: false } },
};

/** Default presets.* (key order is the saved data.json order; the v4 migration loops over these keys). */
export const DEFAULT_PRESETS: Record<string, ToolPresets> = {
  // v21: the former feather's chisel is a ballpoint tip. v23: glow is a tip, not a color.
  pen: {
    colors: ['#000', '#d22', '#26d', '#2a4', '#85f'],
    tips: [ball(2), chisel(4.5, 0.8, 145), glowTip(2)],
  },
  feather: { colors: ['#000'], tips: [chisel(4.5, 0.8, 145)] },
  highlighter: {
    colors: ['#f73', '#eb0', '#6d4', '#3bf'],
    tips: [overlayTip(chisel(18, 5, 105))],
  },
  fill: { colors: ['#26e'], tips: [ball(2)] },
  eraser: { colors: [], tips: [eraserTip(18, 'object')] },
  lasso: { colors: ['#000'], tips: [] },
  objects: { colors: ['#000'], tips: [] },
  glow: { colors: ['#85f', '#e49', '#2de', '#f90'], tips: [ball(1.2), ball(2), ball(3.5)] },
};

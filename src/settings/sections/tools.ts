// Section "Tools": per-tool state (tools.*) and the palette presets (presets.*).
// Lives in settings (rank 0) because settings may not import tools (rank 3).

/** Pen tip geometry. Round = circle of the tool size. Nib = rectangle size × thin at `angle`, optionally turning with the stroke. */
export interface ToolTip {
  shape: 'round' | 'nib';
  /** Degrees. */
  angle: number;
  /** Nib short side, doc units. */
  thin: number;
  follow: boolean;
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
  /** The former glow pen's core color (v21); v22 folds the glow pen into the ballpoint's glow colors. */
  inner?: string;
}

/** A tip profile. Ball: a circle of `size`. Chisel (nib): a line `size` wide and `thin` thick, turned by `angle` degrees. */
export interface TipPreset {
  shape: 'round' | 'nib';
  size: number;
  thin: number;
  angle: number;
  /** Eraser tips only: whole strokes, or cut exactly at the eraser edge. */
  erase?: 'object' | 'precise';
  /** Eraser tips only: erase highlighter ink only. */
  markers?: boolean;
}

export interface ToolPresets {
  colors: string[];
  tips: TipPreset[];
}

export const ball = (size: number): TipPreset => ({ shape: 'round', size, thin: size, angle: 0 });
export const eraserTip = (size: number, erase: 'object' | 'precise'): TipPreset => ({ ...ball(size), erase });
export const chisel = (size: number, thin: number, angle: number): TipPreset => ({ shape: 'nib', size, thin, angle });

/** Default tools.* (key order is the saved data.json order). */
export const DEFAULT_TOOLS: Record<string, ToolSettings> = {
  pen: { color: '#111111', size: 2, tip: { shape: 'round', angle: 0, thin: 2, follow: false } },
  feather: { color: '#111111', size: 4.5, tip: { shape: 'nib', angle: 145, thin: 0.8, follow: false } },
  highlighter: {
    color: '#ffdd00/overlay',
    size: 18,
    tip: { shape: 'nib', angle: 105, thin: 5, follow: false },
  },
  fill: { color: '#2563eb', size: 2 },
  eraser: { color: '#000000', size: 18, eraseMode: 'object' },
  lasso: { color: '#111111', size: 1 },
  objects: { color: '#111111', size: 18 },
  // v21, appended to keep the saved key order. The glow pen itself is gone since v22 (its colors moved to the pen).
  glow: { color: '#8b5cf6', size: 2, inner: '#ff4fd8', tip: { shape: 'round', angle: 0, thin: 2, follow: false } },
};

/** Default presets.* (key order is the saved data.json order; the v4 migration loops over these keys). */
export const DEFAULT_PRESETS: Record<string, ToolPresets> = {
  // v21: the former feather's chisel is a ballpoint tip. v22: glow colors ("#core+#ring") replace the glow pen.
  pen: { colors: ['#111111', '#ffffff+#8b5cf6', '#ffffff+#ec4899'], tips: [ball(2), chisel(4.5, 0.8, 145)] },
  feather: { colors: ['#111111'], tips: [chisel(4.5, 0.8, 145)] },
  highlighter: {
    colors: ['#ff7733/overlay', '#ffdd00/overlay', '#66dd44/overlay', '#33bbff/overlay'],
    tips: [chisel(18, 5, 105)],
  },
  fill: { colors: ['#2563eb'], tips: [ball(2)] },
  eraser: { colors: [], tips: [eraserTip(18, 'object')] },
  lasso: { colors: ['#111111'], tips: [] },
  objects: { colors: ['#111111'], tips: [] },
  glow: { colors: ['#8b5cf6', '#ec4899', '#22d3ee', '#f59e0b'], tips: [ball(1.2), ball(2), ball(3.5)] },
};

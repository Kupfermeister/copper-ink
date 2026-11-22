// Section "Ink": stroke tuning, additive darkening, lasso selection.
// None of these keys has a field in the Obsidian settings tab; they are tuned from the debug panel
// (stroke, additiveDark) and the lasso toolbar chips (lasso), so this section has no field descriptors.

/** The stroke knobs still being tried out in the debug panel (they get hardcoded once settled). Screen px at the zoom drawn at. */
export interface StrokeTuning {
  /** The live line gets a new point once the pen is this far from the last one (fewer points = less pen jitter = even width). */
  minDistPx: number;
  /** The stored curve may differ from the drawn line by at most this much. */
  fitTolPx: number;
}

export const DEFAULT_STROKE: StrokeTuning = { minDistPx: 1.2, fitTolPx: 0.25 };

/** Additive ink first darkens what is below it by this much, as if on subtly dark paper, so it shows on white. */
export const DEFAULT_ADDITIVE_DARK = 0.2;

export type LassoMode = 'touch' | 'contain' | 'threshold';

/** What the lasso selects: everything it touches, only what is fully inside, or what is at least `threshold` inside. */
export interface LassoSettings {
  mode: LassoMode;
  threshold: number;
}

export const DEFAULT_LASSO: LassoSettings = { mode: 'threshold', threshold: 0.5 };

/** The settings keys this section owns. */
export interface InkSettings {
  stroke: StrokeTuning;
  additiveDark: number;
  lasso: LassoSettings;
}

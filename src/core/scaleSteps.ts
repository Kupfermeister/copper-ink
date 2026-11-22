/** Scale steps that grow with the scale: fine near small values, coarse further out (shown as percent). */
export const SCALE_STEPS: readonly number[] = [0.1, 0.2, 0.3, 0.4, 0.5, 0.7, 1, 1.5, 2, 3, 4, 6, 8];

/** The next step above (dir > 0) or below (otherwise) `v`. */
export function stepScale(v: number, dir: number): number {
  if (dir > 0) return SCALE_STEPS.find((s) => s > v * (1 + 0.001)) ?? SCALE_STEPS[SCALE_STEPS.length - 1];
  for (let i = SCALE_STEPS.length - 1; i >= 0; i--) if (SCALE_STEPS[i] < v / (1 + 0.001)) return SCALE_STEPS[i];
  return SCALE_STEPS[0];
}

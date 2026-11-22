import type { BrushKind, Tip } from '../core/types.ts';

export const BRUSHES: readonly BrushKind[] = ['pen', 'highlighter', 'fill'];
export const ROUND: Tip = { shape: 'round', angle: 0, thin: 0, follow: false };
/** Largest |grid coordinate|: keeps every residual a safe integer. */
export const MAX_Q = 2 ** 48;
export const MAX_PREC = 12;
/** Contexts for residuals: bit length of the previous step (0..BUCKETS-1); the last one is "first step". */
export const BUCKETS = 24;

export class InkCodecError extends Error {}

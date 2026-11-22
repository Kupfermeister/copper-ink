/** A cached tile level is kept while the ideal level's scale ratio stays above this. */
export const KEEP_LEVEL_RATIO = Math.SQRT1_2;
/** Upper bound on the number of tile cells a coverage check will scan. */
export const MAX_COVER_CELLS = 1024;
/** Bias that makes negative column/row indices non-negative before packing. */
export const KEY_OFFSET = 2 ** 20;

/**
 * Packs (level, col, row) into one exact float64 integer: level in the high
 * bits (offset by 64), then row and col in 21-bit fields.
 */
export function tileKey(level: number, col: number, row: number): number {
  return (level + 64) * 2 ** 42 + (row + KEY_OFFSET) * 2 ** 21 + (col + KEY_OFFSET);
}

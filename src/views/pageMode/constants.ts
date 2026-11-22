import type { PaperStyle } from '../../core/types.ts';

export const PAPER_CHOICES: [PaperStyle, string][] = [
  ['blank', 'Blank'],
  ['lined', 'Lined'],
  ['grid', 'Grid'],
  ['dots', 'Dots'],
];
/** Zooming back in this far past the entry zoom leaves page mode (so it does not flicker at the threshold). */
export const EXIT_MARGIN = 1.12;
/** Screen px of pointer travel that make a press a drag. */
export const PAGE_DRAG_SLOP = 6;
export const PAGE_DOUBLE_TAP_MS = 320;
/** A tap this close (screen px) to the space between two pages inserts between them. */
export const GAP_TOLERANCE = 22;
export const EXPORT_WIDTH = 1588;
/** Imported images are kept at most this big while being worked on; final pages at this many px per page unit. */
export const IMPORT_MAX_SIDE = 4e3;
export const IMPORT_PX = 2;
export const PAGE_ACCENT = '59, 130, 246';

import { EDGE_BOTTOM, PALM_AFTER_RADIUS, PALM_AUTO_PX, PALM_RADIUS, PEN_HOVER_MS } from '../core/constants.ts';
import type { Point } from '../core/types.ts';

export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y),
  /** palmSizePx at or above this disables size-based palm rejection. */
  PALM_SIZE_OFF_PX = 120;

/** Contact size above which a touch counts as a palm; 0 (or less) means "auto". */
export function palmThreshold(palmSizePx: number): number {
  return palmSizePx >= PALM_SIZE_OFF_PX ? Infinity : palmSizePx > 0 ? palmSizePx : PALM_AUTO_PX;
}

export function isPalmSize(size: number, sizeReliable: boolean, palmSizePx: number): boolean {
  return sizeReliable && size > palmThreshold(palmSizePx);
}

export type TouchAction = 'accept' | 'hold' | 'ignore';
export type TouchReason = 'pen' | 'size' | 'homebar' | 'afterPen' | 'palmNear' | 'hover';

export interface TouchVerdict {
  action: TouchAction;
  why: TouchReason | null;
}

/** Shared verdict object (identity is reused, as in the bundle). */
export const ACCEPT: TouchVerdict = { action: 'accept', why: null };

export interface TimedPos {
  t: number;
  pos: Point;
}

export interface TouchContext {
  penActive: boolean;
  size: number;
  sizeReliable: boolean;
  palmSizePx: number;
  /** Number of touches already live (accepted). */
  live: number;
  client: Point;
  winH: number;
  t: number;
  penUp: TimedPos | null | undefined;
  palmRejectionMs: number;
  /** Number of touches currently held as palms. */
  palms: number;
  hover: TimedPos | null | undefined;
  /** After the pen lifts, hold a lone touch anywhere on screen, not only near where the pen lifted. */
  anywhere?: boolean;
}

export function classifyTouch(c: TouchContext): TouchVerdict {
  if (c.penActive) return { action: 'ignore', why: 'pen' };
  const palm = isPalmSize(c.size, c.sizeReliable, c.palmSizePx);
  return c.live >= 2 && palm
    ? { action: 'ignore', why: 'size' }
    : c.client.y > c.winH - EDGE_BOTTOM
      ? { action: 'hold', why: 'homebar' }
      : c.live > 0
        ? ACCEPT
        : palm
          ? { action: 'ignore', why: 'size' }
          : c.penUp && c.t - c.penUp.t < c.palmRejectionMs && (c.anywhere || distance(c.client, c.penUp.pos) < PALM_AFTER_RADIUS)
            ? { action: 'hold', why: 'afterPen' }
            : c.palms > 0
              ? { action: 'hold', why: 'palmNear' }
              : c.hover && c.t - c.hover.t < PEN_HOVER_MS && distance(c.client, c.hover.pos) < PALM_RADIUS
                ? { action: 'hold', why: 'hover' }
                : ACCEPT;
}

/** Decides a touch held in the home-bar strip from its movement (dx, dy) so far. */
export function homebarVerdict(dx: number, dy: number): 'wait' | 'reject' | 'accept' {
  return Math.hypot(dx, dy) <= 4 ? 'wait' : dy < 0 && -dy > Math.abs(dx) ? 'reject' : 'accept';
}

export function contactSize(e: { width?: number; height?: number }): number {
  const s = Math.max(e.width || 0, e.height || 0);
  return s > 1 ? s : 0;
}

/** Contact sizes are trusted only once the device has reported two distinct values. */
export class SizeReliability {
  seen: number[];
  constructor() {
    this.seen = [];
  }
  add(size: number): void {
    if (size <= 1 || this.seen.length >= 2) return;
    const r = Math.round(size);
    if (!this.seen.includes(r)) this.seen.push(r);
  }
  get reliable(): boolean {
    return this.seen.length >= 2;
  }
}

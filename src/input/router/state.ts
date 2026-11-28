// Shared state of createInputRouter: one RouterState (every reassigned closure variable) inside one
// RouterCtx (the immutable parts), handed to every router/* helper.
import type { Debug, Point, ViewState } from '../../core/types.ts';
import type { Settings } from '../../settings/types.ts';
import type { InputPoint, PointerInfo, PointerKind, Renderer, Tool, Viewport } from '../../tools/tool.ts';
import type { Clock } from '../clock.ts';
import type { SizeReliability, TimedPos, TouchReason } from '../palm.ts';
import type { PinchTracker } from '../pinch.ts';
import type { VelocityTracker } from '../velocity.ts';

/** Stroke points kept for long-press takeover / duplicate filtering. */
export const HIST = 8;
/** Delay before live touch pointers are reconciled with the TouchEvent touch count. */
export const GHOST_CHECK_MS = 120;
export const PALM_PARTNER_MIN_MS = 200;
export const PALM_PARTNER_MAX_MS = 600;
/** A held home-bar touch closer than this to where it landed keeps waiting while its partner pans. */
export const HOMEBAR_PARTNER_MOVE = 30;
export const PALM_PARTNER_MAX_DIST = 400;
/** Multi-finger taps (and taps of held touches) fire after this delay (cancelled by a pen down meanwhile). */
export const TAP_DEFER_MS = 60;
/** palmUndoDrag: a pan still under way is undone by a pen down if it began this recently. */
export const UNDO_DRAG_ACTIVE_MS = 3e3;
/** palmUndoDrag: a pan that already ended is undone by a pen down this soon after. */
export const UNDO_DRAG_ENDED_MS = 400;
export const ROLLBACK_ACTIVE_PAN_MS = 1e3;
export const ROLLBACK_ZOOM_TOL = 0.1;
export const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

export interface RouterPlatform {
  isPhone: boolean;
}

export type TapFn = (fingers: 1 | 2 | 3, screenPts: Point[]) => void;
export type LongPressFn = (world: Point) => Tool | null;
export type FingerCaptureFn = (screen: Point) => Tool | null;

export interface StrokeRec {
  id: number;
  kind: PointerKind;
  tool: Tool;
  info: PointerInfo;
  start: Point;
  cur: Point;
  moved: number;
  t0: number;
  timer: number;
}

export type TouchState = 'ignored' | 'palm' | 'held' | 'live' | 'stroke';

export interface TouchRec {
  id: number;
  down: Point;
  cur: Point;
  clientDown: Point;
  base: Point;
  t0: number;
  tLast: number;
  size: number;
  state: TouchState;
  why: TouchReason | 'stroke' | null;
  rep: boolean;
  partner0: Point | null;
}

export type GestureMode = 'idle' | 'pending' | 'pan' | 'pinch';

export interface Gesture {
  t0: number;
  startView: ViewState;
  panT0: number;
  panDist: number;
  pinched: boolean;
  tEnd: number;
  lastC: Point | null;
}

export interface TapTrack {
  t0: number;
  maxN: number;
  valid: boolean;
  pts: Point[];
}

export interface RecentTouchSize {
  x: number;
  y: number;
  t: number;
  size: number;
}

export interface RouterState {
  tool: Tool | null;
  eraserTool: Tool | null;
  /** The lasso: one finger may draw its loop or drag its selection. */
  lassoTool: Tool | null;
  fingerCapture: FingerCaptureFn | null;
  rect: DOMRect;
  stroke: StrokeRec | null;
  hist: InputPoint[];
  lastPenT: number;
  penDownT: number;
  ghostCount: number;
  ghostTimer: number;
  tapTimer: number;
  lastRawT: number;
  penUp: TimedPos | null;
  hover: TimedPos | null;
  mode: GestureMode;
  gesture: Gesture | null;
  lastGesture: Gesture | null;
  tap: TapTrack | null;
  baseC: Point;
  baseSpread: number;
  interacting: boolean;
  inertiaRaf: number;
  vx: number;
  vy: number;
  inertiaT: number;
  wheelTimer: number;
  gestureScale: number;
  pinchRaf: number;
  pinchDirty: boolean;
  /** The pen has been used in this editor (palmTwoFingerScroll applies from then on). */
  penSeen: boolean;
}

export function createRouterState(rect: DOMRect): RouterState {
  return {
    tool: null,
    eraserTool: null,
    lassoTool: null,
    fingerCapture: null,
    rect,
    stroke: null,
    hist: [],
    lastPenT: 0,
    penDownT: -1 / 0,
    ghostCount: -1,
    ghostTimer: 0,
    tapTimer: 0,
    lastRawT: 0,
    penUp: null,
    hover: null,
    mode: 'idle',
    gesture: null,
    lastGesture: null,
    tap: null,
    baseC: { x: 0, y: 0 },
    baseSpread: 0,
    interacting: false,
    inertiaRaf: 0,
    vx: 0,
    vy: 0,
    inertiaT: 0,
    wheelTimer: 0,
    gestureScale: 1,
    pinchRaf: 0,
    pinchDirty: false,
    penSeen: false,
  };
}

export interface RouterCtx {
  surface: HTMLElement;
  vp: Viewport;
  renderer: Renderer;
  settings: () => Settings;
  platform: RouterPlatform;
  debug: Debug;
  clock: Clock;
  winH: () => number;
  tapFns: TapFn[];
  /**
   * A finger tap that a tool took (the lasso, media): asked first whether it completes a double tap. True = it did
   * (the gesture ran), and the tool lets go of the tap.
   */
  tapFirst: ((at: Point) => boolean) | null;
  longFns: LongPressFn[];
  touches: Map<number, TouchRec>;
  sizes: SizeReliability;
  pinch: PinchTracker;
  vel: VelocityTracker;
  /** Reused result buffers of liveTouches / livePoints. */
  liveBuf: TouchRec[];
  livePtsBuf: Point[];
  /** Recent TouchEvent contact sizes, for pointer events that report none. */
  recentSizes: RecentTouchSize[];
  st: RouterState;
}

export const kindOf = (e: PointerEvent): PointerKind =>
  e.pointerType === 'pen' ? 'pen' : e.pointerType === 'touch' ? 'touch' : 'mouse';

export const screenOf = (c: RouterCtx, e: { clientX: number; clientY: number }): Point => ({
  x: e.clientX - c.st.rect.left,
  y: e.clientY - c.st.rect.top,
});

export function liveTouches(c: RouterCtx): TouchRec[] {
  const out = c.liveBuf;
  out.length = 0;
  for (const t of c.touches.values()) {
    if (t.state === 'live') out.push(t);
  }
  return out;
}

export function livePoints(c: RouterCtx): Point[] {
  const live = liveTouches(c);
  const out = c.livePtsBuf;
  out.length = live.length;
  for (let i = 0; i < live.length; i++) out[i] = live[i].cur;
  return out;
}

/** Touches that count as palms (size palms and touches rejected while the pen was down). */
export function palmCount(c: RouterCtx): number {
  let n = 0;
  for (const t of c.touches.values()) {
    if (t.state === 'palm' || (t.state === 'ignored' && t.why === 'pen')) n++;
  }
  return n;
}

export function countState(c: RouterCtx, state: TouchState): number {
  let n = 0;
  for (const t of c.touches.values()) {
    if (t.state === state) n++;
  }
  return n;
}

export function gaugeMode(c: RouterCtx): void {
  if (c.debug.enabled) c.debug.gauge('gesture.state', c.st.mode);
}

export function preventIfCancelable(e: Event): void {
  if (e.cancelable) e.preventDefault();
}

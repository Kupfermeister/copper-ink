// Routes pointer / touch / wheel input on a surface to tools and view navigation.
import type { Debug, Point } from '../core/types.ts';
import type { Settings } from '../settings/types.ts';
import type { Renderer, Tool, Viewport } from '../tools/tool.ts';
import { browserClock, type Clock } from './clock.ts';
import { SizeReliability } from './palm.ts';
import { PinchTracker } from './pinch.ts';
import { VelocityTracker } from './velocity.ts';
import { cancelPinchFrame, onGesture, onWheel, stopInertia, stopViewMotion } from './router/panZoom.ts';
import { beginStroke, endStroke, penTakesOver, strokeMove } from './router/pen.ts';
import {
  createRouterState,
  kindOf,
  preventIfCancelable,
  type FingerCaptureFn,
  type LongPressFn,
  type RouterCtx,
  type RouterPlatform,
  type TapFn,
} from './router/state.ts';
import {
  onTouchDown,
  onTouchEndEvent,
  onTouchMove,
  onTouchMoveEvent,
  onTouchStartEvent,
  onTouchUp,
  resetTouches,
} from './router/touches.ts';

export {
  HIST,
  GHOST_CHECK_MS,
  PALM_PARTNER_MIN_MS,
  PALM_PARTNER_MAX_MS,
  HOMEBAR_PARTNER_MOVE,
  PALM_PARTNER_MAX_DIST,
  TAP_DEFER_MS,
  ROLLBACK_ACTIVE_PAN_MS,
  ROLLBACK_ZOOM_TOL,
  dist,
} from './router/state.ts';

export interface InputRouterDeps {
  vp: Viewport;
  renderer: Renderer;
  settings: () => Settings;
  platform: RouterPlatform;
  debug: Debug;
  clock?: Clock;
  win?: { innerHeight: number };
}

export interface InputRouter {
  /** Tool receiving pen/mouse strokes (and finger strokes when finger drawing is on). */
  setTool(tool: Tool | null): void;
  /** Tool used while the pen eraser button / right mouse button is held, and for one-finger erasing. */
  setEraserTool(tool: Tool | null): void;
  setLassoTool(tool: Tool | null): void;
  /** Finger tap with 1, 2 or 3 fingers at the given screen points. */
  onTap(fn: TapFn): () => void;
  /** Lets a single finger drive a tool when it lands at a screen point (page mode: dragging a page). */
  setFingerCapture(fn: FingerCaptureFn | null): void;
  /** Finger taps a tool took are offered here first (double taps win over the tool). */
  setTapFirst(fn: ((at: Point) => boolean) | null): void;
  /** Pen held still at stroke start: return a tool to take the gesture over, or null. */
  onPenLongPress(fn: LongPressFn): () => void;
  destroy(): void;
}

export function createInputRouter(surface: HTMLElement, deps: InputRouterDeps): InputRouter {
  const { vp, renderer, settings, platform, debug } = deps;
  const clock = deps.clock ?? browserClock();
  const c: RouterCtx = {
    surface,
    vp,
    renderer,
    settings,
    platform,
    debug,
    clock,
    winH: () => (deps.win ?? window).innerHeight,
    tapFns: [],
    tapFirst: null,
    longFns: [],
    touches: new Map(),
    sizes: new SizeReliability(),
    pinch: new PinchTracker(),
    vel: new VelocityTracker(),
    liveBuf: [],
    livePtsBuf: [],
    recentSizes: [],
    st: createRouterState(surface.getBoundingClientRect()),
  };
  const st = c.st;

  function onDown(e: PointerEvent): void {
    st.rect = surface.getBoundingClientRect();
    const kind = kindOf(e);
    if ((debug.enabled && debug.count(`input.${kind}`), kind === 'touch')) {
      onTouchDown(c, e);
      return;
    }
    // A pen down while a pen stroke is still open means its pointerup got lost: finish it first.
    e.preventDefault();
    if (st.stroke && st.stroke.kind !== 'touch') endStroke(c, null, !1);
    if (kind === 'pen') penTakesOver(c, e.timeStamp);
    if (st.stroke || !st.tool || (kind === 'mouse' && e.button !== 0 && e.button !== 2)) return;
    stopViewMotion(c);
    const eraserButton = kind === 'pen' ? (e.buttons & 32) !== 0 : e.button === 2;
    beginStroke(c, e, kind, eraserButton && st.eraserTool ? st.eraserTool : st.tool, eraserButton);
  }

  function onMove(e: PointerEvent): void {
    const s = st.stroke;
    if (s && e.pointerId === s.id) {
      // A pen/mouse moving with nothing pressed lost its pointerup: finish the stroke instead of extending it.
      if (s.kind !== 'touch' && e.buttons === 0) {
        endStroke(c, null, !1);
        return;
      }
      e.preventDefault();
      strokeMove(c, e, s);
    } else if (kindOf(e) === 'touch') {
      if (st.stroke?.kind === 'pen') {
        const t = c.touches.get(e.pointerId);
        if (t) t.tLast = e.timeStamp;
        return;
      }
      onTouchMove(c, e);
    } else {
      if (e.pointerType === 'pen' && e.buttons === 0)
        st.hover = { pos: { x: e.clientX, y: e.clientY }, t: e.timeStamp };
    }
  }

  function onUp(e: PointerEvent): void {
    if (st.stroke && e.pointerId === st.stroke.id) {
      e.preventDefault();
      endStroke(c, e, !1);
      if (kindOf(e) === 'touch') c.touches.delete(e.pointerId);
    } else if (kindOf(e) === 'touch') onTouchUp(c, e, !1);
  }

  function onCancel(e: PointerEvent): void {
    if (st.stroke && e.pointerId === st.stroke.id) {
      endStroke(c, e, !0);
      if (kindOf(e) === 'touch') c.touches.delete(e.pointerId);
    } else if (kindOf(e) === 'touch') onTouchUp(c, e, !0);
  }

  function onLostCapture(e: PointerEvent): void {
    if (st.stroke && e.pointerId === st.stroke.id && st.stroke.kind !== 'touch') endStroke(c, e, !0);
  }

  const wheel = (e: WheelEvent): void => onWheel(c, e);
  const touchStart = (e: Event): void => onTouchStartEvent(c, e);
  const touchMove = (e: Event): void => onTouchMoveEvent(c, e);
  const touchEnd = (e: Event): void => onTouchEndEvent(c, e);
  const gesture = (e: Event): void => onGesture(c, e);

  const listeners: [string, EventListener, AddEventListenerOptions][] = [
    ['pointerdown', onDown as EventListener, {}],
    ['pointermove', onMove as EventListener, {}],
    ['pointerup', onUp as EventListener, {}],
    ['pointercancel', onCancel as EventListener, {}],
    ['lostpointercapture', onLostCapture as EventListener, {}],
    ['wheel', wheel as EventListener, { passive: !1 }],
    ['touchstart', touchStart, { passive: !1 }],
    ['touchmove', touchMove, { passive: !1 }],
    ['touchend', touchEnd, { passive: !1 }],
    ['touchcancel', touchEnd, { passive: !1 }],
    ['gesturestart', gesture, {}],
    ['gesturechange', gesture, {}],
    ['contextmenu', preventIfCancelable, {}],
  ];
  for (const [type, fn, opts] of listeners) surface.addEventListener(type, fn, opts);

  // Losing focus or the page mid-gesture: nothing will deliver the pointerups.
  const abortAll = (): void => {
    if (st.stroke) endStroke(c, null, !0, st.stroke.kind === 'touch');
    resetTouches(c, clock.now());
    stopInertia(c);
  };
  const onVisibility = (): void => {
    if (typeof document < 'u' && document.visibilityState === 'hidden') abortAll();
  };
  const win = typeof window < 'u' && typeof window.addEventListener == 'function' ? window : null;
  const doc = typeof document < 'u' && typeof document.addEventListener == 'function' ? document : null;
  win?.addEventListener('blur', abortAll);
  win?.addEventListener('pagehide', abortAll);
  doc?.addEventListener('visibilitychange', onVisibility);

  const remove = <T>(arr: T[], fn: T): void => {
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  };

  return {
    setTool(t) {
      if (st.stroke && st.stroke.tool === st.tool && t !== st.tool) endStroke(c, null, !0, !0);
      st.tool = t;
    },
    setEraserTool(t) {
      st.eraserTool = t;
    },
    setLassoTool(t) {
      st.lassoTool = t;
    },
    onTap(fn) {
      c.tapFns.push(fn);
      return () => remove(c.tapFns, fn);
    },
    setFingerCapture(fn) {
      st.fingerCapture = fn;
    },
    setTapFirst(fn) {
      c.tapFirst = fn;
    },
    onPenLongPress(fn) {
      c.longFns.push(fn);
      return () => remove(c.longFns, fn);
    },
    destroy() {
      clock.clearTimeout(st.wheelTimer);
      clock.clearTimeout(st.ghostTimer);
      clock.clearTimeout(st.tapTimer);
      vp.stopSettle();
      endStroke(c, null, !0, !0);
      stopInertia(c);
      c.touches.clear();
      st.mode = 'idle';
      st.tap = null;
      st.gesture = st.lastGesture = null;
      st.hover = st.penUp = null;
      for (const [type, fn] of listeners) surface.removeEventListener(type, fn);
      cancelPinchFrame(c);
      win?.removeEventListener('blur', abortAll);
      win?.removeEventListener('pagehide', abortAll);
      doc?.removeEventListener('visibilitychange', onVisibility);
      c.tapFns.length = c.longFns.length = 0;
    },
  };
}

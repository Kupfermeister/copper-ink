// Taps (1 finger now, 2-3 fingers deferred), pen long press, and the quick-gesture rollback rule.
import { INERTIA_MIN_SPEED, QUICK_GESTURE_MOVE, QUICK_GESTURE_MS, TAP_MAX_MS } from '../../core/constants.ts';
import { endNavigation, startInertia } from './panZoom.ts';
import {
  gaugeMode,
  ROLLBACK_ACTIVE_PAN_MS,
  ROLLBACK_ZOOM_TOL,
  TAP_DEFER_MS,
  UNDO_DRAG_ACTIVE_MS,
  UNDO_DRAG_ENDED_MS,
  type Gesture,
  type RouterCtx,
} from './state.ts';

/** A multi-finger tap may move the view this little (screen px of finger travel) and still count as a tap. */
const TAP_STILL_MOVE = 6;

/** Pen held still at stroke start: the first long-press handler that returns a tool takes the stroke over. */
export function onPenLongPress(c: RouterCtx): void {
  const s = c.st.stroke;
  if (!s) return;
  s.timer = 0;
  const last = c.st.hist[c.st.hist.length - 1];
  if (last)
    for (const fn of c.longFns) {
      const tool = fn({ x: last.x, y: last.y });
      if (tool) {
        s.tool.cancel();
        s.tool = tool;
        tool.down([last], s.info);
        return;
      }
    }
}

/** Fires a tap after TAP_DEFER_MS unless the pen lands first (then it was a palm). */
export function deferTap(c: RouterCtx, n: 1 | 2 | 3, pts: { x: number; y: number }[]): void {
  const st = c.st;
  c.clock.clearTimeout(st.tapTimer);
  st.tapTimer = c.clock.setTimeout(() => {
    st.tapTimer = 0;
    for (const fn of [...c.tapFns]) fn(n, pts);
  }, TAP_DEFER_MS);
}

/** The last live finger left (or the gesture was aborted): fire taps, start a fling, or settle the view. */
export function endGesture(c: RouterCtx, t: number, aborted: boolean): void {
  const st = c.st;
  const g = st.gesture;
  const mode = st.mode;
  st.mode = 'idle';
  st.gesture = null;
  const tap = st.tap;
  st.tap = null;
  gaugeMode(c);
  if (!g) return;
  g.tEnd = t;
  st.lastGesture = g;
  let tapped = !1;
  // Once the view moved noticeably it was a pan, not a tap: putting the view back made the page jump back.
  // A zoom of a few percent or a short drag is already a gesture: counting it as a tap snapped the view back on release.
  const still = mode === 'pending' || (g.panDist < TAP_STILL_MOVE && Math.abs(c.vp.target().zoom / g.startView.zoom - 1) < 0.01);
  if (tap && tap.valid && still && !aborted && t - tap.t0 <= TAP_MAX_MS) {
    const n = tap.maxN;
    if (
      (n >= 2 && n <= 3
        ? (mode !== 'pending' && c.vp.set(g.startView), (tapped = !0))
        : n === 1 && mode === 'pending' && (tapped = !0),
      tapped)
    ) {
      if (c.debug.enabled) c.debug.count(`tap.${n}`);
      const pts = tap.pts.slice();
      if (n === 1) for (const fn of [...c.tapFns]) fn(1, pts);
      else deferTap(c, n as 2 | 3, pts);
    }
  }
  if (mode === 'pan' && !g.pinched && !aborted && !tapped && !c.vp.outOfBounds()) {
    const v = c.vel.velocity(t);
    if (Math.hypot(v.x, v.y) > INERTIA_MIN_SPEED) {
      startInertia(c, v.x, v.y);
      return;
    }
  }
  endNavigation(c);
}

/**
 * Whether a pen down at `t` should undo the finger gesture `g` (a palm or a brushing finger moved the
 * view just before writing): a short pinch that barely zoomed, or a short pan.
 */
export function isQuickGesture(c: RouterCtx, g: Gesture, t: number): boolean {
  let quick = !1;
  if (g.pinched) {
    const ratio = c.vp.target().zoom / g.startView.zoom;
    quick = t - g.t0 < QUICK_GESTURE_MS && Math.abs(ratio - 1) < ROLLBACK_ZOOM_TOL && g.panDist < QUICK_GESTURE_MOVE;
  } else if (g.panT0 >= 0) {
    const active = g === c.st.gesture;
    if (c.settings().palmUndoDrag)
      // A palm resting before the pen: undo its drag however far it went.
      quick = active ? t - g.t0 < UNDO_DRAG_ACTIVE_MS : t - g.tEnd < UNDO_DRAG_ENDED_MS && t - g.t0 < UNDO_DRAG_ACTIVE_MS;
    else if (g.panDist < QUICK_GESTURE_MOVE) quick = active ? t - g.t0 < ROLLBACK_ACTIVE_PAN_MS : t - g.panT0 < QUICK_GESTURE_MS;
  }
  return quick;
}

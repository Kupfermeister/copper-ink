// Touch navigation: one-finger pan, pinch, fling inertia, wheel / trackpad / Safari gesture zoom.
import { PAN_SLOP, PINCH_SCALE_SLOP, PINCH_SLOP, TAP_MAX_MOVE } from '../../core/constants.ts';
import { centroid, meanSpread } from '../pinch.ts';
import { decayVelocity } from '../velocity.ts';
import {
  dist,
  gaugeMode,
  livePoints,
  liveTouches,
  preventIfCancelable,
  screenOf,
  type RouterCtx,
  type TouchRec,
} from './state.ts';

export function setInteracting(c: RouterCtx, on: boolean): void {
  if (on !== c.st.interacting) {
    c.st.interacting = on;
    c.renderer.setInteracting(on);
  }
}

export function stopInertia(c: RouterCtx): void {
  const st = c.st;
  if (st.inertiaRaf) {
    c.clock.caf(st.inertiaRaf);
    st.inertiaRaf = 0;
    setInteracting(c, !1);
  }
}

function inertiaStep(c: RouterCtx, now: number): void {
  const st = c.st;
  const dt = Math.max(0, Math.min(now - st.inertiaT, 64));
  st.inertiaT = now;
  c.vp.panBy(st.vx * dt, st.vy * dt);
  st.vx = decayVelocity(st.vx, dt);
  st.vy = decayVelocity(st.vy, dt);
  // Past the edge the rubber band brakes the fling hard, then settle() pulls the view back.
  if (c.vp.outOfBounds()) {
    const brake = Math.pow(0.82, dt / 16);
    st.vx *= brake;
    st.vy *= brake;
  }
  if (Math.hypot(st.vx, st.vy) < 0.02) {
    st.inertiaRaf = 0;
    endNavigation(c);
    return;
  }
  st.inertiaRaf = c.clock.raf((t) => inertiaStep(c, t));
}

export function startInertia(c: RouterCtx, vx: number, vy: number): void {
  const st = c.st;
  st.vx = vx;
  st.vy = vy;
  st.inertiaT = c.clock.now();
  st.inertiaRaf = c.clock.raf((t) => inertiaStep(c, t));
}

export function endNavigation(c: RouterCtx): void {
  setInteracting(c, !1);
  c.vp.settle();
}

/** Stops any view motion (inertia, settle animation) before new input takes over. */
export function stopViewMotion(c: RouterCtx): void {
  stopInertia(c);
  c.vp.stopSettle();
}

/** Remembers where the live fingers are, as the reference for pan / pinch slop. */
function rebaseSlop(c: RouterCtx): void {
  const st = c.st;
  const live = liveTouches(c);
  for (const t of live) t.base = t.cur;
  const pts = livePoints(c);
  st.baseC = centroid(pts);
  st.baseSpread = pts.length >= 2 ? meanSpread(pts, st.baseC) : 0;
}

/** The set of live fingers changed: restart the slop reference or the running pan / pinch. */
export function rebaseGesture(c: RouterCtx): void {
  const st = c.st;
  flushPinch(c, c.clock.now());
  const pts = livePoints(c);
  if (pts.length !== 0) {
    if (st.mode === 'pending') {
      rebaseSlop(c);
    } else {
      c.pinch.rebase(pts);
      c.vel.reset();
      if (st.gesture) st.gesture.lastC = null;
      if (pts.length >= 2) {
        st.mode = 'pinch';
        if (st.gesture) st.gesture.pinched = !0;
      } else {
        st.mode = 'pan';
      }
    }
    gaugeMode(c);
  }
}

function startNav(c: RouterCtx, t: number): void {
  const st = c.st;
  const pts = livePoints(c);
  st.mode = pts.length >= 2 ? 'pinch' : 'pan';
  if (st.gesture) {
    if (st.mode === 'pinch') {
      st.gesture.pinched = !0;
    } else {
      st.gesture.panT0 = t;
    }
  }
  c.pinch.rebase(pts);
  c.vel.reset();
  if (st.gesture) st.gesture.lastC = null;
  setInteracting(c, !0);
  gaugeMode(c);
}

export function navMove(c: RouterCtx, touch: TouchRec, prev: { x: number; y: number }, t: number): void {
  const st = c.st;
  if ((st.tap && dist(touch.cur, touch.down) > TAP_MAX_MOVE && (st.tap.valid = !1), st.mode === 'pending')) {
    const pts = livePoints(c);
    if (pts.length === 1) {
      if (dist(touch.cur, touch.base) <= PAN_SLOP) return;
      // Two-finger scrolling only, once the pen is in use: one finger stays a (possible) tap.
      if (st.penSeen && c.settings().palmTwoFingerScroll) return;
    } else {
      const cen = centroid(pts);
      const spread = meanSpread(pts, cen);
      if (
        dist(cen, st.baseC) <= PINCH_SLOP &&
        !(st.baseSpread > 0 && Math.abs(spread / st.baseSpread - 1) > PINCH_SCALE_SLOP)
      )
        return;
    }
    startNav(c, t);
    return;
  }
  if (st.mode === 'pinch') {
    touch.rep = !0;
    st.pinchDirty = !0;
    // Apply the pinch once every live finger has reported this frame, or at the next frame at the latest.
    let all = !0;
    for (const l of liveTouches(c)) {
      if (!l.rep) all = !1;
    }
    if (all) {
      flushPinch(c, t);
    } else if (!st.pinchRaf)
      st.pinchRaf = c.clock.raf(() => {
        st.pinchRaf = 0;
        flushPinch(c, c.clock.now());
      });
    return;
  }
  const pts = livePoints(c);
  c.pinch.apply(c.vp, pts);
  const cen = centroid(pts);
  c.vel.add(t, cen.x, cen.y);
  if (st.gesture) st.gesture.panDist += dist(touch.cur, prev);
}

export function flushPinch(c: RouterCtx, t: number): void {
  const st = c.st;
  if ((st.pinchRaf && (c.clock.caf(st.pinchRaf), (st.pinchRaf = 0)), !st.pinchDirty)) return;
  st.pinchDirty = !1;
  for (const l of liveTouches(c)) l.rep = !1;
  if (st.mode !== 'pinch') return;
  const pts = livePoints(c);
  const ratio0 = c.pinch.ratio;
  c.pinch.apply(c.vp, pts);
  const cen = centroid(pts);
  c.vel.add(t, cen.x, cen.y);
  if (st.gesture) {
    // Fingers spreading or closing count as movement too: a quick pinch is not a two-finger tap.
    st.gesture.panDist += Math.abs(c.pinch.ratio - ratio0) * c.pinch.r0;
    if (st.gesture.lastC) st.gesture.panDist += dist(cen, st.gesture.lastC);
    st.gesture.lastC = cen;
  }
}

export function cancelPinchFrame(c: RouterCtx): void {
  const st = c.st;
  if (st.pinchRaf) c.clock.caf(st.pinchRaf);
  st.pinchRaf = 0;
  st.pinchDirty = !1;
}

function settleSoon(c: RouterCtx): void {
  const st = c.st;
  c.clock.clearTimeout(st.wheelTimer);
  st.wheelTimer = c.clock.setTimeout(() => {
    st.wheelTimer = 0;
    c.vp.settle();
  }, 140);
}

export function onWheel(c: RouterCtx, e: WheelEvent): void {
  e.preventDefault();
  stopViewMotion(c);
  c.st.rect = c.surface.getBoundingClientRect();
  const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? c.vp.height : 1;
  let dx = e.deltaX * k;
  let dy = e.deltaY * k;
  if ((settleSoon(c), e.ctrlKey)) {
    c.vp.zoomAt(screenOf(c, e), Math.exp(-dy * 0.01));
    return;
  }
  if (e.shiftKey && dx === 0) {
    dx = dy;
    dy = 0;
  }
  c.vp.panBy(-dx, -dy);
}

/** Safari's non-standard GestureEvent (trackpad pinch). */
interface GestureLike extends Event {
  scale?: number;
  clientX?: number;
  clientY?: number;
}

export function onGesture(c: RouterCtx, e: Event): void {
  preventIfCancelable(e);
  const g = e as GestureLike;
  const st = c.st;
  if (e.type === 'gesturestart') {
    st.gestureScale = 1;
    return;
  }
  // gestureend comes after the fingers lifted: applying its scale then zoomed (or jumped) the page a second time.
  if (e.type === 'gestureend' || !g.scale || !(g.scale > 0)) return;
  if (c.touches.size > 0) {
    // A touch pinch moves the view itself; only keep the reference current.
    st.gestureScale = g.scale;
    return;
  }
  stopViewMotion(c);
  c.vp.zoomAt(
    screenOf(c, {
      clientX: g.clientX ?? st.rect.left + c.vp.width / 2,
      clientY: g.clientY ?? st.rect.top + c.vp.height / 2,
    }),
    g.scale / st.gestureScale,
  );
  st.gestureScale = g.scale;
  settleSoon(c);
}

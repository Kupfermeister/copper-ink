// Touch pointers: classification (palm / held / live), held-touch promotion, palm partners and
// reconciliation of ghost pointers against the TouchEvent touch list.
import { TAP_FINGER_SPREAD_MS, TAP_MAX_MOVE, TAP_MAX_MS, PAN_SLOP } from '../../core/constants.ts';
import type { Point } from '../../core/types.ts';
import { classifyTouch, contactSize, homebarVerdict, isPalmSize, palmThreshold } from '../palm.ts';
import { centroid } from '../pinch.ts';
import { strokeBecomesGesture, tryStartFingerStroke } from './fingerDraw.ts';
import { cancelPinchFrame, flushPinch, navMove, rebaseGesture, stopViewMotion } from './panZoom.ts';
import { endStroke } from './pen.ts';
import {
  countState,
  dist,
  gaugeMode,
  GHOST_CHECK_MS,
  HOMEBAR_PARTNER_MOVE,
  livePoints,
  liveTouches,
  PALM_PARTNER_MAX_DIST,
  PALM_PARTNER_MAX_MS,
  PALM_PARTNER_MIN_MS,
  palmCount,
  preventIfCancelable,
  screenOf,
  type RouterCtx,
  type TouchRec,
  type TouchState,
} from './state.ts';
import { deferTap, endGesture } from './taps.ts';

function countRejected(c: RouterCtx, why: string | null): void {
  if (c.debug.enabled) {
    c.debug.count('touch.rejected');
    c.debug.count(`touch.rejected.${why}`);
  }
}

/** Makes a touch live: it joins (or starts) the finger gesture. */
function acceptTouch(c: RouterCtx, touch: TouchRec, t: number): void {
  const st = c.st;
  flushPinch(c, t);
  touch.state = 'live';
  if (!st.gesture) {
    // A touch that stops a fling or a settle animation is never a tap.
    const moving = st.inertiaRaf !== 0 || c.vp.outOfBounds();
    stopViewMotion(c);
    st.gesture = { t0: t, startView: c.vp.get(), panT0: -1, panDist: 0, pinched: !1, tEnd: 0, lastC: null };
    st.mode = 'pending';
    st.tap = { t0: t, maxN: 0, valid: !moving, pts: [] };
  }
  if (st.tap) {
    if (touch.t0 - st.tap.t0 > TAP_FINGER_SPREAD_MS || dist(touch.cur, touch.down) > TAP_MAX_MOVE) st.tap.valid = !1;
    st.tap.pts.push(touch.down);
    st.tap.maxN = Math.max(st.tap.maxN, liveTouches(c).length);
  }
  rebaseGesture(c);
}

function promoteHeld(c: RouterCtx): void {
  for (const t of c.touches.values()) {
    if (t.state === 'held' && t.why !== 'homebar') acceptTouch(c, t, t.t0);
  }
}

function dropLive(c: RouterCtx, touch: TouchRec, cancelled: boolean, t: number): void {
  const st = c.st;
  // The lifted finger is already gone: a motion still waiting for this frame would be measured without it.
  cancelPinchFrame(c);
  touch.state = 'ignored';
  if (cancelled && st.tap) st.tap.valid = !1;
  if (liveTouches(c).length > 0) {
    rebaseGesture(c);
    return;
  }
  endGesture(c, t, cancelled);
}

function markPalm(c: RouterCtx, touch: TouchRec, t: number): void {
  const st = c.st;
  const wasLive = touch.state === 'live';
  touch.state = 'palm';
  touch.why = 'size';
  countRejected(c, 'size');
  if (wasLive) {
    if (st.tap) st.tap.valid = !1;
    if (liveTouches(c).length > 0) {
      rebaseGesture(c);
    } else {
      endGesture(c, t, !0);
    }
  }
}

/** A held touch, or the lone pending finger, whose contact grew to palm size becomes a palm. */
function checkPalm(c: RouterCtx, touch: TouchRec, t: number): void {
  if (
    (touch.state === 'held' || (touch.state === 'live' && c.st.mode === 'pending' && liveTouches(c).length === 1)) &&
    isPalmSize(touch.size, c.sizes.reliable, c.settings().palmSizePx)
  )
    markPalm(c, touch, t);
}

/**
 * The single size-palm that a new nearby touch may be paired with as a two-finger gesture: it must be
 * recent, still, not much larger than the threshold, near, and not right after a pen stroke.
 */
function palmPartner(c: RouterCtx, t: number, pos: Point): TouchRec | null {
  let palm: TouchRec | null = null;
  for (const r of c.touches.values())
    if (r.state === 'palm') {
      if (palm) return null;
      palm = r;
    } else if (r.state !== 'ignored') return null;
  if (!palm) return null;
  const age = t - palm.t0;
  const penUp = c.st.penUp;
  return age >= PALM_PARTNER_MAX_MS ||
    (age >= PALM_PARTNER_MIN_MS && (dist(palm.cur, palm.down) >= PAN_SLOP || c.st.penDownT >= palm.t0)) ||
    palm.size > 1.5 * palmThreshold(c.settings().palmSizePx) ||
    dist(palm.cur, pos) > PALM_PARTNER_MAX_DIST ||
    (penUp && t - penUp.t < c.settings().palmRejectionMs)
    ? null
    : palm;
}

/** Forgets every touch (a new primary pointer means the old ones were lost). */
export function resetTouches(c: RouterCtx, t: number): void {
  const st = c.st;
  if (st.stroke && st.stroke.kind === 'touch') endStroke(c, null, !0, !0);
  cancelPinchFrame(c);
  c.touches.clear();
  if (st.gesture) endGesture(c, t, !0);
  st.mode = 'idle';
  st.tap = null;
  gaugeMode(c);
}

export function onTouchDown(c: RouterCtx, e: PointerEvent): void {
  const st = c.st;
  const dbg = c.debug;
  const t = e.timeStamp;
  if (e.isPrimary === !0 && c.touches.size > 0) resetTouches(c, t);
  const old = c.touches.get(e.pointerId);
  if (old) {
    c.touches.delete(old.id);
    if (old.state === 'live') dropLive(c, old, !0, t);
  }
  const pos = screenOf(c, e);
  const client = { x: e.clientX, y: e.clientY };
  let size = contactSize(e);
  if (size === 0)
    for (const r of c.recentSizes) {
      if (t - r.t <= 50 && Math.hypot(r.x - client.x, r.y - client.y) < 24) size = Math.max(size, r.size);
    }
  c.sizes.add(size);
  const set = c.settings();
  if (dbg.enabled) {
    dbg.gauge(
      'touch.size',
      `${Math.round(e.width)}\xD7${Math.round(e.height)}${c.sizes.reliable ? '' : ' (unreliable)'}`,
    );
    if (set.debugOptions.showTouches) dbg.point(c.vp.screenToWorld(pos), 'touch', size / 2);
  }
  const strokeFinger = st.stroke?.kind === 'touch' ? 1 : 0;
  const verdict = classifyTouch({
    client,
    winH: c.winH(),
    size,
    sizeReliable: c.sizes.reliable,
    t,
    penActive: st.stroke?.kind === 'pen',
    live: liveTouches(c).length + strokeFinger,
    palms: palmCount(c),
    hover: st.hover,
    penUp: st.penUp,
    palmRejectionMs: set.palmRejectionMs,
    palmSizePx: set.palmSizePx,
    anywhere: set.palmAnywhere,
  });
  const rec: TouchRec = {
    id: e.pointerId,
    down: pos,
    cur: pos,
    clientDown: client,
    base: pos,
    t0: t,
    tLast: t,
    size,
    state: 'ignored',
    why: verdict.why,
    rep: !1,
    partner0: null,
  };
  if (
    (verdict.why === 'homebar' && liveTouches(c).length > 0 && (rec.partner0 = centroid(livePoints(c))),
    c.touches.set(rec.id, rec),
    verdict.action === 'ignore')
  ) {
    if (verdict.why === 'size') rec.state = 'palm';
    countRejected(c, verdict.why);
    return;
  }
  if (verdict.action === 'hold') {
    const partner =
      verdict.why === 'palmNear' && !isPalmSize(size, c.sizes.reliable, set.palmSizePx) ? palmPartner(c, t, pos) : null;
    if (partner) {
      promoteHeld(c);
      acceptTouch(c, partner, partner.t0);
      acceptTouch(c, rec, t);
      return;
    }
    if (verdict.why !== 'homebar' && countState(c, 'held') > 0) {
      promoteHeld(c);
      acceptTouch(c, rec, t);
      return;
    }
    rec.state = 'held';
    if (dbg.enabled) dbg.count(`touch.held.${verdict.why}`);
    return;
  }
  if (countState(c, 'held') > 0) promoteHeld(c);
  const s = st.stroke;
  if (s && s.kind === 'touch') {
    const first = c.touches.get(s.id);
    if (strokeBecomesGesture(c, s, first, t)) {
      endStroke(c, null, !0, !0);
      first.cur = s.cur;
      acceptTouch(c, first, s.t0);
      if (s.moved > TAP_MAX_MOVE && st.tap) st.tap.valid = !1;
      acceptTouch(c, rec, t);
    } else {
      rec.why = 'stroke';
      countRejected(c, 'stroke');
    }
    return;
  }
  if (tryStartFingerStroke(c, e, rec, pos)) return;
  acceptTouch(c, rec, t);
}

export function onTouchMove(c: RouterCtx, e: PointerEvent): void {
  const st = c.st;
  const touch = c.touches.get(e.pointerId);
  if (!touch) return;
  const t = e.timeStamp;
  if (((touch.tLast = t), touch.state === 'ignored' || touch.state === 'palm' || touch.state === 'stroke')) return;
  const prev = touch.cur;
  touch.cur = screenOf(c, e);
  const size = contactSize(e);
  if (
    size > 0 &&
    (c.sizes.add(size),
    (touch.size = Math.max(touch.size, size)),
    checkPalm(c, touch, t),
    (touch.state as TouchState) === 'palm')
  )
    return;
  if ((touch.state as TouchState) === 'held') {
    if (touch.why === 'homebar') {
      let v = homebarVerdict(touch.cur.x - touch.down.x, touch.cur.y - touch.down.y);
      // An upward swipe from the home bar while other fingers pan is part of the gesture, not the system swipe.
      if (v === 'reject' && touch.partner0 && liveTouches(c).length > 0) {
        if (dist(centroid(livePoints(c)), touch.partner0) > PAN_SLOP) {
          v = 'accept';
        } else if (dist(touch.cur, touch.down) < HOMEBAR_PARTNER_MOVE) v = 'wait';
      }
      if (v === 'reject') {
        touch.state = 'ignored';
        countRejected(c, 'homebar');
      } else if (v === 'accept') acceptTouch(c, touch, t);
    } else if (touch.why !== 'afterPen' && dist(touch.cur, touch.down) > 2 * PAN_SLOP) acceptTouch(c, touch, t);
    else if (touch.why === 'afterPen') {
      const expired = !st.penUp || t - st.penUp.t >= c.settings().palmRejectionMs;
      if (expired && dist(touch.cur, touch.base) > 2 * PAN_SLOP) {
        acceptTouch(c, touch, t);
      } else if (!expired) touch.base = touch.cur;
    }
    return;
  }
  navMove(c, touch, prev, t);
}

export function onTouchUp(c: RouterCtx, e: PointerEvent, cancelled: boolean): void {
  const touch = c.touches.get(e.pointerId);
  if (!touch) return;
  c.touches.delete(touch.id);
  const t = e.timeStamp;
  if (touch.state === 'live') {
    touch.cur = screenOf(c, e);
    dropLive(c, touch, cancelled, t);
  } else if (
    touch.state === 'held' &&
    touch.why !== 'homebar' &&
    !cancelled &&
    c.touches.size === 0 &&
    !c.st.stroke &&
    t - touch.t0 <= TAP_MAX_MS &&
    dist(screenOf(c, e), touch.down) <= TAP_MAX_MOVE
  ) {
    // A quick still touch held as a possible palm was a tap after all (unless the pen lands right after).
    if (c.debug.enabled) c.debug.count('tap.held');
    deferTap(c, 1, [touch.down]);
  } else if ((touch.state === 'palm' || (touch.state === 'ignored' && touch.why === 'pen')) && palmCount(c) === 0)
    for (const r of c.touches.values()) {
      if (r.state === 'held' && r.why === 'palmNear') acceptTouch(c, r, t);
    }
}

/** WebKit's Touch carries touchType ("stylus" for the pencil). */
interface TypedTouch {
  touchType?: string;
}

function countTouches(c: RouterCtx, e: Event): void {
  const st = c.st;
  const te = e as TouchEvent;
  if (!te.touches) return;
  let n = 0;
  const list = te.touches;
  for (let i = 0; i < list.length; i++) {
    if ((list[i] as (Touch & TypedTouch) | undefined)?.touchType !== 'stylus') n++;
  }
  st.ghostCount = n;
  c.clock.clearTimeout(st.ghostTimer);
  st.ghostTimer = c.clock.setTimeout(() => reconcileGhosts(c), GHOST_CHECK_MS);
}

/** Drops the stalest pointers when more are tracked than the touch list holds (their pointerup got lost). */
function reconcileGhosts(c: RouterCtx): void {
  const st = c.st;
  if (((st.ghostTimer = 0), st.ghostCount < 0 || c.touches.size <= st.ghostCount)) return;
  const now = c.clock.now();
  const byAge = [...c.touches.values()].sort((a, b) => a.tLast - b.tLast);
  for (let i = 0; i < byAge.length - st.ghostCount; i++) {
    const r = byAge[i];
    c.touches.delete(r.id);
    if (r.state === 'live') {
      dropLive(c, r, !0, now);
    } else if (r.state === 'stroke' && st.stroke && st.stroke.id === r.id) endStroke(c, null, !0, !0);
  }
  if (palmCount(c) === 0)
    for (const r of c.touches.values()) {
      if (r.state === 'held' && r.why === 'palmNear') acceptTouch(c, r, now);
    }
  if (c.debug.enabled) c.debug.count('touch.ghost');
}

export function onTouchEndEvent(c: RouterCtx, e: Event): void {
  preventIfCancelable(e);
  countTouches(c, e);
}

export function onTouchMoveEvent(c: RouterCtx, e: Event): void {
  preventIfCancelable(e);
  countTouches(c, e);
}

/** TouchEvents report contact radii that pointer events may lack: feed them to the matching touches. */
export function onTouchStartEvent(c: RouterCtx, e: Event): void {
  preventIfCancelable(e);
  countTouches(c, e);
  const te = e as TouchEvent;
  if (te.changedTouches) {
    const recent = c.recentSizes;
    for (; recent.length > 0 && e.timeStamp - recent[0].t > 50;) recent.shift();
    for (const tt of Array.from(te.changedTouches)) {
      const size = 2 * Math.max(tt.radiusX || 0, tt.radiusY || 0);
      if (!(size <= 1)) {
        c.sizes.add(size);
        recent.push({ x: tt.clientX, y: tt.clientY, t: e.timeStamp, size });
        for (const r of c.touches.values()) {
          if (!(Math.hypot(r.clientDown.x - tt.clientX, r.clientDown.y - tt.clientY) >= 24)) {
            r.size = Math.max(r.size, size);
            checkPalm(c, r, e.timeStamp);
          }
        }
      }
    }
  }
}

// Strokes routed to a tool (pen, mouse, and fingers that draw), and the pen-down gesture rollback.
import { LONG_PRESS_MOVE, LONG_PRESS_MS, TAP_MAX_MOVE, TAP_MAX_MS } from '../../core/constants.ts';
import type { InputPoint, PointerInfo, PointerKind, Tool } from '../../tools/tool.ts';
import { cancelPinchFrame, setInteracting, stopInertia } from './panZoom.ts';
import { isQuickGesture, onPenLongPress } from './taps.ts';
import { dist, gaugeMode, HIST, screenOf, TAP_DEFER_MS, UNDO_DRAG_ENDED_MS, type RouterCtx, type StrokeRec } from './state.ts';

export function pointsOf(c: RouterCtx, e: PointerEvent, kind: PointerKind): InputPoint[] {
  const st = c.st;
  const list = typeof e.getCoalescedEvents == 'function' ? e.getCoalescedEvents() : [];
  const src = list.length > 0 ? list : [e];
  const show = c.debug.enabled && c.settings().debugOptions.showPoints;
  const out: InputPoint[] = [];
  // Some WebKit builds stamp coalesced events with 0 or another clock: those get the event's own time
  // (or now), kept in order.
  const now = c.clock.now();
  const sane = (t: number): boolean => t > now - 1e3 && t <= now + 50;
  const base = sane(e.timeStamp) ? e.timeStamp : now;
  let prev = -1 / 0;
  for (const ce of src) {
    if (sane(ce.timeStamp)) {
      // A sample reported again in a later event is not new.
      if (ce.timeStamp < st.lastRawT && src.length > 1 && ce !== src[src.length - 1]) continue;
      st.lastRawT = Math.max(st.lastRawT, ce.timeStamp);
    }
    const w = c.vp.screenToWorld(screenOf(c, ce));
    const t = Math.min(base, Math.max(prev, sane(ce.timeStamp) ? ce.timeStamp : base));
    prev = t;
    out.push({ x: w.x, y: w.y, p: kind === 'pen' && ce.pressure > 0 ? ce.pressure : 0.5, t });
    if (show) c.debug.point(w, src.length > 1 ? 'coalesced' : 'raw');
  }
  return out;
}

function remember(c: RouterCtx, pts: InputPoint[]): void {
  const hist = c.st.hist;
  for (const p of pts) hist.push(p);
  if (hist.length > HIST) hist.splice(0, hist.length - HIST);
}

export function beginStroke(c: RouterCtx, e: PointerEvent, kind: PointerKind, tool: Tool, eraserButton: boolean): void {
  const st = c.st;
  try {
    c.surface.setPointerCapture(e.pointerId);
  } catch {
    // synthetic event or pointer already gone
  }
  const info: PointerInfo = { kind, pointerId: e.pointerId, eraserButton };
  const pts = pointsOf(c, e, kind);
  st.hist = [];
  remember(c, pts);
  st.lastPenT = 0;
  if (kind === 'pen') {
    st.penDownT = e.timeStamp;
    st.penSeen = true;
  }
  const pos = screenOf(c, e);
  const s: StrokeRec = {
    id: e.pointerId,
    kind,
    tool,
    info,
    start: pos,
    cur: pos,
    moved: 0,
    t0: e.timeStamp,
    timer: 0,
  };
  st.stroke = s;
  if (kind === 'pen' && c.longFns.length > 0) s.timer = c.clock.setTimeout(() => onPenLongPress(c), LONG_PRESS_MS);
  tool.down(pts, info);
}

function clearLongPress(c: RouterCtx): void {
  const s = c.st.stroke;
  if (s && s.timer) {
    c.clock.clearTimeout(s.timer);
    s.timer = 0;
  }
}

/** `cancel`: the browser cancelled the pointer. `discard`: throw the stroke away (tool switch, teardown, gesture). */
export function endStroke(c: RouterCtx, e: PointerEvent | null, cancel: boolean, discard = !1): void {
  const st = c.st;
  const s = st.stroke;
  if (!s) return;
  // A finger that only tapped (a tool took it): a double tap goes first, and the tool lets go of the tap.
  const tapped =
    s.kind === 'touch' && !cancel && !discard && s.moved < TAP_MAX_MOVE && c.clock.now() - s.t0 <= TAP_MAX_MS;
  if ((clearLongPress(c), (st.stroke = null), discard || (cancel && s.kind === 'touch'))) s.tool.cancel();
  else if (tapped && c.tapFirst?.(s.start)) s.tool.cancel();
  else {
    // A cancelled pen stroke (system gesture, lost capture) keeps what was drawn.
    if (cancel && c.debug.enabled) c.debug.count(`input.cancel.${s.kind}`);
    const last = st.hist[st.hist.length - 1];
    const pts = e && !cancel ? pointsOf(c, e, s.kind).filter((p) => !last || p.x !== last.x || p.y !== last.y) : [];
    s.tool.up(pts, s.info);
  }
  if (s.kind === 'pen')
    st.penUp = { pos: { x: s.cur.x + st.rect.left, y: s.cur.y + st.rect.top }, t: e ? e.timeStamp : c.clock.now() };
  st.hist = [];
  try {
    if (c.surface.hasPointerCapture(s.id)) c.surface.releasePointerCapture(s.id);
  } catch {
    // already released
  }
}

export function strokeMove(c: RouterCtx, e: PointerEvent, s: StrokeRec): void {
  const st = c.st;
  const dbg = c.debug;
  const pts = pointsOf(c, e, s.kind);
  s.cur = screenOf(c, e);
  s.moved = Math.max(s.moved, dist(s.cur, s.start));
  if (s.timer && s.moved > LONG_PRESS_MOVE) clearLongPress(c);
  remember(c, pts);
  s.tool.move(pts, s.info);
  if (
    dbg.enabled &&
    (dbg.sample('input.latency', c.clock.now() - e.timeStamp),
    dbg.sample('input.coalesced', pts.length),
    dbg.gauge('pointer.kind', s.kind),
    s.kind === 'pen' && pts.length > 0)
  ) {
    dbg.gauge('pointer.pressure', Math.round(e.pressure * 100) / 100);
    dbg.gauge('pointer.tilt', `${e.tiltX},${e.tiltY}`);
    const lastT = pts[pts.length - 1].t;
    if (st.lastPenT > 0 && lastT > st.lastPenT) dbg.sample('input.hz.pen', (1e3 * pts.length) / (lastT - st.lastPenT));
    st.lastPenT = lastT;
  }
}

/**
 * The pen came down: every finger stops counting, and a quick finger gesture that just moved the view
 * (a palm landing before the pen) is rolled back.
 */
export function penTakesOver(c: RouterCtx, t: number): void {
  const st = c.st;
  let g = st.gesture;
  const recent = c.settings().palmUndoDrag ? UNDO_DRAG_ENDED_MS : TAP_DEFER_MS;
  if (!g && st.lastGesture && t - st.lastGesture.tEnd < recent) g = st.lastGesture;
  cancelPinchFrame(c);
  if (st.tapTimer) {
    c.clock.clearTimeout(st.tapTimer);
    st.tapTimer = 0;
  }
  const rollback = g ? isQuickGesture(c, g, t) : !1;
  if (st.stroke && st.stroke.kind === 'touch') endStroke(c, null, !0, !0);
  for (const touch of c.touches.values()) {
    if (touch.state !== 'palm') {
      touch.state = 'ignored';
      touch.why = 'pen';
    }
  }
  stopInertia(c);
  st.mode = 'idle';
  st.gesture = null;
  st.lastGesture = null;
  st.tap = null;
  gaugeMode(c);
  if (rollback && g) {
    c.vp.stopSettle();
    c.vp.set(g.startView);
    if (c.debug.enabled) c.debug.count('touch.rollback');
  }
  setInteracting(c, !1);
  c.vp.settle();
}

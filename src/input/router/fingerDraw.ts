// Finger drawing / erasing: which tool a lone finger drives, and when a finger stroke turns into a gesture.
import { FINGER_STROKE_GRACE_MS, TAP_MAX_MOVE } from '../../core/constants.ts';
import type { Point } from '../../core/types.ts';
import type { Tool } from '../../tools/tool.ts';
import { stopViewMotion } from './panZoom.ts';
import { beginStroke } from './pen.ts';
import { liveTouches, type RouterCtx, type StrokeRec, type TouchRec } from './state.ts';

export function fingersDraw(c: RouterCtx): boolean {
  const f = c.settings().fingerDrawing;
  return f === 'on' || (f === 'auto' && c.platform.isPhone);
}

/** Tool a single finger drives: the capture hook first, else the tool when fingers draw, else the finger eraser. */
export function fingerTool(c: RouterCtx, at: Point): Tool | null {
  const st = c.st;
  return st.fingerCapture
    ? st.fingerCapture(at)
    : fingersDraw(c)
      ? st.tool
      : c.settings().fingerEraser
        ? st.eraserTool
        : null;
}

/**
 * A second finger landed during a finger stroke: the stroke was really the start of a gesture when it is
 * a captured drag, still young, or barely moved.
 */
export function strokeBecomesGesture(c: RouterCtx, s: StrokeRec, rec: TouchRec | undefined, t: number): rec is TouchRec {
  return !!rec && (!!c.st.fingerCapture || t - s.t0 < FINGER_STROKE_GRACE_MS || s.moved < TAP_MAX_MOVE);
}

/** A first finger with nothing else going on starts a stroke when a finger tool applies. */
export function tryStartFingerStroke(c: RouterCtx, e: PointerEvent, rec: TouchRec, pos: Point): boolean {
  if (!c.st.stroke && liveTouches(c).length === 0) {
    const tool = fingerTool(c, pos);
    if (tool) {
      stopViewMotion(c);
      rec.state = 'stroke';
      beginStroke(c, e, 'touch', tool, !1);
      return !0;
    }
  }
  return !1;
}

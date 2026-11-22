// Ballpoint, feather, highlighter or fill pen. No pressure: width comes from the tool size and tip.
import { AddItemsCommand } from '../core/commands/ink.ts';
import { LiveStroke } from '../core/ink/liveStroke.ts';
import { locate, pageOrigin, pageRect } from '../core/layout.ts';
import type { StrokeSpec } from '../core/paint.ts';
import { resolvePaint, themeOf } from '../core/theme.ts';
import type { BrushKind, Point, StrokeItem } from '../core/types.ts';
import type { StrokeTuning } from '../settings/types.ts';
import { encodeItems } from '../storage/inkCodec.ts';
import type { IconName } from './kit/icons.ts';
import { storedTip, turnedTip } from './pen/fitting.ts';
import { StrokeInk } from './pen/strokeInk.ts';
import type { InputPoint, Tool, ToolContext, ToolId } from './tool.ts';

export interface PenTool extends Tool {
  /** Last stored stroke and the origin of its page (debug panel). */
  lastStored(): { item: StrokeItem; origin: Point } | null;
}

/**
 * Strokes stay live (StrokeInk) until they are stored, and are committed strictly in the order they were drawn.
 */
export function createPenTool(ctx: ToolContext, id: ToolId, brush: BrushKind, label: string, icon: IconName): PenTool {
  let current: StrokeInk | null = null;
  const pending: StrokeInk[] = [];
  const tuning = (): StrokeTuning => ctx.settings().stroke;

  /** Commit finished strokes from the front of the queue; `force` ends morphs instead of waiting for them. */
  function drain(force: boolean): void {
    while (pending.length > 0) {
      const ink = pending[0];
      if (ink.state === 'drawing') break;
      if (ink.state === 'morph') {
        if (!force) break;
        ink.complete();
      }
      pending.shift();
      if (ink.item && ctx.doc.getPage(ink.pageId)) ctx.history.exec(new AddItemsCommand(ink.pageId, [ink.item]));
      ctx.renderer.removeLive(ink);
    }
  }

  function feed(ink: StrokeInk, pts: InputPoint[]): void {
    ink.live.add(pts.map((p) => ({ x: p.x - ink.origin.x, y: p.y - ink.origin.y })));
    ctx.renderer.requestFrame();
  }

  function report(ink: StrokeInk, samples: number): void {
    if (!ctx.debug.enabled || !ink.item) return;
    const item = ink.item;
    const bytes = encodeItems([item], () => 0).length;
    const knots = item.knots.length / 2;
    ctx.debug.gauge(
      'stroke.fit',
      `${samples} samples → ${knots} knots (${item.corners.length} corners), ~${bytes} B, grid 1/${2 ** item.prec}`,
    );
    ctx.debug.sample('stroke.bytes', bytes);
    lastItem = item;
    lastOrigin = ink.origin;
  }

  let lastItem: StrokeItem | null = null;
  let lastOrigin: Point = { x: 0, y: 0 };

  return {
    id,
    label,
    icon,
    ui: { color: true, sizes: true },
    activate() {},
    deactivate() {
      this.cancel();
      drain(true);
    },
    down(pts) {
      if (current) this.cancel();
      const at = pts.length > 0 ? locate(ctx.doc, pts[0]) : null;
      if (!at) return;
      const ts = ctx.toolSettings(id);
      const spec: StrokeSpec = {
        brush,
        color: resolvePaint(ts.color, themeOf(at.page)),
        width: Math.round(ts.size * 16) / 16,
        tip: storedTip(brush === 'fill' ? undefined : turnedTip(ts.tip, ctx.vp.turned)),
      };
      const ink = new StrokeInk(
        new LiveStroke(tuning().minDistPx / ctx.vp.zoom),
        spec,
        at.page.id,
        pageOrigin(ctx.doc, at.index),
        pageRect(ctx.doc, at.index),
        ctx.vp.zoom,
        () => drain(false),
      );
      current = ink;
      pending.push(ink);
      ctx.renderer.addLive(ink);
      feed(ink, pts);
    },
    move(pts) {
      if (current) feed(current, pts);
    },
    up(pts) {
      const ink = current;
      if (!ink) return;
      current = null;
      ink.live.add(pts.map((p) => ({ x: p.x - ink.origin.x, y: p.y - ink.origin.y })));
      const t0 = performance.now();
      ink.finish(performance.now(), tuning());
      if (ctx.debug.enabled) ctx.debug.sample('stroke.fitMs', performance.now() - t0);
      report(ink, ink.live.n);
      ctx.renderer.requestFrame();
      drain(false);
    },
    flush() {
      drain(true);
    },
    cancel() {
      const ink = current;
      if (!ink) return;
      current = null;
      const i = pending.indexOf(ink);
      if (i >= 0) pending.splice(i, 1);
      ctx.renderer.removeLive(ink);
      drain(false);
    },
    lastStored: () => (lastItem ? { item: lastItem, origin: lastOrigin } : null),
  };
}

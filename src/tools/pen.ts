// Ballpoint, highlighter or fill pen. No pressure: width comes from the tool size and tip.
// A glow color ("#core+#ring", ballpoint only) draws three ordinary strokes at once (stored as such): the core on the
// normal layer, the ring twice as wide on the glow layer under all normal ink, and a see-through haze three times as
// wide further down (multiplied on light paper, added on dark paper).
import { AddItemsCommand } from '../core/commands/ink.ts';
import { glowHaze, parsePaint } from '../core/paint.ts';
import { LiveStroke } from '../core/ink/liveStroke.ts';
import { locate, pageOrigin, pageRect } from '../core/layout.ts';
import type { StrokeSpec } from '../core/paint.ts';
import { isDark, resolvePaint, themeOf } from '../core/theme.ts';
import type { BrushKind, Point, StrokeItem } from '../core/types.ts';
import type { StrokeTuning } from '../settings/types.ts';
import { encodeItems } from '../storage/inkCodec.ts';
import type { IconName } from './kit/icons.ts';
import { storedTip, turnedTip } from './pen/fitting.ts';
import { StrokeInk } from './pen/strokeInk.ts';
import type { InputPoint, Tool, ToolContext, ToolId } from './tool.ts';

/** A glow color's three strokes, bottom to top: haze (3×), ring (2×) and core (the tool width). */
export function glowSpecs(core: string, ring: string, width: number, darkPaper: boolean): StrokeSpec[] {
  const ball = (w: number) => storedTip({ shape: 'round', angle: 0, thin: w, follow: false });
  const q = (w: number): number => Math.round(w * 16) / 16;
  return [
    { brush: 'pen', color: glowHaze(ring, darkPaper), width: q(width * 3), tip: ball(q(width * 3)) },
    { brush: 'pen', color: `${parsePaint(ring).hex}/glow`, width: q(width * 2), tip: ball(q(width * 2)) },
    { brush: 'pen', color: parsePaint(core).hex, width, tip: ball(width) },
  ];
}

export interface PenTool extends Tool {
  /** Last stored stroke and the origin of its page (debug panel). */
  lastStored(): { item: StrokeItem; origin: Point } | null;
}

/**
 * Strokes stay live (StrokeInk) until they are stored, and are committed strictly in the order they were drawn.
 */
export function createPenTool(
  ctx: ToolContext,
  id: ToolId,
  brush: BrushKind,
  label: string,
  icon: IconName,
): PenTool {
  /** The stroke being drawn: one ink, or a glow color's three. */
  let current: StrokeInk[] | null = null;
  const pending: StrokeInk[][] = [];
  const tuning = (): StrokeTuning => ctx.settings().stroke;

  /** Commit finished strokes from the front of the queue; `force` ends morphs instead of waiting for them. */
  function drain(force: boolean): void {
    while (pending.length > 0) {
      const group = pending[0];
      if (group.some((ink) => ink.state === 'drawing')) break;
      if (group.some((ink) => ink.state === 'morph')) {
        if (!force) break;
        for (const ink of group) if (ink.state === 'morph') ink.complete();
      }
      pending.shift();
      const pageId = group[0].pageId;
      const items = group.flatMap((ink) => (ink.item ? [ink.item] : []));
      if (items.length > 0 && ctx.doc.getPage(pageId)) ctx.history.exec(new AddItemsCommand(pageId, items));
      for (const ink of group) ctx.renderer.removeLive(ink);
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
      const theme = themeOf(at.page);
      const color = resolvePaint(ts.color, theme);
      const width = Math.round(ts.size * 16) / 16;
      const glow = brush === 'pen' ? parsePaint(color).ring : undefined;
      const specs: StrokeSpec[] = glow
        ? glowSpecs(color, glow, width, isDark(theme))
        : [{ brush, color, width, tip: storedTip(brush === 'fill' ? undefined : turnedTip(ts.tip, ctx.vp.turned)) }];
      const group = specs.map(
        (spec) =>
          new StrokeInk(
            new LiveStroke(tuning().minDistPx / ctx.vp.zoom),
            spec,
            at.page.id,
            pageOrigin(ctx.doc, at.index),
            pageRect(ctx.doc, at.index),
            ctx.vp.zoom,
            () => drain(false),
          ),
      );
      current = group;
      pending.push(group);
      for (const ink of group) {
        ctx.renderer.addLive(ink);
        feed(ink, pts);
      }
    },
    move(pts) {
      if (current) for (const ink of current) feed(ink, pts);
    },
    up(pts) {
      const group = current;
      if (!group) return;
      current = null;
      const t0 = performance.now();
      for (const ink of group) {
        ink.live.add(pts.map((p) => ({ x: p.x - ink.origin.x, y: p.y - ink.origin.y })));
        ink.finish(performance.now(), tuning());
      }
      if (ctx.debug.enabled) ctx.debug.sample('stroke.fitMs', performance.now() - t0);
      const top = group[group.length - 1];
      report(top, top.live.n);
      ctx.renderer.requestFrame();
      drain(false);
    },
    flush() {
      drain(true);
    },
    cancel() {
      const group = current;
      if (!group) return;
      current = null;
      const i = pending.indexOf(group);
      if (i >= 0) pending.splice(i, 1);
      for (const ink of group) ctx.renderer.removeLive(ink);
      drain(false);
    },
    lastStored: () => (lastItem ? { item: lastItem, origin: lastOrigin } : null),
  };
}

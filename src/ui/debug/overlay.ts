// Debug overlay drawing (pen samples, touch rings, stored knots + bboxes), drawn in world coords above the ink.
import { pageOrigin } from '../../core/layout.ts';
import type { Debug, DebugPointKind, InkDoc } from '../../core/types.ts';
import type { Settings } from '../../settings/types.ts';

export interface DebugOverlayState {
  /** Whether the panel is open; nothing is drawn while closed. */
  isOpen: () => boolean;
  debug: Debug;
  doc: InkDoc;
  settings: () => Settings;
  colors: Readonly<Record<DebugPointKind, string>>;
}

export function drawDebugOverlay(ctx: CanvasRenderingContext2D, vp: { zoom: number }, st: DebugOverlayState): void {
  if (!st.isOpen()) return;
  const opts = st.settings().debugOptions;
  const zoom = vp.zoom;
  if (opts.showPoints || opts.showTouches)
    for (const p of st.debug.points())
      if (p.kind === 'touch' ? opts.showTouches : opts.showPoints) {
        ctx.beginPath();
        if (p.kind === 'touch') {
          ctx.arc(p.x, p.y, Math.max(p.r, 4) / zoom, 0, Math.PI * 2);
          ctx.strokeStyle = st.colors.touch;
          ctx.lineWidth = 1.5 / zoom;
          ctx.stroke();
        } else {
          ctx.arc(p.x, p.y, 1.6 / zoom, 0, Math.PI * 2);
          ctx.fillStyle = st.colors[p.kind];
          ctx.fill();
        }
      }
  if (opts.showBBoxes) {
    ctx.strokeStyle = 'rgba(217, 70, 239, 0.7)';
    ctx.lineWidth = 1 / zoom;
    st.doc.data.pages.forEach((page, index) => {
      const o = pageOrigin(st.doc, index);
      for (const it of page.items) {
        if (it.kind !== 'stroke') continue;
        ctx.strokeRect(o.x + it.bbox.x, o.y + it.bbox.y, it.bbox.w, it.bbox.h);
        ctx.fillStyle = '#d946ef';
        const s = 2.5 / zoom;
        for (let i = 0; i < it.knots.length; i += 2)
          ctx.fillRect(o.x + it.knots[i] - s / 2, o.y + it.knots[i + 1] - s / 2, s, s);
      }
    });
  }
}

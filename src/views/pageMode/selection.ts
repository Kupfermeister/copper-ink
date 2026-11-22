import type { Page, PageMove, Point, Rect } from '../../core/types.ts';
import { PlacePagesCommand } from '../../core/commands/pages.ts';
import { cellOffset, locate } from '../../core/layout.ts';
import { renderPageToCanvas } from '../../render/staticRender.ts';
import type { InputPoint, Tool, Viewport } from '../../tools/tool.ts';
import type { DropTarget, PageModeCtx } from '../pageMode.ts';
import { PAGE_ACCENT, PAGE_DOUBLE_TAP_MS, PAGE_DRAG_SLOP } from './constants.ts';
import { paperSheet } from './appearance.ts';
import { addAtSlot, addBeside, gapAt, slotShown, slots } from './insert.ts';

/** Marks the slot / gap a tap uncovered ('' clears) and where its "+" goes. */
export function reveal(s: PageModeCtx, key: string, mark: Point | null = null): void {
  s.revealed = key;
  s.gapMark = mark;
  s.renderer.requestOverlay();
}

/** A tap at a world point: a gap adds a page between, a page toggles (double tap opens it), a free slot adds one. */
export function tapAt(s: PageModeCtx, pt: Point): void {
  const gap = gapAt(s, pt);
  if (gap) {
    reveal(s, `g${gap.ref.id}${gap.side}`, pt);
    paperSheet(
      s,
      'Add a page here',
      gap.ref.paper,
      (paper, theme) => {
        reveal(s, '');
        addBeside(s, gap.ref, gap.side, paper, theme);
      },
      gap.side === 'below' ? { col: gap.ref.col, row: gap.ref.row + 1 } : { col: gap.ref.col + 1, row: 0 },
    );
    s.onSheetClose = () => {
      s.gapMark = null;
      if (s.revealed.startsWith('g')) s.revealed = '';
      s.renderer.requestOverlay();
    };
    return;
  }
  const hit = locate(s.doc, pt);
  if (hit) {
    const id = hit.page.id;
    const now = performance.now();
    if (s.lastTap.id === id && now - s.lastTap.t < PAGE_DOUBLE_TAP_MS) {
      s.lastTap = { id: '', t: 0 };
      s.openPage(hit.page);
      return;
    }
    s.lastTap = { id, t: now };
    const next = new Set(s.selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    s.select(next);
    return;
  }
  const slot = slots(s).find(
    (sl) => pt.x >= sl.rect.x && pt.x <= sl.rect.x + sl.rect.w && pt.y >= sl.rect.y && pt.y <= sl.rect.y + sl.rect.h,
  );
  if (slot) {
    if (slotShown(s, slot)) {
      reveal(s, '');
      paperSheet(s, 'New page', s.pages()[0].paper, (paper, theme) => addAtSlot(s, slot, paper, theme), slot);
    } else reveal(s, `s${slot.col},${slot.row}`);
    return;
  }
  reveal(s, '');
  s.select([]);
}

/** The cell nearest to `at` a dragged page can drop into: a page's own, below a column's end, between columns. */
function dropTarget(s: PageModeCtx, dragged: Page, at: Point): DropTarget | null {
  let best: DropTarget | null = null;
  let bestD = 1 / 0;
  for (const p of s.pages()) {
    if (p === dragged) continue;
    const r = s.rectOf(p);
    const last = !s.pages().some((o) => o.col === p.col && o.row === p.row + 1);
    const consider = (col: number, row: number, rect: Rect): void => {
      const d = Math.hypot(rect.x + rect.w / 2 - at.x, rect.y + rect.h / 2 - at.y);
      if (d < bestD) {
        bestD = d;
        best = { col, row, rect };
      }
    };
    consider(p.col, p.row, r);
    if (last) {
      const off = cellOffset(s.doc, r, 0, 1);
      consider(p.col, p.row + 1, { x: r.x + off.x, y: r.y + off.y, w: r.w, h: r.h });
    }
    if (p.row === 0)
      for (const dc of [-0.5, 0.5]) {
        const off = cellOffset(s.doc, r, dc, 0);
        const g = { x: r.x + off.x, y: r.y + off.y, w: r.w, h: r.h };
        const bar = s.vp.turned
          ? { x: g.x, y: g.y - 5, w: g.w, h: 10 }
          : { x: g.x + g.w / 2 - 5, y: g.y, w: 10, h: g.h };
        consider(p.col + dc, 0, bar);
      }
  }
  return best;
}

function drop(s: PageModeCtx): void {
  const d = s.drag;
  s.drag = null;
  s.renderer.requestOverlay();
  if (!d) return;
  d.thumb.width = d.thumb.height = 0;
  const to = d.target;
  if (!to || (to.col === d.page.col && to.row === d.page.row)) return;
  const moves: PageMove[] = [{ id: d.page.id, col: to.col, row: to.row }];
  if (s.pages().some((p) => p !== d.page && p.col === to.col && p.row === to.row))
    for (const p of s.pages())
      if (p !== d.page && p.col === to.col && p.row >= to.row) moves.push({ id: p.id, col: p.col, row: p.row + 1 });
  s.keepAnchor(() => s.history.exec(new PlacePagesCommand('Move page', [], moves)));
  s.select([d.page.id]);
}

/** Pen / mouse input while page mode is on: press and drag a page to move it, drag elsewhere to pan, tap to pick. */
export function createPagesTool(s: PageModeCtx): Tool {
  const { doc, vp } = s;
  const tool: Tool = {
    id: 'pages',
    label: 'Pages',
    icon: 'page',
    ui: { color: false, sizes: false },
    activate() {},
    deactivate() {},
    down(pts: InputPoint[]) {
      const p = pts[0];
      if (!p) return;
      const hit = locate(doc, p);
      s.press = { start: { x: p.x, y: p.y }, last: vp.worldToScreen(p), page: hit?.page ?? null, moved: false };
    },
    move(pts: InputPoint[]) {
      const p = pts[pts.length - 1];
      const press = s.press;
      if (!p || !press) return;
      const sp = vp.worldToScreen(p);
      const s0 = vp.worldToScreen(press.start);
      if (!press.moved && Math.hypot(sp.x - s0.x, sp.y - s0.y) > PAGE_DRAG_SLOP) {
        press.moved = true;
        if (press.page) {
          s.drag = {
            page: press.page,
            at: p,
            thumb: renderPageToCanvas(doc, doc.pageIndex(press.page.id), 360, 1, s.deps.settings().additiveDark),
            target: null,
          };
          s.select(new Set([...s.selected, press.page.id]));
        }
      }
      if (s.drag) {
        s.drag.at = { x: p.x, y: p.y };
        s.drag.target = dropTarget(s, s.drag.page, s.drag.at);
        s.renderer.requestOverlay();
      } else if (press.moved) {
        vp.panBy(sp.x - press.last.x, sp.y - press.last.y);
        press.last = vp.worldToScreen(p);
      }
    },
    up(pts: InputPoint[]) {
      const press = s.press;
      s.press = null;
      if (!press) return;
      if (s.drag) {
        drop(s);
        return;
      }
      if (press.moved) vp.settle();
      else tapAt(s, pts[0] ?? press.start);
    },
    cancel() {
      s.press = null;
      if (s.drag) s.drag.thumb.width = s.drag.thumb.height = 0;
      s.drag = null;
      s.renderer.requestOverlay();
    },
  };
  return tool;
}

/** Page-mode overlay: the gap "+", free slots, selection, page numbers and the dragged page. */
export function drawPageOverlay(ctx: PageModeCtx, c: CanvasRenderingContext2D, view: Viewport): void {
  const px = 1 / view.zoom;
  const drag = ctx.drag;
  if (!drag) {
    const mark = ctx.gapMark;
    if (mark) {
      c.save();
      c.beginPath();
      c.arc(mark.x, mark.y, 16 * px, 0, Math.PI * 2);
      c.fillStyle = `rgb(${PAGE_ACCENT})`;
      c.fill();
      c.strokeStyle = '#fff';
      c.lineWidth = 2.5 * px;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(mark.x - 7 * px, mark.y);
      c.lineTo(mark.x + 7 * px, mark.y);
      c.moveTo(mark.x, mark.y - 7 * px);
      c.lineTo(mark.x, mark.y + 7 * px);
      c.stroke();
      c.restore();
    }
    for (const slot of slots(ctx)) {
      if (!slotShown(ctx, slot)) continue;
      const r = slot.rect;
      c.save();
      c.setLineDash([7 * px, 6 * px]);
      c.lineWidth = 1.5 * px;
      c.strokeStyle = 'rgba(127, 127, 127, 0.55)';
      c.strokeRect(r.x, r.y, r.w, r.h);
      const arm = Math.min(r.w, r.h) * 0.08;
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      c.setLineDash([]);
      c.lineWidth = 2.5 * px;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(cx - arm, cy);
      c.lineTo(cx + arm, cy);
      c.moveTo(cx, cy - arm);
      c.lineTo(cx, cy + arm);
      c.stroke();
      c.restore();
    }
  }
  const order = ctx.ordered();
  for (const p of ctx.pages()) {
    const r = ctx.rectOf(p);
    if (ctx.selected.has(p.id)) {
      c.save();
      c.fillStyle = `rgba(${PAGE_ACCENT}, 0.1)`;
      c.fillRect(r.x, r.y, r.w, r.h);
      c.lineWidth = 3 * px;
      c.strokeStyle = `rgb(${PAGE_ACCENT})`;
      c.strokeRect(r.x, r.y, r.w, r.h);
      c.restore();
    }
    const num = String(order.indexOf(p) + 1);
    c.save();
    c.font = `600 ${12 * px}px system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const bx = view.turnedRight ? r.x + r.w - 16 * px : view.turned ? r.x + 16 * px : r.x + r.w / 2;
    const by = view.turned ? r.y + r.h / 2 : r.y + r.h - 16 * px;
    c.fillStyle = ctx.selected.has(p.id) ? `rgb(${PAGE_ACCENT})` : 'rgba(60, 60, 67, 0.7)';
    c.beginPath();
    c.arc(bx, by, 11 * px, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#fff';
    c.translate(bx, by);
    if (view.turned) c.rotate(view.turnedRight ? -Math.PI / 2 : Math.PI / 2);
    c.fillText(num, 0, 0);
    c.restore();
  }
  if (drag) {
    const pr = ctx.rectOf(drag.page);
    if (drag.target) {
      const r = drag.target.rect;
      c.save();
      c.lineWidth = 3 * px;
      c.strokeStyle = `rgb(${PAGE_ACCENT})`;
      c.fillStyle = `rgba(${PAGE_ACCENT}, 0.12)`;
      c.fillRect(r.x, r.y, r.w, r.h);
      c.strokeRect(r.x, r.y, r.w, r.h);
      c.restore();
    }
    c.save();
    c.shadowColor = 'rgba(0, 0, 0, 0.35)';
    c.shadowBlur = 24;
    c.shadowOffsetY = 8;
    c.globalAlpha = 0.92;
    c.drawImage(drag.thumb, drag.at.x - pr.w / 2, drag.at.y - pr.h / 2, pr.w, pr.h);
    c.restore();
  }
}

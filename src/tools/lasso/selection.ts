// Lasso selection state and the pure-ish operations on it (bounds, loop picking, move/recolor/delete commands).
import { CompositeCommand } from '../../core/commands/composite.ts';
import { ReplaceItemsCommand, gridStep, transformStroke } from '../../core/commands/ink.ts';
import type { RemoveTarget } from '../../core/commands/ink.ts';
import { inflateRect, rectsIntersect, unionRect } from '../../core/geometry.ts';
import { strokePolyline } from '../../core/ink/shape.ts';
import { pageOrigin } from '../../core/layout.ts';
import { blendOf, glowHaze, isMarkerLayer, parsePaint } from '../../core/paint.ts';
import type { Command, Item, Point, Rect, StrokeItem } from '../../core/types.ts';
import type { ToolContext } from '../tool.ts';
import { insideFraction, touchesPolygon } from './polygon.ts';

export type LassoPhase = 'idle' | 'lasso' | 'move';

export interface LassoSelection {
  /** World bounds of the selected ink (follows a drag in progress). */
  bounds: Rect;
  count: number;
}

export interface SelectedStroke {
  pageId: string;
  index: number;
  item: StrokeItem;
}

/** Mutable state shared by the lasso tool and these helpers. */
export interface SelectionState {
  readonly ctx: ToolContext;
  /** pageId -> selected stroke ids. */
  sel: Map<string, Set<string>>;
  mode: LassoPhase;
  /** The loop being drawn (world coords). */
  path: Point[];
  /** Drag offset while moving (world units). */
  offset: Point;
}

/** Drag offset rounded to the coarsest knot grid of the selection, so the drop lands exactly where it is shown. */
export function snappedOffset(s: SelectionState): Point {
  let g = 0;
  for (const it of selectedStrokes(s)) g = Math.max(g, gridStep(it.item));
  return g === 0 ? s.offset : { x: Math.round(s.offset.x / g) * g, y: Math.round(s.offset.y / g) * g };
}

export function selectedStrokes(s: SelectionState): SelectedStroke[] {
  const out: SelectedStroke[] = [];
  for (const [pageId, ids] of s.sel) {
    const index = s.ctx.doc.pageIndex(pageId);
    const page = s.ctx.doc.getPage(pageId);
    if (page)
      for (const it of page.items) if (it.kind === 'stroke' && ids.has(it.id)) out.push({ pageId, index, item: it });
  }
  return out;
}

export function selectionBounds(s: SelectionState): Rect | null {
  let r: Rect | null = null;
  for (const it of selectedStrokes(s)) {
    const o = pageOrigin(s.ctx.doc, it.index);
    r = unionRect(r, { x: it.item.bbox.x + o.x, y: it.item.bbox.y + o.y, w: it.item.bbox.w, h: it.item.bbox.h });
  }
  return r;
}

export function selectionInfo(s: SelectionState): LassoSelection | null {
  const b = selectionBounds(s);
  if (!b) return null;
  const count = selectedStrokes(s).length;
  return { bounds: s.mode === 'move' ? { ...b, x: b.x + s.offset.x, y: b.y + s.offset.y } : b, count };
}

export function hitsSelection(s: SelectionState, p: Point, padPx: number): boolean {
  const b = selectionBounds(s);
  return !!b && rectsIntersect(inflateRect(b, padPx / s.ctx.vp.zoom), { x: p.x, y: p.y, w: 0, h: 0 });
}

/** Replaces the selection with the strokes the closed loop `s.path` picks (per the lasso settings). */
export function pickInLoop(s: SelectionState): void {
  s.sel = new Map();
  if (s.path.length < 3) return;
  let box: Rect | null = null;
  for (const p of s.path) box = unionRect(box, { x: p.x, y: p.y, w: 0, h: 0 });
  if (!box) return;
  const loopBox = box;
  s.ctx.doc.data.pages.forEach((page, index) => {
    const o = pageOrigin(s.ctx.doc, index);
    const local = s.path.map((p) => ({ x: p.x - o.x, y: p.y - o.y }));
    const lbox: Rect = { x: loopBox.x - o.x, y: loopBox.y - o.y, w: loopBox.w, h: loopBox.h };
    const ids = new Set<string>();
    for (const stroke of s.ctx.doc.queryRect(page.id, lbox)) {
      const pts = strokePolyline(stroke);
      const { mode, threshold } = s.ctx.settings().lasso;
      if (
        mode === 'touch'
          ? touchesPolygon(local, pts)
          : mode === 'contain'
            ? insideFraction(local, pts) >= 0.999
            : insideFraction(local, pts) >= threshold
      )
        ids.add(stroke.id);
    }
    if (ids.size > 0) s.sel.set(page.id, ids);
  });
}

/**
 * Runs one ReplaceItemsCommand per page (a CompositeCommand when several) rewriting each selected stroke; a stroke
 * `rewrite` returns null for stays as it is.
 */
function execPerPage(s: SelectionState, label: string, rewrite: (it: StrokeItem) => StrokeItem | null): void {
  const cmds: Command[] = [];
  for (const [pageId, ids] of s.sel) {
    const repl = new Map<string, Item[]>();
    const page = s.ctx.doc.getPage(pageId);
    for (const it of page?.items ?? []) {
      if (it.kind !== 'stroke' || !ids.has(it.id)) continue;
      const next = rewrite(it);
      if (next) repl.set(it.id, [next]);
    }
    if (repl.size > 0) cmds.push(new ReplaceItemsCommand(label, pageId, repl));
  }
  if (cmds.length === 1) s.ctx.history.exec(cmds[0]);
  else if (cmds.length > 1) s.ctx.history.exec(new CompositeCommand(label, cmds));
}

/**
 * Recolors the selected pen ink; markers keep their color. A glow color ("#core+#ring") also recolors the ring and
 * haze of glow strokes; a plain color recolors normal ink only.
 */
export function recolorSelection(s: SelectionState, color: string): void {
  const p = parsePaint(color);
  execPerPage(s, 'Recolor', (it) => {
    const layer = blendOf(it.color);
    if (isMarkerLayer(layer)) return null;
    const next =
      layer === 'normal'
        ? p.ring
          ? p.hex
          : color
        : !p.ring
          ? null
          : layer === 'glow'
            ? `${p.ring}/glow`
            : glowHaze(p.ring, layer === 'glowadd');
    return next && next !== it.color ? transformStroke(it, 0, 0, next) : null;
  });
}

export function hiddenIds(s: SelectionState): Set<string> {
  const ids = new Set<string>();
  for (const page of s.sel.values()) for (const id of page) ids.add(id);
  return ids;
}

export function deleteTargets(s: SelectionState): RemoveTarget[] {
  return [...s.sel].map(([pageId, ids]) => ({ pageId, ids: [...ids] }));
}

/** The selection without ids (or pages) that no longer exist. */
export function prunedSelection(s: SelectionState): Map<string, Set<string>> {
  const next = new Map<string, Set<string>>();
  for (const [pageId, ids] of s.sel) {
    const page = s.ctx.doc.getPage(pageId);
    if (!page) continue;
    const alive = new Set(page.items.filter((it) => ids.has(it.id)).map((it) => it.id));
    if (alive.size > 0) next.set(pageId, alive);
  }
  return next;
}

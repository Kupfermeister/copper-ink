import { RemoveItemsCommand } from '../core/commands/ink.ts';
import { Emitter } from '../core/emitter.ts';
import { inflateRect, unionRect } from '../core/geometry.ts';
import { pageOrigin } from '../core/layout.ts';
import { BLEND_ORDER, GLOW_RING, inkLayers, isGlowPaint } from '../core/paint.ts';
import type { InkLayer, LiveInk, Point, Rect, StrokeItem, Unsub } from '../core/types.ts';
import { itemShape, paintItem } from '../render/strokes.ts';
import { commitMoveAcross, deleteMarkers, duplicateSelection, hasMarkers } from './lasso/actions.ts';
import {
  deleteTargets,
  hiddenIds,
  hitsSelection,
  pickInLoop,
  prunedSelection,
  recolorSelection,
  selectedStrokes,
  selectionInfo,
  snappedOffset,
} from './lasso/selection.ts';
import type { LassoSelection, SelectionState } from './lasso/selection.ts';
import type { InputPoint, Tool, ToolContext, ToolSpec } from './tool.ts';

export type { LassoSelection } from './lasso/selection.ts';

export const LASSO_SPEC: ToolSpec = { id: 'lasso', label: 'Lasso', icon: 'lasso' };

interface Moving {
  item: StrokeItem;
  origin: Point;
  clip: Rect | null;
}

/** Selected strokes of one ink layer while they are dragged: drawn in that layer, shifted by the drag offset. */
export class MoveInk implements LiveInk {
  readonly layer: InkLayer;
  readonly items: Moving[];
  readonly offset: () => Point;
  private shown: Rect | null;

  constructor(layer: InkLayer, items: Moving[], offset: () => Point) {
    this.layer = layer;
    this.items = items;
    this.offset = offset;
    this.shown = null;
  }

  rect(): Rect | null {
    const o = this.offset();
    let r: Rect | null = null;
    for (const m of this.items)
      r = unionRect(r, {
        x: m.item.bbox.x + m.origin.x + o.x,
        y: m.item.bbox.y + m.origin.y + o.y,
        w: m.item.bbox.w,
        h: m.item.bbox.h,
      });
    return r;
  }

  update(): Rect | null {
    const r = this.rect();
    const prev = this.shown;
    this.shown = r;
    if (prev && r && prev.x === r.x && prev.y === r.y) return null;
    return prev && r ? unionRect(prev, r) : (r ?? prev);
  }

  animating(): boolean {
    return false;
  }

  bounds(): Rect | null {
    return this.shown ?? this.rect();
  }

  draw(ctx: CanvasRenderingContext2D, _vp?: unknown, layer: InkLayer = this.layer): void {
    const o = this.offset();
    for (const m of this.items) {
      ctx.save();
      // The page clip stays where the page is; the ink moves inside it (as it will once committed there).
      if (m.clip) {
        ctx.beginPath();
        ctx.rect(m.clip.x, m.clip.y, m.clip.w, m.clip.h);
        ctx.clip();
      }
      ctx.translate(m.origin.x + o.x, m.origin.y + o.y);
      paintItem(ctx, m.item, layer);
      ctx.restore();
    }
  }
}

/** Taps and drags shorter than this (screen px) don't move the selection. */
export const MOVE_SLOP_PX = 3;
export const HIT_PAD_PX = 14;
export const LASSO_ACCENT = '59, 130, 246';

export interface LassoTool extends Tool {
  hasSelection(): boolean;
  /** World point lies on (or near) the selection bounds. */
  hits(p: Point): boolean;
  selection(): LassoSelection | null;
  clearSelection(): void;
  deleteSelection(): void;
  /** Copies the selection (a little offset) and selects the copies. */
  duplicateSelection(): void;
  hasMarkers(): boolean;
  /** Deletes only the highlighter strokes of the selection. */
  deleteMarkers(): void;
  recolor(color: string): void;
  onSelection(fn: (s: LassoSelection | null) => void): Unsub;
}

/** Lasso (tool id 'lasso'): draw a loop around ink to select it, drag the selection to move it, pick a color to recolor it. */
export function createLassoTool(ctx: ToolContext): LassoTool {
  const changes = new Emitter<LassoSelection | null>();
  const st: SelectionState = { ctx, sel: new Map(), mode: 'idle', path: [], offset: { x: 0, y: 0 } };
  let grab: Point = { x: 0, y: 0 };
  let active = false;
  let unsubDoc: Unsub | null = null;
  let unsubOverlay: Unsub | null = null;
  let movers: MoveInk[] = [];
  /** True while recolor() runs its commands: the doc listener must not prune/notify then. */
  let recoloring = false;
  const snapped = (): Point => snappedOffset(st);
  const info = (): LassoSelection | null => selectionInfo(st);
  const notify = (): void => changes.emit(info());

  const draw = (c: CanvasRenderingContext2D, vp: { zoom: number }): void => {
    const px = 1 / vp.zoom;
    const items = selectedStrokes(st);
    const so = st.mode === 'move' ? snapped() : { x: 0, y: 0 };
    for (const s of items) {
      const o = pageOrigin(ctx.doc, s.index);
      c.save();
      c.translate(o.x + so.x, o.y + so.y);
      c.globalAlpha = 0.22;
      c.strokeStyle = `rgb(${LASSO_ACCENT})`;
      c.lineWidth = (isGlowPaint(s.item.color) ? s.item.width * GLOW_RING : s.item.width) + 7 * px;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.stroke(itemShape(s.item).line);
      c.restore();
    }
    const b = info()?.bounds;
    if (b && st.mode !== 'lasso') {
      const r = inflateRect(b, 6 * px);
      c.save();
      c.setLineDash([5 * px, 4 * px]);
      c.lineWidth = 1.25 * px;
      c.strokeStyle = `rgba(${LASSO_ACCENT}, 0.9)`;
      c.strokeRect(r.x, r.y, r.w, r.h);
      c.restore();
    }
    const path = st.path;
    if (st.mode === 'lasso' && path.length > 1) {
      c.save();
      c.beginPath();
      c.moveTo(path[0].x, path[0].y);
      for (let i = 1; i < path.length; i++) c.lineTo(path[i].x, path[i].y);
      c.closePath();
      c.fillStyle = `rgba(${LASSO_ACCENT}, 0.08)`;
      c.fill();
      c.setLineDash([6 * px, 5 * px]);
      c.lineWidth = 1.5 * px;
      c.lineCap = 'round';
      c.strokeStyle = `rgba(${LASSO_ACCENT}, 0.95)`;
      c.stroke();
      c.restore();
    }
  };

  function show(): void {
    const want = st.sel.size > 0 || st.mode === 'lasso';
    if (want && !unsubOverlay) unsubOverlay = ctx.renderer.addOverlay(draw);
    else if (!want && unsubOverlay) {
      unsubOverlay();
      unsubOverlay = null;
    }
    ctx.renderer.requestOverlay();
  }

  function startMovers(): void {
    const byLayer = new Map<InkLayer, Moving[]>();
    for (const s of selectedStrokes(st)) {
      // A glow stroke moves on each of its layers.
      for (const l of inkLayers(s.item.color)) {
        let list = byLayer.get(l);
        if (!list) byLayer.set(l, (list = []));
        // No page clip: a drag may carry ink onto another page.
        list.push({ item: s.item, origin: pageOrigin(ctx.doc, s.index), clip: null });
      }
    }
    movers = BLEND_ORDER.filter((l) => byLayer.has(l)).map((l) => new MoveInk(l, byLayer.get(l) ?? [], snapped));
    for (const m of movers) ctx.renderer.addLive(m);
  }

  function stopMovers(): void {
    for (const m of movers) ctx.renderer.removeLive(m);
    movers = [];
  }

  function clear(): void {
    const had = st.sel.size > 0;
    st.sel = new Map();
    st.mode = 'idle';
    st.path = [];
    st.offset = { x: 0, y: 0 };
    ctx.renderer.setHidden(new Set());
    show();
    if (had) notify();
  }

  const hits = (p: Point): boolean => hitsSelection(st, p, HIT_PAD_PX);

  const tool: LassoTool = {
    id: 'lasso',
    label: 'Lasso',
    icon: 'lasso',
    ui: { color: true, sizes: false },
    activate() {
      active = true;
      unsubDoc = ctx.doc.onChange(() => {
        // Drop ids that no longer exist (undo, erase); keep the selection alive across a move.
        if (st.sel.size === 0 || st.mode === 'move' || recoloring) return;
        st.sel = prunedSelection(st);
        show();
        notify();
      });
    },
    deactivate() {
      active = false;
      unsubDoc?.();
      unsubDoc = null;
      clear();
    },
    down(pts: InputPoint[]) {
      const p = pts[0];
      if (!p) return;
      if (st.sel.size > 0 && hits(p)) {
        st.mode = 'move';
        grab = { x: p.x, y: p.y };
        st.offset = { x: 0, y: 0 };
        ctx.renderer.setHidden(hiddenIds(st));
        startMovers();
      } else {
        const had = st.sel.size > 0;
        st.sel = new Map();
        if (had) notify();
        st.mode = 'lasso';
        st.path = pts.map((q) => ({ x: q.x, y: q.y }));
      }
      show();
    },
    move(pts: InputPoint[]) {
      const p = pts[pts.length - 1];
      if (!p) return;
      if (st.mode === 'lasso') for (const q of pts) st.path.push({ x: q.x, y: q.y });
      else if (st.mode === 'move') {
        st.offset = { x: p.x - grab.x, y: p.y - grab.y };
        notify();
        ctx.renderer.requestFrame();
      }
      ctx.renderer.requestOverlay();
    },
    up(pts: InputPoint[]) {
      if (st.mode === 'lasso') {
        for (const q of pts) st.path.push({ x: q.x, y: q.y });
        pickInLoop(st);
        st.mode = 'idle';
        st.path = [];
        show();
        notify();
      } else if (st.mode === 'move') {
        if (Math.hypot(st.offset.x, st.offset.y) * ctx.vp.zoom > MOVE_SLOP_PX) commitMoveAcross(st);
        stopMovers();
        st.mode = 'idle';
        st.offset = { x: 0, y: 0 };
        ctx.renderer.setHidden(new Set());
        show();
        notify();
      }
    },
    cancel() {
      if (!active && st.mode === 'idle') return;
      if (st.mode === 'move') {
        stopMovers();
        ctx.renderer.setHidden(new Set());
      }
      st.mode = 'idle';
      st.path = [];
      st.offset = { x: 0, y: 0 };
      show();
      notify();
    },
    hasSelection: () => st.sel.size > 0,
    hits: (p) => st.sel.size > 0 && hits(p),
    selection: info,
    clearSelection: clear,
    deleteSelection() {
      const targets = deleteTargets(st);
      if (targets.length === 0) return;
      st.sel = new Map();
      ctx.history.exec(new RemoveItemsCommand(targets));
      show();
      notify();
    },
    duplicateSelection() {
      if (st.sel.size === 0) return;
      recoloring = true;
      duplicateSelection(st);
      recoloring = false;
      show();
      notify();
    },
    hasMarkers: () => hasMarkers(st),
    deleteMarkers() {
      recoloring = true;
      deleteMarkers(st);
      recoloring = false;
      show();
      notify();
    },
    recolor(color: string) {
      recoloring = true;
      recolorSelection(st, color);
      recoloring = false;
      ctx.renderer.requestOverlay();
    },
    onSelection: (fn) => changes.on(fn),
    // Editor hooks (replace its former identity checks): a finger on the selection drags it; dismiss clears it.
    fingerCapture: (screenPt) => (tool.hits(ctx.vp.screenToWorld(screenPt)) ? tool : null),
    dismiss: () => clear(),
  };
  return tool;
}

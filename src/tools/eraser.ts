import type { InkLayer, Item, LiveInk, Point, Rect, StrokeItem, Unsub } from '../core/types.ts';
import { CompositeCommand } from '../core/commands/composite.ts';
import { RemoveItemsCommand, ReplaceItemsCommand } from '../core/commands/ink.ts';
import { newId } from '../core/doc.ts';
import { inflateRect } from '../core/geometry.ts';
import { cutPoints, strokeHitsCapsule } from '../core/ink/capsule.ts';
import { ARC_STEPS, cutFill } from '../core/ink/fillCut.ts';
import { fitKnots } from '../core/ink/fit.ts';
import { computeStrokeBBox, strokePolyline } from '../core/ink/shape.ts';
import { locate, pageOrigin, pageRect } from '../core/layout.ts';
import { blendOf, inkLayers, inkWidth } from '../core/paint.ts';
import { paintShape, polylineShape } from '../render/strokes.ts';
import { FadeInk } from './eraser/fade.ts';
import { fitTolerance } from './pen/fitting.ts';
import type { InputPoint, Tool, ToolContext, ToolSpec } from './tool.ts';

/** Static description consumed by builtin.ts (sizeRange = the bundle's SIZE_RANGE.eraser). */
export const ERASER_SPEC: ToolSpec = { id: 'eraser', label: 'Eraser', icon: 'eraser', sizeRange: [4, 80] };

export const EMPTY_IDS: ReadonlySet<string> = new Set();

/**
 * A stroke being cut: the committed stroke is hidden and what is left of it (pieces of its dense polyline, local
 * coords) is drawn live in its own layer.
 */
export class CutInk implements LiveInk {
  readonly pageId: string;
  readonly origin: Point;
  readonly clip: Rect | null;
  readonly stroke: StrokeItem;
  changed: boolean;
  readonly layer: InkLayer;
  readonly layers: readonly InkLayer[];
  pieces: number[][];
  readonly world: Rect;

  constructor(pageId: string, origin: Point, clip: Rect | null, stroke: StrokeItem) {
    this.pageId = pageId;
    this.origin = origin;
    this.clip = clip;
    this.stroke = stroke;
    this.changed = true;
    this.layer = blendOf(stroke.color);
    this.layers = inkLayers(stroke.color);
    this.pieces = [Array.from(strokePolyline(stroke))];
    const b = stroke.bbox;
    this.world = { x: b.x + origin.x, y: b.y + origin.y, w: b.w, h: b.h };
  }

  touch(): void {
    this.changed = true;
  }

  update(): Rect | null {
    if (!this.changed) return null;
    this.changed = false;
    return this.world;
  }

  animating(): boolean {
    return false;
  }

  bounds(): Rect {
    return this.world;
  }

  draw(ctx: CanvasRenderingContext2D, _vp?: unknown, layer: InkLayer = this.layer): void {
    if (this.clip) {
      ctx.beginPath();
      ctx.rect(this.clip.x, this.clip.y, this.clip.w, this.clip.h);
      ctx.clip();
    }
    ctx.translate(this.origin.x, this.origin.y);
    for (const p of this.pieces)
      paintShape(ctx, polylineShape(p, p.length / 2, this.stroke, this.stroke.brush === 'fill'), this.stroke, 1, layer);
  }
}

/** Length of a flat xy polyline (a closed fill outline: its perimeter). */
export function pieceLength(p: readonly number[]): number {
  let d = 0;
  for (let i = 2; i < p.length; i += 2) d += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  return d;
}

interface Candidate {
  i: number;
  pageId: string;
  /** Segment ends in page-local coords. */
  la: Point;
  lb: Point;
  s: StrokeItem;
}

/**
 * Eraser (tool id 'eraser'). ToolSettings.eraseMode 'object' removes whole strokes, 'precise' cuts them exactly at the
 * eraser's edge (the pieces are refitted as new strokes on commit).
 */
export function createEraserTool(ctx: ToolContext): Tool {
  const hits = new Map<string, Set<string>>();
  const hitIds = new Set<string>();
  const cuts = new Map<string, CutInk>();
  /** Strokes the object eraser took, fading out (they outlive the gesture). */
  const fades = new Set<FadeInk>();
  const faded = (ink: FadeInk): void => {
    fades.delete(ink);
    ctx.renderer.removeLive(ink);
  };
  let last: InputPoint | null = null;
  let cursor: InputPoint | null = null;
  let active = false;
  let mode: 'object' | 'precise' = 'object';
  /** The tip erases highlighter ink only. */
  let markersOnly = false;
  /** Precise tips: leftover pieces at most this long (screen px) go with the eraser. */
  let crumbsPx = 0;
  /** Precise tips: points per turn of the outline a fill gets round the eraser. */
  let fillSteps = ARC_STEPS;
  let unsubRing: Unsub | null = null;

  const radius = (): number => ctx.toolSettings('eraser').size / ctx.vp.zoom;

  const ring = (c: CanvasRenderingContext2D, vp: { zoom: number }): void => {
    if (!cursor) return;
    c.beginPath();
    c.arc(cursor.x, cursor.y, radius(), 0, Math.PI * 2);
    c.fillStyle = 'rgba(128, 128, 128, 0.12)';
    c.fill();
    c.lineWidth = 1 / vp.zoom;
    c.strokeStyle = 'rgba(80, 80, 80, 0.6)';
    c.stroke();
  };

  function pagesOf(a: Point, b: Point): Set<number> {
    const { doc } = ctx;
    const out = new Set<number>();
    if (doc.layout === 'canvas') out.add(0);
    else {
      const la = locate(doc, a);
      const lb = locate(doc, b);
      if (la) out.add(la.index);
      if (lb) out.add(lb.index);
    }
    return out;
  }

  function* candidates(a: Point, b: Point): Generator<Candidate> {
    const r = radius();
    for (const i of pagesOf(a, b)) {
      const page = ctx.doc.data.pages[i];
      const o = pageOrigin(ctx.doc, i);
      const la = { x: a.x - o.x, y: a.y - o.y };
      const lb = { x: b.x - o.x, y: b.y - o.y };
      const box = inflateRect(
        { x: Math.min(la.x, lb.x), y: Math.min(la.y, lb.y), w: Math.abs(la.x - lb.x), h: Math.abs(la.y - lb.y) },
        r,
      );
      for (const s of ctx.doc.queryRect(page.id, box))
        if (!markersOnly || s.brush === 'highlighter') yield { i, pageId: page.id, la, lb, s };
    }
  }

  function eraseObjects(a: Point, b: Point): boolean {
    let changed = false;
    for (const { i, pageId, la, lb, s } of candidates(a, b)) {
      if (hitIds.has(s.id) || !strokeHitsCapsule(s, la, lb, radius())) continue;
      const fade = new FadeInk(s, pageOrigin(ctx.doc, i), pageRect(ctx.doc, i), performance.now(), faded);
      fades.add(fade);
      ctx.renderer.addLive(fade);
      let set = hits.get(pageId);
      if (!set) hits.set(pageId, (set = new Set()));
      set.add(s.id);
      hitIds.add(s.id);
      changed = true;
    }
    return changed;
  }

  function erasePrecise(a: Point, b: Point): boolean {
    let changed = false;
    for (const { i, pageId, la, lb, s } of candidates(a, b)) {
      const reach = radius() + s.width / 2;
      let cut = cuts.get(s.id);
      const next: number[][] = [];
      let hit = false;
      for (const piece of cut ? cut.pieces : [Array.from(strokePolyline(s))]) {
        // A fill keeps outlines that go round the eraser (cut through, it falls apart into fills); lines into pieces.
        const parts = s.brush === 'fill' ? cutFill(piece, la, lb, reach, fillSteps) : cutPoints(piece, la, lb, reach);
        if (parts) {
          hit = true;
          next.push(...parts);
        } else next.push(piece);
      }
      if (hit) {
        if (!cut) {
          cut = new CutInk(pageId, pageOrigin(ctx.doc, i), pageRect(ctx.doc, i), s);
          cuts.set(s.id, cut);
          ctx.renderer.addLive(cut);
          changed = true;
        }
        const crumb = crumbsPx / ctx.vp.zoom;
        cut.pieces = next.filter((p) => (p.length > 2 || s.knots.length === 2) && (crumb <= 0 || pieceLength(p) > crumb));
        cut.touch();
      }
    }
    return changed;
  }

  function feed(pts: InputPoint[]): void {
    let changed = false;
    for (const p of pts) {
      const from = last ?? p;
      changed = (mode === 'object' ? eraseObjects(from, p) : erasePrecise(from, p)) || changed;
      last = p;
    }
    if (pts.length > 0) cursor = pts[pts.length - 1];
    if (changed) ctx.renderer.setHidden(new Set(mode === 'object' ? hitIds : cuts.keys()));
    ctx.renderer.requestOverlay();
    ctx.renderer.requestFrame();
  }

  function reset(): void {
    active = false;
    hits.clear();
    hitIds.clear();
    for (const cut of cuts.values()) ctx.renderer.removeLive(cut);
    cuts.clear();
    last = cursor = null;
    ctx.renderer.setHidden(EMPTY_IDS);
    unsubRing?.();
    unsubRing = null;
  }

  function refit(cut: CutInk, piece: number[], index: number): StrokeItem {
    const s = cut.stroke;
    const step = 2 ** -s.prec;
    const tol = Math.max(fitTolerance(s.width, Math.max(1, ctx.vp.zoom), ctx.settings().stroke), step);
    const fit = fitKnots(piece, piece.length / 2, [], tol, step);
    return {
      ...s,
      id: index === 0 ? s.id : newId(),
      knots: fit.knots,
      corners: fit.corners,
      bbox: computeStrokeBBox(fit.knots, fit.corners, inkWidth(s.color, s.width)),
    };
  }

  function commitCuts(): void {
    const byPage = new Map<string, Map<string, Item[]>>();
    for (const [id, cut] of cuts) {
      let reps = byPage.get(cut.pageId);
      if (!reps) byPage.set(cut.pageId, (reps = new Map()));
      reps.set(
        id,
        cut.pieces.map((p, i) => refit(cut, p, i)),
      );
    }
    const cmds = [...byPage].map(([pageId, reps]) => new ReplaceItemsCommand('Erase', pageId, reps));
    if (cmds.length === 1) ctx.history.exec(cmds[0]);
    else if (cmds.length > 1) ctx.history.exec(new CompositeCommand('Erase', cmds));
  }

  return {
    id: 'eraser',
    label: 'Eraser',
    icon: 'eraser',
    ui: { color: false, sizes: true },
    activate() {},
    deactivate() {
      this.cancel();
    },
    down(pts) {
      reset();
      active = true;
      mode = ctx.toolSettings('eraser').eraseMode === 'precise' ? 'precise' : 'object';
      markersOnly = ctx.toolSettings('eraser').eraseMarkers === true;
      crumbsPx = ctx.toolSettings('eraser').eraseCrumbs ?? 0;
      fillSteps = ctx.toolSettings('eraser').eraseFillSteps ?? ARC_STEPS;
      unsubRing = ctx.renderer.addOverlay(ring);
      feed(pts);
    },
    move(pts) {
      if (active) feed(pts);
    },
    up(pts) {
      if (!active) return;
      feed(pts);
      if (mode === 'object') {
        const targets = [...hits].map(([pageId, ids]) => ({ pageId, ids: [...ids] }));
        if (targets.length > 0) ctx.history.exec(new RemoveItemsCommand(targets));
      } else commitCuts();
      reset();
    },
    cancel() {
      if (!active) return;
      // Nothing was erased: the strokes come back at once.
      for (const f of fades) ctx.renderer.removeLive(f);
      fades.clear();
      reset();
    },
  };
}

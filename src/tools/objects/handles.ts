// Shared state of the objects tool, plus hit testing, moving/resizing and the selection overlay.
import type { Page, Point, Rect, Unsub } from '../../core/types.ts';
import { locate, pageOrigin, turnsRight } from '../../core/layout.ts';
import { contentSize, objectsOf, type PageObject, type TextObject } from '../../core/objects.ts';
import { drawObject } from '../../render/pageObjects.ts';
import { layoutText } from '../../render/textLayout.ts';
import type { ToolContext, Viewport } from '../tool.ts';

export const HANDLE_PX = 22;
export const MIN_OBJECT_SIZE = 16;
export const OBJECTS_ACCENT = '59, 130, 246';

export type ObjectsMode = 'objects' | 'image';

export interface ObjectSelection {
  pageId: string;
  id: string;
}

export interface ObjectPress {
  start: Point;
  moved: boolean;
  pageId: string | null;
  hit: PageObject | null;
  resize: boolean;
}

export interface ObjectDrag {
  o: PageObject;
  page: Page;
}

export interface TextEditorState {
  area: HTMLDivElement;
  pageId: string;
  o: TextObject;
  isNew: boolean;
}

export interface ObjectHit {
  pageId: string;
  o: PageObject | null;
  resize: boolean;
}

/** The objects tool's closure state and helpers, shared with its helper files. */
export interface ObjectsEnv {
  ctx: ToolContext;
  root: HTMLElement;
  selected: ObjectSelection | null;
  press: ObjectPress | null;
  drag: ObjectDrag | null;
  unsubOverlay: Unsub | null;
  editor: TextEditorState | null;
  mode: ObjectsMode;
  /** Going from one of the two tools to the other keeps the selection. */
  keeping: boolean;
  W(): number;
  H(): number;
  current(): { page: Page; o: PageObject } | null;
  write(label: string, page: Page, next: readonly PageObject[]): void;
  replace(page: Page, o: PageObject, label: string): void;
  /** Redraws the overlay and tells the toolbar. */
  changed(): void;
  select(sel: ObjectSelection | null): void;
  /** Touching an object of the other kind brings its tool. */
  bringTool(id: ObjectsMode): void;
}

/** Real text height, so the box hugs the text. */
export function fitted(env: ObjectsEnv, o: TextObject, page: Page): TextObject {
  const h = layoutText(o, page, env.W(), env.H()).height;
  if (o.turned && turnsRight()) return { ...o, w: h };
  return o.turned ? { ...o, x: o.x + o.w - h, w: h } : { ...o, h };
}

/** The handle sits at the box's bottom right as seen on screen. */
export const handleOf = (o: PageObject): Point =>
  o.turned && turnsRight()
    ? { x: o.x + o.w, y: o.y }
    : o.turned
      ? { x: o.x, y: o.y + o.h }
      : { x: o.x + o.w, y: o.y + o.h };

export function hitAt(env: ObjectsEnv, w: Point): ObjectHit | null {
  const { doc, vp } = env.ctx;
  const at = locate(doc, w);
  if (!at) return null;
  const l = at.local;
  const cur = env.current();
  if (cur && cur.page.id === at.page.id) {
    const h = handleOf(cur.o);
    if (Math.hypot(h.x - l.x, h.y - l.y) * vp.zoom < HANDLE_PX) return { pageId: at.page.id, o: cur.o, resize: true };
  }
  const list = objectsOf(at.page);
  for (let i = list.length - 1; i >= 0; i--) {
    const o = list[i];
    if (l.x >= o.x && l.x <= o.x + o.w && l.y >= o.y && l.y <= o.y + o.h) return { pageId: at.page.id, o, resize: false };
  }
  return { pageId: at.page.id, o: null, resize: false };
}

/** Overlay: the object being dragged, the dashed frame and the resize knob. */
export function drawSelection(env: ObjectsEnv, c: CanvasRenderingContext2D, view: Viewport): void {
  const { doc } = env.ctx;
  const px = 1 / view.zoom;
  const s =
    env.drag ??
    (() => {
      const cur = env.current();
      return cur && !env.editor ? cur : null;
    })();
  if (!s) return;
  const org = pageOrigin(doc, doc.pageIndex(s.page.id));
  c.save();
  c.translate(org.x, org.y);
  // Screen-sized picture while dragging: the full photo every frame made moving it lag.
  if (env.drag) drawObject(c, env.drag.o, env.drag.page, env.W(), env.H(), undefined, view.zoom * env.ctx.vp.dpr);
  c.lineWidth = 1.5 * px;
  c.strokeStyle = `rgb(${OBJECTS_ACCENT})`;
  c.setLineDash([5 * px, 4 * px]);
  c.strokeRect(s.o.x, s.o.y, s.o.w, s.o.h);
  c.setLineDash([]);
  const h = handleOf(s.o);
  c.beginPath();
  c.arc(h.x, h.y, 8 * px, 0, Math.PI * 2);
  c.fillStyle = '#fff';
  c.fill();
  c.stroke();
  c.restore();
}

/** A world rect (page-local + origin) as a box on screen. */
export function screenBox(env: ObjectsEnv, page: Page, r: Rect): Rect {
  const { doc, vp } = env.ctx;
  const org = pageOrigin(doc, doc.pageIndex(page.id));
  const v = vp.viewRect({ x: r.x + org.x, y: r.y + org.y, w: r.w, h: r.h });
  return { x: (v.x - vp.x) * vp.zoom, y: (v.y - vp.y) * vp.zoom, w: v.w * vp.zoom, h: v.h * vp.zoom };
}

/** `o` moved (or resized at its handle) by the pointer going from `from` to `to`. */
export function dragged<T extends PageObject>(o: T, from: Point, to: Point, resize: boolean): T {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (!resize) return { ...o, x: o.x + dx, y: o.y + dy };
  // Width and height as seen on screen; the opposite corner stays.
  const c = contentSize(o);
  const right = o.turned && turnsRight();
  let cw = Math.max(MIN_OBJECT_SIZE, c.w + (right ? -dy : o.turned ? dy : dx));
  let ch = Math.max(MIN_OBJECT_SIZE, c.h + (right ? dx : o.turned ? -dx : dy));
  if (o.type === 'image') {
    const k = Math.max(cw / c.w, ch / c.h);
    cw = c.w * k;
    ch = c.h * k;
  }
  if (right) return { ...o, y: o.y + o.h - cw, w: ch, h: cw };
  return o.turned ? { ...o, x: o.x + o.w - ch, w: ch, h: cw } : { ...o, w: cw, h: ch };
}

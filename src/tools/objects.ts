// Text fields and images (tool ids 'objects' and 'image'): tap to add or select, drag to move, handle to resize.
import type { Page, Point, Rect } from '../core/types.ts';
import { inflateRect } from '../core/geometry.ts';
import { locate, pageOrigin } from '../core/layout.ts';
import { objectsHidden, objectsOf, SetObjectsCommand, type PageObject } from '../core/objects.ts';
import type { Tool, ToolContext } from './tool.ts';
import { dragged, drawSelection, fitted, hitAt, type ObjectsEnv, type ObjectsMode } from './objects/handles.ts';
import { addImage as addImageTo, type ImageSource } from './objects/images.ts';
import { buildOptions as buildBar, optionsKey as barKey } from './objects/objectBar.ts';
import { commitEditor, editText, linkAtScreen as linkIn, newTextAt, openEditor, styleEditor } from './objects/textEditor.ts';

export { HANDLE_PX, MIN_OBJECT_SIZE, OBJECTS_ACCENT } from './objects/handles.ts';
export { IMAGE_MAX_PX } from './objects/images.ts';

export const OBJECT_DRAG_SLOP = 4;

export interface ObjectsTool extends Tool {
  /** A finger tap at a screen point. */
  tapAt(screen: Point): void;
  /** A finger landing on the selected object drags it; anywhere else it pans. */
  capture(screen: Point): Tool | null;
  addImage(root: HTMLElement, pageId: string, from?: ImageSource): Promise<void>;
  recolor(color: string): void;
  /** Called when the selection or what it can do changed. */
  onChanged: () => void;
  /** Asks for the other of the two tools (selecting an object of the other kind); the selection survives. */
  switchTo: (id: ObjectsMode) => void;
  /** The image tool: same objects, its own idea of what a tap on the empty page means. */
  readonly imageTool: Tool;
  /** `optionsKey` changes when the toolbar's controls (`buildOptions`) should be rebuilt. */
  optionsKey(): string;
  buildOptions(into: HTMLElement): void;
  /** The Obsidian link at a screen point, if a text has one there. */
  linkAtScreen(screen: Point): string | null;
  clear(): void;
  destroy(): void;
}

/**
 * Tap the page: new text field. Tap an object: select it; tap it again: edit the text. Drag moves, the corner handle
 * resizes. The toolbar's second row has the rest.
 */
export function createObjectsTool(ctx: ToolContext, root: HTMLElement): ObjectsTool {
  const { doc, vp, renderer } = ctx;
  /** World rect of an object (only that area is redrawn when it is picked up or put down). */
  const area = (pageId: string, o: PageObject): Rect => {
    const org = pageOrigin(doc, doc.pageIndex(pageId));
    return inflateRect({ x: o.x + org.x, y: o.y + org.y, w: o.w, h: o.h }, 4);
  };
  const env: ObjectsEnv = {
    ctx,
    root,
    selected: null,
    press: null,
    drag: null,
    unsubOverlay: null,
    editor: null,
    mode: 'objects',
    keeping: false,
    W: () => doc.data.pageWidth,
    H: () => doc.data.pageHeight,
    current: () => {
      const sel = env.selected;
      if (!sel) return null;
      const page = doc.getPage(sel.pageId);
      const o = page && objectsOf(page).find((x) => x.id === sel.id);
      return page && o ? { page, o } : null;
    },
    write: (label, page, next) => {
      ctx.history.exec(new SetObjectsCommand(label, page.id, next));
    },
    replace: (page, o, label) =>
      env.write(
        label,
        page,
        objectsOf(page).map((x) => (x.id === o.id ? o : x)),
      ),
    changed: () => {
      renderer.requestOverlay();
      tool.onChanged();
    },
    select: (sel) => {
      env.selected = sel;
      env.changed();
    },
    bringTool: (id) => {
      if (id !== env.mode) {
        env.keeping = true;
        tool.switchTo(id);
        env.keeping = false;
        env.changed();
      }
    },
  };
  const draw = (c: CanvasRenderingContext2D, view: typeof vp): void => drawSelection(env, c, view);

  function tap(w: Point): void {
    commitEditor(env);
    const hit = hitAt(env, w);
    if (!hit) {
      env.select(null);
      return;
    }
    if (hit.o) {
      const page = doc.getPage(hit.pageId) as Page;
      const kind: ObjectsMode = hit.o.type === 'text' ? 'objects' : 'image';
      if (env.selected?.id === hit.o.id && hit.o.type === 'text' && env.mode === 'objects') openEditor(env, page, hit.o, false);
      else {
        env.select({ pageId: hit.pageId, id: hit.o.id });
        env.bringTool(kind);
      }
    } else if (env.selected) env.select(null);
    else if (env.mode === 'objects') {
      const at = locate(doc, w);
      if (at) newTextAt(env, at.page.id, at.local);
    }
  }

  function start(mode: ObjectsMode): void {
    env.mode = mode;
    if (env.unsubOverlay == null) env.unsubOverlay = renderer.addOverlay(draw);
    env.changed();
  }

  function stop(): void {
    if (env.keeping) return;
    tool.clear();
    env.unsubOverlay?.();
    env.unsubOverlay = null;
  }

  const tool: ObjectsTool = {
    id: 'objects',
    label: 'Text',
    icon: 'text',
    ui: { color: true, sizes: false },
    activate() {
      start('objects');
    },
    deactivate() {
      stop();
    },
    down(pts) {
      const p = pts[0];
      if (!p) return;
      const hit = hitAt(env, p);
      env.press = {
        start: { x: p.x, y: p.y },
        moved: false,
        pageId: hit?.pageId ?? null,
        hit: hit?.o ?? null,
        resize: hit?.resize ?? false,
      };
    },
    move(pts) {
      const p = pts[pts.length - 1];
      const press = env.press;
      if (!p || !press) return;
      const dist = Math.hypot(p.x - press.start.x, p.y - press.start.y) * vp.zoom;
      if (!press.moved && dist > OBJECT_DRAG_SLOP && press.hit && press.pageId) {
        press.moved = true;
        commitEditor(env);
        env.selected = { pageId: press.pageId, id: press.hit.id };
        const o = press.hit;
        env.bringTool(o.type === 'text' ? 'objects' : 'image');
        objectsHidden.add(press.hit.id);
        renderer.invalidateArea(area(press.pageId, press.hit));
        env.drag = { o: press.hit, page: doc.getPage(press.pageId) as Page };
      }
      if (env.drag && press.hit) {
        env.drag.o = dragged(press.hit, press.start, p, press.resize);
        renderer.requestOverlay();
      }
    },
    up(pts) {
      const press = env.press;
      env.press = null;
      if (!press) return;
      if (env.drag) {
        const d = env.drag;
        env.drag = null;
        objectsHidden.delete(d.o.id);
        const o = d.o.type === 'text' ? fitted(env, d.o, d.page) : d.o;
        env.replace(d.page, o, press.resize ? 'Resize' : 'Move');
        if (press.hit) renderer.invalidateArea(area(d.page.id, press.hit));
        renderer.invalidateArea(area(d.page.id, o));
        env.changed();
      } else if (!press.moved) tap(pts[0] ?? press.start);
    },
    cancel() {
      const press0 = env.press?.hit;
      env.press = null;
      const d = env.drag;
      env.drag = null;
      if (d) {
        objectsHidden.delete(d.o.id);
        renderer.invalidateArea(area(d.page.id, d.o));
        if (press0) renderer.invalidateArea(area(d.page.id, press0));
      }
      env.changed();
    },
    tapAt: (screen) => tap(vp.screenToWorld(screen)),
    capture(screen) {
      const hit = hitAt(env, vp.screenToWorld(screen));
      return hit?.o && (hit.resize || hit.o.id === env.selected?.id) ? tool : null;
    },
    async addImage(into, pageId, from = 'files') {
      commitEditor(env);
      await addImageTo(env, into, pageId, from);
    },
    recolor(color) {
      editText(env, (o) => ({ ...o, color: color.slice(0, 7) }), 'Text color');
    },
    onChanged: () => {},
    switchTo: () => {},
    imageTool: {
      id: 'image',
      label: 'Image',
      icon: 'image',
      ui: { color: false, sizes: false },
      activate: () => start('image'),
      deactivate: stop,
      down: (pts, info) => tool.down(pts, info),
      move: (pts, info) => tool.move(pts, info),
      up: (pts, info) => tool.up(pts, info),
      cancel: () => tool.cancel(),
    },
    optionsKey() {
      return barKey(env);
    },
    buildOptions(into) {
      buildBar(env, into, { addImage: (r, id, from) => tool.addImage(r, id, from), centerPageId });
    },
    linkAtScreen(screen) {
      return linkIn(env, screen);
    },
    clear() {
      commitEditor(env);
      env.select(null);
    },
    destroy() {
      if (env.editor) commitEditor(env);
      document.removeEventListener('selectionchange', onSelection);
      offView();
      offDoc();
    },
  };
  const centerPageId = (): string => (locate(doc, vp.screenToWorld({ x: vp.width / 2, y: vp.height / 2 }))?.page ?? doc.data.pages[0]).id;
  const onSelection = (): void => {
    if (env.editor) env.changed();
  };
  document.addEventListener('selectionchange', onSelection);
  const offView = vp.onChange(() => {
    styleEditor(env);
  });
  const offDoc = doc.onChange(() => {
    if (env.selected && !env.current() && !env.editor) env.select(null);
  });
  return tool;
}

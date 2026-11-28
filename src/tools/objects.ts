// The media tool (id 'objects'): text fields, images and screenshots. Its brushes say what the page does: the cursor
// picks media (tap to select, tap again to edit, drag to move, handle to resize), +text writes where tapped, +image adds
// a picture, +screenshot drags out a shot. With something selected the toolbar becomes that object's editor.
import type { Page, Point, Rect } from '../core/types.ts';
import { inflateRect } from '../core/geometry.ts';
import { locate, pageOrigin } from '../core/layout.ts';
import { objectsHidden, objectsOf, SetObjectsCommand, type PageObject } from '../core/objects.ts';
import type { SnipTool } from './snip.ts';
import type { Tool, ToolContext } from './tool.ts';
import { dragged, drawSelection, fitted, hitAt, type MediaBrush, type ObjectsEnv } from './objects/handles.ts';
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
  brush(): MediaBrush;
  setBrush(b: MediaBrush): void;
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
export function createObjectsTool(ctx: ToolContext, root: HTMLElement, snip: SnipTool): ObjectsTool {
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
    brush: 'cursor',
    fontsOpen: false,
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
      env.fontsOpen = false;
      env.changed();
    },
  };
  /** The screenshot brush is dragging out a shot. */
  let snipping = false;
  // A new shot lies over what it shows: select it, so it can be dragged away at once.
  snip.onPlaced = (pageId, id) => {
    env.brush = 'cursor';
    env.select({ pageId, id });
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
      if (env.selected?.id === hit.o.id && hit.o.type === 'text') openEditor(env, page, hit.o, false);
      else env.select({ pageId: hit.pageId, id: hit.o.id });
    } else if (env.selected) env.select(null);
    else if (env.brush === 'text') {
      const at = locate(doc, w);
      if (at) newTextAt(env, at.page.id, at.local);
    }
  }

  function start(): void {
    if (env.unsubOverlay == null) env.unsubOverlay = renderer.addOverlay(draw);
    env.changed();
  }

  function stop(): void {
    snip.cancel();
    snipping = false;
    tool.clear();
    env.unsubOverlay?.();
    env.unsubOverlay = null;
  }

  const tool: ObjectsTool = {
    id: 'objects',
    label: 'Media',
    icon: 'media',
    ui: { color: true, sizes: false },
    activate() {
      start();
    },
    deactivate() {
      stop();
    },
    down(pts, info) {
      const p = pts[0];
      if (!p) return;
      const hit = hitAt(env, p);
      // The screenshot brush drags out a shot anywhere but on media (that still moves).
      if (env.brush === 'snip' && !hit?.o) {
        commitEditor(env);
        env.select(null);
        snipping = true;
        snip.down(pts, info);
        return;
      }
      env.press = {
        start: { x: p.x, y: p.y },
        moved: false,
        pageId: hit?.pageId ?? null,
        hit: hit?.o ?? null,
        resize: hit?.resize ?? false,
      };
    },
    move(pts, info) {
      if (snipping) {
        snip.move(pts, info);
        return;
      }
      const p = pts[pts.length - 1];
      const press = env.press;
      if (!p || !press) return;
      const dist = Math.hypot(p.x - press.start.x, p.y - press.start.y) * vp.zoom;
      if (!press.moved && dist > OBJECT_DRAG_SLOP && press.hit && press.pageId) {
        press.moved = true;
        commitEditor(env);
        env.selected = { pageId: press.pageId, id: press.hit.id };
        objectsHidden.add(press.hit.id);
        renderer.invalidateArea(area(press.pageId, press.hit));
        env.drag = { o: press.hit, page: doc.getPage(press.pageId) as Page };
      }
      if (env.drag && press.hit) {
        env.drag.o = dragged(press.hit, press.start, p, press.resize);
        renderer.requestOverlay();
      }
    },
    up(pts, info) {
      if (snipping) {
        snipping = false;
        snip.up(pts, info);
        return;
      }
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
      if (snipping) {
        snipping = false;
        snip.cancel();
      }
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
    brush: () => env.brush,
    setBrush(b) {
      if (b !== env.brush) {
        snip.cancel();
        snipping = false;
      }
      env.brush = b;
      commitEditor(env);
      env.select(null);
    },
    optionsKey() {
      return barKey(env);
    },
    buildOptions(into) {
      buildBar(env, into, {
        addImage: (r, id, from) => tool.addImage(r, id, from),
        centerPageId,
        setBrush: (b) => tool.setBrush(b),
      });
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

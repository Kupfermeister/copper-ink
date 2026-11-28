import type { Debug, InkDoc, Page, Point, Rect, Unsub, ViewState } from '../core/types.ts';
import { THEMES, type PageTheme } from '../core/theme.ts';
import { locate, pageRect } from '../core/layout.ts';
import type { History, Renderer, Tool, Viewport } from '../tools/tool.ts';
import type { Settings } from '../settings/types.ts';
import type { UndoFx } from '../ui/undoFx.ts';
import { EXIT_MARGIN } from './pageMode/constants.ts';
import type { PdfJs } from './pageMode/import.ts';
import { refreshBar } from './pageMode/actionBar.ts';
import { createPagesTool, drawPageOverlay, tapAt, reveal } from './pageMode/selection.ts';

/** What page mode needs from the editor host. */
export interface PageModeHost {
  title: string;
  debug: Debug;
  /** Saves an exported file; resolves to its path. */
  exportFile(name: string, data: Blob, folder: string): Promise<string>;
  /** Vault folder of the note ('' = vault root). */
  noteFolder: string;
  openExternally?(path: string): void;
  loadPdf?(): Promise<PdfJs>;
  /** Downloads a URL without CORS limits (pasting a copied web image or PDF link). */
  fetchUrl?(url: string): Promise<{ data: ArrayBuffer; type: string }>;
}

export interface PageModeDeps {
  root: HTMLElement;
  doc: InkDoc;
  vp: Viewport;
  history: History;
  renderer: Renderer;
  host: PageModeHost;
  fx: () => UndoFx;
  settings: () => Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  /** Where the page actions go (the toolbar). */
  slot: HTMLElement;
  /** Page mode is about to go on or off. */
  beforeChange: () => void;
  /** Page mode went on or off (toolbar, drawing tool). */
  onChange: (active: boolean) => void;
}

export interface PageMode {
  readonly active: boolean;
  readonly tool: Tool;
  check(): void;
  zoomOut(): void;
  tap(screen: Point): void;
  capture(screen: Point): Tool | null;
  dismiss(): boolean;
  destroy(): void;
}

/** A grid cell a new page goes into. */
export interface Cell {
  col: number;
  row: number;
}

export type SlotKind = 'below' | 'right' | 'left' | 'above';

/** A free cell next to a page. */
export interface Slot extends Cell {
  rect: Rect;
  kind: SlotKind;
  ref: Page;
}

export interface DropTarget extends Cell {
  rect: Rect;
}

/** Mutable page-mode state plus the small closures every helper shares. */
export interface PageModeCtx {
  deps: PageModeDeps;
  root: HTMLElement;
  doc: InkDoc;
  vp: Viewport;
  history: History;
  renderer: Renderer;
  host: PageModeHost;
  active: boolean;
  /** A glide into a page is running: do not re-check the zoom. */
  gliding: boolean;
  selected: Set<string>;
  anim: number;
  sheet: HTMLElement | null;
  lastTap: { id: string; t: number };
  /** The add-page spot or gap a tap uncovered: the next tap on it adds the page. */
  revealed: string;
  gapMark: Point | null;
  press: { start: Point; last: Point; page: Page | null; moved: boolean } | null;
  drag: { page: Page; at: Point; thumb: HTMLCanvasElement; target: DropTarget | null } | null;
  label: HTMLElement;
  actions: HTMLElement;
  /** Runs once when the open sheet closes. */
  onSheetClose: (() => void) | null;
  /** The theme last picked in a paper sheet. */
  lastTheme: PageTheme;
  cancelImport: (() => void) | null;
  /** Running exports / imports. */
  busy: number;
  fitZoom(): number;
  threshold(): number;
  pages(): Page[];
  rectOf(p: Page): Rect;
  selectedPages(): Page[];
  /** Reading order: columns, then rows. */
  ordered(): Page[];
  screenScale(): number;
  /** Runs `fn` and pans so the first page stays where it was on screen. */
  keepAnchor(fn: () => void): void;
  closeSheet(): void;
  select(ids: Iterable<string>): void;
  flash(ids: Iterable<string>): void;
  openPage(p: Page): void;
  toast(text: string): void;
}

export function createPageMode(n: PageModeDeps): PageMode {
  const { root: e, doc: t, vp: o, history: r, renderer: i, host: s } = n;
  const bar = document.createElement('div');
  bar.className = 'pn-pagebar pn-glass';
  bar.hidden = true;
  const label = document.createElement('div');
  label.className = 'pn-pagebar-label';
  const actions = n.slot;
  bar.append(label);
  e.append(bar);
  let unsubOverlay: Unsub | null = null;

  const ctx: PageModeCtx = {
    deps: n,
    root: e,
    doc: t,
    vp: o,
    history: r,
    renderer: i,
    host: s,
    active: false,
    gliding: false,
    selected: new Set(),
    anim: 0,
    sheet: null,
    lastTap: { id: '', t: 0 },
    revealed: '',
    gapMark: null,
    press: null,
    drag: null,
    label,
    actions,
    onSheetClose: null,
    lastTheme: THEMES.light,
    cancelImport: null,
    busy: 0,
    fitZoom: () => o.fitZoom(),
    threshold: () => ctx.fitZoom() * n.settings().pageModeAt,
    pages: () => t.data.pages,
    rectOf: (p) => pageRect(t, t.pageIndex(p.id)) as Rect,
    selectedPages: () => ctx.pages().filter((p) => ctx.selected.has(p.id)),
    ordered: () =>
      ctx
        .pages()
        .slice()
        .sort((a, b) => a.col - b.col || a.row - b.row),
    screenScale: () => 1 / o.zoom,
    keepAnchor(fn) {
      const first = ctx.pages()[0];
      const before = o.viewRect(ctx.rectOf(first));
      fn();
      if (!t.getPage(first.id)) return;
      const after = o.viewRect(ctx.rectOf(first));
      if (after.x !== before.x || after.y !== before.y) o.set({ x: o.x + after.x - before.x, y: o.y + after.y - before.y });
    },
    closeSheet() {
      ctx.sheet?.remove();
      ctx.sheet = null;
      const done = ctx.onSheetClose;
      ctx.onSheetClose = null;
      done?.();
    },
    select(ids) {
      ctx.selected = new Set(ids);
      refreshBar(ctx);
      i.requestOverlay();
    },
    flash(ids) {
      for (const id of ids) {
        const p = t.getPage(id);
        if (p) n.fx().flashPage(ctx.rectOf(p));
      }
    },
    openPage: (p) => openPage(p),
    toast: (text) => n.fx().toast(text),
  };

  /** Eases the camera to `to` over `ms` (cubic in-out; pans at the speed the zoom suggests). */
  function glide(to: ViewState, ms: number, done: () => void): void {
    window.cancelAnimationFrame(ctx.anim);
    o.stopSettle();
    const from = o.get();
    const t0 = performance.now();
    const ease = (k: number): number => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
    const step = (now: number): void => {
      const k = Math.min(1, (now - t0) / ms);
      const e2 = ease(k);
      const zoom = from.zoom * (to.zoom / from.zoom) ** e2;
      const f = from.zoom === to.zoom ? e2 : (1 / from.zoom - 1 / zoom) / (1 / from.zoom - 1 / to.zoom);
      o.set({ x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f, zoom });
      if (k < 1) ctx.anim = window.requestAnimationFrame(step);
      else {
        ctx.anim = 0;
        done();
      }
    };
    ctx.anim = window.requestAnimationFrame(step);
  }

  function openPage(p: Page): void {
    const v = o.viewRect(ctx.rectOf(p));
    const z = ctx.fitZoom();
    ctx.gliding = true;
    exit();
    glide({ x: v.x + v.w / 2 - o.width / (2 * z), y: v.y - 72 / z, zoom: z }, 380, () => {
      ctx.gliding = false;
    });
  }

  const tool = createPagesTool(ctx);

  const draw = (c: CanvasRenderingContext2D, view: Viewport): void => drawPageOverlay(ctx, c, view);

  function enter(): void {
    if (ctx.active) return;
    n.beforeChange();
    ctx.active = true;
    ctx.selected = new Set();
    e.classList.add('is-page-mode');
    bar.hidden = false;
    refreshBar(ctx);
    unsubOverlay = i.addOverlay(draw);
    n.onChange(true);
  }

  function exit(): void {
    if (!ctx.active) return;
    n.beforeChange();
    ctx.active = false;
    tool.cancel();
    ctx.closeSheet();
    e.classList.remove('is-page-mode');
    bar.hidden = true;
    unsubOverlay?.();
    unsubOverlay = null;
    actions.replaceChildren();
    reveal(ctx, '');
    n.onChange(false);
  }

  const offHistory = r.onChange(() => {
    if (ctx.active) {
      const kept = [...ctx.selected].filter((id) => t.getPage(id));
      ctx.selected = new Set(kept);
      refreshBar(ctx);
      i.requestOverlay();
    }
  });

  return {
    get active() {
      return ctx.active;
    },
    tool,
    check() {
      if (ctx.gliding || ctx.busy > 0 || t.layout !== 'pages' || o.width <= 0) return;
      const at = ctx.threshold();
      if (!ctx.active && o.zoom < at) enter();
      else if (ctx.active && o.zoom > at * EXIT_MARGIN) exit();
    },
    zoomOut() {
      const z = ctx.threshold() * 0.8;
      const cx = o.x + o.width / (2 * o.zoom);
      const cy = o.y + o.height / (2 * o.zoom);
      glide({ x: cx - o.width / (2 * z), y: cy - o.height / (2 * z), zoom: z }, 380, () => {});
    },
    tap: (screen) => tapAt(ctx, o.screenToWorld(screen)),
    capture(screen) {
      const hit = locate(t, o.screenToWorld(screen));
      return hit && ctx.selected.has(hit.page.id) ? tool : null;
    },
    dismiss() {
      ctx.revealed = '';
      ctx.gapMark = null;
      const open = ctx.sheet !== null || ctx.cancelImport !== null;
      ctx.closeSheet();
      ctx.cancelImport?.();
      return open;
    },
    destroy() {
      window.cancelAnimationFrame(ctx.anim);
      offHistory();
      unsubOverlay?.();
      ctx.closeSheet();
      ctx.cancelImport?.();
      actions.replaceChildren();
      bar.remove();
    },
  };
}

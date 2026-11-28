import type { InkDoc } from '../../core/types.ts';
import type { Orientation, Settings, ToolPresets, ToolSettings } from '../../settings/types.ts';
import { themeOf } from '../../core/theme.ts';
import { colorSource } from '../../tools/builtin.ts';
import type { ToolRegistry } from '../../tools/registry.ts';
import type { History, ToolId, Viewport } from '../../tools/tool.ts';
import { icon } from '../../tools/kit/icons.ts';
import { toLocalRect } from '../orient.ts';
import { button, cap, el } from './controls.ts';
import { buildOptionsMenu } from './menuPopover.ts';
import { createMorph } from './morph.ts';
import { createSubbar } from './subbar.ts';

export interface ToolbarDeps {
  registry: ToolRegistry;
  history: History;
  doc: InkDoc;
  vp?: Viewport;
  settings: () => Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  platform?: unknown;
  title: string;
  onUndo: () => void;
  onRedo: () => void;
  /** Turns the page a quarter turn. */
  setOrientation: (o: Orientation) => void;
  /** Debug mode and its panel, on or off together. */
  debug: { enabled: () => boolean; setEnabled: (on: boolean) => void };
  /** Page the page-menu acts on (page at the viewport center). */
  currentPageId: () => string;
  /** A color was picked (lets the lasso recolor its selection). */
  onColor?: ((color: string) => void) | undefined;
  /** What the text / image tool shows in the second row. */
  objectOptions: { key: () => string; build: (into: HTMLElement) => void };
  /** Starts adding an image to the current page. */
  addImage: () => void;
  /** Writing full screen over the whole window, or inside the tab. */
  fullscreen: { on: () => boolean; toggle: () => void };
}

export interface Toolbar {
  readonly el: HTMLElement;
  /** Where page mode puts its actions. */
  readonly pageSlot: HTMLElement;
  /** Call before page mode changes: remembers where everything is, for morph(). */
  beforeMorph(): void;
  /** Page mode went on or off: the pill resizes while buttons slide, leave and arrive one after the other. */
  morph(): void;
  /** Re-syncs active tool, swatches, sizes, undo/redo enabled state. */
  refresh(): void;
  /** Makes a button react: 'undo' / 'redo' spin and ring (ok = false: shake); a tool id pulses that tool. */
  react(target: string, ok?: boolean): void;
  /** Closes an open menu; false if none was open. */
  dismiss(): boolean;
  destroy(): void;
}

/** What the sub-bar and popover helpers share with the toolbar. */
export interface ToolbarCtx {
  deps: ToolbarDeps;
  root: HTMLElement;
  bar: HTMLElement;
  swatches: HTMLElement;
  sizes: HTMLElement;
  tools(): Settings['tools'];
  presets(): Settings['presets'];
  setTool(id: ToolId, patch: Partial<ToolSettings>): void;
  setPresets(id: ToolId, patch: Partial<ToolPresets>): void;
  closePopover(): void;
  /** Opens `build` in a popover under `anchor`, or closes it if that popover is already open. */
  togglePopover(anchor: HTMLElement, key: string, title: string, build: (p: HTMLElement) => void): void;
  /** Runs `add` (which adds the item and opens its editor) as a draft: it stays only if something about it changes. */
  asDraft(id: ToolId, add: () => void): void;
  toolLabel(id: ToolId): string;
  refresh(): void;
}

export function createToolbar(root: HTMLElement, deps: ToolbarDeps): Toolbar {
  const { registry, history } = deps;
  const bar = el('div', 'pn-topbar');
  const main = el('div', 'pn-toolbar pn-glass');
  const scroller = el('div', 'pn-toolbar-scroll');
  const toolsG = el('div', 'pn-group');
  const undoB = button('pn-undo', 'Undo', 'undo', deps.onUndo);
  const redoB = button('pn-redo', 'Redo', 'redo', deps.onRedo);
  const optionsB = button('', 'Options', 'options', () =>
    togglePopover(optionsB, 'options', 'Options', (p) => buildOptionsMenu(ctx, p)),
  );
  const fullB = button('pn-fullscreen', 'Full screen', deps.fullscreen.on() ? 'minimize' : 'maximize', () => {
    deps.fullscreen.toggle();
    const on = deps.fullscreen.on();
    fullB.title = on ? 'Back into the tab' : 'Full screen';
    fullB.setAttribute('aria-label', fullB.title);
    fullB.replaceChildren(icon(on ? 'minimize' : 'maximize'));
  });
  const sep = (): HTMLElement => el('div', 'pn-sep');
  // In page mode the tools give way to the page actions.
  const pageSlot = el('div', 'pn-group pn-page-slot');
  // The version shows in the Options menu only.
  scroller.append(toolsG, pageSlot, sep(), undoB, redoB, optionsB, fullB);
  main.append(scroller);
  // Second row: what the active tool paints with.
  const sub = el('div', 'pn-toolbar pn-subbar pn-glass');
  const subScroll = el('div', 'pn-toolbar-scroll');
  const swatchG = el('div', 'pn-group');
  const sizeG = el('div', 'pn-group');
  subScroll.append(swatchG, el('div', 'pn-sep pn-sub-sep'), sizeG);
  sub.append(subScroll);
  // Empty cells either side keep the toolbar in the middle (there is no back button: the tab goes back).
  bar.append(el('div', 'pn-topbar-spacer'), main, el('div', 'pn-topbar-spacer'), sub);
  root.append(bar);
  for (const tool of registry.list()) {
    const b = button('pn-tool', tool.label, tool.icon, () => {
      if (registry.active().id !== tool.id) registry.setActive(tool.id);
      else react(tool.id);
    });
    b.dataset.tool = tool.id;
    toolsG.append(b);
  }

  let pop: HTMLElement | null = null;
  let popAnchor: HTMLElement | null = null;
  let popKey = '';
  let popTool = '';
  let key = '';
  const tools = (): Settings['tools'] => deps.settings().tools;
  const presets = (): Settings['presets'] => deps.settings().presets;

  function setTool(id: ToolId, patch: Partial<ToolSettings>): void {
    deps.updateSettings({ tools: { ...tools(), [id]: { ...tools()[id], ...patch } } });
    refresh();
  }
  function setPresets(id: ToolId, patch: Partial<ToolPresets>): void {
    const cur = presets()[id] ?? { colors: [], tips: [] };
    deps.updateSettings({
      presets: {
        ...presets(),
        [id]: { colors: patch.colors ?? cur.colors.slice(), tips: patch.tips ?? cur.tips.map((t) => ({ ...t })) },
      },
    });
    refresh();
  }
  function onOutside(e: PointerEvent): void {
    const target = e.target as Node | null;
    if (!pop || pop.contains(target) || popAnchor?.contains(target)) return;
    closePopover();
    // A finger tap on the page only closes the popover; the Pencil closes it and writes straight away.
    if (bar.contains(target) || e.pointerType === 'pen') return;
    e.stopPropagation();
    e.preventDefault();
    // WebKit still sends the click of this tap: eat it too.
    const eat = (c: MouseEvent): void => {
      c.stopPropagation();
      c.preventDefault();
      done();
    };
    const done = (): void => {
      document.removeEventListener('click', eat, true);
      window.clearTimeout(timer);
    };
    document.addEventListener('click', eat, true);
    const timer = window.setTimeout(done, 600);
  }
  /** Set while a new color / tip is being made: closing it unchanged takes it back. */
  let abortDraft: (() => void) | null = null;
  function closePopover(): void {
    pop?.remove();
    pop = popAnchor = null;
    popKey = '';
    document.removeEventListener('pointerdown', onOutside, true);
    const abort = abortDraft;
    abortDraft = null;
    abort?.();
  }
  function asDraft(id: ToolId, add: () => void): void {
    closePopover();
    const before = { tools: { ...tools() }, presets: { ...presets() } };
    add();
    if (!pop) return;
    const fresh = JSON.stringify(presets()[id]);
    abortDraft = () => {
      if (JSON.stringify(presets()[id]) === fresh) {
        deps.updateSettings(before);
        refresh();
      }
    };
    pop.querySelector('.pn-danger')?.remove();
    place();
  }
  /** Below the anchor, or above it when there is clearly more room there. Positions are in the editor's own space. */
  function place(): void {
    if (!pop || !popAnchor) return;
    // The Options sheet is centered by its CSS.
    if (popKey === 'options') return;
    const r = toLocalRect(popAnchor.getBoundingClientRect(), root.getBoundingClientRect(), 'portrait');
    const w = pop.offsetWidth;
    const H = root.clientHeight;
    pop.style.left = `${Math.max(8, Math.min(r.x + r.w / 2 - w / 2, root.clientWidth - w - 8))}px`;
    const below = H - (r.y + r.h + 8) - 12;
    const above = r.y - 8 - 12;
    pop.style.maxHeight = '';
    const h = pop.offsetHeight;
    if (h > below && above > below) {
      const max = Math.max(160, above);
      pop.style.maxHeight = `${max}px`;
      pop.style.top = `${r.y - 8 - Math.min(h, max)}px`;
    } else {
      pop.style.top = `${r.y + r.h + 8}px`;
      pop.style.maxHeight = `${Math.max(160, below)}px`;
    }
  }
  const relayout = (): void => {
    window.requestAnimationFrame(place);
  };
  window.addEventListener('resize', relayout);
  // Rotating the editor changes its size without a window resize.
  const ro = new ResizeObserver(relayout);
  ro.observe(root);
  function togglePopover(anchor: HTMLElement, k: string, title: string, build: (p: HTMLElement) => void): void {
    if (pop && popKey === k) {
      closePopover();
      return;
    }
    closePopover();
    const p = el('div', 'pn-popover');
    pop = p;
    popAnchor = anchor;
    popKey = k;
    popTool = registry.active().id;
    const head = el('div', 'pn-pop-head');
    const close = button('pn-pop-close', 'Close', 'close', closePopover);
    head.append(el('div', 'pn-pop-title', title), close);
    p.append(head);
    build(p);
    root.append(p);
    place();
    document.addEventListener('pointerdown', onOutside, true);
  }
  /** The toolbar rebuilds its swatches on every change: point the open popover at the new button. */
  function reanchor(): void {
    if (!pop || !/^[csl]:/.test(popKey)) return;
    const next = bar.querySelector<HTMLElement>(`[data-pk="${popKey}"]`);
    if (!next) {
      closePopover();
      return;
    }
    if (next !== popAnchor) {
      popAnchor = next;
      place();
    }
  }
  const toolLabel = (id: ToolId): string => registry.list().find((t) => t.id === id)?.label ?? cap(id);

  const ctx: ToolbarCtx = {
    deps,
    root,
    bar,
    swatches: swatchG,
    sizes: sizeG,
    tools,
    presets,
    setTool,
    setPresets,
    closePopover,
    togglePopover,
    asDraft,
    toolLabel,
    refresh,
  };
  const subbar = createSubbar(ctx);

  const reactTimers = new Map<HTMLElement, number>();
  function react(target: string, ok = true): void {
    const b =
      target === 'undo' ? undoB : target === 'redo' ? redoB : toolsG.querySelector<HTMLElement>(`[data-tool="${target}"]`);
    if (!b) return;
    window.clearTimeout(reactTimers.get(b));
    b.classList.remove('is-react', 'is-nope');
    void b.offsetWidth; // restart the CSS animation
    b.classList.add(ok ? 'is-react' : 'is-nope');
    reactTimers.set(
      b,
      window.setTimeout(() => b.classList.remove('is-react', 'is-nope'), 800),
    );
  }
  const morph = createMorph({ root, main, scroller, toolsG, pageSlot, undoB, redoB, optionsB });

  function refresh(): void {
    const active = registry.active();
    for (const b of Array.from(toolsG.children) as HTMLElement[]) b.classList.toggle('is-active', b.dataset.tool === active.id);
    undoB.disabled = !history.canUndo();
    redoB.disabled = !history.canRedo();
    if (pop && popTool !== active.id && /^[csl]:/.test(popKey)) closePopover();
    const next = JSON.stringify([
      active.id,
      tools()[active.id],
      presets()[active.id],
      presets()[colorSource(active.id)],
      deps.settings().lasso,
      active.id === 'objects' ? deps.objectOptions.key() : '',
    ]);
    if (next !== key) {
      key = next;
      subbar.rebuild(active.id, active.ui.color, active.ui.sizes);
      reanchor();
    }
    // The page-following first pen color takes the ink of the page under the view (CSS fades it across).
    const ink = themeOf(deps.doc.getPage(deps.currentPageId())).ink;
    for (const d of Array.from(bar.querySelectorAll<HTMLElement>('.pn-swatch[data-auto]'))) d.style.backgroundColor = ink;
    sub.hidden = swatchG.hidden && sizeG.hidden;
    subScroll.querySelector<HTMLElement>('.pn-sub-sep')!.hidden = swatchG.hidden || sizeG.hidden;
  }

  refresh();
  return {
    el: bar,
    pageSlot,
    beforeMorph: morph.beforeMorph,
    morph: morph.morph,
    refresh,
    react,
    dismiss() {
      const open = pop !== null;
      closePopover();
      return open;
    },
    destroy() {
      subbar.cancelDrag();
      closePopover();
      window.removeEventListener('resize', relayout);
      ro.disconnect();
      bar.remove();
    },
  };
}

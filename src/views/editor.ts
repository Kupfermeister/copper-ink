// Full-screen writing mode: mounts into `container` (document.body in Obsidian) and wires all modules together.
import type { Debug, InkDoc, Point, ViewState } from '../core/types.ts';
import { createHistory } from '../core/history.ts';
import { pageIndexAt, setTurned } from '../core/layout.ts';
import { resolvePaint, themeOf } from '../core/theme.ts';
import { createInputRouter } from '../input/router.ts';
import type { RouterPlatform } from '../input/router/state.ts';
import { freeSprites } from '../render/pageObjects.ts';
import { createRenderer } from '../render/renderer.ts';
import { createViewport } from '../render/viewport.ts';
import { defaultToolbar } from '../settings/defaults.ts';
import type { Settings } from '../settings/types.ts';
import { createDefaultTools } from '../tools/builtin.ts';
import { createLassoTool } from '../tools/lasso.ts';
import type { ObjectsTool } from '../tools/objects.ts';
import { createToolRegistry } from '../tools/registry.ts';
import type { Tool } from '../tools/tool.ts';
import { createDebugPanel, type DebugPanel } from '../ui/debug/panel.ts';
import { createToolbar } from '../ui/toolbar/toolbar.ts';
import { createUndoFx } from '../ui/undoFx.ts';
import { createPageMode, type PageMode, type PageModeHost } from './pageMode.ts';
import { createGestures, createPointerTracker } from './editor/gestures.ts';
import { createKeyHandler, createPasteHandler } from './editor/keys.ts';
import { createSelbar } from './editor/selbar.ts';

export { DOUBLE_TAP_MS, DOUBLE_TAP_DIST } from './editor/gestures.ts';

export { clampRange } from './editor/selbar.ts';

export interface EditorHost extends PageModeHost {
  /** Doc changed; the host debounces the write. */
  requestSave(): void;
  /** Write now (app backgrounded, editor closing). */
  saveNow(): Promise<void>;
  /** User left the editor (Back / Escape). The host must call EditorApi.destroy(). */
  close(): void;
  getSettings(): Settings;
  updateSettings(patch: Partial<Settings>): void;
  platform: RouterPlatform;
  debug: Debug;
  saveDebugReport?(text: string): Promise<string>;
  /** Notes and tabs browser; `folder` is where it starts. */
  /** Follows an Obsidian link ([[Note]]). */
  openLink?(target: string): void;
  /** WINDOWED (experimental, v18): the editor is inside its tab (not full screen); keys then only count while it has focus. */
  windowed?: boolean;
  /** Calls fn with every settings patch applied anywhere (settings tab, commands, other editors). */
  onSettingsChange?(fn: (patch: Partial<Settings>) => void): () => void;
}

export interface EditorApi {
  readonly doc: InkDoc;
  getViewState(): ViewState;
  setViewState(s: ViewState): void;
  /** ms since the last pointer activity on the page; 0 while a pointer is down. */
  idleFor(): number;
  flush(): void;
  pageIndex(): number;
  destroy(): void;
}

const isObjectsTool = (t: Tool | undefined): t is ObjectsTool => !!t && 'capture' in t && 'tapAt' in t;

export function createEditor(container: HTMLElement, doc: InkDoc, host: EditorHost): EditorApi {
  const { debug, platform } = host;
  const settings = host.getSettings.bind(host);
  const updateSettings = host.updateSettings.bind(host);
  const root = document.createElement('div');
  root.className = 'pn-editor pn-windowed';
  root.tabIndex = -1;
  const focusRoot = (): void => {
    if (!root.contains(document.activeElement)) root.focus({ preventScroll: true });
  };
  root.addEventListener('pointerdown', focusRoot, true);
  // Obsidian (mobile) slides its sidebars in on horizontal swipes it hears on the document: swipes in the editor (on
  // sliders, the color picker, the page) stay here.
  for (const type of ['touchstart', 'touchmove'])
    root.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
  const stage = document.createElement('div');
  stage.className = 'pn-stage';
  root.appendChild(stage);
  const scrim = document.createElement('div');
  scrim.className = 'pn-scrim';
  root.appendChild(scrim);
  container.appendChild(root);
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  setTurned(doc, settings().orientation !== 'portrait', settings().orientation === 'right');

  const vp = createViewport(doc);
  // Fingers, wheel and flings move a target the view slides after (slightly smoothed, rubber band at the edges).
  vp.setSmooth(true);
  const renderer = createRenderer(stage, doc, vp, settings, debug);
  const history = createHistory(doc);
  const registry = createToolRegistry();
  const ctx = {
    doc,
    history,
    renderer,
    vp,
    settings,
    toolSettings: (id: string) => settings().tools[id] ?? { color: '#000000', size: 2 },
    debug,
    root,
    toast: (text: string) => fx.toast(text),
  };
  const lasso = createLassoTool(ctx);
  for (const t of createDefaultTools(ctx, lasso)) registry.register(t);
  const found = registry.get('objects');
  if (!isObjectsTool(found)) throw new Error('Copper Ink: objects tool missing');
  const objects = found;
  const router = createInputRouter(renderer.surface, { vp, renderer, settings, platform, debug });
  router.setTool(registry.active());
  router.setEraserTool(registry.get('eraser') ?? null);
  router.setLassoTool(lasso);

  let panel: DebugPanel | null = null;
  let closing = false;
  let lastInk = '';
  const currentPageId = (): string => {
    const i = pageIndexAt(doc, vp.screenToWorld({ x: vp.width / 2, y: vp.height / 2 }));
    return (doc.data.pages[i] ?? doc.data.pages[0]).id;
  };
  async function back(): Promise<void> {
    if (closing) return;
    closing = true;
    flush();
    try {
      await host.saveNow();
    } catch (e) {
      debug.error('Save on close failed', e);
    }
    host.close();
  }
  const saveDebugReport = host.saveDebugReport;
  function debugPanel(): DebugPanel {
    if (!panel)
      panel = createDebugPanel(root, {
        debug,
        renderer,
        vp,
        doc,
        history,
        settings,
        updateSettings,
        platform,
        tools: () => registry.list(),
        resetToolbar: () => {
          updateSettings(defaultToolbar());
          toolbar.refresh();
        },
        saveReport: saveDebugReport ? (text) => saveDebugReport.call(host, text) : undefined,
        onClose: () => setDebug(false),
      });
    return panel;
  }
  /** Shows or removes the panel to match debug mode (it may have been switched from the settings tab or a command). */
  function showDebug(on: boolean): void {
    debug.setEnabled(on);
    if (on) {
      const p = debugPanel();
      if (!p.open) p.toggle();
    } else {
      panel?.destroy();
      panel = null;
    }
  }
  function setDebug(on: boolean): void {
    updateSettings({ debug: on });
    showDebug(on);
  }
  if (settings().debug) showDebug(true);
  const offSettings = host.onSettingsChange?.((patch) => {
    if ('debug' in patch && !!panel !== settings().debug) showDebug(settings().debug);
  });

  const flush = (): void => registry.active().flush?.();
  const undo = (at?: Point[] | null, double?: boolean): void => {
    flush();
    fx.run('undo', at, double);
  };
  const redo = (at?: Point[] | null, double?: boolean): void => {
    flush();
    fx.run('redo', at, double);
  };
  const gestures = createGestures({ registry, settings, toolbar: () => toolbar, fx: () => fx, undo, redo });
  router.setTapFirst((p) => !pageMode.active && gestures.tapFirst(p));

  const toolbar = createToolbar(root, {
    registry,
    history,
    doc,
    vp,
    settings,
    updateSettings,
    platform,
    title: host.title,
    onUndo: () => undo(),
    onRedo: () => redo(),
    setOrientation: (o) => {
      updateSettings({ orientation: o });
      lasso.clearSelection();
      vp.setTurned(o !== 'portrait', o === 'right');
      renderer.invalidate();
      vp.fitWidth();
    },
    debug: {
      enabled: () => settings().debug,
      setEnabled: setDebug,
    },
    currentPageId,
    onColor: (c) => {
      const color = resolvePaint(c, themeOf(doc.getPage(currentPageId())));
      lasso.recolor(color);
      objects.recolor(color);
    },
    objectOptions: { key: () => objects.optionsKey(), build: (into) => objects.buildOptions(into) },
    addImage: () => {
      objects.addImage(root, currentPageId()).catch((e) => debug.error('Adding the image failed', e));
    },
    fullscreen: {
      on: () => root.parentElement === document.body,
      // Moves the editor over the whole window and back into its tab; the canvases resize with it.
      toggle: () => {
        const full = root.parentElement !== document.body;
        (full ? document.body : container).appendChild(root);
        root.classList.toggle('pn-windowed', !full);
        document.body.classList.toggle('pn-editing', full);
        focusRoot();
      },
    },
  });
  objects.onChanged = () => toolbar.refresh();
  const fx = createUndoFx({ layer: root, root, doc, history, vp, react: (k, ok) => toolbar.react(k, ok) });
  const pageMode: PageMode = createPageMode({
    root,
    slot: toolbar.pageSlot,
    doc,
    vp,
    history,
    renderer,
    host,
    fx: () => fx,
    settings,
    updateSettings,
    beforeChange: () => toolbar.beforeMorph(),
    onChange(active) {
      if (active) {
        flush();
        // A lasso selection stays through page mode (zoomed far out).
        for (const t of registry.list()) if (t !== lasso) t.dismiss?.();
        if (!objects.dismiss) objects.clear();
        toolbar.dismiss();
        router.setTool(pageMode.tool);
        router.setFingerCapture((p) => pageMode.capture(p));
      } else {
        syncFingerCapture();
        router.setTool(registry.active());
      }
      toolbar.morph();
      toolbar.refresh();
    },
  });
  function syncFingerCapture(): void {
    const t = registry.active();
    if (t === objects) router.setFingerCapture((p) => objects.capture(p));
    else if (t.fingerCapture) router.setFingerCapture((p) => t.fingerCapture?.(p) ?? null);
    else router.setFingerCapture(null);
  }

  const placeSelbar = createSelbar(root, lasso, vp);

  const surface = renderer.surface;
  const tracker = createPointerTracker(surface, gestures, settings);

  // Fit the page width on resize until the user pans or zooms.
  let fitted = false;
  let userMoved = false;
  const onResize = (): void => {
    renderer.resize();
    if (!userMoved && vp.width > 0 && vp.height > 0) {
      fitted = true;
      vp.fitWidth();
    }
  };
  const onUserMove = (): void => {
    if (fitted) userMoved = true;
  };
  surface.addEventListener('pointerdown', onUserMove);
  surface.addEventListener('wheel', onUserMove);
  onResize();
  pageMode.check();
  const ro = new ResizeObserver(onResize);
  ro.observe(stage);

  const saveInBackground = (): void => {
    flush();
    host.saveNow().catch((e) => debug.error('Background save failed', e));
  };
  const onVisibility = (): void => {
    if (document.visibilityState === 'hidden') saveInBackground();
  };
  const keys = createKeyHandler({ registry, lasso, toolbar, pageMode, undo: () => undo(), redo: () => redo(), back });
  // WINDOWED (experimental, v18): beside other tabs, keys typed elsewhere are not for the ink.
  const onKey = (e: KeyboardEvent): void => {
    if (!root.contains(document.activeElement)) return;
    keys(e);
  };
  const onPaste = createPasteHandler(root, (file) => {
    objects.addImage(root, currentPageId(), file).catch((e) => debug.error('Pasting the image failed', e));
  });
  window.addEventListener('paste', onPaste, true);
  window.addEventListener('keydown', onKey, true);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', saveInBackground);

  const unsubs = [
    registry.onChange((t) => {
      if (!pageMode.active) {
        router.setTool(t);
        syncFingerCapture();
      }
      if (t.id !== 'eraser') gestures.state.eraserOnce = false;
      toolbar.refresh();
      if (debug.enabled) debug.gauge('tool', t.id);
    }),
    doc.onChange((c) => {
      host.requestSave();
      if (c.type === 'pages') vp.settle();
    }),
    history.onChange(() => toolbar.refresh()),
    router.onTap((fingers, pts) => {
      const g = settings().gestures;
      if (fingers === 1) {
        // A double tap wins over what the lasso or the media tool would do with the tap.
        if (!pageMode.active && (lasso.hasSelection() || registry.active() === objects) && gestures.tapFirst(pts[0])) return;
        // A tap beside a lasso selection lets go of it.
        if (lasso.hasSelection() && !pageMode.active && !lasso.hits(vp.screenToWorld(pts[0]))) {
          lasso.clearSelection();
          return;
        }
        const link = pageMode.active ? null : objects.linkAtScreen(pts[0]);
        if (link && host.openLink) host.openLink(link);
        else if (pageMode.active) pageMode.tap(pts[0]);
        else if (registry.active() === objects) objects.tapAt(pts[0]);
        else gestures.singleTap(pts[0]);
      } else gestures.run(fingers === 2 ? g.twoFinger : g.threeFinger, pts);
    }),
    lasso.onSelection(placeSelbar),
    vp.onChange(() => {
      pageMode.check();
      const ink = themeOf(doc.getPage(currentPageId())).ink;
      if (ink !== lastInk) {
        lastInk = ink;
        toolbar.refresh();
      }
      placeSelbar();
      if (debug.enabled) debug.gauge('zoom', Math.round(vp.zoom * 100) / 100);
    }),
  ];

  return {
    doc,
    getViewState: () => vp.get(),
    setViewState: (s) => {
      userMoved = true;
      vp.set(s);
    },
    idleFor: () => {
      const now = performance.now();
      for (const [id, p] of tracker.pointers) if (now - p.t > 5e3) tracker.pointers.delete(id);
      return tracker.pointers.size > 0 ? 0 : now - tracker.lastActivity;
    },
    flush,
    pageIndex: () => Math.max(0, doc.pageIndex(currentPageId())),
    destroy() {
      flush();
      tracker.destroy();
      for (const u of unsubs) u();
      pageMode.destroy();
      objects.destroy();
      surface.removeEventListener('pointerdown', onUserMove);
      surface.removeEventListener('wheel', onUserMove);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('paste', onPaste, true);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', saveInBackground);
      ro.disconnect();
      router.destroy();
      fx.destroy();
      offSettings?.();
      panel?.destroy();
      toolbar.destroy();
      renderer.destroy();
      freeSprites();
      root.remove();
      document.body.classList.remove('pn-editing');
    },
  };
}

// In-editor debug panel: stats, overlay toggles, tuning sliders, report actions and the log. Starts closed.
import type { Debug, InkDoc } from '../../core/types.ts';
import { DEFAULT_STROKE } from '../../settings/sections/ink.ts';
import type { DebugOptions, Settings, StrokeTuning } from '../../settings/types.ts';
import type { History, Renderer, Viewport } from '../../tools/tool.ts';
import { VERSION_INFO, VERSION_TAG } from '../../version.ts';
import { drawDebugOverlay } from './overlay.ts';
import { formatStats, runSelfTest } from './selfTest.ts';

export interface DebugPanelDeps {
  debug: Debug;
  renderer: Renderer;
  vp: Viewport;
  doc: InkDoc;
  history: History;
  settings: () => Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  /** Passed by the editor; not read by the panel. */
  platform?: unknown;
  /** Passed by the editor; not read by the panel. */
  tools?: () => unknown;
  resetToolbar: () => void;
  saveReport?: (text: string) => Promise<string>;
}

export interface DebugPanel {
  readonly open: boolean;
  toggle(): void;
  destroy(): void;
}

export const POINT_COLORS = { raw: '#2563eb', coalesced: '#16a34a', touch: '#f59e0b' } as const;

export function panelEl<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  return e;
}

export function createDebugPanel(parent: HTMLElement, deps: DebugPanelDeps): DebugPanel {
  const { debug, renderer, vp, doc, settings, updateSettings } = deps;
  const root = panelEl('div', 'pn-debug');
  root.hidden = true;
  const head = panelEl('div', 'pn-debug-head');
  const close = panelEl('button', '', '\xD7');
  const version = panelEl('span', 'pn-debug-version', VERSION_TAG);
  version.style.color = VERSION_INFO.css;
  const title = panelEl('span', '', 'Debug ');
  title.append(version);
  head.append(title, close);
  const stats = panelEl('pre', 'pn-debug-stats');
  const controls = panelEl('div', 'pn-debug-controls');
  const actions = panelEl('div', 'pn-debug-actions');
  const logEl = panelEl('pre', 'pn-debug-log');
  root.append(head, stats, controls, actions, logEl);
  parent.appendChild(root);

  let open = false;
  let raf = 0;
  let lastFrame = 0;
  let lastStats = 0;
  let lastPointT = 0;
  let lastKey = '';
  let docVersion = 0;
  const offDoc = deps.doc.onChange(() => docVersion++);
  const setOption = <K extends keyof DebugOptions>(key: K, value: DebugOptions[K]): void =>
    updateSettings({ debugOptions: { ...settings().debugOptions, [key]: value } });

  function hint(text: string): HTMLDivElement {
    return panelEl('div', 'pn-debug-hint', text);
  }
  function section(label: string, startOpen = false): HTMLDivElement {
    const details = panelEl('details', 'pn-debug-tuning');
    details.open = startOpen;
    const body = panelEl('div', 'pn-debug-controls');
    details.append(panelEl('summary', '', label), body);
    controls.append(details);
    return body;
  }
  function checkbox(into: HTMLElement, label: string, help: string, get: () => boolean, set: (v: boolean) => void): void {
    const row = panelEl('label', 'pn-debug-row');
    const input = panelEl('input', '');
    input.type = 'checkbox';
    input.checked = get();
    input.addEventListener('change', () => {
      set(input.checked);
      renderer.requestOverlay();
    });
    row.append(input, document.createTextNode(label));
    into.append(row, hint(help));
  }
  function slider(
    into: HTMLElement,
    label: string,
    help: string,
    min: number,
    max: number,
    step: number,
    get: () => number,
    set: (v: number) => void,
    unit = '',
  ): void {
    const text = (v: number): string => `${label} ${Math.round(v * 100) / 100}${unit ? ` ${unit}` : ''}`;
    const row = panelEl('label', 'pn-debug-row');
    const value = panelEl('span', 'pn-debug-label', text(get()));
    const input = panelEl('input', '');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(get());
    input.addEventListener('input', () => {
      const v = Number(input.value);
      value.textContent = text(v);
      set(v);
    });
    row.append(value, input);
    into.append(row, hint(help));
  }
  function select<V extends string>(
    into: HTMLElement,
    label: string,
    help: string,
    options: readonly (readonly [V, string])[],
    get: () => V,
    set: (v: V) => void,
  ): void {
    const row = panelEl('label', 'pn-debug-row');
    const input = panelEl('select', '');
    for (const [v, text] of options) {
      const opt = panelEl('option', '', text);
      opt.value = v;
      input.append(opt);
    }
    input.value = get();
    input.addEventListener('change', () => set(input.value as V));
    row.append(panelEl('span', 'pn-debug-label', label), input);
    into.append(row, hint(help));
  }
  function action(label: string, fn: () => void): void {
    const b = panelEl('button', '', label);
    b.type = 'button';
    b.addEventListener('click', fn);
    actions.append(b);
  }

  const show = section('Show', true);
  checkbox(
    show,
    'Pen samples',
    'A dot at every position the pen reported (green = several arrived in one event).',
    () => settings().debugOptions.showPoints,
    (v) => setOption('showPoints', v),
  );
  checkbox(
    show,
    'Stored knots + boxes',
    'For every stroke in the note: the few points its curve is stored as (corners are squares) and its bounding box.',
    () => settings().debugOptions.showBBoxes,
    (v) => setOption('showBBoxes', v),
  );
  checkbox(
    show,
    'Redrawn areas',
    'Flashes every screen area that gets redrawn. Small boxes around the pen = cheap.',
    () => settings().debugOptions.showDirty,
    (v) => setOption('showDirty', v),
  );
  checkbox(
    show,
    'Touches',
    'Rings for finger contacts (size = contact area): for tuning palm rejection.',
    () => settings().debugOptions.showTouches,
    (v) => setOption('showTouches', v),
  );
  select(
    show,
    'Solo layer',
    'Shows only one layer: paper, opaque ink, multiply ink (highlighters) or additive ink.',
    [
      ['all', 'All'],
      ['paper', 'Paper'],
      ['normal', 'Opaque ink'],
      ['multiply', 'Multiply ink'],
      ['add', 'Additive ink'],
    ],
    () => settings().debugOptions.soloLayer,
    (v) => {
      setOption('soloLayer', v);
      renderer.invalidate();
    },
  );

  const tuning = section('Try these', true);
  const setStroke = (patch: Partial<StrokeTuning>): void => updateSettings({ stroke: { ...settings().stroke, ...patch } });
  slider(
    tuning,
    'Point spacing',
    'The drawn line gets a new point only after the pen moved this far. Larger = evener line width (pen jitter disappears) but small details get coarser while drawing.',
    0.2,
    4,
    0.1,
    () => settings().stroke.minDistPx,
    (v) => setStroke({ minDistPx: v }),
    'px',
  );
  slider(
    tuning,
    'Stored accuracy',
    'The saved curve may differ from what you drew by at most this much. Larger = smaller files, and the line changes more after you lift the pen.',
    0.05,
    2,
    0.05,
    () => settings().stroke.fitTolPx,
    (v) => setStroke({ fitTolPx: v }),
    'px',
  );
  slider(
    tuning,
    'Additive darkening',
    'Additive ink first darkens what is below it by this much, as if the paper were dark there. 0 = invisible on white paper.',
    0,
    0.6,
    0.02,
    () => settings().additiveDark,
    (v) => {
      updateSettings({ additiveDark: v });
      renderer.invalidate();
    },
  );
  slider(
    tuning,
    'Page mode zoom',
    'Zooming out below this share of the fit-to-width zoom enters page mode.',
    0.1,
    0.9,
    0.05,
    () => settings().pageModeAt,
    (v) => updateSettings({ pageModeAt: v }),
  );
  const reset = panelEl('button', '', 'Reset these');
  reset.type = 'button';
  reset.addEventListener('click', () => {
    updateSettings({ stroke: { ...DEFAULT_STROKE }, additiveDark: 0.2, pageModeAt: 0.35 });
    renderer.invalidate();
    debug.log('Reset (reopen this section to see the values)');
  });
  tuning.append(reset);

  const palm = section('Palm rejection');
  slider(
    palm,
    'Palm size',
    'A lone touch bigger than this is a resting palm (never a second finger of a pinch; only when the device reports varying sizes). 0 = automatic (64 px), 120 = off. Turn on "Touches" to see your sizes.',
    0,
    120,
    2,
    () => settings().palmSizePx,
    (v) => updateSettings({ palmSizePx: v }),
    'px',
  );
  slider(
    palm,
    'Palm time',
    'A lone touch starting this soon after the pen lifts, within 250 px of where it lifted, is the hand lifting off.',
    0,
    1e3,
    25,
    () => settings().palmRejectionMs,
    (v) => updateSettings({ palmRejectionMs: v }),
    'ms',
  );
  action('Copy report', () => {
    navigator.clipboard
      .writeText(debug.report())
      .then(() => debug.log('Report copied'))
      .catch((err: unknown) => debug.warn('Copy failed', err));
  });
  if (deps.saveReport) {
    const save = deps.saveReport;
    action('Save report to vault', () => {
      save(debug.report())
        .then((path) => debug.log(`Report saved: ${path}`))
        .catch((err: unknown) => debug.error('Saving report failed', err));
    });
  }
  action('Reset toolbar', deps.resetToolbar);
  action('Self-test', () => runSelfTest(debug, doc, deps.history));
  action('Clear', () => debug.clear());

  const offOverlay = renderer.addOverlay((ctx: CanvasRenderingContext2D, v: { zoom: number }) =>
    drawDebugOverlay(ctx, v, { isOpen: () => open, debug, doc, settings, colors: POINT_COLORS }),
  );
  const offUpdate = debug.onUpdate(() => {
    if (open) renderLog();
  });

  function renderStats(): void {
    stats.textContent = formatStats(debug, doc, vp);
  }
  function renderLog(): void {
    logEl.textContent = debug
      .entries()
      .slice(-40)
      .map(
        (e) =>
          `${new Date(e.t).toISOString().slice(11, 19)} ${e.level === 'log' ? '' : `${e.level.toUpperCase()} `}${e.msg}`,
      )
      .join('\n');
  }
  function frame(now: number): void {
    if (lastFrame) debug.sample('raf.interval', now - lastFrame);
    lastFrame = now;
    if (now - lastStats > 250) {
      lastStats = now;
      renderStats();
    }
    const opts = settings().debugOptions;
    if (opts.showPoints || opts.showTouches || opts.showBBoxes) {
      const pts = debug.points();
      const t = pts.length > 0 ? pts[pts.length - 1]!.t : 0;
      const key = `${opts.showPoints}${opts.showTouches}${opts.showBBoxes}${docVersion}`;
      if (t !== lastPointT || key !== lastKey) renderer.requestOverlay();
      lastPointT = t;
      lastKey = key;
    }
    raf = window.requestAnimationFrame(frame);
  }
  function toggle(): void {
    open = !open;
    root.hidden = !open;
    if (open) {
      lastFrame = 0;
      renderStats();
      renderLog();
      raf = window.requestAnimationFrame(frame);
    } else if (raf) {
      window.cancelAnimationFrame(raf);
      raf = 0;
    }
    renderer.requestOverlay();
  }

  close.addEventListener('click', toggle);
  return {
    get open() {
      return open;
    },
    toggle,
    destroy() {
      if (raf) window.cancelAnimationFrame(raf);
      offOverlay();
      offDoc();
      offUpdate();
      root.remove();
    },
  };
}

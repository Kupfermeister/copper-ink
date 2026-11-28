// Loading data.json: deep-merge over the defaults, then migrate from the stored settingsVersion to the current one.
import type {
  Settings,
  ToolTip,
  ToolPresets,
  TipPreset,
  LegacySettingsFields,
  LegacyGestures,
  LegacyToolPresets,
  LegacyEraseMode,
  LegacyDebugOptionKey,
} from './types.ts';
import { DEFAULT_SETTINGS } from './defaults.ts';
import { DEFAULT_STROKE } from './sections/ink.ts';

/** Deep-merges loaded data over the defaults: missing or wrongly-typed values fall back to defaults, unknown keys are kept. */
export function mergeSettings(loaded: unknown): Settings {
  const s = deepMerge(structuredClone(DEFAULT_SETTINGS), loaded) as Settings;
  const from = isObj(loaded) && typeof loaded.settingsVersion == 'number' ? loaded.settingsVersion : 0;
  if (from < 2) {
    // v2: highlighters multiply by default; the old muted pen palette becomes the vibrant one.
    const hl = (c: string): string => (c.includes('/') ? c : `${c.slice(0, 7)}bf/multiply`);
    s.presets.highlighter = { ...s.presets.highlighter, colors: s.presets.highlighter.colors.map(hl) };
    s.tools.highlighter = { ...s.tools.highlighter, color: hl(s.tools.highlighter.color) };
    for (const id of ['pen', 'feather', 'fill']) {
      s.presets[id] = { ...s.presets[id], colors: DEFAULT_SETTINGS.presets[id].colors.slice() };
      s.tools[id] = { ...s.tools[id], color: DEFAULT_SETTINGS.tools[id].color };
    }
    s.settingsVersion = 2;
  }
  if (from < 3) {
    // v3: presets move to the new palette.
    for (const id of ['pen', 'feather', 'highlighter', 'fill']) {
      s.presets[id] = { ...s.presets[id], colors: DEFAULT_SETTINGS.presets[id].colors.slice() };
      s.tools[id] = { ...s.tools[id], color: DEFAULT_SETTINGS.tools[id].color };
    }
    s.settingsVersion = 3;
  }
  if (from < 4) {
    // v4: sizes became tip profiles; the eraser lost its "parts" mode.
    for (const id of Object.keys(DEFAULT_SETTINGS.presets)) {
      s.presets[id] = { ...s.presets[id], tips: DEFAULT_SETTINGS.presets[id].tips.map((t) => ({ ...t })) };
      delete (s.presets[id] as ToolPresets & LegacyToolPresets).sizes;
    }
    for (const id of ['pen', 'feather', 'highlighter'])
      s.tools[id] = { ...s.tools[id], tip: { ...DEFAULT_SETTINGS.tools[id].tip } as ToolTip };
    if ((s.tools.eraser.eraseMode as LegacyEraseMode | undefined) === 'parts')
      s.tools.eraser = { ...s.tools.eraser, eraseMode: 'precise' };
    s.settingsVersion = 4;
  }
  if (from < 5) {
    // v5: ink is opaque. Colors lose their alpha byte; highlighters get lighter defaults to make up for it.
    const strip = (c: string): string => c.replace(/^(#[0-9a-f]{6})[0-9a-f]{2}(\/.*)?$/i, '$1$2');
    for (const id of Object.keys(s.tools)) s.tools[id] = { ...s.tools[id], color: strip(s.tools[id].color) };
    for (const id of Object.keys(s.presets))
      s.presets[id] = { ...s.presets[id], colors: s.presets[id].colors.map(strip) };
    s.presets.highlighter = { ...s.presets.highlighter, colors: DEFAULT_SETTINGS.presets.highlighter.colors.slice() };
    s.tools.highlighter = { ...s.tools.highlighter, color: DEFAULT_SETTINGS.tools.highlighter.color };
    s.settingsVersion = 5;
  }
  if (from < 7) {
    // v7 and v8: new stroke pipelines; the old knobs mean nothing now.
    s.stroke = { ...DEFAULT_STROKE };
    s.settingsVersion = 7;
  }
  if (from < 8) {
    s.stroke = { ...DEFAULT_STROKE };
    s.settingsVersion = 8;
  }
  if (from < 9) {
    // v9: every eraser tip carries its own erase mode; debug mode starts off.
    const mode = s.tools.eraser.eraseMode ?? 'object';
    s.presets.eraser = {
      ...s.presets.eraser,
      tips: s.presets.eraser.tips.map((t) => ({ ...t, erase: t.erase ?? mode })),
    };
    s.debug = false;
    s.settingsVersion = 9;
  }
  if (from < 10) {
    // v10: no prediction or smoothing any more; the lasso has its own colors instead of borrowing the pen's.
    s.stroke = { ...DEFAULT_STROKE };
    const legacy = s as Settings & LegacySettingsFields;
    delete legacy.prediction;
    delete legacy.predictionMs;
    delete legacy.streamline;
    const d = s.debugOptions as unknown as Partial<Record<LegacyDebugOptionKey, unknown>>;
    const removed: LegacyDebugOptionKey[] = [
      'showPrediction',
      'renderMode',
      'desynchronized',
      'fullRedraw',
      'showStroke',
      'panCacheMs',
    ];
    for (const k of removed) delete d[k];
    if (s.presets.lasso.colors.length === 0)
      s.presets.lasso = { ...s.presets.lasso, colors: DEFAULT_SETTINGS.presets.lasso.colors.slice() };
    if (!s.presets.lasso.colors.includes(s.tools.lasso.color))
      s.tools.lasso = { ...s.tools.lasso, color: s.presets.lasso.colors[0] };
    s.settingsVersion = 10;
  }
  if (from < 11) {
    // v11: pages turn one way only; the one-finger tap is gone.
    if ((s.orientation as LegacySettingsFields['orientation']) === 'right') s.orientation = 'left';
    delete (s.gestures as Settings['gestures'] & LegacyGestures).oneFinger;
    s.settingsVersion = 11;
  }
  if (from < 12) {
    // v12: page mode starts further out.
    if (s.pageModeAt === 0.55) s.pageModeAt = 0.35;
    s.settingsVersion = 12;
  }
  if (from < 13) {
    // v13: the stored curve stays closer to the drawn line.
    s.stroke = { ...DEFAULT_STROKE };
    s.settingsVersion = 13;
  }
  if (from < 14) {
    // v14: multiply and add blends become overlay.
    const toOverlay = (c: string): string => c.replace(/\/(multiply|add)$/, '/overlay');
    for (const id of Object.keys(s.tools)) s.tools[id] = { ...s.tools[id], color: toOverlay(s.tools[id].color) };
    for (const id of Object.keys(s.presets))
      s.presets[id] = { ...s.presets[id], colors: s.presets[id].colors.map(toOverlay) };
    s.settingsVersion = 14;
  }
  if (from < 15) {
    if (s.autoOpenEditor === 'mobile') s.autoOpenEditor = 'always';
    s.settingsVersion = 15;
  }
  if (from < 16) {
    // v16: black is always the first pen and feather color.
    for (const id of ['pen', 'feather']) {
      const p: ToolPresets | undefined = s.presets[id];
      if (p)
        s.presets[id] = {
          ...p,
          colors: ['#111111', ...p.colors.filter((c) => !/^#111111(?:ff)?(?:\/normal)?$/i.test(c))],
        };
    }
    s.settingsVersion = 16;
  }
  if (from < 17) {
    // v17: one-finger tap action and the palm switches; their defaults come from the merge.
    s.settingsVersion = 17;
  }
  if (from < 18) {
    // v18 (WINDOWED (experimental, v18)): the windowed switch; its default comes from the merge.
    s.settingsVersion = 18;
  }
  if (from < 19) {
    // v19 (WINDOWED): writing inside the tab becomes the default, also for notes set up before.
    s.windowed = true;
    s.settingsVersion = 19;
  }
  if (from < 20) {
    // v20: "One finger selects"; its default comes from the merge.
    s.settingsVersion = 20;
  }
  if (from < 21) {
    // v21: the feather tool is gone; its tips join the ballpoint's (the glow pen's defaults come from the merge).
    const same = (a: TipPreset, b: TipPreset): boolean =>
      a.shape === b.shape && a.size === b.size && a.thin === b.thin && a.angle === b.angle;
    const pen = s.presets.pen;
    const feather = s.presets.feather?.tips ?? [];
    if (pen) s.presets.pen = { ...pen, tips: [...pen.tips, ...feather.filter((t) => !pen.tips.some((p) => same(p, t)))] };
    s.settingsVersion = 21;
  }
  if (from < 22) {
    // v22: the glow pen is gone; each of its colors becomes a glow color ("#core+#ring") of the ballpoint.
    const inner = (s.tools.glow?.inner ?? '#ff4fd8').slice(0, 7).toLowerCase();
    const pen = s.presets.pen;
    const glow = (s.presets.glow?.colors ?? []).map((c) => `${inner}+${c.slice(0, 7).toLowerCase()}`);
    if (pen) s.presets.pen = { ...pen, colors: [...pen.colors, ...glow.filter((c, i) => !pen.colors.includes(c) && glow.indexOf(c) === i)] };
    s.settingsVersion = 22;
  }
  if (from < 23) {
    // v23: palette colors are short "#rgb" and old colors are dropped (back to the defaults). How a color goes down
    // (solid, overlay, glow) is now part of the tip: highlighter tips are overlays, the ballpoint gets a glow tip.
    for (const id of Object.keys(s.tools))
      s.tools[id] = { ...s.tools[id], color: DEFAULT_SETTINGS.tools[id]?.color ?? '#000' };
    for (const id of Object.keys(s.presets))
      s.presets[id] = { ...s.presets[id], colors: (DEFAULT_SETTINGS.presets[id]?.colors ?? []).slice() };
    const hl = s.presets.highlighter;
    if (hl) s.presets.highlighter = { ...hl, tips: hl.tips.map((t) => ({ ...t, ink: t.ink ?? 'overlay' })) };
    const hlTool = s.tools.highlighter;
    if (hlTool?.tip) s.tools.highlighter = { ...hlTool, tip: { ...hlTool.tip, ink: hlTool.tip.ink ?? 'overlay' } };
    const pen = s.presets.pen;
    if (pen && !pen.tips.some((t) => t.ink === 'glow')) {
      const glow = DEFAULT_SETTINGS.presets.pen.tips.find((t) => t.ink === 'glow');
      if (glow) s.presets.pen = { ...pen, tips: [...pen.tips, { ...glow }] };
    }
    s.settingsVersion = 23;
  }
  if (from < 24) {
    // v24: the ballpoint's new default colors (the first one still follows the page).
    const pen = s.presets.pen;
    if (pen) s.presets.pen = { ...pen, colors: DEFAULT_SETTINGS.presets.pen.colors.slice() };
    if (s.tools.pen) s.tools.pen = { ...s.tools.pen, color: DEFAULT_SETTINGS.tools.pen.color };
    s.settingsVersion = 24;
  }
  if (from < 25) {
    // v25: a glow is drawn with a ball only; glow chisel tips (which could not be drawn) go.
    const pen = s.presets.pen;
    if (pen) {
      const tips = pen.tips.filter((t) => !(t.ink === 'glow' && t.shape === 'nib'));
      s.presets.pen = { ...pen, tips: tips.length > 0 ? tips : DEFAULT_SETTINGS.presets.pen.tips.map((t) => ({ ...t })) };
    }
    const tip = s.tools.pen?.tip;
    if (tip && tip.ink === 'glow' && tip.shape === 'nib') s.tools.pen = { ...s.tools.pen, tip: { ...tip, shape: 'round', thin: s.tools.pen.size } };
    s.settingsVersion = 25;
  }
  return s;
}

export function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v == 'object' && v !== null && !Array.isArray(v);
}

/** Objects merge key by key; arrays are taken whole if their items match the default's item type; scalars only if same type. */
export function deepMerge(base: unknown, over: unknown): unknown {
  if (over === undefined) return base;
  if (isObj(base)) {
    if (!isObj(over)) return base;
    const out: Record<string, unknown> = { ...base };
    for (const k of Object.keys(over)) out[k] = k in base ? deepMerge(base[k], over[k]) : over[k];
    return out;
  }
  return Array.isArray(base)
    ? Array.isArray(over) && (base.length === 0 || over.every((x) => typeof x == typeof base[0]))
      ? over.slice()
      : base
    : typeof over == typeof base
      ? over
      : base;
}

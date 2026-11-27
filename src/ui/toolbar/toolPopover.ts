import { hexToHsv, hsvToHex } from '../../core/color.ts';
import { formatPaint, parsePaint } from '../../core/paint.ts';
import { AUTO_INK } from '../../core/theme.ts';
import type { Paint } from '../../core/types.ts';
import type { EraseMode, TipPreset, ToolSettings } from '../../settings/types.ts';
import { colorSource, DEFAULT_INK_TOOLS, SHAPE_TOOLS, SIZE_RANGE } from '../../tools/builtin.ts';
import type { ToolId } from '../../tools/tool.ts';
import { createColorPicker } from '../colorPicker.ts';
import { el, fmt1, segmented, slider } from './controls.ts';
import { armedItem, section } from './menuPopover.ts';
import { COLOR_TYPES, DEFAULT_GLOW_RING, PEN_COLOR_TYPES, tipVars, type ColorType } from './options.ts';
import type { ToolbarCtx } from './toolbar.ts';

/** Is this preset what the tool currently draws with? */
export function isCurrentTip(id: ToolId, t: TipPreset, ts: ToolSettings): boolean {
  if (Math.abs(t.size - ts.size) > 1e-6) return false;
  if (id === 'eraser')
    return (t.erase ?? 'object') === (ts.eraseMode ?? 'object') && !!t.markers === !!ts.eraseMarkers;
  const shape = ts.tip?.shape ?? 'round';
  return shape !== t.shape
    ? false
    : shape === 'round' ||
        (Math.abs((ts.tip?.thin ?? 0) - t.thin) < 1e-6 && Math.abs((ts.tip?.angle ?? 0) - t.angle) < 1e-6);
}

/** Makes the tool draw with a tip preset. */
export function useTip(ctx: ToolbarCtx, id: ToolId, t: TipPreset): void {
  if (id === 'eraser') ctx.setTool(id, { size: t.size, eraseMode: t.erase ?? 'object', eraseMarkers: !!t.markers });
  else if (id === 'fill') ctx.setTool(id, { size: t.size });
  else ctx.setTool(id, { size: t.size, tip: { shape: t.shape, angle: t.angle, thin: t.thin, follow: false } });
}

const eraseLabel = (t: TipPreset): string =>
  `${(t.erase ?? 'object') === 'precise' ? 'Precise eraser' : 'Stroke eraser'}${t.markers ? ', markers only' : ''}`;
export const tipLabel = (id: ToolId, t: TipPreset): string =>
  id === 'eraser' ? `${eraseLabel(t)} ${fmt1(t.size)}` : `${t.shape === 'round' ? 'Ball' : 'Chisel'} ${fmt1(t.size)}`;

/** Edits one tip: ball = size; chisel = wide, thin, angle. Eraser: size and what it erases. */
export function buildTipMenu(ctx: ToolbarCtx, id: ToolId, index: number, p: HTMLElement): void {
  const max = SIZE_RANGE[id]?.[1] ?? 40;
  const min = SIZE_RANGE[id]?.[0] ?? 0.3;
  const cur = (): TipPreset => ctx.presets()[id].tips[Math.min(index, ctx.presets()[id].tips.length - 1)];
  const apply = (patch: Partial<TipPreset>): void => {
    const tips = ctx.presets()[id].tips.map((t) => ({ ...t }));
    const t = Object.assign(tips[index], patch);
    if (t.shape === 'round') t.thin = t.size;
    else t.thin = Math.min(t.thin, t.size);
    ctx.setPresets(id, { tips });
    useTip(ctx, id, t);
    drawPreview();
    syncThin();
  };
  const preview = el('div', 'pn-tipbig');
  const drawPreview = (): void => {
    for (const [k, v] of Object.entries(tipVars(cur(), max, 64))) preview.style.setProperty(k, v);
    if (id === 'eraser') preview.dataset.erase = cur().erase ?? 'object';
  };
  drawPreview();
  const controls = el('div', 'pn-field');
  let thinEl: HTMLElement | null = null;
  /** Wide limits Thin: keep the Thin slider's range and value in step without rebuilding it mid-drag. */
  const syncThin = (): void => {
    const t = cur();
    const input = thinEl?.querySelector('input');
    if (!thinEl || !input || t.shape !== 'nib') return;
    input.max = String(Math.max(0.4, t.size));
    if (document.activeElement !== input) input.value = String(t.thin);
    thinEl.firstElementChild!.textContent = `Thin ${fmt1(t.thin)}`;
  };
  const sync = (): void => {
    const t = cur();
    thinEl = null;
    if (t.shape === 'round') {
      controls.replaceChildren(slider('Size', min, max, 0.1, t.size, fmt1, (v) => apply({ size: v }), true));
    } else {
      thinEl = slider('Thin', 0.2, Math.max(0.4, t.size), 0.1, t.thin, fmt1, (v) => apply({ thin: v }));
      controls.replaceChildren(
        slider('Wide', Math.max(min, 1), max, 0.1, t.size, fmt1, (v) => apply({ size: v }), true),
        thinEl,
        slider('Angle', 0, 180, 1, t.angle, (v) => `${Math.round(v)}°`, (v) => apply({ angle: v })),
      );
    }
  };
  const wrap = el('div', 'pn-tipbig-wrap');
  wrap.append(preview);
  p.append(wrap);
  if (SHAPE_TOOLS.has(id)) {
    p.append(
      segmented<TipPreset['shape']>(
        [
          ['round', 'Ball'],
          ['nib', 'Chisel'],
        ],
        cur().shape,
        (shape) => {
          apply(
            shape === 'nib' ? { shape, thin: Math.max(0.4, cur().size / 4), angle: cur().angle || 35 } : { shape },
          );
          sync();
        },
      ),
    );
  }
  if (id === 'eraser') {
    p.append(
      section('Erases'),
      segmented<EraseMode>(
        [
          ['object', '● Whole strokes'],
          ['precise', '◎ Precisely'],
        ],
        cur().erase ?? 'object',
        (erase) => apply({ erase }),
      ),
      segmented<'all' | 'markers'>(
        [
          ['all', 'All ink'],
          ['markers', 'Markers only'],
        ],
        cur().markers ? 'markers' : 'all',
        (v) => apply({ markers: v === 'markers' }),
      ),
      el(
        'div',
        'pn-menu-hint',
        'Whole strokes: everything the eraser touches disappears. Precisely: cuts the ink exactly at the eraser edge (fills keep an outline around it). Markers only: pen ink stays.',
      ),
    );
  }
  p.append(controls);
  sync();
  p.append(
    armedItem(
      ctx.closePopover,
      'trash',
      'Delete tip',
      'Tap again to delete',
      () => {
        const tips = ctx.presets()[id].tips.filter((_, i) => i !== index);
        ctx.setPresets(id, { tips });
        useTip(ctx, id, tips[Math.min(index, tips.length - 1)]);
      },
      ctx.presets()[id].tips.length <= 1,
    ),
  );
}

const COLOR_TYPE_HINT: Record<ColorType, string> = {
  normal: 'Covers what is below it, like a pen.',
  overlay:
    'Like a highlighter: it darkens light paper (multiply) and lights up dark paper (add), so it never hides what is below. Overlapping strokes never get stronger.',
  glow: 'A glowing line: the center color on top of all ink, a ring twice as wide below all ink, and a see-through haze three times as wide below that.',
};
const colorTypeOf = (p: Paint): ColorType =>
  p.ring ? 'glow' : p.overlay || p.blend !== 'normal' ? 'overlay' : 'normal';
/** Perceived lightness of #rrggbb in [0, 1]. */
const lightness = (hex: string): number => {
  const n = parseInt(hex.slice(1, 7), 16) || 0;
  return (0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;
};

/** Edits one color: an inline picker and how the color paints. */
export function buildColorMenu(ctx: ToolbarCtx, id: ToolId, index: number, p: HTMLElement): void {
  const { deps } = ctx;
  /** The lasso edits the pen's colors. */
  const src = colorSource(id);
  const paint = (): Paint => parsePaint(ctx.presets()[src].colors[index] ?? ctx.tools()[id].color);
  // Dragging the picker fires on every pointer move: settings are written once per frame.
  let next: string | null = null;
  let raf = 0;
  const commit = (): void => {
    raf = 0;
    if (next === null || !p.isConnected) return;
    let v = next;
    next = null;
    // Only the first pen color may be the page-following ink: elsewhere it becomes a fixed near-black.
    if (index > 0 || !DEFAULT_INK_TOOLS.has(src)) {
      const pp = parsePaint(v);
      if (pp.hex.toLowerCase() === AUTO_INK && pp.blend === 'normal' && !pp.overlay) v = formatPaint({ ...pp, hex: '#121212' });
    }
    const colors = ctx.presets()[src].colors.slice();
    const old = colors[index];
    colors[index] = v;
    ctx.setPresets(src, { colors });
    ctx.setTool(id, { color: v });
    // Edited from the lasso: the pen keeps drawing with the edited color.
    if (src !== id && ctx.tools()[src]?.color === old) ctx.setTool(src, { color: v });
  };
  const change = (patch: Partial<Paint>): void => {
    next = formatPaint({ ...(next ? parsePaint(next) : paint()), ...patch });
    if (!raf) raf = window.requestAnimationFrame(commit);
  };
  p.classList.add('pn-color-pop');
  /** Glow colors: which of the two the picker edits. */
  let part: 'core' | 'ring' = 'core';
  const now = (): Paint => (next ? parsePaint(next) : paint());
  const picker = createColorPicker(
    paint().hex,
    (hex) => change(part === 'ring' ? { ring: hex } : { hex }),
    () => {
      deps.onColor?.(next ?? formatPaint(paint()));
    },
  );
  const parts = segmented<'core' | 'ring'>(
    [
      ['core', 'Center'],
      ['ring', 'Ring'],
    ],
    part,
    (v) => {
      part = v;
      const cur = now();
      picker.set(v === 'ring' ? (cur.ring ?? cur.hex) : cur.hex);
    },
  );
  parts.hidden = colorTypeOf(paint()) !== 'glow';
  const hint = el('div', 'pn-menu-hint', COLOR_TYPE_HINT[colorTypeOf(paint())]);
  p.append(
    picker.el,
    parts,
    section('Color type'),
    segmented(src === 'pen' ? PEN_COLOR_TYPES : COLOR_TYPES, colorTypeOf(paint()), (type) => {
      hint.textContent = COLOR_TYPE_HINT[type];
      const cur = now();
      if (type === 'glow') {
        // A light color stays the center; a darker one becomes the ring round a white center.
        const light = lightness(cur.hex) > 0.75;
        change({
          hex: light ? cur.hex : '#ffffff',
          ring: cur.ring ?? (light ? DEFAULT_GLOW_RING : cur.hex),
          blend: 'normal',
          overlay: false,
        });
      } else
        change(
          type === 'overlay'
            ? { blend: 'multiply', overlay: true, ring: undefined }
            : { blend: 'normal', overlay: false, ring: undefined },
        );
      parts.hidden = type !== 'glow';
      part = 'core';
      picker.set(now().hex);
      for (const [i, b] of Array.from(parts.children).entries()) b.classList.toggle('is-active', i === 0);
      deps.onColor?.(next!);
    }),
    hint,
    armedItem(
      ctx.closePopover,
      'trash',
      'Delete color',
      'Tap again to delete',
      () => {
        if (raf) window.cancelAnimationFrame(raf);
        const colors = ctx.presets()[src].colors.filter((_, i) => i !== index);
        ctx.setPresets(src, { colors });
        ctx.setTool(id, { color: colors[Math.min(index, colors.length - 1)] });
      },
      ctx.presets()[src].colors.length <= 1 || (index === 0 && DEFAULT_INK_TOOLS.has(src)),
    ),
  );
}

/** The lasso's 'Partly' threshold. */
export function buildLassoMenu(ctx: ToolbarCtx, p: HTMLElement): void {
  const { deps } = ctx;
  p.append(
    slider(
      'Selected when inside by',
      5,
      95,
      5,
      Math.round(deps.settings().lasso.threshold * 100),
      (v) => `${Math.round(v)}%`,
      (v) => {
        deps.updateSettings({ lasso: { ...deps.settings().lasso, threshold: v / 100 } });
        ctx.refresh();
      },
    ),
    el('div', 'pn-menu-hint', 'How much of a stroke (by length) has to be inside the loop.'),
  );
}

/** Adds a color right away (the current one, hue turned a bit so it is visibly new) and opens its editor. */
export function addColor(ctx: ToolbarCtx, id: ToolId): void {
  const src = colorSource(id);
  const cur = parsePaint(ctx.tools()[id].color);
  const hsv = hexToHsv(cur.hex) ?? { h: 0, s: 0, v: 0 };
  const hex = hsvToHex(hsv.s < 0.1 ? { h: 210, s: 0.7, v: 0.85 } : { ...hsv, h: (hsv.h + 40) % 360 });
  const v = formatPaint({ hex, blend: cur.blend });
  const at = ctx.presets()[src].colors.length;
  ctx.setPresets(src, { colors: [...ctx.presets()[src].colors, v] });
  ctx.setTool(id, { color: v });
  const b = ctx.bar.querySelector<HTMLElement>(`[data-pk="c:${at}"]`);
  if (b) ctx.togglePopover(b, `c:${at}`, `${ctx.toolLabel(id)} color`, (p) => buildColorMenu(ctx, id, at, p));
}

/** Adds a copy of the current tip and opens its editor. */
export function addTip(ctx: ToolbarCtx, id: ToolId): void {
  const list = ctx.presets()[id].tips;
  const ts = ctx.tools()[id];
  const base: TipPreset = list.find((t) => isCurrentTip(id, t, ts)) ??
    list[list.length - 1] ?? { shape: 'round', size: ts.size, thin: ts.size, angle: 0 };
  const at = list.length;
  const t = { ...base };
  ctx.setPresets(id, { tips: [...list.map((x) => ({ ...x })), t] });
  useTip(ctx, id, t);
  const b = ctx.bar.querySelector<HTMLElement>(`[data-pk="s:${at}"]`);
  if (b) ctx.togglePopover(b, `s:${at}`, `${ctx.toolLabel(id)} tip`, (p) => buildTipMenu(ctx, id, at, p));
}

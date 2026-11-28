import { hexToHsv, hsvToHex, shortHex } from '../../core/color.ts';
import { AUTO_INK } from '../../core/theme.ts';
import type { EraseMode, InkType, TipPreset, ToolSettings } from '../../settings/types.ts';
import { colorSource, DEFAULT_INK_TOOLS, SHAPE_TOOLS, SIZE_RANGE } from '../../tools/builtin.ts';
import type { ToolId } from '../../tools/tool.ts';
import { createColorPicker } from '../colorPicker.ts';
import { el, fmt1, iconSegmented, segmented, slider } from './controls.ts';
import { armedItem, section } from './menuPopover.ts';
import { INK_TYPES, PEN_INK_TYPES, tipVars } from './options.ts';
import type { ToolbarCtx } from './toolbar.ts';

/** Tools whose tips carry an ink type (solid / overlay, and glow for the ballpoint). */
const INK_TOOLS: ReadonlySet<ToolId> = new Set(['pen', 'highlighter', 'fill']);
const inkOf = (t: { ink?: InkType } | undefined): InkType => t?.ink ?? 'normal';
/** Precise eraser defaults: no leftovers taken along, 32 points per turn round a cut fill. */
export const DEFAULT_CRUMBS = 0;
export const DEFAULT_FILL_STEPS = 32;

/** Is this preset what the tool currently draws with? */
export function isCurrentTip(id: ToolId, t: TipPreset, ts: ToolSettings): boolean {
  if (Math.abs(t.size - ts.size) > 1e-6) return false;
  if (id === 'eraser')
    return (
      (t.erase ?? 'object') === (ts.eraseMode ?? 'object') &&
      !!t.markers === !!ts.eraseMarkers &&
      (t.crumbs ?? DEFAULT_CRUMBS) === (ts.eraseCrumbs ?? DEFAULT_CRUMBS) &&
      (t.fillSteps ?? DEFAULT_FILL_STEPS) === (ts.eraseFillSteps ?? DEFAULT_FILL_STEPS)
    );
  if (inkOf(t) !== inkOf(ts.tip)) return false;
  if (inkOf(t) === 'glow' && (t.core ?? '#fff') !== (ts.tip?.core ?? '#fff')) return false;
  if (id === 'fill') return true;
  const shape = ts.tip?.shape ?? 'round';
  return shape !== t.shape
    ? false
    : shape === 'round' ||
        (Math.abs((ts.tip?.thin ?? 0) - t.thin) < 1e-6 && Math.abs((ts.tip?.angle ?? 0) - t.angle) < 1e-6);
}

/** Makes the tool draw with a tip preset. */
export function useTip(ctx: ToolbarCtx, id: ToolId, t: TipPreset): void {
  if (id === 'eraser')
    ctx.setTool(id, {
      size: t.size,
      eraseMode: t.erase ?? 'object',
      eraseMarkers: !!t.markers,
      eraseCrumbs: t.crumbs ?? DEFAULT_CRUMBS,
      eraseFillSteps: t.fillSteps ?? DEFAULT_FILL_STEPS,
    });
  else {
    const tip = { shape: t.shape, angle: t.angle, thin: t.thin, follow: false, ink: inkOf(t) };
    ctx.setTool(id, { size: t.size, tip: inkOf(t) === 'glow' ? { ...tip, core: t.core ?? '#fff' } : tip });
  }
}

const eraseLabel = (t: TipPreset): string =>
  `${(t.erase ?? 'object') === 'precise' ? 'Precise eraser' : 'Stroke eraser'}${t.markers ? ', markers only' : ''}`;
const INK_LABEL: Record<InkType, string> = { normal: '', overlay: ' overlay', glow: ' glow' };
export const tipLabel = (id: ToolId, t: TipPreset): string =>
  id === 'eraser'
    ? `${eraseLabel(t)} ${fmt1(t.size)}`
    : `${t.shape === 'round' ? 'Ball' : 'Chisel'}${INK_LABEL[inkOf(t)]} ${fmt1(t.size)}`;

const INK_HINT: Record<InkType, string> = {
  normal: 'Solid: covers what is below it, like a pen.',
  overlay:
    'Overlay: like a highlighter, it darkens light paper and lights up dark paper, so it never hides what is below.',
  glow: 'Glow: one stroke drawn three times: the center color on top, a ring four times as wide under all ink and a see-through haze eight times as wide below that.',
};

/** The tip preview's look: its ink type and the colors it would draw with (see the [data-ink] rules). */
export function styleTipPreview(node: HTMLElement, t: TipPreset, color: string): void {
  node.dataset.ink = inkOf(t);
  node.style.setProperty('--tip-color', color);
  node.style.setProperty('--tip-core', t.core ?? '#fff');
}

/** Edits one tip: ball = size; chisel = wide, thin, angle; how it lays its color down. Eraser: size and what it erases. */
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
    if (id === 'eraser') {
      preview.dataset.erase = cur().erase ?? 'object';
      preview.toggleAttribute('data-markers', !!cur().markers);
    } else styleTipPreview(preview, cur(), ctx.tools()[id]?.color ?? AUTO_INK);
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
  const shapeRow = SHAPE_TOOLS.has(id)
    ? segmented<TipPreset['shape']>(
        [
          ['round', 'Ball'],
          ['nib', 'Chisel'],
        ],
        cur().shape,
        (shape) => {
          apply(shape === 'nib' ? { shape, thin: Math.max(0.4, cur().size / 4), angle: cur().angle || 35 } : { shape });
          sync();
        },
      )
    : null;
  if (INK_TOOLS.has(id)) {
    const hint = el('div', 'pn-menu-hint', INK_HINT[inkOf(cur())]);
    // A glow tip: its core color (the palette color is the ring).
    const core = el('div', 'pn-field pn-glow-core');
    const corePicker = createColorPicker(
      cur().core ?? '#fff',
      (hex) => apply({ core: hex }),
      () => {},
    );
    core.append(el('div', 'pn-menu-label', 'Center color'), corePicker.el);
    const showGlow = (): void => {
      const glow = inkOf(cur()) === 'glow';
      core.hidden = !glow;
      if (shapeRow) shapeRow.hidden = glow;
    };
    p.append(
      section('Ink'),
      iconSegmented(id === 'pen' ? PEN_INK_TYPES : INK_TYPES, inkOf(cur()), (ink) => {
        hint.textContent = INK_HINT[ink];
        // Glow is drawn with a ball only.
        apply(ink === 'glow' ? { ink, shape: 'round', core: cur().core ?? '#fff' } : { ink });
        showGlow();
        sync();
      }),
      hint,
      core,
    );
    showGlow();
  }
  if (shapeRow) p.append(shapeRow);
  if (id === 'eraser') {
    const precise = el('div', 'pn-field');
    const showPrecise = (): void => {
      precise.hidden = (cur().erase ?? 'object') !== 'precise';
    };
    precise.append(
      slider(
        'Take leftovers up to',
        0,
        60,
        2,
        cur().crumbs ?? DEFAULT_CRUMBS,
        (v) => (v === 0 ? 'off' : `${Math.round(v)} px`),
        (v) => apply({ crumbs: v }),
      ),
      el(
        'div',
        'pn-menu-hint',
        'Pieces of a cut stroke this short (on screen) are erased with it, so no crumbs stay behind.',
      ),
      slider(
        'Fill edge precision',
        8,
        96,
        4,
        cur().fillSteps ?? DEFAULT_FILL_STEPS,
        (v) => String(Math.round(v)),
        (v) => apply({ fillSteps: v }),
      ),
      el('div', 'pn-menu-hint', 'How closely the new edge of a cut fill follows the round eraser (points per turn).'),
    );
    p.append(
      section('Erases'),
      iconSegmented<EraseMode>(
        [
          ['object', 'wave', 'Whole strokes'],
          ['precise', 'scissors', 'Precisely'],
        ],
        cur().erase ?? 'object',
        (erase) => {
          apply({ erase });
          showPrecise();
        },
      ),
      iconSegmented<'all' | 'markers'>(
        [
          ['all', 'pen', 'All ink'],
          ['markers', 'highlighter', 'Markers only'],
        ],
        cur().markers ? 'markers' : 'all',
        (v) => apply({ markers: v === 'markers' }),
      ),
      precise,
    );
    showPrecise();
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

/** Edits one palette color (short "#rgb") with an inline picker. How it goes down is up to the tip. */
export function buildColorMenu(ctx: ToolbarCtx, id: ToolId, index: number, p: HTMLElement): void {
  const { deps } = ctx;
  /** The lasso edits the pen's colors. */
  const src = colorSource(id);
  const color = (): string => ctx.presets()[src].colors[index] ?? ctx.tools()[id].color;
  // Dragging the picker fires on every pointer move: settings are written once per frame.
  let next: string | null = null;
  let raf = 0;
  const commit = (): void => {
    raf = 0;
    if (next === null || !p.isConnected) return;
    let v = next;
    next = null;
    // Only the first pen color may be the page-following ink: elsewhere black becomes a fixed near-black.
    if ((index > 0 || !DEFAULT_INK_TOOLS.has(src)) && v === AUTO_INK) v = '#111';
    const colors = ctx.presets()[src].colors.slice();
    const old = colors[index];
    colors[index] = v;
    ctx.setPresets(src, { colors });
    ctx.setTool(id, { color: v });
    // Edited from the lasso: the pen keeps drawing with the edited color.
    if (src !== id && ctx.tools()[src]?.color === old) ctx.setTool(src, { color: v });
  };
  p.classList.add('pn-color-pop');
  const picker = createColorPicker(
    color(),
    (hex) => {
      next = shortHex(hex) ?? hex;
      if (!raf) raf = window.requestAnimationFrame(commit);
    },
    () => {
      deps.onColor?.(next ?? color());
    },
  );
  p.append(
    picker.el,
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
  const hsv = hexToHsv(ctx.tools()[id].color) ?? { h: 0, s: 0, v: 0 };
  const v = shortHex(hsvToHex(hsv.s < 0.1 ? { h: 210, s: 0.7, v: 0.85 } : { ...hsv, h: (hsv.h + 40) % 360 })) ?? '#26d';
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

import { parsePaint } from '../../core/paint.ts';
import { AUTO_INK, themeOf } from '../../core/theme.ts';
import { DEFAULT_INK_TOOLS, SIZE_RANGE } from '../../tools/builtin.ts';
import type { ToolId } from '../../tools/tool.ts';
import { button, el, pressable } from './controls.ts';
import { LASSO_MODES, tipVars } from './options.ts';
import type { ToolbarCtx } from './toolbar.ts';
import {
  addColor,
  addTip,
  buildColorMenu,
  buildLassoMenu,
  buildTipMenu,
  isCurrentTip,
  tipLabel,
  useTip,
} from './toolPopover.ts';

/** Tip size label: one decimal below 10. */
/** Core colors offered for the glow pen. */
const GLOW_CORES = ['#ffffff', '#ff4fd8', '#fff36b', '#7df9ff', '#b6ff7a', '#ffb36b'];

const fmtSize = (v: number): string => (v < 10 ? String(Math.round(v * 10) / 10) : String(Math.round(v)));

export interface Subbar {
  /** Rebuilds the second row for a tool: its colors, its tips, and tool specific chips. */
  rebuild(id: ToolId, showColor: boolean, showSizes: boolean): void;
  /** Ends a swatch drag in progress. */
  cancelDrag(): void;
}

export function createSubbar(ctx: ToolbarCtx): Subbar {
  const { deps, root, swatches, sizes } = ctx;
  /** Set briefly after a drag so the swatch's click does not also fire. */
  let justDragged = false;
  let endDrag: (() => boolean) | null = null;

  /** Drag a swatch (except the first) to reorder colors: mouse / pen drag right away, a finger after a long press. */
  function dragToReorder(hit: HTMLElement, id: ToolId, from: number, hex: string): void {
    hit.addEventListener('pointerdown', (down) => {
      if (down.pointerType === 'mouse' && down.button !== 0) return;
      endDrag?.();
      const touch = down.pointerType === 'touch';
      const x0 = down.clientX;
      const y0 = down.clientY;
      let ghost: HTMLElement | null = null;
      let armed = !touch;
      let to = from;
      let pressTimer = 0;
      const hits = (): HTMLElement[] => Array.from(swatches.querySelectorAll<HTMLElement>('.pn-swatch-hit'));
      const mark = (): void => {
        hits().forEach((h, i) => {
          h.classList.toggle('is-drop-before', i === to && to < from);
          h.classList.toggle('is-drop-after', i === to && to > from);
        });
      };
      const lift = (): void => {
        ghost = el('div', 'pn-drag-ghost');
        ghost.style.backgroundColor = hex;
        root.append(ghost);
        hit.classList.add('is-dragging');
      };
      const onMove = (e: PointerEvent): void => {
        if (e.pointerId !== down.pointerId) return;
        const dist = Math.hypot(e.clientX - x0, e.clientY - y0);
        if (!armed) {
          if (dist > 10) end();
          return;
        }
        if (!ghost) {
          if (dist < 8) return;
          lift();
        }
        const g = ghost;
        if (!g) return;
        g.style.left = `${e.clientX}px`;
        g.style.top = `${e.clientY}px`;
        const all = hits();
        let best = from;
        let bestD = Infinity;
        all.forEach((h, i) => {
          if (i === 0) return;
          const r = h.getBoundingClientRect();
          const d = Math.abs(e.clientX - (r.left + r.width / 2));
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        });
        to = best;
        mark();
        e.preventDefault();
      };
      /** True when a drag was going on. */
      const end = (): boolean => {
        window.clearTimeout(pressTimer);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        hit.classList.remove('pn-drag-armed');
        if (hit.hasPointerCapture?.(down.pointerId)) hit.releasePointerCapture(down.pointerId);
        if (endDrag === end) endDrag = null;
        const g = ghost;
        if (!g) return false;
        g.remove();
        ghost = null;
        hit.classList.remove('is-dragging');
        for (const h of hits()) h.classList.remove('is-drop-before', 'is-drop-after');
        justDragged = true;
        window.setTimeout(() => {
          justDragged = false;
        }, 250);
        return true;
      };
      const onCancel = (e: PointerEvent): void => {
        if (e.pointerId === down.pointerId) end();
      };
      const onUp = (e: PointerEvent): void => {
        if (e.pointerId === down.pointerId && end() && to !== from) {
          const colors = ctx.presets()[id].colors.slice();
          const [moved] = colors.splice(from, 1);
          colors.splice(to, 0, moved);
          ctx.setPresets(id, { colors });
        }
      };
      if (touch) {
        pressTimer = window.setTimeout(() => {
          armed = true;
          hit.classList.add('pn-drag-armed');
          try {
            hit.setPointerCapture(down.pointerId);
          } catch {
            // the pointer may already be gone
          }
          lift();
          const g = ghost;
          if (g) {
            g.style.left = `${x0}px`;
            g.style.top = `${y0}px`;
          }
        }, 350);
      }
      endDrag = end;
      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
    });
  }

  function rebuild(id: ToolId, showColor: boolean, showSizes: boolean): void {
    endDrag?.();
    swatches.replaceChildren();
    sizes.replaceChildren();
    const ts = ctx.tools()[id];
    const pr = ctx.presets()[id];
    if (showColor && ts && pr) {
      pr.colors.forEach((c, i) => {
        const selected = c === ts.color;
        const paint = parsePaint(c);
        const blend = paint.overlay ? ', overlay' : paint.blend === 'normal' ? '' : `, ${paint.blend}`;
        // The first pen color follows the page: it has nothing to edit.
        const auto = i === 0 && DEFAULT_INK_TOOLS.has(id) && c === AUTO_INK;
        const hit = pressable(
          `pn-swatch-hit${selected ? ` is-active${auto ? '' : ' pn-editable'}` : ''}`,
          auto ? 'Default ink' : selected ? `Edit color${blend}` : `Color ${paint.hex}${blend}`,
          () => {
            if (justDragged) return;
            deps.onColor?.(c);
            if (selected && auto) return;
            if (selected) ctx.togglePopover(hit, `c:${i}`, `${ctx.toolLabel(id)} color`, (p) => buildColorMenu(ctx, id, i, p));
            else ctx.setTool(id, { color: c });
          },
        );
        hit.dataset.pk = `c:${i}`;
        if (i > 0) {
          hit.style.touchAction = 'none';
          dragToReorder(hit, id, i, paint.hex);
        }
        const dot = el('div', `pn-btn pn-swatch${selected ? ' is-active' : ''}`);
        dot.style.backgroundColor = auto ? themeOf(deps.doc.getPage(deps.currentPageId())).ink : paint.hex;
        if (paint.blend !== 'normal') dot.dataset.blend = paint.blend;
        hit.append(dot);
        swatches.append(hit);
      });
      swatches.append(button('pn-add', 'Add color', 'plus', () => ctx.asDraft(id, () => addColor(ctx, id))));
    }
    if (showSizes && ts && pr) {
      const max = SIZE_RANGE[id]?.[1] ?? 40;
      const sizesOf = pr.tips.map((t) => t.size);
      const range: [number, number] = [Math.min(...sizesOf), Math.max(...sizesOf)];
      pr.tips.forEach((t, i) => {
        const current = isCurrentTip(id, t, ts);
        const b = pressable(
          `pn-btn pn-tipbtn${current ? ' is-active pn-editable' : ''}`,
          current ? `Edit tip (${tipLabel(id, t)})` : tipLabel(id, t),
          () =>
            current
              ? ctx.togglePopover(b, `s:${i}`, `${ctx.toolLabel(id)} tip`, (p) => buildTipMenu(ctx, id, i, p))
              : useTip(ctx, id, t),
        );
        b.dataset.pk = `s:${i}`;
        if (id === 'eraser') b.dataset.erase = t.erase ?? 'object';
        for (const [k, v] of Object.entries(tipVars(t, max, 24, range))) b.style.setProperty(k, v);
        // The size itself, small under the dot: tips that look alike can still be told apart.
        b.dataset.size = fmtSize(t.size);
        sizes.append(b);
      });
      sizes.append(button('pn-add', 'Add tip', 'plus', () => ctx.asDraft(id, () => addTip(ctx, id))));
    }
    if (id === 'objects' || id === 'image') deps.objectOptions.build(sizes);
    if (id === 'glow') {
      // The glow pen's core color (the swatches pick the glow around it).
      const inner = ts?.inner ?? '#ff4fd8';
      const chip = pressable('pn-chip pn-glow-core', 'Core color of the glow pen', () =>
        ctx.togglePopover(chip, 'g:core', 'Glow core', (p) => {
          const row = el('div', 'pn-glow-cores');
          for (const c of GLOW_CORES) {
            const b = pressable(`pn-glow-dot${c === inner ? ' is-active' : ''}`, c, () => {
              ctx.setTool('glow', { inner: c });
              ctx.closePopover();
              ctx.refresh();
            });
            b.style.background = c;
            row.append(b);
          }
          p.append(row, el('div', 'pn-menu-hint', 'The bright line in the middle. The color swatches pick the glow around it.'));
        }),
      );
      chip.dataset.pk = 'g:core';
      const dot = el('span', 'pn-glow-dot');
      dot.style.background = inner;
      chip.append(dot, el('span', '', 'Core'));
      sizes.append(chip);
    }
    if (id === 'lasso') {
      const lasso = deps.settings().lasso;
      for (const [mode, label, hint] of LASSO_MODES) {
        const on = lasso.mode === mode;
        const text = mode === 'threshold' ? `${label} ${Math.round(lasso.threshold * 100)}%` : label;
        const chip = pressable(
          `pn-chip pn-lasso-mode${on ? ' is-active' : ''}${on && mode === 'threshold' ? ' pn-editable' : ''}`,
          hint,
          () => {
            if (on) {
              if (mode === 'threshold') ctx.togglePopover(chip, 'l:t', 'Partly inside', (p) => buildLassoMenu(ctx, p));
            } else {
              deps.updateSettings({ lasso: { ...deps.settings().lasso, mode } });
              ctx.refresh();
            }
          },
        );
        chip.dataset.pk = `l:${mode === 'threshold' ? 't' : mode}`;
        chip.textContent = text;
        sizes.append(chip);
      }
    }
    swatches.hidden = swatches.childElementCount === 0;
    sizes.hidden = sizes.childElementCount === 0;
  }

  return {
    rebuild,
    cancelDrag() {
      endDrag?.();
    },
  };
}

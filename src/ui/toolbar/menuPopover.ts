import type { Gestures, Orientation } from '../../settings/types.ts';
import { icon, type IconName } from '../../tools/kit/icons.ts';
import { VERSION_INFO, VERSION_TAG } from '../../version.ts';
import { choice, el, segmented, toggle } from './controls.ts';
import type { ToolbarCtx } from './toolbar.ts';

/** A menu row; tapping it closes the popover first. */
export function menuItem(close: () => void, ic: IconName, label: string, fn: () => void, disabled = false): HTMLButtonElement {
  const b = el('button', 'pn-menu-item');
  b.type = 'button';
  b.disabled = disabled;
  b.append(icon(ic, 18), el('span', '', label));
  b.addEventListener('click', () => {
    close();
    fn();
  });
  return b;
}

/** A destructive menu item: the first tap arms it (red, asks again), the second does it. Disarms after 3 s. */
export function armedItem(
  close: () => void,
  ic: IconName,
  label: string,
  confirm: string,
  fn: () => void,
  disabled = false,
): HTMLButtonElement {
  const b = el('button', 'pn-menu-item pn-danger');
  b.type = 'button';
  b.disabled = disabled;
  const text = el('span', '', label);
  b.append(icon(ic, 18), text);
  let timer = 0;
  b.addEventListener('click', () => {
    if (!b.classList.contains('is-armed')) {
      b.classList.add('is-armed');
      text.textContent = confirm;
      timer = window.setTimeout(() => {
        b.classList.remove('is-armed');
        text.textContent = label;
      }, 3e3);
      return;
    }
    window.clearTimeout(timer);
    close();
    fn();
  });
  return b;
}

export const section = (title: string): HTMLElement => el('div', 'pn-menu-label pn-menu-title', title);

/** Palm time choices (ms) offered in the Options sheet; the settings tab has the free slider. */
const PALM_TIMES: [string, string][] = [
  ['200', 'Short'],
  ['400', 'Normal'],
  ['700', 'Long'],
  ['1000', 'Longest'],
];

/** The Options sheet (big, centered): debug, notes, pages, taps, fingers and palm rejection, in two columns. */
export function buildOptionsMenu(ctx: ToolbarCtx, p: HTMLElement): void {
  const { deps, closePopover } = ctx;
  const s = deps.settings();
  const set = deps.updateSettings;
  p.classList.add('pn-options');
  const cols = el('div', 'pn-opt-cols');
  const left = el('div', 'pn-opt-col');
  const right = el('div', 'pn-opt-col');
  cols.append(left, right);

  // One switch: debug mode and its panel are on or off together (the panel's close button turns it off too).
  const dbg = el('div', 'pn-debug-entry');
  const tag = el('span', 'pn-version-tag', VERSION_TAG);
  tag.style.color = VERSION_INFO.css;
  const sw = toggle('Debug panel', deps.debug.enabled(), (on) => {
    closePopover();
    deps.debug.setEnabled(on);
  });
  sw.prepend(icon('bug', 18));
  dbg.append(sw, tag);
  left.append(dbg);
  if (deps.openFiles) left.append(menuItem(closePopover, 'page', 'Notes and tabs', () => deps.openFiles?.()));
  left.append(
    section('Pages'),
    segmented<Orientation>(
      [
        ['portrait', 'Tall'],
        ['left', 'Wide ⟲ left'],
        ['right', 'Wide ⟳ right'],
      ],
      s.orientation,
      (o) => deps.setOrientation(o),
    ),
    el('div', 'pn-menu-hint', 'Wide shows every page turned 90° to the left or right, to write on it in landscape. Nothing else turns.'),
    // WINDOWED (experimental, v18)
    toggle('Write inside the tab', s.windowed, (v) => {
      closePopover();
      set({ windowed: v });
    }),
    section('Fingers'),
    toggle('One finger erases', s.fingerEraser, (v) => set({ fingerEraser: v })),
    toggle('One finger selects', s.fingerLasso, (v) => set({ fingerLasso: v })),
    el('div', 'pn-menu-hint', 'With the Lasso tool a finger always selects. A finger on a selection drags it; a tap beside it lets go.'),
    section('Palm rejection'),
    toggle('Block touches anywhere after writing', s.palmAnywhere, (v) => set({ palmAnywhere: v })),
    toggle('Undo palm drags', s.palmUndoDrag, (v) => set({ palmUndoDrag: v })),
    toggle('Scroll with two fingers only', s.palmTwoFingerScroll, (v) => set({ palmTwoFingerScroll: v })),
    el('div', 'pn-menu-label', 'Wait after the Pencil lifts'),
    segmented<string>(
      PALM_TIMES,
      String(PALM_TIMES.map(([v]) => Number(v)).reduce((a, b) => (Math.abs(b - s.palmRejectionMs) < Math.abs(a - s.palmRejectionMs) ? b : a))),
      (v) => set({ palmRejectionMs: Number(v) }),
    ),
    el(
      'div',
      'pn-menu-hint',
      'A touch that lands while you write waits instead of moving the page. Pinch is never blocked. Two fingers only is the strongest setting.',
    ),
  );
  const gesture = (label: string, key: keyof Gestures): HTMLElement =>
    choice(label, s.gestures[key] ?? 'none', (v) => set({ gestures: { ...deps.settings().gestures, [key]: v } }));
  right.append(
    section('Taps'),
    gesture('One tap', 'oneTap'),
    gesture('Double tap', 'doubleTap'),
    gesture('Two-finger tap', 'twoFinger'),
    gesture('Three-finger tap', 'threeFinger'),
    el(
      'div',
      'pn-menu-hint',
      '"Eraser" and "Lasso" switch to that tool until the same tap switches back. "Eraser, 1 stroke" switches back by itself after one stroke. One tap waits for a possible second tap only when Double tap does something.',
    ),
  );
  p.append(cols);
}

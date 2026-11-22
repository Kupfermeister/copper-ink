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

/** The Options popover: debug entry, notes browser, page orientation and finger gestures. */
export function buildOptionsMenu(ctx: ToolbarCtx, p: HTMLElement): void {
  const { deps, closePopover } = ctx;
  const s = deps.settings();
  const set = deps.updateSettings;
  p.classList.add('pn-options');
  // The row opens the debug panel (switching debug on if needed), the switch only turns it on/off.
  const dbg = el('div', 'pn-debug-entry');
  const open = el('button', 'pn-debug-open');
  open.type = 'button';
  const tag = el('span', 'pn-version-tag', VERSION_TAG);
  tag.style.color = VERSION_INFO.css;
  open.append(icon('bug', 18), el('span', '', 'Debug'), tag);
  open.addEventListener('click', () => {
    closePopover();
    deps.debug.open();
  });
  const sw = toggle('', deps.debug.enabled(), (on) => {
    closePopover();
    deps.debug.setEnabled(on);
  });
  sw.classList.add('pn-switch-only');
  sw.setAttribute('aria-label', 'Debug mode');
  dbg.append(open, sw);
  const gesture = (label: string, key: keyof Gestures): HTMLElement =>
    choice(label, s.gestures[key], (v) => set({ gestures: { ...deps.settings().gestures, [key]: v } }));
  p.append(dbg);
  if (deps.openFiles) p.append(menuItem(closePopover, 'page', 'Notes and tabs', () => deps.openFiles?.()));
  p.append(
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
    section('Fingers'),
    toggle('One finger erases', s.fingerEraser, (v) => set({ fingerEraser: v })),
    gesture('Double tap', 'doubleTap'),
    gesture('Two-finger tap', 'twoFinger'),
    gesture('Three-finger tap', 'threeFinger'),
    el(
      'div',
      'pn-menu-hint',
      'Two fingers always scroll and zoom. "Eraser" and "Lasso" switch to that tool until the same tap switches back. "Eraser, 1 stroke" switches back by itself after one stroke.',
    ),
  );
}

import type { GestureAction } from '../../settings/types.ts';
import { icon, type IconName } from '../../tools/kit/icons.ts';
import { GESTURES } from './options.ts';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = cls;
  if (text) node.textContent = text;
  return node;
}

export function button(cls: string, label: string, ic: IconName | null | undefined, onClick: () => void): HTMLButtonElement {
  const b = el('button', `pn-btn ${cls}`.trim());
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  if (ic) b.appendChild(icon(ic));
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

/** A div that acts as a button (so it can hold block content). */
export function pressable(cls: string, label: string, onClick: () => void): HTMLDivElement {
  const d = el('div', cls);
  d.setAttribute('role', 'button');
  d.tabIndex = 0;
  d.title = label;
  d.setAttribute('aria-label', label);
  d.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return d;
}

/**
 * Labelled range slider with -/+ nudge buttons. With `log`, the range input runs
 * 0..1000 and maps logarithmically onto [min, max].
 */
export function slider(
  label: string,
  min: number,
  max: number,
  step: number,
  value: number,
  fmt: (v: number) => string,
  onInput: (v: number) => void,
  log = false,
  stepAt?: (v: number) => number,
): HTMLElement {
  const field = el('div', 'pn-field');
  const caption = el('div', 'pn-menu-label', `${label} ${fmt(value)}`);
  const input = el('input', 'pn-slider');
  input.type = 'range';
  input.min = log ? '0' : String(min);
  input.max = log ? '1000' : String(max);
  input.step = log ? '1' : String(step);
  const toInput = (v: number): string => String(log ? (1e3 * Math.log(v / min)) / Math.log(max / min) : v);
  input.value = toInput(value);
  let current = value;
  const snap = (v: number): number => {
    const c = Math.max(min, Math.min(Number(log ? max : input.max), v));
    const st = stepAt ? stepAt(c) : step;
    // Rounded to the step, without float dust (18.000000001).
    return Math.round(Math.round(c / st) * st * 1000) / 1000;
  };
  const set = (v: number): void => {
    current = v;
    caption.textContent = `${label} ${fmt(v)}`;
    onInput(v);
  };
  input.addEventListener('input', () =>
    set(snap(log ? min * (max / min) ** (Number(input.value) / 1e3) : Number(input.value))),
  );
  const nudge = (text: string, dir: number): HTMLButtonElement => {
    const b = el('button', 'pn-nudge', text);
    b.type = 'button';
    b.setAttribute('aria-label', `${label} ${dir < 0 ? 'smaller' : 'larger'}`);
    b.addEventListener('click', () => {
      set(snap(current + dir * (stepAt ? stepAt(current + dir * 1e-6) : step)));
      input.value = toInput(current);
    });
    return b;
  };
  const row = el('div', 'pn-slider-row');
  row.append(nudge('−', -1), input, nudge('+', 1));
  field.append(caption, row);
  return field;
}

/** Size steps that grow with the size, so values stay round (0.3, 1.5, 4.5, 9, 18, 40, never 18.1). */
export const sizeStep = (v: number): number => (v < 2 ? 0.1 : v < 5 ? 0.25 : v < 10 ? 0.5 : v < 20 ? 1 : v < 50 ? 2 : 5);

export function segmented<T extends string>(options: [T, string][], current: T, onPick: (v: T) => void): HTMLElement {
  const row = el('div', 'pn-paper-row');
  for (const [value, text] of options) {
    const b = el('button', `pn-paper${value === current ? ' is-active' : ''}`, text);
    b.type = 'button';
    b.addEventListener('click', () => {
      for (const c of Array.from(row.children)) c.classList.remove('is-active');
      b.classList.add('is-active');
      onPick(value);
    });
    row.append(b);
  }
  return row;
}

/** Like segmented(), with an icon (and a tooltip) per choice instead of a word. */
export function iconSegmented<T extends string>(
  options: [T, IconName, string][],
  current: T,
  onPick: (v: T) => void,
): HTMLElement {
  const row = el('div', 'pn-paper-row pn-icon-row');
  for (const [value, ic, label] of options) {
    const b = el('button', `pn-paper${value === current ? ' is-active' : ''}`);
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.append(icon(ic, 18), el('span', 'pn-icon-row-label', label));
    b.addEventListener('click', () => {
      for (const c of Array.from(row.children)) c.classList.remove('is-active');
      b.classList.add('is-active');
      onPick(value);
    });
    row.append(b);
  }
  return row;
}

export function toggle(label: string, value: boolean, onChange: (v: boolean) => void): HTMLElement {
  const b = el('button', 'pn-toggle');
  b.type = 'button';
  b.setAttribute('role', 'switch');
  const show = (on: boolean): void => {
    b.setAttribute('aria-checked', String(on));
    b.classList.toggle('is-on', on);
  };
  show(value);
  b.append(el('span', 'pn-toggle-label', label), el('span', 'pn-toggle-track'));
  b.addEventListener('click', () => {
    const on = b.getAttribute('aria-checked') !== 'true';
    show(on);
    onChange(on);
  });
  return b;
}

/** Chip picker over the gesture actions. */
export function choice(label: string, current: GestureAction, onPick: (v: GestureAction) => void): HTMLElement {
  const field = el('div', 'pn-field');
  field.append(el('div', 'pn-menu-label', label));
  const chips = el('div', 'pn-chips');
  for (const [value, text] of GESTURES) {
    const b = el('button', `pn-chip${value === current ? ' is-active' : ''}`, text);
    b.type = 'button';
    b.addEventListener('click', () => {
      for (const c of Array.from(chips.children)) c.classList.remove('is-active');
      b.classList.add('is-active');
      onPick(value);
    });
    chips.append(b);
  }
  field.append(chips);
  return field;
}

export const fmt1 = (v: number): string => (Math.round(v * 10) / 10).toString();
export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

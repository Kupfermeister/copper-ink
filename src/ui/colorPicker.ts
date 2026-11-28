import { clamp01, expandHex, hexToHsv, hsvToHex, shortHex, type Hsv } from '../core/color.ts';

/**
 * An inline color picker: saturation/brightness square, hue strip and hex field (no system sheet on iPad). It picks
 * short "#rgb" colors only (one hex digit per channel).
 */
export interface ColorPicker {
  readonly el: HTMLElement;
  /** Shows `hex` without calling onChange. */
  set(hex: string): void;
}

export function pickerEl<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}

/** Calls `fn` with the pointer's position (0..1 per axis) inside `area` while it is pressed and dragged. */
export function drag(area: HTMLElement, fn: (x: number, y: number) => void, onUp: () => void): void {
  const at = (e: PointerEvent): void => {
    const r = area.getBoundingClientRect();
    fn(clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height));
  };
  area.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      area.setPointerCapture(e.pointerId);
    } catch {
      // capture can fail for synthetic or already-released pointers
    }
    at(e);
  });
  area.addEventListener('pointermove', (e) => {
    if (area.hasPointerCapture(e.pointerId)) at(e);
  });
  area.addEventListener('pointerup', onUp);
}

/** `onChange` fires while dragging/typing; `onCommit` when a drag ends or the hex field loses focus. */
export function createColorPicker(
  hex: string,
  onChange: (hex: string) => void,
  onCommit: (hex: string) => void,
): ColorPicker {
  const root = pickerEl('div', 'pn-picker');
  const sv = pickerEl('div', 'pn-picker-sv');
  const svThumb = pickerEl('div', 'pn-picker-thumb');
  sv.append(svThumb);
  const hue = pickerEl('div', 'pn-picker-hue');
  const hueThumb = pickerEl('div', 'pn-picker-thumb');
  hue.append(hueThumb);
  const row = pickerEl('div', 'pn-picker-row');
  const dot = pickerEl('div', 'pn-picker-dot');
  const field = pickerEl('input', 'pn-picker-hex');
  field.type = 'text';
  field.spellcheck = false;
  field.autocapitalize = 'off';
  field.maxLength = 7;
  row.append(dot, field);
  root.append(sv, hue, row);

  let c: Hsv = hexToHsv(hex) ?? { h: 0, s: 0, v: 0 };
  let shown = '';

  function paint(): void {
    shown = shortHex(hsvToHex(c)) ?? '#000';
    sv.style.setProperty('--hue', `hsl(${c.h} 100% 50%)`);
    svThumb.style.left = `${c.s * 100}%`;
    svThumb.style.top = `${(1 - c.v) * 100}%`;
    svThumb.style.background = shown;
    hueThumb.style.left = `${(c.h / 360) * 100}%`;
    hueThumb.style.background = `hsl(${c.h} 100% 50%)`;
    dot.style.background = shown;
    if (document.activeElement !== field) field.value = shown;
  }

  const emit = (): void => {
    paint();
    onChange(shown);
  };
  const commit = (): void => onCommit(shown);

  drag(
    sv,
    (x, y) => {
      c = { ...c, s: x, v: 1 - y };
      emit();
    },
    commit,
  );
  drag(
    hue,
    (x) => {
      c = { ...c, h: Math.min(359.9, x * 360) };
      // Picking a hue on a gray makes it a color: gray has no hue to show.
      if (c.s < 0.05) c.s = 1;
      if (c.v < 0.05) c.v = 1;
      emit();
    },
    commit,
  );
  field.addEventListener('input', () => {
    const v = field.value.trim();
    const full = expandHex(v);
    const next = full && hexToHsv(full);
    if (next) {
      c = next;
      emit();
    }
  });
  field.addEventListener('blur', () => {
    field.value = shown;
    commit();
  });
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') field.blur();
  });

  paint();
  return {
    el: root,
    set(h) {
      const next = hexToHsv(h);
      if (!next || shortHex(h) === shown) return;
      // Keep the hue of grays and black, so dragging back out of them does not jump to red.
      c = next.s === 0 || next.v === 0 ? { ...next, h: c.h } : next;
      paint();
    },
  };
}

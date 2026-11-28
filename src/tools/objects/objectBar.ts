// The toolbar's second row for the media tool. Nothing selected: the brushes (cursor, +text, +image, +screenshot).
// A text selected: a small word processor (font, size, B/I/U, snap, centering). An image: crop. Both: delete.
import { FONTS, objectsOf } from '../../core/objects.ts';
import { icon } from '../kit/icons.ts';
import type { MediaBrush, ObjectsEnv } from './handles.ts';
import { recrop, type ImageSource } from './images.ts';
import { commitEditor, editText, toggleStyle } from './textEditor.ts';

export interface ObjectBarDeps {
  addImage(root: HTMLElement, pageId: string, from?: ImageSource): Promise<void>;
  /** The page in the middle of the screen. */
  centerPageId(): string;
  setBrush(b: MediaBrush): void;
}

/** Toolbar buttons must not take the focus: the text being edited would end its editing. */
function chip(into: HTMLElement, content: string | Node, title: string, active: boolean, onClick: () => void, extra = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.title = title;
  b.setAttribute('aria-label', title);
  const iconOnly = content instanceof SVGElement;
  b.className = `pn-chip pn-lasso-mode pn-opt${iconOnly ? ' pn-icon-chip' : ''}${active ? ' is-active' : ''} ${extra}`.trim();
  b.append(content);
  b.addEventListener('pointerdown', (e) => e.preventDefault());
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  into.append(b);
  return b;
}

function sep(): HTMLDivElement {
  const d = document.createElement('div');
  d.className = 'pn-sep';
  return d;
}

/** Changes when the controls should be rebuilt. */
export function optionsKey(env: ObjectsEnv): string {
  const base = `${env.brush}|`;
  if (env.editor)
    return (
      base +
      JSON.stringify({
        ...env.editor.o,
        text: '',
        states: ['bold', 'italic', 'underline'].map((c) => document.queryCommandState(c)),
      })
    );
  const cur = env.current();
  return base + (cur ? JSON.stringify({ ...cur.o, text: '', data: '', orig: '', quad: 0 }) : '');
}

function brushes(env: ObjectsEnv, into: HTMLElement, deps: ObjectBarDeps): void {
  const { ctx, root } = env;
  const row = document.createElement('div');
  row.className = 'pn-brushes';
  chip(row, icon('cursor', 18), 'Cursor: tap media to select and edit it', env.brush === 'cursor', () =>
    deps.setBrush('cursor'),
  );
  chip(row, icon('textPlus', 18), 'Add text: tap the page to write', env.brush === 'text', () => deps.setBrush('text'));
  chip(row, icon('imagePlus', 18), 'Add an image to this page', false, () => {
    deps.setBrush('cursor');
    deps.addImage(root, deps.centerPageId()).catch((e) => ctx.debug.error('Adding the image failed', e));
  });
  chip(row, icon('scanPlus', 18), 'Add a screenshot: drag a box over the page', env.brush === 'snip', () =>
    deps.setBrush('snip'),
  );
  into.append(row);
  const hint = document.createElement('div');
  hint.className = 'pn-group-label';
  hint.textContent =
    env.brush === 'text' ? 'Tap the page to write' : env.brush === 'snip' ? 'Drag a box to take a shot' : 'Tap media to edit it';
  into.append(sep(), hint);
}

/** The open font list (it floats over the page, so a toolbar rebuild must take it down). */
let fontList: HTMLElement | null = null;
function closeFonts(env: ObjectsEnv): void {
  fontList?.remove();
  fontList = null;
  env.fontsOpen = false;
}

/** The fonts as a dropdown under the font button, each name in its own font. */
function fontMenu(env: ObjectsEnv, anchor: HTMLElement, current: number): void {
  if (fontList) {
    closeFonts(env);
    return;
  }
  const list = document.createElement('div');
  list.className = 'pn-font-menu pn-glass';
  FONTS.forEach((f, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `pn-font-item${i === current ? ' is-active' : ''}`;
    b.textContent = f.name;
    b.style.fontFamily = f.css;
    // Keeps the text being edited focused.
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      closeFonts(env);
      editText(env, (t) => ({ ...t, font: i }), 'Font');
    });
    list.append(b);
  });
  const rr = anchor.getBoundingClientRect();
  const base = env.root.getBoundingClientRect();
  list.style.left = `${rr.left - base.left}px`;
  list.style.top = `${rr.bottom - base.top + 6}px`;
  env.root.append(list);
  fontList = list;
  env.fontsOpen = true;
  const outside = (e: PointerEvent): void => {
    if (fontList && !fontList.contains(e.target as Node) && !anchor.contains(e.target as Node)) {
      closeFonts(env);
      document.removeEventListener('pointerdown', outside, true);
    }
  };
  document.addEventListener('pointerdown', outside, true);
}

export function buildOptions(env: ObjectsEnv, into: HTMLElement, deps: ObjectBarDeps): void {
  const { ctx, root } = env;
  if (fontList) closeFonts(env);
  const o = env.editor?.o ?? env.current()?.o;
  if (!o) {
    brushes(env, into, deps);
    return;
  }
  // Back to the brushes (lets go of the object).
  chip(into, icon('back', 18), 'Done', false, () => {
    commitEditor(env);
    env.select(null);
  });
  into.append(sep());
  if (o.type === 'image') {
    const cur = env.current();
    if (cur?.o.type === 'image') {
      const img = cur.o;
      chip(into, icon('crop', 18), 'Crop again', false, () => {
        recrop(env, root, cur.page, img).catch((e) => ctx.debug.error('Crop failed', e));
      });
    }
  } else {
    const font = FONTS[o.font ?? 0] ?? FONTS[0];
    const label = document.createElement('span');
    label.textContent = font.name;
    const fontB = chip(into, label, 'Font', env.fontsOpen, () => fontMenu(env, fontB, o.font ?? 0), 'pn-opt-font');
    fontB.append(icon('chevronDown', 14));
    fontB.style.fontFamily = font.css;
    const stepper = document.createElement('div');
    stepper.className = 'pn-opt-stepper';
    chip(stepper, '−', 'Smaller text', false, () =>
      editText(env, (t) => ({ ...t, size: Math.max(6, Math.round(t.size - 1)) }), 'Text size'),
    );
    const num = document.createElement('span');
    num.textContent = String(Math.round(o.size));
    num.style.fontFamily = font.css;
    stepper.append(num);
    chip(stepper, '+', 'Larger text', false, () => editText(env, (t) => ({ ...t, size: Math.round(t.size + 1) }), 'Text size'));
    into.append(sep(), stepper, sep());
    const on = (command: string, flag: boolean | undefined): boolean => (env.editor ? document.queryCommandState(command) : !!flag);
    const group = document.createElement('div');
    group.className = 'pn-opt-group';
    chip(group, icon('bold', 18), 'Bold', on('bold', o.bold), () => toggleStyle(env, 'bold', 'bold'), 'pn-opt-b');
    chip(group, icon('italic', 18), 'Italic', on('italic', o.italic), () => toggleStyle(env, 'italic', 'italic'), 'pn-opt-i');
    chip(group, icon('underline', 18), 'Underline', on('underline', o.underline), () => toggleStyle(env, 'underline', 'underline'), 'pn-opt-u');
    into.append(group, sep());
    chip(into, icon('alignCenter', 18), 'Center the lines', o.align === 'center', () =>
      editText(env, (t) => ({ ...t, align: t.align === 'center' ? undefined : 'center' }), 'Align text'),
    );
    if (!o.turned)
      chip(into, icon('magnet', 18), 'Snap to the page lines', o.snap, () =>
        editText(env, (t) => ({ ...t, snap: !t.snap }), 'Snap text'),
      );
  }
  into.append(sep());
  chip(
    into,
    icon('trash', 18),
    'Delete',
    false,
    () => {
      if (env.editor) {
        env.editor.area.textContent = '';
        commitEditor(env);
        return;
      }
      const cur = env.current();
      if (cur) {
        env.write(
          'Delete object',
          cur.page,
          objectsOf(cur.page).filter((x) => x.id !== cur.o.id),
        );
        env.select(null);
      }
    },
    'is-danger',
  );
}

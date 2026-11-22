// The toolbar's second row for the objects tool: add/paste/crop an image, font, size, B/I/U, snap, delete.
import { FONTS, objectsOf } from '../../core/objects.ts';
import { icon } from '../kit/icons.ts';
import type { ObjectsEnv } from './handles.ts';
import { recrop, type ImageSource } from './images.ts';
import { commitEditor, editText, toggleStyle } from './textEditor.ts';

export interface ObjectBarDeps {
  addImage(root: HTMLElement, pageId: string, from?: ImageSource): Promise<void>;
  /** The page in the middle of the screen. */
  centerPageId(): string;
}

/** Toolbar buttons must not take the focus: the text being edited would end its editing. */
function chip(into: HTMLElement, content: string | Node, title: string, active: boolean, onClick: () => void, extra = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.title = title;
  b.setAttribute('aria-label', title);
  b.className = `pn-chip pn-lasso-mode pn-opt${active ? ' is-active' : ''} ${extra}`.trim();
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
  if (env.editor)
    return JSON.stringify({
      ...env.editor.o,
      text: '',
      states: ['bold', 'italic', 'underline'].map((c) => document.queryCommandState(c)),
    });
  const cur = env.current();
  return cur ? JSON.stringify({ ...cur.o, text: '', data: '', orig: '', quad: 0 }) : '';
}

export function buildOptions(env: ObjectsEnv, into: HTMLElement, deps: ObjectBarDeps): void {
  const { ctx, root } = env;
  const o = env.editor?.o ?? env.current()?.o;
  if (!o || (o.type === 'text') != (env.mode === 'objects')) {
    if (env.mode === 'image') {
      chip(into, 'Add image', 'Add an image to this page', false, () =>
        deps.addImage(root, deps.centerPageId()).catch((e) => ctx.debug.error('Adding the image failed', e)),
      );
      chip(into, 'Paste image', 'Add the image on the clipboard', false, () =>
        deps.addImage(root, deps.centerPageId(), 'clipboard').catch((e) => ctx.debug.error('Pasting the image failed', e)),
      );
    } else {
      const hint = document.createElement('div');
      hint.className = 'pn-group-label';
      hint.textContent = 'Tap the page to write';
      into.append(hint);
    }
    return;
  }
  if (o.type === 'image') {
    const cur = env.current();
    if (cur?.o.type === 'image') {
      const img = cur.o;
      chip(into, 'Crop', 'Crop again', false, () => {
        recrop(env, root, cur.page, img).catch((e) => ctx.debug.error('Crop failed', e));
      });
    }
  } else {
    const font = FONTS[o.font ?? 0] ?? FONTS[0];
    const fontB = chip(
      into,
      font.name,
      'Font: tap for the next one',
      false,
      () => editText(env, (t) => ({ ...t, font: (((t.font ?? 0) % FONTS.length) + 1) % FONTS.length }), 'Font'),
      'pn-opt-font',
    );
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
    const inFont = (b: HTMLButtonElement): void => {
      b.style.fontFamily = font.css;
    };
    inFont(chip(group, 'B', 'Bold', on('bold', o.bold), () => toggleStyle(env, 'bold', 'bold'), 'pn-opt-b'));
    inFont(chip(group, 'I', 'Italic', on('italic', o.italic), () => toggleStyle(env, 'italic', 'italic'), 'pn-opt-i'));
    inFont(chip(group, 'U', 'Underline', on('underline', o.underline), () => toggleStyle(env, 'underline', 'underline'), 'pn-opt-u'));
    into.append(group, sep());
    if (!o.turned)
      chip(into, 'Snap', 'Snap to the page lines', o.snap, () => editText(env, (t) => ({ ...t, snap: !t.snap }), 'Snap text'));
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

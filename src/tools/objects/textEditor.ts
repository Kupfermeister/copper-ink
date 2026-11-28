// Text fields of the objects tool: the HTML editing box over the page, formatting, and links.
import type { Page, Point } from '../../core/types.ts';
import { expandHex } from '../../core/color.ts';
import { newId } from '../../core/doc.ts';
import { resolvePaint, themeOf } from '../../core/theme.ts';
import { locate } from '../../core/layout.ts';
import { contentSize, fontOf, objectsHidden, objectsOf, type TextObject } from '../../core/objects.ts';
import { escapeText, parseRuns, plainText } from '../../core/richText.ts';
import { linkAt, textBoxMetrics } from '../../render/textLayout.ts';
import { fitted, screenBox, type ObjectsEnv } from './handles.ts';

type Flags = { b: boolean; i: boolean; u: boolean };
type StyleFlag = 'bold' | 'italic' | 'underline';

/** B, I, U: on what is selected while typing, else on the whole text. */
export function toggleStyle(env: ObjectsEnv, command: StyleFlag, key: StyleFlag): void {
  if (env.editor) {
    document.execCommand(command);
    env.changed();
  } else editText(env, (o) => ({ ...o, [key]: !o[key] }), 'Format');
}

/** Changes the selected text, whether it is being edited or not. */
export function editText(env: ObjectsEnv, f: (o: TextObject) => TextObject, label: string): void {
  if (env.editor) {
    env.editor.o = f(env.editor.o);
    styleEditor(env);
    env.changed();
    return;
  }
  const cur = env.current();
  if (cur?.o.type === 'text') {
    env.replace(cur.page, fitted(env, f(cur.o), cur.page), label);
    env.changed();
  }
}

/** Text (stored form) into the editing box. */
function toEditor(area: HTMLElement, text: string): void {
  area.replaceChildren();
  for (const run of parseRuns(text)) {
    let node: Node = document.createTextNode(run.text);
    for (const [on, tag] of [
      [run.b, 'b'],
      [run.i, 'i'],
      [run.u, 'u'],
    ] as [boolean | undefined, string][]) {
      if (!on) continue;
      const el = document.createElement(tag);
      el.append(node);
      node = el;
    }
    area.append(node);
  }
}

/** The editing box back into the stored form. */
function fromEditor(area: HTMLElement): string {
  let out = '';
  let open: Flags = { b: false, i: false, u: false };
  const emit = (text: string, st: Flags): void => {
    for (const k of ['u', 'i', 'b'] as const) if (open[k] && !st[k]) out += `</${k}>`;
    for (const k of ['b', 'i', 'u'] as const) if (!open[k] && st[k]) out += `<${k}>`;
    open = st;
    out += escapeText(text);
  };
  const walk = (node: Node, st: Flags, first: boolean): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      emit(node.textContent ?? '', st);
      return;
    }
    const el = node as HTMLElement;
    const tag = el.tagName;
    if (tag === 'BR') {
      emit('\n', st);
      return;
    }
    if (!first && (tag === 'DIV' || tag === 'P')) emit('\n', st);
    const css = el.style;
    const next: Flags = {
      b: st.b || tag === 'B' || tag === 'STRONG' || css.fontWeight === 'bold' || Number(css.fontWeight) >= 600,
      i: st.i || tag === 'I' || tag === 'EM' || css.fontStyle === 'italic',
      u: st.u || tag === 'U' || css.textDecorationLine === 'underline' || css.textDecoration.startsWith('underline'),
    };
    Array.from(node.childNodes).forEach((c, k) => walk(c, next, k === 0 && first));
  };
  Array.from(area.childNodes).forEach((c, k) => walk(c, { b: false, i: false, u: false }, k === 0));
  emit('', { b: false, i: false, u: false });
  return out.replace(/\n+$/, '');
}

export function styleEditor(env: ObjectsEnv): void {
  if (!env.editor) return;
  const { area, o } = env.editor;
  area.style.color = o.color;
  area.style.font = fontOf(o, env.ctx.vp.zoom);
  area.style.textDecoration = o.underline ? 'underline' : 'none';
  area.style.textAlign = o.align === 'center' ? 'center' : 'left';
  placeEditor(env);
}

function placeEditor(env: ObjectsEnv): void {
  if (!env.editor) return;
  const page = env.ctx.doc.getPage(env.editor.pageId);
  if (!page) return;
  const b = screenBox(env, page, env.editor.o);
  const a = env.editor.area;
  const z = env.ctx.vp.zoom;
  const m = textBoxMetrics(env.editor.o, page, env.W(), env.H());
  // Same first baseline and line step as the finished text.
  a.style.left = `${b.x}px`;
  a.style.top = `${b.y + m.top * z}px`;
  a.style.width = `${contentSize(env.editor.o).w * z}px`;
  a.style.lineHeight = `${m.lineHeight * z}px`;
}

export function openEditor(env: ObjectsEnv, page: Page, o: TextObject, isNew: boolean): void {
  commitEditor(env);
  const area = document.createElement('div');
  area.className = 'pn-text-edit';
  area.contentEditable = 'true';
  area.spellcheck = false;
  toEditor(area, o.text);
  area.addEventListener('blur', () => commitEditor(env));
  area.addEventListener('keydown', (e) => {
    e.stopPropagation();
    // Typing Return in some browsers makes a new block instead of a line break.
    if (e.key === 'Enter') {
      e.preventDefault();
      document.execCommand('insertLineBreak');
    }
  });
  env.root.append(area);
  env.editor = { area, pageId: page.id, o, isNew };
  objectsHidden.add(o.id);
  env.ctx.renderer.invalidate();
  env.selected = { pageId: page.id, id: o.id };
  styleEditor(env);
  env.changed();
  area.focus();
}

export function commitEditor(env: ObjectsEnv): void {
  const ed = env.editor;
  if (!ed) return;
  env.editor = null;
  const text = fromEditor(ed.area);
  ed.area.remove();
  objectsHidden.delete(ed.o.id);
  const page = env.ctx.doc.getPage(ed.pageId);
  if (page)
    if (plainText(text).trim() === '') {
      if (!ed.isNew)
        env.write(
          'Delete object',
          page,
          objectsOf(page).filter((x) => x.id !== ed.o.id),
        );
      env.selected = null;
    } else {
      const o = fitted(env, { ...ed.o, text }, page);
      if (ed.isNew) env.write('Add text', page, [...objectsOf(page), o]);
      else env.replace(page, o, 'Edit text');
    }
  env.ctx.renderer.invalidate();
  env.changed();
}

/** A new, empty text field at page point `l`. */
export function newTextAt(env: ObjectsEnv, pageId: string, l: Point): void {
  const page = env.ctx.doc.getPage(pageId) as Page;
  const ts = env.ctx.toolSettings('objects');
  const turned = env.ctx.vp.turned;
  const across = 320;
  const size = ts.size;
  // The palette color as the page shows it (the page-following ink is white on dark paper).
  const color = (expandHex(resolvePaint(ts.color, themeOf(page))) ?? '#000000');
  const o: TextObject = turned
    ? { type: 'text', id: newId(), x: l.x - size * 1.3, y: l.y, w: size * 1.3, h: across, turned, text: '', size, color, snap: false }
    : { type: 'text', id: newId(), x: l.x, y: l.y, w: across, h: size * 1.3, turned, text: '', size, color, snap: true };
  openEditor(env, page, o, true);
}

/** The Obsidian link at a screen point, if a text has one there. */
export function linkAtScreen(env: ObjectsEnv, screen: Point): string | null {
  const at = locate(env.ctx.doc, env.ctx.vp.screenToWorld(screen));
  if (!at) return null;
  for (const o of objectsOf(at.page)) {
    if (o.type !== 'text') continue;
    const link = linkAt(o, at.page, env.W(), env.H(), at.local);
    if (link) return link;
  }
  return null;
}

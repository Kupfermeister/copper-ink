// Selection actions that may span pages: a move that drops strokes onto the page they land on, duplicate, and
// deleting only the markers.
import { CompositeCommand } from '../../core/commands/composite.ts';
import { AddItemsCommand, RemoveItemsCommand, ReplaceItemsCommand, transformStroke } from '../../core/commands/ink.ts';
import { newId } from '../../core/doc.ts';
import { locate, pageOrigin } from '../../core/layout.ts';
import type { Command, Item, StrokeItem } from '../../core/types.ts';
import { selectedStrokes, snappedOffset, type SelectionState } from './selection.ts';

/** Offset of a duplicate from its original (doc units). */
export const DUPLICATE_OFFSET = 24;

const run = (s: SelectionState, label: string, cmds: Command[]): void => {
  if (cmds.length === 1) s.ctx.history.exec(cmds[0]);
  else if (cmds.length > 1) s.ctx.history.exec(new CompositeCommand(label, cmds));
};

/** Commits a drag: each stroke goes to the page its middle lands on (it stays on its page over a gap). */
export function commitMoveAcross(s: SelectionState): void {
  const off = snappedOffset(s);
  const doc = s.ctx.doc;
  const stay = new Map<string, Map<string, Item[]>>();
  const arrive = new Map<string, Item[]>();
  const next = new Map<string, Set<string>>();
  for (const it of selectedStrokes(s)) {
    const o = pageOrigin(doc, it.index);
    const b = it.item.bbox;
    const to = doc.layout === 'pages' ? locate(doc, { x: o.x + b.x + b.w / 2 + off.x, y: o.y + b.y + b.h / 2 + off.y }) : null;
    let target = it.pageId;
    let moved: StrokeItem;
    if (to && to.page.id !== it.pageId) {
      const t = pageOrigin(doc, to.index);
      target = to.page.id;
      moved = transformStroke(it.item, off.x + o.x - t.x, off.y + o.y - t.y);
      const list = arrive.get(target) ?? [];
      list.push(moved);
      arrive.set(target, list);
    } else moved = transformStroke(it.item, off.x, off.y);
    const repl = stay.get(it.pageId) ?? new Map<string, Item[]>();
    repl.set(it.item.id, target === it.pageId ? [moved] : []);
    stay.set(it.pageId, repl);
    const ids = next.get(target) ?? new Set<string>();
    ids.add(moved.id);
    next.set(target, ids);
  }
  const cmds: Command[] = [...stay].map(([pageId, repl]) => new ReplaceItemsCommand('Move', pageId, repl));
  for (const [pageId, items] of arrive) cmds.push(new AddItemsCommand(pageId, items));
  run(s, 'Move', cmds);
  s.sel = next;
}

/** Copies the selection a little down and right, and selects the copies. */
export function duplicateSelection(s: SelectionState): void {
  const per = new Map<string, Item[]>();
  const next = new Map<string, Set<string>>();
  for (const it of selectedStrokes(s)) {
    const copy = { ...transformStroke(it.item, DUPLICATE_OFFSET, DUPLICATE_OFFSET), id: newId() };
    const list = per.get(it.pageId) ?? [];
    list.push(copy);
    per.set(it.pageId, list);
    const ids = next.get(it.pageId) ?? new Set<string>();
    ids.add(copy.id);
    next.set(it.pageId, ids);
  }
  run(s, 'Duplicate', [...per].map(([pageId, items]) => new AddItemsCommand(pageId, items)));
  s.sel = next;
}

const isMarker = (it: StrokeItem): boolean => it.brush === 'highlighter';

export function hasMarkers(s: SelectionState): boolean {
  return selectedStrokes(s).some((it) => isMarker(it.item));
}

/** Deletes the markers of the selection; the rest stays selected. */
export function deleteMarkers(s: SelectionState): void {
  const per = new Map<string, string[]>();
  for (const it of selectedStrokes(s))
    if (isMarker(it.item)) {
      per.set(it.pageId, [...(per.get(it.pageId) ?? []), it.item.id]);
      s.sel.get(it.pageId)?.delete(it.item.id);
    }
  for (const [pageId, ids] of s.sel) if (ids.size === 0) s.sel.delete(pageId);
  if (per.size > 0) s.ctx.history.exec(new RemoveItemsCommand([...per].map(([pageId, ids]) => ({ pageId, ids }))));
}

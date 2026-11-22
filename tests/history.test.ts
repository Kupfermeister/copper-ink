import { describe, expect, it } from 'vitest';
import { AddItemsCommand, RemoveItemsCommand } from '../src/core/commands/ink.ts';
import { createDoc, newDocData } from '../src/core/doc.ts';
import { createHistory } from '../src/core/history.ts';
import { randomStroke } from './helpers/randomDoc.ts';
import { rng } from './helpers/reference.ts';

function setup(limit?: number) {
  const data = newDocData('pages', 'blank');
  const doc = createDoc(data);
  const history = createHistory(doc, limit);
  const pageId = data.pages[0]!.id;
  const ids = () => data.pages[0]!.items.map((i) => i.id);
  return { doc, history, pageId, ids };
}

describe('undo/redo history', () => {
  const r = rng(7);
  const stroke = (i: number) => randomStroke(r, i);

  it('undoes and redoes adds in order', () => {
    const { history, pageId, ids } = setup();
    history.exec(new AddItemsCommand(pageId, [stroke(1)]));
    history.exec(new AddItemsCommand(pageId, [stroke(2), stroke(3)]));
    expect(ids()).toEqual(['s1', 's2', 's3']);
    history.undo();
    expect(ids()).toEqual(['s1']);
    expect(history.canRedo()).toBe(true);
    history.redo();
    expect(ids()).toEqual(['s1', 's2', 's3']);
    history.undo();
    history.undo();
    expect(ids()).toEqual([]);
    expect(history.undo()).toBeNull();
  });

  it('puts erased strokes back at their original positions', () => {
    const { history, pageId, ids } = setup();
    history.exec(new AddItemsCommand(pageId, [stroke(1), stroke(2), stroke(3), stroke(4)]));
    history.exec(new RemoveItemsCommand([{ pageId, ids: ['s2', 's4'] }]));
    expect(ids()).toEqual(['s1', 's3']);
    history.undo();
    expect(ids()).toEqual(['s1', 's2', 's3', 's4']);
    history.redo();
    expect(ids()).toEqual(['s1', 's3']);
  });

  it('clears redo on a new command and respects the limit', () => {
    const { history, pageId, ids } = setup(3);
    for (let i = 1; i <= 5; i++) history.exec(new AddItemsCommand(pageId, [stroke(i)]));
    history.undo();
    history.exec(new AddItemsCommand(pageId, [stroke(9)]));
    expect(history.canRedo()).toBe(false);
    let n = 0;
    while (history.undo()) n++;
    expect(n).toBe(3);
    expect(ids()).toEqual(['s1', 's2']);
  });

  it('emits a change on exec, undo and redo', () => {
    const { history, pageId } = setup();
    let changes = 0;
    history.onChange(() => changes++);
    history.exec(new AddItemsCommand(pageId, [stroke(1)]));
    history.undo();
    history.redo();
    expect(changes).toBe(3);
  });
});

import type { Command, InkDoc, Item, RemovedEntry, StrokeItem } from '../types.ts';
import { computeStrokeBBox } from '../ink/shape.ts';
import { inkWidth } from '../paint.ts';

/** Appends items on top of a page. Redo re-appends the same item objects. */
export class AddItemsCommand implements Command {
  readonly pageId: string;
  readonly items: Item[];
  readonly label: string;

  constructor(pageId: string, items: Item[]) {
    this.pageId = pageId;
    this.items = items;
    this.label = 'Add ink';
  }

  do(doc: InkDoc): void {
    doc.appendItems(this.pageId, this.items);
  }

  undo(doc: InkDoc): void {
    doc.removeItems(
      this.pageId,
      this.items.map((item) => item.id),
    );
  }
}

export interface RemoveTarget {
  pageId: string;
  ids: string[];
}

/** Removes items (possibly across pages); undo restores them at their original z-indexes. */
export class RemoveItemsCommand implements Command {
  readonly targets: RemoveTarget[];
  readonly label: string;
  private removed: { pageId: string; entries: RemovedEntry[] }[];

  constructor(targets: RemoveTarget[]) {
    this.targets = targets;
    this.label = 'Erase';
    this.removed = [];
  }

  do(doc: InkDoc): void {
    this.removed = this.targets.map((t) => ({ pageId: t.pageId, entries: doc.removeItems(t.pageId, t.ids) }));
  }

  undo(doc: InkDoc): void {
    for (let i = this.removed.length - 1; i >= 0; i--)
      doc.insertItems(this.removed[i].pageId, this.removed[i].entries);
  }
}

/**
 * Replaces items on one page with lists of new items at the same z-position (partial erase, move, recolor).
 * An empty list deletes the item.
 */
export class ReplaceItemsCommand implements Command {
  readonly label: string;
  readonly pageId: string;
  readonly replacements: Map<string, Item[]>;
  private removed: RemovedEntry[];
  private added: string[];

  constructor(label: string, pageId: string, replacements: Map<string, Item[]>) {
    this.label = label;
    this.pageId = pageId;
    this.replacements = replacements;
    this.removed = [];
    this.added = [];
  }

  do(doc: InkDoc): void {
    const page = doc.getPage(this.pageId);
    if (!page) return;
    const final = page.items.flatMap((item) => this.replacements.get(item.id) ?? [item]);
    this.removed = doc.removeItems(this.pageId, [...this.replacements.keys()]);
    const fresh = new Set(this.removed.flatMap((e) => this.replacements.get(e.item.id) ?? []));
    const entries: RemovedEntry[] = [];
    final.forEach((item, index) => {
      if (fresh.has(item)) entries.push({ item, index });
    });
    this.added = entries.map((e) => e.item.id);
    doc.insertItems(this.pageId, entries);
  }

  undo(doc: InkDoc): void {
    doc.removeItems(this.pageId, this.added);
    doc.insertItems(this.pageId, this.removed);
  }
}

/**
 * Copy of a stroke moved by (dx,dy) and/or recolored; keeps its id so selections survive. The move is rounded to the
 * stroke's knot grid, so what is stored is exactly what was shown.
 */
export function transformStroke(s: StrokeItem, dx: number, dy: number, color = s.color): StrokeItem {
  const g = gridStep(s);
  const mx = Math.round(dx / g) * g;
  const my = Math.round(dy / g) * g;
  const knots = s.knots.slice();
  if (mx !== 0 || my !== 0)
    for (let i = 0; i < knots.length; i += 2) {
      knots[i] += mx;
      knots[i + 1] += my;
    }
  return { ...s, color, knots, bbox: computeStrokeBBox(knots, s.corners, inkWidth(color, s.width)) };
}

/** A stroke's knot grid, doc units. */
export const gridStep = (s: StrokeItem): number => 2 ** -s.prec;

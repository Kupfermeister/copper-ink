import { Emitter } from './emitter.ts';
import { rectsIntersect } from './geometry.ts';
import type {
  DocChange,
  DocData,
  FoundItem,
  InkDoc,
  Item,
  Layout,
  Page,
  PageMove,
  PaperStyle,
  Rect,
  RemovedEntry,
  StrokeItem,
  Unsub,
} from './types.ts';

/** Ids are 8 base-36 digits. */
export const ID_SPACE = 36 ** 8;

export function newId(): string {
  return Math.floor(Math.random() * ID_SPACE)
    .toString(36)
    .padStart(8, '0');
}

export function newPage(paper: PaperStyle, col = 0, row = 0): Page {
  return { id: newId(), paper, col, row, items: [], extra: {} };
}

export function newDocData(layout: Layout, paper: PaperStyle): DocData {
  return { version: 2, layout, pageWidth: 794, pageHeight: 1123, pages: [newPage(paper)], extra: {} };
}

export function createDoc(data: DocData): InkDoc {
  return new InkDocImpl(data);
}

export class InkDocImpl implements InkDoc {
  readonly data: DocData;
  private changes: Emitter<DocChange>;

  constructor(data: DocData) {
    this.data = data;
    this.changes = new Emitter<DocChange>();
  }

  get layout(): Layout {
    return this.data.layout;
  }

  getPage(id: string): Page | undefined {
    return this.data.pages.find((p) => p.id === id);
  }

  pageIndex(id: string): number {
    return this.data.pages.findIndex((p) => p.id === id);
  }

  findItem(id: string): FoundItem | null {
    for (const page of this.data.pages) {
      const index = page.items.findIndex((it) => it.id === id);
      if (index >= 0) return { page, item: page.items[index], index };
    }
    return null;
  }

  appendItems(pageId: string, items: Item[]): void {
    if (items.length === 0) return;
    const list = this.requirePage(pageId).items;
    for (const item of items) list.push(item);
    this.changes.emit({ type: 'items', pageId, added: items.slice(), removed: [], appendedOnTop: true });
  }

  insertItems(pageId: string, entries: RemovedEntry[]): void {
    const n = entries.length;
    if (n === 0) return;
    const list = this.requirePage(pageId).items;
    let src = list.length - 1;
    // Grow by n (placeholder values), then merge from the back: each entry lands at its index (clamped),
    // shifting the existing items up in one pass.
    for (let k = 0; k < n; k++) list.push(entries[0].item);
    let dst = list.length - 1;
    for (let k = n - 1; k >= 0; k--) {
      const target = Math.min(Math.max(entries[k].index, k), dst);
      while (dst > target) list[dst--] = list[src--];
      list[dst--] = entries[k].item;
    }
    this.changes.emit({
      type: 'items',
      pageId,
      added: entries.map((e) => e.item),
      removed: [],
      appendedOnTop: false,
    });
  }

  removeItems(pageId: string, ids: string[]): RemovedEntry[] {
    const page = this.getPage(pageId);
    if (!page || ids.length === 0) return [];
    const idSet = new Set(ids);
    const list = page.items;
    const removed: RemovedEntry[] = [];
    let kept = 0;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (idSet.has(item.id)) removed.push({ item, index: i });
      else list[kept++] = item;
    }
    if (removed.length !== 0) {
      list.length = kept;
      this.changes.emit({
        type: 'items',
        pageId,
        added: [],
        removed: removed.map((e) => e.item),
        appendedOnTop: false,
      });
    }
    return removed;
  }

  insertPage(page: Page, index: number): void {
    const pages = this.data.pages;
    if (pages.some((p) => p.id === page.id))
      throw new Error(`InkDoc.insertPage: page ${page.id} is already in the doc`);
    pages.splice(Math.max(0, Math.min(index, pages.length)), 0, page);
    this.changes.emit({ type: 'pages' });
  }

  removePage(id: string): { page: Page; index: number } | null {
    const pages = this.data.pages;
    const index = this.pageIndex(id);
    if (index < 0 || pages.length <= 1) return null;
    const [page] = pages.splice(index, 1);
    this.changes.emit({ type: 'pages' });
    return { page, index };
  }

  movePages(moves: PageMove[]): void {
    let changed = false;
    for (const move of moves) {
      const page = this.requirePage(move.id);
      if (page.col !== move.col || page.row !== move.row) {
        page.col = move.col;
        page.row = move.row;
        changed = true;
      }
    }
    if (changed) this.changes.emit({ type: 'pages' });
  }

  touchPage(pageId: string): void {
    this.changes.emit({ type: 'paper', pageId });
  }

  setPaper(pageId: string, paper: PaperStyle): PaperStyle {
    const page = this.requirePage(pageId);
    const prev = page.paper;
    if (prev !== paper) {
      page.paper = paper;
      this.changes.emit({ type: 'paper', pageId });
    }
    return prev;
  }

  queryRect(pageId: string, rect: Rect): StrokeItem[] {
    const page = this.getPage(pageId);
    const out: StrokeItem[] = [];
    if (!page) return out;
    for (const item of page.items) if (item.kind === 'stroke' && rectsIntersect(item.bbox, rect)) out.push(item);
    return out;
  }

  stats(): { pages: number; items: number; points: number } {
    let items = 0;
    let points = 0;
    for (const page of this.data.pages) {
      items += page.items.length;
      for (const item of page.items) if (item.kind === 'stroke') points += item.knots.length >> 1;
    }
    return { pages: this.data.pages.length, items, points };
  }

  onChange(fn: (c: DocChange) => void): Unsub {
    return this.changes.on(fn);
  }

  private requirePage(id: string): Page {
    const page = this.getPage(id);
    if (!page) throw new Error(`InkDoc: no page ${id}`);
    return page;
  }
}

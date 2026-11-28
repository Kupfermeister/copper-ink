import { newPage } from '../doc.ts';
import type { StoredTheme } from '../theme.ts';
import type { Command, InkDoc, Page, PageMove, PaperStyle } from '../types.ts';

export const positions = (doc: InkDoc): PageMove[] =>
  doc.data.pages.map((p) => ({ id: p.id, col: p.col, row: p.row }));

export type PageSide = 'above' | 'below' | 'right' | 'left';

/** Adds a page next to `refId`, shifting pages out of the way; undo restores every position. */
export class AddPageCommand implements Command {
  readonly refId: string;
  readonly side: PageSide;
  readonly label = 'Add page';
  private before: PageMove[] = [];
  readonly page: Page;

  constructor(refId: string, side: PageSide, paper: PaperStyle) {
    this.refId = refId;
    this.side = side;
    this.page = newPage(paper, 0, 0);
  }

  do(doc: InkDoc): void {
    const ref = doc.getPage(this.refId) ?? doc.data.pages[0];
    this.before = positions(doc);
    const moves: PageMove[] = [];
    if (this.side === 'below' || this.side === 'above') {
      const row = this.side === 'below' ? ref.row + 1 : ref.row;
      this.page.col = ref.col;
      this.page.row = row;
      for (const p of doc.data.pages)
        if (p.col === ref.col && p.row >= row) moves.push({ id: p.id, col: p.col, row: p.row + 1 });
    } else {
      const col = this.side === 'right' ? ref.col + 1 : ref.col;
      this.page.col = col;
      this.page.row = 0;
      for (const p of doc.data.pages) if (p.col >= col) moves.push({ id: p.id, col: p.col + 1, row: p.row });
    }
    doc.movePages(moves);
    // In reading order (column by column, top down), so page numbers, exports and neighbours follow the grid.
    const before = doc.data.pages.filter(
      (p) => p.col < this.page.col || (p.col === this.page.col && p.row < this.page.row),
    ).length;
    doc.insertPage(this.page, before);
  }

  undo(doc: InkDoc): void {
    doc.removePage(this.page.id);
    doc.movePages(this.before);
  }
}

/** New pages and/or new grid positions. Any cells are fine: the grid is renumbered from 0 without empty rows or columns. */
export class PlacePagesCommand implements Command {
  readonly label: string;
  readonly add: Page[];
  readonly moves: PageMove[];
  private before: PageMove[] = [];

  constructor(label: string, add: Page[], moves: PageMove[]) {
    this.label = label;
    this.add = add;
    this.moves = moves;
  }

  do(doc: InkDoc): void {
    this.before = positions(doc);
    for (const p of this.add) doc.insertPage(p, doc.data.pages.length);
    const byId = new Map(positions(doc).map((p) => [p.id, p]));
    for (const m of this.moves) byId.set(m.id, m);
    const all = [...byId.values()];
    const colIndex = new Map(
      [...new Set(all.map((p) => p.col))].sort((a, b) => a - b).map((col, i) => [col, i]),
    );
    const out: PageMove[] = [];
    for (const [col, newCol] of colIndex)
      all
        .filter((p) => p.col === col)
        .sort((a, b) => a.row - b.row)
        .forEach((p, row) => out.push({ id: p.id, col: newCol, row }));
    doc.movePages(out);
  }

  undo(doc: InkDoc): void {
    for (const p of this.add) doc.removePage(p.id);
    doc.movePages(this.before);
  }
}

export class RemovePageCommand implements Command {
  readonly pageId: string;
  readonly label = 'Delete page';
  private removed: { page: Page; index: number } | null = null;
  private before: PageMove[] = [];

  constructor(pageId: string) {
    this.pageId = pageId;
  }

  do(doc: InkDoc): void {
    this.before = positions(doc);
    this.removed = doc.removePage(this.pageId);
    const r = this.removed?.page;
    if (r)
      doc.movePages(
        doc.data.pages
          .filter((p) => p.col === r.col && p.row > r.row)
          .map((p) => ({ id: p.id, col: p.col, row: p.row - 1 })),
      );
  }

  undo(doc: InkDoc): void {
    if (this.removed) {
      doc.insertPage(this.removed.page, this.removed.index);
      doc.movePages(this.before);
    }
  }
}

/** `theme` undefined clears the page's own theme. */
/** Sets (or, with undefined, removes) one field of a page's extra data. */
export class SetPageExtraCommand implements Command {
  readonly label = 'Page look';
  private prev: unknown;
  constructor(
    readonly pageId: string,
    readonly key: string,
    readonly value: unknown,
  ) {}
  private put(doc: InkDoc, v: unknown): void {
    const page = doc.getPage(this.pageId);
    if (!page) return;
    page.extra = { ...page.extra };
    if (v === undefined) delete page.extra[this.key];
    else page.extra[this.key] = v;
    doc.touchPage(this.pageId);
  }
  do(doc: InkDoc): void {
    this.prev = doc.getPage(this.pageId)?.extra[this.key];
    this.put(doc, this.value);
  }
  undo(doc: InkDoc): void {
    this.put(doc, this.prev);
  }
}

export class SetPageThemeCommand implements Command {
  readonly pageId: string;
  readonly theme: StoredTheme | undefined;
  readonly label = 'Page color';
  private prev: unknown;

  constructor(pageId: string, theme: StoredTheme | undefined) {
    this.pageId = pageId;
    this.theme = theme;
  }

  private put(doc: InkDoc, theme: unknown): void {
    const page = doc.getPage(this.pageId);
    if (!page) return;
    if (theme === undefined) delete page.extra.theme;
    else page.extra.theme = theme;
    doc.touchPage(this.pageId);
  }

  do(doc: InkDoc): void {
    this.prev = doc.getPage(this.pageId)?.extra.theme;
    this.put(doc, this.theme);
  }

  undo(doc: InkDoc): void {
    this.put(doc, this.prev);
  }
}

export class SetPaperCommand implements Command {
  readonly pageId: string;
  readonly paper: PaperStyle;
  readonly label = 'Paper';
  private prev: PaperStyle | null = null;

  constructor(pageId: string, paper: PaperStyle) {
    this.pageId = pageId;
    this.paper = paper;
  }

  do(doc: InkDoc): void {
    this.prev = doc.setPaper(this.pageId, this.paper);
  }

  undo(doc: InkDoc): void {
    if (this.prev) doc.setPaper(this.pageId, this.prev);
  }
}

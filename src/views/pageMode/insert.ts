import type { Command, Page, PaperStyle, Point } from '../../core/types.ts';
import { CompositeCommand } from '../../core/commands/composite.ts';
import { AddPageCommand, PlacePagesCommand, RemovePageCommand, type PageSide } from '../../core/commands/pages.ts';
import { newId, newPage } from '../../core/doc.ts';
import { cellOffset } from '../../core/layout.ts';
import { storeTheme, type PageTheme } from '../../core/theme.ts';
import type { PageModeCtx, Slot, SlotKind } from '../pageMode.ts';
import { GAP_TOLERANCE } from './constants.ts';

/** The space between two neighbouring pages a tap hit. */
export interface Gap {
  ref: Page;
  side: 'below' | 'right';
}

function occupied(s: PageModeCtx): Set<string> {
  return new Set(s.pages().map((p) => `${p.col},${p.row}`));
}

/** Free grid cells next to a page: below every page; on the first row also right, left and above. */
export function slots(s: PageModeCtx): Slot[] {
  const taken = occupied(s);
  const out = new Map<string, Slot>();
  const rects = s.pages().map(s.rectOf);
  s.pages().forEach((p, i) => {
    const r = rects[i];
    const near: [number, number, SlotKind][] = [[0, 1, 'below']];
    if (p.row === 0) near.push([1, 0, 'right'], [-1, 0, 'left'], [0, -1, 'above']);
    for (const [dc, dr, kind] of near) {
      const k = `${p.col + dc},${p.row + dr}`;
      if (taken.has(k) || out.has(k)) continue;
      const off = cellOffset(s.doc, r, dc, dr);
      const rect = { x: r.x + off.x, y: r.y + off.y, w: r.w, h: r.h };
      if (!rects.some((o) => o.x < rect.x + rect.w && rect.x < o.x + o.w && o.y < rect.y + rect.h && rect.y < o.y + o.h))
        out.set(k, { col: p.col + dc, row: p.row + dr, rect, kind, ref: p });
    }
  });
  return [...out.values()];
}

/**
 * Slots drawn with a "+": right of the last column, or one a tap uncovered. The spots below each column stay
 * invisible until a first tap there shows them (the next tap adds the page).
 */
export function slotShown(s: PageModeCtx, slot: Slot): boolean {
  return s.revealed === `s${slot.col},${slot.row}`
    ? true
    : slot.kind === 'right' &&
        s
          .pages()
          .filter((p) => p.row === 0)
          .every((p) => p.col <= slot.ref.col);
}

export function gapAt(s: PageModeCtx, pt: Point): Gap | null {
  const tol = GAP_TOLERANCE * s.screenScale();
  const all = s.pages();
  for (const a of all) {
    const ra = s.rectOf(a);
    for (const b of all) {
      const below = a.col === b.col && b.row === a.row + 1;
      const right = a.row === 0 && b.row === 0 && b.col === a.col + 1;
      if (!below && !right) continue;
      const rb = s.rectOf(b);
      const tx = Math.min(tol, 0.25 * Math.min(ra.w, rb.w));
      const ty = Math.min(tol, 0.25 * Math.min(ra.h, rb.h));
      const x0 = Math.max(Math.min(ra.x, rb.x), Math.min(ra.x + ra.w, rb.x + rb.w) - tx);
      const x1 = Math.min(Math.max(ra.x + ra.w, rb.x + rb.w), Math.max(ra.x, rb.x) + tx);
      const y0 = Math.max(Math.min(ra.y, rb.y), Math.min(ra.y + ra.h, rb.y + rb.h) - ty);
      const y1 = Math.min(Math.max(ra.y + ra.h, rb.y + rb.h), Math.max(ra.y, rb.y) + ty);
      if (
        Math.abs(ra.x - rb.x) > Math.abs(ra.y - rb.y)
          ? pt.x >= x0 && pt.x <= x1 && pt.y >= Math.max(ra.y, rb.y) && pt.y <= Math.min(ra.y + ra.h, rb.y + rb.h)
          : pt.y >= y0 && pt.y <= y1 && pt.x >= Math.max(ra.x, rb.x) && pt.x <= Math.min(ra.x + ra.w, rb.x + rb.w)
      )
        return { ref: a, side: below ? 'below' : 'right' };
    }
  }
  return null;
}

const applyTheme = (page: Page, theme: PageTheme): void => {
  const stored = storeTheme(theme);
  if (stored) page.extra.theme = stored;
};

export function addAtSlot(s: PageModeCtx, slot: Slot, paper: PaperStyle, theme: PageTheme): void {
  if (slot.kind === 'above') {
    addBeside(s, slot.ref, 'above', paper, theme);
    return;
  }
  const page = newPage(paper, slot.col, slot.row);
  applyTheme(page, theme);
  s.keepAnchor(() => s.history.exec(new PlacePagesCommand('Add page', [page], [{ id: page.id, col: slot.col, row: slot.row }])));
  s.flash([page.id]);
  s.select([page.id]);
}

export function addBeside(s: PageModeCtx, ref: Page, side: PageSide, paper: PaperStyle, theme: PageTheme): void {
  const cmd = new AddPageCommand(ref.id, side, paper);
  applyTheme(cmd.page, theme);
  s.keepAnchor(() => s.history.exec(cmd));
  s.flash([cmd.page.id]);
  s.select([cmd.page.id]);
}

/** Pastes copies of `src` at the bottom of column `col`. */
export function pastePages(s: PageModeCtx, src: Page[], col: number): void {
  let row = Math.max(
    -1,
    ...s
      .pages()
      .filter((p) => p.col === col)
      .map((p) => p.row),
  );
  const add = src.map((p) => {
    const page = newPage(p.paper, col, ++row);
    page.items = p.items.map((it) => ({ ...it, id: newId() }));
    page.extra = { ...p.extra };
    return page;
  });
  s.keepAnchor(() =>
    s.history.exec(
      new PlacePagesCommand(
        'Copy pages',
        add,
        add.map((p) => ({ id: p.id, col: p.col, row: p.row })),
      ),
    ),
  );
  s.flash(add.map((p) => p.id));
  s.select(add.map((p) => p.id));
}

/** Column a paste goes to: the last selected page's, else the last column. */
export function pasteColumn(s: PageModeCtx): number {
  const sel = s.selectedPages();
  return sel.length > 0 ? sel[sel.length - 1].col : (s.ordered().pop() as Page).col;
}

export function deleteSelected(s: PageModeCtx): void {
  const sel = s.selectedPages();
  if (sel.length === 0 || sel.length >= s.pages().length) return;
  const cmds: Command[] = sel.map((p) => new RemovePageCommand(p.id));
  cmds.push(new PlacePagesCommand('Tidy pages', [], []));
  const anchor = s.pages().find((p) => !s.selected.has(p.id)) as Page;
  const before = s.vp.viewRect(s.rectOf(anchor));
  s.history.exec(new CompositeCommand(sel.length > 1 ? 'Delete pages' : 'Delete page', cmds));
  const after = s.vp.viewRect(s.rectOf(anchor));
  s.vp.set({ x: s.vp.x + after.x - before.x, y: s.vp.y + after.y - before.y });
  s.select([]);
}

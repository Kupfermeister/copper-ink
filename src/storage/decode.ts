// .ink JSON reader: magic/version check, field validation, page decode, grid compaction.

import { newId } from '../core/doc.ts';
import type { DocData, Item, Layout, Page, PaperStyle } from '../core/types.ts';
import { base64ToBytes } from './base64.ts';
import { InkCodecError } from './codecShared.ts';
import {
  COLOR_RE,
  DOC_KEYS,
  InkFormatError,
  PAGE_KEYS,
  PAPER_KINDS,
  corrupt,
  errorMessage,
  isPlainObject,
  isPositiveNumber,
  pickExtra,
} from './formatShared.ts';
import { decodeItems } from './inkCodec.ts';
import { LegacyError, decodeLegacyItems } from './legacy.ts';

/** Newest file format this reader understands. */
const MAX_FORMAT = 2;

/** Per-document state shared by every page's ink decode. */
interface DecodeContext {
  version: number;
  colors: string[];
  /** Item ids seen so far across all pages, so every item id is unique. */
  itemIds: Set<string>;
}

export function decodeDoc(text: string): DocData {
  if (text.trim() === '') throw new InkFormatError('empty', 'The file is empty.');
  let json: unknown;
  try {
    // Strip a UTF-8 BOM.
    json = JSON.parse(text.charCodeAt(0) === 65279 ? text.slice(1) : text);
  } catch (err) {
    throw new InkFormatError('bad-json', `The file is not valid JSON: ${errorMessage(err)}`);
  }
  if (!isPlainObject(json) || typeof json.pencilNotes != 'number')
    throw new InkFormatError('not-ink', 'Not a Copper Ink file (no "pencilNotes" format version).');
  const version = json.pencilNotes;
  if (!Number.isInteger(version) || version < 1) corrupt(`invalid format version ${version}`);
  if (version > MAX_FORMAT)
    throw new InkFormatError(
      'unsupported-version',
      `Written by a newer Copper Ink (format ${version}; this version reads up to ${MAX_FORMAT}). Update the plugin.`,
    );
  try {
    return decodeData(json, version);
  } catch (err) {
    throw err instanceof InkFormatError ? err : new InkFormatError('corrupt', `Unreadable data: ${errorMessage(err)}`);
  }
}

export function decodeInk(bytes: Uint8Array, ctx: DecodeContext): Item[] {
  const makeId = (): string => uniqueId(ctx.itemIds);
  try {
    return ctx.version === 1 ? decodeLegacyItems(bytes, ctx.colors, makeId) : decodeItems(bytes, ctx.colors, makeId);
  } catch (err) {
    if (err instanceof InkCodecError || err instanceof LegacyError) corrupt(err.message);
    throw err;
  }
}

export function decodeData(json: Record<string, unknown>, version: number): DocData {
  const { layout, pageWidth, pageHeight, colors, pages } = json;
  if (layout !== 'pages' && layout !== 'canvas') corrupt('invalid "layout"');
  if (!isPositiveNumber(pageWidth) || !isPositiveNumber(pageHeight)) corrupt('invalid page size');
  if (!Array.isArray(colors)) corrupt('missing "colors"');
  if (!Array.isArray(pages) || pages.length === 0) corrupt('no pages');
  const ctx: DecodeContext = {
    version,
    colors: colors.map((c: unknown, i) => {
      const color = typeof c == 'string' ? c.toLowerCase() : '';
      if (!COLOR_RE.test(color)) corrupt(`colors[${i}] is not a #rrggbb color`);
      return color;
    }),
    itemIds: new Set(),
  };
  const pageIds = new Set<string>();
  const decoded = pages.map((p: unknown, i) => {
    try {
      return decodePage(p, ctx, pageIds, i);
    } catch (err) {
      throw err instanceof InkFormatError ? new InkFormatError(err.code, `page ${i}: ${err.message}`) : err;
    }
  });
  return {
    version: 2,
    layout: layout as Layout,
    pageWidth,
    pageHeight,
    pages: compactGrid(decoded),
    extra: pickExtra(json, DOC_KEYS),
  };
}

/**
 * Renumbers columns to 0..n-1 (keeping their order) and rows within each column to 0..m-1
 * (by stored row, then file order). Mutates the pages in place.
 */
export function compactGrid(pages: Page[]): Page[] {
  const entries = pages.map((p, i) => ({ p, i }));
  [...new Set(pages.map((p) => p.col))]
    .sort((a, b) => a - b)
    .forEach((col, newCol) => {
      entries
        .filter((e) => e.p.col === col)
        .sort((a, b) => a.p.row - b.p.row || a.i - b.i)
        .forEach((e, newRow) => {
          e.p.row = newRow;
          e.p.col = newCol;
        });
    });
  return pages;
}

export function decodePage(raw: unknown, ctx: DecodeContext, pageIds: Set<string>, index: number): Page {
  if (!isPlainObject(raw)) corrupt('not an object');
  const { id, paper, ink, col, row } = raw;
  const gridPos = (v: unknown, fallback: number): number =>
    Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : fallback;
  if (id !== undefined && (typeof id != 'string' || id === '')) corrupt('invalid "id"');
  if (typeof ink != 'string') corrupt('missing "ink"');
  const pageId = id !== undefined && !pageIds.has(id) ? id : uniqueId(pageIds);
  pageIds.add(pageId);
  return {
    id: pageId,
    paper: typeof paper == 'string' && PAPER_KINDS.has(paper) ? (paper as PaperStyle) : 'blank',
    col: gridPos(col, 0),
    row: gridPos(row, index),
    items: ink === '' ? [] : decodeInk(base64ToBytes(ink), ctx),
    extra: pickExtra(raw, PAGE_KEYS),
  };
}

/** A fresh id not yet in `taken`; it is added to `taken`. */
export function uniqueId(taken: Set<string>): string {
  let id = newId();
  while (taken.has(id)) id = newId();
  taken.add(id);
  return id;
}

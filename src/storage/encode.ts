// .ink JSON writer: known fields in a fixed order, then the preserved extras.

import type { DocData, Item, Page } from '../core/types.ts';
import { bytesToBase64 } from './base64.ts';
import { COLOR_RE, DOC_KEYS, PAGE_KEYS, errorMessage, isPositiveNumber } from './formatShared.ts';
import { encodeItems } from './inkCodec.ts';

/** A key and its already-serialised JSON value. */
type Field = [key: string, json: string];

export function encodeDoc(doc: DocData): string {
  const { layout, pageWidth, pageHeight, pages } = doc;
  if (layout !== 'pages' && layout !== 'canvas') throw new Error(`encodeDoc: invalid layout "${String(layout)}"`);
  if (!isPositiveNumber(pageWidth) || !isPositiveNumber(pageHeight))
    throw new Error(`encodeDoc: invalid page size ${pageWidth}×${pageHeight}`);
  if (pages.length === 0) throw new Error('encodeDoc: a doc needs at least one page');
  const table = new ColorTable();
  const encoded = pages.map((page, index) => {
    try {
      return encodePage(page, table, index);
    } catch (err) {
      // eslint-disable-next-line preserve-caught-error -- the bundle throws a plain Error, no cause
      throw new Error(`encodeDoc: page ${index}: ${errorMessage(err)}`);
    }
  });
  return writeObject(
    [
      ['pencilNotes', JSON.stringify(2)],
      ['layout', JSON.stringify(layout)],
      ['pageWidth', JSON.stringify(pageWidth)],
      ['pageHeight', JSON.stringify(pageHeight)],
      ['colors', JSON.stringify(table.colors)],
      ['pages', `[${encoded.join(',')}]`],
    ],
    doc.extra,
    DOC_KEYS,
  );
}

/** col/row are only written when they differ from the default (column 0, row = page index). */
export function encodePage(page: Page, table: ColorTable, index: number): string {
  if (typeof page.id != 'string' || page.id === '') throw new Error('page id must be a non-empty string');
  const fields: Field[] = [
    ['id', JSON.stringify(page.id)],
    ['paper', JSON.stringify(page.paper)],
  ];
  const col = (page.col as number | undefined) ?? 0;
  const row = (page.row as number | undefined) ?? index;
  if (col !== 0) fields.push(['col', String(col)]);
  if (row !== index) fields.push(['row', String(row)]);
  fields.push(['ink', JSON.stringify(table.encodeItems(page.items))]);
  return writeObject(fields, page.extra, PAGE_KEYS);
}

/** Extras never override known keys, and values JSON can't represent (undefined, functions) are dropped. */
export function writeObject(fields: readonly Field[], extra: Record<string, unknown>, known: ReadonlySet<string>): string {
  const parts = fields.map(([key, json]) => `${JSON.stringify(key)}:${json}`);
  for (const key of Object.keys(extra)) {
    if (known.has(key)) continue;
    const json = JSON.stringify(extra[key]) as string | undefined;
    if (json !== undefined) parts.push(`${JSON.stringify(key)}:${json}`);
  }
  return `{${parts.join(',')}}`;
}

/** Doc-wide color palette built while encoding: lowercased colors, indexed in first-use order. */
export class ColorTable {
  colors: string[] = [];
  palette = new Map<string, number>();

  encodeItems(items: readonly Item[]): string {
    return items.length === 0 ? '' : bytesToBase64(encodeItems(items, (c) => this.colorIndex(c)));
  }

  colorIndex(color: unknown): number {
    const key = typeof color == 'string' ? color.toLowerCase() : '';
    let index = this.palette.get(key);
    if (index === undefined) {
      if (!COLOR_RE.test(key)) throw new Error(`invalid color "${String(color)}"`);
      index = this.colors.length;
      this.colors.push(key);
      this.palette.set(key, index);
    }
    return index;
  }
}

import { contentSize, fontOf, type TextObject } from '../core/objects.ts';
import { turnsRight } from '../core/layout.ts';
import { parseRuns, WIKILINK_RE, type RunStyle } from '../core/richText.ts';
import type { Page, Point } from '../core/types.ts';
import { patternLines, PAPER_SPACING } from './paper.ts';

export const LINE_FACTOR = 1.3;

let measurer: CanvasRenderingContext2D | null = null;

/** The shared measuring context, set to `font`. */
export const measureWith = (font: string): CanvasRenderingContext2D => (
  measurer ?? (measurer = document.createElement('canvas').getContext('2d')),
  ((measurer as CanvasRenderingContext2D).font = font),
  measurer as CanvasRenderingContext2D
);

export interface LineMetrics {
  /** First baseline, from the top of the box. */
  first: number;
  lh: number;
}

/** First baseline and line height; snapped text sits on the page's lines (`pageW`, `pageH`: for those lines). */
export function lineMetrics(o: TextObject, page: Pick<Page, 'paper'>, pageW: number, pageH: number): LineMetrics {
  if (o.snap && !o.turned) {
    const paper = page.paper === 'blank' ? 'lined' : page.paper;
    const rows = patternLines(paper, pageW, pageH).rows;
    const want = o.y + o.size;
    let first = rows[0] ?? want;
    for (const r of rows) if (Math.abs(r - want) < Math.abs(first - want)) first = r;
    return { first: first - o.y, lh: PAPER_SPACING[paper] };
  }
  return { first: o.size, lh: o.size * LINE_FACTOR };
}

/** A measured piece of a line: a word, a run of spaces or a link label. */
export interface LaidSegment extends RunStyle {
  text: string;
  /** Link target when the piece is a [[wiki link]]. */
  link: string | undefined;
  x: number;
  w: number;
}

export interface TextLayout {
  lines: LaidSegment[][];
  /** Baselines, from the top of the box. */
  baselines: number[];
  lineHeight: number;
  height: number;
}

/** Wraps the markup to the box and places its lines. */
export function layoutText(o: TextObject, page: Pick<Page, 'paper'>, pageW: number, pageH: number): TextLayout {
  const width = contentSize(o).w;
  const lines: LaidSegment[][] = [[]];
  let x = 0;
  /*
   * Pieces of one style are measured together (the width a piece adds to what came before it in the same style), so
   * the canvas places letters where the browser's editing box did: measuring word by word lost the spacing between
   * them and letters came out a little early or late after formatting.
   */
  let runFont = '';
  let runText = '';
  let runW = 0;
  let runX = 0;
  const place = (text: string, style: RunStyle, link?: string): void => {
    const font = fontOf(o, 1, style);
    if (link || font !== runFont) {
      runFont = link ? '' : font;
      runText = '';
      runW = 0;
      runX = x;
    }
    const m = measureWith(font);
    let w = link ? m.measureText(text).width : m.measureText(runText + text).width - runW;
    if (!(text.trim() === '') && x > 0 && x + w > width) {
      lines.push([]);
      x = 0;
      runText = '';
      runW = 0;
      runX = 0;
      w = m.measureText(text).width;
    }
    lines[lines.length - 1].push({ text, ...style, link, x, w });
    if (!link) {
      runText += text;
      runW = m.measureText(runText).width;
      x = runX + runW;
    } else x += w;
  };
  for (const run of parseRuns(o.text)) {
    const style: RunStyle = { b: run.b, i: run.i, u: run.u };
    let last = 0;
    const plain = (s: string): void => {
      for (const piece of s.split(/( +|\n)/))
        if (piece !== '') {
          if (piece === '\n') {
            lines.push([]);
            x = 0;
            runFont = '';
          } else place(piece, style);
        }
    };
    for (const m of run.text.matchAll(WIKILINK_RE)) {
      const index = m.index ?? 0;
      plain(run.text.slice(last, index));
      place(m[2] ?? m[1], style, m[1]);
      last = index + m[0].length;
    }
    plain(run.text.slice(last));
  }
  if (o.align === 'center')
    for (const line of lines) {
      // Trailing spaces do not count: the visible words are what is centered.
      let end = line.length;
      while (end > 0 && line[end - 1].text.trim() === '') end--;
      const used = end > 0 ? line[end - 1].x + line[end - 1].w : 0;
      const shift = Math.max(0, (width - used) / 2);
      for (const seg of line) seg.x += shift;
    }
  const { first, lh } = lineMetrics(o, page, pageW, pageH);
  const baselines = lines.map((_, i) => first + i * lh);
  return { lines, baselines, lineHeight: lh, height: Math.max(o.size, baselines[baselines.length - 1] + o.size * 0.3) };
}

/** Where the editor's first line box starts (so its text lands on the drawn baseline), and the line height. */
export function textBoxMetrics(o: TextObject, page: Pick<Page, 'paper'>, pageW: number, pageH: number): { top: number; lineHeight: number } {
  const { first, lh } = lineMetrics(o, page, pageW, pageH);
  const m = measureWith(fontOf(o)).measureText('Hg');
  const ascent = m.fontBoundingBoxAscent ?? o.size * 0.9;
  const descent = m.fontBoundingBoxDescent ?? o.size * 0.25;
  return { top: first - ((lh - (ascent + descent)) / 2 + ascent), lineHeight: lh };
}

/** The wiki-link target under page point `p`, if any. */
export function linkAt(o: TextObject, page: Pick<Page, 'paper'>, pageW: number, pageH: number, p: Point): string | null {
  if (!o.text.includes('[[')) return null;
  const right = o.turned && turnsRight();
  const x = right ? o.y + o.h - p.y : o.turned ? p.y - o.y : p.x - o.x;
  const y = right ? p.x - o.x : o.turned ? o.x + o.w - p.x : p.y - o.y;
  const t = layoutText(o, page, pageW, pageH);
  for (let l = 0; l < t.lines.length; l++)
    if (!(y < t.baselines[l] - o.size || y > t.baselines[l] + o.size * 0.3)) {
      for (const s of t.lines[l]) if (s.link && x >= s.x && x <= s.x + s.w) return s.link;
    }
  return null;
}

import type { DocData, Item, Page, PaperStyle, StrokeItem } from '../../src/core/types.ts';

const PAPERS: PaperStyle[] = ['blank', 'lined', 'grid', 'dots'];
const COLORS = ['#1c1c1e', '#2563eb', '#fde047/multiply', '#ff3b30', '#ffffff80/add', '#111111'];

export function randomStroke(r: () => number, i: number): StrokeItem {
  const prec = [2, 3, 4, 5][Math.floor(r() * 4)]!;
  const grid = 2 ** -prec;
  const n = 1 + Math.floor(r() ** 2 * 120);
  const knots = new Float64Array(n * 2);
  let x = (r() - 0.3) * 3000, y = (r() - 0.3) * 4000;
  for (let k = 0; k < n; k++) {
    x += (r() - 0.5) * 40; y += (r() - 0.5) * 40;
    knots[2 * k] = Math.round(x / grid) * grid;
    knots[2 * k + 1] = Math.round(y / grid) * grid;
  }
  const corners: number[] = [];
  for (let k = 1; k < n - 1; k++) if (r() < 0.08) corners.push(k);
  const brush = r() < 0.75 ? 'pen' : r() < 0.7 ? 'highlighter' : 'fill';
  const nib = r() < 0.4;
  return {
    kind: 'stroke', id: `s${i}`, brush, color: COLORS[Math.floor(r() * COLORS.length)]!,
    width: Math.round((0.5 + r() * 30) * 16) / 16, knots, corners, prec,
    tip: { shape: nib ? 'nib' : 'round', angle: nib ? Math.round(r() * 1800) / 10 : 0, thin: Math.round((0.2 + r() * 4) * 16) / 16, follow: nib && r() < 0.3 },
    bbox: { x: 0, y: 0, w: 0, h: 0 },
  };
}

export function randomDoc(r: () => number): DocData {
  const layout = r() < 0.8 ? 'pages' : 'canvas';
  const pageCount = layout === 'canvas' ? 1 : 1 + Math.floor(r() * 5);
  const pages: Page[] = [];
  let id = 0;
  for (let p = 0; p < pageCount; p++) {
    const items: Item[] = [];
    const count = Math.floor(r() * 40);
    for (let i = 0; i < count; i++) items.push(randomStroke(r, id++));
    pages.push({ id: `pg${p}abcd`.slice(0, 8), paper: PAPERS[Math.floor(r() * 4)]!, col: 0, row: p, items, extra: r() < 0.2 ? { note: 'kept' } : {} });
  }
  return { version: 2, layout, pageWidth: 794, pageHeight: 1123, pages, extra: r() < 0.2 ? { future: [1, 2] } : {} };
}

import { strokePolyline } from '../core/ink/shape.ts';
import { contentSize, FONTS, objectsOf } from '../core/objects.ts';
import { inkLayers, isNib, layerStyle, type Blend } from '../core/paint.ts';
import { themeOf } from '../core/theme.ts';
import type { Page, StrokeItem, Tip } from '../core/types.ts';
import { buildPdf, type PdfForm, type PdfImage, type PdfPage } from '../storage/pdf.ts';
import { jpegBytes, pageImageData } from './pageImage.ts';
import { LINK_COLOR } from './pageObjects.ts';
import { patternLines } from './paper.ts';
import { appendNib, appendPolyline } from './strokes.ts';
import { layoutText } from './textLayout.ts';

/** Collects path calls (the same geometry functions as on screen) as PDF operators. */
export class PathOps {
  out: string[];
  constructor() {
    this.out = [];
  }
  moveTo(x: number, y: number): void {
    this.out.push(`${x.toFixed(2)} ${y.toFixed(2)} m`);
  }
  lineTo(x: number, y: number): void {
    this.out.push(`${x.toFixed(2)} ${y.toFixed(2)} l`);
  }
  closePath(): void {
    this.out.push('h');
  }
}

/** Text as a PDF hex string; outside Latin-1 (and control chars) becomes '?'. */
export const pdfHexText = (s: string): string =>
  [...s]
    .map((ch) => {
      const c = ch.codePointAt(0) as number;
      return (c >= 32 && c < 256 ? c : 63).toString(16).padStart(2, '0');
    })
    .join('');

export const rgb = (hex: string): string => {
  const n = parseInt(hex.slice(1, 7), 16);
  return `${((n >> 16) / 255).toFixed(3)} ${(((n >> 8) & 255) / 255).toFixed(3)} ${((n & 255) / 255).toFixed(3)}`;
};

/** The vector operators of one stroke. `color`: PDF color, overriding the stroke's. */
export function strokeOps(s: StrokeItem, color?: string, layer: Blend = 'normal'): string {
  const style = layerStyle(s.color, s.width, layer);
  const c = color ?? rgb(style.hex);
  const head = `${c} rg ${c} RG 1 J 1 j`;
  const poly = strokePolyline(s);
  const n = poly.length / 2;
  const line = new PathOps();
  if (isNib(s)) {
    appendNib(line as unknown as Path2D, poly, 0, n, s.width, s.tip as Tip);
    return `${head} ${Math.max(s.tip?.thin ?? 0, 0.25)} w\n${line.out.join(' ')} f\n${line.out.join(' ')} S\n`;
  }
  appendPolyline(line as unknown as Path2D, poly, 0, n, true);
  const fill = s.brush === 'fill' && n > 2 ? `${line.out.join(' ')} h f\n` : '';
  return `${head} ${s.width} w\n${fill}${line.out.join(' ')} S\n`;
}

export const layerOps = (p: Page, l: Blend, color?: string): string =>
  p.items.map((it) => (it.kind === 'stroke' && inkLayers(it.color).includes(l) ? strokeOps(it, color, l) : '')).join('');

/** A CSS '#rrggbb' or 'rgb(a)(r, g, b...)' color as PDF rgb operands (alpha ignored). */
export function pdfColor(css: string): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(css);
  return (
    m
      ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)]
      : (css.match(/[\d.]+/g) ?? ['70', '90', '130']).slice(0, 3).map(Number)
  )
    .map((v) => (v / 255).toFixed(3))
    .join(' ');
}

export function paperOps(p: Page, W: number, H: number): string {
  const theme = themeOf(p);
  const bg = theme.paper.toLowerCase() === '#ffffff' ? '' : `q ${pdfColor(theme.paper)} rg 0 0 ${W} ${H} re f Q\n`;
  if (p.paper === 'blank') return bg;
  const { rows, cols } = patternLines(p.paper, W, H);
  const out = [bg + `q /Pat gs ${pdfColor(theme.accent)} rg`];
  if (p.paper === 'dots') {
    for (const y of rows) for (const x of cols) out.push(`${(x - 1).toFixed(2)} ${(y - 1).toFixed(2)} 2 2 re`);
  } else {
    for (const y of rows) out.push(`0 ${(y - 0.5).toFixed(2)} ${W} 1 re`);
    if (p.paper === 'grid') for (const x of cols) out.push(`${(x - 0.5).toFixed(2)} 0 1 ${H} re`);
  }
  out.push('f Q\n');
  return out.join(' ');
}

const FONT_KEYS = { sans: 'F', serif: 'T', mono: 'C' } as const;

/**
 * A real vector PDF: strokes are paths and paper lines are rectangles, sharp at any zoom, and small. Each ink layer is
 * a transparency group, so highlighters overlap as on screen. Imported page images are embedded as the JPEGs they
 * are. PDF has no additive blend: additive ink uses Screen over a Multiply shade of `additiveDark`.
 */
export function buildVectorPdf(
  pages: readonly Page[],
  W: number,
  H: number,
  additiveDark: number,
  turned: boolean,
  right = false,
): Uint8Array {
  const specs: PdfPage[] = pages.map((p) => {
    const images: PdfImage[] = [];
    let content = `0.75 0 0 -0.75 0 ${H * 0.75} cm\n${paperOps(p, W, H)}`;
    const im = pageImageData(p);
    if (im) {
      images.push({ name: 'Bg', jpeg: im.jpeg, px: im.w, py: im.h });
      content += `q ${W} 0 0 ${-H} 0 ${H} cm /Bg Do Q\n`;
    }
    objectsOf(p).forEach((o, idx) => {
      content += 'q ';
      content +=
        o.turned && right
          ? `0 -1 1 0 ${o.x} ${o.y + o.h} cm\n`
          : o.turned
            ? `0 1 -1 0 ${o.x + o.w} ${o.y} cm\n`
            : `1 0 0 1 ${o.x} ${o.y} cm\n`;
      const size = contentSize(o);
      if (o.type === 'image') {
        const name = `Ob${idx}`;
        images.push({ name, jpeg: jpegBytes(o.data), px: o.px, py: o.py });
        content += `${size.w} 0 0 ${-size.h} 0 ${size.h} cm /${name} Do Q\n`;
      } else {
        const layout = layoutText(o, p, W, H);
        const font = FONT_KEYS[(FONTS[o.font ?? 0] ?? FONTS[0]).pdf];
        layout.lines.forEach((segs, li) => {
          for (const seg of segs) {
            const key = `${font}${(o.bold || seg.b ? 1 : 0) + (o.italic || seg.i ? 2 : 0)}`;
            const base = layout.baselines[li];
            content += `${rgb(seg.link ? LINK_COLOR : o.color)} rg q 1 0 0 -1 ${seg.x.toFixed(2)} ${base.toFixed(2)} cm BT /${key} ${o.size} Tf <${pdfHexText(seg.text)}> Tj ET Q\n`;
            if (o.underline || seg.u || seg.link)
              content += `${seg.x.toFixed(2)} ${(base + o.size * 0.12).toFixed(2)} ${seg.w.toFixed(2)} ${Math.max(0.6, o.size * 0.06).toFixed(2)} re f\n`;
          }
        });
        content += 'Q\n';
      }
    });
    const forms: PdfForm[] = [];
    // The glow pen's haze (like the markers, see below) and ring, under all normal ink.
    const hazeMul = layerOps(p, 'glowmul');
    if (hazeMul) {
      forms.push({ name: 'GMul', content: hazeMul });
      content += 'q /Mul gs /GMul Do Q\n';
    }
    const hazeAdd = layerOps(p, 'glowadd');
    if (hazeAdd) {
      forms.push({ name: 'GAdd', content: hazeAdd });
      content += 'q /Scr gs /GAdd Do Q\n';
    }
    content += layerOps(p, 'glow');
    content += layerOps(p, 'normal');
    const multiply = layerOps(p, 'multiply');
    if (multiply) {
      forms.push({ name: 'Mult', content: multiply });
      content += 'q /Mul gs /Mult Do Q\n';
    }
    const add = layerOps(p, 'add');
    if (add) {
      // Markers at MARKER_ALPHA (in the gs states); PDF has no additive blend, Screen never darkens either.
      forms.push({ name: 'Add', content: add });
      content += 'q /Scr gs /Add Do Q\n';
    }
    return {
      w: W * 0.75,
      h: H * 0.75,
      rotate: turned ? (right ? 270 : 90) : 0,
      boxW: W,
      boxH: H,
      content,
      images,
      forms,
    };
  });
  return buildPdf(specs);
}

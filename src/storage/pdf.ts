import { zlibSync } from 'fflate';

/** Standard Type1 fonts every page can use, by resource name. */
export const PDF_FONTS: Readonly<Record<string, string>> = {
  F0: 'Helvetica',
  F1: 'Helvetica-Bold',
  F2: 'Helvetica-Oblique',
  F3: 'Helvetica-BoldOblique',
  T0: 'Times-Roman',
  T1: 'Times-Bold',
  T2: 'Times-Italic',
  T3: 'Times-BoldItalic',
  C0: 'Courier',
  C1: 'Courier-Bold',
  C2: 'Courier-Oblique',
  C3: 'Courier-BoldOblique',
};

/** The /Font dictionary entries for PDF_FONTS. */
export const FONT_RESOURCES: string = Object.entries(PDF_FONTS)
  .map(([name, base]) => `/${name} << /Type /Font /Subtype /Type1 /BaseFont /${base} /Encoding /WinAnsiEncoding >>`)
  .join(' ');

/** An image placed by name in a page's content. */
export interface PdfImage {
  name: string;
  jpeg: Uint8Array;
  px: number;
  py: number;
}

/** A transparency group: its strokes overwrite each other, and it is blended as one (like an ink layer on screen). */
export interface PdfForm {
  name: string;
  content: string;
}

export interface PdfPage {
  /** Page size, points. */
  w: number;
  h: number;
  /** Clockwise turn a viewer applies, degrees. */
  rotate: number;
  /** Size of the forms' coordinate box (their content's units). */
  boxW: number;
  boxH: number;
  /** Page content; may use /Name Do for images and forms, gs states /Mul, /Scr, /Pat and fonts from PDF_FONTS. */
  content: string;
  images: PdfImage[];
  forms: PdfForm[];
}

/** Writes a PDF. Everything but the JPEGs is deflated. */
export function buildPdf(pages: readonly PdfPage[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  let length = 0;
  const offsets: number[] = [];
  let next = 3;
  const put = (b: Uint8Array | string): void => {
    const bytes = typeof b === 'string' ? enc.encode(b) : b;
    parts.push(bytes);
    length += bytes.length;
  };
  const obj = (id: number, body: string, stream?: Uint8Array): void => {
    offsets[id] = length;
    put(`${id} 0 obj\n${body}\n`);
    if (stream) {
      put('stream\n');
      put(stream);
      put('\nendstream\n');
    }
    put('endobj\n');
  };
  const deflated = (id: number, dict: string, text: string): void => {
    const z = zlibSync(enc.encode(text));
    obj(id, `<< ${dict} /Filter /FlateDecode /Length ${z.length} >>`, z);
  };
  put('%PDF-1.5\n');
  const states = '/ExtGState << /Mul << /BM /Multiply /CA 0.6 /ca 0.6 >> /Scr << /BM /Screen /CA 0.6 /ca 0.6 >> /Pat << /ca 0.18 >> >>';
  const kids: number[] = [];
  for (const p of pages) {
    const pageId = next++;
    const contentId = next++;
    kids.push(pageId);
    const xobjects: string[] = [];
    for (const im of p.images) {
      const id = next++;
      xobjects.push(`/${im.name} ${id} 0 R`);
      obj(
        id,
        `<< /Type /XObject /Subtype /Image /Width ${im.px} /Height ${im.py} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.jpeg.length} >>`,
        im.jpeg,
      );
    }
    for (const f of p.forms) {
      const id = next++;
      xobjects.push(`/${f.name} ${id} 0 R`);
      deflated(id, `/Type /XObject /Subtype /Form /BBox [0 0 ${p.boxW} ${p.boxH}] /Group << /S /Transparency >>`, f.content);
    }
    obj(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.w} ${p.h}] /Rotate ${p.rotate} /Resources << ${states} /Font << ${FONT_RESOURCES} >> /XObject << ${xobjects.join(' ')} >> >> /Contents ${contentId} 0 R >>`,
    );
    deflated(contentId, '', p.content);
  }
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`);
  const xref = length;
  put(`xref\n0 ${next}\n0000000000 65535 f \n`);
  for (let id = 1; id < next; id++) put(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${next} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const b of parts) {
    out.set(b, at);
    at += b.length;
  }
  return out;
}

import type { Command, InkDoc, Page } from './types.ts';

/**
 * Text fields and images on a page, kept in the page's data (`extra.objects`), not among the strokes: they sit under
 * the ink, and the lasso and eraser never see them. x, y, w, h: page coords. `turned`: made on a wide (turned) page, so
 * its content is turned to look upright there.
 */
export interface TextObject {
  type: 'text';
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  turned: boolean;
  /** Markup: <b>/<i>/<u> runs and [[wiki links]]. */
  text: string;
  size: number;
  color: string;
  /** Baselines sit on the page's lines, however much room that gives the text. */
  snap: boolean;
  /** Index into FONTS; missing means 0. */
  font?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** 'center': every line centered in the box (absent = left). */
  align?: 'center';
}

export interface ImageObject {
  type: 'image';
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  turned: boolean;
  /** data:image/jpeg;base64,... */
  data: string;
  px: number;
  py: number;
}

export type PageObject = TextObject | ImageObject;

export const objectsOf = (p: Page): readonly PageObject[] =>
  (p.extra.objects as readonly PageObject[] | undefined) ?? [];

/** Being moved or edited: drawn elsewhere for now. */
export const objectsHidden = new Set<string>();

/** Replaces a page's objects. */
export class SetObjectsCommand implements Command {
  private before: readonly PageObject[] = [];
  constructor(
    readonly label: string,
    readonly pageId: string,
    readonly next: readonly PageObject[],
  ) {}
  private put(doc: InkDoc, list: readonly PageObject[]): void {
    const page = doc.getPage(this.pageId);
    if (!page) return;
    page.extra = { ...page.extra };
    if (list.length > 0) page.extra.objects = list;
    else delete page.extra.objects;
    doc.touchPage(this.pageId);
  }
  do(doc: InkDoc): void {
    const page = doc.getPage(this.pageId);
    this.before = page ? objectsOf(page) : [];
    this.put(doc, this.next);
  }
  undo(doc: InkDoc): void {
    this.put(doc, this.before);
  }
}

export interface TextFont {
  name: string;
  css: string;
  /** Which PDF base font stands in for it. */
  pdf: 'sans' | 'serif' | 'mono';
}

export const FONTS: readonly TextFont[] = [
  { name: 'Helvetica', css: 'Helvetica, Arial, sans-serif', pdf: 'sans' },
  { name: 'Times', css: '"Times New Roman", Times, serif', pdf: 'serif' },
  { name: 'Courier', css: 'Courier, "Courier New", monospace', pdf: 'mono' },
  { name: 'Georgia', css: 'Georgia, "Times New Roman", serif', pdf: 'serif' },
  { name: 'Avenir', css: '"Avenir Next", Avenir, "Segoe UI", sans-serif', pdf: 'sans' },
  { name: 'Rounded', css: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", sans-serif', pdf: 'sans' },
  { name: 'Didot', css: 'Didot, "Bodoni 72", "Bodoni MT", serif', pdf: 'serif' },
  { name: 'Marker', css: '"Marker Felt", "Comic Sans MS", cursive', pdf: 'sans' },
  { name: 'Noteworthy', css: 'Noteworthy, "Segoe Print", "Bradley Hand", cursive', pdf: 'sans' },
  { name: 'Menlo', css: 'Menlo, Consolas, "Courier New", monospace', pdf: 'mono' },
];

/** Style flags of a markup run that add to the object's own. */
export interface RunStyle {
  b?: boolean;
  i?: boolean;
}

type FontSpec = Pick<TextObject, 'size' | 'font' | 'bold' | 'italic'>;

/** CSS font shorthand for a text object (or one of its runs), scaled by `scale`. */
export const fontOf = (o: FontSpec, scale = 1, run?: RunStyle): string =>
  `${run?.i || o.italic ? 'italic ' : ''}${run?.b || o.bold ? 'bold ' : ''}${o.size * scale}px ${(FONTS[o.font ?? 0] ?? FONTS[0]).css}`;

/** Size of the content box as it looks on the page when upright. */
export const contentSize = (o: Pick<PageObject, 'w' | 'h' | 'turned'>): { w: number; h: number } =>
  o.turned ? { w: o.h, h: o.w } : { w: o.w, h: o.h };

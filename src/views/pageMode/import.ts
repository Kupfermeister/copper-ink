import { newPage } from '../../core/doc.ts';
import { isTurned, isTurnedRight } from '../../core/layout.ts';
import type { PageMove } from '../../core/types.ts';
import { PlacePagesCommand } from '../../core/commands/pages.ts';
import { composePage, enhanceDocument, type ImportRecipe } from '../../render/imageOps.ts';
import { imageFileToCanvas, pickFiles } from '../../tools/kit/filePicker.ts';
import { runImportWizard, type WizardResult } from '../../tools/kit/importWizard.ts';
import type { Cell, PageModeCtx } from '../pageMode.ts';
import { IMPORT_MAX_SIDE, IMPORT_PX } from './constants.ts';
import { clipboardFiles } from './pasteSource.ts';

interface PdfViewport {
  width: number;
  height: number;
}

interface PdfPage {
  getViewport(o: { scale: number }): PdfViewport;
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: PdfViewport }): { promise: Promise<void> };
  cleanup?(): void;
}

interface PdfDocument {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
  destroy?(): void;
}

/** The part of pdf.js the import uses. */
export interface PdfJs {
  getDocument(src: { data: Uint8Array }): { promise: Promise<PdfDocument> };
}

/** A finished page image as stored in page.extra.image. */
interface ImportedImage {
  data: string;
  w: number;
  h: number;
}

interface Quality {
  px: number;
  q: number;
  /** Camera scans: clean up the lighting so the page looks scanned. */
  enhance?: boolean;
}

/** Camera scans: sharper pages, less compression, cleaned up. */
const CAMERA_QUALITY: Quality = { px: 3, q: 0.92, enhance: true };

interface Progress {
  set(text: string): void;
  readonly stopped: boolean;
  close(): void;
}

const readImage = (f: File): Promise<HTMLCanvasElement> => imageFileToCanvas(f, IMPORT_MAX_SIDE);
/** Big imports get smaller, more compressed pages. */
const qualityFor = (n: number): Quality =>
  n > 40 ? { px: 1.25, q: 0.74 } : n > 12 ? { px: 1.5, q: 0.8 } : { px: IMPORT_PX, q: 0.88 };

function compose(s: PageModeCtx, src: HTMLCanvasElement, recipe: ImportRecipe, quality: Quality): ImportedImage {
  const { pageWidth: W, pageHeight: H } = s.doc.data;
  const turned = isTurned(s.doc);
  const page = composePage(src, recipe, turned ? H : W, turned ? W : H, quality.px);
  if (quality.enhance) enhanceDocument(page);
  let out = page;
  if (turned) {
    out = document.createElement('canvas');
    out.width = page.height;
    out.height = page.width;
    const c = out.getContext('2d') as CanvasRenderingContext2D;
    if (isTurnedRight(s.doc)) {
      c.translate(0, out.height);
      c.rotate(-Math.PI / 2);
    } else {
      c.translate(out.width, 0);
      c.rotate(Math.PI / 2);
    }
    c.drawImage(page, 0, 0);
  }
  const img = { data: out.toDataURL('image/jpeg', quality.q), w: out.width, h: out.height };
  page.width = page.height = out.width = out.height = 0;
  return img;
}

async function wizard(
  s: PageModeCtx,
  src: HTMLCanvasElement,
  title: string,
  many: boolean,
  level = false,
): Promise<WizardResult | null> {
  const { pageWidth: W, pageHeight: H } = s.doc.data;
  const turned = isTurned(s.doc);
  const run = runImportWizard(s.root, src, turned ? H : W, turned ? W : H, title, many, false, undefined, { level });
  s.cancelImport = run.cancel;
  const res = await run.result;
  s.cancelImport = null;
  return res;
}

/** Inserts the images as pages at `at` and below, pushing pages in the way down. */
function insertImages(s: PageModeCtx, images: ImportedImage[], at: Cell): void {
  if (images.length === 0) return;
  const add = images.map((img, k) => {
    const p = newPage('blank', at.col, at.row + k);
    p.extra = { image: img };
    return p;
  });
  const moves: PageMove[] = add.map((p) => ({ id: p.id, col: p.col, row: p.row }));
  const below = s.pages().filter((p) => p.col === at.col && p.row >= at.row);
  if (below.some((p) => p.row < at.row + images.length))
    for (const p of below) moves.push({ id: p.id, col: p.col, row: p.row + images.length });
  s.keepAnchor(() => s.history.exec(new PlacePagesCommand('Import', add, moves)));
  s.flash(add.slice(0, 40).map((p) => p.id));
  s.select(add.map((p) => p.id));
}

function progress(s: PageModeCtx): Progress {
  const box = document.createElement('div');
  box.className = 'pn-progress pn-glass';
  const text = document.createElement('span');
  const stop = document.createElement('button');
  stop.type = 'button';
  stop.textContent = 'Stop';
  let stopped = false;
  stop.addEventListener('click', () => {
    stopped = true;
    stop.disabled = true;
    text.textContent = 'Stopping…';
  });
  box.append(text, stop);
  s.root.append(box);
  return {
    set: (t) => {
      if (!stopped) text.textContent = t;
      box.hidden = t === '';
    },
    get stopped() {
      return stopped;
    },
    close: () => box.remove(),
  };
}

/** Lets the progress text paint. */
const yieldFrame = (): Promise<void> => new Promise((res) => window.setTimeout(res, 0));

async function importFiles(s: PageModeCtx, files: File[], at: Cell, camera = false): Promise<void> {
  const host = s.host;
  host.debug.log('Import:', files.map((f) => `${f.name || '?'} ${f.type} ${f.size}`).join(', '));
  const images: ImportedImage[] = [];
  let recipe: ImportRecipe | null = null;
  const prog = progress(s);
  let cancelled = false;
  const failed: string[] = [];
  try {
    for (let fi = 0; fi < files.length && !cancelled && !prog.stopped; fi++) {
      const file = files[fi];
      const of = files.length > 1 ? ` (file ${fi + 1} of ${files.length})` : '';
      try {
        if (file.type === 'application/pdf' || /.pdf$/i.test(file.name)) {
          if (!host.loadPdf) {
            s.toast('PDF import works in Obsidian only');
            continue;
          }
          prog.set(`Opening PDF${of}`);
          const pdf = await (await host.loadPdf()).getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
            .promise;
          try {
            const quality = qualityFor(Math.max(pdf.numPages, files.length));
            for (let k = 1; k <= pdf.numPages; k++) {
              if (prog.stopped) {
                cancelled = true;
                break;
              }
              prog.set(`Importing page ${k} of ${pdf.numPages}${of}`);
              await yieldFrame();
              const page = await pdf.getPage(k);
              const base = page.getViewport({ scale: 1 });
              const side = recipe ? Math.min(IMPORT_MAX_SIDE / 2, pdf.numPages > 40 ? 1400 : 1800) : IMPORT_MAX_SIDE / 2;
              const view = page.getViewport({ scale: side / Math.max(base.width, base.height) });
              const cv = document.createElement('canvas');
              cv.width = Math.round(view.width);
              cv.height = Math.round(view.height);
              try {
                await page.render({ canvasContext: cv.getContext('2d') as CanvasRenderingContext2D, viewport: view })
                  .promise;
                if (recipe) images.push(compose(s, cv, recipe, quality));
                else {
                  prog.set('');
                  const res = await wizard(
                    s,
                    cv,
                    `PDF page ${k} of ${pdf.numPages}${of}`,
                    k < pdf.numPages || fi < files.length - 1,
                  );
                  if (!res) {
                    cancelled = true;
                    break;
                  }
                  images.push(compose(s, cv, res.recipe, quality));
                  if (res.forAll) recipe = res.recipe;
                }
              } finally {
                cv.width = cv.height = 0;
                page.cleanup?.();
              }
            }
          } finally {
            pdf.destroy?.();
          }
        } else {
          prog.set(`Reading image ${fi + 1} of ${files.length}`);
          await yieldFrame();
          const cv = await readImage(file);
          try {
            const quality = camera ? CAMERA_QUALITY : qualityFor(files.length);
            if (recipe) images.push(compose(s, cv, recipe, quality));
            else {
              prog.set('');
              const res = await wizard(s, cv, `Image${of}`, fi < files.length - 1, true);
              if (!res) {
                cancelled = true;
                break;
              }
              images.push(compose(s, cv, res.recipe, quality));
              if (res.forAll) recipe = res.recipe;
            }
          } finally {
            cv.width = cv.height = 0;
          }
        }
      } catch (err) {
        host.debug.error(`Import of ${file.name || 'a file'} failed`, err);
        failed.push(file.name || 'a file');
      }
    }
  } finally {
    prog.close();
  }
  if (failed.length) s.toast(`Could not import ${failed.length === 1 ? failed[0] : `${failed.length} files`}`);
  insertImages(s, images, at);
}

const pickAndImport = async (s: PageModeCtx, accept: string, at: Cell, camera = false): Promise<void> => {
  const files = await pickFiles(accept, !camera, camera);
  if (files.length > 0) await importFiles(s, files, at, camera);
};

export const importFromFiles = (s: PageModeCtx, at: Cell): Promise<void> =>
  pickAndImport(s, 'image/*,application/pdf,.pdf', at);

export const importFromCamera = (s: PageModeCtx, at: Cell): Promise<void> => pickAndImport(s, 'image/*', at, true);

export async function importFromClipboard(s: PageModeCtx, at: Cell): Promise<void> {
  if (!navigator.clipboard?.read) {
    s.toast('This device does not let apps read the clipboard');
    return;
  }
  let files: File[];
  try {
    files = await clipboardFiles(s.host.fetchUrl?.bind(s.host));
  } catch (err) {
    s.host.debug.warn('Clipboard read failed', err);
    s.toast('The clipboard could not be read (allow pasting when asked)');
    return;
  }
  if (files.length === 0) s.toast('No image or document on the clipboard');
  else await importFiles(s, files, at);
}

/** Runs an export or import; page mode stays on while any runs. */
export function runTask(s: PageModeCtx, task: () => Promise<unknown>): void {
  s.busy++;
  task()
    .catch((err: unknown) => {
      s.host.debug.error('Export or import failed', err);
      s.toast('That did not work (see the debug log)');
    })
    .finally(() => {
      s.busy--;
    });
}

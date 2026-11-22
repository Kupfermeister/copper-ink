import type { Debug, InkDoc } from '../../core/types.ts';
import { renderPageToCanvas } from '../../render/staticRender.ts';
import { InkFormatError } from '../../storage/formatShared.ts';

/** Releases a preview canvas's backing store and detaches it. */
export const freeCanvas = (canvas: HTMLCanvasElement): void => {
  canvas.width = canvas.height = 0;
  canvas.remove();
};

/** The parts of InkView the static preview reads and writes. */
export interface PreviewHost {
  readonly contentEl: HTMLElement;
  readonly doc: InkDoc | null;
  readonly debug: Debug;
  io: IntersectionObserver | null;
  ro: ResizeObserver | null;
  pagesEl: HTMLElement | null;
  renderedWidth: number;
  /** Page the note was last left on, if remembered. */
  rememberedPage(): number | undefined;
  openEditor(): unknown;
  onResize(): void;
}

export function contentWidth(contentEl: HTMLElement): number {
  return Math.max(200, Math.min(contentEl.clientWidth - 32, 900));
}

export function freePreview(host: PreviewHost): void {
  host.io?.disconnect();
  host.io = null;
  host.pagesEl?.querySelectorAll('canvas').forEach(freeCanvas);
}

export function renderError(host: PreviewHost, err: unknown): void {
  freePreview(host);
  const el = host.contentEl;
  el.empty();
  const code = err instanceof InkFormatError ? err.code : 'error';
  el.createDiv({
    cls: 'pn-view-error',
    text: `Couldn't read this handwritten note (${code}). The file was left untouched.`,
  });
  el.createDiv({ cls: 'pn-view-error-detail', text: err instanceof Error ? err.message : String(err) });
}

export function renderPreview(host: PreviewHost): void {
  freePreview(host);
  const el = host.contentEl;
  el.empty();
  const doc = host.doc;
  if (!doc) return;
  const header = el.createDiv('pn-view-header');
  header.createEl('button', { cls: 'mod-cta', text: 'Edit' }).addEventListener('click', () => host.openEditor());
  const n = doc.data.pages.length;
  header.createSpan({
    cls: 'pn-view-meta',
    text: doc.layout === 'canvas' ? 'Canvas' : `${n} page${n === 1 ? '' : 's'}`,
  });
  if (doc.stats().items === 0) el.createDiv({ cls: 'pn-view-empty', text: 'Empty. Tap Edit to start writing.' });
  host.pagesEl = el.createDiv('pn-view-pages');
  if (!host.ro) {
    host.ro = new ResizeObserver(() => host.onResize());
    host.ro.observe(host.contentEl);
  }
  buildPages(host);
  const page = host.rememberedPage();
  if (page && page > 0) {
    window.requestAnimationFrame(() => host.pagesEl?.children[page]?.scrollIntoView({ block: 'start' }));
  }
}

/** Canvas layout: one page drawn at once. Pages: placeholders, drawn while near the viewport and freed after. */
export function buildPages(host: PreviewHost): void {
  const doc = host.doc;
  const pagesEl = host.pagesEl;
  if (!doc || !pagesEl) return;
  freePreview(host);
  pagesEl.empty();
  const width = contentWidth(host.contentEl);
  host.renderedWidth = width;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const draw = (slot: HTMLElement, index: number): void => {
    try {
      slot.appendChild(renderPageToCanvas(doc, index, width, dpr));
    } catch (e) {
      host.debug.error('Preview render failed', e);
    }
  };
  if (doc.layout === 'canvas') {
    draw(pagesEl.createDiv('pn-view-page'), 0);
    return;
  }
  host.io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const slot = entry.target as HTMLElement;
        const canvas = slot.querySelector('canvas');
        if (entry.isIntersecting && !canvas) draw(slot, Number(slot.dataset.index));
        else if (!entry.isIntersecting && canvas) freeCanvas(canvas);
      }
    },
    { root: host.contentEl, rootMargin: '600px 0px' },
  );
  doc.data.pages
    .map((p, i) => ({ p, i }))
    .sort((a, b) => a.p.col - b.p.col || a.p.row - b.p.row)
    .forEach(({ i }) => {
      const slot = pagesEl.createDiv('pn-view-page');
      slot.dataset.index = String(i);
      slot.style.width = `${width}px`;
      slot.style.aspectRatio = `${doc.data.pageWidth} / ${doc.data.pageHeight}`;
      host.io?.observe(slot);
    });
}

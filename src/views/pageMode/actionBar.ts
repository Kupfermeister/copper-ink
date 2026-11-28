import type { Page } from '../../core/types.ts';
import { newId } from '../../core/doc.ts';
import { isTurned, isTurnedRight } from '../../core/layout.ts';
import { themeOf } from '../../core/theme.ts';
import { bakeFilters, IMAGE_FILTERS, imageFilterOf, pageImageReady, storedImage, type ImageFilter } from '../../render/pageImage.ts';
import { icon, type IconName } from '../../tools/kit/icons.ts';
import { SetPageExtraCommand, SetPageThemeCommand } from '../../core/commands/pages.ts';
import { CompositeCommand } from '../../core/commands/composite.ts';
import { THEMES, storeTheme } from '../../core/theme.ts';
import type { Command } from '../../core/types.ts';
import { buildVectorPdf } from '../../render/pdfExport.ts';
import { renderPageToCanvas } from '../../render/staticRender.ts';
import { encodeDoc } from '../../storage/encode.ts';
import type { PageModeCtx } from '../pageMode.ts';
import { setClipboard } from './clipboard.ts';
import { EXPORT_WIDTH } from './constants.ts';
import { exportChoice, type ExportFormat, type ExportTarget } from './export.ts';
import { applyPaper, paperSheet } from './appearance.ts';
import { runTask } from './import.ts';
import { deleteSelected } from './insert.ts';

interface ExportFile {
  name: string;
  blob: Blob;
}

const toBlob = (c: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> =>
  new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Encoding the page failed'))), type, quality));
const exportCanvas = (s: PageModeCtx, p: Page): HTMLCanvasElement =>
  renderPageToCanvas(s.doc, s.doc.pageIndex(p.id), EXPORT_WIDTH, 1, s.deps.settings().additiveDark);
/** 1-based page number in reading order. */
export const pageNumber = (s: PageModeCtx, p: Page): number => s.ordered().indexOf(p) + 1;

async function buildFiles(s: PageModeCtx, format: ExportFormat): Promise<ExportFile[]> {
  const { doc, host } = s;
  const pages = s.ordered().filter((p) => s.selected.has(p.id));
  if (format === 'pdf') {
    const { pageWidth: W, pageHeight: H } = doc.data;
    const bytes = buildVectorPdf(await bakeFilters(pages), W, H, s.deps.settings().additiveDark, isTurned(doc), isTurnedRight(doc));
    return [{ name: `${host.title}.pdf`, blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }) }];
  }
  if (format === 'ink') {
    const copy = pages.map((p, k) => ({ ...p, id: newId(), col: 0, row: k }));
    return [
      {
        name: `${host.title} pages.ink`,
        blob: new Blob([encodeDoc({ ...doc.data, pages: copy })], { type: 'application/json' }),
      },
    ];
  }
  const out: ExportFile[] = [];
  for (const p of pages) {
    await pageImageReady(p);
    const c = exportCanvas(s, p);
    out.push({ name: `${host.title} p${pageNumber(s, p)}.png`, blob: await toBlob(c, 'image/png') });
    c.width = c.height = 0;
  }
  return out;
}

/** Web share; false when the device cannot share files. */
async function share(s: PageModeCtx, files: ExportFile[]): Promise<boolean> {
  const list = files.map((f) => new File([f.blob], f.name, { type: f.blob.type }));
  if (!navigator.canShare?.({ files: list })) return false;
  try {
    await navigator.share({ files: list, title: s.host.title });
  } catch (err) {
    if (!(err instanceof DOMException && err.name === 'AbortError')) throw err;
  }
  return true;
}

async function runExport(s: PageModeCtx, format: ExportFormat, to: ExportTarget, path: string): Promise<void> {
  const host = s.host;
  const files = await buildFiles(s, format);
  if (to === 'vault') {
    const slash = path.lastIndexOf('/');
    const folder = slash >= 0 ? path.slice(0, slash) : '';
    const name = (slash >= 0 ? path.slice(slash + 1) : path).trim() || `${host.title}.${format}`;
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : `.${format}`;
    let saved = '';
    for (let k = 0; k < files.length; k++)
      saved = await host.exportFile(files.length > 1 ? `${stem} ${k + 1}${ext}` : `${stem}${ext}`, files[k].blob, folder);
    s.toast(files.length > 1 ? `${files.length} files saved` : `Saved ${saved}`);
  } else if (to === 'share') {
    if (!(await share(s, files)))
      if (!host.openExternally) s.toast('Sharing is not available here');
      else {
        let saved = '';
        for (const f of files) saved = await host.exportFile(f.name, f.blob, host.noteFolder);
        host.openExternally(saved);
        s.toast(`Saved ${saved}`);
      }
  } else {
    if (format === 'ink') await navigator.clipboard.writeText(await files[0].blob.text());
    else await navigator.clipboard.write([new ClipboardItem({ [files[0].blob.type]: files[0].blob })]);
    s.toast(files.length > 1 ? 'First page copied (the clipboard holds one image)' : 'Copied to the clipboard');
  }
}

function exportSheet(s: PageModeCtx): void {
  const { root, host } = s;
  s.closeSheet();
  const sheet = document.createElement('div');
  sheet.className = 'pn-sheet';
  const card = document.createElement('div');
  card.className = 'pn-sheet-card pn-export';
  const heading = (text: string): HTMLDivElement => {
    const h = document.createElement('div');
    h.className = 'pn-menu-label pn-menu-title';
    h.textContent = text;
    return h;
  };
  let targets: HTMLDivElement | null = null;
  /** PDF cannot go to the clipboard. */
  const syncClipboard = (): void => {
    const b = targets?.querySelector<HTMLButtonElement>('[data-v="clipboard"]');
    if (b) {
      b.disabled = exportChoice.format === 'pdf';
      if (b.disabled && exportChoice.to === 'clipboard') targets?.querySelector<HTMLButtonElement>('[data-v="vault"]')?.click();
    }
  };
  const choices = <T extends string>(opts: [T, string][], get: () => T, set: (v: T) => void): HTMLDivElement => {
    const row = document.createElement('div');
    row.className = 'pn-sheet-from';
    for (const [v, text] of opts) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.dataset.v = v;
      b.classList.toggle('is-active', v === get());
      b.addEventListener('click', () => {
        set(v);
        for (const o of Array.from(row.children)) o.classList.toggle('is-active', o === b);
      });
      row.append(b);
    }
    return row;
  };
  const path = document.createElement('input');
  path.type = 'text';
  path.className = 'pn-picker-hex';
  path.spellcheck = false;
  path.autocapitalize = 'off';
  const defaultPath = (): string =>
    `${host.noteFolder ? `${host.noteFolder}/` : ''}${host.title}${exportChoice.format === 'ink' ? ' pages.ink' : `.${exportChoice.format}`}`;
  path.value = defaultPath();
  let edited = false;
  path.addEventListener('input', () => {
    edited = true;
  });
  path.hidden = exportChoice.to !== 'vault';
  const go = document.createElement('button');
  go.type = 'button';
  go.className = 'pn-export-go';
  go.textContent = `Export ${s.selected.size > 1 ? `${s.selected.size} pages` : 'page'}`;
  go.addEventListener('click', () => {
    const p = path.value;
    s.closeSheet();
    runTask(s, () => runExport(s, exportChoice.format, exportChoice.to, p));
  });
  targets = choices<ExportTarget>(
    [
      ['vault', 'This vault'],
      ['clipboard', 'Clipboard'],
      ['share', 'Share'],
    ],
    () => exportChoice.to,
    (v) => {
      exportChoice.to = v;
      path.hidden = v !== 'vault';
    },
  );
  card.append(
    heading('Export as'),
    choices<ExportFormat>(
      [
        ['pdf', 'PDF'],
        ['png', 'PNG'],
        ['ink', 'New ink note'],
      ],
      () => exportChoice.format,
      (v) => {
        exportChoice.format = v;
        if (!edited) path.value = defaultPath();
        syncClipboard();
      },
    ),
    heading('To'),
    targets,
    path,
    go,
  );
  syncClipboard();
  sheet.append(card);
  sheet.addEventListener('pointerdown', (ev) => {
    if (ev.target === sheet) {
      ev.preventDefault();
      s.closeSheet();
    }
  });
  root.append(sheet);
  card.style.left = `${(root.clientWidth - card.offsetWidth) / 2}px`;
  card.style.top = `${(root.clientHeight - card.offsetHeight) / 2}px`;
  s.sheet = sheet;
}

/** A page action: its icon, with the name as tooltip (and shown when there is room). */
function button(text: string, ic: IconName, onClick: () => void, disabled = false, cls = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `pn-pagebar-btn pn-pagebar-icon ${cls}`.trim();
  b.title = text;
  b.setAttribute('aria-label', text);
  b.append(icon(ic, 18));
  const label = document.createElement('span');
  label.className = 'pn-pagebar-text';
  label.textContent = text;
  b.append(label);
  b.disabled = disabled;
  b.addEventListener('click', (ev) => {
    ev.stopPropagation();
    onClick();
  });
  return b;
}

/** Rebuilds the hint label and the page actions for the current selection. */
export function refreshBar(s: PageModeCtx): void {
  const sel = s.selectedPages();
  const n = sel.length;
  s.label.textContent =
    n === 0
      ? 'Tap a page to select it, double tap to open it. Tap + to add one. Pinch in to write.'
      : n === 1
        ? `Page ${pageNumber(s, sel[0])} selected. Drag it to move it.`
        : `${n} pages selected`;
  const del = button(
    'Delete',
    'trash',
    () => {
      if (!del.classList.contains('is-armed')) {
        del.classList.add('is-armed');
        del.title = 'Tap again to delete';
        window.setTimeout(() => {
          del.classList.remove('is-armed');
          del.title = 'Delete';
        }, 3e3);
        return;
      }
      deleteSelected(s);
    },
    n === 0 || n >= s.pages().length,
    'pn-danger',
  );
  // Photographed pages: one button runs through as taken, black and white, and negative (dark mode).
  const photos = sel.filter((p) => storedImage(p));
  const filter = photos.length > 0 ? imageFilterOf(photos[0]) : 'normal';
  const FILTER_NAME: Record<ImageFilter, string> = { normal: 'Photo: as taken', bw: 'Photo: black and white', neg: 'Photo: negative (dark)' };
  const photoB = button(FILTER_NAME[filter], 'contrast', () => {
    const next = IMAGE_FILTERS[(IMAGE_FILTERS.indexOf(filter) + 1) % IMAGE_FILTERS.length];
    setPhotoFilter(s, photos, next);
    refreshBar(s);
  });
  photoB.dataset.filter = filter;
  s.actions.replaceChildren(
    button(
      'Copy',
      'copy',
      () => {
        setClipboard(sel.map((p) => ({ ...p, items: p.items.slice(), extra: { ...p.extra } })));
        refreshBar(s);
        s.toast(n > 1 ? `${n} pages copied` : 'Page copied');
      },
      n === 0,
    ),
    button(
      'Paper',
      'paper',
      () =>
        paperSheet(s, n > 1 ? `Paper of ${n} pages` : 'Paper', sel[0].paper, (paper, theme) => applyPaper(s, paper, theme), undefined, themeOf(sel[0])),
      n === 0,
    ),
    ...(photos.length > 0 ? [photoB] : []),
    del,
    button('Export', 'export', () => exportSheet(s), n === 0),
  );
}

/** Sets how photographed pages are shown; the negative also gives them the dark profile (white ink, added markers). */
function setPhotoFilter(s: PageModeCtx, pages: readonly Page[], f: ImageFilter): void {
  const cmds: Command[] = [];
  const dark = storeTheme(THEMES.dark);
  for (const p of pages) {
    cmds.push(new SetPageExtraCommand(p.id, 'imageFilter', f === 'normal' ? undefined : f));
    const isDarkNow = JSON.stringify(p.extra.theme) === JSON.stringify(dark);
    if (f === 'neg' && !isDarkNow) cmds.push(new SetPageThemeCommand(p.id, dark));
    else if (f !== 'neg' && isDarkNow) cmds.push(new SetPageThemeCommand(p.id, undefined));
  }
  if (cmds.length > 0) s.history.exec(new CompositeCommand('Photo look', cmds));
}

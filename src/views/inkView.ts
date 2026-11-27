import { Platform, TFile, TFolder, TextFileView, loadPdfJs, normalizePath, requestUrl } from 'obsidian';
import type { App, WorkspaceLeaf } from 'obsidian';
import { INK_EXT, VIEW_TYPE_INK } from '../core/constants.ts';
import { createDoc, newDocData } from '../core/doc.ts';
import type { Debug, InkDoc, ViewState } from '../core/types.ts';
import type { Settings } from '../settings/types.ts';
import { decodeDoc } from '../storage/decode.ts';
import { encodeDoc } from '../storage/encode.ts';
import { InkFormatError } from '../storage/formatShared.ts';
import type { BrowserFiles, BrowserFolder } from '../ui/browser.ts';
import { createEditor, type EditorApi, type EditorHost } from './editor.ts';
import type { PdfJs } from './pageMode/import.ts';
import { buildPages, contentWidth, freePreview, renderError, renderPreview, type PreviewHost } from './inkView/preview.ts';
import { cancelSave, scheduleSave, type SaveHost } from './inkView/save.ts';

export { freeCanvas } from './inkView/preview.ts';

/** What InkView needs from the plugin (main.ts sits above this layer). */
export interface InkViewPlugin {
  readonly app: App;
  settings: Settings;
  debug: Debug;
  updateSettings(patch: Partial<Settings>): void;
  onSettingsChange(fn: (patch: Partial<Settings>) => void): () => void;
  platform(): EditorHost['platform'];
  saveDebugReport(text: string): Promise<string>;
  createNote(layout: 'pages' | 'canvas', folder?: TFolder): Promise<void>;
}

const folderOf = (file: TFile | null): string =>
  file?.parent?.path === '/' ? '' : (file?.parent?.path ?? '');

export class InkView extends TextFileView implements PreviewHost, SaveHost {
  doc: InkDoc | null = null;
  loadError: unknown = null;
  raw = '';
  lastText: string | null = null;
  dirty = false;
  saveTimer = 0;
  dirtySince = 0;
  editor: EditorApi | null = null;
  io: IntersectionObserver | null = null;
  ro: ResizeObserver | null = null;
  pagesEl: HTMLElement | null = null;
  renderedWidth = 0;

  constructor(
    leaf: WorkspaceLeaf,
    readonly plugin: InkViewPlugin,
  ) {
    super(leaf);
    this.contentEl.addClass('pn-view');
    this.registerEvent(
      this.app.workspace.on('active-leaf-change', (leaf) => {
        if (leaf === this.leaf) {
          if (!this.editor && this.doc && this.shouldAutoOpen()) this.openEditor();
        } else if (this.editor) {
          // WINDOWED: beside other panes the editor stays open, unless its tab got hidden or another ink note took
          // over (two editors at once would hold twice the canvas memory iOS allows).
          if (!this.plugin.settings.windowed || leaf?.view instanceof InkView) this.closeEditor(true);
          // Obsidian hides a tab after the event: look once it settled.
          else window.setTimeout(() => {
            if (this.editor && !this.containerEl.isShown()) this.closeEditor(true);
          }, 50);
        }
      }),
    );
    // WINDOWED (experimental, v18): switching it reopens an open editor in the other place, at the same view.
    this.register(
      this.plugin.onSettingsChange((patch) => {
        if (!('windowed' in patch) || !this.editor) return;
        // After the click that switched it (it may come from inside this editor).
        window.setTimeout(() => {
          if (!this.editor) return;
          this.closeEditor(false);
          this.openEditor();
        }, 0);
      }),
    );
  }

  get debug(): Debug {
    return this.plugin.debug;
  }

  inkLeaves(): WorkspaceLeaf[] {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE_INK);
  }

  filesApi(): BrowserFiles & { folder: string } {
    const { vault, workspace } = this.app;
    const leafAt = (id: string): WorkspaceLeaf | undefined => this.inkLeaves()[Number(id)];
    const inkTree = (dir: TFolder): BrowserFolder => {
      const node: BrowserFolder = { name: dir.name, path: dir.isRoot() ? '' : dir.path, folders: [], notes: [] };
      for (const child of dir.children) {
        if (child instanceof TFolder) {
          const sub = inkTree(child);
          if (sub.folders.length > 0 || sub.notes.length > 0) node.folders.push(sub);
        } else if (child instanceof TFile && child.extension === INK_EXT) node.notes.push({ name: child.basename, path: child.path });
      }
      node.folders.sort((a, b) => a.name.localeCompare(b.name));
      node.notes.sort((a, b) => a.name.localeCompare(b.name));
      return node;
    };
    return {
      folder: folderOf(this.file),
      current: this.file?.path,
      tree: () => inkTree(vault.getRoot()),
      tabs: () =>
        this.inkLeaves().map((leaf, i) => ({
          id: String(i),
          title: leaf.view.getDisplayText(),
          active: leaf === this.leaf,
        })),
      activate: (id) => {
        const leaf = leafAt(id);
        if (leaf) {
          this.closeEditor(true);
          workspace.setActiveLeaf(leaf, { focus: true });
        }
      },
      closeTab: (id) => {
        const leaf = leafAt(id);
        if (leaf && leaf !== this.leaf) leaf.detach();
      },
      newTab: (folder) => {
        this.closeEditor(true);
        const f = vault.getAbstractFileByPath(folder || '/');
        workspace.setActiveLeaf(workspace.getLeaf('tab'), { focus: true });
        this.plugin.createNote('pages', f instanceof TFolder ? f : undefined);
      },
      newNote: (folder) => {
        this.closeEditor(true);
        const f = vault.getAbstractFileByPath(folder || '/');
        this.plugin.createNote('pages', f instanceof TFolder ? f : undefined);
      },
      list: (folder) => {
        const f = vault.getAbstractFileByPath(folder || '/');
        const dir = f instanceof TFolder ? f : vault.getRoot();
        const folders: { name: string; path: string }[] = [];
        const notes: { name: string; path: string }[] = [];
        for (const child of dir.children) {
          if (child instanceof TFolder) folders.push({ name: child.name, path: child.path });
          else if (child instanceof TFile && child.extension === INK_EXT)
            notes.push({ name: child.basename, path: child.path });
        }
        const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name);
        return {
          parent: dir.isRoot() ? null : dir.parent?.isRoot() ? '' : (dir.parent?.path ?? ''),
          folders: folders.sort(byName),
          notes: notes.sort(byName),
        };
      },
      open: (path, newTab) => {
        const file = vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile)) return;
        this.closeEditor(true);
        const leaf = newTab ? workspace.getLeaf('tab') : this.leaf;
        void leaf.openFile(file).then(() => workspace.setActiveLeaf(leaf, { focus: true }));
      },
    };
  }

  getViewType(): string {
    return VIEW_TYPE_INK;
  }

  override getDisplayText(): string {
    return this.file?.basename ?? 'Handwritten note';
  }

  override getIcon(): string {
    return 'pencil';
  }

  setViewData(text: string, clear: boolean): void {
    if (!clear && text === this.lastText) return;
    if (!clear && this.dirty && this.doc) {
      this.plugin.debug.warn('External change ignored: local edits pending');
      return;
    }
    const t0 = performance.now();
    let doc: InkDoc;
    let fresh = false;
    try {
      doc = createDoc(decodeDoc(text));
    } catch (e) {
      if (e instanceof InkFormatError && e.code === 'empty') {
        const s = this.plugin.settings;
        doc = createDoc(newDocData(s.defaultLayout, s.defaultPaper));
        fresh = true;
      } else {
        this.plugin.debug.error('Could not read note', e);
        this.closeEditor(false);
        this.loadError = e;
        this.raw = text;
        this.doc = null;
        renderError(this, e);
        return;
      }
    }
    this.plugin.debug.sample('load.ms', performance.now() - t0);
    this.loadError = null;
    this.lastText = fresh ? null : text;
    const view: ViewState | undefined = this.editor?.getViewState();
    if (this.editor) {
      this.plugin.debug.log('Note changed on disk; editor reloaded');
      this.editor.destroy();
      this.editor = null;
    }
    this.doc = doc;
    if (view) this.openEditor()?.setViewState(view);
    else {
      renderPreview(this);
      if (clear && this.shouldAutoOpen()) this.openEditor();
    }
    if (fresh) {
      this.dirty = true;
      this.requestSave();
    }
  }

  getViewData(): string {
    if (this.loadError !== null || !this.doc) return this.raw;
    const t0 = performance.now();
    try {
      const text = encodeDoc(this.doc.data);
      this.lastText = text;
      this.dirty = false;
      this.plugin.debug.sample('save.ms', performance.now() - t0);
      this.plugin.debug.sample('save.bytes', text.length);
      return text;
    } catch (e) {
      this.plugin.debug.error('Encoding failed; file left unchanged', e);
      return this.lastText ?? this.data;
    }
  }

  clear(): void {
    this.closeEditor(false);
    cancelSave(this);
    freePreview(this);
    this.contentEl.empty();
    this.doc = null;
    this.loadError = null;
    this.raw = '';
    this.lastText = null;
    this.dirty = false;
  }

  override async onUnloadFile(file: TFile): Promise<void> {
    this.editor?.flush();
    return super.onUnloadFile(file);
  }

  override async onClose(): Promise<void> {
    this.closeEditor(false);
    freePreview(this);
    this.ro?.disconnect();
    this.ro = null;
  }

  override onResize(): void {
    if (!this.pagesEl || this.editor) return;
    const width = contentWidth(this.contentEl);
    if (Math.abs(width - this.renderedWidth) > 8) buildPages(this);
  }

  shouldAutoOpen(): boolean {
    const mode = this.plugin.settings.autoOpenEditor;
    return mode === 'always' || (mode === 'mobile' && Platform.isMobile);
  }

  rememberedPage(): number | undefined {
    return this.file ? this.plugin.settings.views[this.file.path]?.page : undefined;
  }

  openEditor(): EditorApi | null {
    if (this.editor || !this.doc) return this.editor;
    const plugin = this.plugin;
    const host: EditorHost = {
      title: this.file?.basename ?? '',
      requestSave: () => {
        this.dirty = true;
        this.scheduleSave();
      },
      saveNow: () => this.save(),
      close: () => this.closeEditor(true),
      getSettings: () => plugin.settings,
      updateSettings: (patch) => plugin.updateSettings(patch),
      onSettingsChange: (fn) => plugin.onSettingsChange(fn),
      platform: plugin.platform(),
      debug: plugin.debug,
      saveDebugReport: (text) => plugin.saveDebugReport(text),
      noteFolder: folderOf(this.file),
      loadPdf: () => loadPdfJs() as Promise<PdfJs>,
      fetchUrl: async (url) => {
        const res = await requestUrl({ url });
        return { data: res.arrayBuffer, type: res.headers['content-type'] ?? '' };
      },
      files: this.filesApi(),
      openLink: (target) => {
        const source = this.file?.path ?? '';
        this.closeEditor(true);
        void plugin.app.workspace.openLinkText(target, source);
      },
      openExternally: (path) => {
        // Not in the public typings.
        (plugin.app as App & { openWithDefaultApp(path: string): void }).openWithDefaultApp(path);
      },
      exportFile: async (name, data, folder) => {
        const { vault } = plugin.app;
        const dir = normalizePath(folder.trim());
        const atRoot = dir === '' || dir === '/';
        if (!atRoot && !vault.getAbstractFileByPath(dir)) await vault.createFolder(dir);
        const base = normalizePath(atRoot ? name : `${dir}/${name}`);
        const dot = base.lastIndexOf('.');
        let path = base;
        for (let n = 2; vault.getAbstractFileByPath(path); n++) path = `${base.slice(0, dot)} ${n}${base.slice(dot)}`;
        await vault.createBinary(path, await data.arrayBuffer());
        return path;
      },
    };
    freePreview(this);
    // WINDOWED (experimental, v18): inside the tab's content instead of over the whole window.
    const windowed = plugin.settings.windowed;
    host.windowed = windowed;
    this.contentEl.toggleClass('pn-has-windowed', windowed);
    this.editor = createEditor(windowed ? this.contentEl : document.body, this.doc, host);
    const remembered = this.file ? plugin.settings.views[this.file.path] : undefined;
    if (remembered) this.editor.setViewState({ x: remembered.x, y: remembered.y, zoom: remembered.zoom });
    return this.editor;
  }

  scheduleSave(delay = 1200): void {
    scheduleSave(this, delay);
  }

  closeEditor(showPreview: boolean): void {
    if (!this.editor) return;
    this.editor.flush();
    cancelSave(this);
    if (this.dirty) void this.save();
    this.rememberView();
    this.editor.destroy();
    this.editor = null;
    this.contentEl.removeClass('pn-has-windowed');
    if (showPreview) renderPreview(this);
  }

  /** Keeps the scroll/zoom and page of the 60 most recently closed notes. */
  rememberView(): void {
    if (!this.editor || !this.file) return;
    const views = { ...this.plugin.settings.views };
    delete views[this.file.path];
    views[this.file.path] = { ...this.editor.getViewState(), page: this.editor.pageIndex() };
    const keys = Object.keys(views);
    for (const key of keys.slice(0, Math.max(0, keys.length - 60))) delete views[key];
    this.plugin.updateSettings({ views });
  }
}

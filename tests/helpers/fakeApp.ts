// In-memory Obsidian app for the smoke test: events, vault (TFile/TFolder), workspace and leaves.
// Part of the `obsidian` stub (re-exported by obsidianStub.ts).

type Cb = (...a: never[]) => unknown;

export interface EventRef { e: Events; name: string; cb: Cb }

export class Events {
  private handlers = new Map<string, Set<Cb>>();
  on(name: string, cb: Cb): EventRef {
    let s = this.handlers.get(name);
    if (!s) this.handlers.set(name, (s = new Set()));
    s.add(cb);
    return { e: this, name, cb };
  }
  off(name: string, cb: Cb): void { this.handlers.get(name)?.delete(cb); }
  offref(ref: EventRef): void { this.off(ref.name, ref.cb); }
  trigger(name: string, ...args: unknown[]): void {
    for (const cb of [...(this.handlers.get(name) ?? [])]) (cb as (...a: unknown[]) => unknown)(...args);
  }
}

export function normalizePath(p: string): string {
  const s = p.replace(/[\\/]+/g, '/').replace(/^\/+|\/+$/g, '');
  return s === '' ? '/' : s;
}

export abstract class TAbstractFile {
  vault: Vault;
  path: string;
  name: string;
  parent: TFolder | null = null;
  constructor(vault: Vault, path: string) {
    this.vault = vault;
    this.path = path;
    this.name = path === '/' ? '' : path.slice(path.lastIndexOf('/') + 1);
  }
}

export class TFolder extends TAbstractFile {
  children: TAbstractFile[] = [];
  isRoot(): boolean { return this.path === '/'; }
}

export class TFile extends TAbstractFile {
  basename: string;
  extension: string;
  stat = { ctime: 0, mtime: 0, size: 0 };
  constructor(vault: Vault, path: string) {
    super(vault, path);
    const dot = this.name.lastIndexOf('.');
    this.basename = dot > 0 ? this.name.slice(0, dot) : this.name;
    this.extension = dot > 0 ? this.name.slice(dot + 1) : '';
  }
}

export class Vault extends Events {
  private root = new TFolder(this, '/');
  private files = new Map<string, TAbstractFile>([['/', this.root]]);
  private contents = new Map<string, string | ArrayBuffer>();
  getRoot(): TFolder { return this.root; }
  getName(): string { return 'Test vault'; }
  getAbstractFileByPath(p: string): TAbstractFile | null { return this.files.get(normalizePath(p)) ?? null; }
  getFiles(): TFile[] { return [...this.files.values()].filter((f): f is TFile => f instanceof TFile); }
  private add<T extends TAbstractFile>(f: T): T {
    const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '/';
    const parent = (this.files.get(dir) as TFolder | undefined) ?? this.folder(dir);
    f.parent = parent;
    parent.children.push(f);
    this.files.set(f.path, f);
    return f;
  }
  private folder(p: string): TFolder {
    const found = this.files.get(p);
    return found instanceof TFolder ? found : this.add(new TFolder(this, p));
  }
  async createFolder(p: string): Promise<TFolder> { return this.folder(normalizePath(p)); }
  async create(p: string, data: string): Promise<TFile> {
    const path = normalizePath(p);
    if (this.files.has(path)) throw new Error(`File already exists: ${path}`);
    const f = this.add(new TFile(this, path));
    this.contents.set(path, data);
    this.trigger('create', f);
    return f;
  }
  async createBinary(p: string, data: ArrayBuffer): Promise<TFile> {
    const f = await this.create(p, '');
    this.contents.set(f.path, data);
    return f;
  }
  async read(f: TFile): Promise<string> { return String(this.contents.get(f.path) ?? ''); }
  async cachedRead(f: TFile): Promise<string> { return this.read(f); }
  async readBinary(f: TFile): Promise<ArrayBuffer> {
    const c = this.contents.get(f.path);
    return c instanceof ArrayBuffer ? c : new TextEncoder().encode(String(c ?? '')).buffer as ArrayBuffer;
  }
  async modify(f: TFile, data: string): Promise<void> {
    this.contents.set(f.path, data);
    this.trigger('modify', f);
  }
  async process(f: TFile, fn: (s: string) => string): Promise<string> {
    const s = fn(await this.read(f));
    await this.modify(f, s);
    return s;
  }
  getResourcePath(f: TFile): string { return `app://local/${f.path}`; }
}

/** Minimal view contract the leaf drives (the stub's View classes implement it). */
export interface LeafView {
  containerEl: HTMLElement;
  getViewType(): string;
  load(): void;
  unload(): void;
  onOpen(): Promise<void>;
  onClose(): Promise<void>;
  loadFile?(file: TFile): Promise<void>;
  file?: TFile | null;
}

export type ViewFactory = (leaf: WorkspaceLeaf) => LeafView;

export class WorkspaceLeaf extends Events {
  app: App;
  view: LeafView | null = null;
  containerEl: HTMLElement;
  constructor(app: App) {
    super();
    this.app = app;
    this.containerEl = document.createElement('div');
    this.containerEl.className = 'workspace-leaf';
    app.workspace.containerEl.appendChild(this.containerEl);
  }
  async setView(type: string): Promise<LeafView> {
    await this.closeView();
    const factory = this.app.viewRegistry.views.get(type);
    if (!factory) throw new Error(`no view registered for ${type}`);
    const view = factory(this);
    this.view = view;
    this.containerEl.appendChild(view.containerEl);
    view.load();
    await view.onOpen();
    return view;
  }
  async openFile(file: TFile): Promise<void> {
    const type = this.app.viewRegistry.extensions.get(file.extension);
    if (!type) throw new Error(`no view for .${file.extension}`);
    const view = this.view?.getViewType() === type ? this.view : await this.setView(type);
    await view.loadFile?.(file);
  }
  private async closeView(): Promise<void> {
    const v = this.view;
    if (!v) return;
    this.view = null;
    await v.onClose();
    v.unload();
    v.containerEl.remove();
  }
  async detach(): Promise<void> {
    await this.closeView();
    this.containerEl.remove();
    this.app.workspace.leaves = this.app.workspace.leaves.filter((l) => l !== this);
  }
  getViewState(): { type: string } { return { type: this.view?.getViewType() ?? 'empty' }; }
  async setViewState(s: { type: string }): Promise<void> { await this.setView(s.type); }
  getDisplayText(): string { return this.view?.file?.basename ?? ''; }
}

export class Workspace extends Events {
  app: App;
  leaves: WorkspaceLeaf[] = [];
  activeLeaf: WorkspaceLeaf | null = null;
  containerEl: HTMLElement;
  layoutReady = true;
  constructor(app: App) {
    super();
    this.app = app;
    this.containerEl = document.createElement('div');
    this.containerEl.className = 'workspace';
    document.body.appendChild(this.containerEl);
  }
  getLeaf(_newLeaf?: unknown): WorkspaceLeaf {
    if (!_newLeaf && this.activeLeaf) return this.activeLeaf;
    const leaf = new WorkspaceLeaf(this.app);
    this.leaves.push(leaf);
    this.activeLeaf ??= leaf;
    return leaf;
  }
  getLeavesOfType(type: string): WorkspaceLeaf[] { return this.leaves.filter((l) => l.view?.getViewType() === type); }
  setActiveLeaf(leaf: WorkspaceLeaf): void {
    this.activeLeaf = leaf;
    this.trigger('active-leaf-change', leaf);
  }
  getActiveFile(): TFile | null { return this.activeLeaf?.view?.file ?? null; }
  getActiveViewOfType(): null { return null; }
  onLayoutReady(cb: () => void): void { cb(); }
  async openLinkText(): Promise<void> { return undefined; }
  iterateAllLeaves(cb: (l: WorkspaceLeaf) => void): void { this.leaves.forEach(cb); }
}

export class App {
  vault = new Vault();
  workspace: Workspace;
  viewRegistry = { views: new Map<string, ViewFactory>(), extensions: new Map<string, string>() };
  fileManager = { getNewFileParent: (): TFolder => this.vault.getRoot() };
  metadataCache = Object.assign(new Events(), { getFirstLinkpathDest: (): TFile | null => null });
  /** What Plugin.loadData returns (cloned); saveData writes here. */
  pluginData: unknown;
  constructor(pluginData?: unknown) {
    this.workspace = new Workspace(this);
    this.pluginData = pluginData ?? null;
  }
  openWithDefaultApp(): void { return undefined; }
  /** Removes this app's DOM. */
  destroy(): void { this.workspace.containerEl.remove(); }
}

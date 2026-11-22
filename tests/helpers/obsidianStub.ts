// A small runtime model of the `obsidian` module, shared by the new plugin (vitest alias) and the
// v0.6.0 reference bundle (tests/helpers/reference.ts). Registrations are recorded per plugin.
import { installDomShim } from './domShim.ts';
import { App, Events, TFile, WorkspaceLeaf } from './fakeApp.ts';
import type { EventRef, LeafView } from './fakeApp.ts';

export { App, Events, TAbstractFile, TFile, TFolder, Vault, Workspace, WorkspaceLeaf, normalizePath } from './fakeApp.ts';
export { Setting } from './settingStub.ts';

installDomShim();

export const apiVersion = '1.5.0';
export const Platform = {
  isDesktop: true, isMobile: false, isDesktopApp: true, isMobileApp: false, isIosApp: false,
  isAndroidApp: false, isPhone: false, isTablet: false, isMacOS: false, isWin: false, isLinux: true, isSafari: false,
};

export class Component {
  private cleanups: (() => void)[] = [];
  private loaded = false;
  load(): void | Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    return this.onload();
  }
  onload(): void | Promise<void> {}
  unload(): void {
    if (!this.loaded) return;
    this.loaded = false;
    for (const f of this.cleanups.splice(0).reverse()) f();
    this.onunload();
  }
  onunload(): void {}
  register(cb: () => void): void { this.cleanups.push(cb); }
  registerEvent(ref: EventRef): void { this.register(() => ref.e.offref(ref)); }
  registerDomEvent(el: EventTarget, type: string, cb: EventListener, opts?: AddEventListenerOptions): void {
    el.addEventListener(type, cb, opts);
    this.register(() => el.removeEventListener(type, cb, opts));
  }
  registerInterval(id: number): number {
    this.register(() => window.clearInterval(id));
    return id;
  }
  addChild<T extends Component>(c: T): T {
    c.load();
    this.register(() => c.unload());
    return c;
  }
}

export interface Command { id: string; name: string; icon?: string; callback?: () => unknown }
export interface Recorded {
  views: string[];
  extensions: { exts: string[]; type: string }[];
  commands: Command[];
  ribbons: { icon: string; title: string; el: HTMLElement }[];
  settingTabs: PluginSettingTab[];
  domEvents: string[];
  saved: unknown[];
}
const records = new WeakMap<object, Recorded>();
export function recordsOf(p: object): Recorded {
  let r = records.get(p);
  if (!r) records.set(p, (r = { views: [], extensions: [], commands: [], ribbons: [], settingTabs: [], domEvents: [], saved: [] }));
  return r;
}

export interface Manifest { id: string; name: string; version: string; [k: string]: unknown }

export class Plugin extends Component {
  app: App;
  manifest: Manifest;
  constructor(app: App, manifest: Manifest) {
    super();
    this.app = app;
    this.manifest = manifest;
  }
  async loadData(): Promise<unknown> {
    return this.app.pluginData == null ? null : structuredClone(this.app.pluginData);
  }
  async saveData(d: unknown): Promise<void> {
    recordsOf(this).saved.push(structuredClone(d));
    this.app.pluginData = structuredClone(d);
  }
  registerView(type: string, factory: (leaf: WorkspaceLeaf) => LeafView): void {
    recordsOf(this).views.push(type);
    this.app.viewRegistry.views.set(type, factory);
  }
  registerExtensions(exts: string[], type: string): void {
    recordsOf(this).extensions.push({ exts: [...exts], type });
    for (const e of exts) this.app.viewRegistry.extensions.set(e, type);
  }
  addCommand(c: Command): Command {
    recordsOf(this).commands.push(c);
    return c;
  }
  addRibbonIcon(icon: string, title: string, cb: (e: MouseEvent) => unknown): HTMLElement {
    const el = document.createElement('div');
    el.className = 'clickable-icon side-dock-ribbon-action';
    el.setAttribute('aria-label', title);
    el.addEventListener('click', (e) => cb(e));
    recordsOf(this).ribbons.push({ icon, title, el });
    return el;
  }
  addSettingTab(tab: PluginSettingTab): void { recordsOf(this).settingTabs.push(tab); }
  override registerDomEvent(el: EventTarget, type: string, cb: EventListener, opts?: AddEventListenerOptions): void {
    recordsOf(this).domEvents.push(type);
    super.registerDomEvent(el, type, cb, opts);
  }
  addStatusBarItem(): HTMLElement { return document.createElement('div'); }
}

export class View extends Component {
  app: App;
  leaf: WorkspaceLeaf;
  containerEl: HTMLElement;
  contentEl: HTMLElement;
  icon = '';
  navigation = true;
  constructor(leaf: WorkspaceLeaf) {
    super();
    this.leaf = leaf;
    this.app = leaf.app;
    this.containerEl = document.createElement('div');
    this.containerEl.className = 'view-container';
    const header = document.createElement('div');
    header.className = 'view-header';
    this.contentEl = document.createElement('div');
    this.contentEl.className = 'view-content';
    this.containerEl.append(header, this.contentEl);
  }
  getViewType(): string { return ''; }
  getDisplayText(): string { return ''; }
  getIcon(): string { return this.icon; }
  async onOpen(): Promise<void> {}
  async onClose(): Promise<void> {}
  onResize(): void {}
  getState(): Record<string, unknown> { return {}; }
  async setState(): Promise<void> {}
}

export class ItemView extends View {
  addAction(): HTMLElement { return document.createElement('div'); }
}

export class FileView extends ItemView {
  file: TFile | null = null;
  allowNoFile = false;
  async loadFile(file: TFile): Promise<void> {
    if (this.file) await this.onUnloadFile(this.file);
    this.file = file;
    await this.onLoadFile(file);
  }
  async onLoadFile(_file: TFile): Promise<void> {}
  async onUnloadFile(_file: TFile): Promise<void> {}
}

export class TextFileView extends FileView {
  data = '';
  requestSave = (): void => void this.save();
  override async onLoadFile(file: TFile): Promise<void> {
    const data = await this.app.vault.read(file);
    this.data = data;
    this.setViewData(data, true);
  }
  override async onUnloadFile(_file: TFile): Promise<void> {
    await this.save();
    this.clear();
  }
  async save(): Promise<void> {
    if (!this.file) return;
    const data = this.getViewData();
    this.data = data;
    await this.app.vault.modify(this.file, data);
  }
  getViewData(): string { return this.data; }
  setViewData(_data: string, _clear: boolean): void {}
  clear(): void {}
}

export class Notice {
  static shown: string[] = [];
  noticeEl = document.createElement('div');
  constructor(message: string | DocumentFragment, _timeout?: number) {
    Notice.shown.push(typeof message === 'string' ? message : (message.textContent ?? ''));
  }
  setMessage(m: string): this { Notice.shown.push(m); return this; }
  hide(): void {}
}

export class Modal {
  app: App;
  containerEl = document.createElement('div');
  modalEl = document.createElement('div');
  titleEl = document.createElement('div');
  contentEl = document.createElement('div');
  constructor(app: App) {
    this.app = app;
    this.modalEl.className = 'modal';
    this.titleEl.className = 'modal-title';
    this.contentEl.className = 'modal-content';
    this.modalEl.append(this.titleEl, this.contentEl);
    this.containerEl.className = 'modal-container';
    this.containerEl.appendChild(this.modalEl);
  }
  open(): void { document.body.appendChild(this.containerEl); this.onOpen(); }
  close(): void { this.containerEl.remove(); this.onClose(); }
  onOpen(): void {}
  onClose(): void {}
  setTitle(t: string): this { this.titleEl.textContent = t; return this; }
}

export class PluginSettingTab {
  app: App;
  plugin: Plugin;
  containerEl = document.createElement('div');
  constructor(app: App, plugin: Plugin) {
    this.app = app;
    this.plugin = plugin;
    this.containerEl.className = 'vertical-tab-content';
  }
  display(): void {}
  hide(): void { this.containerEl.empty(); }
}

export class MenuItem {
  title = ''; icon = ''; handler: (() => unknown) | null = null;
  setTitle(t: string): this { this.title = t; return this; }
  setIcon(i: string): this { this.icon = i; return this; }
  onClick(cb: () => unknown): this { this.handler = cb; return this; }
  setSection(): this { return this; }
  setChecked(): this { return this; }
  setDisabled(): this { return this; }
}

export class Menu extends Events {
  items: MenuItem[] = [];
  addItem(cb: (i: MenuItem) => unknown): this { const i = new MenuItem(); cb(i); this.items.push(i); return this; }
  addSeparator(): this { return this; }
  showAtMouseEvent(): this { return this; }
  showAtPosition(): this { return this; }
  hide(): this { return this; }
  onHide(): void {}
}

export function setIcon(el: HTMLElement, id: string): void {
  el.empty();
  el.createSpan({ cls: ['svg-icon', `lucide-${id}`] });
}
export function setTooltip(el: HTMLElement, t: string): void { el.setAttribute('aria-label', t); }
export async function loadPdfJs(): Promise<never> { throw new Error('pdf.js is not available in tests'); }
export function debounce<A extends unknown[]>(fn: (...a: A) => unknown, ms = 0): (...a: A) => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  return (...a: A) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
export const Keymap = { isModEvent: (): boolean => false };
export const requestUrl = async (): Promise<never> => { throw new Error('network disabled in tests'); };

/** Convenience: a fresh app with the given saved plugin data. */
export function createApp(data?: unknown): App { return new App(data); }

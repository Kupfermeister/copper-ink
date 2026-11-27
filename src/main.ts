import { Notice, Plugin, TFolder, apiVersion } from 'obsidian';
import { INK_EXT, VIEW_TYPE_INK } from './core/constants.ts';
import type { Debug, Layout } from './core/types.ts';
import { mergeSettings } from './settings/migrate.ts';
import type { Settings } from './settings/types.ts';
import { SettingsTab } from './settings/ui/tab.ts';
import { createDebug } from './ui/debug/logger.ts';
import { VERSION_SEMVER, VERSION_TAG } from './version.ts';
import { InkView } from './views/inkView.ts';
import { createNote, platformInfo, saveDebugReport, targetFolder } from './views/notes.ts';
import type { PlatformInfo } from './views/notes.ts';

export { DEBUG_REPORT_PATH } from './views/notes.ts';
export type { PlatformInfo } from './views/notes.ts';

export default class CopperInkPlugin extends Plugin {
  override settings!: Settings;
  debug!: Debug;
  saveTimer = 0;

  override async onload(): Promise<void> {
    this.settings = mergeSettings(await this.loadData());
    this.debug = createDebug(this.settings.debug, () => ({
      plugin: this.manifest.version,
      obsidianApi: apiVersion,
      platform: JSON.stringify(this.platform()),
    }));
    this.registerDomEvent(window, 'error', (e) =>
      this.debug.error('Uncaught:', e.message, `${e.filename}:${e.lineno}`),
    );
    this.registerDomEvent(window, 'unhandledrejection', (e) =>
      this.debug.error('Unhandled rejection:', e.reason),
    );
    this.registerView(VIEW_TYPE_INK, (leaf) => new InkView(leaf, this));
    this.registerExtensions([INK_EXT], VIEW_TYPE_INK);
    this.addRibbonIcon('pencil', 'New handwritten note', () => void this.createNote('pages'));
    this.addCommand({
      id: 'new-note',
      name: 'New handwritten note',
      callback: () => void this.createNote('pages'),
    });
    this.addCommand({
      id: 'new-canvas',
      name: 'New handwritten canvas',
      callback: () => void this.createNote('canvas'),
    });
    this.addCommand({
      id: 'toggle-debug',
      name: 'Toggle debug mode',
      callback: () => {
        this.updateSettings({ debug: !this.settings.debug });
        new Notice(`Copper Ink debug mode ${this.settings.debug ? 'on' : 'off'}`);
      },
    });
    this.registerEvent(
      this.app.workspace.on('file-menu', (menu, file) => {
        if (file instanceof TFolder)
          menu.addItem((item) =>
            item
              .setTitle('New handwritten note')
              .setIcon('pencil')
              .onClick(() => void this.createNote('pages', file)),
          );
      }),
    );
    this.addSettingTab(new SettingsTab(this.app, this));
    console.log(`Copper Ink ${VERSION_TAG} (${VERSION_SEMVER}) loaded`);
    new Notice(`Copper Ink ${VERSION_TAG}`, 4000);
  }

  override onunload(): void {
    if (this.saveTimer) {
      window.clearTimeout(this.saveTimer);
      void this.saveData(this.settings);
    }
  }

  platform(): PlatformInfo {
    return platformInfo();
  }

  /** Applies a patch at once; persists it debounced (500 ms). */
  private settingsFns = new Set<(patch: Partial<Settings>) => void>();

  onSettingsChange(fn: (patch: Partial<Settings>) => void): () => void {
    this.settingsFns.add(fn);
    return () => this.settingsFns.delete(fn);
  }

  updateSettings(patch: Partial<Settings>): void {
    this.settings = { ...this.settings, ...patch };
    if ('debug' in patch) this.debug.setEnabled(this.settings.debug);
    for (const fn of [...this.settingsFns]) fn(patch);
    if (this.saveTimer) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = 0;
      void this.saveData(this.settings);
    }, 500);
  }

  saveDebugReport(text: string): Promise<string> {
    return saveDebugReport(this.app, text);
  }

  targetFolder(): Promise<TFolder> {
    return targetFolder(this.app, this.settings);
  }

  createNote(layout: Layout, folder?: TFolder): Promise<void> {
    return createNote(this.app, () => this.settings, this.debug, layout, folder);
  }
}

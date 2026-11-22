import { Notice, Platform, Plugin, TFile, TFolder, apiVersion, normalizePath } from 'obsidian';
import { INK_EXT, VIEW_TYPE_INK } from './core/constants.ts';
import { newDocData } from './core/doc.ts';
import type { Debug, Layout } from './core/types.ts';
import { mergeSettings } from './settings/migrate.ts';
import type { Settings } from './settings/types.ts';
import { SettingsTab } from './settings/ui/tab.ts';
import { encodeDoc } from './storage/encode.ts';
import { createDebug } from './ui/debug/logger.ts';
import { NewNoteModal } from './ui/newNoteModal.ts';
import { VERSION_SEMVER, VERSION_TAG } from './version.ts';
import { InkView } from './views/inkView.ts';

export const DEBUG_REPORT_PATH = 'Copper Ink debug report.md';

export interface PlatformInfo {
  isPhone: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isIOS: boolean;
  inObsidian: boolean;
}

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
        new Notice(`Copper Ink debug mode ${this.settings.debug ? 'on' : 'off'} (reopen the note)`);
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
    return {
      isPhone: Platform.isPhone,
      isTablet: Platform.isTablet,
      isDesktop: Platform.isDesktop,
      isIOS: Platform.isIosApp,
      inObsidian: true,
    };
  }

  /** Applies a patch at once; persists it debounced (500 ms). */
  updateSettings(patch: Partial<Settings>): void {
    this.settings = { ...this.settings, ...patch };
    if ('debug' in patch) this.debug.setEnabled(this.settings.debug);
    if (this.saveTimer) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = 0;
      void this.saveData(this.settings);
    }, 500);
  }

  async saveDebugReport(text: string): Promise<string> {
    const body = `\`\`\`text\n${text}\n\`\`\`\n`;
    const existing = this.app.vault.getAbstractFileByPath(DEBUG_REPORT_PATH);
    if (existing instanceof TFile) await this.app.vault.modify(existing, body);
    else await this.app.vault.create(DEBUG_REPORT_PATH, body);
    return DEBUG_REPORT_PATH;
  }

  /** The configured new-file folder (created if missing), else Obsidian's default. */
  async targetFolder(): Promise<TFolder> {
    const { vault, fileManager, workspace } = this.app;
    const configured = this.settings.newFileFolder.trim();
    if (configured) {
      const path = normalizePath(configured);
      const found = vault.getAbstractFileByPath(path);
      if (found instanceof TFolder) return found;
      if (!found) {
        await vault.createFolder(path);
        const created = vault.getAbstractFileByPath(path);
        if (created instanceof TFolder) return created;
      }
    }
    return fileManager.getNewFileParent(workspace.getActiveFile()?.path ?? '');
  }

  async createNote(layout: Layout, folder?: TFolder): Promise<void> {
    try {
      const parent = folder ?? (await this.targetFolder());
      const prefix = parent.isRoot() ? '' : `${parent.path}/`;
      const pathFor = (name: string): string => normalizePath(`${prefix}${name}.${INK_EXT}`);
      new NewNoteModal(
        this.app,
        (name) => !!this.app.vault.getAbstractFileByPath(pathFor(name)),
        (name) => {
          void (async () => {
            try {
              const file = await this.app.vault.create(
                pathFor(name),
                encodeDoc(newDocData(layout, this.settings.defaultPaper)),
              );
              await this.app.workspace.getLeaf(false).openFile(file);
            } catch (err) {
              this.debug.error('Creating note failed', err);
              new Notice('Copper Ink: could not create the note.');
            }
          })();
        },
      ).open();
    } catch (err) {
      this.debug.error('Creating note failed', err);
      new Notice('Copper Ink: could not create the note.');
    }
  }
}

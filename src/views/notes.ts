import { Notice, Platform, TFile, TFolder, normalizePath } from 'obsidian';
import type { App } from 'obsidian';
import { INK_EXT } from '../core/constants.ts';
import { newDocData } from '../core/doc.ts';
import type { Debug, Layout } from '../core/types.ts';
import type { Settings } from '../settings/types.ts';
import { encodeDoc } from '../storage/encode.ts';
import { NewNoteModal } from '../ui/newNoteModal.ts';

export const DEBUG_REPORT_PATH = 'Copper Ink debug report.md';

export interface PlatformInfo {
  isPhone: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isIOS: boolean;
  inObsidian: boolean;
}

export function platformInfo(): PlatformInfo {
  return {
    isPhone: Platform.isPhone,
    isTablet: Platform.isTablet,
    isDesktop: Platform.isDesktop,
    isIOS: Platform.isIosApp,
    inObsidian: true,
  };
}

/** Writes (or overwrites) the debug report note; returns its path. */
export async function saveDebugReport(app: App, text: string): Promise<string> {
  const body = `\`\`\`text\n${text}\n\`\`\`\n`;
  const existing = app.vault.getAbstractFileByPath(DEBUG_REPORT_PATH);
  if (existing instanceof TFile) await app.vault.modify(existing, body);
  else await app.vault.create(DEBUG_REPORT_PATH, body);
  return DEBUG_REPORT_PATH;
}

/** The configured new-file folder (created if missing), else Obsidian's default. */
export async function targetFolder(app: App, settings: Settings): Promise<TFolder> {
  const { vault, fileManager, workspace } = app;
  const configured = settings.newFileFolder.trim();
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

/** Asks for a name, creates the note and opens it. Settings are read live via the getter. */
export async function createNote(
  app: App,
  getSettings: () => Settings,
  debug: Debug,
  layout: Layout,
  folder?: TFolder,
): Promise<void> {
  try {
    const parent = folder ?? (await targetFolder(app, getSettings()));
    const prefix = parent.isRoot() ? '' : `${parent.path}/`;
    const pathFor = (name: string): string => normalizePath(`${prefix}${name}.${INK_EXT}`);
    new NewNoteModal(
      app,
      (name) => !!app.vault.getAbstractFileByPath(pathFor(name)),
      (name) => {
        void (async () => {
          try {
            const file = await app.vault.create(
              pathFor(name),
              encodeDoc(newDocData(layout, getSettings().defaultPaper)),
            );
            await app.workspace.getLeaf(false).openFile(file);
          } catch (err) {
            debug.error('Creating note failed', err);
            new Notice('Copper Ink: could not create the note.');
          }
        })();
      },
    ).open();
  } catch (err) {
    debug.error('Creating note failed', err);
    new Notice('Copper Ink: could not create the note.');
  }
}

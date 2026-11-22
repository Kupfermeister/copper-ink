import os from 'node:os';
import path from 'node:path';

export const PLUGIN_ID = 'copper-ink';
export const OLD_PLUGIN_ID = 'pencil-notes';
/** The Obbi vault's plugin folder (iCloud syncs it to the iPad). Never deploy anywhere else. */
export const VAULT_PLUGINS = path.join(os.homedir(), 'iCloudDrive', 'iCloud~md~obsidian', 'Obbi', '.obsidian', 'plugins');
export const DEPLOY_DIR = path.join(VAULT_PLUGINS, PLUGIN_ID);
export const OLD_DIR = path.join(VAULT_PLUGINS, OLD_PLUGIN_ID);
/** The only files ever copied into the vault. */
export const SHIP_FILES = ['main.js', 'styles.css', 'manifest.json'] as const;
export const DESCRIPTION = 'Handwritten notes for Apple Pencil: pages or canvas, pen, highlighter, eraser, undo/redo.';

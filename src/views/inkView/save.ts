import type { EditorApi } from '../editor.ts';

/** The parts of InkView the save scheduler reads and writes. */
export interface SaveHost {
  saveTimer: number;
  /** Date.now() of the first unsaved change; 0 = nothing pending. */
  dirtySince: number;
  readonly editor: EditorApi | null;
  save(): unknown;
}

/**
 * Debounced save that waits for a pause in drawing: while the pen moved in the last second the write is pushed back,
 * unless changes have waited over 30 s (and the pen is up) or over 60 s.
 */
export function scheduleSave(host: SaveHost, delay = 1200): void {
  if (!host.dirtySince) host.dirtySince = Date.now();
  if (host.saveTimer) return;
  host.saveTimer = window.setTimeout(() => {
    host.saveTimer = 0;
    const idle = host.editor?.idleFor() ?? Infinity;
    const waited = Date.now() - host.dirtySince;
    if (idle < 1000 && !(waited > 30000 && idle > 0) && waited < 60000) {
      scheduleSave(host, Math.max(150, 1000 - idle));
      return;
    }
    host.dirtySince = 0;
    host.save();
  }, delay);
}

export function cancelSave(host: SaveHost): void {
  window.clearTimeout(host.saveTimer);
  host.saveTimer = 0;
  host.dirtySince = 0;
}

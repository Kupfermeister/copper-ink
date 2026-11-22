import { HISTORY_LIMIT } from './constants.ts';
import { Emitter } from './emitter.ts';
import type { Command, InkDoc } from './types.ts';

/** Undo/redo stack over a document; the oldest commands are dropped beyond `limit`. */
export function createHistory(doc: InkDoc, limit: number = HISTORY_LIMIT) {
  const undoStack: Command[] = [];
  const redoStack: Command[] = [];
  const changes = new Emitter<void>();
  return {
    exec(cmd: Command): void {
      cmd.do(doc);
      undoStack.push(cmd);
      redoStack.length = 0;
      if (undoStack.length > limit) undoStack.splice(0, undoStack.length - limit);
      changes.emit();
    },
    undo(): Command | null {
      const cmd = undoStack[undoStack.length - 1];
      if (!cmd) return null;
      cmd.undo(doc);
      undoStack.pop();
      redoStack.push(cmd);
      changes.emit();
      return cmd;
    },
    redo(): Command | null {
      const cmd = redoStack[redoStack.length - 1];
      if (!cmd) return null;
      cmd.do(doc);
      redoStack.pop();
      undoStack.push(cmd);
      changes.emit();
      return cmd;
    },
    canUndo: (): boolean => undoStack.length > 0,
    canRedo: (): boolean => redoStack.length > 0,
    clear(): void {
      if (undoStack.length === 0 && redoStack.length === 0) return;
      undoStack.length = 0;
      redoStack.length = 0;
      changes.emit();
    },
    onChange: (fn: () => void): (() => void) => changes.on(fn),
  };
}

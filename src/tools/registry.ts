import { Emitter } from '../core/emitter.ts';
import type { Tool, ToolId } from './tool.ts';

export interface ToolRegistry {
  /** The first registered tool becomes active immediately. */
  register(tool: Tool): void;
  get(id: ToolId): Tool | undefined;
  list(): Tool[];
  active(): Tool;
  /** Unknown ids and the already-active tool are ignored. */
  setActive(id: ToolId): void;
  onChange(listener: (tool: Tool) => void): () => void;
}

export function createToolRegistry(): ToolRegistry {
  const tools: Tool[] = [];
  let current: Tool | null = null;
  const changed = new Emitter<Tool>();
  return {
    register(tool) {
      if (tools.some((t) => t.id === tool.id)) throw new Error(`Copper Ink: tool "${tool.id}" registered twice`);
      tools.push(tool);
      if (!current) {
        current = tool;
        tool.activate();
      }
    },
    get: (id) => tools.find((t) => t.id === id),
    list: () => tools.slice(),
    active() {
      if (!current) throw new Error('Copper Ink: no tools registered');
      return current;
    },
    setActive(id) {
      const next = tools.find((t) => t.id === id);
      if (!next || next === current) return;
      current?.deactivate();
      current = next;
      next.activate();
      changed.emit(next);
    },
    onChange: (listener) => changed.on(listener),
  };
}

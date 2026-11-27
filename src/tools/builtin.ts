// The one ordered list of built-in tools, and the per-tool tables the toolbar derives from it.
import type { BrushKind } from '../core/types.ts';
import { createEraserTool, ERASER_SPEC } from './eraser.ts';
import { createLassoTool, LASSO_SPEC } from './lasso.ts';
import { createObjectsTool } from './objects.ts';
import { createPenTool } from './pen.ts';
import { createSnipTool } from './snip.ts';
import type { Tool, ToolContext, ToolId, ToolSpec } from './tool.ts';

/** ToolContext plus what the objects tool (editor element) and the snip tool (toast) need. */
export interface BuiltinToolContext extends ToolContext {
  root: HTMLElement;
  toast: (text: string) => void;
}

interface PenSpec extends ToolSpec {
  brush: BrushKind;
}

export const PEN_SPECS: readonly PenSpec[] = [
  // The feather is gone: its chisel tip is one of the ballpoint's tips (settings v21). The glow pen is gone too: its
  // colors are glow colors of the ballpoint (settings v22).
  { id: 'pen', brush: 'pen', label: 'Ballpoint', icon: 'pen', sizeRange: [0.3, 20], defaultInk: true, shapeTool: true },
  { id: 'highlighter', brush: 'highlighter', label: 'Highlighter', icon: 'highlighter', sizeRange: [4, 40], shapeTool: true },
  { id: 'fill', brush: 'fill', label: 'Fill pen', icon: 'fill', sizeRange: [0.5, 8] },
];

export const OBJECTS_SPEC: ToolSpec = { id: 'objects', label: 'Text', icon: 'text' };
export const IMAGE_SPEC: ToolSpec = { id: 'image', label: 'Image', icon: 'image' };
export const SNIP_SPEC: ToolSpec = { id: 'snip', label: 'Screenshot', icon: 'scan' };

/** Registration order (the first one becomes active). */
export const TOOL_SPECS: readonly ToolSpec[] = [...PEN_SPECS, ERASER_SPEC, LASSO_SPEC, OBJECTS_SPEC, IMAGE_SPEC, SNIP_SPEC];

/** The lasso is a parameter so the caller can keep a typed handle on it. */
export function createDefaultTools(ctx: BuiltinToolContext, lasso: Tool = createLassoTool(ctx)): Tool[] {
  // Same creation order as the bundle's editor: pens, eraser, objects, snip.
  const tools: Tool[] = [...PEN_SPECS.map((s) => createPenTool(ctx, s.id, s.brush, s.label, s.icon)), createEraserTool(ctx), lasso];
  const objects = createObjectsTool(ctx, ctx.root);
  tools.push(objects, objects.imageTool, createSnipTool(ctx, ctx.toast));
  return tools;
}

/** [min, max] of each tool's size slider (pen, highlighter, fill, eraser). */
export const SIZE_RANGE: Partial<Record<ToolId, [number, number]>> = Object.fromEntries(
  TOOL_SPECS.flatMap((s) => (s.sizeRange ? [[s.id, s.sizeRange]] : [])),
);

/** Whose color presets a tool shows: the lasso recolors with the ballpoint's colors. */
export const colorSource = (id: ToolId): ToolId => (id === 'lasso' ? 'pen' : id);

/** Tools whose first color preset follows the theme's default ink. */
export const DEFAULT_INK_TOOLS: ReadonlySet<ToolId> = new Set(TOOL_SPECS.filter((s) => s.defaultInk).map((s) => s.id));

/** Tools offering the Ball / Chisel tip picker. */
export const SHAPE_TOOLS: ReadonlySet<ToolId> = new Set(TOOL_SPECS.filter((s) => s.shapeTool).map((s) => s.id));

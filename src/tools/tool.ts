// Tool contracts shared by every tool, the registry, the input router and the editor. Types only.
import type { Debug, InkDoc, Point } from '../core/types.ts';
import type { createHistory } from '../core/history.ts';
import type { createRenderer } from '../render/renderer.ts';
import type { createViewport } from '../render/viewport.ts';
import type { Settings, SettingsToolId, ToolSettings } from '../settings/types.ts';
import type { IconName } from './kit/icons.ts';

export type History = ReturnType<typeof createHistory>;
export type Renderer = ReturnType<typeof createRenderer>;
export type Viewport = ReturnType<typeof createViewport>;

/** World coords; p in [0,1] (0.5 when the device reports none); t = event timeStamp (ms, performance.now() base). */
export interface InputPoint {
  x: number;
  y: number;
  p: number;
  t: number;
}

export type PointerKind = 'pen' | 'mouse' | 'touch';

export interface PointerInfo {
  kind: PointerKind;
  pointerId: number;
  /** Pen eraser end / eraser button held, or right mouse button. */
  eraserButton: boolean;
}

export type ToolId = SettingsToolId;

export interface ToolUi {
  /** Toolbar shows color presets while this tool is active. */
  color: boolean;
  /** Toolbar shows size presets while this tool is active. */
  sizes: boolean;
}

export interface Tool {
  readonly id: ToolId;
  readonly label: string;
  readonly icon: IconName;
  readonly ui: ToolUi;
  activate(): void;
  deactivate(): void;
  /** Gesture start. pts: >= 1 points, oldest first. */
  down(pts: InputPoint[], info: PointerInfo): void;
  move(pts: InputPoint[], info: PointerInfo): void;
  /** pts may be empty. */
  up(pts: InputPoint[], info: PointerInfo): void;
  /** Finish work that outlives the pen (e.g. a stroke still gliding to its end) so the document is up to date. */
  flush?(): void;
  /** Abort the gesture leaving no trace (palm, gesture takeover, long-press takeover). Safe to call when idle. */
  cancel(): void;
  /** Tool that takes a finger gesture starting at this screen point, or null to let the router decide. */
  fingerCapture?(screenPt: Point): Tool | null;
  /** Close transient UI (menus, editors); true when something was dismissed. */
  dismiss?(): boolean | void;
}

/** Static description of a built-in tool; builtin.ts derives SIZE_RANGE / DEFAULT_INK_TOOLS / SHAPE_TOOLS from these. */
export interface ToolSpec {
  id: ToolId;
  label: string;
  icon: IconName;
  /** [min, max] of the size slider. */
  sizeRange?: [number, number];
  /** Member of DEFAULT_INK_TOOLS. */
  defaultInk?: boolean;
  /** Member of SHAPE_TOOLS (toolbar offers the Ball / Chisel tip picker). */
  shapeTool?: boolean;
}

/** What the editor hands every tool factory (same keys and order as the bundle's context literal). */
export interface ToolContext {
  doc: InkDoc;
  history: History;
  renderer: Renderer;
  vp: Viewport;
  settings: () => Settings;
  /** Current color/size of a tool: settings.tools[id], or { color: "#000000", size: 2 }. */
  toolSettings: (id: ToolId) => ToolSettings;
  debug: Debug;
}

// Settings types only (no runtime). Shapes follow DEFAULT_SETTINGS and the migrations in migrate.ts.

/* ---------- Notes section ---------- */

export type NoteLayout = 'pages' | 'canvas';
export type NotePaper = 'blank' | 'lined' | 'grid' | 'dots';
/** 'mobile' = only on iPad/iPhone. */
export type AutoOpenEditor = 'mobile' | 'always' | 'never';
/** 'left' / 'right': pages are shown turned 90° left / right, so they are wide; only the pages turn, never the UI. */
export type Orientation = 'portrait' | 'left' | 'right';

/** Remembered scroll/zoom (and preview page) of one note, keyed by vault path in `Settings.views`. */
export interface RememberedView {
  x: number;
  y: number;
  zoom: number;
  page: number;
}

export interface NotesSettings {
  defaultLayout: NoteLayout;
  defaultPaper: NotePaper;
  autoOpenEditor: AutoOpenEditor;
  /** At most the 60 most recently closed notes are kept. */
  views: Record<string, RememberedView>;
  /** Vault folder for new notes; '' = Obsidian's default location for new files. */
  newFileFolder: string;
  orientation: Orientation;
  /** Zooming out below this share of the fit-to-width zoom enters page mode. */
  pageModeAt: number;
  /** WINDOWED (experimental, v18): the editor sits inside its Obsidian tab instead of covering the whole window. */
  windowed: boolean;
  /** Page looks made in the paper sheet (Light and Dark are built in). */
  paperProfiles: PaperProfile[];
}

/** A page look the user made (page mode's paper sheet): same fields as the core PageTheme, plus a name. */
export interface PaperProfile {
  name: string;
  paper: string;
  /** CSS color of lines, grid and dots. */
  accent: string;
  /** The page-following first pen color. */
  ink: string;
  overlay: 'multiply' | 'add';
}

/* ---------- Input section ---------- */

/** 'auto' = fingers draw on phones only; on tablets/desktop fingers navigate and pen/mouse draw. */
export type FingerDrawing = 'auto' | 'on' | 'off';
/** What a finger tap does. 'eraser' / 'lasso' switch to that tool (and back on the next tap); 'eraserOnce' switches back after one stroke. */
export type GestureAction = 'undo' | 'redo' | 'eraser' | 'eraserOnce' | 'lasso' | 'none';

export interface Gestures {
  doubleTap: GestureAction;
  twoFinger: GestureAction;
  threeFinger: GestureAction;
  /** One-finger tap (v17). Waits for a possible second tap only when the double tap does something. */
  oneTap: GestureAction;
}

export interface InputSettings {
  fingerDrawing: FingerDrawing;
  gestures: Gestures;
  /** One-finger drags erase instead of scrolling (two fingers still scroll and zoom). */
  fingerEraser: boolean;
  /** Touches starting within this many ms after the pen lifts are treated as palm. */
  palmRejectionMs: number;
  /** Touches whose contact width/height exceeds this (CSS px) are palm. 0 = off. */
  palmSizePx: number;
  /** v17: after the Pencil lifts, a new lone touch is held anywhere on screen, not only near the Pencil. */
  palmAnywhere: boolean;
  /** v17: when the Pencil lands, a page drag a palm started just before is undone, however far it went. */
  palmUndoDrag: boolean;
  /** v17: once the Pencil has been used, only two fingers scroll (one finger still taps). */
  palmTwoFingerScroll: boolean;
  /** v20: one-finger drags draw a lasso loop, whatever tool is active. */
  fingerLasso: boolean;
}

/* ---------- Ink section ---------- */

/** Stroke knobs, in screen px at the zoom drawn at. */
export interface StrokeTuning {
  /** The live line gets a new point once the pen is this far from the last one. */
  minDistPx: number;
  /** The stored curve may differ from the drawn line by at most this much. */
  fitTolPx: number;
}

export type LassoMode = 'touch' | 'contain' | 'threshold';

export interface LassoSettings {
  mode: LassoMode;
  /** 'threshold' mode: share of a stroke that must be inside the loop. */
  threshold: number;
}

export interface InkSettings {
  stroke: StrokeTuning;
  /** Additive ink first darkens what is below it by this much, as if on subtly dark paper, so it shows on white. */
  additiveDark: number;
  lasso: LassoSettings;
}

/* ---------- Tools section ---------- */

export type BuiltinToolId = 'pen' | 'feather' | 'glow' | 'highlighter' | 'fill' | 'eraser' | 'lasso' | 'objects';
/** Built-in ids plus any id a saved data.json may carry (migrations loop Object.keys(tools/presets)). */
export type SettingsToolId = BuiltinToolId | (string & {});

export type EraseMode = 'object' | 'precise';
/** How a pen tip lays its color down: covering (solid), see-through like a marker (overlay), or glowing. */
export type InkType = 'normal' | 'overlay' | 'glow';

/** Pen tip geometry stored with a tool. Same shape as the core stroke Tip. */
export interface ToolTip {
  shape: 'round' | 'nib';
  /** Degrees. */
  angle: number;
  thin: number;
  follow: boolean;
  /** How the color goes down (absent = solid). */
  ink?: InkType;
  /** Glow tips: the core color (short "#rgb"); the palette color is the ring. */
  core?: string;
}

export interface ToolSettings {
  /** Paint string "#rrggbb[/normal|multiply|add|overlay]". */
  color: string;
  /** pens: width in doc units. eraser: radius in screen px. */
  size: number;
  tip?: ToolTip;
  /** Eraser: whole strokes, or cut exactly at the eraser edge. */
  eraseMode?: EraseMode;
  /** Eraser: erases highlighter ink only. */
  eraseMarkers?: boolean;
  /** Precise eraser: leftover pieces at most this long (screen px) are erased too. */
  eraseCrumbs?: number;
  /** Precise eraser: points per turn of the outline a fill gets round the eraser (higher = rounder). */
  eraseFillSteps?: number;
  /** The former glow pen's core color (v21); v22 folds the glow pen into the ballpoint's glow colors. */
  inner?: string;
}

/** A tip profile. Ball: a circle of `size`. Chisel (nib): a line `size` wide and `thin` thick, turned by `angle` degrees. */
export interface TipPreset {
  shape: 'round' | 'nib';
  size: number;
  thin: number;
  angle: number;
  /** Pen tips: how the color goes down (absent = solid). */
  ink?: InkType;
  /** Glow tips: the core color (short "#rgb"). */
  core?: string;
  /** Eraser tips only. */
  erase?: EraseMode;
  /** Eraser tips only: erase highlighter ink only. */
  markers?: boolean;
  /** Precise eraser tips: leftover pieces at most this long (screen px) are erased too. */
  crumbs?: number;
  /** Precise eraser tips: points per turn of a cut fill's new outline. */
  fillSteps?: number;
}

export interface ToolPresets {
  colors: string[];
  tips: TipPreset[];
}

export interface ToolsSettings {
  tools: Record<SettingsToolId, ToolSettings>;
  presets: Record<SettingsToolId, ToolPresets>;
}

/** What defaultToolbar() returns: a deep copy of the default tools and presets. */
export type ToolbarDefaults = ToolsSettings;

/* ---------- Debug section ---------- */

export type SoloLayer = 'all' | 'paper' | 'normal' | 'multiply' | 'add';

export interface DebugOptions {
  showPoints: boolean;
  showBBoxes: boolean;
  showTouches: boolean;
  /** Flash the screen areas redrawn each frame. */
  showDirty: boolean;
  /** Show only one layer. */
  soloLayer: SoloLayer;
}

export interface DebugSettings {
  debug: boolean;
  debugOptions: DebugOptions;
}

/* ---------- Whole settings ---------- */

export interface Settings extends NotesSettings, InputSettings, InkSettings, ToolsSettings, DebugSettings {
  /** Bumped when stored settings need migrating (current: 23). */
  settingsVersion: number;
}

/**
 * Keys and values older data.json files may still carry; the migrations rewrite or delete them.
 * Only for typing migrate.ts, never part of Settings.
 */
export interface LegacySettingsFields {
  /** Removed in v10. */
  prediction?: unknown;
  predictionMs?: unknown;
  streamline?: unknown;
  /** v11 maps 'right' to 'left'. */
  orientation?: Orientation | 'right';
  /** v15 maps 'mobile' to 'always'. */
  autoOpenEditor?: AutoOpenEditor;
}

/** Removed from `gestures` in v11. */
export interface LegacyGestures {
  oneFinger?: unknown;
}

/** Removed from each preset in v4. */
export interface LegacyToolPresets {
  sizes?: unknown;
}

/** v4 maps eraser eraseMode 'parts' to 'precise'. */
export type LegacyEraseMode = EraseMode | 'parts';

/** Removed from `debugOptions` in v10. */
export type LegacyDebugOptionKey =
  | 'showPrediction'
  | 'renderMode'
  | 'desynchronized'
  | 'fullRedraw'
  | 'showStroke'
  | 'panCacheMs';

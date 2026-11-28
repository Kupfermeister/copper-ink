// THE default settings. One literal on purpose: deepMerge(structuredClone(DEFAULT_SETTINGS), data)
// fixes the key order of the saved data.json, and the v4 migration loops Object.keys(presets).
// Keep this key order; tests/parity.settings.test.ts compares it against the original bundle (plus the v17 keys).
import type { Settings, ToolbarDefaults } from './types.ts';
import { NOTES_DEFAULTS } from './sections/notes.ts';
import {
  DEFAULT_FINGER_DRAWING,
  DEFAULT_GESTURES,
  DEFAULT_FINGER_ERASER,
  DEFAULT_PALM_REJECTION_MS,
  DEFAULT_PALM_SIZE_PX,
  DEFAULT_PALM_ANYWHERE,
  DEFAULT_PALM_UNDO_DRAG,
  DEFAULT_PALM_TWO_FINGER_SCROLL,
  DEFAULT_FINGER_LASSO,
} from './sections/input.ts';
import { DEFAULT_STROKE, DEFAULT_ADDITIVE_DARK, DEFAULT_LASSO } from './sections/ink.ts';
import { DEFAULT_TOOLS, DEFAULT_PRESETS } from './sections/tools.ts';
import { DEFAULT_DEBUG, DEFAULT_DEBUG_OPTIONS } from './sections/debug.ts';

export const DEFAULT_SETTINGS: Settings = {
  defaultLayout: NOTES_DEFAULTS.defaultLayout,
  defaultPaper: NOTES_DEFAULTS.defaultPaper,
  fingerDrawing: DEFAULT_FINGER_DRAWING,
  autoOpenEditor: NOTES_DEFAULTS.autoOpenEditor,
  views: {},
  newFileFolder: NOTES_DEFAULTS.newFileFolder,
  gestures: { ...DEFAULT_GESTURES },
  fingerEraser: DEFAULT_FINGER_ERASER,
  orientation: NOTES_DEFAULTS.orientation,
  stroke: { ...DEFAULT_STROKE },
  additiveDark: DEFAULT_ADDITIVE_DARK,
  pageModeAt: NOTES_DEFAULTS.pageModeAt,
  lasso: { ...DEFAULT_LASSO },
  palmRejectionMs: DEFAULT_PALM_REJECTION_MS,
  palmSizePx: DEFAULT_PALM_SIZE_PX,
  tools: DEFAULT_TOOLS,
  presets: DEFAULT_PRESETS,
  debug: DEFAULT_DEBUG,
  settingsVersion: 25,
  debugOptions: { ...DEFAULT_DEBUG_OPTIONS },
  // v17 keys, appended after the v0.6.0 ones so their order stays.
  palmAnywhere: DEFAULT_PALM_ANYWHERE,
  palmUndoDrag: DEFAULT_PALM_UNDO_DRAG,
  palmTwoFingerScroll: DEFAULT_PALM_TWO_FINGER_SCROLL,
  // WINDOWED (experimental, v18)
  windowed: NOTES_DEFAULTS.windowed,
  fingerLasso: DEFAULT_FINGER_LASSO,
  // v23: page looks of the paper sheet.
  paperProfiles: [],
};

/** A deep copy of the default tools and presets. */
export function defaultToolbar(): ToolbarDefaults {
  return structuredClone({ tools: DEFAULT_SETTINGS.tools, presets: DEFAULT_SETTINGS.presets });
}

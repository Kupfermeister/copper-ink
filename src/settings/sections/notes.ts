import type { Layout, PaperStyle, ViewState } from '../../core/types.ts';
import type { SettingsSection } from './index.ts';

export type AutoOpenEditor = 'mobile' | 'always' | 'never';
/** 'left' / 'right': pages are shown turned 90° left / right, so they are wide; only the pages turn, never the UI. */
export type Orientation = 'portrait' | 'left' | 'right';

/** Per-file view remembered when the editor closes (InkView.rememberView keeps the last 60). */
export interface SavedView extends ViewState {
  page: number;
}

export interface NotesSettings {
  defaultLayout: Layout;
  defaultPaper: PaperStyle;
  autoOpenEditor: AutoOpenEditor;
  /** Keyed by vault path. */
  views: Record<string, SavedView>;
  /** Vault folder for new notes; '' = Obsidian's default location for new files. */
  newFileFolder: string;
  orientation: Orientation;
  /** Zooming out below this share of the fit-to-width zoom enters page mode. */
  pageModeAt: number;
  /** WINDOWED (experimental, v18): the editor sits inside its Obsidian tab instead of covering the whole window. */
  windowed: boolean;
}

export const NOTES_DEFAULTS: NotesSettings = {
  defaultLayout: 'pages',
  defaultPaper: 'blank',
  autoOpenEditor: 'always',
  views: {},
  newFileFolder: '',
  orientation: 'portrait',
  pageModeAt: 0.35,
  windowed: false,
};

// Declarative settings-tab rows; `desc` is only set when the bundle calls setDesc.
// Tab order of the rows (bundle SettingsTab.display): orientation, views and pageModeAt have no row.
export const notesSection: SettingsSection<keyof NotesSettings> = {
  id: 'notes',
  heading: 'Notes',
  fields: [
    {
      kind: 'dropdown',
      key: 'defaultLayout',
      name: 'Default layout',
      options: { pages: 'Pages', canvas: 'Canvas' },
    },
    {
      kind: 'dropdown',
      key: 'defaultPaper',
      name: 'Default paper',
      options: { blank: 'Blank', lined: 'Lined', grid: 'Grid', dots: 'Dots' },
    },
    {
      kind: 'text',
      key: 'newFileFolder',
      name: 'Folder for new notes',
      desc: 'Empty = Obsidian default location.',
      placeholder: 'Handwritten',
    },
    {
      kind: 'dropdown',
      key: 'autoOpenEditor',
      name: 'Open in writing mode',
      options: { mobile: 'On iPad/iPhone', always: 'Always', never: 'Never (tap Edit)' },
    },
    // WINDOWED (experimental, v18)
    {
      kind: 'toggle',
      key: 'windowed',
      name: 'Write inside the tab (experimental)',
      desc: 'The editor stays in its Obsidian tab, with the sidebars and other tabs around it. Off: full screen.',
    },
  ],
};

/**
 * Settings section "Debug": the debug-mode flag and the debug panel's overlay options.
 * Owns the default values of its keys and the declarative fields the settings tab renders.
 * The debugOptions are toggled from the debug panel, not the settings tab.
 */
import type { SettingsSection } from './index.ts';

/** Which layer the renderer shows alone ('all' = every layer). */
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

export const DEFAULT_DEBUG = false;

export const DEFAULT_DEBUG_OPTIONS: DebugOptions = {
  showPoints: false,
  showBBoxes: false,
  showTouches: false,
  showDirty: false,
  soloLayer: 'all',
};

export const debugSection: SettingsSection<keyof DebugSettings> = {
  id: 'debug',
  heading: 'Debug',
  fields: [
    {
      kind: 'toggle',
      key: 'debug',
      name: 'Debug mode',
      desc: 'Shows the debug panel in the editor. Same switch as Options → Debug panel; closing the panel turns it off.',
    },
  ],
};

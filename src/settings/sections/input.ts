/**
 * Settings section "Input": how fingers, pen and palm are told apart.
 * Owns the default values of its keys and the declarative fields the settings tab renders.
 */
import type { SettingsSection } from './index.ts';

/** What a finger tap does. 'eraser' / 'lasso' switch to that tool (and back on the next tap); 'eraserOnce' switches back after one stroke. */
export type GestureAction = 'undo' | 'redo' | 'eraser' | 'eraserOnce' | 'lasso' | 'none';

/** 'auto' = fingers draw on phones only; on tablets/desktop fingers navigate and pen/mouse draw. */
export type FingerDrawing = 'auto' | 'on' | 'off';

export interface GestureSettings {
  doubleTap: GestureAction;
  twoFinger: GestureAction;
  threeFinger: GestureAction;
}

export interface InputSettings {
  fingerDrawing: FingerDrawing;
  /** Finger tap actions. */
  gestures: GestureSettings;
  /** One-finger drags erase instead of scrolling (two fingers still scroll and zoom). */
  fingerEraser: boolean;
  /** Touches starting within this many ms after the pen lifts near it are treated as palm. */
  palmRejectionMs: number;
  /** Touches whose contact size exceeds this (CSS px) are palm. 0 = automatic. */
  palmSizePx: number;
}

export const DEFAULT_FINGER_DRAWING: FingerDrawing = 'auto';
export const DEFAULT_GESTURES: GestureSettings = { doubleTap: 'eraserOnce', twoFinger: 'undo', threeFinger: 'redo' };
export const DEFAULT_FINGER_ERASER = false;
export const DEFAULT_PALM_REJECTION_MS = 400;
export const DEFAULT_PALM_SIZE_PX = 0;

/** In the bundle's tab order: heading, finger dropdown, palm time slider, palm size slider. */
export const inputSection: SettingsSection<keyof InputSettings> = {
  id: 'input',
  heading: 'Input',
  fields: [
    {
      kind: 'dropdown',
      key: 'fingerDrawing',
      name: 'Draw with finger',
      desc: 'Auto = on iPhone only. On iPad, fingers scroll/zoom and the Pencil writes.',
      options: { auto: 'Auto', on: 'On', off: 'Off' },
    },
    {
      kind: 'slider',
      key: 'palmRejectionMs',
      name: 'Palm rejection time',
      desc: 'Ignore a touch near where the Pencil lifted, this long (ms) after. Pinch is never blocked.',
      min: 0,
      max: 1e3,
      step: 25,
    },
    {
      kind: 'slider',
      key: 'palmSizePx',
      name: 'Palm size',
      desc: 'Ignore touches larger than this (px). 0 = automatic (64 px, only when the device reports contact size), 120 = off. Check the debug panel for your values.',
      min: 0,
      max: 120,
      step: 2,
    },
  ],
};

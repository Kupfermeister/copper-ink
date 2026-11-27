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
  oneTap: GestureAction;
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
  palmAnywhere: boolean;
  palmUndoDrag: boolean;
  palmTwoFingerScroll: boolean;
  fingerLasso: boolean;
}

export const DEFAULT_FINGER_DRAWING: FingerDrawing = 'auto';
export const DEFAULT_GESTURES: GestureSettings = {
  doubleTap: 'eraserOnce',
  twoFinger: 'undo',
  threeFinger: 'redo',
  oneTap: 'none',
};
export const DEFAULT_FINGER_ERASER = false;
export const DEFAULT_PALM_REJECTION_MS = 400;
export const DEFAULT_PALM_SIZE_PX = 0;
export const DEFAULT_PALM_ANYWHERE = true;
export const DEFAULT_PALM_UNDO_DRAG = true;
export const DEFAULT_PALM_TWO_FINGER_SCROLL = false;
export const DEFAULT_FINGER_LASSO = false;

/** Heading, finger dropdown, palm time slider, then the three palm switches. Palm size is automatic (debug panel). */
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
      kind: 'toggle',
      key: 'palmAnywhere',
      name: 'Block touches anywhere after writing',
      desc: 'For the palm rejection time after the Pencil lifts, a single new touch anywhere waits instead of moving the page. Off: only near the Pencil.',
    },
    {
      kind: 'toggle',
      key: 'palmUndoDrag',
      name: 'Undo palm drags',
      desc: 'When the Pencil lands, a page drag that started just before (a resting palm) is undone, however far it went.',
    },
    {
      kind: 'toggle',
      key: 'palmTwoFingerScroll',
      name: 'Scroll with two fingers only',
      desc: 'Once the Pencil has been used, one finger never moves the page (it still taps). The strongest palm rejection.',
    },
  ],
};

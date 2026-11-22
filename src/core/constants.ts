export const ZOOM_LIMITS = {
  pages: { min: 0.03, max: 12 },
  canvas: { min: 0.05, max: 16 },
};

export const HISTORY_LIMIT = 200;

/* Gestures: times in ms, distances in screen px. */
export const TAP_MAX_MS = 300;
export const TAP_MAX_MOVE = 12;
/** All fingers of a multi-finger tap must land within this window. */
export const TAP_FINGER_SPREAD_MS = 150;
export const LONG_PRESS_MS = 450;
export const LONG_PRESS_MOVE = 4;
/** Finger-drawing mode: a 2nd finger within this window turns the started stroke into a gesture. */
export const FINGER_STROKE_GRACE_MS = 200;
/** One finger must travel this far before it pans. */
export const PAN_SLOP = 10;
/** Two fingers: the pinch / drag threshold. */
export const PINCH_SLOP = 6;
export const PINCH_SCALE_SLOP = 0.04;
export const PINCH_MIN_RADIUS = 8;
/** Pan release speed (px/ms) above which inertia kicks in. */
export const INERTIA_MIN_SPEED = 0.25;
export const INERTIA_DECAY = 0.998;
export const VELOCITY_WINDOW_MS = 80;

export const VIEW_TYPE_INK = 'copper-ink-view';
export const INK_EXT = 'ink';

/* Palm rejection (screen px / ms). */
/** Touches that start this close to the bottom window edge are system gestures. */
export const EDGE_BOTTOM = 24;
export const PEN_HOVER_MS = 120;
/** A pen that hovers or has just written makes touches within this distance palms. */
export const PALM_RADIUS = 150;
export const PALM_AFTER_RADIUS = 250;
/** Contact diameter (CSS px) above which a touch is a palm when the setting is 0 (automatic). */
export const PALM_AUTO_PX = 64;
export const QUICK_GESTURE_MS = 350;
export const QUICK_GESTURE_MOVE = 40;

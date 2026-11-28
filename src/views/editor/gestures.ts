// Finger gesture actions of the editor: tool toggling, the "erase one stroke" mode, double / 2- and 3-finger taps.
import type { Point } from '../../core/types.ts';
import type { GestureAction, Settings } from '../../settings/types.ts';
import type { ToolRegistry } from '../../tools/registry.ts';
import type { ToolId } from '../../tools/tool.ts';
import type { Toolbar } from '../../ui/toolbar/toolbar.ts';
import type { UndoFx } from '../../ui/undoFx.ts';

/** A second tap this soon and this close (screen px) makes a double tap. */
export const DOUBLE_TAP_MS = 250;
export const DOUBLE_TAP_DIST = 60;

/** true: the next stroke erases, then the previous tool returns; 'erasing': that stroke is under way. */
export type EraserOnce = boolean | 'erasing';

export interface GestureState {
  /** Tool to go back to when a toggled tool is toggled again. */
  previous: ToolId;
  eraserOnce: EraserOnce;
  lastTap: { at: Point; t: number } | null;
}

export interface GestureDeps {
  registry: ToolRegistry;
  settings: () => Settings;
  /** Getters: both are built after the gesture functions. */
  toolbar: () => Toolbar;
  fx: () => UndoFx;
  undo: (at?: Point[] | null, double?: boolean) => void;
  redo: (at?: Point[] | null, double?: boolean) => void;
}

export interface Gestures {
  readonly state: GestureState;
  /** Switches to `id`, or back to the previous tool when `id` is already active; returns the tool now active. */
  toggleTool(id: ToolId): ToolId;
  run(action: GestureAction, at: Point[], double?: boolean): void;
  /** A one-finger tap on the page (not consumed by links, page mode or the objects tool). */
  singleTap(at: Point): void;
  /** A tap a tool also wants: runs the double tap when this is the second tap (true), else only remembers it. */
  tapFirst(at: Point): boolean;
}

export function createGestures(deps: GestureDeps): Gestures {
  const { registry } = deps;
  const state: GestureState = { previous: 'pen', eraserOnce: false, lastTap: null };

  function toggleTool(id: ToolId): ToolId {
    const cur = registry.active().id;
    const next = cur === id ? state.previous : id;
    if (cur !== id) state.previous = cur;
    registry.setActive(next);
    deps.toolbar().react(next);
    return next;
  }

  const effect = (id: ToolId, at: Point[], double: boolean, label?: string): void => {
    const tool = registry.get(id);
    if (tool) deps.fx().tap(at, { tone: 'tool', label: label ?? tool.label, ic: tool.icon, double });
  };

  function run(action: GestureAction, at: Point[], double = false): void {
    if (action === 'undo') deps.undo(at, double);
    else if (action === 'redo') deps.redo(at, double);
    else if (action === 'eraser' || action === 'lasso') effect(toggleTool(action), at, double);
    else if (action === 'eraserOnce') {
      if (registry.active().id === 'eraser') effect(toggleTool('eraser'), at, double);
      else {
        toggleTool('eraser');
        state.eraserOnce = true;
        effect('eraser', at, double, 'Eraser, 1 stroke');
      }
    }
  }

  let oneTapTimer = 0;
  function singleTap(at: Point): void {
    const g = deps.settings().gestures;
    const oneTap = g.oneTap ?? 'none';
    const now = performance.now();
    const last = state.lastTap;
    if (last && now - last.t <= DOUBLE_TAP_MS && Math.hypot(at.x - last.at.x, at.y - last.at.y) <= DOUBLE_TAP_DIST) {
      state.lastTap = null;
      window.clearTimeout(oneTapTimer);
      oneTapTimer = 0;
      run(g.doubleTap, [at], true);
      return;
    }
    state.lastTap = { at, t: now };
    if (oneTap === 'none') return;
    // Without a double tap action the one tap fires at once; otherwise it waits to see whether a second tap comes.
    if (g.doubleTap === 'none') {
      state.lastTap = null;
      run(oneTap, [at]);
      return;
    }
    window.clearTimeout(oneTapTimer);
    oneTapTimer = window.setTimeout(() => {
      oneTapTimer = 0;
      if (state.lastTap && state.lastTap.t === now) {
        state.lastTap = null;
        run(oneTap, [at]);
      }
    }, DOUBLE_TAP_MS);
  }

  function tapFirst(at: Point): boolean {
    const g = deps.settings().gestures;
    const now = performance.now();
    const last = state.lastTap;
    if (
      g.doubleTap !== 'none' &&
      last &&
      now - last.t <= DOUBLE_TAP_MS &&
      Math.hypot(at.x - last.at.x, at.y - last.at.y) <= DOUBLE_TAP_DIST
    ) {
      state.lastTap = null;
      window.clearTimeout(oneTapTimer);
      oneTapTimer = 0;
      run(g.doubleTap, [at], true);
      return true;
    }
    state.lastTap = { at, t: now };
    return false;
  }

  return { state, toggleTool, run, singleTap, tapFirst };
}

export interface PointerTracker {
  /** Pointers down on the page, with the time of their last event. */
  readonly pointers: Map<number, { t: number; touch: boolean }>;
  readonly lastActivity: number;
  destroy(): void;
}

const TRACKED = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture'] as const;

/** Pointer activity on the page (for idleFor) and the end of an "erase one stroke" gesture. */
export function createPointerTracker(surface: HTMLElement, gestures: Gestures, settings: () => Settings): PointerTracker {
  const pointers = new Map<number, { t: number; touch: boolean }>();
  const gs = gestures.state;
  let lastActivity = 0;
  const track = (e: PointerEvent): void => {
    const now = performance.now();
    const touch = e.pointerType === 'touch';
    if (e.type === 'pointerdown') {
      if (!touch) for (const [id, p] of pointers) if (!p.touch && id !== e.pointerId) pointers.delete(id);
      pointers.set(e.pointerId, { t: now, touch });
    } else if (e.type === 'pointermove') {
      if (e.buttons === 0) {
        pointers.delete(e.pointerId);
        return;
      }
      const p = pointers.get(e.pointerId);
      if (p) p.t = now;
    } else pointers.delete(e.pointerId);
    lastActivity = now;
    if (gs.eraserOnce && (!touch || settings().fingerEraser)) {
      if (e.type === 'pointerdown') gs.eraserOnce = 'erasing';
      else if (gs.eraserOnce === 'erasing' && (e.type === 'pointerup' || e.type === 'pointercancel')) {
        gs.eraserOnce = false;
        gestures.toggleTool('eraser');
      }
    }
  };
  for (const type of TRACKED) surface.addEventListener(type, track, { passive: true });
  return {
    pointers,
    get lastActivity() {
      return lastActivity;
    },
    destroy() {
      for (const type of TRACKED) surface.removeEventListener(type, track);
    },
  };
}

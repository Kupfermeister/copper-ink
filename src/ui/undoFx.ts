import type { InkDoc, Point, Rect } from '../core/types.ts';
import { pageRect } from '../core/layout.ts';
import { icon } from '../tools/kit/icons.ts';
import type { IconName } from '../tools/kit/icons.ts';
import type { History, Viewport } from '../tools/tool.ts';

/** What a tap effect looks like: its color and how it says what happened. */
export interface TapEffect {
  tone: 'undo' | 'redo' | 'tool';
  label: string;
  ic?: IconName;
  /** False: the action had nothing to do (dimmer). */
  ok?: boolean;
  /** Double tap: a second ripple follows the first. */
  double?: boolean;
}

/**
 * What finger taps and page changes look like. A tap ripples out of each fingertip and a small label says what it did.
 * Undo / redo also run the history step and make the toolbar react. Pages that were just added light up; pages that
 * went away sink. Everything lives in `layer`, the same (possibly turned) space as the page.
 */
export interface UndoFx {
  /** Runs history.undo() / history.redo(); `at` = where the fingers touched, if a tap did it. */
  run(kind: 'undo' | 'redo', at?: Point[] | null, double?: boolean): void;
  tap(at: Point[], effect: TapEffect): void;
  /** A short message, placed in `root` (stays upright). */
  toast(text: string): void;
  /** Lights up a page (world rect) that was just added. */
  flashPage(r: Rect): void;
  destroy(): void;
}

export interface UndoFxDeps {
  layer: HTMLElement;
  /** Where toasts go (stays upright). */
  root: HTMLElement;
  doc: InkDoc;
  history: History;
  vp: Viewport;
  /** The toolbar's reaction; ok = false when there was nothing to undo / redo. */
  react: (kind: 'undo' | 'redo', ok: boolean) => void;
}

export const LIFE_MS = 1100;

export function createUndoFx(deps: UndoFxDeps): UndoFx {
  const { layer, root, doc, history, vp } = deps;
  const transient = new Set<HTMLElement>();

  function add(el: HTMLElement, into: HTMLElement = layer, life = LIFE_MS): void {
    into.append(el);
    transient.add(el);
    const done = (): void => {
      el.remove();
      transient.delete(el);
    };
    window.setTimeout(done, life);
  }

  function pageFx(cls: string, world: Rect): void {
    const r = vp.viewRect(world);
    const el = document.createElement('div');
    el.className = `pn-fx-page ${cls}`;
    el.style.cssText = `left:${(r.x - vp.x) * vp.zoom}px;top:${(r.y - vp.y) * vp.zoom}px;width:${r.w * vp.zoom}px;height:${r.h * vp.zoom}px;`;
    add(el);
  }

  function ripple(p: Point, e: TapEffect, delay: number): void {
    const el = document.createElement('div');
    el.className = `pn-fx-tap pn-fx-${e.tone}${e.ok === false ? ' is-dim' : ''}`;
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
    el.style.setProperty('--delay', `${delay}ms`);
    el.append(document.createElement('i'), document.createElement('b'));
    add(el);
  }

  function tap(at: Point[], e: TapEffect): void {
    if (at.length === 0) return;
    let sumX = 0;
    let top = Infinity;
    for (const p of at) {
      ripple(p, e, 0);
      if (e.double) ripple(p, e, 130);
      sumX += p.x;
      top = Math.min(top, p.y);
    }
    const badge = document.createElement('div');
    badge.className = `pn-fx-badge pn-fx-${e.tone}${e.ok === false ? ' is-dim' : ''}`;
    if (e.ic) badge.append(icon(e.ic, 15));
    badge.append(document.createTextNode(e.label));
    badge.style.left = `${Math.max(70, Math.min(vp.width - 70, sumX / at.length))}px`;
    badge.style.top = `${Math.max(64, top - 58)}px`;
    add(badge);
  }

  return {
    run(kind, at, double) {
      const before = new Map<string, Rect | null>();
      doc.data.pages.forEach((p, i) => before.set(p.id, pageRect(doc, i)));
      const cmd = kind === 'undo' ? history.undo() : history.redo();
      deps.react(kind, cmd !== null);
      if (at) {
        tap(at, {
          tone: kind,
          label: cmd ? (kind === 'undo' ? 'Undo' : 'Redo') : `Nothing to ${kind}`,
          ic: kind,
          ok: cmd !== null,
          double,
        });
      }
      if (!cmd) return;
      for (const [id, rect] of before) if (rect && !doc.getPage(id)) pageFx('is-gone', rect);
      doc.data.pages.forEach((p, i) => {
        const rect = pageRect(doc, i);
        if (rect && !before.has(p.id)) pageFx('is-new', rect);
      });
    },
    tap,
    toast(text) {
      const el = document.createElement('div');
      el.className = 'pn-fx-toast';
      el.textContent = text;
      add(el, root, 2600);
    },
    flashPage: (r) => pageFx('is-new', r),
    destroy() {
      for (const el of transient) el.remove();
      transient.clear();
    },
  };
}

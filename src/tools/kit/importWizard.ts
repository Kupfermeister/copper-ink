import type { QuadPt } from '../../core/imageMath.ts';
import { estimateSkew, warp, type ImportRecipe } from '../../render/imageOps.ts';
import { applyLevel, buildCropTools, dragCorner, drawCrop, nearestCorner } from './importWizard/cropStep.ts';
import { buildPlaceTools, drawPlace, panPlace, pinchMove } from './importWizard/placeStep.ts';

/** Margin (CSS px) around the fitted image so corner knobs stay grabbable. */
export const HANDLE = 44;
export const MIN_SCALE = 0.1;
export const MAX_SCALE = 8;

export interface WizardResult {
  recipe: ImportRecipe;
  /** Apply the recipe to the remaining PDF pages without asking again. */
  forAll: boolean;
}

export interface WizardOptions {
  /** Detect skew up front and start from the levelled crop. */
  level?: boolean;
}

/** Placement of a w×h box fitted into the canvas: top-left offset and CSS px per unit. */
export interface FitBox {
  x: number;
  y: number;
  k: number;
}

/** Mutable state shared by the wizard and its step helpers. */
export interface WizardState {
  src: HTMLCanvasElement;
  W: number;
  H: number;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tools: HTMLDivElement;
  recipe: ImportRecipe;
  /** 0 = crop, 1 = place. */
  step: number;
  /** Quarter turns applied to the source in the crop view. */
  turns: number;
  /** Detected skew in degrees (0 when none). */
  skew: number;
  /** The straightened crop, built when entering step 1. */
  warped: HTMLCanvasElement | null;
  syncScale: () => void;
  fit: (w: number, h: number) => FitBox;
  draw: () => void;
}

/**
 * Two steps over the whole screen: drag the document's corners (frames and straightens it), then turn, scale and
 * move it on the page. W, H: the page as it appears on screen. Resolves to null when cancelled.
 */
export function runImportWizard(
  root: HTMLElement,
  src: HTMLCanvasElement,
  W: number,
  H: number,
  title: string,
  many: boolean,
  cropOnly = false,
  startQuad?: QuadPt[],
  opts: WizardOptions = {},
): { result: Promise<WizardResult | null>; cancel: () => void } {
  const wrap = document.createElement('div');
  wrap.className = 'pn-import';
  const head = document.createElement('div');
  head.className = 'pn-import-head';
  const cancelB = document.createElement('button');
  const titleEl = document.createElement('div');
  titleEl.className = 'pn-import-title';
  const backB = document.createElement('button');
  const nextB = document.createElement('button');
  nextB.className = 'is-primary';
  const allB = document.createElement('button');
  for (const b of [cancelB, backB, nextB, allB]) b.type = 'button';
  cancelB.textContent = 'Cancel';
  backB.textContent = 'Back';
  allB.textContent = 'Use for all pages';
  head.append(cancelB, titleEl, backB, allB, nextB);
  const canvas = document.createElement('canvas');
  canvas.className = 'pn-import-canvas';
  const tools = document.createElement('div');
  tools.className = 'pn-import-tools';
  wrap.append(head, canvas, tools);
  root.append(wrap);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;

  const st: WizardState = {
    src,
    W,
    H,
    canvas,
    ctx,
    tools,
    recipe: {
      quad: startQuad
        ? startQuad.map((p) => ({ ...p }))
        : [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 1 },
            { x: 0, y: 1 },
          ],
      scale: 1,
      turn: 0,
      dx: 0,
      dy: 0,
    },
    step: 0,
    turns: 0,
    skew: 0,
    warped: null,
    syncScale: () => {},
    fit: (w, h) => {
      const cw = canvas.clientWidth;
      const ch = canvas.clientHeight;
      const k = Math.min((cw - 2 * HANDLE) / w, (ch - 2 * HANDLE) / h);
      return { x: (cw - w * k) / 2, y: (ch - h * k) / 2, k };
    },
    draw: () => draw(),
  };
  const r = st.recipe;

  if (opts.level && !startQuad) {
    try {
      st.skew = estimateSkew(src);
    } catch {
      st.skew = 0;
    }
    if (st.skew !== 0) applyLevel(st);
  }

  let resolve: (v: WizardResult | null) => void = () => {};
  const result = new Promise<WizardResult | null>((res) => {
    resolve = res;
  });
  const finish = (v: WizardResult | null): void => {
    wrap.remove();
    if (st.warped) st.warped.width = st.warped.height = 0;
    resolve(v);
  };

  function draw(): void {
    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    if (canvas.width !== Math.round(cw * dpr)) canvas.width = Math.round(cw * dpr);
    if (canvas.height !== Math.round(ch * dpr)) canvas.height = Math.round(ch * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    if (st.step === 0) drawCrop(st);
    else if (st.warped) drawPlace(st, st.warped);
  }

  function showStep(): void {
    titleEl.textContent = [
      `${title}: drag the corners onto the document`,
      'Place it on the page: drag to move, pinch to scale',
    ][st.step];
    backB.hidden = st.step === 0;
    nextB.textContent = cropOnly ? 'Add' : st.step === 1 ? 'Import' : 'Next';
    allB.hidden = !(many && st.step === 1);
    tools.replaceChildren();
    if (st.step === 0) buildCropTools(st);
    if (st.step === 1 && st.warped) buildPlaceTools(st, st.warped);
    draw();
  }

  const pointers = new Map<number, QuadPt>();
  let dragIdx: number | null = null;
  let last: QuadPt = { x: 0, y: 0 };
  const localPt = (e: PointerEvent): QuadPt => {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* capture is best effort */
    }
    const pt = localPt(e);
    last = pt;
    dragIdx = null;
    pointers.set(e.pointerId, pt);
    if (st.step === 1) {
      dragIdx = 0;
      return;
    }
    dragIdx = nearestCorner(st, pt);
  });
  canvas.addEventListener('pointermove', (e) => {
    const pt = localPt(e);
    if (st.step === 1 && pointers.has(e.pointerId) && pointers.size === 2) {
      pinchMove(st, pointers, e.pointerId, pt);
      return;
    }
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, pt);
    if (!(st.step === 1 && pointers.size > 2) && dragIdx !== null) {
      if (st.step === 0) dragCorner(st, dragIdx, pt, last);
      else panPlace(st, pt, last);
      last = pt;
      draw();
    }
  });
  const release = (e: PointerEvent): void => {
    pointers.delete(e.pointerId);
    dragIdx = null;
    if (st.step === 1 && pointers.size === 1) {
      last = [...pointers.values()][0];
      dragIdx = 0;
    }
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  cancelB.addEventListener('click', () => finish(null));
  backB.addEventListener('click', () => {
    st.step--;
    showStep();
  });
  const done = (forAll: boolean): void => finish({ recipe: r, forAll });
  allB.addEventListener('click', () => done(true));
  nextB.addEventListener('click', () => {
    if (st.step === 1 || cropOnly) {
      done(false);
      return;
    }
    if (st.warped) st.warped.width = st.warped.height = 0;
    st.warped = warp(src, r.quad);
    st.step++;
    showStep();
  });
  showStep();
  return { result, cancel: () => finish(null) };
}

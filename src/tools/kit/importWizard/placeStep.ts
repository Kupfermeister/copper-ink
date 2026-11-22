import { fillRatio, type QuadPt } from '../../../core/imageMath.ts';
import { stepScale } from '../../../core/scaleSteps.ts';
import { place } from '../../../render/imageOps.ts';
import { MAX_SCALE, MIN_SCALE, type WizardState } from '../importWizard.ts';

/** The page (white) with the straightened image placed on it. */
export function drawPlace(st: WizardState, warped: HTMLCanvasElement): void {
  const v = st.ctx;
  const b = st.fit(st.W, st.H);
  v.save();
  v.translate(b.x, b.y);
  v.scale(b.k, b.k);
  v.fillStyle = '#fff';
  v.fillRect(0, 0, st.W, st.H);
  v.beginPath();
  v.rect(0, 0, st.W, st.H);
  v.clip();
  place(v, warped, st.recipe, st.W, st.H);
  v.restore();
}

/** − / percentage / + stepper; also becomes the wizard's scale label sync. */
function scaleControl(
  st: WizardState,
  min: number,
  max: number,
  get: () => number,
  set: (v: number) => void,
): { sync: () => void } {
  const label = document.createElement('span');
  label.className = 'pn-import-scale';
  const sync = (): void => {
    label.textContent = `${Math.round(get() * 100)}%`;
  };
  const stepBtn = (text: string, dir: number): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = text;
    btn.addEventListener('click', () => {
      set(Math.max(min, Math.min(max, stepScale(get(), dir))));
      sync();
      st.draw();
    });
    return btn;
  };
  st.tools.append(stepBtn('−', -1), label, stepBtn('+', 1));
  sync();
  st.syncScale = sync;
  return { sync };
}

export function buildPlaceTools(st: WizardState, warped: HTMLCanvasElement): void {
  const r = st.recipe;
  const scale = scaleControl(
    st,
    MIN_SCALE,
    MAX_SCALE,
    () => r.scale,
    (v) => {
      r.scale = v;
    },
  );
  const add = (label: string, act: () => void): void => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.addEventListener('click', () => {
      act();
      scale.sync();
      st.draw();
    });
    st.tools.append(btn);
  };
  add('Turn 90\xB0', () => {
    r.turn = (r.turn + 90) % 360;
    r.dx = r.dy = 0;
  });
  add('Fit (white edges)', () => {
    r.scale = 1;
    r.dx = r.dy = 0;
  });
  add('Fill (cut off)', () => {
    r.scale = fillRatio(warped, r, st.W, st.H);
    r.dx = r.dy = 0;
  });
}

/** Two-finger pinch/pan: `pointers` holds both fingers before the move of `id` to `pt`. */
export function pinchMove(st: WizardState, pointers: Map<number, QuadPt>, id: number, pt: QuadPt): void {
  const r = st.recipe;
  const [a0, b0] = [...pointers.values()];
  const d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y);
  const mid0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 };
  pointers.set(id, pt);
  const [a1, b1] = [...pointers.values()];
  const d1 = Math.hypot(a1.x - b1.x, a1.y - b1.y);
  const b = st.fit(st.W, st.H);
  if (d0 > 0) {
    const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, (r.scale * d1) / d0));
    const ratio = next / r.scale;
    r.scale = next;
    r.dx *= ratio;
    r.dy *= ratio;
  }
  r.dx += ((a1.x + b1.x) / 2 - mid0.x) / b.k;
  r.dy += ((a1.y + b1.y) / 2 - mid0.y) / b.k;
  st.syncScale();
  st.draw();
}

/** One-finger drag of the placed image. */
export function panPlace(st: WizardState, pt: QuadPt, last: QuadPt): void {
  const b = st.fit(st.W, st.H);
  st.recipe.dx += (pt.x - last.x) / b.k;
  st.recipe.dy += (pt.y - last.y) / b.k;
}

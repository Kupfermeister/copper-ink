import { levelQuad, type QuadPt } from '../../../core/imageMath.ts';
import type { WizardState } from '../importWizard.ts';

/** The full-image quad, rotated to match the current quarter turns. */
export function wholeQuad(st: WizardState): QuadPt[] {
  const q: QuadPt[] = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  for (let i = 0; i < st.turns; i++) q.unshift(q.pop() as QuadPt);
  return q;
}

/** Sets the quad to the largest crop that levels the detected skew. */
export function applyLevel(st: WizardState): void {
  const q = levelQuad(st.src.width, st.src.height, st.skew);
  for (let i = 0; i < st.turns; i++) q.unshift(q.pop() as QuadPt);
  st.recipe.quad = q;
}

/** Source (0..1) to rotated-view (0..1) coordinates. */
export function toView(st: WizardState, p: QuadPt): QuadPt {
  let r = p;
  for (let i = 0; i < st.turns; i++) r = { x: 1 - r.y, y: r.x };
  return r;
}

/** Rotated-view (0..1) to source (0..1) coordinates. */
export function fromView(st: WizardState, p: QuadPt): QuadPt {
  let r = p;
  for (let i = 0; i < st.turns; i++) r = { x: r.y, y: 1 - r.x };
  return r;
}

export const viewW = (st: WizardState): number => (st.turns % 2 ? st.src.height : st.src.width);
export const viewH = (st: WizardState): number => (st.turns % 2 ? st.src.width : st.src.height);

/** Quad corners in canvas CSS pixels. */
export function cropCorners(st: WizardState): QuadPt[] {
  const b = st.fit(viewW(st), viewH(st));
  return st.recipe.quad
    .map((p) => toView(st, p))
    .map((p) => ({ x: b.x + p.x * viewW(st) * b.k, y: b.y + p.y * viewH(st) * b.k }));
}

export function drawCrop(st: WizardState): void {
  const v = st.ctx;
  const src = st.src;
  const b = st.fit(viewW(st), viewH(st));
  v.save();
  v.translate(b.x + (viewW(st) * b.k) / 2, b.y + (viewH(st) * b.k) / 2);
  v.rotate((st.turns * Math.PI) / 2);
  v.drawImage(src, (-src.width * b.k) / 2, (-src.height * b.k) / 2, src.width * b.k, src.height * b.k);
  v.restore();
  const pts = cropCorners(st);
  v.beginPath();
  pts.forEach((p, i) => (i ? v.lineTo(p.x, p.y) : v.moveTo(p.x, p.y)));
  v.closePath();
  v.lineWidth = 2;
  v.strokeStyle = '#3b82f6';
  v.stroke();
  const knob = (p: QuadPt, r: number): void => {
    v.beginPath();
    v.arc(p.x, p.y, r, 0, Math.PI * 2);
    v.fillStyle = 'rgba(59,130,246,0.35)';
    v.fill();
    v.lineWidth = 2.5;
    v.strokeStyle = '#fff';
    v.stroke();
  };
  pts.forEach((p) => knob(p, 11));
}

export function buildCropTools(st: WizardState): void {
  const add = (label: string, act: () => void): void => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.addEventListener('click', () => {
      act();
      st.draw();
    });
    st.tools.append(btn);
  };
  add('Rotate 90\xB0', () => {
    st.turns = (st.turns + 1) % 4;
    st.recipe.quad.unshift(st.recipe.quad.pop() as QuadPt);
  });
  if (st.skew !== 0) add(`Level (${st.skew > 0 ? '+' : ''}${st.skew.toFixed(1)}\xB0)`, () => applyLevel(st));
  add('Whole image', () => {
    st.recipe.quad = wholeQuad(st);
  });
}

/** Index of the corner closest to `pt` (canvas CSS pixels). */
export function nearestCorner(st: WizardState, pt: QuadPt): number | null {
  let best = 1 / 0;
  let idx: number | null = null;
  cropCorners(st).forEach((c, i) => {
    const d = Math.hypot(c.x - pt.x, c.y - pt.y);
    if (d < best) {
      best = d;
      idx = i;
    }
  });
  return idx;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** Moves corner `idx` by the pointer delta from `last` to `pt`. */
export function dragCorner(st: WizardState, idx: number, pt: QuadPt, last: QuadPt): void {
  const b = st.fit(viewW(st), viewH(st));
  const cur = toView(st, st.recipe.quad[idx]);
  const ddx = (pt.x - last.x) / (viewW(st) * b.k);
  const ddy = (pt.y - last.y) / (viewH(st) * b.k);
  st.recipe.quad[idx] = fromView(st, { x: clamp01(cur.x + ddx), y: clamp01(cur.y + ddy) });
}

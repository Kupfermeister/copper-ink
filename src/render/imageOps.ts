import { squareToQuad, type QuadPt } from '../core/imageMath.ts';

/** What the import wizard decided; can be applied to more sources (the remaining pages of a PDF). */
export interface ImportRecipe {
  /** Corners of the document in the source, 0..1: top-left, top-right, bottom-right, bottom-left. */
  quad: QuadPt[];
  /** Placement on the page: scale over fit, turn in degrees, centre offset in page units. */
  scale: number;
  turn: number;
  dx: number;
  dy: number;
}

/** The placement part of a recipe. */
export type Placement = Pick<ImportRecipe, 'scale' | 'turn' | 'dx' | 'dy'>;

/**
 * Estimates the skew (degrees, within ±12.5) of text/lines in `src` by maximising the projection-profile
 * energy of dark pixels. `quarterTurns` pre-rotates the sample points. Returns 0 when unsure or nearly level.
 */
export function estimateSkew(src: CanvasImageSource & { width: number; height: number }, quarterTurns = 0): number {
  const k = Math.min(1, 420 / Math.max(src.width, src.height));
  const w = Math.max(8, Math.round(src.width * k));
  const h = Math.max(8, Math.round(src.height * k));
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 0;
  ctx.drawImage(src, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  cv.width = cv.height = 0;
  const lum = new Float32Array(w * h);
  let mean = 0;
  for (let i = 0; i < w * h; i++) {
    lum[i] = px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11;
    mean += lum[i];
  }
  mean /= w * h;
  const dark = mean * 0.72;
  const xs: number[] = [];
  const ys: number[] = [];
  const step = Math.max(1, Math.floor((w * h) / 4e4));
  for (let i = 0; i < w * h; i += step) {
    if (lum[i] >= dark) continue;
    const x = i % w;
    const y = (i - x) / w;
    if (x < w * 0.04 || x > w * 0.96 || y < h * 0.04 || y > h * 0.96) continue;
    let rx = x - w / 2;
    let ry = y - h / 2;
    for (let t = 0; t < ((quarterTurns % 4) + 4) % 4; t++) [rx, ry] = [-ry, rx];
    xs.push(rx);
    ys.push(ry);
  }
  if (xs.length < 200) return 0;
  const diag = Math.hypot(w, h);
  const bins = new Float32Array(Math.round(diag) + 2);
  const energy = (deg: number): number => {
    const a = (deg * Math.PI) / 180;
    const sin = Math.sin(a);
    const cos = Math.cos(a);
    bins.fill(0);
    for (let i = 0; i < xs.length; i++) bins[Math.round(-xs[i] * sin + ys[i] * cos + diag / 2)]++;
    let e = 0;
    for (let i = 0; i < bins.length; i++) e += bins[i] * bins[i];
    return e;
  };
  let best = 0;
  let bestE = energy(0);
  for (let d = -12; d <= 12; d += 0.5) {
    const e = energy(d);
    if (e > bestE) {
      bestE = e;
      best = d;
    }
  }
  const coarse = best;
  for (let d = coarse - 0.5; d <= coarse + 0.5; d += 0.1) {
    const e = energy(d);
    if (e > bestE) {
      bestE = e;
      best = d;
    }
  }
  return Math.abs(best) < 0.4 ? 0 : best;
}

export const MAX_WARP = 3200;

/** Straightens the quad (0..1) of `src` into a rectangle (perspective correction, bilinear sampling). */
export function warp(src: HTMLCanvasElement, quad: QuadPt[]): HTMLCanvasElement {
  const q = quad.map((p) => ({ x: p.x * src.width, y: p.y * src.height }));
  const dist = (a: QuadPt, b: QuadPt): number => Math.hypot(a.x - b.x, a.y - b.y);
  let w = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2;
  let h = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
  const k = Math.min(1, MAX_WARP / Math.max(w, h));
  w = Math.max(1, Math.round(w * k));
  h = Math.max(1, Math.round(h * k));
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d') as CanvasRenderingContext2D;
  const srcData = (src.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, src.width, src.height);
  const outData = octx.createImageData(w, h);
  const [a, b, c, d, e, f, g, hh] = squareToQuad(q);
  const sp = srcData.data;
  const op = outData.data;
  const sw = src.width;
  const sh = src.height;
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const den = g * u + hh * v + 1;
      const fx = (a * u + b * v + c) / den - 0.5;
      const fy = (d * u + e * v + f) / den - 0.5;
      const ix = Math.max(0, Math.min(sw - 2, Math.floor(fx)));
      const iy = Math.max(0, Math.min(sh - 2, Math.floor(fy)));
      const tx = Math.max(0, Math.min(1, fx - ix));
      const ty = Math.max(0, Math.min(1, fy - iy));
      const si = (iy * sw + ix) * 4;
      const oi = (y * w + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const top = sp[si + ch] + (sp[si + 4 + ch] - sp[si + ch]) * tx;
        const bot = sp[si + sw * 4 + ch] + (sp[si + sw * 4 + 4 + ch] - sp[si + sw * 4 + ch]) * tx;
        op[oi + ch] = top + (bot - top) * ty;
      }
      op[oi + 3] = 255;
    }
  }
  octx.putImageData(outData, 0, 0);
  return out;
}

/** Draws `img` fitted into a W×H page, then turned, scaled and offset by the placement. */
export function place(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  r: Placement,
  W: number,
  H: number,
): void {
  const iw = img.width;
  const ih = img.height;
  const fit = Math.min(W / iw, H / ih);
  ctx.save();
  ctx.translate(W / 2 + r.dx, H / 2 + r.dy);
  ctx.rotate((r.turn * Math.PI) / 180);
  ctx.scale(fit * r.scale, fit * r.scale);
  ctx.drawImage(img, -iw / 2, -ih / 2, iw, ih);
  ctx.restore();
}

/** Renders the final page (white background) at `res` pixels per page unit. */
export function composePage(
  src: HTMLCanvasElement,
  r: ImportRecipe,
  W: number,
  H: number,
  res: number,
): HTMLCanvasElement {
  const img = warp(src, r.quad);
  const out = document.createElement('canvas');
  out.width = Math.round(W * res);
  out.height = Math.round(H * res);
  const ctx = out.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.scale(res, res);
  place(ctx, img, r, W, H);
  img.width = img.height = 0;
  return out;
}

/**
 * Makes a photographed page look scanned: divides out the uneven lighting (a heavily blurred copy is the paper's
 * brightness at each spot), so the paper turns white and the ink dark, colors kept. In place.
 */
export function enhanceDocument(c: HTMLCanvasElement): void {
  const W = c.width;
  const H = c.height;
  if (W < 8 || H < 8) return;
  // Paper brightness: shrink a lot (averaging the ink away), then blow back up smoothly.
  const small = document.createElement('canvas');
  small.width = Math.max(2, Math.round(W / 32));
  small.height = Math.max(2, Math.round(H / 32));
  const sctx = small.getContext('2d') as CanvasRenderingContext2D;
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(c, 0, 0, small.width, small.height);
  const bg = document.createElement('canvas');
  bg.width = W;
  bg.height = H;
  const bctx = bg.getContext('2d') as CanvasRenderingContext2D;
  bctx.imageSmoothingEnabled = true;
  bctx.imageSmoothingQuality = 'high';
  bctx.drawImage(small, 0, 0, W, H);
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const img = ctx.getImageData(0, 0, W, H);
  const b = bctx.getImageData(0, 0, W, H).data;
  const p = img.data;
  // A lookup per (pixel / paper) ratio: slightly lifted so paper clips to white, then a curve that deepens ink.
  const curve = new Uint8ClampedArray(1025);
  for (let i = 0; i <= 1024; i++) {
    const n = Math.min(1, (i / 512) * 1.1);
    curve[i] = Math.round(255 * n ** 1.8);
  }
  for (let i = 0; i < p.length; i += 4)
    for (let ch = 0; ch < 3; ch++) {
      const r = Math.min(1024, Math.round((p[i + ch] / Math.max(24, b[i + ch])) * 512));
      p[i + ch] = curve[r];
    }
  ctx.putImageData(img, 0, 0);
  small.width = small.height = bg.width = bg.height = 0;
}

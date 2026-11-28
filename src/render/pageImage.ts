import type { Page } from '../core/types.ts';

/** An imported scan or PDF page: one page-sized JPEG under the ink, kept in the page's data. */
export interface StoredImage {
  /** data:image/jpeg;base64,... */
  data: string;
  w: number;
  h: number;
}

export type Drawable = HTMLImageElement | HTMLCanvasElement;

export function storedImage(p: Page): StoredImage | null {
  const im = p.extra.image as StoredImage | undefined;
  return im && typeof im.data === 'string' && im.data.startsWith('data:image/jpeg;base64,') ? im : null;
}

/** Decoded images, least recently used first. A 100-page scan must not keep 100 decoded bitmaps in memory (iOS kills the app). */
export const loadedImages = new Map<string, HTMLImageElement>();
export const LOADED_BUDGET = 96 * 1024 * 1024;
/** Small stand-ins for pages seen from far away: kept for good (a few hundred KB each). */
export const thumbs = new Map<string, HTMLCanvasElement>();
export const THUMB_SIDE = 360;
/** A page shown narrower than this (CSS px) is drawn from its thumbnail. */
export const THUMB_BELOW = 380;

export const imageBytes = (el: HTMLImageElement): number => el.naturalWidth * el.naturalHeight * 4;

export function evict(keep: string): void {
  let total = 0;
  for (const el of loadedImages.values()) total += el.complete ? imageBytes(el) : 0;
  for (const [k, el] of loadedImages) {
    if (total <= LOADED_BUDGET) break;
    if (k !== keep) {
      loadedImages.delete(k);
      total -= el.complete ? imageBytes(el) : 0;
    }
  }
}

export function makeThumb(el: HTMLImageElement, data: string): void {
  if (thumbs.has(data) || !(el.naturalWidth > 0)) return;
  const k = Math.min(1, THUMB_SIDE / Math.max(el.naturalWidth, el.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(el.naturalWidth * k));
  c.height = Math.max(1, Math.round(el.naturalHeight * k));
  c.getContext('2d')?.drawImage(el, 0, 0, c.width, c.height);
  thumbs.set(data, c);
}

/**
 * A data URL as a decoded image if ready; otherwise starts loading it and calls `onLoad` when it is.
 * `screenWidth`: how wide it is shown (CSS px); far-away pages come as thumbnails and their full image is let go again.
 */
export function dataImage(data: string, onLoad?: () => void, screenWidth = Infinity): Drawable | null {
  const thumb = thumbs.get(data);
  if (thumb && screenWidth < THUMB_BELOW) return thumb;
  let el = loadedImages.get(data);
  if (el) {
    // Most recently used goes last.
    loadedImages.delete(data);
    loadedImages.set(data, el);
  } else {
    el = new Image();
    el.src = data;
    loadedImages.set(data, el);
  }
  if (el.complete && el.naturalWidth > 0) {
    makeThumb(el, data);
    evict(data);
    return screenWidth < THUMB_BELOW ? (thumbs.get(data) ?? el) : el;
  }
  if (onLoad) el.addEventListener('load', onLoad, { once: true });
  return null;
}

/**
 * How a photographed page is shown (page.extra.imageFilter): as taken, black and white, or as a black and white
 * negative (light writing on dark, for dark mode). The stored picture never changes.
 */
export type ImageFilter = 'normal' | 'bw' | 'neg';
export const IMAGE_FILTERS: readonly ImageFilter[] = ['normal', 'bw', 'neg'];

export function imageFilterOf(p: Page): ImageFilter {
  const f = p.extra.imageFilter;
  return f === 'bw' || f === 'neg' ? f : 'normal';
}

/** Filtered copies per source picture; the full-size ones are few and freed oldest first (iOS canvas memory). */
const filtered = new WeakMap<Drawable, Partial<Record<ImageFilter, HTMLCanvasElement>>>();
const bigFiltered: { src: Drawable; f: ImageFilter; c: HTMLCanvasElement }[] = [];
export const BIG_FILTERED_MAX = 4;

/** Grayscale with a little more contrast (paper goes white, writing dark); `neg` turns it around. */
export function filterPixels(px: Uint8ClampedArray, f: ImageFilter): void {
  if (f === 'normal') return;
  for (let i = 0; i < px.length; i += 4) {
    const l = 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2];
    let v = (l - 128) * 1.3 + 140;
    v = v < 0 ? 0 : v > 255 ? 255 : v;
    if (f === 'neg') v = 255 - v;
    px[i] = px[i + 1] = px[i + 2] = v;
  }
}

export function filterDrawable(src: Drawable, f: ImageFilter): Drawable {
  if (f === 'normal') return src;
  let byF = filtered.get(src);
  const hit = byF?.[f];
  if (hit) return hit;
  const w = src instanceof HTMLImageElement ? src.naturalWidth : src.width;
  const h = src instanceof HTMLImageElement ? src.naturalHeight : src.height;
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return src;
  ctx.drawImage(src, 0, 0);
  const data = ctx.getImageData(0, 0, c.width, c.height);
  filterPixels(data.data, f);
  ctx.putImageData(data, 0, 0);
  if (!byF) filtered.set(src, (byF = {}));
  byF[f] = c;
  if (src instanceof HTMLImageElement) {
    bigFiltered.push({ src, f, c });
    while (bigFiltered.length > BIG_FILTERED_MAX) {
      const old = bigFiltered.shift();
      if (!old) break;
      const m = filtered.get(old.src);
      if (m) delete m[old.f];
      old.c.width = old.c.height = 0;
    }
  }
  return c;
}

/** The decoded image if ready (filtered as the page says); otherwise starts loading it and calls `onLoad` when it is. */
export function pageImage(p: Page, onLoad?: () => void, screenWidth = Infinity): Drawable | null {
  const im = storedImage(p);
  const d = im ? dataImage(im.data, onLoad, screenWidth) : null;
  return d ? filterDrawable(d, imageFilterOf(p)) : null;
}

/** Pages whose picture is filtered get a copy with the filtered picture baked in (the PDF embeds the JPEG as is). */
export async function bakeFilters(pages: readonly Page[]): Promise<Page[]> {
  const out: Page[] = [];
  for (const p of pages) {
    const im = storedImage(p);
    const f = imageFilterOf(p);
    if (!im || f === 'normal') {
      out.push(p);
      continue;
    }
    await pageImageReady(p);
    const src = dataImage(im.data);
    const c = src ? filterDrawable(src, f) : null;
    if (!(c instanceof HTMLCanvasElement)) {
      out.push(p);
      continue;
    }
    out.push({ ...p, extra: { ...p.extra, image: { ...im, data: c.toDataURL('image/jpeg', 0.9) } } });
  }
  return out;
}

/** Waits until a page's image and its image objects can be drawn (exports always want the full image). */
export function pageImageReady(p: Page): Promise<void> {
  const objects = (p.extra.objects as readonly { data?: string }[] | undefined) ?? [];
  const list = [storedImage(p)?.data, ...objects.map((o) => o.data)].filter((d): d is string => !!d);
  return Promise.all(
    list.map(
      (d) =>
        new Promise<void>((resolve) => {
          if (dataImage(d, resolve)) resolve();
        }),
    ),
  ).then(() => {});
}

export function jpegBytes(data: string): Uint8Array {
  const bin = atob(data.slice(data.indexOf(',') + 1));
  const jpeg = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) jpeg[i] = bin.charCodeAt(i);
  return jpeg;
}

export function pageImageData(p: Page): { jpeg: Uint8Array; w: number; h: number } | null {
  const im = storedImage(p);
  return im ? { jpeg: jpegBytes(im.data), w: im.w, h: im.h } : null;
}

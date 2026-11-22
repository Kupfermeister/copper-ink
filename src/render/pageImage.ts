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
export const LOADED_BUDGET = 150 * 1024 * 1024;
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

/** The decoded image if ready; otherwise starts loading it and calls `onLoad` when it is. */
export function pageImage(p: Page, onLoad?: () => void, screenWidth = Infinity): Drawable | null {
  const im = storedImage(p);
  return im ? dataImage(im.data, onLoad, screenWidth) : null;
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

import { contentSize, fontOf, objectsHidden, objectsOf, type PageObject } from '../core/objects.ts';
import type { Page } from '../core/types.ts';
import { turnsRight } from '../core/layout.ts';
import { dataImage } from './pageImage.ts';
import { layoutText } from './textLayout.ts';

/** Color of [[wiki link]] text. */
export const LINK_COLOR = '#2563eb';

/**
 * Sprites: each text and image is drawn once into a small canvas at a power-of-two scale and then only blitted, so
 * redraws (panning, the eraser's animation over a picture) cost a drawImage instead of decoding, scaling or laying out
 * text again. Old ones go oldest first beyond SPRITE_BUDGET (their canvases are freed: iOS caps canvas memory).
 */
interface Sprite {
  c: HTMLCanvasElement;
  /** Device px per page unit it was drawn at. */
  s: number;
  pad: number;
  bytes: number;
  /** Paper it was laid out on (snapped text follows the page lines). */
  paper: string;
}
const sprites = new WeakMap<PageObject, Sprite>();
const spriteList: Sprite[] = [];
export const SPRITE_BUDGET = 32 * 1024 * 1024;
export const SPRITE_MAX_SIDE = 2048;
let spriteBytes = 0;

function touchSprite(sp: Sprite): void {
  const i = spriteList.indexOf(sp);
  if (i >= 0 && i !== spriteList.length - 1) {
    spriteList.splice(i, 1);
    spriteList.push(sp);
  }
}

function addSprite(o: PageObject, sp: Sprite): void {
  const old = sprites.get(o);
  if (old) dropSprite(old);
  sprites.set(o, sp);
  spriteList.push(sp);
  spriteBytes += sp.bytes;
  while (spriteBytes > SPRITE_BUDGET && spriteList.length > 1) {
    const first = spriteList[0];
    if (first === sp) break;
    dropSprite(first);
  }
}

function dropSprite(sp: Sprite): void {
  const i = spriteList.indexOf(sp);
  if (i >= 0) spriteList.splice(i, 1);
  spriteBytes -= sp.bytes;
  sp.c.width = sp.c.height = 0;
}

/** Frees every sprite (the editor closed). */
export function freeSprites(): void {
  for (const sp of spriteList.slice()) dropSprite(sp);
}

/** The scale a sprite of this object is drawn at: the next power of two above `scale`, within SPRITE_MAX_SIDE. */
function spriteScale(o: PageObject, scale: number): number {
  const box = contentSize(o);
  let sc = 2 ** Math.ceil(Math.log2(Math.max(scale, 1e-3)));
  sc = Math.min(sc, SPRITE_MAX_SIDE / Math.max(1, box.w, box.h));
  // A picture is never drawn sharper than it is.
  if (o.type === 'image') sc = Math.min(sc, Math.max(o.px / Math.max(1, box.w), 0.05));
  return sc;
}

/** Draws the object into a fresh sprite; null while its picture is still loading. */
function makeSprite(o: PageObject, page: Page, W: number, H: number, sc: number, onLoad?: () => void): Sprite | null {
  const box = contentSize(o);
  const pad = o.type === 'text' ? o.size : 0;
  let im: CanvasImageSource | null = null;
  if (o.type === 'image') {
    im = dataImage(o.data, onLoad, box.w * sc);
    if (!im) return null;
  }
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil((box.w + 2 * pad) * sc));
  c.height = Math.max(1, Math.ceil((box.h + 2 * pad) * sc));
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(sc, 0, 0, sc, pad * sc, pad * sc);
  if (im) {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(im, 0, 0, box.w, box.h);
  } else if (o.type === 'text') drawText(ctx, o, page, W, H);
  return { c, s: sc, pad, bytes: c.width * c.height * 4, paper: page.paper };
}

function drawText(ctx: CanvasRenderingContext2D, o: PageObject & { type: 'text' }, page: Page, W: number, H: number): void {
  const t = layoutText(o, page, W, H);
  ctx.textBaseline = 'alphabetic';
  t.lines.forEach((line, i) => {
    const base = t.baselines[i];
    for (const seg of line) {
      ctx.font = fontOf(o, 1, seg);
      ctx.fillStyle = seg.link ? LINK_COLOR : o.color;
      ctx.fillText(seg.text, seg.x, base);
      if (o.underline || seg.u || seg.link) ctx.fillRect(seg.x, base + o.size * 0.12, seg.w, Math.max(0.6, o.size * 0.06));
    }
  });
}

/**
 * Draws one object; ctx is in page coords. `scale` = device px per page unit: on screen (finite) it comes from a
 * sprite; for exports (Infinity) it is drawn directly at full quality.
 */
export function drawObject(
  ctx: CanvasRenderingContext2D,
  o: PageObject,
  page: Page,
  W: number,
  H: number,
  onLoad?: () => void,
  scale = Infinity,
): void {
  ctx.save();
  if (o.turned && turnsRight()) {
    ctx.translate(o.x, o.y + o.h);
    ctx.rotate(-Math.PI / 2);
  } else if (o.turned) {
    ctx.translate(o.x + o.w, o.y);
    ctx.rotate(Math.PI / 2);
  } else ctx.translate(o.x, o.y);
  const box = contentSize(o);
  if (Number.isFinite(scale)) {
    const want = spriteScale(o, scale);
    let sp = sprites.get(o) ?? null;
    // Too blurry (or far too big) for this zoom: drawn again at the right scale.
    if (!sp || sp.paper !== page.paper || sp.s < want * 0.99 || sp.s > want * 4.01) {
      const made = makeSprite(o, page, W, H, want, onLoad);
      if (made) {
        addSprite(o, made);
        sp = made;
      }
    } else touchSprite(sp);
    if (sp) ctx.drawImage(sp.c, -sp.pad, -sp.pad, box.w + 2 * sp.pad, box.h + 2 * sp.pad);
  } else if (o.type === 'image') {
    const im = dataImage(o.data, onLoad, box.w * scale);
    if (im) ctx.drawImage(im, 0, 0, box.w, box.h);
  } else drawText(ctx, o, page, W, H);
  ctx.restore();
}

/** All objects of a page, clipped to it; ctx is in page coords. */
export function drawPageObjects(
  ctx: CanvasRenderingContext2D,
  page: Page,
  W: number,
  H: number,
  onLoad?: () => void,
  scale = Infinity,
): void {
  const list = objectsOf(page);
  if (list.length === 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();
  for (const o of list) if (!objectsHidden.has(o.id)) drawObject(ctx, o, page, W, H, onLoad, scale);
  ctx.restore();
}

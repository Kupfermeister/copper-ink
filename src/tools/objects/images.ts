// Images of the objects tool: adding one (file, clipboard), JPEG scaling, cropping again.
import type { Page } from '../../core/types.ts';
import type { QuadPt } from '../../core/imageMath.ts';
import { newId } from '../../core/doc.ts';
import { turnsRight } from '../../core/layout.ts';
import { contentSize, objectsOf, type ImageObject } from '../../core/objects.ts';
import { warp } from '../../render/imageOps.ts';
import { imageFileToCanvas, pickFiles } from '../kit/filePicker.ts';
import { runImportWizard } from '../kit/importWizard.ts';
import type { ObjectsEnv } from './handles.ts';

export const IMAGE_MAX_PX = 1600;

/** An image as saved: `orig` is the uncropped source and `quad` its last crop, so it can be cropped again. */
export type CroppableImage = ImageObject & { orig?: string; quad?: QuadPt[] };

export type ImageSource = File | 'files' | 'clipboard';

async function canvasFrom(url: string): Promise<HTMLCanvasElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const k = Math.min(1, 4000 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  (c.getContext('2d') as CanvasRenderingContext2D).drawImage(img, 0, 0, c.width, c.height);
  return c;
}

/** At most IMAGE_MAX_PX on its long side, on white. */
function scaled(from: HTMLCanvasElement): HTMLCanvasElement {
  const s = Math.min(1, IMAGE_MAX_PX / Math.max(from.width, from.height));
  const out = document.createElement('canvas');
  out.width = Math.round(from.width * s);
  out.height = Math.round(from.height * s);
  const c = out.getContext('2d') as CanvasRenderingContext2D;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, out.width, out.height);
  c.drawImage(from, 0, 0, out.width, out.height);
  return out;
}

function cropped(src: HTMLCanvasElement, quad: QuadPt[]): { data: string; px: number; py: number } {
  const cut = warp(src, quad);
  const out = scaled(cut);
  const made = { data: out.toDataURL('image/jpeg', 0.88), px: out.width, py: out.height };
  cut.width = cut.height = out.width = out.height = 0;
  return made;
}

/** Opens the crop step on the image's original; keeps its on-screen width. */
export async function recrop(env: ObjectsEnv, root: HTMLElement, page: Page, o: CroppableImage): Promise<void> {
  const src = await canvasFrom(o.orig ?? o.data);
  const res = await runImportWizard(root, src, env.W(), env.H(), 'Crop', false, true, o.quad).result;
  if (res) {
    const made = cropped(src, res.recipe.quad);
    const c = contentSize(o);
    const ch = (c.w * made.py) / made.px;
    const box = o.turned && turnsRight() ? { w: ch, h: c.w } : o.turned ? { x: o.x + o.w - ch, w: ch, h: c.w } : { w: c.w, h: ch };
    const next: CroppableImage = { ...o, ...box, data: made.data, px: made.px, py: made.py, orig: o.orig ?? o.data, quad: res.recipe.quad };
    env.replace(page, next, 'Crop');
    env.ctx.renderer.invalidate();
    env.changed();
  }
  src.width = src.height = 0;
}

/** Called after the open editor was committed. */
export async function addImage(env: ObjectsEnv, root: HTMLElement, pageId: string, from: ImageSource): Promise<void> {
  const { ctx } = env;
  const { doc, vp } = ctx;
  let file: File | null = null;
  if (from instanceof File) file = from;
  else if (from === 'clipboard') {
    try {
      for (const item of (await navigator.clipboard?.read?.()) ?? []) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) {
          file = new File([await item.getType(type)], 'clipboard', { type });
          break;
        }
      }
    } catch (e) {
      ctx.debug.warn('Clipboard not readable', e);
    }
    if (!file) return;
  } else file = (await pickFiles('image/*', false))[0] ?? null;
  if (!file) return;
  const src = await imageFileToCanvas(file, 4000);
  const res = await runImportWizard(root, src, env.W(), env.H(), 'Image', false, true, undefined, { level: true }).result;
  const page = doc.getPage(pageId);
  if (res && page) {
    const made = cropped(src, res.recipe.quad);
    const turned = vp.turned;
    // Half the page's on-screen width, in the page's middle.
    const cw = (turned ? env.H() : env.W()) * 0.5;
    const ch = (cw * made.py) / made.px;
    const w = turned ? ch : cw;
    const h = turned ? cw : ch;
    const orig = scaled(src).toDataURL('image/jpeg', 0.85);
    const o: CroppableImage = {
      type: 'image',
      id: newId(),
      x: (env.W() - w) / 2,
      y: (env.H() - h) / 2,
      w,
      h,
      turned,
      data: made.data,
      px: made.px,
      py: made.py,
      orig,
      quad: res.recipe.quad,
    };
    env.write('Add image', page, [...objectsOf(page), o]);
    env.select({ pageId: page.id, id: o.id });
    env.bringTool('image');
  }
  src.width = src.height = 0;
}

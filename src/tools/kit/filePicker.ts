// Hidden-input file picker and image file -> canvas with EXIF orientation fix.

export interface ActivePicker {
  input: HTMLInputElement;
  done: (files: File[]) => void;
}

export interface JpegOrientation {
  /** EXIF orientation, 1..8. */
  o: number;
  w: number;
  h: number;
}

/** The picker currently waiting for a choice; a new pick resolves it with []. */
export let activePicker: ActivePicker | null = null;

export function pickFiles(accept: string, multiple: boolean, capture = false): Promise<File[]> {
  activePicker?.done([]);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    if (capture) input.setAttribute('capture', 'environment');
    input.className = 'pn-file-input';
    input.setAttribute('style', 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;');
    document.body.append(input);
    let settled = false;
    let cancelTimer = 0;
    const tryResolve = (): boolean => {
      const files = Array.from(input.files ?? []);
      return files.length === 0 ? false : (finish(files), true);
    };
    // Some platforms never fire change/cancel: poll after the window regains focus.
    const onReturn = (): void => {
      if (document.visibilityState === 'visible') {
        for (const delay of [300, 900, 2e3]) window.setTimeout(() => !settled && tryResolve(), delay);
        window.setTimeout(() => !settled && !tryResolve() && finish([]), 4e3);
      }
    };
    function finish(files: File[]): void {
      if (settled) return;
      settled = true;
      window.clearTimeout(cancelTimer);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
      if (activePicker?.input === input) activePicker = null;
      window.setTimeout(() => input.remove(), 1e3);
      resolve(files);
    }
    input.addEventListener('change', () => {
      if (!tryResolve()) finish([]);
    });
    input.addEventListener('cancel', () => {
      window.clearTimeout(cancelTimer);
      cancelTimer = window.setTimeout(() => !settled && !tryResolve() && finish([]), 1500);
    });
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    activePicker = { input, done: finish };
    input.click();
  });
}

type Matrix = [number, number, number, number, number, number];

export async function imageFileToCanvas(file: Blob, maxSide: number): Promise<HTMLCanvasElement> {
  const exif = await readJpegOrientation(file).catch(() => null);
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('The image could not be read'));
      img.src = url;
    });
    let w = img.naturalWidth;
    let h = img.naturalHeight;
    // Only rotate when the browser has not already applied the EXIF orientation.
    const orient = exif && exif.o >= 5 && w === exif.w && h === exif.h && exif.w !== exif.h ? exif.o : 1;
    const swap = orient >= 5;
    const scale = Math.min(1, maxSide / Math.max(w, h));
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = swap ? h : w;
    canvas.height = swap ? w : h;
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    const transforms: Record<number, Matrix> = {
      2: [-1, 0, 0, 1, w, 0],
      3: [-1, 0, 0, -1, w, h],
      4: [1, 0, 0, -1, 0, h],
      5: [0, 1, 1, 0, 0, 0],
      6: [0, 1, -1, 0, h, 0],
      7: [0, -1, -1, 0, h, w],
      8: [0, -1, 1, 0, 0, w],
    };
    const m = transforms[orient];
    if (m) ctx.setTransform(...m);
    ctx.drawImage(img, 0, 0, w, h);
    img.src = '';
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function readJpegOrientation(file: Blob): Promise<JpegOrientation | null> {
  const view = new DataView(await file.slice(0, 262144).arrayBuffer());
  if (view.byteLength < 4 || view.getUint16(0) !== 65496) return null;
  let orientation = 1;
  let width = 0;
  let height = 0;
  let pos = 2;
  while (pos + 4 <= view.byteLength) {
    const marker = view.getUint16(pos);
    const len = view.getUint16(pos + 2);
    if ((marker & 65280) !== 65280 || len < 2) break;
    // APP1 "Exif"
    if (marker === 65505 && pos + 10 < view.byteLength && view.getUint32(pos + 4) === 1165519206) {
      const tiff = pos + 10;
      const little = view.getUint16(tiff) === 18761;
      const u16 = (at: number): number => view.getUint16(at, little);
      const ifd = tiff + view.getUint32(tiff + 4, little);
      if (ifd + 2 <= view.byteLength) {
        const count = u16(ifd);
        for (let i = 0; i < count; i++) {
          const entry = ifd + 2 + i * 12;
          if (entry + 10 > view.byteLength) break;
          if (u16(entry) === 274) orientation = u16(entry + 8);
        }
      }
    } else if (marker >= 65472 && marker <= 65487 && marker !== 65476 && marker !== 65480 && marker !== 65484) {
      // SOFn: height then width
      if (pos + 9 <= view.byteLength) {
        height = view.getUint16(pos + 5);
        width = view.getUint16(pos + 7);
      }
      break;
    }
    pos += 2 + len;
  }
  return width && height ? { o: orientation >= 1 && orientation <= 8 ? orientation : 1, w: width, h: height } : null;
}

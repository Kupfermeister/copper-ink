// The renderer's layer canvases.

export function layerCanvas(name: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.className = `pn-layer pn-layer-${name}`;
  c.style.cssText = 'position:absolute;left:0;top:0;display:block;pointer-events:none;';
  return c;
}

export function context(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Copper Ink: canvas 2D context unavailable');
  return ctx;
}

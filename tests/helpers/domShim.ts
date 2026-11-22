// jsdom additions for the smoke test: Obsidian's HTMLElement helpers (createEl, empty, ...) and
// browser APIs jsdom lacks (canvas 2D, Path2D, ResizeObserver, IntersectionObserver, matchMedia,
// PointerEvent, pointer capture, scrollIntoView). All no-ops or minimal, identical for both plugins.

type Fn = (...a: unknown[]) => unknown;
type Bag = Record<string, unknown>;

interface ElInfo {
  cls?: string | string[];
  text?: string;
  attr?: Record<string, string | number | boolean | null>;
  title?: string;
  value?: string;
  type?: string;
  placeholder?: string;
  href?: string;
  parent?: Node;
  prepend?: boolean;
}

function makeEl(tag: string, o?: string | ElInfo, cb?: (el: HTMLElement) => void, parent?: Node): HTMLElement {
  const el = document.createElement(tag);
  const info: ElInfo = typeof o === 'string' ? { cls: o } : (o ?? {});
  if (info.cls) for (const c of (Array.isArray(info.cls) ? info.cls : info.cls.split(' '))) if (c) el.classList.add(c);
  if (info.text !== undefined) el.textContent = info.text;
  if (info.title !== undefined) el.title = info.title;
  for (const [k, v] of Object.entries(info.attr ?? {})) if (v !== null && v !== false) el.setAttribute(k, String(v));
  const bag = el as unknown as Bag;
  for (const k of ['value', 'type', 'placeholder', 'href'] as const) if (info[k] !== undefined) bag[k] = info[k];
  const p = info.parent ?? parent;
  if (p) {
    if (info.prepend) p.insertBefore(el, p.firstChild);
    else p.appendChild(el);
  }
  cb?.(el);
  return el;
}

function noopProxy(extra: Bag, target: Bag = {}): Bag {
  const noop = () => undefined;
  return new Proxy(target, {
    get: (t, k) => (k in t ? t[k as string] : k in extra ? extra[k as string] : typeof k === 'string' ? noop : undefined),
    set: (t, k, v) => {
      t[k as string] = v;
      return true;
    },
  });
}

function context2d(canvas: HTMLCanvasElement): Bag {
  const imageData = (w: number, h: number) => ({
    width: w, height: h, data: new Uint8ClampedArray(Math.max(0, w * h * 4)),
  });
  const gradient = () => ({ addColorStop: () => undefined, setTransform: () => undefined });
  return noopProxy({
    canvas,
    measureText: (s: unknown) => ({
      width: String(s).length * 6, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2,
      actualBoundingBoxLeft: 0, actualBoundingBoxRight: String(s).length * 6, fontBoundingBoxAscent: 9, fontBoundingBoxDescent: 3,
    }),
    getImageData: (_x: number, _y: number, w: number, h: number) => imageData(w, h),
    createImageData: (w: number | { width: number; height: number }, h?: number) =>
      typeof w === 'number' ? imageData(w, h ?? 0) : imageData(w.width, w.height),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, is2D: true, isIdentity: true }),
    getLineDash: () => [],
    isPointInPath: () => false,
    isPointInStroke: () => false,
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    createConicGradient: gradient,
    createPattern: gradient,
    getContextAttributes: () => ({ alpha: true }),
  }, { lineWidth: 1, globalAlpha: 1, globalCompositeOperation: 'source-over', font: '10px sans-serif' });
}

function installElementHelpers(): void {
  const proto = HTMLElement.prototype as unknown as Bag;
  const node = Node.prototype as unknown as Bag;
  const docFrag = DocumentFragment.prototype as unknown as Bag;
  const helpers: Record<string, Fn> = {
    createEl(this: Node, tag: unknown, o: unknown, cb: unknown) {
      return makeEl(tag as string, o as ElInfo, cb as (el: HTMLElement) => void, this);
    },
    createDiv(this: Node, o: unknown, cb: unknown) {
      return makeEl('div', o as ElInfo, cb as (el: HTMLElement) => void, this);
    },
    createSpan(this: Node, o: unknown, cb: unknown) {
      return makeEl('span', o as ElInfo, cb as (el: HTMLElement) => void, this);
    },
    empty(this: Node) {
      while (this.firstChild) this.removeChild(this.firstChild);
    },
    detach(this: Node) {
      this.parentNode?.removeChild(this);
    },
    setText(this: Node, s: unknown) {
      this.textContent = String(s);
    },
  };
  for (const [k, f] of Object.entries(helpers)) {
    node[k] = f;
    docFrag[k] = f;
  }
  const elHelpers: Record<string, Fn> = {
    addClass(this: HTMLElement, ...c: unknown[]) { this.classList.add(...(c as string[])); },
    addClasses(this: HTMLElement, c: unknown) { this.classList.add(...(c as string[])); },
    removeClass(this: HTMLElement, ...c: unknown[]) { this.classList.remove(...(c as string[])); },
    removeClasses(this: HTMLElement, c: unknown) { this.classList.remove(...(c as string[])); },
    toggleClass(this: HTMLElement, c: unknown, v: unknown) {
      for (const x of Array.isArray(c) ? c : [c]) this.classList.toggle(String(x), Boolean(v));
    },
    hasClass(this: HTMLElement, c: unknown) { return this.classList.contains(String(c)); },
    setAttr(this: HTMLElement, k: unknown, v: unknown) {
      if (v === null || v === undefined) this.removeAttribute(String(k));
      else this.setAttribute(String(k), String(v));
    },
    setAttrs(this: HTMLElement, o: unknown) {
      for (const [k, v] of Object.entries(o as Bag)) this.setAttribute(k, String(v));
    },
    getText(this: HTMLElement) { return this.textContent ?? ''; },
    find(this: HTMLElement, s: unknown) { return this.querySelector(String(s)); },
    findAll(this: HTMLElement, s: unknown) { return Array.from(this.querySelectorAll(String(s))); },
    show(this: HTMLElement) { this.style.display = ''; },
    hide(this: HTMLElement) { this.style.display = 'none'; },
    toggle(this: HTMLElement, v: unknown) { this.style.display = v ? '' : 'none'; },
    isShown(this: HTMLElement) { return this.style.display !== 'none'; },
    setCssStyles(this: HTMLElement, o: unknown) { Object.assign(this.style, o); },
    setCssProps(this: HTMLElement, o: unknown) {
      for (const [k, v] of Object.entries(o as Bag)) this.style.setProperty(k, String(v));
    },
    scrollIntoView() { return undefined; },
    setPointerCapture() { return undefined; },
    releasePointerCapture() { return undefined; },
    hasPointerCapture() { return false; },
  };
  for (const [k, f] of Object.entries(elHelpers)) {
    if (k === 'toggle' || !(k in proto)) proto[k] = f;
    if (k.endsWith('PointerCapture') || k === 'scrollIntoView') (Element.prototype as unknown as Bag)[k] = f;
  }
  const g = globalThis as unknown as Bag;
  g.createEl = (tag: string, o?: ElInfo, cb?: (el: HTMLElement) => void) => makeEl(tag, o, cb);
  g.createDiv = (o?: ElInfo, cb?: (el: HTMLElement) => void) => makeEl('div', o, cb);
  g.createSpan = (o?: ElInfo, cb?: (el: HTMLElement) => void) => makeEl('span', o, cb);
  g.createFragment = () => document.createDocumentFragment();
  g.activeWindow = window;
  g.activeDocument = document;
}

class ResizeObserverStub {
  private targets = new Set<Element>();
  constructor(private cb: (entries: unknown[], o: unknown) => void) {}
  observe(el: Element): void {
    this.targets.add(el);
    setTimeout(() => {
      if (!this.targets.has(el)) return;
      const r = el.getBoundingClientRect();
      this.cb([{ target: el, contentRect: r, borderBoxSize: [{ inlineSize: r.width, blockSize: r.height }] }], this);
    }, 0);
  }
  unobserve(el: Element): void { this.targets.delete(el); }
  disconnect(): void { this.targets.clear(); }
}

class IntersectionObserverStub {
  private targets = new Set<Element>();
  constructor(private cb: (entries: unknown[], o: unknown) => void) {}
  observe(el: Element): void {
    this.targets.add(el);
    setTimeout(() => {
      if (this.targets.has(el)) this.cb([{ target: el, isIntersecting: true, intersectionRatio: 1 }], this);
    }, 0);
  }
  unobserve(el: Element): void { this.targets.delete(el); }
  disconnect(): void { this.targets.clear(); }
  takeRecords(): unknown[] { return []; }
}

class Path2DStub {
  constructor() {
    return noopProxy({}) as unknown as Path2DStub;
  }
}

let installed = false;

export function installDomShim(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  installElementHelpers();
  const g = globalThis as unknown as Bag;
  const canvasProto = HTMLCanvasElement.prototype as unknown as Bag;
  canvasProto.getContext = function (this: HTMLCanvasElement, kind: string) {
    if (kind !== '2d') return null;
    const self = this as unknown as Bag;
    self.__ctx ??= context2d(this);
    return self.__ctx;
  };
  canvasProto.toDataURL = () => 'data:image/png;base64,';
  canvasProto.toBlob = (cb: (b: Blob) => void) => setTimeout(() => cb(new Blob([], { type: 'image/png' })), 0);
  g.ResizeObserver ??= ResizeObserverStub;
  g.IntersectionObserver ??= IntersectionObserverStub;
  g.Path2D ??= Path2DStub;
  g.matchMedia ??= (q: string) => ({
    matches: false, media: q, onchange: null,
    addEventListener: () => undefined, removeEventListener: () => undefined,
    addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false,
  });
  window.matchMedia ??= g.matchMedia as typeof window.matchMedia;
  if (!g.PointerEvent) {
    class PointerEventStub extends MouseEvent {
      pointerId: number; pointerType: string; pressure: number; width: number; height: number;
      tiltX: number; tiltY: number; isPrimary: boolean;
      constructor(type: string, init: Bag = {}) {
        super(type, init as MouseEventInit);
        this.pointerId = (init.pointerId as number) ?? 1;
        this.pointerType = (init.pointerType as string) ?? 'mouse';
        this.pressure = (init.pressure as number) ?? 0;
        this.width = (init.width as number) ?? 1;
        this.height = (init.height as number) ?? 1;
        this.tiltX = (init.tiltX as number) ?? 0;
        this.tiltY = (init.tiltY as number) ?? 0;
        this.isPrimary = (init.isPrimary as boolean) ?? true;
      }
      getCoalescedEvents(): PointerEvent[] { return []; }
      getPredictedEvents(): PointerEvent[] { return []; }
    }
    g.PointerEvent = PointerEventStub;
  }
  g.requestAnimationFrame ??= (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 16);
  g.cancelAnimationFrame ??= (id: number) => clearTimeout(id);
}

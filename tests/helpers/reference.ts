// Loads the original Pencil Notes v0.6.0 bundle (reference/main.js) in Node with a stub `obsidian`
// module and exposes some of its internals by their minified names, for parity tests.
import fs from 'node:fs';
import path from 'node:path';

/** Minified bundle name -> what it is (see the plan's name map). */
export const REF_NAMES = {
  encodeDoc: 'Ut', decodeDoc: 'go', DEFAULT_SETTINGS: 'Mt', mergeSettings: '$i', deepMerge: 'zi',
  RangeEncoder: 'ao', RangeDecoder: 'lo', UIntModel: 'Lt', IntModel: 'an', EnumModel: 'xn',
  fitKnots: 'Mn', douglasPeucker: 'Sl', toBeziers: 'ur', flattenBeziers: 'ro', bezierAt: 'fr',
  pointSegDistSq: 'rn', segSegDistSq: 'al', unionRect: 'St', inflateRect: 'bt', rectsIntersect: 'Pt',
  newDocData: 'so', createDoc: 'mr', createHistory: 'Cs', pageRect: 'it', locate: 'dt', pageIndexAt: 'ks',
} as const;

type Ref = Record<keyof typeof REF_NAMES, (...a: never[]) => unknown> & Record<string, unknown>;
let cached: Ref | null = null;

export function loadReference(): Ref {
  if (cached) return cached;
  const code = fs.readFileSync(path.resolve('reference/main.js'), 'utf8');
  const expose = Object.entries(REF_NAMES).map(([k, v]) => `${JSON.stringify(k)}: ${v}`).join(',');
  const stub = new Proxy({}, {
    get: (_t, k) => {
      if (k === 'Platform') return { isMobile: false, isIosApp: false, isPhone: false, isTablet: false, isDesktop: true };
      if (k === 'apiVersion') return '1.5.0';
      if (k === 'normalizePath') return (p: string) => p;
      return class {};
    },
  });
  const mod = { exports: {} as Record<string, unknown> };
  const req = (id: string) => (id === 'obsidian' ? stub : (() => { throw new Error(`unexpected require ${id}`); })());
  new Function('module', 'exports', 'require', `${code};\nmodule.exports.__ref = {${expose}};`)(mod, mod.exports, req);
  cached = mod.exports.__ref as Ref;
  return cached;
}

/** Deterministic Math.random for code that draws random ids. */
export function seedRandom(seed: number): () => void {
  const orig = Math.random;
  let s = seed >>> 0;
  Math.random = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => { Math.random = orig; };
}

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Evaluates the bundle afresh against the given `obsidian` module (e.g. tests/helpers/obsidianStub.ts)
 * and returns its default export, the plugin class. Needs a DOM environment at plugin run time.
 */
export function loadReferencePlugin(obsidian: object): new (...a: never[]) => object {
  const code = fs.readFileSync(path.resolve('reference/main.js'), 'utf8');
  const mod = { exports: {} as Record<string, unknown> };
  const req = (id: string) => {
    if (id === 'obsidian') return obsidian;
    throw new Error(`unexpected require ${id}`);
  };
  new Function('module', 'exports', 'require', code)(mod, mod.exports, req);
  return mod.exports.default as new (...a: never[]) => object;
}

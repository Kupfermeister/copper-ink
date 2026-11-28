/**
 * Copper Ink — shared contracts (types only, no runtime).
 *
 * Coordinate spaces
 *  - screen: CSS px relative to the editor surface's top-left corner.
 *  - world:  doc units. At zoom 1, 1 unit = 1 CSS px. Pages sit on a grid in world space.
 *  - local:  doc units relative to a page's top-left. Canvas layout: local == world.
 * Items always store LOCAL coordinates.
 */
import type { MetricSummary } from './debug.ts';

export type Unsub = () => void;

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/* ================================================================ document */

export type Layout = 'pages' | 'canvas';
export type PaperStyle = 'blank' | 'lined' | 'grid' | 'dots';
/** Stored brushes, in format-2 table order. */
export type BrushKind = 'pen' | 'highlighter' | 'fill';

/** Pen tip. Round = circle of `width`. Nib = rectangle width x thin at `angle`, optionally turning with the stroke. */
export interface Tip {
  shape: 'round' | 'nib';
  /** Degrees (stored to 1/10). */
  angle: number;
  /** Nib short side, doc units (stored to 1/16). */
  thin: number;
  follow: boolean;
}

export interface StrokeItem {
  kind: 'stroke';
  id: string;
  brush: BrushKind;
  /** '#rrggbb[aa][/multiply|/add]', lowercase. The suffix picks the ink layer. */
  color: string;
  /** Nominal diameter, doc units (multiple of 1/16). */
  width: number;
  /** Knots of the centripetal Catmull-Rom curve, flat [x0,y0, x1,y1, ...], local, on the 2^-prec grid. n >= 1. */
  knots: Float64Array;
  /** Interior knot indexes where the curve may turn sharply, strictly ascending. */
  corners: number[];
  /** Knot grid: 2^-prec doc units. */
  prec: number;
  /** Absent = round (decoded strokes always carry one). */
  tip?: Tip;
  /** Local bounds of the drawn stroke (computeStrokeBBox: curve inflated by width/2 + 1). */
  bbox: Rect;
}

/** Item of a kind this build does not know (written by a newer version). Kept byte-for-byte; never drawn or hit. */
export interface UnknownItem {
  kind: 'unknown';
  id: string;
  /** 0..65535. */
  code: number;
  bytes: Uint8Array;
}

export type Item = StrokeItem | UnknownItem;

/** Text box on a page (page.extra.objects). Turned boxes are drawn rotated 90 degrees around their top-right corner. */
export interface TextObject {
  type: 'text';
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  turned: boolean;
  /** Markup with <b>/<i>/<u> runs and [[wiki links]]. */
  text: string;
  size: number;
  /** '#rrggbb'. */
  color: string;
  /** Snap baselines to the page lines. */
  snap: boolean;
  /** Index into FONTS; absent = 0. */
  font?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** 'center': every line centered in the box (absent = left). */
  align?: 'center';
}

/** Image on a page (page.extra.objects). */
export interface ImageObject {
  type: 'image';
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  turned: boolean;
  /** JPEG data URL. */
  data: string;
  /** Pixel size of `data`. */
  px: number;
  py: number;
  /** The uncropped original data URL (set once cropped or imported through the wizard). */
  orig?: string;
  /** Crop quad (unit square corners) of `orig`. */
  quad?: Point[];
}

export type PageObject = TextObject | ImageObject;

/** Page background picture (page.extra.image), validated by storedImage before use. */
export interface PageImage {
  /** 'data:image/jpeg;base64,...'. */
  data: string;
  w: number;
  h: number;
}

/**
 * Unknown page JSON fields, preserved on save. Known ones: objects (PageObject[]), theme (validated by themeOf) and
 * image (validated by storedImage).
 */
export type PageExtra = Record<string, unknown> & { objects?: readonly PageObject[] };

export interface Page {
  id: string;
  paper: PaperStyle;
  /** Grid position (pages layout). */
  col: number;
  row: number;
  /** z-order: index 0 = bottom. */
  items: Item[];
  extra: PageExtra;
}

export interface DocData {
  /** Always 2 once loaded. */
  version: number;
  layout: Layout;
  pageWidth: number;
  pageHeight: number;
  /** >= 1 page. Canvas layout: page 0 is the (unbounded) canvas. */
  pages: Page[];
  /** Unknown top-level JSON fields, preserved on save. */
  extra: Record<string, unknown>;
}

export type DocChange =
  | {
      type: 'items';
      pageId: string;
      added: Item[];
      removed: Item[];
      /** True when every added item went on top of the z-order. */
      appendedOnTop: boolean;
    }
  | { type: 'pages' }
  | { type: 'paper'; pageId: string };

export interface RemovedEntry {
  item: Item;
  index: number;
}

export interface FoundItem {
  page: Page;
  item: Item;
  index: number;
}

export interface PageMove {
  id: string;
  col: number;
  row: number;
}

export interface InkDoc {
  readonly data: DocData;
  readonly layout: Layout;
  getPage(id: string): Page | undefined;
  /** -1 if missing. */
  pageIndex(id: string): number;
  findItem(id: string): FoundItem | null;
  /** Append on top (items carry bbox). Throws for an unknown page. */
  appendItems(pageId: string, items: Item[]): void;
  /** Re-insert entries at their indexes, ascending by index as removeItems returns them. Throws for an unknown page. */
  insertItems(pageId: string, entries: RemovedEntry[]): void;
  /** Remove by id; missing ids/page are ignored. Returns entries ascending by original index. */
  removeItems(pageId: string, ids: string[]): RemovedEntry[];
  /** Throws if the page is already in the doc. */
  insertPage(page: Page, index: number): void;
  /** Null (and nothing happens) when missing or when it would remove the last page. */
  removePage(id: string): { page: Page; index: number } | null;
  movePages(moves: PageMove[]): void;
  /** Something of a page other than its strokes changed: redraw and save. */
  touchPage(pageId: string): void;
  /** Returns the previous style. */
  setPaper(pageId: string, paper: PaperStyle): PaperStyle;
  /** Stroke items whose bbox intersects rect (local coords), in z-order. */
  queryRect(pageId: string, rect: Rect): StrokeItem[];
  stats(): { pages: number; items: number; points: number };
  onChange(fn: (c: DocChange) => void): Unsub;
}

/* ================================================================ history */

export interface Command {
  readonly label: string;
  do(doc: InkDoc): void;
  undo(doc: InkDoc): void;
}

/* ================================================================ paint & theme */

/**
 * Ink layers, bottom to top (BLEND_ORDER); each is its own canvas blended with what lies below. The glow layers lie
 * under all normal ink: the glow color's haze (glowmul / glowadd, blended like markers) and its ring (glow, opaque).
 */
export type InkLayer = 'glowmul' | 'glowadd' | 'glow' | 'normal' | 'multiply' | 'add';

/** A parsed paint string. `overlay` colors live on the multiply layer until the page theme resolves them. */
export interface Paint {
  hex: string;
  blend: InkLayer;
  overlay?: boolean;
  /** A glow paint: `hex` is the core, this the ring round it. */
  ring?: string;
  /** A glow paint: the layer of its haze (glowadd on dark paper). */
  haze?: 'glowmul' | 'glowadd';
}

/** What a page looks like (same shape as theme.ts PageTheme). */
export interface Theme {
  paper: string;
  /** CSS color of ruled lines / grid / dots. */
  accent: string;
  /** The first color of pen and feather. */
  ink: string;
  overlay: 'multiply' | 'add';
}

/* ================================================================ view & live ink */

export interface ViewState {
  x: number;
  y: number;
  zoom: number;
}

/**
 * Something drawn into an ink layer that is not (yet) in the document: a stroke being drawn or morphing, a selection
 * being dragged, the remains of a stroke being erased. V is the viewport type the renderer passes to draw().
 */
export interface LiveInk<V = unknown> {
  readonly layer: InkLayer;
  /** Every layer it paints into (a glow stroke: three); absent = just `layer`. */
  readonly layers?: readonly InkLayer[];
  /** Advance to `now` (performance.now() ms). World rect whose pixels change, or null. */
  update(now: number): Rect | null;
  /** True while it changes by itself: the renderer keeps producing frames. */
  animating(): boolean;
  /** World bounds of everything draw() paints, or null. */
  bounds(): Rect | null;
  /** ctx is world -> device px; `layer` is the one being drawn. */
  draw(ctx: CanvasRenderingContext2D, vp: V, layer?: InkLayer): void;
}

/* ================================================================ input */

/** World coords; p = pressure in [0,1] (0.5 when unknown); t = event time (performance.now() base). */
export interface InputPoint {
  x: number;
  y: number;
  p: number;
  t: number;
}

export type PointerKind = 'pen' | 'mouse' | 'touch';

export interface PointerInfo {
  kind: PointerKind;
  pointerId: number;
  /** Pen eraser end / barrel button, or right mouse button. */
  eraserButton: boolean;
}

/** Time and frame source (browserClock in input/clock.ts; injectable for tests). */
export interface Clock {
  now(): number;
  raf(cb: (t: number) => void): number;
  caf(id: number): void;
  setTimeout(fn: () => void, ms?: number): number;
  clearTimeout(id: number | undefined): void;
}

/* ================================================================ debug */

export type DebugPointKind = 'raw' | 'coalesced' | 'touch';

export interface LogEntry {
  /** Date.now(). */
  t: number;
  level: 'log' | 'warn' | 'error';
  msg: string;
}

export interface DebugPoint {
  x: number;
  y: number;
  kind: DebugPointKind;
  /** Contact radius in screen px; 0 for pen points. */
  r: number;
  t: number;
}

export type GaugeValue = string | number | boolean;

export interface Debug {
  /** Metrics, counters, gauges and points are recorded only when enabled; logging always is. */
  readonly enabled: boolean;
  setEnabled(on: boolean): void;
  log(...a: unknown[]): void;
  warn(...a: unknown[]): void;
  error(...a: unknown[]): void;
  sample(name: string, v: number): void;
  count(name: string, n?: number): void;
  gauge(name: string, v: GaugeValue): void;
  point(world: Point, kind: DebugPointKind, r?: number): void;
  points(): DebugPoint[];
  stat(name: string): MetricSummary | undefined;
  metrics(): Record<string, MetricSummary>;
  counters(): Record<string, number>;
  gauges(): Record<string, GaugeValue>;
  entries(): LogEntry[];
  /** Plain-text report: environment, metrics, counters, gauges, log. */
  report(): string;
  clear(): void;
  /** Fires at most every 250 ms when something changed. */
  onUpdate(fn: () => void): Unsub;
}

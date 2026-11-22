// Globals the pure core may use without DOM types (tsconfig.core.json only).
// Every JS host Obsidian runs on provides them; the DOM lib declares the full versions.

interface Console {
  error(...data: unknown[]): void;
  warn(...data: unknown[]): void;
  log(...data: unknown[]): void;
  info(...data: unknown[]): void;
  debug(...data: unknown[]): void;
}
declare const console: Console;

declare function structuredClone<T>(value: T): T;

/** Opaque here: core only names it in contracts the render layer implements. */
interface CanvasRenderingContext2D {
  readonly canvas: unknown;
}

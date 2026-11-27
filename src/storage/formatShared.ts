// Shared bits of the .ink file format: error type, known keys, validators.

export type InkFormatErrorCode = 'empty' | 'bad-json' | 'not-ink' | 'unsupported-version' | 'corrupt';

export class InkFormatError extends Error {
  readonly code: InkFormatErrorCode;

  constructor(code: InkFormatErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = 'InkFormatError';
  }
}

export type PaperKind = 'blank' | 'lined' | 'grid' | 'dots';

export const PAPER_KINDS: ReadonlySet<string> = new Set<PaperKind>(['blank', 'lined', 'grid', 'dots']);

/** Top-level document keys the codec understands; anything else is preserved as "extra". */
export const DOC_KEYS: ReadonlySet<string> = new Set([
  'pencilNotes',
  'layout',
  'pageWidth',
  'pageHeight',
  'colors',
  'pages',
]);

/** Page keys the codec understands; anything else is preserved as "extra". */
export const PAGE_KEYS: ReadonlySet<string> = new Set(['id', 'paper', 'col', 'row', 'orient', 'ink']);

/** "#rrggbb" or "#rrggbbaa", optionally followed by "/normal", "/multiply", "/add" or a glow layer "/glow…". */
export const COLOR_RE = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?(?:\/(?:normal|multiply|add|glow|glowmul|glowadd))?$/;

export function corrupt(message: string): never {
  throw new InkFormatError('corrupt', message);
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value == 'object' && value !== null && !Array.isArray(value);
}

export function isPositiveNumber(value: unknown): value is number {
  return typeof value == 'number' && Number.isFinite(value) && value > 0;
}

/**
 * Copies every key of `source` not in `known`. defineProperty (not assignment)
 * so a key like "__proto__" becomes an own property instead of touching the prototype.
 */
export function pickExtra(source: Record<string, unknown>, known: ReadonlySet<string>): Record<string, unknown> {
  const extra: Record<string, unknown> = {};
  for (const key of Object.keys(source))
    if (!known.has(key))
      Object.defineProperty(extra, key, { value: source[key], enumerable: true, writable: true, configurable: true });
  return extra;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

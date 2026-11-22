// Text-object markup: inline <b>/<i>/<u> tags, with only '&' and '<' escaped.

export interface RunStyle {
  b: boolean;
  i: boolean;
  u: boolean;
}

export interface TextRun extends RunStyle {
  text: string;
}

/** [[target]] or [[target|alias]]; group 1 = target, group 2 = alias. */
export const WIKILINK_RE = /\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g;

/** Opening/closing style tag; group 1 = "/" when closing, group 2 = b|i|u. */
export const STYLE_TAG_RE = /<(\/?)([biu])>/g;

export function parseRuns(markup: string): TextRun[] {
  const runs: TextRun[] = [];
  const style: RunStyle = { b: false, i: false, u: false };
  const push = (raw: string): void => {
    if (raw) runs.push({ text: raw.replace(/&lt;/g, "<").replace(/&amp;/g, "&"), ...style });
  };
  let last = 0;
  for (const m of markup.matchAll(STYLE_TAG_RE)) {
    const index = m.index ?? 0;
    push(markup.slice(last, index));
    style[m[2] as keyof RunStyle] = m[1] === "";
    last = index + m[0].length;
  }
  push(markup.slice(last));
  return runs;
}

export const escapeText = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export const plainText = (markup: string): string =>
  parseRuns(markup)
    .map((run) => run.text)
    .join("");

// DOM -> comparable tree (tag, sorted classes, brand-normalised own text) and a readable diff.

export interface Node {
  tag: string;
  cls: string;
  text?: string;
  attrs?: string;
  children: Node[];
}

/** Brand and release name differ by design (v0.6.0 was TealMango20; ours is the current VERSION_TAG). */
export const brand = (s: string): string =>
  s.replace(/Copper Ink|Pencil Notes/g, '<BRAND>').replace(/\b[A-Z][a-z]+[A-Z][a-z]+\d+\b/g, '<VERSION>');

export function tree(el: Element, skip: (e: Element) => boolean = () => false): Node {
  const own = Array.from(el.childNodes)
    .filter((n) => n.nodeType === 3)
    .map((n) => n.textContent ?? '')
    .join('')
    .trim();
  const out: Node = {
    tag: el.tagName.toLowerCase(),
    cls: Array.from(el.classList).sort().join(' '),
    children: Array.from(el.children).filter((c) => !skip(c)).map((c) => tree(c, skip)),
  };
  if (own) out.text = brand(own);
  const attrs = ATTRS.map((a) => [a, el.getAttribute(a)] as const)
    .filter(([, v]) => v !== null)
    .map(([a, v]) => `${a}=${brand(v ?? '')}`);
  if (attrs.length) out.attrs = attrs.join(' ');
  return out;
}

/** Attributes that carry user-visible or behavioural meaning (inline styles are not compared). */
const ATTRS = ['aria-label', 'title', 'role', 'type', 'placeholder', 'aria-checked', 'aria-pressed', 'disabled', 'tabindex'];

const label = (n: Node): string => `${n.tag}${n.cls ? `.${n.cls.replace(/ /g, '.')}` : ''}`;

/** Lists differences as "path: ref -> new" lines (at most `max`). */
export function diffTrees(a: Node, b: Node, max = 30, p = ''): string[] {
  const out: string[] = [];
  const here = `${p}/${label(a)}`;
  if (a.tag !== b.tag || a.cls !== b.cls) return [`${p}: ${label(a)} -> ${label(b)}`];
  if (a.text !== b.text) out.push(`${here} text: ${JSON.stringify(a.text)} -> ${JSON.stringify(b.text)}`);
  if (a.attrs !== b.attrs) out.push(`${here} attrs: ${a.attrs ?? ''} -> ${b.attrs ?? ''}`);
  const n = Math.max(a.children.length, b.children.length);
  for (let i = 0; i < n && out.length < max; i++) {
    const x = a.children[i];
    const y = b.children[i];
    if (!x || !y) {
      out.push(`${here}[${i}]: ${x ? label(x) : '(none)'} -> ${y ? label(y) : '(none)'}`);
      continue;
    }
    out.push(...diffTrees(x, y, max - out.length, `${here}[${i}]`));
  }
  return out.slice(0, max);
}

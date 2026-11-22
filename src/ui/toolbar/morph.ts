export interface MorphParts {
  /** The editor root (carries .is-page-mode). */
  root: HTMLElement;
  /** The main toolbar pill. */
  main: HTMLElement;
  scroller: HTMLElement;
  toolsG: HTMLElement;
  pageSlot: HTMLElement;
  undoB: HTMLElement;
  redoB: HTMLElement;
  optionsB: HTMLElement;
}

interface Leaving {
  node: HTMLElement;
  opacity: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Snapshot {
  width: number;
  leaving: Leaving[];
  /** Center x of each staying button, relative to the pill's center. */
  staying: number[];
}

export interface Morph {
  beforeMorph(): void;
  morph(): void;
}

/** Page mode swaps the tools for the page actions: the pill resizes while buttons slide, leave and arrive. */
export function createMorph(parts: MorphParts): Morph {
  const { root, main, scroller, toolsG, pageSlot, undoB, redoB, optionsB } = parts;
  let snap: Snapshot | null = null;
  const staying = (): Element[] => [undoB, redoB, optionsB, ...Array.from(scroller.querySelectorAll(':scope > .pn-sep'))];

  return {
    beforeMorph() {
      const r = main.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const group = root.classList.contains('is-page-mode') ? pageSlot : toolsG;
      snap = {
        width: r.width,
        leaving: Array.from(group.children).map((c) => {
          const b = c.getBoundingClientRect();
          return {
            node: c.cloneNode(true) as HTMLElement,
            opacity: Number(getComputedStyle(c).opacity),
            x: b.left + b.width / 2 - cx,
            y: b.top - r.top,
            w: b.width,
            h: b.height,
          };
        }),
        staying: staying().map((c) => {
          const b = c.getBoundingClientRect();
          return b.left + b.width / 2 - cx;
        }),
      };
    },
    morph() {
      const s = snap;
      snap = null;
      if (!s) return;
      const r = main.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const spring = 'cubic-bezier(0.3, 1.25, 0.45, 1)';
      const leave = 'cubic-bezier(0.4, 0, 0.7, 0.4)';
      const D = 460;
      const wide = Math.max(s.width, r.width);
      const over = (wide - r.width) / 2;
      main.style.setProperty('--pn-morph-over', `${-over}px`);
      main.classList.add('is-morphing');
      const clip = (w: number): string => `inset(-1px ${(wide - w) / 2}px round 16px)`;
      const pill = main.animate(
        { clipPath: [clip(s.width), clip(r.width)] },
        { duration: D, easing: spring, pseudoElement: '::before' },
      );
      main.animate(
        { boxShadow: ['none', 'none', getComputedStyle(main).boxShadow], offset: [0, 0.8, 1] },
        { duration: D },
      );
      pill.onfinish = pill.oncancel = () => main.classList.remove('is-morphing');
      staying().forEach((c, i) => {
        const b = c.getBoundingClientRect();
        const dx = s.staying[i] - (b.left + b.width / 2 - cx);
        if (dx !== 0) c.animate({ transform: [`translateX(${dx}px)`, 'none'] }, { duration: D, easing: spring });
      });
      // Outermost leave first.
      s.leaving
        .slice()
        .sort((a, b) => Math.abs(b.x) - Math.abs(a.x))
        .forEach((l, i) => {
          const g = l.node;
          g.classList.add('pn-morph-ghost');
          g.style.left = `${r.width / 2 + l.x - l.w / 2}px`;
          g.style.top = `${l.y}px`;
          g.style.width = `${l.w}px`;
          g.style.height = `${l.h}px`;
          main.append(g);
          const a = g.animate(
            { opacity: [l.opacity, 0], transform: ['none', `translateX(${-l.x * 0.25}px) scale(0.6)`] },
            { duration: 190, delay: i * 14, easing: leave, fill: 'both' },
          );
          a.onfinish = a.oncancel = () => g.remove();
        });
      // Innermost arrive first.
      const group = root.classList.contains('is-page-mode') ? pageSlot : toolsG;
      Array.from(group.children)
        .map((c) => {
          const b = c.getBoundingClientRect();
          return { el2: c, x: b.left + b.width / 2 - cx };
        })
        .sort((a, b) => Math.abs(a.x) - Math.abs(b.x))
        .forEach(({ el2, x }, i) => {
          el2.animate(
            {
              opacity: [0, Number(getComputedStyle(el2).opacity)],
              transform: [`translateX(${-x * 0.25}px) scale(0.6)`, 'none'],
            },
            { duration: 340, delay: 110 + i * 24, easing: spring, fill: 'backwards' },
          );
        });
    },
  };
}

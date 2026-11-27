import type { Command, PaperStyle } from '../../core/types.ts';
import { CompositeCommand } from '../../core/commands/composite.ts';
import { SetPageThemeCommand, SetPaperCommand } from '../../core/commands/pages.ts';
import { THEMES, isDark, storeTheme, type PageTheme } from '../../core/theme.ts';
import type { Cell, PageModeCtx } from '../pageMode.ts';
import { PAPER_CHOICES } from './constants.ts';
import { importFromCamera, importFromClipboard, importFromFiles, runTask } from './import.ts';

/** Dark mode switch plus a "More" panel with the page, line and ink colors and the overlay blend. */
function themeEditor(initial: PageTheme, onChange: (t: PageTheme) => void): HTMLDivElement {
  let theme = initial;
  const wrap = document.createElement('div');
  wrap.className = 'pn-theme';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'pn-toggle';
  toggle.setAttribute('role', 'switch');
  const toggleLabel = document.createElement('span');
  toggleLabel.className = 'pn-toggle-label';
  toggleLabel.textContent = 'Dark mode';
  const track = document.createElement('span');
  track.className = 'pn-toggle-track';
  toggle.append(toggleLabel, track);
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'pn-theme-more';
  more.textContent = 'More ▾';
  const panel = document.createElement('div');
  panel.className = 'pn-theme-panel';
  panel.hidden = true;
  const colorRow = (text: string, key: 'paper' | 'ink'): HTMLLabelElement => {
    const row = document.createElement('label');
    row.className = 'pn-theme-row';
    const name = document.createElement('span');
    name.textContent = text;
    const input = document.createElement('input');
    input.type = 'color';
    input.dataset.key = key;
    input.addEventListener('input', () => {
      theme = { ...theme, [key]: input.value };
      sync(false);
      onChange(theme);
    });
    row.append(name, input);
    return row;
  };
  const accentRow = document.createElement('label');
  accentRow.className = 'pn-theme-row';
  const accentName = document.createElement('span');
  accentName.textContent = 'Lines and dots';
  const accent = document.createElement('input');
  accent.type = 'color';
  accent.dataset.key = 'accent';
  accent.addEventListener('input', () => {
    const v = parseInt(accent.value.slice(1), 16);
    theme = { ...theme, accent: `rgba(${v >> 16}, ${(v >> 8) & 255}, ${v & 255}, ${isDark(theme) ? 0.22 : 0.18})` };
    sync(false);
    onChange(theme);
  });
  accentRow.append(accentName, accent);
  const blend = document.createElement('div');
  blend.className = 'pn-sheet-from';
  for (const [v, text] of [
    ['multiply', 'Overlays multiply'],
    ['add', 'Overlays add'],
  ] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.dataset.v = v;
    b.addEventListener('click', () => {
      theme = { ...theme, overlay: v };
      sync(false);
      onChange(theme);
    });
    blend.append(b);
  }
  panel.append(colorRow('Page color', 'paper'), accentRow, colorRow('Default ink', 'ink'), blend);
  /** #rrggbb of a hex or rgb()/rgba() color. */
  const toHex = (c: string): string => {
    if (c.startsWith('#')) return c.slice(0, 7);
    const m = c.match(/[\d.]+/g) ?? ['0', '0', '0'];
    return `#${[0, 1, 2].map((k) => Number(m[k]).toString(16).padStart(2, '0')).join('')}`;
  };
  function sync(inputs = true): void {
    const dark = isDark(theme);
    toggle.classList.toggle('is-on', dark);
    toggle.setAttribute('aria-checked', String(dark));
    if (inputs) {
      (panel.querySelector('[data-key="paper"]') as HTMLInputElement).value = toHex(theme.paper);
      (panel.querySelector('[data-key="accent"]') as HTMLInputElement).value = toHex(theme.accent);
      (panel.querySelector('[data-key="ink"]') as HTMLInputElement).value = toHex(theme.ink);
    }
    for (const b of Array.from(blend.children) as HTMLElement[]) b.classList.toggle('is-active', b.dataset.v === theme.overlay);
  }
  toggle.addEventListener('click', () => {
    theme = isDark(theme) ? THEMES.light : THEMES.dark;
    sync();
    onChange(theme);
  });
  more.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    more.textContent = panel.hidden ? 'More ▾' : 'More ▴';
  });
  sync();
  wrap.append(toggle, more, panel);
  return wrap;
}

/** The line color, stronger: on a 64 px preview the page's faint lines would vanish. */
function miniLine(accent: string): string {
  const m = /rgba?\(([^)]+)\)/.exec(accent);
  if (!m) return accent;
  const [r, g, b, a = '1'] = m[1].split(',').map((v) => v.trim());
  return `rgba(${r}, ${g}, ${b}, ${Math.min(0.85, Number(a) * 3)})`;
}

/**
 * The paper sheet: paper tiles, the theme editor and, when `from` is given (a new page), the import sources that
 * fill pages from there instead.
 */
export function paperSheet(
  s: PageModeCtx,
  title: string,
  current: PaperStyle,
  onPick: (paper: PaperStyle, theme: PageTheme) => void,
  from?: Cell,
  initialTheme?: PageTheme,
): void {
  s.closeSheet();
  let theme = initialTheme ?? s.lastTheme;
  const sheet = document.createElement('div');
  sheet.className = 'pn-sheet';
  const card = document.createElement('div');
  card.className = 'pn-sheet-card';
  const head = document.createElement('div');
  head.className = 'pn-menu-label pn-menu-title';
  head.textContent = title;
  const row = document.createElement('div');
  row.className = 'pn-sheet-row';
  // The paper previews show the page color and line color being picked.
  const paint = (): void => {
    row.style.setProperty('--pn-mini-paper', theme.paper);
    row.style.setProperty('--pn-mini-line', miniLine(theme.accent));
  };
  paint();
  for (const [paper, name] of PAPER_CHOICES) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = `pn-sheet-tile${paper === current ? ' is-current' : ''}`;
    const mini = document.createElement('div');
    mini.className = 'pn-mini';
    mini.dataset.paper = paper;
    const text = document.createElement('span');
    text.textContent = name;
    tile.append(mini, text);
    tile.addEventListener('click', () => {
      s.closeSheet();
      s.lastTheme = theme;
      onPick(paper, theme);
    });
    row.append(tile);
  }
  card.append(
    head,
    row,
    themeEditor(theme, (t) => {
      theme = t;
      paint();
    }),
  );
  if (from) {
    const sources = document.createElement('div');
    sources.className = 'pn-sheet-from';
    const source = (text: string, run: (s: PageModeCtx, at: Cell) => Promise<void>): void => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.addEventListener('click', () => {
        s.closeSheet();
        runTask(s, () => run(s, from));
      });
      sources.append(b);
    };
    source('Images / PDFs', importFromFiles);
    source('Camera', importFromCamera);
    source('Clipboard', importFromClipboard);
    card.append(sources);
  }
  sheet.append(card);
  sheet.addEventListener('pointerdown', (ev) => {
    if (ev.target === sheet) {
      ev.preventDefault();
      s.closeSheet();
    }
  });
  s.root.append(sheet);
  card.style.left = `${(s.root.clientWidth - card.offsetWidth) / 2}px`;
  card.style.top = `${(s.root.clientHeight - card.offsetHeight) / 2}px`;
  s.sheet = sheet;
}

/** Gives every selected page this paper and theme, as one undo step. */
export function applyPaper(s: PageModeCtx, paper: PaperStyle, theme: PageTheme): void {
  const stored = storeTheme(theme);
  const cmds: Command[] = [];
  for (const p of s.selectedPages()) {
    if (p.paper !== paper) cmds.push(new SetPaperCommand(p.id, paper));
    if (JSON.stringify(p.extra.theme) !== JSON.stringify(stored)) cmds.push(new SetPageThemeCommand(p.id, stored));
  }
  if (cmds.length > 0) s.history.exec(new CompositeCommand('Paper', cmds));
}

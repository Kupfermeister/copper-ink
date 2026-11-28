import type { Command, PaperStyle } from '../../core/types.ts';
import { CompositeCommand } from '../../core/commands/composite.ts';
import { SetPageThemeCommand, SetPaperCommand } from '../../core/commands/pages.ts';
import { THEMES, isDark, profileOf, storeTheme, type PageTheme } from '../../core/theme.ts';
import type { PaperProfile } from '../../settings/types.ts';
import type { Cell, PageModeCtx } from '../pageMode.ts';
import { getClipboard } from './clipboard.ts';
import { PAPER_CHOICES } from './constants.ts';
import { expandHex } from '../../core/color.ts';
import { createColorPicker } from '../../ui/colorPicker.ts';
import { importFromCamera, importFromClipboard, importFromFiles, runTask } from './import.ts';
import { pastePages } from './insert.ts';

/** The built-in profiles, then the ones the user made (settings.paperProfiles). */
/** Built in: Light, Dark, and Multiply (warm paper, its markers multiplied). */
export const BUILTIN_PROFILES: readonly PaperProfile[] = [
  { name: 'Light', ...THEMES.light },
  { name: 'Dark', ...THEMES.dark },
  { name: 'Multiply', paper: '#ccbbaa', accent: 'rgba(68, 68, 51, 0.35)', ink: '#442222', overlay: 'multiply' },
];

function profiles(s: PageModeCtx): PaperProfile[] {
  return [...BUILTIN_PROFILES, ...(s.deps.settings().paperProfiles ?? [])];
}

const sameTheme = (a: PageTheme, b: PageTheme): boolean =>
  a.paper === b.paper && a.accent === b.accent && a.ink === b.ink && a.overlay === b.overlay;
const themeOfProfile = (p: PaperProfile): PageTheme => ({ paper: p.paper, accent: p.accent, ink: p.ink, overlay: p.overlay });

/** The line color, stronger: on a small preview the page's faint lines would vanish. */
function miniLine(accent: string): string {
  const m = /rgba?\(([^)]+)\)/.exec(accent);
  if (!m) return accent;
  const [r, g, b, a = '1'] = m[1].split(',').map((v) => v.trim());
  return `rgba(${r}, ${g}, ${b}, ${Math.min(0.85, Number(a) * 3)})`;
}

/** A profile as a little picture: its paper color, one line in its line color and an "A" in its ink. */
export function profileSwatch(t: PageTheme, label: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'pn-profile';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.style.background = t.paper;
  const line = document.createElement('span');
  line.className = 'pn-profile-line';
  line.style.background = miniLine(t.accent);
  const a = document.createElement('span');
  a.className = 'pn-profile-a';
  a.textContent = 'A';
  a.style.color = t.ink;
  b.append(line, a);
  return b;
}

/** #rrggbb of a hex or rgb()/rgba() color. */
const toHex = (c: string): string => {
  if (c.startsWith('#')) return expandHex(c) ?? c.slice(0, 7);
  const m = c.match(/[\d.]+/g) ?? ['0', '0', '0'];
  return `#${[0, 1, 2].map((k) => Number(m[k]).toString(16).padStart(2, '0')).join('')}`;
};

type ProfilePart = 'paper' | 'accent' | 'ink';

/**
 * A profile being made or changed: three round color fields (page, lines, ink) and the overlay blend. The tapped field
 * is edited with the same picker as the pen colors.
 */
function profileEditor(initial: PageTheme, onChange: (t: PageTheme) => void, onResize: () => void): HTMLDivElement {
  let theme = initial;
  let part: ProfilePart = 'paper';
  const panel = document.createElement('div');
  panel.className = 'pn-profile-edit';
  const dots = document.createElement('div');
  dots.className = 'pn-profile-dots';
  const NAMES: Record<ProfilePart, string> = { paper: 'Page', accent: 'Lines', ink: 'Ink' };
  const dot: Partial<Record<ProfilePart, HTMLButtonElement>> = {};
  const paint = (): void => {
    for (const k of ['paper', 'accent', 'ink'] as const) {
      const d = dot[k];
      if (!d) continue;
      d.style.background = toHex(theme[k]);
      d.classList.toggle('is-active', k === part);
    }
  };
  const picker = createColorPicker(
    toHex(theme.paper),
    (hex) => {
      const full = expandHex(hex) ?? hex;
      if (part === 'accent') {
        const v = parseInt(full.slice(1), 16);
        theme = { ...theme, accent: `rgba(${v >> 16}, ${(v >> 8) & 255}, ${v & 255}, ${isDark(theme) ? 0.3 : 0.35})` };
      } else if (part === 'paper') {
        theme = { ...theme, paper: full, overlay: isDark({ ...theme, paper: full }) ? 'add' : 'multiply' };
        syncBlend();
      } else theme = { ...theme, ink: full };
      paint();
      onChange(theme);
    },
    () => {},
  );
  for (const k of ['paper', 'accent', 'ink'] as const) {
    const d = document.createElement('button');
    d.type = 'button';
    d.className = 'pn-profile-dot';
    d.title = NAMES[k];
    d.setAttribute('aria-label', NAMES[k]);
    d.addEventListener('click', () => {
      // The picker opens under the tapped field; tapping it again closes the picker (the sheet stays short).
      const open = picker.el.style.display !== 'none' && part === k;
      part = k;
      picker.el.style.display = open ? 'none' : '';
      picker.set(toHex(theme[k]));
      paint();
      onResize();
    });
    dot[k] = d;
    dots.append(d);
  }
  const blend = document.createElement('div');
  blend.className = 'pn-sheet-from';
  const syncBlend = (): void => {
    for (const o of Array.from(blend.children) as HTMLElement[]) o.classList.toggle('is-active', o.dataset.v === theme.overlay);
  };
  for (const [v, text] of [
    ['multiply', 'Markers multiply'],
    ['add', 'Markers add'],
  ] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.dataset.v = v;
    b.addEventListener('click', () => {
      theme = { ...theme, overlay: v };
      syncBlend();
      onChange(theme);
    });
    blend.append(b);
  }
  syncBlend();
  paint();
  picker.el.style.display = 'none';
  panel.append(dots, picker.el, blend);
  return panel;
}

/**
 * The paper sheet: paper tiles, the profiles (page color, lines, ink) and, when `from` is given (a new page), the
 * sources that fill pages from elsewhere (files, camera, clipboard, copied pages). A new page is added as soon as a
 * paper is tapped; existing pages change only with Apply.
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
  let paper = current;
  /** Centered, and kept on screen when it grows (it scrolls past the screen height). */
  const place = (): void => {
    card.style.left = `${Math.max(8, (s.root.clientWidth - card.offsetWidth) / 2)}px`;
    card.style.top = `${Math.max(8, (s.root.clientHeight - card.offsetHeight) / 2)}px`;
  };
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
  const done = (): void => {
    s.closeSheet();
    s.lastTheme = theme;
    onPick(paper, theme);
  };
  for (const [p, name] of PAPER_CHOICES) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = `pn-sheet-tile${p === current ? ' is-current' : ''}`;
    const mini = document.createElement('div');
    mini.className = 'pn-mini';
    mini.dataset.paper = p;
    const text = document.createElement('span');
    text.textContent = name;
    tile.append(mini, text);
    tile.addEventListener('click', () => {
      paper = p;
      for (const t of Array.from(row.children)) t.classList.toggle('is-current', t === tile);
      if (from) done();
    });
    row.append(tile);
  }

  // Profiles: tap one to use it; tap the chosen custom one again to change it; + makes a new one.
  const profRow = document.createElement('div');
  profRow.className = 'pn-profiles';
  const editSlot = document.createElement('div');
  /** Index into settings.paperProfiles of the profile being edited, -1 = none. */
  let editing = -1;
  const saveProfiles = (list: PaperProfile[]): void => s.deps.updateSettings({ paperProfiles: list });
  const buildProfiles = (): void => {
    profRow.replaceChildren();
    const all = profiles(s);
    all.forEach((pr, i) => {
      const t = themeOfProfile(pr);
      const sw = profileSwatch(t, pr.name);
      const on = sameTheme(t, theme);
      sw.classList.toggle('is-active', on);
      sw.addEventListener('click', () => {
        const custom = i - BUILTIN_PROFILES.length;
        if (on && custom >= 0) {
          editing = editing === custom ? -1 : custom;
          showEditor();
          return;
        }
        theme = t;
        editing = -1;
        paint();
        buildProfiles();
        showEditor();
      });
      profRow.append(sw);
    });
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'pn-profile pn-profile-add';
    add.title = 'New profile';
    add.setAttribute('aria-label', 'New profile');
    add.textContent = '+';
    add.addEventListener('click', () => {
      const list = (s.deps.settings().paperProfiles ?? []).slice();
      list.push({ name: `Profile ${list.length + 1}`, ...theme });
      saveProfiles(list);
      editing = list.length - 1;
      buildProfiles();
      showEditor();
    });
    profRow.append(add);
  };
  const showEditor = (): void => {
    editSlot.replaceChildren();
    window.requestAnimationFrame(place);
    const list = s.deps.settings().paperProfiles ?? [];
    const pr = list[editing];
    if (!pr) return;
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'pn-theme-more pn-danger';
    del.textContent = 'Delete profile';
    del.addEventListener('click', () => {
      saveProfiles(list.filter((_, k) => k !== editing));
      editing = -1;
      theme = THEMES.light;
      paint();
      buildProfiles();
      showEditor();
    });
    editSlot.append(
      profileEditor(
        themeOfProfile(pr),
        (t) => {
        const next = (s.deps.settings().paperProfiles ?? []).slice();
        next[editing] = { ...next[editing], ...t };
        saveProfiles(next);
        theme = t;
        paint();
        buildProfiles();
        },
        () => window.requestAnimationFrame(place),
      ),
      del,
    );
  };
  buildProfiles();

  const profHead = document.createElement('div');
  profHead.className = 'pn-menu-label';
  profHead.textContent = 'Profile';
  card.append(head, row, profHead, profRow, editSlot);
  if (from) {
    const sources = document.createElement('div');
    sources.className = 'pn-sheet-from';
    const source = (text: string, run: () => Promise<void> | void, disabled = false): void => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.disabled = disabled;
      b.addEventListener('click', () => {
        s.closeSheet();
        runTask(s, async () => run());
      });
      sources.append(b);
    };
    source('Images / PDFs', () => importFromFiles(s, from));
    source('Camera', () => importFromCamera(s, from));
    source('Clipboard', () => importFromClipboard(s, from));
    const copied = getClipboard();
    source(copied.length > 1 ? `Paste ${copied.length} pages` : 'Paste page', () => pastePages(s, copied, from.col), copied.length === 0);
    card.append(sources);
  } else {
    const apply = document.createElement('button');
    apply.type = 'button';
    apply.className = 'pn-export-go';
    apply.textContent = 'Apply';
    apply.addEventListener('click', done);
    card.append(apply);
  }
  sheet.append(card);
  sheet.addEventListener('pointerdown', (ev) => {
    if (ev.target === sheet) {
      ev.preventDefault();
      s.closeSheet();
    }
  });
  s.root.append(sheet);
  place();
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

/** Is this the dark built-in profile? */
export const isDarkProfile = (t: PageTheme): boolean => profileOf(t) === 'dark';

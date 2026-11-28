import { expandHex } from './color.ts';
import { formatPaint, parsePaint } from './paint.ts';
import type { Page } from './types.ts';

/**
 * What a page looks like: its paper, the color of its lines and dots, the ink a fresh pen starts with, and how overlay
 * colors (highlighters) combine with the page: multiply darkens light paper, add lights up dark paper.
 */
export interface PageTheme {
  paper: string;
  /** CSS color of ruled lines / grid / dots. */
  accent: string;
  /** The first color of pen and feather. */
  ink: string;
  overlay: 'multiply' | 'add';
}

export const THEMES: Record<'light' | 'dark', PageTheme> = {
  light: { paper: '#ffffff', accent: 'rgba(70, 90, 130, 0.18)', ink: '#000000', overlay: 'multiply' },
  dark: { paper: '#1c1c1e', accent: 'rgba(190, 205, 235, 0.22)', ink: '#ffffff', overlay: 'add' },
};

/** The hard-coded first ink color: it follows the page (black on light, white on dark). */
export const AUTO_INK = '#000';

/** Stored in page.extra.theme: a profile name, or a full custom theme. */
export type StoredTheme = 'light' | 'dark' | PageTheme;

export function themeOf(page: Page | undefined | null): PageTheme {
  const t = page?.extra.theme as StoredTheme | undefined;
  return t === 'dark'
    ? THEMES.dark
    : t && typeof t === 'object' && typeof t.paper === 'string'
      ? { ...THEMES.light, ...t }
      : THEMES.light;
}

/** Name of the profile a theme equals, or null for a custom one. */
export function profileOf(t: PageTheme): 'light' | 'dark' | null {
  for (const k of ['light', 'dark'] as const) {
    const p = THEMES[k];
    if (p.paper === t.paper && p.accent === t.accent && p.ink === t.ink && p.overlay === t.overlay) return k;
  }
  return null;
}

/** What to keep in page.extra.theme: nothing for light, the name for dark, else the full theme. */
export const storeTheme = (t: PageTheme): StoredTheme | undefined => {
  const p = profileOf(t);
  return p === 'light' ? undefined : (p ?? t);
};

/** Dark paper by perceived luminance of its #rrggbb prefix (an unparsable paper counts as light). */
export const isDark = (t: PageTheme): boolean => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(t.paper);
  return !!m && 0.3 * parseInt(m[1], 16) + 0.59 * parseInt(m[2], 16) + 0.11 * parseInt(m[3], 16) < 110;
};

/**
 * The color a stroke is stored with: "overlay" colors become multiply or add as the page says, the default black
 * becomes the page's ink, and a glow's haze goes onto the add layer on dark paper. Short "#rgb" colors come out as
 * "#rrggbb". (A color that is none of those passes through.)
 */
export function resolvePaint(color: string, theme: PageTheme): string {
  const p = parsePaint(color);
  if (!p.hex.startsWith('#') || p.hex.length !== 7) return color;
  const auto = expandHex(AUTO_INK);
  const ink = (hex: string): string => (hex === auto ? (expandHex(theme.ink) ?? hex) : hex);
  if (p.ring) return formatPaint({ ...p, hex: ink(p.hex), ring: ink(p.ring), haze: isDark(theme) ? 'glowadd' : 'glowmul' });
  if (p.overlay) return `${p.hex}/${theme.overlay}`;
  if (p.blend === 'normal') return ink(p.hex);
  return formatPaint(p);
}

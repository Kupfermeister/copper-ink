/** Hue in degrees [0, 360), saturation and value in [0, 1]. */
export interface Hsv {
  h: number;
  s: number;
  v: number;
}

export const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** `#rgb` or `#rrggbb` (the `#` optional) as lowercase `#rrggbb`; null for anything else. */
export function expandHex(hex: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(hex.trim().toLowerCase());
  if (!m) return null;
  const h = m[1];
  return h.length === 3 ? `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}` : `#${h}`;
}

/** The nearest one-digit-per-channel color `#rgb`: palette colors are limited to these 4096. */
export function shortHex(hex: string): string | null {
  const full = expandHex(hex);
  if (!full) return null;
  const n = parseInt(full.slice(1), 16);
  const d = (s: number): string => Math.round(((n >> s) & 255) / 17).toString(16);
  return `#${d(16)}${d(8)}${d(0)}`;
}

/** Parses `#rgb` or `#rrggbb` (the `#` is optional); returns null for anything else. */
export function hexToHsv(hex: string): Hsv | null {
  const full = expandHex(hex);
  if (!full) return null;
  const n = parseInt(full.slice(1), 16);
  const r = (n >> 16) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d + 6) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return { h: h * 60, s: max > 0 ? d / max : 0, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const f = (k: number): number => {
    const x = (k + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(x, 4 - x, 1))));
  };
  return `#${[f(5), f(3), f(1)].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** `a` moved toward `b` by t in [0, 1] (both `#rrggbb`; `a` is returned when either does not parse). */
export function mixHex(a: string, b: string, t: number): string {
  const ma = expandHex(a);
  const mb = expandHex(b);
  if (!ma || !mb) return a;
  const na = parseInt(ma.slice(1), 16);
  const nb = parseInt(mb.slice(1), 16);
  const ch = (s: number): string => {
    const x = (na >> s) & 255;
    const y = (nb >> s) & 255;
    return Math.round(x + (y - x) * clamp01(t))
      .toString(16)
      .padStart(2, '0');
  };
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}

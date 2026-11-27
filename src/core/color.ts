/** Hue in degrees [0, 360), saturation and value in [0, 1]. */
export interface Hsv {
  h: number;
  s: number;
  v: number;
}

export const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** Parses `#rrggbb` (the `#` is optional); returns null for anything else. */
export function hexToHsv(hex: string): Hsv | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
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
  const ma = /^#?([0-9a-f]{6})$/i.exec(a.trim());
  const mb = /^#?([0-9a-f]{6})$/i.exec(b.trim());
  if (!ma || !mb) return a;
  const na = parseInt(ma[1], 16);
  const nb = parseInt(mb[1], 16);
  const ch = (s: number): string => {
    const x = (na >> s) & 255;
    const y = (nb >> s) & 255;
    return Math.round(x + (y - x) * clamp01(t))
      .toString(16)
      .padStart(2, '0');
  };
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}

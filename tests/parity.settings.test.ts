// Settings defaults and migration must match v0.6.0, including key order (data.json is written in it).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/settings/defaults.ts';
import { mergeSettings } from '../src/settings/migrate.ts';
import { loadReference } from './helpers/reference.ts';

const ref = loadReference();
const refMerge = ref.mergeSettings as unknown as (x: unknown) => unknown;
const fixture = (f: string) => JSON.parse(fs.readFileSync(`tests/fixtures/${f}`, 'utf8')) as unknown;

/**
 * Additions since v0.6.0 (v17-v22): gestures.oneTap, the palm switches, windowed and fingerLasso appended at the end,
 * the glow pen appended to tools and presets, the former feather's tips appended to the ballpoint's, and (v22) glow
 * colors appended to the ballpoint's colors.
 */
const V17_KEYS = ['palmAnywhere', 'palmUndoDrag', 'palmTwoFingerScroll', 'windowed', 'fingerLasso', 'paperProfiles'] as const;
type Loose = Record<string, unknown> & {
  gestures: Record<string, unknown>;
  tools: Record<string, unknown>;
  presets: Record<string, { tips: unknown[] }>;
};
function asV16(x: unknown, like: unknown): string {
  const s = structuredClone(x) as Loose;
  const r = like as Loose;
  for (const k of V17_KEYS) delete s[k];
  delete s.gestures.oneTap;
  delete s.tools.glow;
  delete s.presets.glow;
  const refTips = r.presets?.pen?.tips;
  if (s.presets?.pen && Array.isArray(refTips)) s.presets.pen.tips = s.presets.pen.tips.slice(0, refTips.length);
  const refColors = (r.presets?.pen as { colors?: unknown[] } | undefined)?.colors;
  const pen = s.presets?.pen as { colors?: unknown[] } | undefined;
  if (pen?.colors && Array.isArray(refColors)) pen.colors = pen.colors.slice(0, refColors.length);
  // v23: palette colors are short "#rgb" defaults again and tips carry their ink type: compare everything else.
  const rt = r.tools as Record<string, { color?: unknown } | undefined> | undefined;
  for (const [id, t] of Object.entries(s.tools as Record<string, { color?: unknown; tip?: Record<string, unknown> }>)) {
    if (rt?.[id] && 'color' in rt[id]) t.color = rt[id].color;
    if (t.tip) for (const k of ['ink', 'core']) delete t.tip[k];
  }
  for (const [id, pr] of Object.entries(s.presets as Record<string, { colors?: unknown; tips: Record<string, unknown>[] }>)) {
    const rc = (r.presets?.[id] as { colors?: unknown } | undefined)?.colors;
    if (rc) pr.colors = rc;
    for (const t of pr.tips) for (const k of ['ink', 'core']) delete t[k];
  }
  if (s.settingsVersion === 24) s.settingsVersion = 16;
  return JSON.stringify(s);
}

describe('settings parity with v0.6.0', () => {
  it('has the same defaults in the same key order, plus the v17 keys at the end', () => {
    expect(asV16(DEFAULT_SETTINGS, ref.DEFAULT_SETTINGS)).toBe(JSON.stringify(ref.DEFAULT_SETTINGS));
    expect(Object.keys(DEFAULT_SETTINGS.tools).at(-1)).toBe('glow');
    expect(Object.keys(DEFAULT_SETTINGS.presets).at(-1)).toBe('glow');
    expect(Object.keys(DEFAULT_SETTINGS).slice(-V17_KEYS.length)).toEqual([...V17_KEYS]);
    expect(Object.keys(DEFAULT_SETTINGS.gestures).at(-1)).toBe('oneTap');
    expect(DEFAULT_SETTINGS.settingsVersion).toBe(24);
  });

  it('v17 migration keeps saved palm values and fills in the new defaults', () => {
    const s = mergeSettings({ ...(fixture('settings-v0.6.json') as object), palmRejectionMs: 650 });
    expect(s.settingsVersion).toBe(24);
    expect(s.fingerLasso).toBe(false);
    expect(s.windowed).toBe(true);
    expect(mergeSettings({ ...s, windowed: false }).windowed).toBe(false);
    expect(s.palmRejectionMs).toBe(650);
    expect(s.gestures.oneTap).toBe('none');
    expect([s.palmAnywhere, s.palmUndoDrag, s.palmTwoFingerScroll]).toEqual([true, true, false]);
    expect(mergeSettings({ ...s, palmTwoFingerScroll: true }).palmTwoFingerScroll).toBe(true);
  });

  it('v21 moves the feather tips to the ballpoint (no duplicates) and adds the glow pen', () => {
    const saved = fixture('settings-v0.6.json') as { presets: Record<string, { tips: unknown[] }> };
    const s = mergeSettings(saved);
    const pen = s.presets.pen.tips;
    for (const t of s.presets.feather.tips) expect(pen).toContainEqual(t);
    expect(new Set(pen.map((t) => JSON.stringify(t))).size).toBe(pen.length);
    expect(s.tools.glow.inner).toBe('#f4d');
    expect(mergeSettings(s).presets.pen.tips).toEqual(pen);
  });

  const inputs: [string, () => unknown][] = [
    ['nothing saved', () => null],
    ['empty object', () => ({})],
    ['current settings (v0.6.0)', () => fixture('settings-v0.6.json')],
    ['old settings (2026-10-23)', () => fixture('settings-2026-10-23.json')],
    ['junk values', () => ({ tools: 5, debug: 'yes', stroke: null, views: [], gestures: { doubleTap: 'nope' } })],
  ];
  for (const [name, make] of inputs) {
    it(`migrates ${name} the same way`, () => {
      expect(asV16(mergeSettings(make()), refMerge(make()))).toBe(JSON.stringify(refMerge(make())));
    });
  }
});

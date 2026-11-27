// Settings defaults and migration must match v0.6.0, including key order (data.json is written in it).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/settings/defaults.ts';
import { mergeSettings } from '../src/settings/migrate.ts';
import { loadReference } from './helpers/reference.ts';

const ref = loadReference();
const refMerge = ref.mergeSettings as unknown as (x: unknown) => unknown;
const fixture = (f: string) => JSON.parse(fs.readFileSync(`tests/fixtures/${f}`, 'utf8')) as unknown;

/** v17/v18 additions: gestures.oneTap, three palm switches and windowed appended at the end; settingsVersion 16 -> 18. */
const V17_KEYS = ['palmAnywhere', 'palmUndoDrag', 'palmTwoFingerScroll', 'windowed'] as const;
function asV16(x: unknown): string {
  const s = structuredClone(x) as Record<string, unknown> & { gestures: Record<string, unknown> };
  for (const k of V17_KEYS) delete s[k];
  delete s.gestures.oneTap;
  if (s.settingsVersion === 19) s.settingsVersion = 16;
  return JSON.stringify(s);
}

describe('settings parity with v0.6.0', () => {
  it('has the same defaults in the same key order, plus the v17 keys at the end', () => {
    expect(asV16(DEFAULT_SETTINGS)).toBe(JSON.stringify(ref.DEFAULT_SETTINGS));
    expect(Object.keys(DEFAULT_SETTINGS).slice(-V17_KEYS.length)).toEqual([...V17_KEYS]);
    expect(Object.keys(DEFAULT_SETTINGS.gestures).at(-1)).toBe('oneTap');
    expect(DEFAULT_SETTINGS.settingsVersion).toBe(19);
  });

  it('v17 migration keeps saved palm values and fills in the new defaults', () => {
    const s = mergeSettings({ ...(fixture('settings-v0.6.json') as object), palmRejectionMs: 650 });
    expect(s.settingsVersion).toBe(19);
    expect(s.windowed).toBe(true);
    expect(mergeSettings({ ...s, windowed: false }).windowed).toBe(false);
    expect(s.palmRejectionMs).toBe(650);
    expect(s.gestures.oneTap).toBe('none');
    expect([s.palmAnywhere, s.palmUndoDrag, s.palmTwoFingerScroll]).toEqual([true, true, false]);
    expect(mergeSettings({ ...s, palmTwoFingerScroll: true }).palmTwoFingerScroll).toBe(true);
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
      expect(asV16(mergeSettings(make()))).toBe(JSON.stringify(refMerge(make())));
    });
  }
});

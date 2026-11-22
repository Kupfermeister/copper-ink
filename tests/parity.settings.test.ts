// Settings defaults and migration must match v0.6.0, including key order (data.json is written in it).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/settings/defaults.ts';
import { mergeSettings } from '../src/settings/migrate.ts';
import { loadReference } from './helpers/reference.ts';

const ref = loadReference();
const refMerge = ref.mergeSettings as unknown as (x: unknown) => unknown;
const fixture = (f: string) => JSON.parse(fs.readFileSync(`tests/fixtures/${f}`, 'utf8')) as unknown;

describe('settings parity with v0.6.0', () => {
  it('has the same defaults in the same key order', () => {
    expect(JSON.stringify(DEFAULT_SETTINGS)).toBe(JSON.stringify(ref.DEFAULT_SETTINGS));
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
      expect(JSON.stringify(mergeSettings(make()))).toBe(JSON.stringify(refMerge(make())));
    });
  }
});

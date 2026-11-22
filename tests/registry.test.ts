// Tool specs (tools layer) and the tool defaults (settings layer) must stay in step.
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/settings/defaults.ts';
import { TOOL_SPECS } from '../src/tools/builtin.ts';

describe('tool registry', () => {
  it('has tool defaults for every tool with saved options, in toolbar order', () => {
    const withOptions = TOOL_SPECS.map((s) => s.id).filter((id) => id in DEFAULT_SETTINGS.tools);
    expect(Object.keys(DEFAULT_SETTINGS.tools)).toEqual(withOptions);
    expect(Object.keys(DEFAULT_SETTINGS.presets)).toEqual(withOptions);
  });

  it('has unique tool ids', () => {
    const ids = TOOL_SPECS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

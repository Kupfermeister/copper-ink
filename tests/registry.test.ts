// Tool specs (tools layer) and the tool defaults (settings layer) must stay in step.
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/settings/defaults.ts';
import { TOOL_SPECS } from '../src/tools/builtin.ts';

describe('tool registry', () => {
  it('has tool defaults for every tool with saved options, in toolbar order', () => {
    // Saved key order is v0.6.0's: the retired feather keeps its place, tools added since come last (glow, retired in
    // v22 too: its colors are the ballpoint's glow colors).
    const ids = new Set(TOOL_SPECS.map((s) => s.id));
    const saved = ['pen', 'feather', 'highlighter', 'fill', 'eraser', 'lasso', 'objects', 'glow'];
    expect(Object.keys(DEFAULT_SETTINGS.tools)).toEqual(saved);
    expect(Object.keys(DEFAULT_SETTINGS.presets)).toEqual(saved);
    const retired = ['feather', 'glow'];
    for (const id of saved) expect(ids.has(id)).toBe(!retired.includes(id));
  });

  it('has unique tool ids', () => {
    const ids = TOOL_SPECS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

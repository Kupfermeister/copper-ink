// @vitest-environment jsdom
// Smoke + DOM parity: the v0.6.0 bundle and the rebuild run onload against the same stub `obsidian`
// and fake app (tests/helpers/obsidianStub.ts), then open the same note and render the settings tab.
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import * as obsidian from './helpers/obsidianStub.ts';
import { App, Notice, Plugin, PluginSettingTab, TFile, WorkspaceLeaf, createApp, recordsOf } from './helpers/obsidianStub.ts';
import type { Manifest } from './helpers/obsidianStub.ts';
import { brand, diffTrees, tree } from './helpers/domTree.ts';
import { loadReferencePlugin } from './helpers/reference.ts';
import CopperInkPlugin from '../src/main.ts';
import { newDocData } from '../src/core/doc.ts';
import { encodeDoc } from '../src/storage/encode.ts';
import { VERSION_TAG } from '../src/version.ts';

type PluginCtor = new (app: App, manifest: Manifest) => Plugin;
const RefPlugin = loadReferencePlugin(obsidian) as unknown as PluginCtor;
const NewPlugin = CopperInkPlugin as unknown as PluginCtor;
const FIXTURE: unknown = JSON.parse(fs.readFileSync('tests/fixtures/settings-v0.6.json', 'utf8'));
const MANIFEST: Manifest = { id: 'smoke-test', name: 'Smoke test', version: '0.6.0', minAppVersion: '1.5.0' };
const NOTE_PATH = 'Folder/Note 1.ink';

interface Booted { app: App; plugin: Plugin; notices: string[]; errors: string[] }

async function boot(Ctor: PluginCtor): Promise<Booted> {
  Notice.shown.length = 0;
  const errors: string[] = [];
  const onError = (e: ErrorEvent) => errors.push(e.message);
  window.addEventListener('error', onError);
  const app = createApp(FIXTURE);
  const plugin = new Ctor(app, MANIFEST);
  await plugin.load();
  window.removeEventListener('error', onError);
  return { app, plugin, notices: [...Notice.shown], errors };
}

function shutdown(b: Booted): void {
  b.plugin.unload();
  b.app.destroy();
}

const settle = async (ms = 250): Promise<void> => {
  for (let t = 0; t < ms; t += 25) await new Promise((r) => setTimeout(r, 25));
};

afterEach(() => {
  document.body.replaceChildren();
});

describe('onload registrations', () => {
  it('registers the same commands, ribbon, view, extensions and events', async () => {
    const ref = await boot(RefPlugin);
    const neu = await boot(NewPlugin);
    const r = recordsOf(ref.plugin);
    const n = recordsOf(neu.plugin);
    const cmds = (x: typeof r) => x.commands.map((c) => ({ id: c.id, name: brand(c.name), icon: c.icon }));
    expect(cmds(n)).toEqual(cmds(r));
    expect(n.ribbons.map((x) => [x.icon, brand(x.title)])).toEqual(r.ribbons.map((x) => [x.icon, brand(x.title)]));
    expect(r.views).toEqual(['pencil-notes-view']);
    expect(n.views).toEqual(['copper-ink-view']);
    expect(r.extensions).toEqual([{ exts: ['ink'], type: 'pencil-notes-view' }]);
    expect(n.extensions).toEqual([{ exts: ['ink'], type: 'copper-ink-view' }]);
    expect(n.domEvents).toEqual(r.domEvents);
    expect(n.settingTabs.length).toBe(r.settingTabs.length);
    expect(n.settingTabs[0]).toBeInstanceOf(PluginSettingTab);
    expect(n.saved).toEqual(r.saved);
    expect(ref.notices).toEqual([]);
    expect(neu.notices).toEqual([`Copper Ink ${VERSION_TAG}`]);
    expect([...ref.errors, ...neu.errors]).toEqual([]);
    shutdown(ref);
    shutdown(neu);
  });

  it('adds the same file-menu item for folders', async () => {
    const items = async (Ctor: PluginCtor) => {
      const b = await boot(Ctor);
      const folder = await b.app.vault.createFolder('Folder');
      const menu = new obsidian.Menu();
      b.app.workspace.trigger('file-menu', menu, folder);
      const out = menu.items.map((i) => [brand(i.title), i.icon]);
      shutdown(b);
      return out;
    };
    expect(await items(NewPlugin)).toEqual(await items(RefPlugin));
  });
});

/** Opens the note in a new leaf and snapshots the preview (view content) and the editor (body). */
async function openNote(Ctor: PluginCtor, text: string) {
  const b = await boot(Ctor);
  const file = await b.app.vault.create(NOTE_PATH, text);
  expect(file).toBeInstanceOf(TFile);
  const leaf: WorkspaceLeaf = b.app.workspace.getLeaf();
  await leaf.openFile(file);
  await settle();
  const view = leaf.view as unknown as obsidian.ItemView;
  // v0.6.0 put the editor over the whole window; it now always sits in the tab (compared as if it were on the body).
  const inTab = Array.from(view.contentEl.querySelectorAll(':scope > .pn-editor'));
  const skip = (e: Element) => e.classList.contains('pn-version-label') || inTab.includes(e);
  const editorRoots = inTab.length
    ? inTab
    : Array.from(document.body.children).filter(
        (e) => !e.classList.contains('workspace') && !e.classList.contains('modal-container'),
      );
  const snap = {
    viewType: view.getViewType(),
    displayText: view.getDisplayText(),
    contentClasses: Array.from(view.contentEl.classList)
      .filter((c) => c !== 'pn-has-windowed')
      .sort(),
    preview: tree(view.contentEl, skip),
    editor: editorRoots.map((e) => tree(e, skip)),
    versionLabels: document.querySelectorAll('.pn-version-label').length,
  };
  await leaf.detach();
  await settle(50);
  const savedNote = await b.app.vault.read(file);
  shutdown(b);
  return { snap, savedNote, settingsAfter: b.app.pluginData, notices: [...Notice.shown] };
}

/**
 * Editor DOM changes made on purpose since v0.6.0: the debug panel opens with debug mode (so its stats fill in), its
 * palm time slider moved to the settings only, and the top right corner holds the notes tree.
 */
const INTENDED = [
  /pre\.pn-debug-stats text: /,
  // Debug tuning sliders changed (palm time moved to settings, additive darkening went with true additive ink).
  /details\.pn-debug-tuning\[1\]\//,
  // The feather (v21) and then the glow pen (v22) are gone: the tool buttons after the ballpoint move up by one.
  /pn-glass\.pn-toolbar\[0\]\/div\.pn-toolbar-scroll\[0\]\/div\.pn-group\[[1-8]\](\/button\.pn-btn\.pn-tool|: button\.pn-btn\.pn-tool -> \(none\))/,
  // The ballpoint's colors gained glow colors (v22).
  /pn-subbar\.pn-toolbar\[0\]\/div\.pn-toolbar-scroll\[0\]\/div\.pn-group\[\d+\]: (button\.pn-add\.pn-btn -> div\.pn-swatch-hit|\(none\) -> (button\.pn-add\.pn-btn|div\.pn-swatch-hit))/,
  // The ballpoint has the feather's chisel as a second tip, and tip buttons carry their size.
  /pn-subbar\.pn-toolbar\[0\]\/div\.pn-toolbar-scroll\[2\]/,
  // The selection bar gained Duplicate and Delete markers.
  /div\.pn-selbar\[[12]\]: \(none\) -> button\.pn-selbar-btn/,
  /div\.pn-topbar\[2\]: div\.pn-topbar-spacer -> div\.pn-topbar-corner\.pn-topbar-spacer/,
  // v23: the editor always sits in its tab, without the back button.
  /^: div\.pn-editor -> div\.pn-editor\.pn-windowed$/,
  /div\.pn-topbar\[\d+\](\/|: )(div\.pn-btn\.pn-back|.*-> )/,
  // v23: palette colors are short "#rgb" defaults.
  /div\.pn-swatch-hit attrs: aria-label=Color #[0-9a-f]+ title=Color #[0-9a-f]+ /,
];

/** Saved settings as v0.6.0 would write them: without the v17 keys (oneTap, palm switches), version 16. */
function withoutV17(x: unknown, like: unknown): unknown {
  if (Array.isArray(x)) {
    // The ballpoint's tip list grew by the former feather's tips (v21), its colors by glow colors (v22): compare only
    // the v0.6.0 part.
    const n = Array.isArray(like) ? like.length : x.length;
    return x.slice(0, n).map((v, i) => withoutV17(v, Array.isArray(like) ? like[i] : undefined));
  }
  if (typeof x !== 'object' || x === null) return x;
  const ref = (typeof like === 'object' && like !== null ? like : {}) as Record<string, unknown>;
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x)) {
    if (['palmAnywhere', 'palmUndoDrag', 'palmTwoFingerScroll', 'oneTap', 'windowed', 'fingerLasso', 'paperProfiles', 'glow', 'ink', 'core'].includes(k)) continue;
    // v23 drops the old palette for short "#rgb" defaults: colors are not compared.
    if ((k === 'color' || k === 'colors') && k in ref) o[k] = ref[k];
    else o[k] = k === 'settingsVersion' && v === 25 ? 16 : withoutV17(v, ref[k]);
  }
  return o;
}

describe('ink view DOM parity', () => {
  it.each([
    ['pages', encodeDoc(newDocData('pages', 'lined'))],
    ['canvas', encodeDoc(newDocData('canvas', 'grid'))],
  ])('opens the same view and editor structure on the same %s note', async (_layout, text) => {
    const ref = await openNote(RefPlugin, text);
    const neu = await openNote(NewPlugin, text);
    expect(neu.snap.viewType).toBe('copper-ink-view');
    expect(ref.snap.viewType).toBe('pencil-notes-view');
    expect(neu.snap.displayText).toBe(ref.snap.displayText);
    expect(neu.snap.contentClasses).toEqual(ref.snap.contentClasses);
    expect(ref.snap.editor.length).toBeGreaterThan(0);
    // The version shows in the Options menu only (no label in the toolbar any more).
    expect(neu.snap.versionLabels).toBe(0);
    expect(ref.snap.versionLabels).toBe(0);
    expect(diffTrees(ref.snap.preview, neu.snap.preview).filter((d) => !d.includes(".pn-has-windowed"))).toEqual([]);
    expect(neu.snap.editor.length).toBe(ref.snap.editor.length);
    ref.snap.editor.forEach((t, i) => expect(diffTrees(t, neu.snap.editor[i]).filter((d) => !INTENDED.some((re) => re.test(d)))).toEqual([]));
    // Closing the leaf leaves the same note bytes and remembered view state.
    expect(neu.savedNote).toBe(ref.savedNote);
    expect(withoutV17(neu.settingsAfter, ref.settingsAfter)).toEqual(ref.settingsAfter);
  });
});

/** The settings tab as rows: headings, names, descriptions and control kinds. */
function settingsRows(tab: PluginSettingTab): { header: string[]; rows: unknown[] } {
  tab.display();
  const header: string[] = [];
  const rows: unknown[] = [];
  for (const el of Array.from(tab.containerEl.children)) {
    if (!el.classList.contains('setting-item')) {
      header.push(`${el.tagName.toLowerCase()}: ${el.textContent ?? ''}`);
      continue;
    }
    const controls = Array.from(el.querySelector('.setting-item-control')?.children ?? []).map((c) => {
      const opts = Array.from(c.querySelectorAll('option')).map((o) => `${o.value}=${o.textContent ?? ''}`);
      const input = c as HTMLInputElement;
      const range = input.type === 'range' ? `${input.min}..${input.max}/${input.step}=${input.value}` : '';
      const value = c.tagName === 'SELECT' || input.type === 'text' ? `=${input.value}` : '';
      return [c.tagName.toLowerCase(), c.className, input.type ?? '', range, value, input.placeholder ?? '', ...opts].join('|');
    });
    rows.push({
      heading: el.classList.contains('setting-item-heading'),
      name: brand(el.querySelector('.setting-item-name')?.textContent ?? ''),
      desc: brand(el.querySelector('.setting-item-description')?.textContent ?? ''),
      controls,
    });
  }
  return { header, rows };
}

describe('settings tab parity', () => {
  it('renders the same sections and settings (plus the new version header)', async () => {
    const ref = await boot(RefPlugin);
    const neu = await boot(NewPlugin);
    const r = settingsRows(recordsOf(ref.plugin).settingTabs[0]);
    const n = settingsRows(recordsOf(neu.plugin).settingTabs[0]);
    expect(r.header).toEqual([]);
    expect(n.header.length).toBe(1);
    expect(n.header[0]).toContain('Copper Ink');
    expect(n.header[0]).toContain(VERSION_TAG);
    // v17: the palm size slider (now automatic, tuned in the debug panel) gave way to three palm switches.
    // v23: the editor is always inside its tab (no switch any more).
    const NEW_ROWS = [
      'Block touches anywhere after writing',
      'Undo palm drags',
      'Scroll with two fingers only',
    ];
    const name = (row: unknown): string => (row as { name: string }).name;
    expect(n.rows.filter((row) => NEW_ROWS.includes(name(row))).map(name)).toEqual(NEW_ROWS);
    const DEBUG_DESC = 'Shows the debug panel in the editor. Same switch as Options → Debug panel; closing the panel turns it off.';
    const old = (row: unknown): unknown =>
      name(row) === 'Debug mode' ? { ...(row as object), desc: 'Adds a debug panel to the writing toolbar (reopen the note).' } : row;
    expect(n.rows.some((row) => (row as { desc: string }).desc === DEBUG_DESC)).toBe(true);
    expect(n.rows.filter((row) => !NEW_ROWS.includes(name(row))).map(old)).toEqual(r.rows.filter((row) => name(row) !== 'Palm size'));
    const headings = (x: typeof r) => x.rows.filter((row) => (row as { heading: boolean }).heading);
    expect(headings(n).length).toBeGreaterThanOrEqual(3);
    shutdown(ref);
    shutdown(neu);
  });
});

// WINDOWED (experimental, v18): delete this block together with the feature.
describe('tab editor', () => {
  it('always opens inside the tab, whatever the old windowed setting says', async () => {
    const b = await boot(NewPlugin);
    const plugin = b.plugin as unknown as { updateSettings(p: Record<string, unknown>): void };
    plugin.updateSettings({ windowed: false });
    const file = await b.app.vault.create(NOTE_PATH, encodeDoc(newDocData('pages', 'lined')));
    const leaf: WorkspaceLeaf = b.app.workspace.getLeaf();
    await leaf.openFile(file);
    await settle();
    const view = leaf.view as unknown as obsidian.ItemView;
    expect(view.contentEl.querySelector('.pn-editor.pn-windowed')).not.toBeNull();
    expect(document.body.classList.contains('pn-editing')).toBe(false);
    expect(view.contentEl.querySelector('.pn-back')).toBeNull();
    await leaf.detach();
    await settle(50);
    shutdown(b);
  });
});

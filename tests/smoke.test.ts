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
  const skip = (e: Element) => e.classList.contains('pn-version-label');
  const view = leaf.view as unknown as obsidian.ItemView;
  const editorRoots = Array.from(document.body.children).filter(
    (e) => !e.classList.contains('workspace') && !e.classList.contains('modal-container'),
  );
  const snap = {
    viewType: view.getViewType(),
    displayText: view.getDisplayText(),
    contentClasses: Array.from(view.contentEl.classList).sort(),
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
    expect(neu.snap.versionLabels).toBe(1);
    expect(ref.snap.versionLabels).toBe(0);
    expect(diffTrees(ref.snap.preview, neu.snap.preview)).toEqual([]);
    expect(neu.snap.editor.length).toBe(ref.snap.editor.length);
    ref.snap.editor.forEach((t, i) => expect(diffTrees(t, neu.snap.editor[i])).toEqual([]));
    // Closing the leaf leaves the same note bytes and remembered view state.
    expect(neu.savedNote).toBe(ref.savedNote);
    expect(neu.settingsAfter).toEqual(ref.settingsAfter);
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
    expect(n.rows).toEqual(r.rows);
    const headings = (x: typeof r) => x.rows.filter((row) => (row as { heading: boolean }).heading);
    expect(headings(n).length).toBeGreaterThanOrEqual(3);
    shutdown(ref);
    shutdown(neu);
  });
});

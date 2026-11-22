// Settings tab: a heading per registered section, then its fields in order.
import { PluginSettingTab } from 'obsidian';
import type { App, Plugin } from 'obsidian';
import type { Settings } from '../types.ts';
import { SETTINGS_SECTIONS } from '../sections/index.ts';
import type { FieldDescriptor } from '../sections/index.ts';
import {
  renderDropdown,
  renderHeading,
  renderSlider,
  renderText,
  renderToggle,
} from './fields.ts';
import type { FieldContext, SettingsPatch } from './fields.ts';
import { renderCustom, renderVersionHeader } from './custom.ts';

/** What the tab needs from the plugin. */
export interface SettingsHost extends Plugin {
  settings: Settings;
  updateSettings(patch: SettingsPatch): unknown;
}

function renderField(ctx: FieldContext, f: FieldDescriptor): void {
  switch (f.kind) {
    case 'dropdown':
      renderDropdown(ctx, f);
      break;
    case 'text':
      renderText(ctx, f);
      break;
    case 'slider':
      renderSlider(ctx, f);
      break;
    case 'toggle':
      renderToggle(ctx, f);
      break;
    case 'custom':
      renderCustom(ctx, f);
      break;
  }
}

export class SettingsTab extends PluginSettingTab {
  plugin: SettingsHost;

  constructor(app: App, plugin: SettingsHost) {
    super(app, plugin);
    this.plugin = plugin;
  }

  override display(): void {
    const containerEl = this.containerEl;
    containerEl.empty();
    const ctx: FieldContext = {
      containerEl,
      settings: this.plugin.settings,
      update: (patch) => this.plugin.updateSettings(patch),
    };
    renderVersionHeader(containerEl);
    for (const section of SETTINGS_SECTIONS) {
      renderHeading(ctx, section.heading);
      for (const f of section.fields) renderField(ctx, f);
    }
  }
}

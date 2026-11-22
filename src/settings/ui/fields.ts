// Generic renderers: one obsidian Setting row per declarative field descriptor.
import { Setting } from 'obsidian';
import type { Settings } from '../types.ts';
import type {
  DropdownField,
  SliderField,
  TextField,
  ToggleField,
} from '../sections/index.ts';

export type SettingsPatch = Partial<Settings>;
export type UpdateSettings = (patch: SettingsPatch) => unknown;

export interface FieldContext {
  containerEl: HTMLElement;
  settings: Settings;
  update: UpdateSettings;
}

/** Current value of a field's key; the descriptor's kind says which type it holds. */
function valueOf<T>(settings: Settings, key: string): T {
  return (settings as unknown as Record<string, unknown>)[key] as T;
}

function patchOf(key: string, value: unknown): SettingsPatch {
  return { [key]: value } as SettingsPatch;
}

/** Name, then setDesc only when the descriptor has one. */
function row(ctx: FieldContext, name: string, desc: string | undefined): Setting {
  const s = new Setting(ctx.containerEl).setName(name);
  if (desc !== undefined) s.setDesc(desc);
  return s;
}

export function renderHeading(ctx: FieldContext, heading: string): void {
  new Setting(ctx.containerEl).setName(heading).setHeading();
}

export function renderDropdown(ctx: FieldContext, f: DropdownField): void {
  row(ctx, f.name, f.desc).addDropdown((s) =>
    s
      .addOptions({ ...f.options })
      .setValue(valueOf<string>(ctx.settings, f.key))
      .onChange((a) => ctx.update(patchOf(f.key, a))),
  );
}

export function renderText(ctx: FieldContext, f: TextField): void {
  row(ctx, f.name, f.desc).addText((s) => {
    if (f.placeholder !== undefined) s.setPlaceholder(f.placeholder);
    s.setValue(valueOf<string>(ctx.settings, f.key)).onChange((a) => ctx.update(patchOf(f.key, a)));
  });
}

// Bundle's slider helper always calls setDesc, even with no description.
export function renderSlider(ctx: FieldContext, f: SliderField): void {
  new Setting(ctx.containerEl)
    .setName(f.name)
    .setDesc(f.desc ?? '')
    .addSlider((p) =>
      p
        .setLimits(f.min, f.max, f.step)
        .setValue(valueOf<number>(ctx.settings, f.key))
        .setDynamicTooltip()
        .onChange((m) => ctx.update(patchOf(f.key, m))),
    );
}

export function renderToggle(ctx: FieldContext, f: ToggleField): void {
  row(ctx, f.name, f.desc).addToggle((s) =>
    s.setValue(valueOf<boolean>(ctx.settings, f.key)).onChange((a) => ctx.update(patchOf(f.key, a))),
  );
}

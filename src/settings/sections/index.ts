// THE settings section list, in settings-tab order. Each section file owns its
// keys' default values and the declarative field descriptors rendered here;
// settings/ui/tab.ts renders them generically (one heading per section, then
// its fields in order). The saved key order is NOT decided here but by the
// single DEFAULT_SETTINGS literal in settings/defaults.ts.
import { notesSection } from './notes.ts';
import { inputSection } from './input.ts';
import { debugSection } from './debug.ts';

interface FieldBase<K extends string> {
  key: K;
  name: string;
  /** setDesc is only called when present (sliders always pass one). */
  desc?: string;
}

/** Setting.addDropdown().addOptions(options); value written as-is. */
export interface DropdownField<K extends string = string> extends FieldBase<K> {
  kind: 'dropdown';
  options: Readonly<Record<string, string>>;
}

/** Setting.addText(), optional placeholder. */
export interface TextField<K extends string = string> extends FieldBase<K> {
  kind: 'text';
  placeholder?: string;
}

/** Setting.addSlider().setLimits(min, max, step).setDynamicTooltip(). */
export interface SliderField<K extends string = string> extends FieldBase<K> {
  kind: 'slider';
  min: number;
  max: number;
  step: number;
}

/** Setting.addToggle(). */
export interface ToggleField<K extends string = string> extends FieldBase<K> {
  kind: 'toggle';
}

/** A widget that does not fit a field kind; rendered by settings/ui/custom.ts by id. */
export interface CustomField {
  kind: 'custom';
  id: string;
}

export type FieldDescriptor<K extends string = string> =
  | DropdownField<K>
  | TextField<K>
  | SliderField<K>
  | ToggleField<K>
  | CustomField;

export interface SettingsSection<K extends string = string> {
  id: string;
  /** Text of the setHeading() row that opens the section. */
  heading: string;
  fields: readonly FieldDescriptor<K>[];
}

// Bundle tab order: Notes, Input, Debug. The Ink and Tools sections only own
// defaults (no visible fields), so they are not listed and render no heading.
export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  notesSection,
  inputSection,
  debugSection,
];

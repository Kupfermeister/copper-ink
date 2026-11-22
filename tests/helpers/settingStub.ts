// `Setting` and its value components, with Obsidian's DOM classes (setting-item, -info, -name,
// -description, -control) so a rendered tab can be read back as a tree.

type Change<T> = (v: T) => unknown;

abstract class ValueComponent<T, E extends HTMLElement> {
  protected handler: Change<T> | null = null;
  constructor(public el: E) {}
  abstract getValue(): T;
  abstract setValue(v: T): this;
  onChange(cb: Change<T>): this { this.handler = cb; return this; }
  setDisabled(d: boolean): this { this.el.toggleAttribute('disabled', d); return this; }
  setTooltip(t: string): this { this.el.setAttribute('aria-label', t); return this; }
  then(cb: (c: this) => unknown): this { cb(this); return this; }
}

export class TextComponent extends ValueComponent<string, HTMLInputElement> {
  get inputEl(): HTMLInputElement { return this.el; }
  constructor(parent: HTMLElement) {
    super(parent.createEl('input', { type: 'text' }) as HTMLInputElement);
    this.el.addEventListener('input', () => this.handler?.(this.el.value));
  }
  getValue(): string { return this.el.value; }
  setValue(v: string): this { this.el.value = v; return this; }
  setPlaceholder(p: string): this { this.el.placeholder = p; return this; }
}

export class DropdownComponent extends ValueComponent<string, HTMLSelectElement> {
  get selectEl(): HTMLSelectElement { return this.el; }
  constructor(parent: HTMLElement) {
    super(parent.createEl('select', { cls: 'dropdown' }) as HTMLSelectElement);
    this.el.addEventListener('change', () => this.handler?.(this.el.value));
  }
  addOption(value: string, text: string): this {
    this.el.createEl('option', { value, text });
    return this;
  }
  addOptions(o: Record<string, string>): this {
    for (const [k, v] of Object.entries(o)) this.addOption(k, v);
    return this;
  }
  getValue(): string { return this.el.value; }
  setValue(v: string): this { this.el.value = v; return this; }
}

export class SliderComponent extends ValueComponent<number, HTMLInputElement> {
  get sliderEl(): HTMLInputElement { return this.el; }
  constructor(parent: HTMLElement) {
    super(parent.createEl('input', { type: 'range', cls: 'slider' }) as HTMLInputElement);
    this.el.addEventListener('input', () => this.handler?.(Number(this.el.value)));
  }
  setLimits(min: number, max: number, step: number | 'any'): this {
    this.el.min = String(min);
    this.el.max = String(max);
    this.el.step = String(step);
    return this;
  }
  setDynamicTooltip(): this { return this; }
  setInstant(): this { return this; }
  getValue(): number { return Number(this.el.value); }
  setValue(v: number): this { this.el.value = String(v); return this; }
}

export class ToggleComponent extends ValueComponent<boolean, HTMLDivElement> {
  get toggleEl(): HTMLDivElement { return this.el; }
  private on = false;
  constructor(parent: HTMLElement) {
    super(parent.createDiv({ cls: 'checkbox-container' }) as HTMLDivElement);
    this.el.createEl('input', { type: 'checkbox' });
    this.el.addEventListener('click', () => {
      this.setValue(!this.on);
      this.handler?.(this.on);
    });
  }
  getValue(): boolean { return this.on; }
  setValue(v: boolean): this {
    this.on = v;
    this.el.classList.toggle('is-enabled', v);
    return this;
  }
}

export class ButtonComponent {
  buttonEl: HTMLButtonElement;
  constructor(parent: HTMLElement) { this.buttonEl = parent.createEl('button') as HTMLButtonElement; }
  setButtonText(t: string): this { this.buttonEl.textContent = t; return this; }
  setIcon(i: string): this { this.buttonEl.dataset.icon = i; return this; }
  setCta(): this { this.buttonEl.classList.add('mod-cta'); return this; }
  setWarning(): this { this.buttonEl.classList.add('mod-warning'); return this; }
  setTooltip(t: string): this { this.buttonEl.setAttribute('aria-label', t); return this; }
  setDisabled(d: boolean): this { this.buttonEl.disabled = d; return this; }
  onClick(cb: (e: MouseEvent) => unknown): this { this.buttonEl.addEventListener('click', cb); return this; }
}

export class Setting {
  settingEl: HTMLElement;
  infoEl: HTMLElement;
  nameEl: HTMLElement;
  descEl: HTMLElement;
  controlEl: HTMLElement;
  components: unknown[] = [];
  constructor(containerEl: HTMLElement) {
    this.settingEl = containerEl.createDiv({ cls: 'setting-item' });
    this.infoEl = this.settingEl.createDiv({ cls: 'setting-item-info' });
    this.nameEl = this.infoEl.createDiv({ cls: 'setting-item-name' });
    this.descEl = this.infoEl.createDiv({ cls: 'setting-item-description' });
    this.controlEl = this.settingEl.createDiv({ cls: 'setting-item-control' });
  }
  setName(n: string | DocumentFragment): this {
    this.nameEl.empty();
    this.nameEl.append(n);
    return this;
  }
  setDesc(d: string | DocumentFragment): this {
    this.descEl.empty();
    this.descEl.append(d);
    return this;
  }
  setHeading(): this { this.settingEl.classList.add('setting-item-heading'); return this; }
  setClass(c: string): this { this.settingEl.classList.add(c); return this; }
  setTooltip(t: string): this { this.nameEl.setAttribute('aria-label', t); return this; }
  setDisabled(d: boolean): this { this.settingEl.classList.toggle('is-disabled', d); return this; }
  then(cb: (s: this) => unknown): this { cb(this); return this; }
  private add<C>(c: C, cb: (c: C) => unknown): this {
    this.components.push(c);
    cb(c);
    return this;
  }
  addText(cb: (c: TextComponent) => unknown): this { return this.add(new TextComponent(this.controlEl), cb); }
  addTextArea(cb: (c: TextComponent) => unknown): this { return this.add(new TextComponent(this.controlEl), cb); }
  addDropdown(cb: (c: DropdownComponent) => unknown): this { return this.add(new DropdownComponent(this.controlEl), cb); }
  addSlider(cb: (c: SliderComponent) => unknown): this { return this.add(new SliderComponent(this.controlEl), cb); }
  addToggle(cb: (c: ToggleComponent) => unknown): this { return this.add(new ToggleComponent(this.controlEl), cb); }
  addButton(cb: (c: ButtonComponent) => unknown): this { return this.add(new ButtonComponent(this.controlEl), cb); }
  addExtraButton(cb: (c: ButtonComponent) => unknown): this { return this.add(new ButtonComponent(this.controlEl), cb); }
}

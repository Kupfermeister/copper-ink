// Widgets that do not fit a field kind: the version header and `kind: 'custom'` fields by id.
import { VERSION_SEMVER, VERSION_TAG } from '../../version.ts';
import type { CustomField } from '../sections/index.ts';
import type { FieldContext } from './fields.ts';

/** "Copper Ink" title with the build tag and semver in a small muted span. */
export function renderVersionHeader(containerEl: HTMLElement): void {
  const h = containerEl.createEl('h2', { text: 'Copper Ink' });
  const tag = h.createSpan({ cls: 'pn-version-tag', text: ` ${VERSION_TAG} · v${VERSION_SEMVER}` });
  tag.style.fontSize = 'var(--font-ui-small)';
  tag.style.color = 'var(--text-muted)';
  tag.style.fontWeight = 'normal';
  tag.style.marginLeft = '0.5em';
}

type CustomRenderer = (ctx: FieldContext) => void;

// The bundle's tab has no custom rows yet; ids registered here render in field order.
const CUSTOM_WIDGETS: Record<string, CustomRenderer> = {};

export function renderCustom(ctx: FieldContext, f: CustomField): void {
  CUSTOM_WIDGETS[f.id]?.(ctx);
}

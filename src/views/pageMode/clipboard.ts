import type { Page } from '../../core/types.ts';

/** Pages copied here can be pasted into any note while the app runs. */
let clipboard: Page[] = [];

export function getClipboard(): Page[] {
  return clipboard;
}

export function setClipboard(pages: Page[]): void {
  clipboard = pages;
}

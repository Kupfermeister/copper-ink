// What the editor knows of the vault: the open tabs and the folders with handwritten notes (the notes tree uses it).
export interface BrowserTab {
  id: string;
  title: string;
  active: boolean;
}

export interface BrowserEntry {
  name: string;
  path: string;
}

export interface BrowserListing {
  parent: string | null;
  folders: BrowserEntry[];
  notes: BrowserEntry[];
}

/** A vault folder with the handwritten notes in it and below it (folders without any are left out). */
export interface BrowserFolder {
  name: string;
  path: string;
  folders: BrowserFolder[];
  notes: BrowserEntry[];
}

/** What the browser sheet needs from the host: the open tabs and the vault's folders/notes. */
export interface BrowserFiles {
  tabs(): BrowserTab[];
  activate(id: string): void;
  closeTab(id: string): void;
  newTab(folder: string): void;
  list(folder: string): BrowserListing;
  open(path: string, newTab: boolean): void;
  newNote(folder: string): void;
  /** The whole vault as a tree (for the corner browser). */
  tree?(): BrowserFolder;
  /** Path of the note open in this editor. */
  current?: string;
}

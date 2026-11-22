# Copper Ink

<!-- version -->![version](https://img.shields.io/badge/version-IndigoPersimmon24-3e63dd) `0.6.4`<!-- /version -->

Handwritten notes for Apple Pencil in Obsidian: pages or an endless canvas, pen, feather, highlighter,
eraser, lasso, undo/redo. Notes are compact `.ink` files. Runs on iPad, iPhone and desktop.
This is the rebuilt successor of Pencil Notes v0.6.0 (TealMango20): same features, clean TypeScript.

## Use

```sh
npm install
npm run dev                  # watch + deploy to the Obbi vault on save (no version bump)
npm run ship -- "summary"    # check, build, name the release, deploy, commit, tag, push, GitHub release
```

Every release gets a name like `BlueMango6` (random color + fruit, release counter). It appears in the
manifest, the load notice, the settings header, the toolbar, the console, the tag and the release.

## Docs

- [ARCHITECTURE.md](ARCHITECTURE.md): layers, import rules, how to add a tool, mode or setting
- [TESTING.md](TESTING.md): manual on-device checklist
- [CLAUDE.md](CLAUDE.md): rules for AI-assisted changes

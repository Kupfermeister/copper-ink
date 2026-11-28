# Architecture

Copper Ink is an Obsidian plugin (desktop, iPad and iPhone, `isDesktopOnly: false`) for handwritten notes stored
as compact `.ink` files. It was rebuilt from the Pencil Notes v0.6.0 bundle, and `reference/` holds that bundle.
The parity tests in `tests/parity.*` run new and old code side by side.

## Layers

Dependencies point down only. A file may import from its own layer or a lower one. ESLint
(`import-x/no-restricted-paths`) enforces this, and so does `tsconfig.core.json`, which typechecks the pure layer
without DOM types.

| rank | folder | holds | may use |
|---|---|---|---|
| 0 | `src/core/`, `src/settings/*.ts`, `src/settings/sections/`, `src/version.ts` | doc model, layout, geometry, ink math (spline, fit, trace), commands, undo/redo history, settings type, defaults, migration | nothing else: no DOM, no obsidian |
| 1 | `src/storage/` | `.ink` format: range coder, codec, encode and decode, legacy format 1 (fflate), PDF parsing | core |
| 2 | `src/render/` | canvas drawing: paper, strokes, tiled renderer, viewport, static and PDF export | DOM |
| 3 | `src/tools/` | one file per tool behind `Tool` (`tool.ts`), the registry, and the shared tool kit | DOM |
| 4 | `src/input/` | pointer and Pencil events turned into tool calls and view gestures: palm rejection, pinch, taps | DOM |
| 5 | `src/ui/` | toolbar, popovers, color picker, notes tree, debug panel, modals | obsidian |
| 6 | `src/views/`, `src/settings/ui/` | the editor, page mode, the Obsidian `InkView`, the settings tab | obsidian |
| 7 | `src/main.ts` | plugin entry: wiring only | everything |

Data flow: pointer → `input/router` → active tool → `history.exec(command)` → the doc mutates and emits → the
renderer redraws the dirty tiles → the editor asks the view to save → `storage/encode`.

## Invariants

- The `.ink` format, the `pencilNotes` magic key, the saved settings keys and their order, and the `pn-` CSS classes
  never change without a migration. The parity tests compare them byte for byte with v0.6.0.
- Anything registered (listeners, timers, rAF, observers) is released in `destroy()`. Canvases are freed
  (`width = height = 0`) because iOS caps canvas memory.
- Nothing from Node runs at runtime, because the bundle runs on iPad. `scripts/` is Node only.
- CSS lives in `styles/NN-area.css`. The build joins the files in name order, so the number sets the cascade.

## How to add…

- **A tool:** add `src/tools/<name>.ts` that exports a `ToolSpec` and a `create<Name>Tool(ctx)` returning a `Tool`,
  then add it to `TOOL_SPECS` and `createDefaultTools` in `src/tools/builtin.ts`. The toolbar builds its buttons
  from the specs. If the tool keeps options, also add its default under `tools` in `src/settings/sections/tools.ts`.
  The settings layer may not import tools, and a test checks the order.
- **A setting:** add the field descriptor and its default in the matching `src/settings/sections/<section>.ts`.
  The settings tab renders it generically. Add the key in its place in the `DEFAULT_SETTINGS` literal
  (`src/settings/defaults.ts`), because that literal fixes the saved key order. If old data needs converting, add
  a step to `src/settings/migrate.ts`. A whole new section is one file plus one line in `sections/index.ts`.
- **A view or mode:** page mode is `src/views/pageMode.ts` plus `pageMode/*`. The editor creates the modes. A new
  Obsidian view goes in `src/views/` and is registered in `src/main.ts`. There is no mode interface yet (the
  rebuild kept v0.6.0's structure). Add one when a second mode needs it.

## Release pipeline

`npm run ship -- "<summary>"` runs `scripts/ship.ts`: typecheck → lint → test → build, then picks the next name
(`scripts/names.ts`, stored in `versions.json`) and bumps the patch semver. It writes `manifest.json`,
`package.json`, `versions.json`, `src/version.ts` and the README badge, then rebuilds. It copies
`main.js`/`styles.css`/`manifest.json` into `Obbi/.obsidian/plugins/copper-ink/` and checks their hashes. Then
it commits `release: <Name> – <summary>`, tags, pushes `main` and creates the GitHub release. `npm run dev`
rebuilds and deploys on save, without a version bump.

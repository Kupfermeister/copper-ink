# Copper Ink — rules for Claude

Obsidian plugin for Apple Pencil notes (`.ink`). Must run on iPad: no Node APIs at runtime.

## Where things live
- `src/core/` pure logic (doc, geometry, ink math, history, commands) · `src/settings/` type, defaults, migration
  (`settings/ui/` = settings tab) · `src/storage/` .ink codec · `src/render/` canvas · `src/tools/` one file per
  tool + `builtin.ts` list · `src/input/` pointer/Pencil routing · `src/ui/` toolbar, menus, debug panel ·
  `src/views/` editor, page mode, Obsidian view · `src/main.ts` wiring only.
- `styles/NN-area.css` (joined in name order) · `scripts/` build, ship, names · `tests/` vitest.
- `reference/` = original Pencil Notes v0.6.0 bundle: the behavior baseline for parity tests. Never edit it.
- Read `ARCHITECTURE.md` only when changing structure (layers, adding a tool/view/setting).

## Rules
- Layers import downward only (eslint enforces it). `core/` and `settings/*.ts` have no DOM and no `obsidian`.
- TypeScript strict, no `any`, relative imports with `.ts`. Keep files under ~300 lines.
- Do not change the `.ink` format, the `pencilNotes` key, saved settings keys or their order, or `pn-` classes
  without a migration plus tests.
- No new runtime dependency without a reason in the commit message. Keep the bundle small.
- `src/version.ts`, `versions.json` and the version fields in `manifest.json`/`package.json` are written by ship only.

## Every update ends with `npm run ship`
```
npm run ship -- "<one-line summary>"
```
It runs typecheck → lint → test → build, names the release (ColorFruitN), deploys to
`Obbi/.obsidian/plugins/copper-ink/` (hash-checked), commits `release: <Name> – <summary>`, tags, pushes
`main` and creates the GitHub release. If any step fails, fix the cause and rerun. Never skip a step and
never use `--no-verify`.
`npm run dev` = watch + deploy on save, no version bump (for quick on-device tries only).

## Guardrails
- Never write, delete or overwrite `data.json` or `data N.json` in the vault (the deploy copies 3 files only).
- Deploy only to the exact Obbi path in `scripts/config.ts`, and abort if it is missing.
- Never commit secrets. Never force-push. `.backup/` stays gitignored.
- Keep token use low: don't re-read files you just wrote, don't paste large outputs.
- On-device checks: `TESTING.md`.

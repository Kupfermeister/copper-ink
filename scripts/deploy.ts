// Copies main.js, styles.css, manifest.json into the Obbi vault's copper-ink folder, then hash-checks them.
// data.json is copied ONCE from the old pencil-notes folder (only when copper-ink has none); never written otherwise.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEPLOY_DIR, OLD_DIR, SHIP_FILES, VAULT_PLUGINS } from './config.ts';

const sha = (f: string) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

export function deploy(opts: { quiet?: boolean } = {}): { migratedSettings: boolean } {
  if (!fs.existsSync(VAULT_PLUGINS)) throw new Error(`vault plugin folder not found: ${VAULT_PLUGINS} — aborting, nothing deployed`);
  for (const f of SHIP_FILES) if (!fs.existsSync(f)) throw new Error(`missing build output ${f}`);
  if (!fs.existsSync(DEPLOY_DIR)) fs.mkdirSync(DEPLOY_DIR); // only ever inside the existing vault plugin folder
  return copyAll(opts);
}

function copyAll(opts: { quiet?: boolean }): { migratedSettings: boolean } {
  for (const f of SHIP_FILES) fs.copyFileSync(f, path.join(DEPLOY_DIR, f));
  let migratedSettings = false;
  const target = path.join(DEPLOY_DIR, 'data.json');
  const source = path.join(OLD_DIR, 'data.json');
  if (!fs.existsSync(target) && fs.existsSync(source)) {
    fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL); // one-time settings carry-over
    migratedSettings = true;
  }
  verifyDeploy();
  if (!opts.quiet) console.log(`deployed ${SHIP_FILES.join(', ')} -> ${DEPLOY_DIR}${migratedSettings ? ' (settings copied from pencil-notes)' : ''}`);
  return { migratedSettings };
}

/** Throws unless every shipped file in the vault is byte-identical to the build output. */
export function verifyDeploy(): void {
  for (const f of SHIP_FILES) {
    const a = sha(f), b = sha(path.join(DEPLOY_DIR, f));
    if (a !== b) throw new Error(`hash mismatch for ${f}: build ${a.slice(0, 12)} vs vault ${b.slice(0, 12)}`);
  }
}

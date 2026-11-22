// esbuild bundle (src/main.ts -> main.js) + CSS concatenation (styles/*.css, file-name order -> styles.css).
// usage: tsx scripts/build.ts [--watch]   (watch mode deploys to the vault on every rebuild, no version bump)
import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { deploy } from './deploy.ts';

const watch = process.argv.includes('--watch');

export function buildCss(): void {
  const dir = 'styles';
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.css')).sort();
  const css = files.map((f) => `/* ${dir}/${f} */\n${fs.readFileSync(path.join(dir, f), 'utf8').trimEnd()}\n`).join('');
  fs.writeFileSync('styles.css', css);
}

const options: esbuild.BuildOptions = {
  entryPoints: ['src/main.ts'],
  outfile: 'main.js',
  bundle: true,
  format: 'cjs',
  platform: 'browser', // runs on iPad: no Node APIs at runtime
  target: 'es2020',
  external: ['obsidian', 'electron', '@codemirror/*', '@lezer/*'],
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  legalComments: 'none',
  logLevel: 'warning',
  treeShaking: true,
};

if (watch) {
  const ctx = await esbuild.context({
    ...options,
    plugins: [{
      name: 'deploy-on-save',
      setup(b) {
        b.onEnd((r) => {
          if (r.errors.length) return;
          try { buildCss(); deploy({ quiet: true }); console.log(`[dev] deployed ${new Date().toLocaleTimeString()}`); }
          catch (e) { console.error('[dev] deploy failed:', (e as Error).message); }
        });
      },
    }],
  });
  fs.watch('styles', () => { try { buildCss(); deploy({ quiet: true }); } catch (e) { console.error((e as Error).message); } });
  await ctx.watch();
  console.log('[dev] watching src/ and styles/ …');
} else {
  await esbuild.build(options);
  buildCss();
  const kb = (f: string) => (fs.statSync(f).size / 1024).toFixed(1);
  console.log(`built main.js ${kb('main.js')} KB, styles.css ${kb('styles.css')} KB`);
}

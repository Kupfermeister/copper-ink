// Layer rules (see ARCHITECTURE.md). A file may import only from its own layer or a lower one:
//   0 core, settings model (src/settings/*.ts), version  →  1 storage  →  2 render  →  3 tools
//   →  4 input  →  5 ui  →  6 views, settings tab (src/settings/ui/)  →  7 main.ts
import js from '@eslint/js';
import importX, { createNodeResolver } from 'eslint-plugin-import-x';
import tseslint from 'typescript-eslint';

const LAYERS = [
  { rank: 0, paths: ['./src/core', '**/src/settings/*.ts', './src/settings/sections', './src/version.ts'] },
  { rank: 1, paths: ['./src/storage'] },
  { rank: 2, paths: ['./src/render'] },
  { rank: 3, paths: ['./src/tools'] },
  { rank: 4, paths: ['./src/input'] },
  { rank: 5, paths: ['./src/ui'] },
  { rank: 6, paths: ['./src/views', './src/settings/ui'] },
  { rank: 7, paths: ['./src/main.ts'] },
];
const zones = LAYERS.flatMap((low) => low.paths.flatMap((target) =>
  LAYERS.filter((high) => high.rank > low.rank).flatMap((high) => high.paths.map((from) => ({
    target, from, message: `layer rule: ${target} (rank ${low.rank}) must not import ${from} (rank ${high.rank})`,
  })))));

const PURE = ['src/core/**/*.ts', 'src/settings/*.ts', 'src/settings/sections/**/*.ts', 'src/storage/**/*.ts', 'src/render/**/*.ts', 'src/tools/**/*.ts', 'src/input/**/*.ts'];

export default tseslint.config(
  { ignores: ['main.js', 'styles.css', 'reference/**', '.backup/**', 'node_modules/**', 'coverage/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts'],
    plugins: { 'import-x': importX },
    settings: { 'import-x/resolver-next': [createNodeResolver({ extensions: ['.ts', '.js'] })] },
    rules: {
      'import-x/no-restricted-paths': ['error', { zones }],
      'import-x/no-cycle': 'off',
      'max-lines': ['warn', { max: 300, skipBlankLines: true, skipComments: true }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'error',
      'no-console': ['error', { allow: ['log', 'warn', 'error', 'info', 'debug'] }],
    },
  },
  {
    files: PURE,
    rules: { 'no-restricted-imports': ['error', { paths: [{ name: 'obsidian', message: 'only ui/, views/, settings/ui/ and main.ts may import obsidian' }] }] },
  },
  {
    files: ['src/core/**/*.ts', 'src/settings/*.ts', 'src/settings/sections/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error', 'window', 'document', 'navigator', 'requestAnimationFrame', 'performance', 'localStorage', 'HTMLElement', 'HTMLCanvasElement'],
    },
  },
  { files: ['scripts/**/*.ts', 'tests/**/*.ts', '*.config.*'], rules: { 'no-console': 'off' } },
);

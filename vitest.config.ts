import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// `obsidian` has no runtime outside the app; tests that import src/ UI code (tests/smoke.test.ts)
// get the stub in tests/helpers/obsidianStub.ts. The parity tests never import it.
const obsidianStub = fileURLToPath(new URL('./tests/helpers/obsidianStub.ts', import.meta.url));

export default defineConfig({
  resolve: { alias: { obsidian: obsidianStub } },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});

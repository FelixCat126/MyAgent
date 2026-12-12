import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: path.dirname(fileURLToPath(import.meta.url)),
  test: {
    environment: 'node',
    globals: false,
    include: ['src/engine/*.test.ts', 'tests/*.test.ts'],
    setupFiles: [],
  },
});

import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      {
        find: '@pokieer/shared/types',
        replacement: path.resolve(__dirname, '../shared/src/types/index.ts'),
      },
      {
        find: '@pokieer/shared/evaluator',
        replacement: path.resolve(__dirname, '../shared/src/evaluator/index.ts'),
      },
      {
        find: '@pokieer/shared',
        replacement: path.resolve(__dirname, '../shared/src/index.ts'),
      },
    ],
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
  },
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
});

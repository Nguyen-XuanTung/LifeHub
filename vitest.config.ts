import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@client': resolve(__dirname, 'src/client'),
      '@worker': resolve(__dirname, 'src/worker'),
    },
  },
  test: {
    globals: false,
    environment: 'node',
    fileParallelism: false,
    testTimeout: 15_000,
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
  },
});

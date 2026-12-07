import { defineConfig } from 'vitest/config';

export default defineConfig({
  envDir: './tests',
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/**/*.test.ts'],
  },
});


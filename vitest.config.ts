import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./components/__tests__/setup.ts'],
    include: ['components/__tests__/**/*.test.tsx'],
    // Multi-step form journeys (e.g. ActivityLoggerModal backwash flows) type many keystrokes through a large
    // controlled form; the 5s default flakes on slower CI runners and sandboxes.
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});

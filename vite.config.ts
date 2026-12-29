import { alphaTab } from '@coderline/alphatab-vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative paths let the same build run at any address, including GitHub Pages.
  base: './',
  plugins: [react(), alphaTab()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 2500 },
  test: { include: ['tests/**/*.test.ts', 'src/**/*.test.ts'], testTimeout: 60000 },
});

/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// GAME=1 produce un único index.html autónomo (todo el JS/CSS/datos embebidos),
// jugable con doble-clic en cualquier PC sin servidor ni instalación.
const single = process.env.GAME === '1';

export default defineConfig({
  base: './',
  plugins: [react(), ...(single ? [viteSingleFile()] : [])],
  server: {
    port: process.env.PORT ? Number(process.env.PORT) : 5173,
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
});

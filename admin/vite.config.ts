import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/*
 * A static app on its own domain (Vercel, phase 9): built into dist/,
 * served from /. It talks to Supabase directly, so there's no proxy.
 * `npm run dev` serves it at http://localhost:5173/. Settings: .env.local
 * (see .env.example).
 */
export default defineConfig({
  plugins: [react()],
  base: '/',
  // No source maps: the app is public, its maps would only add weight.
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false },
  server: { port: 5173, strictPort: true },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Fixed values, so tests never depend on a local .env.local (CI has none).
    env: {
      VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    },
  },
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    // Small files are inlined by default; each theme must stay its own file.
    assetsInlineLimit: (file) => (file.endsWith('.css') ? false : undefined)
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8000'
    }
  }
});


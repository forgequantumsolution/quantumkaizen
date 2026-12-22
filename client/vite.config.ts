import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

// Dev proxy target for /api and /socket.io. Defaults to the deployed server at
// http://68.178.164.38:8081 (nginx serves the SPA and forwards /api to the API).
// Set VITE_PROXY_TARGET=http://127.0.0.1:4000 to work against a local backend.
const proxyTarget = process.env.VITE_PROXY_TARGET?.trim() || 'http://68.178.164.38:8081';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        // Same-origin /api in dev, so no CORS.
        target: proxyTarget,
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('error', (_err, _req, res) => {
            if (res && 'writeHead' in res) {
              res.writeHead(503, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: { code: 'BACKEND_UNAVAILABLE', message: 'Backend server is not running' } }));
            }
          });
        },
      },
      '/socket.io': {
        target: proxyTarget,
        changeOrigin: true,
        ws: true,
      },
    },
  },
  build: {
    sourcemap: mode !== 'production',
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          query: ['@tanstack/react-query', '@tanstack/react-table'],
          charts: ['recharts'],
          ui: ['framer-motion', 'lucide-react', 'clsx', 'tailwind-merge'],
          state: ['zustand', 'axios', 'zod'],
        },
      },
    },
    chunkSizeWarningLimit: 600,
  },
}));

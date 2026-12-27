import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

// Dev proxy target for /api and /socket.io. Defaults to the deployed server at
// http://68.178.164.38:8081 (nginx serves the SPA and forwards /api to the API).
// Set VITE_PROXY_TARGET=http://127.0.0.1:4000 to work against a local backend.
const proxyTarget = process.env.VITE_PROXY_TARGET?.trim() || 'http://68.178.164.38:8081';

const VENDOR_CHUNKS: Record<string, string> = {};
for (const [chunk, pkgs] of Object.entries({
  vendor: ['react', 'react-dom', 'react-router', 'react-router-dom', '@remix-run/router', 'scheduler', 'react-is', '@babel/runtime'],
  query: ['@tanstack/react-query', '@tanstack/query-core', '@tanstack/react-table', '@tanstack/table-core'],
  charts: ['recharts', 'recharts-scale', 'victory-vendor', 'react-smooth'],
  ui: ['framer-motion', 'motion-dom', 'motion-utils', 'lucide-react', 'clsx', 'tailwind-merge'],
  state: ['zustand', 'axios', 'zod'],
})) {
  for (const pkg of pkgs) VENDOR_CHUNKS[pkg] = chunk;
}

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
        // Stable vendor chunks keyed by package. A function (not the object
        // form) so helpers shared between libraries — @babel/runtime is used by
        // both antd and recharts — land in `vendor` instead of being pinned to
        // `charts`, which would drag recharts into the first paint. antd is
        // left to Rollup: it splits per component, so each route only fetches
        // the antd pieces it renders.
        manualChunks(id) {
          const m = id.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)/);
          if (!m) return undefined;
          return VENDOR_CHUNKS[m[1]];
        },
      },
    },
    chunkSizeWarningLimit: 600,
  },
}));

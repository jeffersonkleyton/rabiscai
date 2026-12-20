import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { api } from './servidor/api.ts';

const fluxosApi = (): Plugin => ({
  name: 'fluxos-api',
  configureServer: (server) => void server.middlewares.use(api),
  configurePreviewServer: (server) => void server.middlewares.use(api),
});

export default defineConfig({
  plugins: [react(), fluxosApi()],
  // Uma cópia de trabalho pode apontar o cache para fora do node_modules compartilhado.
  cacheDir: process.env.RABISCAI_VITE_CACHE || undefined,
  server: {
    host: '127.0.0.1', port: 4330, strictPort: true,
    watch: { ignored: ['**/quadros/**'] },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/quadros/**', '**/client_secret*.json', '**/google.json'] },
  },
  preview: { host: '127.0.0.1', port: 4330, strictPort: true },
});

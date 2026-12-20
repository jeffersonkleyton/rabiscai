import { defineConfig } from 'vite'
import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react(), cloudflare()],
  define: { 'import.meta.env.VITE_FLUXOS_WEB': 'true' },
  build: { sourcemap: false },
  // Uma cópia de trabalho pode apontar o cache para fora do node_modules compartilhado.
  cacheDir: process.env.RABISCAI_VITE_CACHE || undefined,
  server: { host: '127.0.0.1', port: 4331, strictPort: true },
})

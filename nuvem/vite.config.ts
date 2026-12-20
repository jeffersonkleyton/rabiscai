import { defineConfig } from 'vite'
import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react(), cloudflare()],
  define: { 'import.meta.env.VITE_FLUXOS_WEB': 'true' },
  build: { sourcemap: false },
})

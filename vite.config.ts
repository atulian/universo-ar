import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { fileURLToPath } from 'node:url'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))

// En desarrollo, Vite sirve la web y reenvía /ws y /api al servidor Node (puerto 8787).
// `npm run dev:https` agrega un certificado autofirmado para poder usar la cámara
// desde teléfonos en la red local.
export default defineConfig(({ mode }) => ({
  root: 'client',
  publicDir: '../public',
  plugins: [react(), ...(mode === 'https' ? [basicSsl()] : [])],
  server: {
    port: 5173,
    proxy: {
      '/ws': { target: 'ws://localhost:8787', ws: true },
      '/api': { target: 'http://localhost:8787' },
    },
  },
  worker: { format: 'es' },
  build: {
    outDir: '../dist/client',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      input: { main: here('./client/index.html'), marcador: here('./client/marcador.html') },
    },
  },
}))

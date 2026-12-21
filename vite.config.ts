import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))

// En desarrollo, Vite sirve la web y reenvía /ws y /api al servidor Node (puerto 8787).
// `npm run dev:https` agrega un certificado autofirmado para poder usar la cámara
// desde teléfonos en la red local.
// El robot en base64 para la vista previa (allí no se pueden servir archivos .glb).
const inlineRobot: Plugin = {
  name: 'uar-inline-robot',
  resolveId: (id) => (id === 'virtual:robot-glb' ? '\0virtual:robot-glb' : null),
  load: (id) =>
    id === '\0virtual:robot-glb'
      ? `export default ${JSON.stringify(readFileSync(here('./public/models/robot.glb')).toString('base64'))}`
      : null,
}

// Sin Node, las salas corren dentro del navegador:
// - `npm run build:pagina`: vista previa de una sola página para jugar solo (sin cámara).
// - `npm run build:estatico`: la versión completa para GitHub Pages o Vercel. El teléfono que
//   crea la sala hace de servidor y los demás se conectan a él por WebRTC (client/net/p2p.ts).
export default defineConfig(({ mode }) => ({
  root: 'client',
  publicDir: '../public',
  base: mode === 'pagina' || mode === 'estatico' ? './' : '/',
  define: {
    __LOCAL_SERVER__: JSON.stringify(mode === 'pagina' || mode === 'estatico'),
    __P2P__: JSON.stringify(mode === 'estatico'),
    // Solo la vista previa de Claude necesita el robot dentro del código (no sirve archivos .glb).
    __INLINE_ROBOT__: JSON.stringify(mode === 'pagina'),
  },
  resolve: {
    alias:
      mode === 'pagina' || mode === 'estatico'
        ? [
            { find: /^\.\/identity$/, replacement: here('./client/preview/identity.ts') },
            { find: 'node:crypto', replacement: here('./client/preview/node-crypto.ts') },
          ]
        : [],
  },
  plugins: [react(), inlineRobot, ...(mode === 'https' ? [basicSsl()] : [])],
  server: {
    port: 5173,
    proxy: {
      '/ws': { target: 'ws://localhost:8787', ws: true },
      '/api': { target: 'http://localhost:8787' },
    },
  },
  worker: { format: 'es' },
  build: {
    outDir: mode === 'estatico' ? '../dist-estatico' : mode === 'pagina' ? '../dist-pagina' : '../dist/client',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      input: { main: here('./client/index.html'), marcador: here('./client/marcador.html') },
    },
  },
}))

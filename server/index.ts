// Punto de entrada del servidor en producción y desarrollo.

import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startServer } from './app'

const HERE = dirname(fileURLToPath(import.meta.url))
// Compilado: dist/server/index.js → la web está en dist/client.
const staticDir = process.env.UAR_STATIC_DIR || join(HERE, '..', 'client')

const running = await startServer({
  port: Number(process.env.PORT) || 8787,
  staticDir,
  dataFile: process.env.UAR_DATA_FILE || join(process.cwd(), 'data', 'records.json'),
})
console.log(`[universo-ar] servidor en http://localhost:${running.port}  (web: ${staticDir})`)

async function shutdown(): Promise<void> {
  setTimeout(() => process.exit(0), 2000).unref()
  await running.close()
  process.exit(0)
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)

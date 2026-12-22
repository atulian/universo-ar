import './app/storage'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/bagel-fat-one/latin-400.css'
import '@fontsource-variable/rubik'
import './styles.css'
import { App } from './app/App'
import { startApp } from './app/controller'
import { preloadCore } from './engine/assets'
import { setSocketFactory } from './net/NetClient'

async function boot(): Promise<void> {
  if (__P2P__) {
    // Publicada sin Node: el teléfono que crea la sala hace de servidor (WebRTC).
    const { P2PSocket, startHosting } = await import('./net/p2p')
    setSocketFactory(() => new P2PSocket() as unknown as WebSocket)
    startHosting()
  } else if (__LOCAL_SERVER__) {
    const { LocalSocket } = await import('./preview/LocalServer')
    setSocketFactory(() => new LocalSocket() as unknown as WebSocket)
  }
  startApp()
  preloadCore()
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

void boot()

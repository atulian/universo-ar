import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/unbounded'
import '@fontsource-variable/rubik'
import './styles.css'
import { App } from './app/App'
import { startApp } from './app/controller'
import { preloadCore } from './engine/assets'

startApp()
preloadCore()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

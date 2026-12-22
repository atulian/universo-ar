// Raíz de la interfaz: navegación entre pantallas, avisos y estado de conexión.

import { useEffect, type ReactElement } from 'react'
import { audio } from '../engine/audio'
import { setHapticsEnabled } from '../engine/haptics'
import { useStore, type Screen } from '../state/store'
import { ARTest } from '../screens/ARTest'
import { GameScreen } from '../screens/GameScreen'
import { Home } from '../screens/Home'
import { Join } from '../screens/Join'
import { Lobby } from '../screens/Lobby'
import { Marker } from '../screens/Marker'
import { Profile } from '../screens/Profile'
import { Records } from '../screens/Records'
import { Settings } from '../screens/Settings'
import { Icon, type IconName } from '../ui/icons'
import { MarkerSheet } from '../ui/MarkerSheet'
import { go } from './controller'

const NAV: { screen: Screen; label: string; icon: IconName }[] = [
  { screen: 'home', label: 'Inicio', icon: 'home' },
  { screen: 'records', label: 'Récords', icon: 'trophy' },
  { screen: 'profile', label: 'Perfil', icon: 'user' },
  { screen: 'settings', label: 'Ajustes', icon: 'settings' },
]

export function App(): ReactElement {
  const screen = useStore((s) => s.screen)
  const room = useStore((s) => s.room)
  const toasts = useStore((s) => s.toasts)
  const conn = useStore((s) => s.conn)
  const settings = useStore((s) => s.settings)

  useEffect(() => {
    audio.setVolumes(settings.sfx, settings.music)
    setHapticsEnabled(settings.haptics)
  }, [settings.sfx, settings.music, settings.haptics])

  // Cada pantalla arranca arriba de todo.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [screen])

  const inRoom = !!room
  const view = (() => {
    if (room && room.phase !== 'lobby' && screen === 'game') return <GameScreen />
    switch (screen) {
      case 'profile':
        return <Profile />
      case 'settings':
        return <Settings />
      case 'records':
        return <Records />
      case 'join':
        return <Join />
      case 'marker':
        return <Marker />
      case 'ar':
        return <ARTest />
      case 'room':
        return room ? <Lobby /> : <Home />
      default:
        return inRoom ? <Lobby /> : <Home />
    }
  })()

  const fullscreen = screen === 'game' || screen === 'ar'
  useEffect(() => {
    document.body.classList.toggle('site', !fullscreen)
  }, [fullscreen])
  const showNav = !fullscreen && !inRoom && screen !== 'join'

  return (
    <div className={fullscreen ? 'app' : 'app app--site'}>
      {view}
      {showNav && (
        <nav className="nav" aria-label="Principal">
          <div className="nav__inner">
            {NAV.map((n) => (
              <button key={n.screen} type="button" className="nav__item" aria-current={screen === n.screen ? 'page' : undefined} onClick={() => go(n.screen)}>
                <Icon name={n.icon} />
                {n.label}
              </button>
            ))}
          </div>
        </nav>
      )}
      {(conn === 'reconnecting' || (conn === 'offline' && inRoom)) && (
        <div className="conn-banner" role="status" style={fullscreen ? { bottom: 'calc(120px + var(--safe-bottom))' } : undefined}>
          <span className={`dot dot--${conn === 'offline' ? 'stop' : 'warn'}`} />
          {conn === 'offline' ? 'Sin conexión' : 'Reconectando…'}
        </div>
      )}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast--${t.kind}`}>
            {t.text}
          </div>
        ))}
      </div>
      <div className="print-only" aria-hidden="true">
        <MarkerSheet physical />
      </div>
    </div>
  )
}

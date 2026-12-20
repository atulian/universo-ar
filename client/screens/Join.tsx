// Unirse a una sala: código de 4 caracteres o escaneo del QR desde la app.

import { useEffect, useRef, useState, type ReactElement } from 'react'
import jsQR from 'jsqr'
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../../shared/validate'
import { go, joinRoom, saveProfile } from '../app/controller'
import { CameraError, CameraSource } from '../ar/CameraSource'
import { useStore } from '../state/store'
import { Icon } from '../ui/icons'

export function Join(): ReactElement {
  const profile = useStore((s) => s.profile)
  const profileSet = useStore((s) => s.profileSet)
  const pending = useStore((s) => s.pendingJoin)
  const [chars, setChars] = useState<string[]>(() => (pending ?? '').padEnd(ROOM_CODE_LENGTH, ' ').slice(0, ROOM_CODE_LENGTH).split('').map((c) => c.trim()))
  const [name, setName] = useState(profile.name)
  const [scanning, setScanning] = useState(false)
  const inputs = useRef<(HTMLInputElement | null)[]>([])
  const code = chars.join('')
  const valid = code.length === ROOM_CODE_LENGTH && [...code].every((c) => ROOM_CODE_ALPHABET.includes(c))

  const submit = (c = code) => {
    if (!profileSet) {
      const clean = name.trim().slice(0, 16)
      if (!clean) return
      saveProfile({ ...profile, name: clean })
    }
    joinRoom(c)
  }

  const setAt = (i: number, raw: string) => {
    const v = raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (v.length > 1) {
      // Pegado de un código completo.
      const next = v.slice(0, ROOM_CODE_LENGTH).padEnd(ROOM_CODE_LENGTH, ' ').split('').map((c) => c.trim())
      setChars(next)
      inputs.current[Math.min(ROOM_CODE_LENGTH - 1, v.length)]?.focus()
      return
    }
    const next = [...chars]
    next[i] = v
    setChars(next)
    if (v && i < ROOM_CODE_LENGTH - 1) inputs.current[i + 1]?.focus()
  }

  return (
    <div className="page">
      <header className="topbar">
        <button type="button" className="icon-btn" onClick={() => go('home')} aria-label="Volver">
          <Icon name="back" />
        </button>
        <span className="topbar__title">Unirme a una sala</span>
        <span style={{ width: 44 }} />
      </header>

      {scanning ? (
        <Scanner
          onCode={(c) => {
            setScanning(false)
            setChars(c.split(''))
            if (profileSet || name.trim()) submit(c)
          }}
          onClose={() => setScanning(false)}
        />
      ) : (
        <>
          <form
            className="section"
            onSubmit={(e) => {
              e.preventDefault()
              if (valid) submit()
            }}
          >
            <label className="field__label" htmlFor="code-0">
              Código de la sala
            </label>
            <div className="code-input">
              {chars.map((c, i) => (
                <input
                  key={i}
                  id={`code-${i}`}
                  ref={(el) => {
                    inputs.current[i] = el
                  }}
                  value={c}
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={ROOM_CODE_LENGTH}
                  aria-label={`Carácter ${i + 1} del código`}
                  onChange={(e) => setAt(i, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Backspace' && !chars[i] && i > 0) inputs.current[i - 1]?.focus()
                  }}
                />
              ))}
            </div>
            {!profileSet && (
              <label className="field">
                <span className="field__label">Tu nombre</span>
                <input className="input" value={name} maxLength={16} autoComplete="nickname" onChange={(e) => setName(e.target.value)} placeholder="Cómo te ven los demás" />
              </label>
            )}
            <button type="submit" className="btn btn--primary btn--big btn--block" disabled={!valid || (!profileSet && !name.trim())}>
              Entrar a la sala
            </button>
          </form>
          <div className="panel">
            <b>¿Tenés el QR enfrente?</b>
            <p className="muted" style={{ fontSize: 'var(--t-s)' }}>
              Escanealo con la cámara del teléfono y se abre la sala directo. También podés leerlo desde acá.
            </p>
            <button type="button" className="btn btn--block" onClick={() => setScanning(true)}>
              <Icon name="qr" /> Escanear QR
            </button>
          </div>
        </>
      )}
    </div>
  )
}

type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> }

function extractCode(text: string): string | null {
  let c = text
  try {
    const u = new URL(text)
    c = u.searchParams.get('sala') ?? ''
  } catch {
    /* texto plano */
  }
  c = c.trim().toUpperCase()
  return c.length === ROOM_CODE_LENGTH && [...c].every((x) => ROOM_CODE_ALPHABET.includes(x)) ? c : null
}

function Scanner({ onCode, onClose }: { onCode: (c: string) => void; onClose: () => void }): ReactElement {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')
  const onCodeRef = useRef(onCode)
  onCodeRef.current = onCode

  useEffect(() => {
    const cam = new CameraSource(videoRef.current!)
    let alive = true
    let raf = 0
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector
    const detector = BD ? new BD({ formats: ['qr_code'] }) : null
    let busy = false
    const tick = async () => {
      if (!alive) return
      raf = requestAnimationFrame(tick)
      const v = videoRef.current
      if (busy || !v || v.readyState < 2) return
      busy = true
      try {
        let text = ''
        if (detector) {
          const r = await detector.detect(v)
          text = r[0]?.rawValue ?? ''
        } else {
          const w = 480
          const h = Math.round((v.videoHeight / v.videoWidth) * w) || 360
          canvas.width = w
          canvas.height = h
          ctx.drawImage(v, 0, 0, w, h)
          text = jsQR(ctx.getImageData(0, 0, w, h).data, w, h)?.data ?? ''
        }
        const code = text && extractCode(text)
        if (code && alive) {
          alive = false
          onCodeRef.current(code)
        }
      } catch {
        /* cuadro inválido */
      } finally {
        busy = false
      }
    }
    cam
      .start()
      .then(() => tick())
      .catch((e) => setError(e instanceof CameraError ? e.message : 'No se pudo abrir la cámara.'))
    return () => {
      alive = false
      cancelAnimationFrame(raf)
      cam.stop()
    }
  }, [])

  return (
    <div className="section">
      <div style={{ position: 'relative', borderRadius: 'var(--r-l)', overflow: 'hidden', aspectRatio: '3 / 4', background: '#000' }}>
        <video ref={videoRef} playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        <div style={{ position: 'absolute', inset: '18%', border: '3px solid var(--signal)', borderRadius: 18 }} aria-hidden="true" />
      </div>
      {error ? <p className="badge badge--stop" style={{ whiteSpace: 'normal', padding: 12 }}>{error}</p> : <p className="muted">Encuadrá el QR de la sala.</p>}
      <button type="button" className="btn btn--ghost btn--block" onClick={onClose}>
        Escribir el código
      </button>
    </div>
  )
}

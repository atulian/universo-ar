// Estado global mínimo con suscripción para React (useSyncExternalStore).

import { useSyncExternalStore } from 'react'
import type { RoomState, PlayerProfile } from '../../shared/types'
import type { ConnStatus } from '../net/NetClient'
import type { QualitySetting } from '../engine/quality'
import { AVATARS, PLAYER_COLORS } from '../../shared/characters'
import { BOARD_WIDTH } from '../../shared/board'

export type Screen = 'home' | 'profile' | 'settings' | 'records' | 'join' | 'room' | 'ar' | 'marker' | 'game'

export interface Settings {
  sfx: number
  music: number
  haptics: boolean
  quality: QualitySetting
  showStats: boolean
  gyro: boolean
  /** Focal fija (f / lado largo) o null = automática. */
  focal: number | null
  /** Ancho real impreso de la grilla de marcadores (m). */
  boardWidth: number
}

export interface Stats {
  gamesPlayed: number
  roomsCreated: number
  shots: number
  hits: number
  orbsGold: number
  bestOrbs: number
  playMs: number
  /** Zombie Table Defense: mejor oleada alcanzada, bajas totales y partidas ganadas. */
  bestWave: number
  kills: number
  zombieWins: number
}

export interface Toast {
  id: number
  text: string
  kind: 'info' | 'error' | 'success'
}

export interface AppState {
  screen: Screen
  /** Juego elegido en el catálogo (detalle). */
  selectedGame: string | null
  profile: PlayerProfile
  profileSet: boolean
  settings: Settings
  stats: Stats
  conn: ConnStatus
  playerId: string
  room: RoomState | null
  toasts: Toast[]
  pendingJoin: string | null
}

const LS = {
  profile: 'uar.profile',
  settings: 'uar.settings',
  stats: 'uar.stats',
}

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback
  } catch {
    return fallback
  }
}

const defaultProfile: PlayerProfile = {
  name: '',
  avatar: AVATARS[Math.floor(Math.random() * AVATARS.length)],
  color: PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)],
}

const defaultSettings: Settings = {
  sfx: 0.8,
  music: 0.45,
  haptics: true,
  quality: 'auto',
  showStats: false,
  gyro: true,
  focal: null,
  boardWidth: BOARD_WIDTH,
}

const defaultStats: Stats = {
  gamesPlayed: 0,
  roomsCreated: 0,
  shots: 0,
  hits: 0,
  orbsGold: 0,
  bestOrbs: 0,
  playMs: 0,
  bestWave: 0,
  kills: 0,
  zombieWins: 0,
}

const storedProfile = load(LS.profile, defaultProfile)

let state: AppState = {
  screen: 'home',
  selectedGame: null,
  profile: storedProfile,
  profileSet: !!storedProfile.name,
  settings: load(LS.settings, defaultSettings),
  stats: load(LS.stats, defaultStats),
  conn: 'idle',
  playerId: '',
  room: null,
  toasts: [],
  pendingJoin: null,
}

const subs = new Set<() => void>()

export function getState(): AppState {
  return state
}

export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)): void {
  const p = typeof patch === 'function' ? patch(state) : patch
  state = { ...state, ...p }
  if (p.profile) localStorage.setItem(LS.profile, JSON.stringify(state.profile))
  if (p.settings) localStorage.setItem(LS.settings, JSON.stringify(state.settings))
  if (p.stats) localStorage.setItem(LS.stats, JSON.stringify(state.stats))
  for (const fn of subs) fn()
}

export function subscribe(fn: () => void): () => void {
  subs.add(fn)
  return () => subs.delete(fn)
}

export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state), () => selector(state))
}

let toastId = 0
export function toast(text: string, kind: Toast['kind'] = 'info', ms = 3200): void {
  const id = ++toastId
  setState((s) => ({ toasts: [...s.toasts, { id, text, kind }] }))
  setTimeout(() => setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), ms)
}

export function updateSettings(patch: Partial<Settings>): void {
  setState((s) => ({ settings: { ...s.settings, ...patch } }))
}

export function updateStats(fn: (s: Stats) => Partial<Stats>): void {
  setState((s) => ({ stats: { ...s.stats, ...fn(s.stats) } }))
}

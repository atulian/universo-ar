// Mensajes entre el hilo principal y el worker de seguimiento.

export type TrackerRequest =
  | {
      type: 'frame'
      id: number
      ts: number
      w: number
      h: number
      boardWidth: number
      bitmap?: ImageBitmap
      buffer?: ArrayBuffer
    }
  | { type: 'reset'; resetFocal: boolean }
  | { type: 'focal'; fNorm: number | null }

export interface TrackedMarker {
  id: number
  corners: [number, number][]
}

export type TrackerResponse =
  | {
      type: 'result'
      id: number
      ts: number
      w: number
      h: number
      ms: number
      fNorm: number
      focalConfidence: number
      markers: TrackedMarker[]
      pose: { R: number[]; t: number[]; rms: number; used: number[] } | null
    }
  | { type: 'error'; id: number; message: string }

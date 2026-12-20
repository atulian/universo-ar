// Tipos mínimos para la copia ESM de js-aruco2.
export interface ArPoint {
  x: number
  y: number
}
export interface ArMarker {
  id: number
  corners: ArPoint[]
  hammingDistance: number
}
export interface CvImage {
  width: number
  height: number
  data: Uint8ClampedArray | number[]
}
export interface ArDetector {
  grey: CvImage
  thres: CvImage
  homography: CvImage
  binary: Int32Array | number[]
  detect(image: { width: number; height: number; data: Uint8ClampedArray }): ArMarker[]
}
export const AR: {
  Detector: new (config?: { dictionaryName?: string; maxHammingDistance?: number }) => ArDetector
  DICTIONARIES: Record<string, { nBits: number; tau: number; codeList: number[] }>
}
export const CV: {
  Image: new (width?: number, height?: number, data?: Uint8ClampedArray) => CvImage
}

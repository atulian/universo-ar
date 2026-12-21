/** true en la vista previa de una sola página: el servidor de salas corre en el navegador. */
declare const __LOCAL_SERVER__: boolean
/** Publicada sin Node: salas en el teléfono anfitrión y conexión directa por WebRTC. */
declare const __P2P__: boolean
declare const __INLINE_MODELS__: boolean

/** Modelos en base64 por ruta (solo los usa la vista previa de una sola página). */
declare module 'virtual:modelos' {
  const all: Record<string, string>
  export default all
}

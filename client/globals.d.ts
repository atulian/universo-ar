/** true en la vista previa de una sola página: el servidor de salas corre en el navegador. */
declare const __LOCAL_SERVER__: boolean

/** Robot en base64 (solo lo usa la vista previa de una sola página). */
declare module 'virtual:robot-glb' {
  const b64: string
  export default b64
}

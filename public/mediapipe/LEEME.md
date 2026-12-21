# Reconocedor de cuerpos (Paintball)

- `pose_landmarker_lite.task`: modelo Pose Landmarker (lite) de MediaPipe, de Google. Licencia Apache 2.0.
  Origen: https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/
- Los archivos `vision_wasm_module_internal.*` salen del paquete `@mediapipe/tasks-vision` y se copian
  solos al compilar (ver `vite.config.ts`).

Todo corre dentro del teléfono: la imagen de la cámara no se envía ni se guarda.

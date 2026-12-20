// Mezcla aditiva que no altera el canal alfa del lienzo: sobre el video de la cámara
// (lienzo transparente premultiplicado) el brillo se SUMA a la imagen real en vez de taparla.

import {
  CustomBlending,
  OneFactor,
  SrcAlphaFactor,
  ZeroFactor,
  type Material,
} from 'three'

export function setAdditive<T extends Material>(m: T, premultipliedColor = false): T {
  m.blending = CustomBlending
  m.blendSrc = premultipliedColor ? OneFactor : SrcAlphaFactor
  m.blendDst = OneFactor
  m.blendSrcAlpha = ZeroFactor
  m.blendDstAlpha = OneFactor
  m.transparent = true
  m.depthWrite = false
  return m
}

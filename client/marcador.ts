// Página imprimible de la hoja de calibración (misma geometría que el detector).
import { sheetSvg } from '../shared/boardSvg'

document.getElementById('hoja')!.innerHTML = sheetSvg({ physical: true })

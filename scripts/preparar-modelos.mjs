// Prepara los modelos CC0 de Quaternius para el juego: recorta animaciones, comprime (meshopt).
// Herramientas (no hacen falta para jugar ni para compilar el juego):
//   npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
//   node scripts/preparar-modelos.mjs <carpeta con los GLB originales> public/models
// Los GLB originales vienen del conjunto `codepawl/quaternius-glb` (ver public/models/CREDITOS.md).
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { resample, prune, dedup, meshopt, mergeDocuments, unpartition } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'

const [raw, out] = process.argv.slice(2)
await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })

async function finish(doc, file) {
  await doc.transform(resample(), dedup(), prune(), unpartition(), meshopt({ encoder: MeshoptEncoder, level: 'high' }))
  await io.write(`${out}/${file}`, doc)
}

// Zombie: todas sus animaciones.
{
  const doc = await io.read(`${raw}/animatedzombie__ZombieSmooth.glb`)
  for (const a of doc.getRoot().listAnimations()) a.setName(a.getName().replace(/^Zombie/, ''))
  await finish(doc, 'zombie.glb')
}

// Sobrevivientes: solo los clips que usa el juego, sin prefijo.
const KEEP = ['Idle', 'Walk', 'Run', 'Death', 'Jump', 'Clapping', 'Punch']
const PEOPLE = {
  'hombre-casual': 'animatedmen__Male_Casual',
  'hombre-manga': 'animatedmen__Male_LongSleeve',
  'hombre-camisa': 'animatedmen__Male_Shirt',
  'mujer-casual': 'animatedwomen__Female_Casual',
  'mujer-musculosa': 'animatedwomen__Female_TankTop',
  'mujer-campera': 'animatedwomen__Female_Alternative',
}
for (const [name, src] of Object.entries(PEOPLE)) {
  const doc = await io.read(`${raw}/${src}.glb`)
  for (const a of doc.getRoot().listAnimations()) {
    const n = a.getName().replace(/^(Man|Female)_/, '')
    if (!KEEP.includes(n)) a.dispose()
    else a.setName(n)
  }
  await finish(doc, `${name}.glb`)
}

// Ciudad: autos, objetos y armas en un solo archivo (cada uno es un nodo raíz con su nombre).
const CITY = {
  'auto-policia': 'cars__Cop', 'auto-1': 'cars__NormalCar1', 'auto-2': 'cars__NormalCar2', 'taxi': 'cars__Taxi',
  'camioneta': 'cars__SUV', 'deportivo': 'cars__SportsCar',
  'garrafa': 'survival__PropaneTank', 'bidon': 'survival__GasCan', 'tacho': 'survival__Trashcan',
  'cono': 'publictransport__TrafficCone', 'farol': 'modularstreets__Streetlight_Single', 'semaforo': 'modularstreets__TrafficLight',
  'pare': 'modularstreets__Sign_Stop', 'tronco': 'survival__WoodLog', 'botiquin': 'survival__FirstAidKit',
  'trampa': 'survival__BearTrap_Open', 'pistola': 'survival__Pistol_1', 'escopeta': 'survival__Shotgun_1', 'rifle': 'survival__Shotgun_ShortStock',
}
{
  const doc = await io.read(`${raw}/${Object.values(CITY)[0]}.glb`)
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0]
  const wrap = (sc, name) => {
    const g = doc.createNode(name)
    for (const n of sc.listChildren()) { sc.removeChild(n); g.addChild(n) }
    scene.addChild(g)
  }
  wrap(scene, Object.keys(CITY)[0])
  for (const [name, src] of Object.entries(CITY).slice(1)) {
    const other = await io.read(`${raw}/${src}.glb`)
    const map = mergeDocuments(doc, other)
    const sc = map.get(other.getRoot().listScenes()[0])
    wrap(sc, name)
    sc.dispose()
  }
  for (const s of doc.getRoot().listScenes()) if (s !== scene) s.dispose()
  await finish(doc, 'ciudad.glb')
}
console.log('ok')

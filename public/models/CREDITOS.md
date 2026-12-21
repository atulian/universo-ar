# Créditos de modelos 3D

Todos los modelos son de dominio público (licencia CC0 1.0): se pueden usar, modificar y
distribuir sin pedir permiso. Igual dejamos constancia de su origen.

- `robot.glb` — RobotExpressive, modelo de Tomás Laulhé (Quaternius), modificaciones de
  Don McCurdy. Obtenido del repositorio de ejemplos de three.js.
- `zombie.glb` — "Zombie" del pack *Animated Zombie* de Quaternius (quaternius.com).
- `hombre-casual.glb`, `hombre-manga.glb`, `hombre-camisa.glb` — pack *Animated Men* de Quaternius.
- `mujer-casual.glb`, `mujer-musculosa.glb`, `mujer-campera.glb` — pack *Animated Women* de Quaternius.
- `ciudad.glb` — piezas de varios packs de Quaternius reunidas en un solo archivo:
  - autos (*Cars*: Cop, NormalCar1, NormalCar2, SUV, SportsCar, Taxi),
  - calle (*Modular Streets*: Streetlight, TrafficLight, Sign_Stop; *Public Transport*: TrafficCone),
  - supervivencia y armas (*Survival*: PropaneTank, GasCan, Trashcan, WoodLog, FirstAidKit,
    BearTrap, Pistol, Shotgun, Shotgun_ShortStock).

Las copias originales se bajaron del conjunto `codepawl/quaternius-glb` de Hugging Face, que
reúne los packs CC0 de Quaternius en formato GLB. `scripts/preparar-modelos.mjs` recorta las
animaciones que no se usan y comprime todo (meshopt) para que cargue rápido en el teléfono.

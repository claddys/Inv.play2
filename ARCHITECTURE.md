# Skybreaker architecture and ownership

Skybreaker is a browser game: plain `<script>` files (no modules, no build), three.js **r128** UMD from cdnjs, everything sharing one global `window.SB`.
Several agents work on it **at the same time**. Each file has one owner. **Only edit files you own.** If you need a change in a file you don't own,
write the request in your notes file (see the end of this document) and code defensively until it lands.

## Load order (index.html)

```
three.min.js → core.js → sky.js → facades.js → destruction.js → map.js → npc.js → heroes.js → army.js → ships.js → foe-anim.js → game.js → hero.js → props.js → abilities.js → ui.js → touch.js → invasion.js → main.js
```

Code that runs **at load time** may only use files loaded before it. Code that runs later (inside functions called from the frame loop or from `main.js`) can use anything.
New files are welcome: create them, then list them in your notes with where they go in the load order. The lead adds the `<script>` tag.

## Owners

| Agent | Files (create more as needed) |
|---|---|
| **Physics** (destruction, collisions, debris, pickup/throw, environment damage) | `js/destruction.js`, `js/props.js` |
| **Map** (layout, land use, buildings, ground) | `js/map.js`, `js/facades.js`, and only the `/* world constants */` block in `js/core.js` |
| **Character models** | `js/heroes.js` |
| **Animation & flight** (animation, flight physics, acceleration, combat movement, character-select integration, input, camera) | `js/hero.js` |
| **NPC & environment** (civilians, vehicles incl. trains and boats, traffic, traffic/street lights, sky, clouds, weather) | `js/npc.js`, `js/sky.js` |
| **Lead** (integration) | `index.html`, `js/core.js` (except the block above), `js/game.js`, `js/ui.js`, `css/ui.css`, `js/main.js`, this file |

## Namespaces

- `SB.C` constants (`CW`=5 m cell width, `CH`=4 m cell height, `BLOCKS`, `PITCH`=70 m block pitch, `GX/GY/GZ` grid size, `WORLD`, `HALF`, `GRAV`).
- `SB.U` helpers: `V3, Qt, rnd, clamp, lerp, sstep, col(hex→linear Color), M(x,y,z,rx,ry,rz,sx,sy,sz)→Matrix4, merge([[geo,hex,matrix]...])→vertex-coloured geometry, lathe, capsule, cnv(w,h)→[canvas,ctx], noise, store, UP, ONE`.
- `SB.renderer, SB.scene, SB.camera, SB.sun, SB.hemi, SB.sunDir, SB.updateSun(center)`, `SB.FX` (particles `fire`/`smoke` with `.emit(...)`, `puff, boom, glass, ring, cone, crater, flash, shake`), `SB.audio` (`boom, crunch, rumble, whoosh, sonic, ring, ui, beep`), `SB.settings`, `SB.profile`, `SB.mkProp(type, fields)`.
- `SB.W` world: facades + destruction + map. `SB.A` actors: npc + heroes. `SB.G` game: game + hero + props. `SB.Sky`, `SB.UI`.
- Colours: the renderer outputs sRGB. Always build material colours with `U.col('#hex')` (linear). Canvas textures need `encoding = THREE.sRGBEncoding`.

## Contracts between agents

### Map → everyone: `SB.W.map` (set in map.js; fields must exist at load time, values filled by `W.generate()`)
- `showcase: V3` menu platform position (must stay in open air with a view of the city), `spawn: V3` sandbox start, `raceStart: V3`.
- `raceCourse: V3[]` ring centres for Racing, roughly 2 km of flying between buildings (rings are 9 m radius).
- `lanes: [{ax:'x'|'z', o, dir:±1, from, to}]` straight traffic lanes. Cars wrap from `to` back to `from`.
- `intersections: [{x, z, lanes?}]` for traffic lights. `blocks: [{x0, z0, x1, z1}]` city blocks (inner edge of the sidewalk) for street lights.
- `walkways: [{ax, o, from, to}]` sidewalk lines for pedestrians. Optional richer `paths` too.
- `parking: [{x, z, ry}]` parked-car spots. `rail: [{points: V3[], elevated: bool}]` train lines. `boatRoutes: [V3[] closed loop]` on water.
- `surfaceAt(x, z) → 'road'|'sidewalk'|'grass'|'lot'|'plaza'|'water'|'sand'|'pier'|'void'`. `isWater(x,z)`. `waterLevel` (y of the water surface; ground is y = 0).
- `W.groundMaterials: Material[]`: every ground-surface material the map creates (roads, grass, lots...). The physics agent may patch these (for holes). Don't use `onBeforeCompile` on them without chaining the previous one.
- `W.generate()` lays out the city. It must call `W.beginCity()`, any number of `W.addBuilding(x0, z0, w, d, h, style)` (grid cell coords; style = index into `W.STYLES`), `W.addRoofProp`, `W.addFurn`, then `W.endCity()`, then `W.drawMapBase()`.
- Minimap: `W.mapBase` canvas covering the world at `W.MAPK` px per metre, origin at (−HALF, −HALF). `W.markMapDown(building)`.

### Physics: `SB.W` (destruction.js) and `SB.G` (props.js)
- Building grid: `W.grid`, `W.gi(x,y,z)`, `W.cX/cY/cZ/cB/cAlive`, `W.wx(i)` (cell→world), `W.toI(x)`, `W.toY(y)`, `W.blds` (`{id, style, start, end, cx, cz, w, d, h, x0, z0, down, dc}`).
- `W.destroySphere(p, R, dir, speed) → cells destroyed`, `W.cellAt(p)`, `W.nearestCell(p, reach)`, `W.killCell(i, mode, dir, spd)`, `W.carveGround(p, R)`, `W.makeChunk(cells)`.
- `W.hitFurniture(p, R, vx, vz)`, `W.registerFurn({name, geo, mat?, max, h, debris:[r,g,b], size, beam, leaves}) → typeId`, `W.addFurn(typeId, x, z, ry, scale)`, `W.FTYPES`.
- `W.spawnDebris(...)`, `W.addRubble(x, z, s, color)`, `W.pushDebris(p, R, power)`, `W.update*` functions called by the loop, `W.flush()`, `W.clearDynamic()`, `W.processDirty(n)`.
- Ground damage (new): `W.groundHeightAt(x, z)` (0 normally, negative inside holes/craters) and `W.clearGroundDamage()` (called on rebuild).
- props.js: `G.launch(prop, vx, vy, vz)`, `G.explodeCar(car, delay?)`, `G.impulse(p, R, power, chain, skip)`, `G.shockwave(p, R)`, `G.grabOrThrow()`, `G.grabHint() → string`, `G.updateHeld(dt)`, `G.updateProps(dt, time)`, `G.props` (array of loose chunks/slabs; clear with `.length = 0`).
  Physics may add `G.throwHeld()` / `G.grab()` split versions so the animation agent can time the release.

### Props (cars, people, chunks) shared by NPC and physics
Created with `SB.mkProp(type, fields)`: `{type:'car'|'person'|'slab'|'chunk'|..., pos:V3, vel:V3, q:Quaternion, av:V3 (spin), r (radius), hy (half height), mass, state, t}`.
- NPC owns the states `drive`, `stop`, `parked`, `walk`, `flee`, `down` and moves them in `A.updateNPC(dt, time)`.
- Physics owns `held`, `fly`, `rest` (moved in `G.updateProps` / `G.updateHeld`). When a person lands, physics sets `down`; NPC turns `down` back into `flee`.
- Cars: `vt, i, T:{name, mesh, len, r, hy, mass}, lane, burnt, boomT, fireT`. `A.burnCar(c)` darkens it. Grabbable vehicles live in `A.cars`; people in `A.people`.
- `A.writeInstances()` writes every prop's matrix from `pos`/`q` (called each frame).

### Character models → animation: `SB.A` (heroes.js)
- `A.HEROES[]` roster entries: `{id, name, role, blurb, accent:'#hex', stats:{strength, speed, durability, power, intelligence} (1–10), abilities:[string], size:'hero'|'brute', height (m), special:'none'|'explode'|'beam'|'energy'|'rage'|..., trail:[r,g,b]}` plus any look data. Physics numbers (cruise, boost, radius, throw, slam) are derived from stats by hero.js. Roster entries may keep them as overrides.
- `A.buildHero(D) → rig`. The rig is a `THREE.Group` tree:
  - `root` positioned at the hero's centre. Rest pose: standing, arms hanging along −Y, every joint rotation = 0. Character faces **+Z**, up is **+Y**, the character's **left is +X**.
  - Pivots (Object3D at the joint position, children follow): `hips` (whole body), `spine`, `chest`, `neck`, `head`, `shoulderL/R`, `elbowL/R`, `wristL/R`, `hipL/R`, `kneeL/R`, `ankleL/R`. Optional `cape` (Mesh plus `capeBase` Float32Array of its rest positions), `extras` (ponytail, tail... as pivots).
  - Numbers: `rig.height`, `rig.footY` (sole y relative to root, negative), `rig.headY` (eye height relative to root), `rig.handR`/`rig.handL` (Object3D at the palm, for holding things).
  - Materials: may use `scene.environment`. Keep each hero under about 25 draw calls (merge static parts).
- `A.SHOW` platform position and `A.platform` group, used by the menus.

### Animation & flight: `SB.G` (hero.js)
- `G.hero` (state object from game.js: `pos, vel, q, held, D, idx, model, dash, dashCd, slam, ...`; add fields freely), `G.heroUpdate(dt)`, `G.pose(dt, time, showcase)`, `G.playCamera(dt)`, `G.showCamera(dt, time)`, `G.camBasis()`, `G.steer(dt)`, `G.setHero(i, preview)`, `G.getYaw()`, `G.look(yaw, pitch)`, `G.smash()`, `G.slam()`, `G.isTouch()`, `G.touchLook(dx, dy)`, `G.tryLock()`, `G.release()`, `G.boosting`, input handlers. Uses `G.K` (keys down) and `G.T` (touch state) objects from game.js.
- The menu "view" (`G.st.view`: 'home'|'play'|'character') drives `showCamera`. The UI calls `G.setHero(i, true)` to preview and `G.setHero(i)` to select.

### NPC & environment: `SB.A` (npc.js), `SB.Sky` (sky.js)
- `A.initTraffic()` (spawns vehicles and people, places street lights and traffic lights), `A.updateNPC(dt, time)`, `A.writeInstances()`, `A.burnCar(c)`, `A.cars`, `A.people`.
- `SB.Sky.update(cameraPos, dt)` every frame, `SB.Sky.setWeather(name)` / `SB.Sky.weathers` (list of names) / optional time of day. The sky may change `SB.sun`, `SB.hemi`, `scene.fog` colours at run time.

### Lead: game.js, ui.js, main.js
- `G.st` (mode 'menu'|'sandbox'|'race', `paused`, score...), `G.live()`, `G.addPts(n, label)`, `G.comboAdd(k)`, `G.unlock(id)`, `G.onBlocks(n)`, `G.onTowerDown(b, n, pos)`, `G.shakeAt(p, a)`, `G.race`, `G.buildRace()`, `G.capture`, `G.portrait`, the frame loop `G.frame` (order: hero → held → race → `A.updateNPC` → `G.updateProps` → `W.updateGroups` → `W.processDirty` → `W.updateDebris` → particles → `A.writeInstances` → pose/camera → `W.flush` → `SB.UI.tick` → render).
- Boot (main.js): `applySettings → W.generate → A.initTraffic → writeInstances → flush → G.buildRace → portraits → thumbnails → menu`.

### Abilities: `SB.G.abilities` (abilities.js, loaded after props.js)
- `SETS[heroId]`: up to three slots on G / V / T, each `{name, icon, cd, use() -> false if it could not start}`. Vanguard has none on purpose: he is the base kit.
- Longer effects are `{update(dt, t) -> true when finished, end()}`; `end()` must free meshes and undo buffs. `clear()` runs on hero switch, rebuild and quit.
- `G.cast(kind, fn, {wind, hold, free, track})` in hero.js plays a casting pose and calls `fn` on the release frame.
- Roster flags: `flight: false` (charged leap instead of flight, no racing), `weapon: 'axe'` (axe combo and carried gear).
- Hero look: `celMaterial` (three-step light) plus an `inkMaterial` outline that shares the skinned geometry; `inkBody` draws the muscle lines.

### Touch and small screens: `js/touch.js`, `css/mobile.css`
- `SB.isTouch()` (core.js) is the one test for touch mode: the setting, else the last input used (`SB.device.touch`). `SB.device = {coarse, hasTouch, phone, touch}`. On `<body>`: `.touch` (on-screen controls in use), `.coarse` (finger is the main pointer), `.playing`.
- touch.js owns every finger on `#touch` and writes `G.T`. `UI.releaseTouch()` lets go of everything; opening any modal calls it.
- `SB.frameView(zoom, x, y)` shifts and zooms the picture without touching the game camera. Menus use it to fit the hero into the screen's `.stage` box; portrait play uses it to lift the hero above the controls.
- HUD parts on phones: keep clear of `--ctl-w`/`--ctl-h` (button cluster), `--stk-w` (stick side) and the safe areas `--sl --sr --st --sb`. Text for one input only goes in `.kb` or `.tc`.
- `.modes` and `.play` lay themselves out for two or three cards.

### Invasion mode: contracts
The enemy faction's name lives only in `SB.FACTION` (army.js). UI text reads it from there. `ARMY = SB.ARMY`.

**army.js** (warriors and weapons)
- `SB.FACTION = {name, adj, emblem: svg string, col: {armor, dark, skin, glow}}`.
- `ARMY.buildWarrior(kind) -> rig`, kind `'rifle' | 'blaster' | 'rocket' | 'cannon' | 'shield'`. Same pivot names, facing (+Z), rest pose and `height/footY/headY/handL/handR` as the hero rigs. Geometry and materials are shared between instances; at most 4 draw calls each. Extras: `rig.setWeapon(name|null)`, `rig.weapon`, `rig.muzzle` (Object3D, +Z is the firing direction), `rig.setFlash(k)` (hit flash 0..1), `rig.dispose()`.
- `ARMY.buildWeapon(name) -> Group` for `'rifle' | 'blaster' | 'rocket' | 'cannon' | 'shield' | 'missile'`; grip at the origin, barrel along +Z, `userData.muzzle` (Object3D). `userData.grip2` (Object3D) is where the left hand goes on two-handed ones.

**ships.js**
- `ARMY.buildShip(kind) -> ship`, kind `'lander'` (troop ship, about 46 m), `'battleship'` (about 75 m), `'fighter'` (patrol escort, about 14 m), `'mothership'` (about 190 m across). `ship.root` (Group, nose along +Z, origin at the hull centre), `ship.size {x, y, z}`, `ship.footY` (landed ground height below the origin), `ship.hit: [{x, y, z, r}]` local hit spheres, `ship.muzzles: Object3D[]`, `ship.ramp` (Object3D where troops appear, or null), `ship.coreAt` (Object3D: where its rocket core stands or hangs, or null), `ship.setDamage(k)` 0..1, `ship.setGear(k)` 0 flying .. 1 landed, `ship.setFlash(k)`, `ship.update(dt, t, thrust)`, `ship.dispose()`.
- `ARMY.buildCore() -> {root, height, hit, setDamage, setFlash, update(dt, t), dispose}` rocket core, base at y = 0, about 16 m tall.
- `ARMY.buildShield(radius) -> {mesh, setStrength(k), ripple(worldPos), shatter(), update(dt, t) -> true when gone, dispose}`.

**foe-anim.js**
- `ARMY.animate(rig, s, dt)` poses a warrior. The game owns `s` and only writes these: `s.mode` (`'idle' | 'walk' | 'run' | 'aim' | 'fly' | 'getup' | 'die' | 'deploy' | 'cheer'`), `s.speed` (m/s), `s.aimPitch`, `s.aimYaw` (relative to the body), `s.vel` (V3, when `'fly'`: knocked through the air), `s.dieKind` (`'front' | 'back' | 'blast'`). One-shots: `ARMY.play(s, name)` with `'fire' | 'melee' | 'dash' | 'hit' | 'throw' | 'reload'`. It never moves `rig.root`. `ARMY.newAnim() -> s`; `s.hitAt` (0..1) is the point of the strike within `'melee'`; `ARMY.animDone(s)` true when the one-shot or death has finished.

**hero.js reactions (animation owner)**: `G.heroReact(kind, dir, k)` with `'hit' | 'heavy' | 'ko' | 'revive' | 'victory'`. `'ko'` makes the hero ragdoll/collapse and blocks input until `'revive'`. It is pose and movement only; health belongs to invasion.js.

**Foes and damage**: `G.foes[]` holds `{type: 'foe', pos, vel, r, hy, mass, state, onHit(vx, vy, vz), ...}`. Punches, dash contact, `G.impulse`, shockwaves and every ability already loop over it and call `G.launch(o, vx, vy, vz)`, which calls `o.onHit`; damage follows from the size of that impulse. Ships register several entries (one per hit sphere) that forward to one owner.

**invasion.js**: `G.invasion = {state, update(dt), start(), stop(), hp, maxHp, hurt(n, from, kind), ...}`, `G.startInvasion()`, `st.mode === 'invasion'`. Its HUD markup and `css/invasion.css` are its own. Also `camera`, `overlay`, `drawMap`, `onTower`, `skip` (hooks for other files) and `debug` (tests only). Tuning numbers are at the top of the file. Contact hits are recognised by the exact vector hero.js passes to `G.launch` (`vel.x * .8 + dx`): change both together.

**Shared poses**: `SB.A.anim` (created in foe-anim.js, used by hero.js, so foe-anim.js loads first).

## Rules for everyone
- three.js r128 only (no newer APIs; `examples/js` addons only from `https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/...` and only if the lead agrees). No other network loads: textures are drawn on canvases or built procedurally. No images, no audio files.
- Performance: it must hold 60 fps on a mid-range laptop. Use `InstancedMesh` for anything repeated, merge static geometry, avoid per-frame allocations, and keep shadow casters reasonable.
- Original designs only. No characters, logos or names from existing franchises (no Invincible, Marvel, DC...), even renamed. Exception, at the owner's request: the invasion mode uses the faction name and the look of the owner's reference sheet; no named characters from any franchise.
- Keep the game loadable at every step: save files in syntactically valid states (`node --check js/<file>.js`).
- **Testing:** a dev server serves the live files at `http://localhost:8766/`. Open **your own** tab (`tabs_create`, then `navigate` it to that address). Never close or navigate tabs you didn't create, and close yours when done. Use `read_console_messages` and `javascript_tool` (e.g. `SB.G.startSandbox()`, `SB.G.hero.pos.set(...)`, `SB.W.generate()`). Background tabs run few frames, so call functions directly to check logic. After editing `index.html` the lead runs `refresh.sh`. Other agents edit at the same time, so an error in a file you don't own isn't yours: note it and carry on.
- Notes: write `/private/tmp/claude-501/s/330934649471/scratchpad/notes/<agent>.md` with (1) what you built, (2) API you added or changed, (3) requests for the lead or other agents, (4) new files and their load-order position, (5) known issues.

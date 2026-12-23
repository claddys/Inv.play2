/* Skybreaker — props: physics of loose objects (grab, carry, aimed throws, flight, impacts, prop-vs-prop and prop-vs-hero
   collisions, ground holes and water, explosions, shockwaves).  OWNER: physics agent */
(() => {
  const SB = window.SB, C = SB.C, U = SB.U, W = SB.W, A = SB.A, FX = SB.FX, au = SB.audio;
  const { V3, Qt, rnd, clamp, sstep, UP } = U;
  const { HALF, PITCH, GRAV } = C;
  const scene = SB.scene, camera = SB.camera;
  const prof = SB.profile;
  const _v = new V3(), _v2 = new V3(), _v3 = new V3(), _n = new V3(), _q = new Qt(), _q2 = new Qt(), _e = new THREE.Euler(), _dir = new V3(), _o = new V3(), _t = new V3();
  const G = SB.G, st = G.st, hero = G.hero, live = G.live, loose = G.props;
  const camF = G.camF, camR = G.camR, camFF = G.camFF;
  const gh = (x, z) => W.groundHeightAt ? W.groundHeightAt(x, z) : 0;
  const isWater = (x, z) => !!(W.waterAt && W.waterAt(x, z));
  const waterY = () => W.waterLevel ? W.waterLevel() : 0;
  hero.carryMul = 1; hero.load = 0; hero.heldMass = 0; hero.liftT = .35;

  // hero strength factor (~1 for an average hero). Uses the roster's throw number and/or stats.strength (1-10) when present.
  function strength() {
    const D = hero.D || {};
    let s = D.throw ? D.throw / 215 : 1;
    if (D.stats && typeof D.stats.strength === 'number') s = s * .4 + (D.stats.strength / 7) * .6;
    return clamp(s, .5, 1.8);
  }
  const isBig = () => hero.D && (hero.D.size === 'brute' || hero.D.id === 'monarch');

  /* =================== props =================== */
  function launch(p, vx, vy, vz) {
    if (p.state === 'held') return;
    if (p.type === 'foe') { p.onHit(vx, vy, vz); return; }   // enemies turn the impulse into damage
    if (p.type === 'person' && p.state !== 'fly' && p.state !== 'down' && live() && !G.muted) { st.session.people++; prof.stats.people++; G.addPts(10); }
    p.state = 'fly'; p.vel.set(vx, vy, vz); p.t = 0; p.thrown = false; p.wet = false;
    const s = 8 / Math.sqrt(Math.max(.3, p.mass || 1));
    p.av.set((rnd() - .5) * s, (rnd() - .5) * s, (rnd() - .5) * s);
  }
  // drop a prop into physics without scoring (it fell into a hole, the ground went from under it...)
  function drop(p, vx, vy, vz) {
    if (p.state === 'held') return;
    p.state = 'fly'; p.vel.set(vx, vy, vz); p.t = 0; p.thrown = false; p.wet = false;
    p.av.set((rnd() - .5) * 1.5, (rnd() - .5) * .5, (rnd() - .5) * 1.5);
  }
  function explodeCar(c, delay) {
    if (c.burnt) return;
    if (delay) { if (c.boomT <= 0) c.boomT = delay; return; }
    c.burnt = true; c.fireT = 8 + rnd() * 6; A.burnCar(c);
    if (live() && !G.muted) { st.session.cars++; prof.stats.cars++; G.addPts(50); G.comboAdd(8); if (prof.stats.cars >= 25) G.unlock('cars25'); }
    const bus = c.type === 'car' && c.T && c.T.name === 'bus';
    FX.boom(c.pos, bus ? 1.8 : 1.1); au.boom(.8, c.pos); G.shakeAt(c.pos, .5);
    W.destroySphere(c.pos, 3, null, 0);
    // bits of the car: panels, glass
    if (W.spawnDebris) {
      for (let k = 0; k < 4; k++) W.spawnDebris(c.pos.x, c.pos.y + .5, c.pos.z, (rnd() - .5) * 22, 8 + rnd() * 12, (rnd() - .5) * 22, .12, .12, .13, .7 + rnd() * .5, false, W.K_STEEL_BOX || 0);
      for (let k = 0; k < 5; k++) W.spawnDebris(c.pos.x, c.pos.y + 1, c.pos.z, (rnd() - .5) * 18, 6 + rnd() * 10, (rnd() - .5) * 18, .55, .65, .7, .35 + rnd() * .3, false, W.K_GLASS);
    }
    if (c.pos.y - Math.max(0, gh(c.pos.x, c.pos.z)) < c.hy + 1.5 && !isWater(c.pos.x, c.pos.z)) FX.crater(c.pos.x, c.pos.z, bus ? 4.5 : 3);
    G.impulse(c.pos, 14, 22, true, c);
  }
  G.impulse = (p, R, power, chain, skip) => {
    const R2 = R * R;
    const hit = o => {
      if (o === skip || o.state === 'held') return;
      const dx = o.pos.x - p.x, dy = o.pos.y - p.y, dz = o.pos.z - p.z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > R2) return;
      const d = Math.sqrt(d2) || 1, f = (1 - d / R) * power / Math.sqrt(o.mass);
      launch(o, o.vel.x * .3 + dx / d * f, Math.abs(o.vel.y) * .3 + f * .7 + 4, o.vel.z * .3 + dz / d * f);
      if (chain && o.type === 'car' && d < R * .55) explodeCar(o, .15 + rnd() * .35);
    };
    A.cars.forEach(hit); A.people.forEach(hit); loose.forEach(hit);
    // enemies: measured from the surface of their hit volume (ships are far bigger than the blast)
    if (!G.muted) for (const o of G.foes) {
      if (o === skip || o.state === 'held') continue;
      const dx = o.pos.x - p.x, dy = o.pos.y - p.y, dz = o.pos.z - p.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, gap = Math.max(0, d - o.r);
      if (gap > R) continue;
      const f = (1 - gap / R) * power / (o.big ? 1.2 : Math.sqrt(o.mass));
      G.hitPoint.set(p.x, p.y, p.z); launch(o, dx / d * f, Math.max(0, dy / d * f) + f * .5 + 2, dz / d * f);
    }
    W.pushDebris(p, R, power);
    if (p.y < 12) W.hitFurniture(p, R * .7);
  };
  // enemy volumes: nearest big one (ship, shield) along a ray → distance or −1, and the one a sphere touches
  G.hitPoint = new V3();
  G.foeRay = (o, d, max) => {
    let best = -1;
    for (const q of G.foes) {
      if (!q.big || q.state === 'held') continue;
      const x = q.pos.x - o.x, y = q.pos.y - o.y, z = q.pos.z - o.z, b = x * d.x + y * d.y + z * d.z, h = b * b - (x * x + y * y + z * z) + q.r * q.r;
      if (h < 0 || b < 0) continue;
      const t = Math.max(0, b - Math.sqrt(h)); if (t < max && (best < 0 || t < best)) best = t;
    }
    return best;
  };
  G.foeAt = (p, R) => { for (const q of G.foes) if (q.state !== 'held' && q.pos.distanceToSquared(p) < (q.r + R) * (q.r + R)) return q; return null; };
  function shockwave(p, R) {
    const fl = gh(p.x, p.z), pos = new V3(p.x, fl + .5, p.z), wet = isWater(p.x, p.z);
    FX.ring(_v.set(p.x, (wet ? waterY() : Math.max(0, fl)) + .8, p.z), UP, 2, R * 1.4, 1.1, .9);
    FX.ring(_v.set(p.x, (wet ? waterY() : Math.max(0, fl)) + 1.5, p.z), UP, 1, R * .8, .7, .7, 0xffe2a8);
    if (wet) { W.splash(p.x, p.z, clamp(R / 12, 1.5, 5)); W.splash(p.x + 6, p.z - 4, 1.5); W.splash(p.x - 5, p.z + 5, 1.5); }
    else {
      for (let i = 0; i < 70; i++) {
        const a = i / 70 * 6.28, s = R * (1 + rnd() * .5), c = .62 + rnd() * .15;
        FX.smoke.emit(p.x + Math.cos(a) * 3, fl + 1.5, p.z + Math.sin(a) * 3, Math.cos(a) * s, rnd() * 6, Math.sin(a) * s, c, c * .95, c * .88, 7 + rnd() * 5, 2.5 + rnd() * 2, 6, 1.6, .8, .85);
      }
      // a real crater: the ground gives way under the slam
      if (W.crater) W.crater(p.x, p.z, R * .24, clamp(R * .065, 1.5, 4.5), { scorch: .35 });
      else FX.crater(p.x, p.z, R * .32);
    }
    W.destroySphere(pos, R * .35, null, 0);
    W.carveGround(p, R * .65);
    G.impulse(pos, R * 1.3, 55, true);
    W.hitFurniture(pos, R * .9);
    au.boom(1.3, pos); FX.shake = Math.max(FX.shake, 1.6 * SB.settings.shake);
    if (live()) { prof.stats.slams++; G.unlock('slam'); G.addPts(100, 'Ground slam'); }
  }

  /* =================== slabs torn out of the ground =================== */
  const slabMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: W.TEX_CON || null, roughness: .95, metalness: 0, flatShading: true, envMapIntensity: .35 });
  const SURF = { road: '#3a3b3f', lot: '#4a4b4f', sidewalk: '#b9b3a8', plaza: '#c9c1b2', grass: '#5f8a3e', sand: '#d8c69a', pier: '#8a6a48' };
  function surfaceAt(x, z) {
    const m = W.map;
    if (m && typeof m.surfaceAt === 'function') { try { const s = m.surfaceAt(x, z); if (s) return s; } catch (e) { } }
    const lx = ((x + HALF) % PITCH + PITCH) % PITCH, lz = ((z + HALF) % PITCH + PITCH) % PITCH;
    return lx < 15 || lz < 15 ? 'road' : 'sidewalk';
  }
  // the slab's outline uses the same rim function as the hole it leaves, so it fits back in
  function makeSlab(x, z, r, depth, ph, surf) {
    const N = 18, rimK = W.rimK || (() => 1), top = U.col(SURF[surf] || SURF.road), grass = surf === 'grass' || surf === 'sand';
    const edge = U.col(grass ? '#4a3a2a' : '#6f6b64'), dirt = U.col('#6b5340'), deep = U.col('#4d3a2b');
    // rings from the surface down: z = depth below the top
    const zs = [0, grass ? .18 : .32, depth * .62, depth], rings = [];
    for (let k = 0; k < zs.length; k++) {
      const ring = [];
      for (let i = 0; i < N; i++) {
        const a = i / N * Math.PI * 2, rr = r * rimK(a, ph) * (1 - .48 * zs[k] / depth) * (k === 0 ? .97 : .93 + rnd() * .08);
        ring.push([Math.cos(a) * rr, depth / 2 - zs[k] + (k ? (rnd() - .5) * .2 : (rnd() - .5) * .05), Math.sin(a) * rr]);
      }
      rings.push(ring);
    }
    const pos = [], cl = [], uv = [];
    const put = (p, c) => { const v = .86 + rnd() * .24; pos.push(p[0], p[1], p[2]); cl.push(c.r * v, c.g * v, c.b * v); uv.push(p[0] * .25 + p[1] * .1, p[2] * .25 + p[1] * .1); };
    const tri = (a, b, c, ca, cb, cc) => { put(a, ca); put(b, cb); put(c, cc); };
    const tc = [0, depth / 2 + .02, 0], bc = [(rnd() - .5) * r * .2, -depth / 2 - .5 - rnd() * .5, (rnd() - .5) * r * .2];
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      tri(tc, rings[0][j], rings[0][i], top, top, top);
      for (let k = 0; k < rings.length - 1; k++) {
        const ca = k === 0 ? edge : k === 1 ? dirt : deep, cb = k === 0 ? (grass ? dirt : edge) : k === 1 ? deep : deep;
        tri(rings[k][i], rings[k][j], rings[k + 1][j], ca, ca, cb); tri(rings[k][i], rings[k + 1][j], rings[k + 1][i], ca, cb, cb);
      }
      tri(bc, rings[rings.length - 1][i], rings[rings.length - 1][j], deep, deep, deep);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, slabMat); m.castShadow = true; m.receiveShadow = true; scene.add(m);
    const mass = 6 * (r / 4.2) * (r / 4.2) * (depth / 2.6);
    const p = SB.mkProp('slab', { mesh: m, r: r * .9, hy: depth * .5, mass, state: 'rest' });
    p.pos.set(x, gh(x, z) - depth / 2 + .02, z);
    return p;
  }
  function tearGround(x, z) {
    if (isWater(x, z)) { W.splash && W.splash(x, z, 1.4); return null; }
    const s = strength(), r = (isBig() ? 4.8 : 3.8) + s * .7, depth = 2.2 + r * .1, ph = rnd() * 6.283;
    const surf = surfaceAt(x, z);
    const p = makeSlab(x, z, r, depth, ph, surf);
    if (W.digHole) W.digHole(x, z, r, depth, ph); else FX.crater(x, z, r * 1.15);
    addLoose(p);
    const c = U.col(SURF[surf] || SURF.road);
    for (let k = 0; k < 24; k++) FX.puff(x + (rnd() - .5) * r * 2, 1, z + (rnd() - .5) * r * 2, 1.1);
    if (W.dustCloud) W.dustCloud(x, .5, z, r * 2.2, 14, U.col('#9b8a74'));
    for (let k = 0; k < 14; k++) {
      const a = rnd() * 6.28, sp = 4 + rnd() * 8;
      W.spawnDebris(x + Math.cos(a) * r, .4, z + Math.sin(a) * r, Math.cos(a) * sp, 6 + rnd() * 8, Math.sin(a) * sp, c.r, c.g, c.b, .4 + rnd() * .6, false, W.K_CON || 0);
    }
    au.rumble(.8); au.crunch(1, p.pos); FX.shake = Math.max(FX.shake, .8 * SB.settings.shake);
    G.impulse(_v.set(x, 0, z), r * 2.5, 14, false, p);
    W.hitFurniture(_v.set(x, 0, z), r * 1.5);
    G.unlock('ground');
    return p;
  }

  /* =================== grab, carry & throw =================== */
  function addLoose(p) {
    loose.push(p);
    if (loose.length > 40) {
      const k = loose.findIndex(o => o.state === 'rest');
      if (k >= 0) { const o = loose.splice(k, 1)[0]; scene.remove(o.mesh); o.mesh.geometry.dispose(); }
    }
  }
  function findGrab() {
    const hp = hero.pos; let best = null, bd = 1e9;
    const test = o => { if (o.state === 'held') return; const d = o.pos.distanceTo(hp) - o.r; if (d < 6 && d < bd) { bd = d; best = o; } };
    A.cars.forEach(test); A.people.forEach(test); loose.forEach(test);
    if (best) return { kind: 'prop', o: best };
    const c = W.nearestCell(hp, 9);
    if (c >= 0) return { kind: 'cell', i: c };
    if (hp.y - gh(hp.x, hp.z) < 14) return { kind: isWater(hp.x + camFF.x * 3, hp.z + camFF.z * 3) ? 'water' : 'ground' };
    return null;
  }
  const NAME = o => o.type === 'car' ? (o.T.name === 'bus' ? 'the bus' : o.T.name === 'van' ? 'a van' : o.T.name === 'truck' ? 'the truck' : o.T.name === 'boat' ? 'the boat' : 'a car')
    : o.type === 'person' ? 'a person' : o.type === 'slab' ? 'the slab' : o.type === 'chunk' ? 'the chunk' : 'it';
  G.grabHint = () => {
    if (hero.held) return 'Throw ' + NAME(hero.held);
    const g = findGrab();
    if (!g || g.kind === 'water') return '';
    if (g.kind === 'prop') return 'Grab ' + NAME(g.o);
    if (g.kind === 'cell') return 'Rip off a chunk of building';
    return 'Tear up the ground';
  };
  G.canGrab = () => !hero.held && !!findGrab();
  function tearChunk(i) {
    const b = W.cB[i], list = [];
    const sx = W.wx(W.cX[i]) < hero.pos.x ? 1 : -1, sz = W.wx(W.cZ[i]) < hero.pos.z ? 1 : -1;
    const big = isBig() || strength() > 1.25 ? 3 : 2;
    for (let dy = 0; dy < 2; dy++) for (let dz = 0; dz < big; dz++) for (let dx = 0; dx < big; dx++) {
      const x = W.cX[i] - dx * sx, y = W.cY[i] + dy, z = W.cZ[i] - dz * sz;
      if (x < 0 || z < 0 || y >= C.GY || x >= C.GX || z >= C.GZ) continue;
      const j = W.grid[W.gi(x, y, z)] - 1; if (j >= 0 && W.cB[j] === b) list.push(j);
    }
    const ch = W.makeChunk(list);
    const p = SB.mkProp('chunk', { mesh: ch.mesh, r: ch.r, hy: ch.hy, mass: Math.max(2, (ch.n || list.length) * .9), state: 'rest' }); p.pos.copy(ch.pos);
    addLoose(p);
    for (let k = 0; k < 10; k++) FX.puff(p.pos.x, p.pos.y, p.pos.z, 1);
    if (ch.glass) FX.glass(p.pos.x, p.pos.y, p.pos.z, 12);
    au.crunch(1, p.pos); FX.shake = Math.max(FX.shake, .5 * SB.settings.shake);
    return p;
  }
  function beginHold(p) {
    if (p.type === 'person' && p.state !== 'fly' && live()) { st.session.people++; prof.stats.people++; G.addPts(10); }
    p.state = 'held'; hero.held = p; hero.holdT = 0; hero.holdFrom.copy(p.pos);
    p.vel.set(0, 0, 0); p.av.set(0, 0, 0);
    const s = strength(), m = p.mass || 1;
    hero.heldMass = m;
    hero.load = clamp(m / (14 * s), 0, 1);                // 0 = feather, 1 = as heavy as this hero can manage
    hero.carryMul = clamp(1 - hero.load * .55, .45, 1);  // flight speed multiplier while carrying (for hero.js)
    hero.liftT = clamp(.2 + m * .05 / s, .2, .95);        // seconds to haul it into the carry position
    hero.twoHands = p.type !== 'person';
  }
  function endHold() { hero.held = null; hero.heldMass = 0; hero.load = 0; hero.carryMul = 1; hero.twoHands = false; }
  // G.grab(): pick something up now. Returns the prop, or null.
  G.grab = () => {
    if (hero.held || hero.grabCd > 0 || (G.race && G.race.state === 'count')) return null;
    const g = findGrab();
    if (!g || g.kind === 'water') return null;
    hero.grabCd = .25;
    let p;
    if (g.kind === 'prop') p = g.o;
    else if (g.kind === 'cell') p = tearChunk(g.i);
    else p = tearGround(hero.pos.x + camFF.x * 3, hero.pos.z + camFF.z * 3);
    if (!p) return null;
    beginHold(p);
    return p;
  };
  // aim: where the camera's centre ray first hits a building or the ground
  function aimPoint(out) {
    camera.getWorldDirection(_dir);
    const skip = camera.position.distanceTo(hero.pos) + 1.5;
    _o.copy(camera.position).addScaledVector(_dir, skip);
    let t = W.raycast ? W.raycast(_o, _dir, 1600) : -1;
    if (_dir.y < -1e-4) { const tg = (0 - _o.y) / _dir.y; if (tg > 0 && (t < 0 || tg < t)) t = tg; }
    const tf = G.foes.length ? G.foeRay(_o, _dir, 1200) : -1; if (tf >= 0 && (t < 0 || tf < t)) t = tf + 1;
    if (t < 0) t = 1200;
    return out.copy(_o).addScaledVector(_dir, t);
  }
  // velocity of the given speed that lands on target (low arc); falls back to a 45-degree lob when out of range
  function ballistic(from, target, speed, out) {
    const dx = target.x - from.x, dy = target.y - from.y, dz = target.z - from.z, hx = Math.sqrt(dx * dx + dz * dz);
    if (hx < 1) return out.set(dx, dy, dz).normalize().multiplyScalar(speed);
    const g = GRAV, s2 = speed * speed, disc = s2 * s2 - g * (g * hx * hx + 2 * dy * s2);
    const th = disc >= 0 ? Math.atan((s2 - Math.sqrt(disc)) / (g * hx)) : Math.PI / 4;
    const c = Math.cos(th) * speed / hx;
    return out.set(dx * c, Math.sin(th) * speed, dz * c);
  }
  // G.throwHeld(): release what the hero is holding toward the crosshair. Returns the prop, or null.
  G.throwHeld = () => {
    const p = hero.held; if (!p) return null;
    endHold();
    const s = strength(), m = p.mass || 1;
    let speed = (hero.D.throw || 215) * (p.type === 'person' ? .3 : clamp(1.25 / (1 + m * .05 / s), .42, 1.2));
    speed += Math.max(0, hero.vel.dot(camF)) * .9;
    ballistic(p.pos, aimPoint(_t), speed, p.vel);
    p.state = 'fly'; p.t = 0; p.thrown = true; p.hitN = 0; p.craters = 0; p.wet = false;
    // end-over-end tumble, slower for heavy things
    _v.crossVectors(p.vel, UP); if (_v.lengthSq() < 1e-6) _v.copy(camR);
    _v.normalize().multiplyScalar(-(p.type === 'person' ? 5 : 7 / Math.sqrt(m + .5)));
    p.av.set(_v.x + (rnd() - .5) * 1.5, (rnd() - .5) * 1.5, _v.z + (rnd() - .5) * 1.5);
    au.whoosh();
    if (live()) { prof.stats.throws++; if (p.type === 'car') G.unlock(p.T && p.T.name === 'bus' ? 'bus' : 'throwcar'); }
    return p;
  };
  // G.grabOrThrow(): one-button version. If hero.js sets G.onThrowStart(prop) and it returns true, the release is
  // left to the animation, which must call G.throwHeld() at the release frame.
  G.grabOrThrow = () => {
    if (hero.grabCd > 0 || (G.race && G.race.state === 'count')) return;
    if (hero.held) {
      hero.grabCd = .25;
      if (typeof G.onThrowStart === 'function') { try { if (G.onThrowStart(hero.held) === true) return; } catch (e) { console.warn(e); } }
      G.throwHeld(); return;
    }
    G.grab();
  };
  G.heldInfo = () => hero.held ? { prop: hero.held, type: hero.held.type, mass: hero.heldMass, load: hero.load, carryMul: hero.carryMul, lifted: hero.holdT >= hero.liftT, twoHands: hero.twoHands } : null;
  // where the held prop sits: overhead in the hero's body frame (in front of the fist when flying flat), people in the hand
  function holdPoint(p, out) {
    const md = hero.model;
    if (p.type === 'person') {
      if (md && md.handR && md.handR.getWorldPosition) { md.handR.getWorldPosition(out); out.y -= .35; return out; }
      return out.set(.5, .35, .55).applyQuaternion(hero.q).add(hero.pos);
    }
    const rg = G.heroRig && G.heroRig(), top = rg && rg.headY != null ? Math.max(1.3, rg.headY + .6) : 1.3;
    return out.set(0, top + p.hy + (p.type === 'car' ? .4 : .2), 0).applyQuaternion(hero.q).add(hero.pos);
  }
  function updateHeld(dt) {
    const p = hero.held; if (!p) return;
    if (p.state !== 'held') { endHold(); return; }
    hero.holdT += dt;
    const k = sstep(0, hero.liftT || .35, hero.holdT);
    holdPoint(p, _v);
    p.pos.lerpVectors(hero.holdFrom, _v, k);
    if (p.type === 'person') p.q.copy(hero.q);
    else {
      // heavy things lag and sway a little as the hero turns
      _q.setFromAxisAngle(UP, G.getYaw ? G.getYaw() : 0);
      p.q.slerp(_q, 1 - Math.exp(-(10 / Math.sqrt(1 + (p.mass || 1) * .2)) * dt));
    }
    const sp = hero.vel.length();
    if (sp > 8 && p.type !== 'person' && k >= 1) {
      const n = W.destroySphere(p.pos, p.r * .8, hero.vel, sp);
      if (n && p.type === 'car' && !p.burnt && sp > 60) explodeCar(p);
    }
  }

  /* =================== flight, collisions, settling =================== */
  const NPC_STATES = { drive: 1, stop: 1, parked: 1, walk: 1, flee: 1 };
  function updateProps(dt, time) {
    const dmg = W.groundDamaged && W.groundDamaged();
    for (const c of A.cars) {
      if (c.boomT > 0) { c.boomT -= dt; if (c.boomT <= 0) explodeCar(c); }
      if (c.fireT > 0) {
        c.fireT -= dt;
        if (rnd() < .5) FX.fire.emit(c.pos.x + (rnd() - .5) * 1.5, c.pos.y + .6, c.pos.z + (rnd() - .5) * 2.5, (rnd() - .5) * 2, 4 + rnd() * 3, (rnd() - .5) * 2, 1, .5, .12, 1.6 + rnd() * 1.2, .6, 1, 1, 3, .9);
        if (rnd() < .25) { const g = .18 + rnd() * .12; FX.smoke.emit(c.pos.x, c.pos.y + 1.5, c.pos.z, (rnd() - .5) * 2, 5, (rnd() - .5) * 2, g, g, g, 3, 4, 3, .5, 2, .7); }
      }
      if (c.state === 'fly') flyProp(c, dt);
      else if (c.state === 'rest') restProp(c, dt);
      else if (dmg && NPC_STATES[c.state] && c.type === 'car' && !c.boat) groundCheck(c);
    }
    for (const p of A.people) {
      if (p.state === 'fly') flyProp(p, dt);
      else if (dmg && NPC_STATES[p.state]) groundCheck(p);
    }
    for (const o of loose) {
      if (o.state === 'fly') flyProp(o, dt);
      else if (o.state === 'rest') restProp(o, dt);
      o.mesh.position.copy(o.pos); o.mesh.quaternion.copy(o.q);
    }
    heroBump(dt);
  }
  // NPC-driven props walk or drive into fresh holes: hand them to physics so they fall in
  function groundCheck(p) {
    if (p.pos.y - p.hy > 1.5 || gh(p.pos.x, p.pos.z) > -.9 || isWater(p.pos.x, p.pos.z)) return;
    let vx = 0, vz = 0;
    if (p.type === 'car' && p.lane) { const s = (p.lane.sp || 10) * (p.lane.dir || 1); if (p.lane.ax === 'x') vx = s; else vz = s; }
    drop(p, vx, 0, vz);
  }
  function restProp(p, dt) {
    const fl = gh(p.pos.x, p.pos.z) + p.hy;
    if (p.pos.y > fl + .4) drop(p, 0, 0, 0);
    else if (p.pos.y < fl) p.pos.y = Math.min(fl, p.pos.y + dt * 6);
  }
  function flyProp(p, dt) {
    p.t += dt;
    const heavy = p.type !== 'person', m = p.mass || 1;
    const wet = isWater(p.pos.x, p.pos.z) && p.pos.y < waterY() + p.hy * .5;
    if (wet) {
      if (!p.wet) { p.wet = true; W.splash && W.splash(p.pos.x, p.pos.z, clamp(p.vel.length() / 25 * Math.sqrt(m) * .5, .6, 3.5)); p.vel.multiplyScalar(.35); }
      // people float, vehicles and chunks sink slowly
      const k = Math.exp(-2.5 * dt);
      p.vel.multiplyScalar(k);
      p.vel.y += (heavy ? -GRAV * .2 : (waterY() - p.hy * .2 - p.pos.y) * 8) * dt;
      p.av.multiplyScalar(k);
    } else p.vel.y -= GRAV * dt;
    let sp = p.vel.length();
    const steps = Math.min(16, 1 + Math.floor(sp * dt / 1.2)), h = dt / steps;
    let onFloor = false;
    for (let s = 0; s < steps; s++) {
      p.pos.addScaledVector(p.vel, h);
      if (heavy && sp > 15) {
        const rad = p.r * .8 + Math.min(3, Math.sqrt(m) * sp * .004);
        const n = W.destroySphere(p.pos, rad, p.vel, sp);
        if (n) {
          if (!p.hitN) firstImpact(p, sp, rad);
          p.hitN = (p.hitN || 0) + n;
          p.vel.multiplyScalar(Math.pow(.92, n / Math.sqrt(m / 3 + .2))); sp = p.vel.length();
          G.shakeAt(p.pos, Math.min(.6, n * .05));
          if (p.type === 'car' && !p.burnt && sp > 25) explodeCar(p);
        }
      } else if (W.resolveSphere && W.sphereHitsCells && W.sphereHitsCells(p.pos, Math.min(p.r * .7, 2.4))) {
        W.resolveSphere(p.pos, p.vel, Math.min(p.r * .7, 2.4), .3, .2);
        sp = p.vel.length();
      }
      const fl = gh(p.pos.x, p.pos.z) + p.hy;
      if (p.pos.y < fl) {
        p.pos.y = fl; onFloor = true;
        const vy = -p.vel.y;
        if (vy > 25 && heavy && !wet) groundImpact(p, vy, sp);
        if (vy > 4 && !wet) {
          p.vel.y = vy * (p.type === 'person' ? .2 : .28); p.vel.x *= .6; p.vel.z *= .6; p.av.multiplyScalar(.6);
          // landing on an edge kicks it into a tumble
          if (heavy) { p.av.x += (rnd() - .5) * vy * .05; p.av.z += (rnd() - .5) * vy * .05; }
        } else { p.vel.y = Math.max(0, p.vel.y); const f = Math.exp(-(wet ? 2 : 6) * h); p.vel.x *= f; p.vel.z *= f; }
      }
    }
    const w = p.av.length();
    if (w > .01) { _q.setFromAxisAngle(_v.copy(p.av).multiplyScalar(1 / w), w * dt); p.q.premultiply(_q); }
    if (sp > 6) collideProps(p, sp);
    if (sp > 14 && G.foes.length) hitFoes(p, sp, dt);
    if (sp > 18 && p.pos.y - Math.max(0, gh(p.pos.x, p.pos.z)) < 9) W.hitFurniture(p.pos, p.r + 1, p.vel.x, p.vel.z);
    if (onFloor) p.av.multiplyScalar(Math.exp(-3 * dt));
    if (onFloor && sp < 3 && p.t > .3) settle(p, dt);
  }
  // first contact with a building: the shell around the hole cracks, dust bursts out
  function firstImpact(p, sp, rad) {
    const m = p.mass || 1, e = m * sp;
    if (W.damageSphere) W.damageSphere(p.pos, rad, clamp(e / 400, 1, 5), p.vel, sp);
    for (let k = 0; k < Math.min(14, 4 + e / 120); k++) FX.puff(p.pos.x, p.pos.y, p.pos.z, 1.2);
    au.crunch(Math.min(1, .4 + e / 1500), p.pos);
    G.shakeAt(p.pos, Math.min(1, e / 1500));
  }
  function groundImpact(p, vy, sp) {
    const m = p.mass || 1;
    for (let k = 0; k < 8; k++) FX.puff(p.pos.x, Math.max(1, p.pos.y - p.hy), p.pos.z, 1);
    W.hitFurniture(p.pos, p.r + 2);
    if ((vy > 45 || sp > 80) && (p.craters || 0) < 2) {
      p.craters = (p.craters || 0) + 1;
      if (W.crater) W.crater(p.pos.x, p.pos.z, p.r * .9 + m * .08, clamp(vy * m * .0035, .3, 2.5), { scorch: .15 });
      else FX.crater(p.pos.x, p.pos.z, p.r * 1.1);
      G.impulse(p.pos, p.r * 4, 20, true, p); G.shakeAt(p.pos, Math.min(1, .4 + m * .05)); au.boom(.6, p.pos);
    }
    if (p.type === 'car' && !p.burnt && vy > 30) explodeCar(p);
  }
  // momentum exchange with other props (heavier things plough through lighter ones)
  function collideProps(p, sp) {
    const mp = p.mass || 1;
    const hitO = o => {
      if (o === p || o.state === 'held') return;
      const dx = o.pos.x - p.pos.x; if (dx > 14 || dx < -14) return;
      const dz = o.pos.z - p.pos.z; if (dz > 14 || dz < -14) return;
      const dy = o.pos.y - p.pos.y, rr = (p.r + o.r) * .8, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= rr * rr) return;
      const d = Math.sqrt(d2) || 1; _n.set(dx / d, dy / d, dz / d);
      const vrel = (p.vel.x - o.vel.x) * _n.x + (p.vel.y - o.vel.y) * _n.y + (p.vel.z - o.vel.z) * _n.z;
      if (vrel <= 0) return;
      const mo = o.mass || 1, j = 1.35 * vrel / (1 / mp + 1 / mo);
      p.vel.addScaledVector(_n, -j / mp);
      const kx = o.vel.x + _n.x * j / mo, ky = Math.max(o.vel.y + _n.y * j / mo, 0) + Math.min(9, j / mo * .2), kz = o.vel.z + _n.z * j / mo;
      if (o.state === 'fly') o.vel.set(kx, ky, kz); else launch(o, kx, ky, kz);
      o.pos.addScaledVector(_n, (rr - d) * .5);
      if (o.type === 'car' && vrel > 35) explodeCar(o);
      if (vrel > 12) au.crunch(Math.min(.8, vrel / 60), o.pos);
    };
    A.cars.forEach(hitO); if (p.type !== 'person') A.people.forEach(hitO); loose.forEach(hitO);
  }
  // flying cars, chunks and slabs hit enemies: swept test over the distance covered this frame
  function hitFoes(p, sp, dt) {
    const mp = p.mass || 1, L = sp * dt, ux = p.vel.x / sp, uy = p.vel.y / sp, uz = p.vel.z / sp;
    for (const q of G.foes) {
      if (q.state === 'held') continue;
      const own = q.owner || q; if (p.foeHit === own && st.time < p.foeT) continue;
      const x = q.pos.x - p.pos.x, y = q.pos.y - p.pos.y, z = q.pos.z - p.pos.z, s = clamp(x * ux + y * uy + z * uz, -L, 0);
      const cx = x - ux * s, cy = y - uy * s, cz = z - uz * s, rr = q.r + p.r * .8, d2 = cx * cx + cy * cy + cz * cz;
      if (d2 > rr * rr) continue;
      p.foeHit = own; p.foeT = st.time + .5;
      const d = Math.sqrt(d2) || 1, v = q.big ? sp * (1 + .25 * Math.sqrt(mp)) : 1.35 * sp * mp / (mp + (q.mass || 1));
      G.hitPoint.set(p.pos.x + ux * s + cx * p.r / d, p.pos.y + uy * s + cy * p.r / d, p.pos.z + uz * s + cz * p.r / d);
      launch(q, ux * v, uy * v + 4, uz * v);
      au.crunch(Math.min(1, .3 + v / 120), p.pos);
      if (!q.big) { p.vel.multiplyScalar(mp / (mp + q.mass)); return; }
      // a hull or a shield stops it: back to the surface, bounce, vehicles blow up
      const back = Math.max(-L, s - Math.sqrt(Math.max(0, rr * rr - d2)));
      p.pos.x += ux * back; p.pos.y += uy * back; p.pos.z += uz * back;
      _n.copy(p.pos).sub(q.pos).normalize(); p.vel.reflect(_n).multiplyScalar(.22);
      for (let k = 0; k < 5; k++) FX.puff(p.pos.x, p.pos.y, p.pos.z, .9);
      if (p.type === 'car') explodeCar(p);
      return;
    }
  }
  // ease onto a flat face (upright or upside down) instead of snapping, then rest
  function settle(p, dt) {
    p.vel.x *= Math.exp(-6 * dt); p.vel.z *= Math.exp(-6 * dt);
    if (p.type === 'person') {
      p.vel.set(0, 0, 0); p.av.set(0, 0, 0);
      p.state = 'down'; p.t = 2 + rnd() * 2; p.pos.y = gh(p.pos.x, p.pos.z) + .2;
      p.q.setFromEuler(_e.set(-Math.PI / 2, rnd() * 6, 0, 'YXZ'));
      return;
    }
    _v.set(0, 1, 0).applyQuaternion(p.q); const upright = _v.y >= 0;
    _v2.set(0, 0, 1).applyQuaternion(p.q); const yw = Math.atan2(_v2.x, _v2.z);
    _q2.setFromEuler(_e.set(upright ? 0 : Math.PI, yw, 0, 'YXZ'));
    p.av.multiplyScalar(Math.exp(-8 * dt));
    p.q.slerp(_q2, 1 - Math.exp(-9 * dt));
    if (Math.abs(p.q.dot(_q2)) > .9995 || p.t > 12) {
      p.q.copy(_q2); p.vel.set(0, 0, 0); p.av.set(0, 0, 0);
      p.state = 'rest';
    }
  }
  // the hero is a solid body too: flying props bounce off, a slowly moving hero shoves cars and chunks aside
  const HERO_R = 1.1;
  function heroBump(dt) {
    if (!live()) return;
    const hs = hero.vel.length(), hp = hero.pos;
    const f = o => {
      if (o.state === 'held' || o === hero.held) return;
      const dx = o.pos.x - hp.x; if (dx > 16 || dx < -16) return;
      const dz = o.pos.z - hp.z; if (dz > 16 || dz < -16) return;
      const dy = o.pos.y - hp.y, rr = o.r * .75 + HERO_R, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= rr * rr) return;
      const d = Math.sqrt(d2) || 1; _n.set(dx / d, dy / d, dz / d);
      if (o.state === 'fly') {
        if (o.thrown && o.t < .6) return;
        const vrel = (o.vel.x - hero.vel.x) * _n.x + (o.vel.y - hero.vel.y) * _n.y + (o.vel.z - hero.vel.z) * _n.z;
        if (vrel >= 0) return;
        o.vel.addScaledVector(_n, -1.4 * vrel);
        o.pos.addScaledVector(_n, rr - d);
        const knock = Math.min(14, -vrel * (o.mass || 1) * .03);
        if (hs < 60) hero.vel.addScaledVector(_n, -knock);
        FX.shake = Math.max(FX.shake, Math.min(.6, knock * .05) * SB.settings.shake);
        if (-vrel > 15) { au.crunch(Math.min(1, -vrel / 50), o.pos); FX.puff(o.pos.x, o.pos.y, o.pos.z, .8); }
        if (o.type === 'car' && -vrel > 45) explodeCar(o);
      } else if (hs < 18 && o.type !== 'person') {
        const pen = rr - d;
        if ((o.mass || 1) < 4.5) { o.pos.x += _n.x * pen; o.pos.z += _n.z * pen; }
        else { hp.x -= _n.x * pen; hp.z -= _n.z * pen; if (_n.y < -.5) hp.y -= _n.y * pen; const vn = hero.vel.dot(_n); if (vn > 0) hero.vel.addScaledVector(_n, -vn); }
      }
    };
    A.cars.forEach(f); A.people.forEach(f); loose.forEach(f);
  }

  G.launch = launch; G.drop = drop; G.explodeCar = explodeCar; G.shockwave = shockwave; G.updateHeld = updateHeld; G.updateProps = updateProps;
  G.aimPoint = aimPoint; G.ballistic = ballistic;
})();

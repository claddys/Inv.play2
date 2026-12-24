/* Skybreaker — invasion game mode (contracts in ARCHITECTURE.md, Invasion mode).
   Five landers put down around the city, each with a guarded rocket core. Losing all five drops the mothership's shield; its own
   core is the last target. Cores left alone launch strikes that wear the city down.
   Sections: tuning · stand-in models · shared helpers · projectiles · warriors · aircraft · strikes · landing sites · mothership ·
   hero health · phases · cinematic · HUD · minimap, thumbnail, results.   OWNER: game mode agent */
(() => {
  const SB = window.SB, C = SB.C, U = SB.U, W = SB.W, A = SB.A, FX = SB.FX, au = SB.audio, G = SB.G, UI = SB.UI;
  const ARMY = SB.ARMY = SB.ARMY || {};
  const { V3, Qt, rnd, clamp, lerp, sstep, UP } = U, { CH, GX, GY, GZ, GRAV } = C;
  const scene = SB.scene, camera = SB.camera, prof = SB.profile, st = G.st, hero = G.hero, race = G.race;
  const PI = Math.PI, TAU = PI * 2;
  const NAME = () => (SB.FACTION && SB.FACTION.name) || 'Flaxan';

  /* =================== tuning =================== */
  const T = {
    // hero
    hpBase: 130, hpDur: 18,          // health = base + per point of durability (6–10 → 238–310)
    regenDelay: 4, regen: 17,        // seconds without damage before healing, health per second
    lives: 4,                        // knock-outs that end the run
    koTime: 3.4, safeTime: 3,        // seconds down, seconds of protection afterwards
    // damage the player deals: the impulse of a hit (m/s) becomes damage. The budget stops effects that touch a target every frame.
    vsWarrior: 1.15,                 // warriors: impulse to damage, before armor
    minHit: 9, window: .06, contactEvery: .45, contactMax: 130, budget: 320, budgetRate: 340,
    leaperVsShips: 1.5,              // heroes who cannot fly only reach ships in short passes, so those hits count for more
    // ships
    coreHp: 3000, coreStep: 350,     // the core of each remaining ship grows a little tougher as others fall
    hullShare: .3,                   // damage to a hull that reaches its core
    guardShare: .22,                 // damage a core takes while shield carriers protect it
    battleshipHp: 2600, fighterHp: 150, motherHp: 10000,
    // warriors: hp, armor, range (m), cooldown (s), shots per burst, projectile, run speed
    kinds: {
      rifle: { hp: 50, armor: 5, range: 38, cd: 2.2, shots: 3, gap: .16, aim: .5, shot: 'bolt', run: 8, pts: 100 },
      blaster: { hp: 50, armor: 5, range: 20, cd: 1.5, shots: 2, gap: .2, aim: .35, shot: 'bolt', run: 9, pts: 100, dash: true },
      rocket: { hp: 55, armor: 5, range: 58, cd: 5, shots: 1, gap: 0, aim: .9, shot: 'missile', run: 7, pts: 150 },
      cannon: { hp: 90, armor: 8, range: 46, cd: 3.6, shots: 1, gap: 0, aim: .8, shot: 'plasma', run: 6, pts: 200 },
      shield: { hp: 90, armor: 8, range: 12, cd: 9, shots: 0, gap: 0, aim: 0, shot: null, run: 6.5, pts: 200 },
    },
    melee: 12, meleeCd: 1.6, dashCd: 6,
    band: [9, 10, 12, 13, 14],       // warriors a site can field, by ships already destroyed
    active: 13, cap: 30, capLow: 18, // alive at one site / in the whole city / on low quality and phones
    carriers: 2,
    shooters: [3, 4, 4, 5, 5, 6],    // warriors allowed to aim at once, by ships destroyed
    wakeR: 340, sleepR: 540,         // a site's warband exists while the hero is this close
    // projectiles: speed, damage, radius, splash, life
    shots: {
      bolt: { v: 105, dmg: 8, r: .5, splash: 0, life: 1.7, col: '#c77bff', cells: 0 },
      plasma: { v: 50, dmg: 20, r: .9, splash: 5, life: 4, col: '#a24bff', cells: 1 },
      missile: { v: 46, dmg: 22, r: .8, splash: 6, life: 5, col: '#d9d3e6', cells: 1.5, turn: 1.15 },
      heavy: { v: 92, dmg: 15, r: .9, splash: 3.5, life: 3.2, col: '#e08bff', cells: 1 },
    },
    // pressure on the city
    chargeFirst: [48, 60, 72, 84, 96], charge: 88, strikeHit: 2.6, strikeTime: 9, towerHit: .3, towerMax: 12,
    shell: [0, 50, 40, 32, 26, 13], shellHit: 1,
    // mothership
    lance: 8.5, lanceDmg: 42, lanceR: 7, pulseDmg: 28, pulseR: 78,
    mopTime: 40, intro: 13.2,
  };
  // nominal landing sites (the exact spot is searched around them) and the mothership's station over the central park
  const SITES = [['Downtown', 265, 115], ['Beachfront', -480, 505], ['Harbor', 605, 415], ['North lot', 275, -565], ['Westside', -475, -470]];
  const STATION = [-245, -20];

  /* =================== stand-in models (used only while army.js / ships.js / foe-anim.js do not provide the real ones) =================== */
  const lam = (hex, em) => new THREE.MeshLambertMaterial({ color: U.col(hex), emissive: U.col(em || '#000000') });
  const box = (g, m, x, y, z, a, b, c) => { const k = new THREE.Mesh(new THREE.BoxGeometry(a, b, c), m); k.position.set(x, y, z); g.add(k); return k; };
  const freeTree = o => o.traverse(n => { if (n.geometry) n.geometry.dispose(); if (n.material) n.material.dispose(); });
  const FB = {
    warrior(kind) {
      const root = new THREE.Group(), arm = lam('#c9c6d8'), skin = lam('#7a5fae'), glow = lam('#9a4bff', '#7a2bff'), piv = (p, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); p.add(o); return o; };
      const R = { root, height: 1.95, footY: -1, headY: .72 };
      R.hips = piv(root, 0, 0, 0); R.spine = piv(R.hips, 0, .1, 0); R.chest = piv(R.spine, 0, .25, 0); R.neck = piv(R.chest, 0, .25, 0); R.head = piv(R.neck, 0, .08, 0);
      box(R.chest, arm, 0, .02, 0, .5, .5, .3); box(R.hips, skin, 0, 0, 0, .36, .25, .24); box(R.head, skin, 0, .12, 0, .22, .3, .24);
      for (const [s, x] of [['L', 1], ['R', -1]]) {
        const sh = R['shoulder' + s] = piv(R.chest, x * .32, .16, 0), el = R['elbow' + s] = piv(sh, 0, -.3, 0), wr = R['wrist' + s] = piv(el, 0, -.28, 0); R['hand' + s] = piv(wr, 0, -.08, 0);
        const hp = R['hip' + s] = piv(R.hips, x * .12, -.08, 0), kn = R['knee' + s] = piv(hp, 0, -.42, 0), an = R['ankle' + s] = piv(kn, 0, -.42, 0);
        box(sh, arm, 0, -.14, 0, .15, .34, .15); box(el, arm, 0, -.14, 0, .12, .3, .12); box(hp, skin, 0, -.2, 0, .17, .42, .17); box(kn, arm, 0, -.2, 0, .14, .42, .14); box(an, arm, 0, -.04, .05, .14, .08, .28);
      }
      const gun = new THREE.Group(); box(gun, kind === 'shield' ? glow : arm, 0, 0, .3, kind === 'shield' ? .9 : .12, kind === 'shield' ? 1.1 : .14, kind === 'shield' ? .06 : .8); R.muzzle = piv(gun, 0, 0, .8); R.handR.add(gun);
      R.weapon = kind; R.setWeapon = () => { }; R.setFlash = k => { arm.emissive.setScalar(k * .8); }; R.dispose = () => freeTree(root);
      return R;
    },
    ship(kind) {
      const L = { lander: [24, 9, 46], battleship: [30, 14, 75], fighter: [11, 3, 14], mothership: [190, 34, 190] }[kind], root = new THREE.Group(), hull = lam('#a9a5bd'), dark = lam('#4b4560'), glow = lam('#9a4bff', '#8a35ff');
      const hit = [], muzzles = [], O = (x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); root.add(o); return o; }; let coreAt = null, ramp = null, footY = L[1];
      if (kind === 'mothership') {
        const d = new THREE.Mesh(new THREE.SphereGeometry(95, 32, 14), hull); d.scale.y = .16; root.add(d); const k = new THREE.Mesh(new THREE.CylinderGeometry(30, 18, 18, 16), dark); k.position.y = -14; root.add(k);
        for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, m = new THREE.Mesh(new THREE.SphereGeometry(4, 10, 8), glow); m.position.set(Math.cos(a) * 60, -11, Math.sin(a) * 60); root.add(m); muzzles.push(O(Math.cos(a) * 60, -15, Math.sin(a) * 60)); hit.push({ x: Math.cos(a) * 62, y: 0, z: Math.sin(a) * 62, r: 22 }); }
        hit.push({ x: 0, y: 0, z: 0, r: 34 }); coreAt = O(0, -39, 0); footY = 40;
      } else {
        const b = new THREE.Mesh(new THREE.OctahedronGeometry(1), hull); b.scale.set(L[0] / 2, L[1] / 2, L[2] / 2); root.add(b); box(root, dark, 0, -L[1] * .1, 0, L[0] * .5, L[1] * .5, L[2] * .6); box(root, glow, 0, 0, L[2] * .3, L[0] * .1, L[1] * .3, L[2] * .1);
        const r = L[1] * .62; for (let i = -2; i <= 2; i++) if (kind !== 'fighter' || !i) hit.push({ x: 0, y: 0, z: i * L[2] * .19, r: kind === 'fighter' ? 5 : r + 1.5 });
        muzzles.push(O(-L[0] * .2, -L[1] * .3, L[2] * .3), O(L[0] * .2, -L[1] * .3, L[2] * .3));
        if (kind === 'lander') { footY = 9; ramp = O(0, -8, 20); coreAt = O(19, -9, 0); for (const x of [-9, 9]) box(root, dark, x, -6, 0, 2, 7, 6); }
      }
      return { root, size: { x: L[0], y: L[1], z: L[2] }, footY, hit, muzzles, ramp, coreAt, setDamage(k) { hull.color.copy(U.col('#a9a5bd')).multiplyScalar(1 - k * .6); }, setGear() { }, setFlash(k) { hull.emissive.setScalar(k * .5); }, update() { }, dispose() { freeTree(root); } };
    },
    core() {
      const root = new THREE.Group(), arm = lam('#b9b5cc'), glow = lam('#a04bff', '#9a3bff'), b = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 3, 15, 8), arm); b.position.y = 7.5; root.add(b); box(root, glow, 0, 8, 1.9, 1.4, 9, 1.6); box(root, glow, 0, 8, -1.9, 1.4, 9, 1.6);
      return { root, height: 16, hit: [{ x: 0, y: 3, z: 0, r: 3 }, { x: 0, y: 8, z: 0, r: 2.6 }, { x: 0, y: 13, z: 0, r: 2.4 }], setDamage(k) { arm.color.copy(U.col('#b9b5cc')).multiplyScalar(1 - k * .6); }, setFlash(k) { arm.emissive.setScalar(k * .6); }, update(dt, t) { glow.emissiveIntensity = 1 + Math.sin(t * 4) * .3; }, dispose() { freeTree(root); } };
    },
    shield(R) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x9a4bff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }), mesh = new THREE.Mesh(new THREE.SphereGeometry(R, 40, 24), mat); let k = 0, rip = 0, gone = 0;
      return { mesh, setStrength(v) { k = v; }, ripple() { rip = 1; }, shatter() { gone = .01; }, update(dt) { rip = Math.max(0, rip - dt * 2); if (gone) { gone += dt; mesh.scale.setScalar(1 + gone * .3); } mat.opacity = Math.max(0, (.13 * k + rip * .15) * (1 - gone)); return gone > 1; }, dispose() { mesh.geometry.dispose(); mat.dispose(); } };
    },
    animate(rig, s, dt) {
      s.t = (s.t || 0) + dt; s.ph = (s.ph || 0) + s.speed * dt * 2.1; if (s.one && (s.oneT += dt) > .5) s.one = null;
      const w = s.mode === 'walk' || s.mode === 'run' || s.mode === 'deploy' ? Math.sin(s.ph) * .7 : 0, h = rig.hips; let hx = 0, hy = 0;
      if (s.mode === 'die') { const k = Math.min(1, s.t * 2); hx = (s.dieKind === 'front' ? 1.5 : -1.5) * k; hy = -.8 * k; } else if (s.mode === 'fly') hx = -1.2; else if (s.mode === 'getup') { hx = -1.2 * Math.max(0, 1 - s.t); hy = -.5 * Math.max(0, 1 - s.t); }
      if (s.mode !== s.last) { s.t = 0; s.last = s.mode; }
      h.rotation.x = hx; h.position.y = hy; rig.hipL.rotation.x = w; rig.hipR.rotation.x = -w; rig.kneeL.rotation.x = Math.max(0, -w); rig.kneeR.rotation.x = Math.max(0, w);
      const aim = s.mode === 'aim' || s.one === 'fire'; rig.shoulderR.rotation.x = aim ? -1.5 - (s.aimPitch || 0) : -.4 - w * .4; rig.shoulderL.rotation.x = aim ? -1.4 : w * .4; if (s.one === 'melee') rig.shoulderR.rotation.x = -2.6 + s.oneT * 4;
    },
  };
  const make = (fn, fb, ...a) => { if (typeof ARMY[fn] === 'function') try { const r = ARMY[fn](...a); if (r) return r; } catch (e) { console.error('[invasion] ' + fn, e); } return fb(...a); };
  const newAnim = () => ARMY.newAnim ? ARMY.newAnim() : { mode: 'idle', speed: 0, aimPitch: 0, aimYaw: 0, vel: new V3(), dieKind: 'back' };
  const animate = (r, s, dt) => ARMY.animate ? ARMY.animate(r, s, dt) : FB.animate(r, s, dt);
  const play = (s, n) => { if (ARMY.play) ARMY.play(s, n); else { s.one = n; s.oneT = 0; } };

  /* =================== state =================== */
  const root = new THREE.Group(); root.name = 'invasion';
  const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _p = new V3(), _q = new Qt(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
  const I = G.invasion = { state: 'off', hp: 0, maxHp: 1, city: 100, ko: 0, kos: 0, killed: 0, t: 0, T, root };
  let sites = [], M = null, warriors = [], air = [], strikes = [], timers = [], blasts = [], time = 0, lastHurt = -9, safe = 0, tokens = 0, shellT = 0, mopT = 0, towerLoss = 0, over = 0, tally = null, alarmT = 0, cap = 30, landed = false;
  const running = () => I.state === 'ships' || I.state === 'mothership' || I.state === 'mopup';
  const later = (s, fn) => timers.push({ t: s, fn });
  const award = (n, label) => { G.scoring = true; G.addPts(n, label); G.scoring = false; };
  const combo = k => { G.scoring = true; G.comboAdd(k); G.scoring = false; };
  const shake = k => { FX.shake = Math.max(FX.shake, k * SB.settings.shake); };
  const ground = (x, z) => W.groundHeightAt(x, z);
  const wet = (x, z) => W.map.isWater(x, z);
  const heroR = () => { const r = G.heroRig && G.heroRig(); return r && r.sc ? r.sc : 1; };
  const wrap = a => a - TAU * Math.round(a / TAU);
  const ex = (r, dt) => 1 - Math.exp(-r * dt);
  const small = () => SB.settings.quality === 'low' || G.isTouch();
  const addFoe = e => { e.type = 'foe'; G.foes.push(e); return e; };
  const GLOW = [.72, .35, 1];
  const spark = (p, n, sp, size = .7, c = GLOW) => { for (let i = 0; i < n; i++) FX.fire.emit(p.x, p.y, p.z, (rnd() - .5) * sp, (rnd() - .3) * sp, (rnd() - .5) * sp, c[0], c[1], c[2], size * (.6 + rnd() * .8), .3 + rnd() * .4, -.3, 1.2, -6, .95); };
  const glowMat = (hex, o) => new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false, side: THREE.DoubleSide });
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true).translate(0, .5, 0);
  function layBeam(m, a, b, r) { _d.copy(b).sub(a); const l = _d.length() || 1; m.position.copy(a); m.quaternion.setFromUnitVectors(UP, _d.multiplyScalar(1 / l)); m.scale.set(r, l, r); }
  // enemy explosion: breaks a little of the city without scoring it or hurting other enemies
  function blast(p, power, cells, push, crater) {
    G.muted = true;
    FX.boom(p, power); spark(p, 10 * power | 0, 30, 1.2);
    if (cells) W.destroySphere(p, cells, null, 40);
    if (push) G.impulse(p, push, 16 + push * .5, false);
    if (crater && p.y < 6 && !wet(p.x, p.z) && W.crater) W.crater(p.x, p.z, crater, crater * .28, { scorch: .8 });
    G.muted = false;
    au.boom(Math.min(1.4, .3 + power * .4), p); G.shakeAt(p, Math.min(1.6, power * .4));
  }

  /* =================== damage from the player =================== */
  // turns the impulse of a hit into damage for `o`: one hit per moment, body contact throttled, total rate capped
  function strike(o, q, vx, vy, vz) {
    let v = Math.sqrt(vx * vx + vy * vy + vz * vz); const now = st.time;
    if (!(v > T.minHit)) return 0;
    // hero.js sends exactly this vector for every frame the hero's body overlaps a target at speed
    if (Math.abs(vx - hero.vel.x * .8 - (q.pos.x - hero.pos.x)) < .01 && Math.abs(vz - hero.vel.z * .8 - (q.pos.z - hero.pos.z)) < .01) {
      if (now < (o.contactT || 0)) return 0;
      o.contactT = now + T.contactEvery; v = Math.min(q.big ? v * .75 : v, T.contactMax);
    }
    if (o.winT == null || now - o.winT > T.window) { o.winT = now; o.win = 0; }
    let d = v - o.win; if (d <= 0) return 0;
    o.win = v;
    o.bud = Math.min(T.budget, (o.bud == null ? T.budget : o.bud) + (now - (o.budT || 0)) * T.budgetRate); o.budT = now;
    d = Math.min(d, o.bud); o.bud -= d;
    return d;
  }
  // where a hit landed: given by props / abilities, else the surface point facing the hero
  G.hitPoint.x = NaN;
  function hitSpot(q, out) {
    if (isFinite(G.hitPoint.x)) out.copy(G.hitPoint); else out.copy(hero.pos);
    G.hitPoint.x = NaN;
    out.sub(q.pos); const l = out.length(); return l > q.r ? out.multiplyScalar(q.r / l).add(q.pos) : out.add(q.pos);
  }
  // hit spheres of a ship or core that pass damage on to one owner
  function volumes(list, node, owner, scale = 1) {
    return list.map(h => addFoe({
      big: true, owner, node, loc: new V3(h.x, h.y, h.z), pos: new V3(), vel: new V3(), r: h.r * scale, hy: h.r, mass: 4, state: 'ship', solid: true,
      onHit(vx, vy, vz) { const p = hitSpot(this, _p), d = strike(owner, this, vx, vy, vz) * (hero.D.flight === false ? T.leaperVsShips : 1); if (d > 0) owner.damage(d, p, this); },
    }));
  }
  function syncVol(v) { v.pos.copy(v.loc).applyMatrix4(v.node.matrixWorld); v.vel.set(0, 0, 0); }
  function dropVols(list) { for (const v of list) { v.state = 'held'; v.gone = true; } }
  const showHit = big => { H.mark.t = .16; H.mark.big = big; };
  function hitFx(p, d) { spark(p, 4 + d * .06 | 0, 22 + d * .1, .5 + d * .004); if (d > 60) FX.ring(p, _d.copy(hero.pos).sub(p).normalize(), .4, 3 + d * .03, .25, .8, 0xd9a0ff); }

  /* =================== projectiles (pooled, instanced) =================== */
  const shots = (() => {
    const out = {}, mk = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0; return { m, n, live: [], free: Array.from({ length: n }, () => ({ pos: new V3(), vel: new V3(), t: 0, def: null, lock: false })) }; };
    const col = k => T.shots[k].col, body = [[new THREE.CylinderGeometry(.16, .16, 1.3, 8).rotateX(PI / 2), '#c9c6d8'], [new THREE.ConeGeometry(.16, .5, 8).rotateX(PI / 2).translate(0, 0, .9), '#7a3bd0'], [new THREE.BoxGeometry(.7, .04, .35).translate(0, 0, -.5), '#5a5470'], [new THREE.BoxGeometry(.04, .7, .35).translate(0, 0, -.5), '#5a5470']];
    out.bolt = mk(new THREE.CylinderGeometry(.09, .09, 2.6, 6).rotateX(PI / 2), new THREE.MeshBasicMaterial({ color: col('bolt'), toneMapped: false, fog: false }), 90);
    out.heavy = mk(new THREE.CylinderGeometry(.24, .24, 4.4, 8).rotateX(PI / 2), new THREE.MeshBasicMaterial({ color: col('heavy'), toneMapped: false, fog: false }), 50);
    out.plasma = mk(new THREE.IcosahedronGeometry(.55, 1), new THREE.MeshBasicMaterial({ color: col('plasma'), toneMapped: false, fog: false }), 20);
    out.missile = mk(U.merge(body.map(b => [b[0], b[1], null])), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: U.col('#2a1440') }), 24);
    for (const k in out) { out[k].def = T.shots[k]; out[k].kind = k; root.add(out[k].m); }
    return out;
  })();
  function fire(kind, from, dir, dmg = 1) {
    const S = shots[kind], p = S.free.pop(); if (!p) return;
    p.pos.copy(from); p.vel.copy(dir).multiplyScalar(S.def.v); p.t = 0; p.dmg = dmg; p.lock = kind === 'missile'; S.live.push(p);
    spark(from, 3, 6, .5);
    if (kind === 'bolt') au.laser(.22, from); else if (kind === 'heavy') au.laser(.4, from); else au.plasma(.4, from);
  }
  // direction to where the hero will be, with an error that grows with distance and the hero's speed
  function aimAt(from, kind, err, out) {
    const v = T.shots[kind].v, d = from.distanceTo(hero.pos), t = Math.min(d / v, 1.4), k = kind === 'missile' ? .3 : .78;
    out.copy(hero.pos).addScaledVector(hero.vel, t * k * Math.min(1, 90 / (hero.vel.length() + 1)));
    const s = err * (1 + d * .02 + hero.vel.length() * .035);
    out.x += (rnd() - .5) * s; out.y += (rnd() - .5) * s * .7; out.z += (rnd() - .5) * s;
    return out.sub(from).normalize();
  }
  const Z = new V3(0, 0, 1), ONE = new V3(1, 1, 1), _m = new THREE.Matrix4();
  function updateShots(dt) {
    const hr = heroR(), guard = G.abilities ? G.abilities.guard() : 0;
    for (const key in shots) {
      const S = shots[key], D = S.def, L = S.live;
      for (let i = L.length - 1; i >= 0; i--) {
        const p = L[i]; p.t += dt; let end = p.t > D.life, hit = false;
        if (D.turn) { // homing; a dodge roll or a dash shakes it off
          if (p.lock && (hero.dodgeT > 0 || hero.dash > 0) && p.pos.distanceTo(hero.pos) < 45) p.lock = false;
          if (p.lock && p.t > .25 && !I.ko) { _a.copy(hero.pos).sub(p.pos).normalize(); _b.copy(p.vel).normalize(); _b.lerp(_a, Math.min(1, D.turn * dt / Math.max(.05, Math.acos(clamp(_b.dot(_a), -1, 1))))).normalize(); p.vel.copy(_b).multiplyScalar(D.v); }
          if (rnd() < .7) FX.smoke.emit(p.pos.x, p.pos.y, p.pos.z, 0, .5, 0, .6, .55, .68, .7, .9, 1.6, 1, .4, .5);
        }
        // swept test against the hero
        const len = D.v * dt; _a.copy(p.vel).multiplyScalar(1 / D.v);
        if (!I.ko && !over) {
          _b.copy(hero.pos).sub(p.pos); const s = clamp(_b.dot(_a), 0, len); _c.copy(p.pos).addScaledVector(_a, s); const d = _c.distanceTo(hero.pos);
          if (guard && d < guard) { p.pos.copy(_c); spark(_c, 5, 14, .6); FX.ring(_c, _a, .3, 2.5, .2, .8, hero.accHex); end = true; }
          else if (d < D.r + 1.05 * hr) { p.pos.copy(_c); hurt(D.dmg * p.dmg, _c, D.splash ? 'heavy' : 'hit', _a); hit = end = true; }
        }
        if (!end) {
          const n = Math.ceil(len / 2.4);
          for (let k = 0; k < n && !end; k++) { p.pos.addScaledVector(_a, len / n); if (p.pos.y < ground(p.pos.x, p.pos.z) + .1 || W.cellAt(p.pos) >= 0) hit = end = true; }
        }
        if (!end) continue;
        if (hit || D.splash) {
          if (D.splash) {
            const d = p.pos.distanceTo(hero.pos); if (d > D.r + 1.05 * hr && d < D.splash + hr && !I.ko) hurt(D.dmg * p.dmg * .6 * (1 - d / (D.splash + hr) * .6), p.pos, 'hit');
            blast(p.pos, .14 + D.splash * .03, rnd() < .5 ? D.cells : 0, D.splash);
          } else { spark(p.pos, 5, 14, .5); if (rnd() < .4) FX.puff(p.pos.x, p.pos.y, p.pos.z, .4); if (p.pos.y < 3) W.hitFurniture(p.pos, .8, _a.x * 8, _a.z * 8); }
        }
        L[i] = L[L.length - 1]; L.pop(); S.free.push(p);
      }
      for (let i = 0; i < L.length; i++) { const p = L[i]; _q.setFromUnitVectors(Z, _a.copy(p.vel).normalize()); _m.compose(p.pos, _q, ONE); _m.toArray(S.m.instanceMatrix.array, i * 16); }
      S.m.count = L.length; S.m.instanceMatrix.needsUpdate = true;
    }
  }
  function clearShots() { for (const k in shots) { const S = shots[k]; S.free.push(...S.live); S.live.length = 0; S.m.count = 0; } }

  /* =================== warriors =================== */
  const rigs = { rifle: [], blaster: [], rocket: [], cannon: [], shield: [] };   // resting rigs, reused between waves and runs
  const WR = .8;
  // surface under a warrior: ground, holes, or the top of the building cells below the feet
  function support(x, z, fy) {
    const g = ground(x, z), ix = W.toI(x), iz = W.toI(z);
    if (ix >= 0 && iz >= 0 && ix < GX && iz < GZ) { let iy = Math.min(GY - 1, W.toY(fy + .6)); for (let k = 0; k < 3 && iy >= 0; k++, iy--) if (W.grid[W.gi(ix, iy, iz)] > 0) return Math.max(g, (iy + 1) * CH); }
    return g;
  }
  const solidAt = (x, y, z) => { _d.set(x, y, z); return W.cellAt(_d) >= 0; };
  function blocked(w, x, z) {
    const fy = w.pos.y - w.hy;
    if (solidAt(x, fy + .7, z) || solidAt(x, fy + 1.7, z)) return true;
    if (wet(x, z)) return true;
    if (Math.abs(support(x, z, fy) - fy) > 1.6) return true;
    const s = w.site; if (s && s.core && s.state === 'landed') for (const v of s.vols) { const dx = x - v.pos.x, dy = w.pos.y - v.pos.y, dz = z - v.pos.z, r = v.r * .82 + .6; if (dx * dx + dy * dy + dz * dz < r * r && (w.pos.x - v.pos.x) ** 2 + (w.pos.z - v.pos.z) ** 2 > dx * dx + dz * dz) return true; }
    return false;
  }
  function spawnWarrior(kind, x, y, z, yaw, site, how) {
    const K = T.kinds[kind]; let rig = rigs[kind].pop();
    if (!rig) rig = make('buildWarrior', FB.warrior, kind);
    const w = { type: 'foe', kind, K, rig, s: newAnim(), pos: new V3(), vel: new V3(), r: .95, hy: -rig.footY, mass: .9, state: 'walk', hp: K.hp, yaw, site, st: 'patrol', t: 0, think: rnd() * .4, tx: x, tz: z, spd: 0, move: 0, cd: 1 + rnd() * K.cd, meleeCd: 1, dashCd: 2 + rnd() * T.dashCd, coverCd: 3 + rnd() * 4,
      alert: 0, los: false, shotsLeft: 0, shotT: 0, avoid: 0, avoidT: 0, flash: 0, dead: false, side: rnd() < .5 ? 1 : -1, n: warriors.length, aimYaw: 0, aimPitch: 0, onHit: hitWarrior };
    w.pos.set(x, y + w.hy, z); rig.root.visible = true; rig.root.position.copy(w.pos); rig.root.rotation.set(0, yaw, 0); if (rig.setFlash) rig.setFlash(0); if (rig.setGlow) rig.setGlow(1); if (rig.setField) rig.setField(true);
    if (how === 'drop') { w.st = 'fly'; w.state = 'fly'; w.vel.set(0, -12, 0); w.drop = true; }
    else if (how === 'ramp') { w.st = 'deploy'; w.t = 0; const a = yaw + (rnd() - .5) * 1.5, r = 12 + rnd() * 12; w.tx = x + Math.sin(a) * r; w.tz = z + Math.cos(a) * r; }
    root.add(rig.root); warriors.push(w); G.foes.push(w); return w;
  }
  function releaseWarrior(w) { w.gone = true; w.state = 'held'; root.remove(w.rig.root); rigs[w.kind].push(w.rig); }
  function hitWarrior(vx, vy, vz) {
    const w = this; if (w.dead || w.state === 'held') return;
    G.hitPoint.x = NaN;
    const v0 = Math.sqrt(vx * vx + vy * vy + vz * vz), light = v0 <= T.minHit;
    const d0 = light ? 0 : strike(w, w, vx, vy, vz); if (!light && d0 <= 0) return;
    let dmg = Math.max(0, d0 * T.vsWarrior - w.K.armor), fling = 1;
    if (w.kind === 'shield' && w.state !== 'fly') { // the projector stops half of what comes from the front
      const l = Math.hypot(vx, vz) || 1; if ((vx * Math.sin(w.yaw) + vz * Math.cos(w.yaw)) / l < -.3) { dmg *= .5; fling = .5; FX.ring(_a.set(w.pos.x - vx / l, w.pos.y + .3, w.pos.z - vz / l), _b.set(-vx / l, 0, -vz / l), .3, 2.4, .25, .9, 0xc77bff); au.shield(.2, w.pos); }
    }
    w.hp -= dmg; w.alert = 8; w.flash = 1;
    if (dmg > 0) showHit(w.hp <= 0);
    const k = Math.min(1, 46 / v0) * fling;
    if (v0 * fling > 5) { w.vel.set(vx * k, Math.max(vy * k, 3 + 5 * k), vz * k); w.state = 'fly'; w.st = 'fly'; w.t = 0; w.drop = false; w.s.vel.copy(w.vel); w.shotsLeft = 0; }
    else play(w.s, 'hit');
    if (w.hp <= 0) killWarrior(w, vx, vz);
  }
  function killWarrior(w, vx, vz) {
    if (w.dead) return; w.dead = true; w.state = 'held'; w.shotsLeft = 0; w.glow = 1; if (w.rig.setField) w.rig.setField(false);
    w.s.dieKind = w.st === 'fly' ? 'blast' : vx * Math.sin(w.yaw) + vz * Math.cos(w.yaw) > 0 ? 'front' : 'back';
    if (w.st !== 'fly') { w.st = 'die'; w.t = 0; }
    spark(w.pos, 8, 12, .5);
    if (tally && running()) { tally.warriors++; prof.stats.warriors = (prof.stats.warriors || 0) + 1; combo(10); award(w.K.pts); if (w.site && w.kind === 'shield' && w.site.core && w.site.state === 'landed') { const n = carriers(w.site); if (!n) say('Core exposed', w.site.name + ': hit it now', 'good', 2.2); } }
  }
  const carriers = s => { let n = 0; for (const w of warriors) if (w.site === s && w.kind === 'shield' && !w.dead && !w.gone) n++; return n; };
  // shot line from a point to the hero, buildings only
  function sees(x, y, z) { _a.set(x, y, z); _b.copy(hero.pos).sub(_a); const l = _b.length(); _b.multiplyScalar(1 / (l || 1)); const t = W.raycast(_a, _b, l); return t < 0 || t > l - 1.5; }
  function findCover(w) { // a nearby spot with a wall between it and the hero
    for (let i = 0; i < 7; i++) {
      const a = rnd() * TAU, r = 5 + rnd() * 11, x = w.pos.x + Math.cos(a) * r, z = w.pos.z + Math.sin(a) * r, y = w.pos.y;
      if (solidAt(x, y, z) || wet(x, z)) continue;
      if (!sees(x, y + .4, z)) { w.tx = x; w.tz = z; return true; }
    }
    return false;
  }
  function brain(w) { // a few decisions per second
    const s = w.site, K = w.K, dx = hero.pos.x - w.pos.x, dy = hero.pos.y - w.pos.y, dz = hero.pos.z - w.pos.z, dh = Math.hypot(dx, dz), d = Math.hypot(dh, dy), cx = s ? s.pos.x : STATION[0], cz = s ? s.pos.z : STATION[1];
    const awake = !I.ko && !over && d < 175;
    w.los = awake && sees(w.pos.x, w.pos.y + .55, w.pos.z);
    if (awake && ((w.los && d < 95) || d < 22)) { if (w.alert <= 0) for (const o of warriors) if (o !== w && !o.dead && o.pos.distanceToSquared(w.pos) < 900) o.alert = Math.max(o.alert, 5); w.alert = 7; }
    if (!awake) w.alert = 0;
    if (w.st === 'patrol') {
      if (w.alert > 0) { w.st = 'engage'; w.think = .1 + rnd() * .5; w.move = 0; return; }
      if (w.move <= 0 && rnd() < .3) { // next point of the round, shield carriers stay by the core
        const a = rnd() * TAU, r = w.kind === 'shield' ? 9 + rnd() * 5 : 15 + rnd() * 26, hx = w.kind === 'shield' && s && s.corePos ? s.corePos : null;
        w.tx = (hx ? hx.x : cx) + Math.cos(a) * r; w.tz = (hx ? hx.z : cz) + Math.sin(a) * r; w.move = 9; w.spd = 2.2;
      } else if (K.shot && s && s.aims.length && rnd() < .05 && tokens < 3 && !over && hero.pos.distanceTo(w.pos) < 300) { // potshots at the city
        const t = s.aims[rnd() * s.aims.length | 0]; w.rig.muzzle.getWorldPosition(_p); _a.set(t.x + (rnd() - .5) * 14, 8 + rnd() * t.y, t.z + (rnd() - .5) * 14).sub(_p).normalize(); w.yaw = Math.atan2(_a.x, _a.z); fire('bolt', _p, _a); play(w.s, 'fire');
      }
      return;
    }
    if (w.st === 'cover') { if (w.t > 2.2 || w.los && w.move <= 0) { w.st = 'engage'; } return; }
    if (w.st !== 'engage') return;
    if (w.alert <= 0) { w.st = 'patrol'; w.move = 0; return; }
    const low = Math.abs(dy) < 3.2;
    if (low && dh < 3.4 && w.meleeCd <= 0) { w.st = 'melee'; w.t = 0; w.did = false; w.move = 0; play(w.s, 'melee'); return; }
    if (low && (K.dash || w.kind === 'rifle') && dh > 6 && dh < 21 && w.dashCd <= 0 && w.los) { w.st = 'dash'; w.t = 0; w.move = 0; w.dashCd = T.dashCd * (.7 + rnd() * .8); play(w.s, 'dash'); au.whoosh(); return; }
    if (w.kind === 'shield') { // screens the core: stands between it and the hero
      if (s && s.corePos) { const a = Math.atan2(hero.pos.x - s.corePos.x, hero.pos.z - s.corePos.z) + w.side * .55; w.tx = s.corePos.x + Math.sin(a) * 9; w.tz = s.corePos.z + Math.cos(a) * 9; w.move = Math.hypot(w.tx - w.pos.x, w.tz - w.pos.z) > 2 ? 3 : 0; w.spd = K.run; } return;
    }
    if (w.los && w.cd <= 0 && d < K.range * 2.6 && tokens < T.shooters[Math.min(5, I.killed)]) { w.st = 'aim'; w.t = 0; w.move = 0; w.shotsLeft = K.shots; w.shotT = K.aim * (.8 + rnd() * .5); tokens++; return; }
    if (w.move > 0) return;
    if (w.coverCd <= 0 && w.los && rnd() < .4) { w.coverCd = 6 + rnd() * 6; if (findCover(w)) { w.st = 'cover'; w.t = 0; w.move = 4; w.spd = K.run; return; } }
    if (dh > K.range + 8 || !w.los) { const r = Math.max(4, Math.min(dh - K.range, 22)); w.tx = w.pos.x + dx / dh * r + (rnd() - .5) * 9; w.tz = w.pos.z + dz / dh * r + (rnd() - .5) * 9; w.move = 3; w.spd = K.run; }
    else if (dh < K.range * .4 && w.kind !== 'blaster') { w.tx = w.pos.x - dx / (dh || 1) * 9; w.tz = w.pos.z - dz / (dh || 1) * 9; w.move = 1.6; w.spd = K.run * .8; }
    else if (rnd() < .6) { if (rnd() < .3) w.side = -w.side; const r = 5 + rnd() * 5; w.tx = w.pos.x - dz / (dh || 1) * w.side * r; w.tz = w.pos.z + dx / (dh || 1) * w.side * r; w.move = 1.8; w.spd = 3.6; }
    // stay with the ship
    const lx = w.tx - cx, lz = w.tz - cz, ll = Math.hypot(lx, lz); if (ll > 78) { w.tx = cx + lx / ll * 74; w.tz = cz + lz / ll * 74; }
  }
  function flyWarrior(w, dt) {
    w.vel.y -= (w.drop ? 8 : GRAV) * dt; if (w.drop) w.vel.y = Math.max(w.vel.y, -26);
    const sp = w.vel.length(), n = Math.min(6, 1 + (sp * dt / 1.4 | 0)), h = dt / n; let floor = false;
    for (let i = 0; i < n; i++) {
      w.pos.addScaledVector(w.vel, h);
      if (W.sphereHitsCells(w.pos, WR)) { const s0 = w.vel.length(); W.resolveSphere(w.pos, w.vel, WR, .25, .3); const hitv = s0 - w.vel.length(); if (hitv > 16) { FX.puff(w.pos.x, w.pos.y, w.pos.z, .7); au.crunch(.3, w.pos); if (!w.dead) { w.hp -= (hitv - 12) * .8; if (w.hp <= 0) killWarrior(w, w.vel.x, w.vel.z); } } }
      const g = support(w.pos.x, w.pos.z, w.pos.y - w.hy) + w.hy * (w.drop ? 1 : .35);
      if (w.pos.y < g) { w.pos.y = g; floor = true; if (w.vel.y < 0) { if (w.vel.y < -14 && !w.drop) FX.puff(w.pos.x, w.pos.y, w.pos.z, .6); w.vel.y *= -.22; w.vel.x *= .62; w.vel.z *= .62; } }
    }
    if (wet(w.pos.x, w.pos.z) && w.pos.y < W.waterLevel() + .4) { if (W.splash) W.splash(w.pos.x, w.pos.z, .8); if (!w.dead) killWarrior(w, 0, 1); releaseWarrior(w); return; }
    if (w.drop && floor) { w.drop = false; w.st = 'engage'; w.state = 'walk'; w.alert = 6; w.vel.set(0, 0, 0); FX.puff(w.pos.x, w.pos.y - 1, w.pos.z, .8); FX.ring(_a.set(w.pos.x, w.pos.y - w.hy + .2, w.pos.z), UP, .4, 4, .4, .7, 0xc77bff); return; }
    if (floor && w.vel.lengthSq() < 9 && w.t > .35) {
      w.pos.y = support(w.pos.x, w.pos.z, w.pos.y - w.hy * .35) + w.hy; w.vel.set(0, 0, 0); w.t = 0;
      if (w.dead) { w.st = 'die'; } else { w.st = 'getup'; w.state = 'walk'; }
    } else if (w.t > 9) { w.dead ? releaseWarrior(w) : (w.hp = 0, killWarrior(w, 0, 1), releaseWarrior(w)); }
  }
  function walk(w, dt) {
    const dx = w.tx - w.pos.x, dz = w.tz - w.pos.z, d = Math.hypot(dx, dz);
    let sp = 0;
    if (w.move > 0 && d > .8) {
      w.move -= dt; let a = Math.atan2(dx, dz); w.avoidT -= dt;
      if (w.avoidT <= 0) { // feelers: straight on, else the smallest turn that is free
        w.avoidT = .16 + rnd() * .1; const look = 1.6 + w.spd * .2; let ok = false;
        for (const o of [0, .5, 1, 1.6, 2.3]) { for (const sg of o ? [w.side, -w.side] : [1]) { const b = a + o * sg; if (!blocked(w, w.pos.x + Math.sin(b) * look, w.pos.z + Math.cos(b) * look)) { w.avoid = o * sg; if (o) w.side = sg; ok = true; break; } } if (ok) break; }
        if (!ok) { w.move = 0; w.avoid = 0; }
      }
      if (w.move > 0) { a += w.avoid; sp = w.spd; w.vel.x = lerp(w.vel.x, Math.sin(a) * sp, ex(9, dt)); w.vel.z = lerp(w.vel.z, Math.cos(a) * sp, ex(9, dt)); }
    } else w.move = 0;
    if (!sp) { const k = Math.exp(-10 * dt); w.vel.x *= k; w.vel.z *= k; }
    const ox = w.pos.x, oz = w.pos.z; w.pos.x += w.vel.x * dt; w.pos.z += w.vel.z * dt;
    if (solidAt(w.pos.x, w.pos.y, w.pos.z)) { w.pos.x = ox; w.pos.z = oz; w.vel.x = w.vel.z = 0; w.avoidT = 0; if (solidAt(ox, w.pos.y, oz)) W.resolveSphere(w.pos, w.vel, WR, 0, 0); }
    const fy = w.pos.y - w.hy, g = support(w.pos.x, w.pos.z, fy);
    if (g < fy - 1.7) { w.st = 'fly'; w.state = 'fly'; w.t = 0; w.s.vel.copy(w.vel); } // the ground went from under it
    else w.pos.y = lerp(w.pos.y, g + w.hy, ex(14, dt));
  }
  function updateWarriors(dt) {
    let aiming = 0;
    for (let i = 0; i < warriors.length; i++) {
      const w = warriors[i], s = w.s, rig = w.rig; if (w.gone) continue;
      w.t += dt; w.cd -= dt; w.meleeCd -= dt; w.dashCd -= dt; w.coverCd -= dt; if (w.alert > 0) w.alert -= dt;
      const dx = hero.pos.x - w.pos.x, dy = hero.pos.y - w.pos.y, dz = hero.pos.z - w.pos.z, dh = Math.hypot(dx, dz), far = dh > 260;
      let face = null;
      if (w.st === 'fly') flyWarrior(w, dt);
      else if (w.st === 'die') { if (w.t > 2.6) { for (let k = 0; k < 6; k++) FX.smoke.emit(w.pos.x + (rnd() - .5), w.pos.y - .7, w.pos.z + (rnd() - .5), 0, 1.5, 0, .5, .35, .7, 1.4, .8, 1.5, .5, 1, .6); releaseWarrior(w); } }
      else if (w.st === 'getup') { if (w.t > .95) { w.st = 'engage'; w.move = 0; } }
      else {
        w.think -= dt; if (w.think <= 0) { w.think = (far ? .9 : .28) + rnd() * .22; brain(w); }
        if (w.st === 'deploy') { w.spd = 6; w.move = Math.max(w.move, .2); if (w.t > 3.2 || Math.hypot(w.tx - w.pos.x, w.tz - w.pos.z) < 1.5) w.st = 'patrol'; }
        else if (w.st === 'aim') {
          aiming++; face = Math.atan2(dx, dz); w.shotT -= dt;
          if (I.ko || over) w.st = 'engage';
          else if (w.shotT <= 0 && w.shotsLeft > 0) {
            w.shotsLeft--; w.shotT = w.K.gap; rig.muzzle.getWorldPosition(_p); if (_p.distanceToSquared(w.pos) > 9) _p.set(w.pos.x + Math.sin(w.yaw) * .8, w.pos.y + .45, w.pos.z + Math.cos(w.yaw) * .8);
            fire(w.K.shot, _p, aimAt(_p, w.K.shot, w.kind === 'blaster' ? 1.6 : 1.1, _c)); play(s, 'fire');
          } else if (w.shotsLeft <= 0 && w.shotT < -.25) { w.st = 'engage'; w.cd = w.K.cd * (.75 + rnd() * .6); w.think = 0; }
        } else if (w.st === 'melee') {
          face = Math.atan2(dx, dz);
          if (!w.did && w.t > .3) { w.did = true; if (dh < 3.8 && Math.abs(dy) < 3.4) hurt(T.melee, w.pos, 'hit'); }
          if (w.t > .75) { w.st = 'engage'; w.meleeCd = T.meleeCd * (.8 + rnd() * .6); }
        } else if (w.st === 'dash') {
          face = Math.atan2(dx, dz); const v = w.t < .42 ? 27 : 0; w.vel.x = Math.sin(face) * v; w.vel.z = Math.cos(face) * v; if (dh < 2.6) w.t = Math.max(w.t, .42);
          if (rnd() < .8) FX.fire.emit(w.pos.x, w.pos.y, w.pos.z, 0, 0, 0, GLOW[0], GLOW[1], GLOW[2], .9, .25, -1, 0, 0, .6);
          if (w.t > .5) { w.st = 'engage'; w.think = 0; w.meleeCd = 0; }
        } else if (w.st === 'engage') face = Math.atan2(dx, dz);
        if (w.st !== 'dash' && (w.st === 'patrol' || w.st === 'deploy' || (w.move > 0 && w.spd > 5))) { if (Math.hypot(w.vel.x, w.vel.z) > .6) face = Math.atan2(w.vel.x, w.vel.z); }
        walk(w, dt);
        // keep a little room between them
        for (let j = i + 1; j < warriors.length; j++) { const o = warriors[j]; if (o.state !== 'walk' || w.state !== 'walk') continue; const ax = o.pos.x - w.pos.x, az = o.pos.z - w.pos.z, d2 = ax * ax + az * az; if (d2 < 2.6 && d2 > 1e-4) { const d = Math.sqrt(d2), k = (1.6 - d) * .5 * Math.min(1, dt * 8) / d; w.pos.x -= ax * k; w.pos.z -= az * k; o.pos.x += ax * k; o.pos.z += az * k; } }
      }
      if (w.gone) continue;
      if (face != null) w.yaw += clamp(wrap(face - w.yaw), -9 * dt, 9 * dt);
      const hs = Math.hypot(w.vel.x, w.vel.z);
      s.speed = w.st === 'fly' || w.st === 'die' ? 0 : hs;
      s.mode = w.st === 'fly' ? 'fly' : w.st === 'die' ? 'die' : w.st === 'getup' ? 'getup' : w.st === 'deploy' ? (w.t < .5 ? 'deploy' : 'run') : w.st === 'aim' ? 'aim' : hs > 4.4 ? 'run' : hs > .4 ? 'walk' : w.st === 'engage' && w.los ? 'aim' : I.state === 'lost' ? 'cheer' : 'idle';
      if (w.st === 'fly') s.vel.copy(w.vel);
      if (w.st === 'aim' || (w.st === 'engage' && w.los)) { w.aimYaw = lerp(w.aimYaw, clamp(wrap(Math.atan2(dx, dz) - w.yaw), -1.1, 1.1), ex(10, dt)); w.aimPitch = lerp(w.aimPitch, Math.atan2(dy, dh), ex(10, dt)); } else { w.aimYaw *= Math.exp(-6 * dt); w.aimPitch *= Math.exp(-6 * dt); }
      s.aimYaw = w.aimYaw; s.aimPitch = w.aimPitch;
      const r = rig.root; r.position.copy(w.pos); r.rotation.y = w.yaw;
      if (w.flash > 0) { w.flash = Math.max(0, w.flash - dt * 5); if (rig.setFlash) rig.setFlash(w.flash); }
      if (w.dead && w.glow > 0 && rig.setGlow) { w.glow = Math.max(0, w.glow - dt * 1.4); rig.setGlow(w.glow); }
      r.visible = dh < 620; w.lag = (w.lag || 0) + dt;
      if (!far || (time * 60 + w.n | 0) % 4 === 0) { animate(rig, s, Math.min(.1, w.lag)); w.lag = 0; }
    }
    tokens = aiming;
    if (warriors.some(isGone)) warriors = warriors.filter(w => !w.gone);
  }
  const isGone = w => w.gone;

  /* =================== aircraft: fighters and battleships =================== */
  function spawnAir(kind, site, x, y, z) {
    const big = kind === 'battleship', ship = make('buildShip', FB.ship, kind);
    const a = { kind, big, ship, site, pos: new V3(x, y, z), dir: new V3(rnd() - .5, 0, rnd() - .5).normalize(), want: new V3(), roll: 0, hp: big ? T.battleshipHp : T.fighterHp, max: big ? T.battleshipHp : T.fighterHp, st: 'escort', t: rnd() * 5, look: rnd() * .3, up: 0, fireT: 2 + rnd() * 3, missT: 6 + rnd() * 5, burst: 0, burstT: 0, side: rnd() < .5 ? 1 : -1, orbit: big ? 92 + rnd() * 14 : 55 + rnd() * 50, alt: 0, flash: 0, speed: big ? 15 : 46, n: 0,
      damage(d, p) {
        if (a.st === 'down') return;
        a.hp -= d; a.flash = 1; a.angry = 6; hitFx(p, d); showHit(a.hp <= 0); if (ship.setDamage) ship.setDamage(1 - clamp(a.hp / a.max, 0, 1)); au.crunch(.4, p);
        if (a.hp <= 0) downAir(a);
      } };
    root.add(ship.root); ship.root.position.copy(a.pos); ship.root.updateMatrixWorld(true); if (ship.setGear) ship.setGear(0);
    a.vols = volumes(ship.hit, ship.root, a, big ? 1 : 1.25); for (const v of a.vols) { v.solid = big; v.mass = big ? 4 : 2; syncVol(v); }
    air.push(a); return a;
  }
  function downAir(a) {
    a.st = 'down'; a.t = 0; dropVols(a.vols); a.vy = a.big ? 2 : 6; a.spin = (rnd() - .5) * (a.big ? .5 : 7);
    blast(a.pos, a.big ? 2.4 : 1.1, 0, 0); FX.ring(a.pos, UP, 2, a.big ? 40 : 14, .6, .9, 0xc77bff);
    if (!tally || !running()) return;
    combo(a.big ? 40 : 15);
    if (a.big) { tally.battleships++; award(2500, 'Battleship down!'); say('Battleship down', '', 'good', 2); } else { tally.fighters++; award(300, 'Fighter down'); }
  }
  function updateAir(dt) {
    let attacking = 0; for (const a of air) if (a.st === 'attack') attacking++;
    for (const a of air) {
      const p = a.pos, big = a.big, S = a.ship; a.t += dt;
      if (a.st === 'down') { // falls burning, breaks what it hits
        a.vy -= GRAV * (big ? .55 : 1) * dt; p.addScaledVector(a.dir, a.speed * dt); p.y += a.vy * dt; a.roll += a.spin * dt; a.dir.y = lerp(a.dir.y, -.5, dt * .6); a.dir.normalize();
        for (let k = 0; k < (big ? 4 : 2); k++) { const r = big ? 14 : 3; FX.fire.emit(p.x + (rnd() - .5) * r, p.y + (rnd() - .5) * 3, p.z + (rnd() - .5) * r, 0, 4, 0, 1, .5 + rnd() * .3, .3, big ? 5 : 2, .7, 1, 1, 3, .9); FX.smoke.emit(p.x, p.y, p.z, (rnd() - .5) * 4, 3, (rnd() - .5) * 4, .2, .18, .22, big ? 6 : 2.5, 2.5, 3, .5, 1, .7); }
        if (big && rnd() < dt * 5) { _a.set(p.x + (rnd() - .5) * 40, p.y, p.z + (rnd() - .5) * 40); blast(_a, .8, 0, 0); }
        if (p.y < ground(p.x, p.z) + (big ? 7 : 2) || W.cellAt(p) >= 0 || a.t > 14) {
          if (big && W.cellAt(p) >= 0 && p.y > 30 && a.t < 14) { G.muted = true; W.destroySphere(p, 9, a.dir, 60); G.muted = false; a.vy *= .9; }
          else { blast(p, big ? 3.6 : 1.4, big ? 11 : 2.5, big ? 40 : 14, big ? 12 : 3); debris(p, big ? 34 : 7, big ? 40 : 24); if (W.splash && wet(p.x, p.z)) W.splash(p.x, p.z, big ? 5 : 2); A.alarm(p, big ? 110 : 50, 'boom'); a.gone = true; }
        }
      } else if (big) { // slow orbit, broadsides
        const c = a.center || a.site.pos, dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz) || 1, er = clamp((a.orbit - d) / 40, -1, 1);
        a.want.set(-dz / d * a.side + dx / d * er, clamp((a.alt - p.y) / 60, -.35, .35), dx / d * a.side + dz / d * er).normalize();
        turn(a, .32, dt); p.addScaledVector(a.dir, a.speed * dt);
        const hd = p.distanceTo(hero.pos), act = running() && !I.ko && hd < 330;
        a.fireT -= dt; a.missT -= dt;
        if (act && a.fireT <= 0 && a.burst <= 0) { a.burst = 4; a.burstT = 0; a.fireT = 4.2 + rnd() * 1.6; }
        if (a.burst > 0 && act) { a.burstT -= dt; if (a.burstT <= 0) { a.burstT = .24; a.burst--; muzzle(S, a.n++, _p); if (sees(_p.x, _p.y, _p.z)) fire('heavy', _p, aimAt(_p, 'heavy', 2.4, _c)); } } else a.burst = 0;
        if (act && a.missT <= 0) { a.missT = 9 + rnd() * 4; for (let k = 0; k < 2; k++) { muzzle(S, a.n++, _p); _c.copy(hero.pos).sub(_p).normalize(); _c.y += .5; _c.x += (rnd() - .5) * .8; fire('missile', _p, _c.normalize()); } }
      } else { // fighter: circle the site, dive in, break off
        const c = a.center || a.site.pos, hd = p.distanceTo(hero.pos); a.look -= dt; a.fireT -= dt;
        const can = running() && !I.ko && hd < (a.angry > 0 ? 420 : 300); if (a.angry > 0) a.angry -= dt;
        if (a.st === 'escort') {
          const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz) || 1, er = clamp((a.orbit - d) / 40, -1, 1);
          a.want.set(-dz / d * a.side + dx / d * er, clamp((a.alt - p.y) / 40, -.5, .5), dx / d * a.side + dz / d * er).normalize(); a.speed = lerp(a.speed, 42, dt);
          if (can && a.fireT <= 0 && attacking < (I.killed > 2 ? 3 : 2)) { a.st = 'attack'; a.t = 0; attacking++; }
        } else if (a.st === 'attack') {
          _a.copy(hero.pos).addScaledVector(hero.vel, Math.min(1, hd / 160)); a.want.copy(_a).sub(p).normalize(); a.speed = lerp(a.speed, 66, dt * 1.5);
          const on = a.dir.dot(a.want) > .93;
          if (on && hd < 190 && hd > 25) { a.burstT -= dt; if (a.burstT <= 0) { a.burstT = .2; a.n++; muzzle(S, a.n, _p); fire('bolt', _p, aimAt(_p, 'bolt', 1.8, _c)); } }
          if (hd < 26 || a.t > 5.5 || !can) { a.st = 'break'; a.t = 0; a.want.set(a.dir.x + (rnd() - .5), .45 + rnd() * .3, a.dir.z + (rnd() - .5)).normalize(); a.fireT = 3 + rnd() * 3.5; }
        } else if (a.t > 2.2) a.st = 'escort';
        if (a.look <= 0) { a.look = .2; const t = W.raycast(p, a.dir, 75); a.up = t >= 0 ? 1 : p.y < 14 ? .8 : 0; }
        if (a.up) { a.want.y = Math.max(a.want.y, .95 * a.up); a.want.normalize(); }
        turn(a, 1.9 + a.up, dt); p.addScaledVector(a.dir, a.speed * dt); if (p.y < 9) p.y = 9;
        if (W.cellAt(p) >= 0) { a.dir.y = Math.abs(a.dir.y) + .4; a.dir.normalize(); p.y += 30 * dt; }
        if (rnd() < .5) FX.fire.emit(p.x - a.dir.x * 6, p.y - a.dir.y * 6, p.z - a.dir.z * 6, 0, 0, 0, GLOW[0], GLOW[1], GLOW[2], 1.1, .35, -1.5, 0, 0, .6);
      }
      if (a.flash > 0) { a.flash = Math.max(0, a.flash - dt * 6); S.setFlash && S.setFlash(a.flash); }
      S.root.position.copy(p); S.root.quaternion.setFromEuler(_e.set(-Math.asin(clamp(a.dir.y, -1, 1)), Math.atan2(a.dir.x, a.dir.z), a.roll, 'YXZ'));
      if (S.update) S.update(dt, time, a.speed / 60);
      S.root.updateMatrixWorld(true); for (const v of a.vols) syncVol(v);
      if (a.gone) { root.remove(S.root); S.dispose && S.dispose(); }
    }
    if (air.some(isGone)) air = air.filter(a => !a.gone);
  }
  function turn(a, rate, dt) {
    const ang = Math.acos(clamp(a.dir.dot(a.want), -1, 1)), y0 = Math.atan2(a.dir.x, a.dir.z);
    if (ang > 1e-3) { if (ang > 3) a.want.x += .1; a.dir.lerp(a.want, Math.min(1, rate * dt / ang)).normalize(); }
    const dy = wrap(Math.atan2(a.dir.x, a.dir.z) - y0) / Math.max(dt, 1e-3); a.roll = lerp(a.roll, clamp(-dy * (a.big ? .5 : .55), -1, 1), ex(3, dt));
  }
  function muzzle(S, n, out) { const m = S.muzzles && S.muzzles.length ? S.muzzles[n % S.muzzles.length] : S.root; return m.getWorldPosition(out); }
  // hull fragments (grey-violet plates) thrown out of an explosion
  function debris(p, n, sp) {
    for (let i = 0; i < n; i++) { const v = .12 + rnd() * .3, a = rnd() * TAU, s = sp * (.3 + rnd() * .9); W.spawnDebris(p.x + (rnd() - .5) * 6, p.y + 1 + rnd() * 4, p.z + (rnd() - .5) * 6, Math.cos(a) * s, 6 + rnd() * sp * .8, Math.sin(a) * s, v, v * .92, v * 1.15, .7 + rnd() * 2, false, W.K_STEEL_BOX || 0); }
  }

  /* =================== strikes: rockets launched at the city by the cores =================== */
  const rocketGeo = U.merge([[new THREE.CylinderGeometry(.9, .9, 6, 10).rotateX(PI / 2), '#b9b5cc', null], [new THREE.ConeGeometry(.9, 2.4, 10).rotateX(PI / 2).translate(0, 0, 4.2), '#7a3bd0', null], [new THREE.BoxGeometry(3.6, .2, 1.6).translate(0, 0, -2.4), '#5a5470', null], [new THREE.BoxGeometry(.2, 3.6, 1.6).translate(0, 0, -2.4), '#5a5470', null]]);
  const rocketMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: U.col('#3a1460') });
  function pickTarget(from, near) { // a standing building worth hitting
    let best = null, bs = -1;
    for (let i = 0; i < 24; i++) { const b = W.blds[rnd() * W.blds.length | 0]; if (!b || b.down) continue; const d = Math.hypot(b.cx - from.x, b.cz - from.z); if (d < 130) continue; const sc = rnd() + b.h * .02 - Math.abs(d - near) / 500; if (sc > bs) { bs = sc; best = b; } }
    return best;
  }
  function launchStrike(s) {
    const b = pickTarget(s.pos, 320), m = new THREE.Mesh(rocketGeo, rocketMat); root.add(m);
    const e = addFoe({ big: false, pos: s.corePos.clone().setY(s.corePos.y + 16), vel: new V3(), r: 3.4, hy: 2, mass: 1.2, state: 'air', mesh: m, t: 0, from: s.corePos.clone().setY(s.corePos.y + 16), to: b ? new V3(b.cx, Math.max(6, b.h * CH * .7), b.cz) : new V3(STATION[0] + 300, 4, STATION[1]), dur: T.strikeTime, name: s.name,
      onHit(vx, vy, vz) { G.hitPoint.x = NaN; if (e.gone || !strike(e, e, vx, vy, vz)) return; e.state = 'held'; e.shot = true; } });
    e.mid = e.from.clone().lerp(e.to, .35); e.mid.y = Math.max(e.from.y, e.to.y) + 230; strikes.push(e);
    blast(e.from, .6, 0, 0); au.plasma(.8, e.from); au.rumble(.5, e.from); FX.ring(e.from, UP, 1, 20, .8, .9, 0xc77bff);
    warn(s.name + ' core launched a strike', 'Shoot the rocket down or take the hit');
  }
  function updateStrikes(dt) {
    for (const e of strikes) {
      const p = e.pos;
      if (e.shot) { e.gone = true; blast(p, 1.8, 0, 16); FX.ring(p, UP, 1, 26, .6, .9, 0xc77bff); showHit(true); if (tally) tally.intercepted++; if (running()) { combo(15); award(750, 'Strike intercepted!'); if (tally.intercepted >= 5) G.unlock('inv_shot'); } }
      else {
        e.t += dt; const k = Math.min(1, Math.pow(e.t / e.dur, 1.25)), j = 1 - k; _a.copy(p);
        p.set(j * j * e.from.x + 2 * j * k * e.mid.x + k * k * e.to.x, j * j * e.from.y + 2 * j * k * e.mid.y + k * k * e.to.y, j * j * e.from.z + 2 * j * k * e.mid.z + k * k * e.to.z);
        _a.sub(p).negate(); if (_a.lengthSq() > 1e-6) e.mesh.quaternion.setFromUnitVectors(Z, _a.normalize()); e.mesh.position.copy(p); e.vel.set(0, 0, 0);
        for (let i = 0; i < 2; i++) FX.fire.emit(p.x - _a.x * 4, p.y - _a.y * 4, p.z - _a.z * 4, (rnd() - .5) * 4, (rnd() - .5) * 4, (rnd() - .5) * 4, .85, .5, 1, 2.4, .5, -1, 0, 0, .9); if (rnd() < .5) FX.smoke.emit(p.x, p.y, p.z, 0, 0, 0, .5, .45, .58, 3, 3, 3, .5, .2, .5);
        if (k >= 1 || (k > .6 && W.cellAt(p) >= 0)) {
          e.gone = true; e.state = 'held'; blast(p, 2.8, 7, 34, 8); A.alarm(p, 120, 'boom');
          if (running()) { cityHit(T.strikeHit); say('City hit', e.name + ' strike landed', 'bad', 2.2); }
        }
      }
      if (e.gone) root.remove(e.mesh);
    }
    if (strikes.some(isGone)) strikes = strikes.filter(e => !e.gone);
  }
  function cityHit(n) { I.city = Math.max(0, I.city - n); H.cityT = 1; if (I.city <= 0) lose('city'); }
  I.onTower = (b, pos) => { if (running() && towerLoss < T.towerMax) { towerLoss += T.towerHit; cityHit(T.towerHit); } if (tally) tally.towers++; };

  /* =================== landing sites =================== */
  function findSpot(nx, nz) { // the emptiest circle near the nominal point
    let bx = nx, bz = nz, bs = 1e9;
    for (let oz = -60; oz <= 60; oz += 10) for (let ox = -60; ox <= 60; ox += 10) {
      const x = nx + ox, z = nz + oz; let sc = Math.hypot(ox, oz) * .15;
      for (let dz = -27; dz <= 27 && sc < bs; dz += 5) for (let dx = -27; dx <= 27; dx += 5) {
        if (dx * dx + dz * dz > 860) continue;
        if (wet(x + dx, z + dz)) sc += 40;
        for (let y = 0; y < 5; y++) if (solidAt(x + dx, y * CH + 2, z + dz)) { sc += 12; break; }
      }
      for (const r of W.map.rail) for (const q of r.points) if (r.elevated && Math.hypot(q.x - x, q.z - z) < 36) { sc += 400; break; }
      if (sc < bs) { bs = sc; bx = x; bz = z; }
    }
    return [bx, bz];
  }
  function maxHeight(x, z, R) { let h = 0; for (const b of W.blds) if (!b.down && Math.hypot(b.cx - x, b.cz - z) < R + 20) h = Math.max(h, b.h * CH); return h; }
  function buildSites() {
    sites = SITES.map(([name, nx, nz], i) => {
      const [x, z] = findSpot(nx, nz), ship = make('buildShip', FB.ship, 'lander'), core = make('buildCore', FB.core), yaw = Math.round(Math.atan2(STATION[0] - x, STATION[1] - z) / (PI / 2)) * PI / 2;
      const s = { i, name, ship, core, yaw, pos: new V3(x, 0, z), y0: ground(x, z) + ship.footY, state: 'wait', t: 0, hp: T.coreHp, max: T.coreHp, charge: T.chargeFirst[i], roster: 0, kinds: [], filled: false, spawnT: 0, reT: 0, aims: [], flash: 0, coreFlash: 0, vols: [], coreVols: [], beam: new THREE.Mesh(beamGeo, glowMat(0xa24bff, .0)), beamC: new THREE.Mesh(beamGeo, glowMat(0xf0dcff, .0)), tall: maxHeight(x, z, 105) };
      for (const b of W.blds) if (s.aims.length < 10 && b.h > 2) { const d = Math.hypot(b.cx - x, b.cz - z); if (d < 110 && d > 25) s.aims.push(new V3(b.cx, b.h * CH, b.cz)); }
      if (ship.coreAt) { ship.coreAt.add(core.root); core.root.position.set(0, 0, 0); } else { ship.root.add(core.root); core.root.position.set(ship.size.x * .5 + 6, -ship.footY, 0); }
      ship.root.visible = false; root.add(ship.root, s.beam, s.beamC); s.beam.visible = s.beamC.visible = false;
      // damage to the core, and to the hull (a share of it reaches the core)
      s.target = { damage(d, p) {
        if (s.state !== 'landed' || s.t < 4) return; const guarded = carriers(s) > 0; if (guarded) { d *= T.guardShare; FX.ring(p, _d.copy(hero.pos).sub(p).normalize(), .5, 5, .3, .9, 0xc77bff); au.shield(.25, p); hint('Shield carriers protect this core. Take them out first'); }
        s.hp -= d; s.coreFlash = 1; hitFx(p, d); showHit(s.hp <= 0); core.setDamage && core.setDamage(1 - clamp(s.hp / s.max, 0, 1)); au.crunch(.5, p); if (!guarded && d > 40) combo(2); if (s.hp <= 0) killSite(s);
      } };
      s.hull = { damage(d, p) { if (s.state !== 'landed' || s.t < 4) return; s.flash = 1; hitFx(p, d); hint('Armoured hull. The rocket core is the weak point'); const k = carriers(s) ? T.guardShare : 1; s.hp -= d * T.hullShare * k; showHit(false); if (s.hp <= 0) killSite(s); } };
      return s;
    });
  }
  function placeLander(s, k) { // k 0..1: flight from the mothership to the ground
    const r = s.ship.root, hover = s.y0 + 105;
    if (k < .62) { const j = sstep(0, 1, k / .62), i = 1 - j; _a.set(STATION[0], M.y + 60, STATION[1]); _b.copy(s.pos).lerp(_a, .45); _b.y = 380; r.position.set(i * i * _a.x + 2 * i * j * _b.x + j * j * s.pos.x, i * i * _a.y + 2 * i * j * _b.y + j * j * hover, i * i * _a.z + 2 * i * j * _b.z + j * j * s.pos.z); }
    else { const j = (k - .62) / .38; r.position.set(s.pos.x, lerp(hover, s.y0, 1 - Math.pow(1 - j, 2.2)), s.pos.z); }
    const fly = Math.atan2(s.pos.x - STATION[0], s.pos.z - STATION[1]); r.rotation.set(.16 * (1 - sstep(.45, .7, k)) * sstep(0, .1, k), fly + wrap(s.yaw - fly) * sstep(.45, .85, k), 0);
    s.ship.setGear && s.ship.setGear(sstep(.6, .9, k));
    if (k > .75) for (let i = 0; i < 3; i++) { const a = rnd() * TAU, q = 8 + rnd() * 14; FX.smoke.emit(s.pos.x + Math.cos(a) * q, 1, s.pos.z + Math.sin(a) * q, Math.cos(a) * 22, 2, Math.sin(a) * 22, .66, .62, .62, 6, 1.6, 6, 1.4, .8, .6); }
  }
  function touchdown(s) {
    s.state = 'landed'; s.t = 0; placeLander(s, 1); const p = s.pos, S = s.ship;
    // crush whatever is left under the hull: building cells, street furniture, parked cars
    G.muted = true;
    for (let y = 2; y < S.footY + S.size.y * .6; y += 4) for (let a = 0; a < 7; a++) { const r = a ? 15 : 0; W.destroySphere(_a.set(p.x + Math.cos(a) * r, y, p.z + Math.sin(a) * r), 7, null, 30); }
    W.hitFurniture(_a.set(p.x, 1, p.z), 30);
    for (const c of A.cars) if (c.state !== 'held' && Math.hypot(c.pos.x - p.x, c.pos.z - p.z) < 27) { _a.copy(c.pos).sub(p).setY(0).normalize(); G.launch(c, _a.x * (22 + rnd() * 14), 9 + rnd() * 8, _a.z * (22 + rnd() * 14)); if (rnd() < .12) G.explodeCar(c, .2 + rnd()); }
    for (const q of A.people) if (q.state !== 'held' && Math.hypot(q.pos.x - p.x, q.pos.z - p.z) < 28) { _a.copy(q.pos).sub(p).setY(0).normalize(); G.launch(q, _a.x * 20, 8, _a.z * 20); }
    G.muted = false;
    A.alarm(p, 130, 'boom'); G.shakeAt(p, 1.2); au.boom(1, p); au.rumble(.8, p); FX.ring(_a.set(p.x, 1.2, p.z), UP, 6, 60, .9, .9, 0xd9a0ff);
    S.root.updateMatrixWorld(true); s.vols = volumes(S.hit, S.root, s.hull); s.coreVols = volumes(s.core.hit, s.core.root, s.target); for (const v of s.vols.concat(s.coreVols)) syncVol(v);
    // hull volumes that wrap the core must not wall it off
    for (const v of s.vols) for (const c of s.coreVols) if (v.pos.distanceTo(c.pos) < v.r * .85 + c.r * .4) v.solid = false;
    s.corePos = s.core.root.getWorldPosition(new V3()); s.beamY = s.corePos.y + (s.core.height || 16) * .9;
    s.roster = s.fresh = Math.min(T.band[0], cap); s.carriers = T.carriers;
    // air cover: battleships where the skyline leaves room (they stay low enough to be reached by a leap)
    const tall = s.tall; for (let i = 0; i < (small() ? 1 : 2); i++) { const a = i * PI + s.i, f = spawnAir('fighter', s, p.x + Math.cos(a) * 60, 90, p.z + Math.sin(a) * 60); f.alt = Math.max(46, Math.min(tall + 18, 150)) + i * 12; }
    if (tall < 75 && I.bships < 3) { I.bships++; const a = rnd() * TAU, b = spawnAir('battleship', s, p.x + Math.cos(a) * 95, 170, p.z + Math.sin(a) * 95); b.alt = Math.max(84, tall + 34); }
  }
  // who the ship sends out next
  function nextKind(s) { if (s.carriers > 0) { s.carriers--; return 'shield'; } const r = rnd(), k = I.killed; return r < .4 ? 'rifle' : r < .66 ? 'blaster' : r < .8 + (k ? 0 : .06) ? 'rocket' : k ? 'cannon' : 'rifle'; }
  function deploy(s, how) {
    let kind = nextKind(s), x, y = 0, z, yaw; s.roster--;
    if (how === 'ramp') { const r = s.ship.ramp; if (r) r.getWorldPosition(_a); else _a.set(s.pos.x + Math.sin(s.yaw) * 22, 0, s.pos.z + Math.cos(s.yaw) * 22); x = _a.x + (rnd() - .5) * 3; z = _a.z + (rnd() - .5) * 3; yaw = Math.atan2(_a.x - s.pos.x, _a.z - s.pos.z); y = ground(x, z); }
    else { for (let i = 0; i < 10; i++) { const a = rnd() * TAU, r = kind === 'shield' ? 9 : 20 + rnd() * 20, c = kind === 'shield' ? s.corePos : s.pos; x = c.x + Math.cos(a) * r; z = c.z + Math.sin(a) * r; if (!solidAt(x, 1, z) && !solidAt(x, 3, z) && !wet(x, z) && !s.vols.concat(s.coreVols).some(v => Math.hypot(v.pos.x - x, v.pos.z - z) < v.r && v.pos.y - v.r < 2.5)) break; } yaw = rnd() * TAU; y = ground(x, z); }
    return spawnWarrior(kind, x, y, z, yaw, s, how);
  }
  function updateSites(dt) {
    let near = null, nd = 1e9;
    for (const s of sites) {
      const S = s.ship; s.t += dt;
      if (s.state === 'wait' || s.state === 'gone') continue;
      if (s.state === 'fly') { const k = Math.min(1, s.t / s.dur); placeLander(s, k); if (S.update) S.update(dt, time, 1 - k * .6); if (k >= 1) touchdown(s); continue; }
      if (S.update) S.update(dt, time, .1); if (s.core.update) s.core.update(dt, time);
      if (s.flash > 0) { s.flash = Math.max(0, s.flash - dt * 6); S.setFlash && S.setFlash(s.flash); }
      if (s.coreFlash > 0) { s.coreFlash = Math.max(0, s.coreFlash - dt * 6); s.core.setFlash && s.core.setFlash(s.coreFlash); }
      // the beam: thin while charging, wide just before a launch
      const ch = clamp(1 - s.charge / T.charge, 0, 1), hot = s.charge < 6 ? 1 + Math.sin(time * 18) * .3 : .4 + ch * .3, on = s.state === 'landed' || s.dying > 0;
      s.beam.visible = s.beamC.visible = on;
      if (on) { const h = 520, own = !!ARMY.buildCore, soon = clamp((14 - s.charge) / 10, 0, 1) * (s.charge < 14 ? 1 : 0); s.beam.position.set(s.corePos.x, s.beamY, s.corePos.z); s.beamC.position.copy(s.beam.position); const w = 1.1 + ch * 1.6 + (s.charge < 6 ? 1.2 : 0); s.beam.scale.set(w, h, w); s.beamC.scale.set(w * .35, h, w * .35); s.beam.material.opacity = .32 * hot * (own ? soon : 1); s.beamC.material.opacity = .5 * hot * (own ? soon : 1); }
      if (s.state === 'dying') { dieSite(s, dt); continue; }
      const d = hero.pos.distanceTo(s.pos); if (d < nd) { nd = d; near = s; }
      if (!running()) continue;
      // charging
      const c0 = s.charge; s.charge -= dt;
      if (c0 > 7 && s.charge <= 7) { au.charge(.5, 1.8, s.pos); warn(s.name + ' core is charging', 'Strike in 7 seconds'); }
      if (s.charge <= 0) { s.charge = T.charge * (.9 + rnd() * .2); launchStrike(s); }
      // warband
      let n = 0; for (const w of warriors) if (w.site === s && !w.dead) n++;
      if (d < T.wakeR) {
        const lim = Math.min(T.active, cap);
        if (!s.filled) { while (s.roster > 0 && n < lim && warriors.length < cap) { deploy(s, 'post'); n++; } s.filled = true; s.reserve = Math.round(T.band[I.killed] * .6); }
        s.spawnT -= dt;
        if (n < 5 && s.reserve > 0 && s.spawnT <= 0 && warriors.length < cap) { s.spawnT = 1.1; s.reserve--; s.roster++; deploy(s, 'ramp').alert = 6; if (n === 4) hint('Reinforcements from the ' + s.name.toLowerCase() + ' ship'); }
      } else if (d > T.sleepR && s.filled) { // nobody around: put them back on the roster
        for (const w of warriors) if (w.site === s && !w.dead) { s.roster++; if (w.kind === 'shield') s.carriers++; releaseWarrior(w); } s.filled = false;
      }
      alarmT -= dt; if (alarmT <= 0 && near) { alarmT = 3.5; A.alarm(near.pos, 75, 'boom'); }
    }
    I.near = near; I.nearD = nd;
  }
  function killSite(s) {
    if (s.state !== 'landed') return; s.state = 'dying'; s.dying = 1.9; s.t = 0; s.pop = 0; s.hp = 0; dropVols(s.coreVols); I.killed++;
    if (tally) tally.ships++; award(5000, s.name + ' ship destroyed!'); combo(60); au.charge(.8, 1.8, s.corePos); G.unlock('inv_core');
    for (const o of sites) if (o.state === 'landed') { const k = o.hp / o.max; o.max = T.coreHp + T.coreStep * I.killed; o.hp = o.max * k; if (!o.filled) o.roster = Math.max(o.roster, T.band[Math.min(4, I.killed)]); }
  }
  function dieSite(s, dt) { // the core runs away, then takes the ship with it
    s.dying -= dt; s.pop -= dt; s.coreFlash = 1; const p = s.pos;
    if (s.pop <= 0) { s.pop = .16; _a.set(p.x + (rnd() - .5) * 30, 3 + rnd() * 14, p.z + (rnd() - .5) * 34); blast(_a, .9, 0, 0); s.ship.setDamage && s.ship.setDamage(1); }
    if (s.dying > 0) return;
    const c = s.corePos; dropVols(s.vols); s.state = 'gone'; s.beam.visible = s.beamC.visible = false;
    _a.set(c.x, 6, c.z); blast(_a, 4, 12, 0, 14); _a.set(p.x, 8, p.z); blast(_a, 3.4, 12, 0, 15);
    G.muted = true; G.impulse(_a, 70, 60, true); G.muted = false;
    for (const w of warriors) if (!w.dead && !w.gone && w.pos.distanceTo(p) < 62) { _b.copy(w.pos).sub(p).normalize(); w.winT = null; w.onHit(_b.x * 130, 26, _b.z * 130); }
    for (let i = 0; i < 60; i++) { const a = i / 60 * TAU, v = 50 + rnd() * 25; FX.smoke.emit(p.x + Math.cos(a) * 8, 2, p.z + Math.sin(a) * 8, Math.cos(a) * v, rnd() * 5, Math.sin(a) * v, .5, .45, .52, 9, 3, 7, 1.5, .8, .85); FX.fire.emit(p.x, 8, p.z, (rnd() - .5) * 50, 20 + rnd() * 50, (rnd() - .5) * 50, .8, .45, 1, 5, 1.2, 2, 1, -8, .9); }
    debris(_a, 70, 46); FX.ring(_b.set(p.x, 3, p.z), UP, 4, 130, 1.3, 1, 0xd9a0ff); FX.ring(_b, UP, 2, 80, .9, .9, 0xffe2c0); FX.ring(_b.set(p.x, 20, p.z), _c.copy(hero.pos).sub(_b).normalize(), 4, 70, .9, .8, 0xc77bff);
    au.boom(1.6, p); au.rumble(1, p); shake(1.6 * clamp(1 - p.distanceTo(hero.pos) / 500, .15, 1));
    const d = hero.pos.distanceTo(p); if (d < 55 && !I.ko) { _b.copy(hero.pos).sub(p).setY(8).normalize(); hero.vel.addScaledVector(_b, 45 * (1 - d / 55)); }
    blasts.push({ p: new V3(p.x, 2, p.z), t: 45 });
    root.remove(s.ship.root); s.ship.dispose && s.ship.dispose(); s.core.dispose && s.core.dispose();
    const left = sites.filter(o => o.state !== 'gone'), next = left[0];
    for (const a of air) if (a.site === s) { if (next) { a.site = left.reduce((m, o) => o.pos.distanceTo(p) < m.pos.distanceTo(p) ? o : m, next); if (!a.big) a.alt = Math.max(46, Math.min(a.site.tall + 18, 150)); } else a.center = M.pos; }
    if (I.killed < 5) say(I.killed + ' of 5 ships destroyed', 'The mothership\u2019s shield is weakening', 'good', 3);
    if (M.shield && M.shield.setStrength) M.shield.setStrength(1 - .13 * I.killed);
    if (left.length === 0) later(1.6, dropShield);
  }

  /* =================== mothership =================== */
  function buildMother() {
    const ship = make('buildShip', FB.ship, 'mothership'), core = make('buildCore', FB.core, 1.6), R = Math.max(125, Math.max(ship.size.x, ship.size.z) * .5 * 1.17), y1 = R + 12;
    M = { ship, core, R, y1, y: 900, pos: new V3(STATION[0], 900, STATION[1]), hp: T.motherHp, max: T.motherHp, state: 'arrive', t: 0, flash: 0, coreFlash: 0, vols: [], coreVols: [], lanceT: 6, lance: null, pulse: 0, next: .68, wave: 0, tellT: 0,
      line: new THREE.Mesh(beamGeo, glowMat(0xff6adf, 0)), ray: new THREE.Mesh(beamGeo, glowMat(0xc77bff, 0)), rayC: new THREE.Mesh(beamGeo, glowMat(0xffffff, 0)) };
    if (ship.coreAt) ship.coreAt.add(core.root); else { ship.root.add(core.root); core.root.position.set(0, -ship.footY - 16, 0); }
    M.line.visible = M.ray.visible = M.rayC.visible = false; root.add(ship.root, M.line, M.ray, M.rayC); ship.setGear && ship.setGear(0);
    M.target = { damage(d, p) { if (M.state !== 'open') return; M.hp -= d; M.coreFlash = 1; hitFx(p, d); showHit(M.hp <= 0); au.crunch(.6, p); core.setDamage && core.setDamage(1 - clamp(M.hp / M.max, 0, 1)); if (d > 40) combo(2); hurtMother(); } };
    M.hull = { damage(d, p) { if (M.state !== 'open') return; M.flash = 1; hitFx(p, d); showHit(false); hint('Armoured hull. Hit the rocket core underneath'); M.hp -= d * T.hullShare; hurtMother(); } };
  }
  function raiseShield() {
    M.state = 'shielded'; M.shield = make('buildShield', FB.shield, M.R); M.shield.mesh.position.copy(M.pos); root.add(M.shield.mesh); M.shield.setStrength && M.shield.setStrength(1); au.shield(.8, M.pos);
    M.bubble = addFoe({ big: true, immune: true, owner: null, pos: M.pos.clone(), vel: new V3(), r: M.R, hy: M.R, mass: 60, state: 'ship', solid: true,
      onHit(vx, vy, vz) { const p = hitSpot(this, _p); _d.copy(p).sub(M.pos); if (_d.lengthSq() < 1) _d.set(0, 1, 0); p.copy(M.pos).addScaledVector(_d.normalize(), M.R); if (st.time < (this.next || 0)) return; this.next = st.time + .12; M.shield.ripple && M.shield.ripple(p); FX.ring(p, _d, 1, 16, .5, .9, 0xc77bff); spark(p, 8, 20, .8); au.shield(.5, p); shieldNote(); } });
    M.bubble.owner = M.bubble;
  }
  const shieldNote = () => { const n = 5 - I.killed; if (n > 0) hint('Shield active: ' + n + (n > 1 ? ' ships still power it' : ' ship still powers it') + '. Destroy their rocket cores'); };
  function dropShield() {
    if (I.state !== 'ships') return;
    I.state = 'mothership'; M.state = 'open'; M.t = 0; M.bubble.state = 'held'; M.bubble.gone = true; M.shield.shatter && M.shield.shatter(); M.shield.dead = true;
    au.power(1); au.boom(1.2); shake(1.1); FX.ring(M.pos, UP, M.R * .9, M.R * 2.4, 1.6, 1, 0xc77bff); FX.ring(M.pos, _a.copy(hero.pos).sub(M.pos).normalize(), M.R * .8, M.R * 2, 1.3, 1, 0xf0dcff);
    for (let i = 0; i < 150; i++) { _a.set(rnd() - .5, rnd() - .5, rnd() - .5).normalize(); FX.fire.emit(M.pos.x + _a.x * M.R, M.pos.y + _a.y * M.R, M.pos.z + _a.z * M.R, _a.x * 20, _a.y * 20, _a.z * 20, .8, .5, 1, 4, 1.6, -1, .5, -12, .9); }
    M.ship.root.updateMatrixWorld(true); M.vols = volumes(M.ship.hit, M.ship.root, M.hull); M.coreVols = volumes(M.core.hit, M.core.root, M.target); for (const v of M.vols.concat(M.coreVols)) syncVol(v);
    for (const v of M.vols) for (const c of M.coreVols) if (v.pos.distanceTo(c.pos) < v.r * .85 + c.r * .4) v.solid = false;
    G.unlock('inv_shield'); award(4000, 'Shield collapsed!'); say('The shield is down', 'Destroy the mothership\u2019s rocket core', 'good', 4); M.lanceT = 7; M.waveT = 4; shellT = T.shell[5];
  }
  function drops(n) { // reinforcements beamed down under the mothership
    for (let i = 0; i < n && warriors.length < cap; i++) later(i * .22, () => { if (I.state !== 'mothership' || warriors.length >= cap) return; const a = rnd() * TAU, r = 18 + rnd() * 50, x = STATION[0] + Math.cos(a) * r, z = STATION[1] + Math.sin(a) * r, k = rnd(); if (wet(x, z) || solidAt(x, 2, z)) return; const w = spawnWarrior(k < .35 ? 'rifle' : k < .6 ? 'blaster' : k < .8 ? 'rocket' : 'cannon', x, M.pos.y - 45, z, rnd() * TAU, null, 'drop'); spark(w.pos, 10, 10); });
  }
  function hurtMother() {
    M.ship.setDamage && M.ship.setDamage(1 - clamp(M.hp / M.max, 0, 1));
    if (M.hp <= 0) { killMother(); return; }
    if (M.hp / M.max < M.next && !M.pulse) { M.next -= .3; M.pulse = 1.7; warn('Core surge', 'Get clear of the mothership'); au.charge(.9, 1.6); }
  }
  function killMother() {
    if (M.state === 'dying') return;
    M.state = 'dying'; M.t = 0; M.hp = 0; M.pop = 0; dropVols(M.vols); dropVols(M.coreVols); M.line.visible = M.ray.visible = M.rayC.visible = false; M.lance = null; M.pulse = 0;
    I.state = 'mopup'; mopT = T.mopTime; tally.mother = 1; award(20000, 'Mothership destroyed!'); combo(100); say('Mothership going down', 'Clear the last of their forces', 'good', 4.5); au.rumble(1); au.power(1);
    strikes.forEach(e => { e.shot = true; e.state = 'held'; });
    for (const a of air) { a.center = null; if (!a.site) a.site = sites[0]; if (a.st !== 'down') { a.hp = Math.min(a.hp, a.max * .35); if (!a.big && rnd() < .5) later(.6 + rnd() * 2.5, () => { if (a.st !== 'down') { a.damage(9999, a.pos); } }); } }
  }
  function updateMother(dt) {
    const S = M.ship; M.t += dt; if (M.state === 'gone') return;
    if (M.state === 'arrive') { const k = clamp(M.t / 7.5, 0, 1); M.y = lerp(900, M.y1, 1 - Math.pow(1 - k, 2.6)); if (k >= 1) raiseShield(); }
    else if (M.state === 'dying') {
      M.pop -= dt; M.y -= (2 + M.t * M.t * .9) * dt; M.coreFlash = 1;
      if (M.pop <= 0) { M.pop = .13; const a = rnd() * TAU, r = rnd() * 85; _a.set(M.pos.x + Math.cos(a) * r, M.y - 8 + rnd() * 16, M.pos.z + Math.sin(a) * r); blast(_a, 1 + rnd() * 1.4, 0, 0); debris(_a, 3, 26); }
      if (M.t > 6.2 || M.y < 52) {
        M.state = 'gone'; const p = M.pos; H.white = .8;
        for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; _a.set(p.x + Math.cos(a) * 45, M.y, p.z + Math.sin(a) * 45); blast(_a, 3, 0, 0); debris(_a, 26, 60); }
        blast(_a.copy(p), 5, 0, 0); _a.set(p.x, 3, p.z); blast(_a, 3, 0, 0, 24); G.muted = true; G.impulse(_a, 110, 60, true); G.muted = false;
        FX.ring(p, UP, 20, 380, 2, 1, 0xd9a0ff); FX.ring(p, UP, 10, 240, 1.5, 1, 0xffe2c0); FX.ring(p, _b.copy(hero.pos).sub(p).normalize(), 20, 260, 1.4, .9, 0xffffff); au.boom(2); au.rumble(1); shake(2.4);
        for (const w of warriors) if (!w.dead && !w.gone && w.pos.distanceTo(_a) < 120) { _b.copy(w.pos).sub(_a).setY(0).normalize(); w.winT = null; w.onHit(_b.x * 130, 26, _b.z * 130); }
        const d = hero.pos.distanceTo(p); if (d < 130) { _b.copy(hero.pos).sub(p).normalize(); hero.vel.addScaledVector(_b, 90 * (1 - d / 160)); }
        blasts.push({ p: new V3(p.x, 2, p.z), t: 60 }); root.remove(S.root); S.dispose && S.dispose(); M.core.dispose && M.core.dispose(); return;
      }
    }
    M.pos.y = M.y + (M.state === 'arrive' || M.state === 'dying' ? 0 : Math.sin(time * .5) * 1.4);
    const r = S.root; r.position.copy(M.pos); r.rotation.y += dt * .02; if (M.state === 'dying') { r.rotation.x = -.02 * M.t * M.t * .4; r.rotation.z = .035 * M.t; } r.updateMatrixWorld(true);
    if (M.flash > 0) { M.flash = Math.max(0, M.flash - dt * 6); S.setFlash && S.setFlash(M.flash); } if (M.coreFlash > 0) { M.coreFlash = Math.max(0, M.coreFlash - dt * 6); M.core.setFlash && M.core.setFlash(M.coreFlash); }
    if (S.update) S.update(dt, time, M.state === 'arrive' ? 1 : .3); if (M.core.update) M.core.update(dt, time);
    for (const v of M.vols) syncVol(v); for (const v of M.coreVols) syncVol(v);
    if (M.shield) { M.shield.mesh.position.copy(M.pos); if (M.bubble) M.bubble.pos.copy(M.pos); if (M.shield.update(dt, time) && M.shield.dead) { root.remove(M.shield.mesh); M.shield.dispose && M.shield.dispose(); M.shield = null; } }
    if (running() && M.state !== 'dying') bombard(dt);
    if (I.state !== 'mothership') return;
    // waves of warriors, the tracking lance, the surge
    M.waveT -= dt; if (M.waveT <= 0) { M.waveT = 24; let n = 0; for (const w of warriors) if (!w.dead) n++; if (n < 12) { drops(Math.min(small() ? 6 : 10, cap - n)); if (M.wave++ === 0 || n < 3) hint('Warriors dropping in under the mothership'); } }
    if (M.pulse > 0) {
      M.pulse -= dt; M.core.root.getWorldPosition(_a); for (let i = 0; i < 6; i++) { _b.set(rnd() - .5, rnd() - .5, rnd() - .5).normalize().multiplyScalar(24); FX.fire.emit(_a.x + _b.x, _a.y + 6 + _b.y, _a.z + _b.z, -_b.x * 2.5, -_b.y * 2.5, -_b.z * 2.5, .85, .5, 1, 1.8, .4, -1, 0, 0, .9); }
      if (M.pulse <= 0) { M.pulse = 0; _a.y += 8; FX.ring(_a, UP, 4, T.pulseR * 1.2, .7, 1, 0xd9a0ff); FX.ring(_a, _b.copy(hero.pos).sub(_a).normalize(), 4, T.pulseR, .6, .9, 0xc77bff); blast(_a, 2.2, 0, 0); drops(4); const d = hero.pos.distanceTo(_a); if (d < T.pulseR && !I.ko) { hurt(T.pulseDmg, _a, 'heavy'); if (!I.ko) { _b.copy(hero.pos).sub(_a).normalize(); hero.vel.copy(_b.multiplyScalar(95)); if (hero.mode === 'ground') hero.mode = 'air'; } } }
    }
    updateLance(dt);
  }
  // a thin line tracks the hero, stops, then the lance fires along it
  function updateLance(dt) {
    const L = M.lance;
    if (!L) { M.lanceT -= dt; if (M.lanceT <= 0 && !I.ko && hero.pos.distanceTo(M.pos) < 420) { let best = 0, bd = 1e9; const mz = M.ship.muzzles; for (let i = 0; i < mz.length; i++) { const d = mz[i].getWorldPosition(_a).distanceTo(hero.pos); if (d < bd) { bd = d; best = i; } } M.lance = { t: 0, i: best, to: hero.pos.clone(), hit: false }; au.charge(.6, 1.7); } return; }
    L.t += dt; muzzle(M.ship, L.i, _p); if (L.t < 1.25) { L.to.lerp(_a.copy(hero.pos).addScaledVector(hero.vel, .12), ex(9, dt)); }
    _c.copy(L.to).sub(_p).normalize(); _b.copy(_p).addScaledVector(_c, Math.min(460, _c.y < -.02 ? (-_p.y + 1) / _c.y : 460));
    const fireAt = 1.75, k = L.t - fireAt;
    M.line.visible = k < 0; if (k < 0) { layBeam(M.line, _p, _b, L.t < 1.25 ? .18 : .4); M.line.material.opacity = L.t < 1.25 ? .45 : .6 + .4 * Math.sin(L.t * 60); }
    M.ray.visible = M.rayC.visible = k >= 0;
    if (k >= 0) {
      const w = (1 - sstep(.25, .55, k)) * 5; _a.copy(_b); layBeam(M.ray, _p, _a, w + .01); layBeam(M.rayC, _p, _a, w * .45 + .01); M.ray.material.opacity = .7; M.rayC.material.opacity = .95;
      if (!L.hit) { L.hit = true; au.plasma(1); au.boom(.7, _b); if (_b.y < 3) blast(_a, 1.8, 5, 20, 6); else spark(_a, 10, 20); _d.copy(hero.pos).sub(_p); _c.copy(_b).sub(_p); const len = _c.length(); _c.multiplyScalar(1 / len); const s = clamp(_d.dot(_c), 0, len); if (_a.copy(_p).addScaledVector(_c, s).distanceTo(hero.pos) < T.lanceR) hurt(T.lanceDmg, _p, 'heavy', _c); }
      if (k > .55) { M.lance = null; M.lanceT = T.lance * (.8 + rnd() * .5) * (.7 + .3 * M.hp / M.max); M.ray.visible = M.rayC.visible = false; }
    }
  }
  function bombard(dt) { // shells on the skyline, more often as the fight goes on
    const every = T.shell[Math.min(5, I.killed)]; if (!every) { shellT = T.shell[1]; return; }
    shellT = Math.min(shellT, every) - dt; if (shellT > 0) return; shellT = every;
    const b = pickTarget(M.pos, 380); if (!b) return; muzzle(M.ship, rnd() * 99 | 0, _p); const e = { mesh: new THREE.Mesh(beamGeo, glowMat(0xc77bff, .8)), t: 0, from: _p.clone(), to: new V3(b.cx, b.h * CH * (.4 + rnd() * .5), b.cz) }; e.mesh.visible = false; root.add(e.mesh); e.ray = true; blasts.push(e);
    blast(e.to, 1.9, 5, 20); A.alarm(e.to, 90, 'boom'); cityHit(T.shellHit); au.plasma(.7, e.to);
    layBeam(e.mesh, e.from, e.to, 2.4); e.mesh.visible = true;
  }
  function updateBlasts(dt) { // burning wrecks and fading beams
    for (const b of blasts) {
      if (b.ray) { b.t += dt; b.mesh.material.opacity = .8 * (1 - b.t / .5); if (b.t > .5) { b.gone = true; root.remove(b.mesh); b.mesh.material.dispose(); } continue; }
      b.t -= dt; if (b.t <= 0) b.gone = true; if (rnd() < .5 && hero.pos.distanceTo(b.p) < 900) { const x = b.p.x + (rnd() - .5) * 18, z = b.p.z + (rnd() - .5) * 18, g = ground(x, z); FX.fire.emit(x, g + 1, z, 0, 6, 0, .9, .5, .8, 3, .8, 1, 1, 3, .8); FX.smoke.emit(x, g + 3, z, 2, 9, 1, .2, .18, .22, 5, 5, 5, .3, 1.5, .6); }
    }
    if (blasts.some(isGone)) blasts = blasts.filter(b => !b.gone);
  }

  /* =================== hero health =================== */
  const calcHp = () => T.hpBase + T.hpDur * ((hero.D.stats && hero.D.stats.durability) || 7);
  function hurt(n, from, kind, dir) {
    if (!running() || I.ko || safe > 0 || over) return;
    if (hero.dodgeT > 0) return;
    if (hero.dash > 0 || hero.slam) n *= .4;
    if (G.abilities && G.abilities.guard()) n *= .2;
    I.hp -= n; lastHurt = time; if (tally) tally.taken += n;
    if (dir) _d.copy(dir); else if (from) _d.copy(hero.pos).sub(from).normalize(); else _d.set(0, -1, 0);
    H.wound = Math.min(1, H.wound + n / 45); H.dirA = Math.atan2(-_d.x, -_d.z); H.dirK = 1;
    au.hurt(clamp(n / 40, .2, .8)); shake(clamp(n / 40, .12, .7));
    if (I.hp <= 0) { knockOut(_d); return; }
    if (G.heroReact) { const big = kind === 'heavy' && time > (I.stagger || 0); if (big) I.stagger = time + 3; G.heroReact(big ? 'heavy' : 'hit', _d.clone(), clamp(n / 40, .2, 1)); } // a big hit staggers, but not again straight away
    else if (n >= 20 && !hero.held) hero.vel.addScaledVector(_d, 14);
  }
  I.hurt = hurt;
  function letGo() { const p = hero.held; if (p) { p.state = 'fly'; p.t = 0; p.thrown = false; p.vel.copy(hero.vel).multiplyScalar(.5); p.av.set(1, 0, 1); hero.held = null; hero.carryMul = 1; hero.load = 0; } }
  function knockOut(dir) {
    I.hp = 0; I.kos++; I.ko = T.koTime; H.wound = 1; letGo(); if (G.abilities) G.abilities.clear(); hero.act = null; hero.slam = false; hero.dash = 0;
    au.power(.7); FX.ring(hero.pos, UP, .5, 12, .5, .8);
    if (G.heroReact) G.heroReact('ko', dir.clone(), 1); else race.state = 'count';   // without the animation the controls are simply locked
    if (I.kos >= T.lives) lose('ko');
  }
  function updateHero(dt) {
    const mh = calcHp(); if (mh !== I.maxHp) { I.hp *= mh / I.maxHp; I.maxHp = mh; } // changed hero: keep the same share
    if (safe > 0) safe -= dt;
    if (I.ko > 0) {
      if (!G.heroReact) { const g = support(hero.pos.x, hero.pos.z, hero.pos.y - 1) + 1; hero.pos.y = Math.max(Math.min(hero.pos.y, Math.max(g, 0)), hero.pos.y - 30 * dt); }
      if (I.state === 'lost') return;
      I.ko -= dt; if (I.ko > 0) return;
      I.ko = 0; I.hp = I.maxHp * .85; safe = T.safeTime; lastHurt = -9; H.wound = 0;
      if (G.heroReact) G.heroReact('revive', UP.clone(), 1); else race.state = 'off';
      FX.ring(hero.pos, UP, 1, 26, .7, 1, hero.accHex); FX.ring(hero.pos, G.camF, 1, 18, .5, .8, hero.accHex); au.ring(); G.impulse(hero.pos, 17, 42, false); const n = T.lives - I.kos; say('Back in the fight', n > 1 ? n + ' knock-outs left' : 'Last chance', n > 1 ? '' : 'bad', 2.2); return;
    }
    if (time - lastHurt > T.regenDelay && I.hp < I.maxHp && I.state !== 'lost') I.hp = Math.min(I.maxHp, I.hp + T.regen * dt);
  }
  // hulls and shields are solid for the hero
  function collideHero() {
    const hp = hero.pos, hr = 1 * heroR();
    for (const v of G.foes) {
      if (!v.big || !v.solid || v.state === 'held') continue;
      const dx = hp.x - v.pos.x, dy = hp.y - v.pos.y, dz = hp.z - v.pos.z, r = v.r * (v.immune ? 1 : .86) + hr, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= r * r) continue;
      const d = Math.sqrt(d2) || 1, nx = dx / d, ny = dy / d, nz = dz / d, vn = hero.vel.x * nx + hero.vel.y * ny + hero.vel.z * nz;
      hp.x += nx * (r - d); hp.y += ny * (r - d); hp.z += nz * (r - d);
      if (vn < 0) {
        const b = v.immune ? 1.35 : 1; hero.vel.x -= vn * nx * b; hero.vel.y -= vn * ny * b; hero.vel.z -= vn * nz * b;
        if (v.immune && vn < -8) v.onHit(0, 20, 0); if (hero.slam) hero.slam = false; if (vn < -45) { shake(.6); FX.ring(_a.set(hp.x - nx, hp.y - ny, hp.z - nz), _b.set(nx, ny, nz), 1, 9, .3, .8, 0xd9a0ff); au.crunch(.7, hp); }
      }
      // someone who cannot fly can jump off a hull again
      if (hero.D.flight === false && ny > .35 && hero.mode === 'air' && (G.K.Space || G.T.up) && hero.vel.y < 10) { hero.vel.set(G.camFF.x * 40, 62, G.camFF.z * 40); hero.airCap = 48; hero.airDash = false; hero.launchW = .4; au.whoosh(); }
    }
  }

  // changing hero is allowed (health keeps its share), except while down, in the arrival or after the end
  const setHero = G.setHero;
  G.setHero = (i, preview) => { if (I.state !== 'off' && (I.ko > 0 || I.cine || over > 0)) return; return setHero(i, preview); };

  /* =================== phases =================== */
  let warm = false;
  const warmUp = G.invasionWarm = () => { // once, during loading: build the shared geometry and one warrior of each kind, compile their shaders before the battle
    if (warm) return; warm = true;
    try { if (ARMY.preload) ARMY.preload(); if (ARMY.preloadShips) ARMY.preloadShips(); for (const k in rigs) { const g = make('buildWarrior', FB.warrior, k); root.add(g.root); rigs[k].push(g); } SB.renderer.compile(scene, camera); } catch (e) { console.error('[invasion] warm-up', e); }
    for (const k in rigs) for (const g of rigs[k]) root.remove(g.root);
  };
  I.start = () => {
    I.stop(); scene.add(root); time = 0; I.t = 0; I.state = 'arrival'; I.city = 100; I.ko = I.kos = I.killed = I.bships = 0; I.maxHp = I.hp = calcHp(); lastHurt = -9; I.stagger = 0; safe = 0; tokens = 0; shellT = T.shell[1]; towerLoss = 0; over = 0; landed = false; alarmT = 0; cap = small() ? T.capLow : T.cap;
    tally = { warriors: 0, fighters: 0, battleships: 0, ships: 0, intercepted: 0, taken: 0, towers: 0, mother: 0 }; prof.stats.invasions = (prof.stats.invasions || 0) + 1;
    warmUp(); buildMother(); buildSites(); updateMother(0);
    sites.forEach((s, i) => { s.launch = 3.6 + i * .3; s.dur = 7.2; });
    I.cine = { t: 0 }; race.state = 'count';   // controls locked during the arrival
    hero.pos.copy(W.map.spawn); G.look(Math.atan2(-(STATION[0] - hero.pos.x), -(STATION[1] - hero.pos.z)), .05);
    H.reset(); hudEl.classList.remove('hidden'); document.body.classList.add('inv-on', 'inv-cine'); au.siren();
    say(NAME() + ' invasion', 'Defend the city', 'title', 5);
  };
  I.stop = () => {
    if (I.state === 'off') return; I.state = 'off'; timers.length = 0; over = 0; I.ko = 0; I.cine = null;
    for (const w of warriors) { root.remove(w.rig.root); rigs[w.kind].push(w.rig); } warriors = [];
    for (const a of air) { root.remove(a.ship.root); a.ship.dispose && a.ship.dispose(); } air = [];
    for (const e of strikes) root.remove(e.mesh); strikes = [];
    for (const b of blasts) if (b.ray) { root.remove(b.mesh); b.mesh.material.dispose(); } blasts = [];
    for (const s of sites) { if (s.state !== 'gone') { root.remove(s.ship.root); s.ship.dispose && s.ship.dispose(); s.core.dispose && s.core.dispose(); } root.remove(s.beam, s.beamC); s.beam.material.dispose(); s.beamC.material.dispose(); } sites = [];
    if (M) { if (M.state !== 'gone') { root.remove(M.ship.root); M.ship.dispose && M.ship.dispose(); M.core.dispose && M.core.dispose(); } if (M.shield) { root.remove(M.shield.mesh); M.shield.dispose && M.shield.dispose(); } for (const m of [M.line, M.ray, M.rayC]) { root.remove(m); m.material.dispose(); } M = null; }
    clearShots(); G.foes.length = 0; G.hitPoint.x = NaN; G.muted = G.scoring = false; scene.remove(root); race.state = 'off'; I.near = null;
    if (G.heroReact && I.down) G.heroReact('revive', UP.clone(), 0); I.down = false;
    hudEl.classList.add('hidden'); document.body.classList.remove('inv-on', 'inv-cine', 'inv-done');
  };
  // after the camera has moved: labels that follow things in the world
  I.overlay = () => { if (I.state === 'off') return; camera.updateMatrixWorld(); H.markers(); };
  I.skip = () => { // straight to the action: ships a moment from touchdown
    const c = I.cine; if (!c || c.t < .6) return;
    if (M.state === 'arrive') { M.t = 7.5; } for (const s of sites) { if (s.state === 'wait') { s.state = 'fly'; s.ship.root.visible = true; } if (s.state === 'fly') s.t = Math.max(s.t, s.dur * .8 + s.i * .15); }
    endCine();
  };
  function endCine() { I.cine = null; race.state = 'off'; document.body.classList.remove('inv-cine'); say('Destroy the rocket cores', 'Five ships are landing around the city', '', 4); }
  I.update = dt => {
    if (I.state === 'off') return;
    time += dt; I.down = I.ko > 0;
    for (let i = timers.length - 1; i >= 0; i--) { const k = timers[i]; k.t -= dt; if (k.t <= 0) { timers.splice(i, 1); k.fn(); if (I.state === 'off') return; } }
    if (running()) I.t += dt;
    if (I.state === 'arrival') for (const s of sites) if (s.state === 'wait' && time > s.launch) { s.state = 'fly'; s.t = 0; s.ship.root.visible = true; au.whoosh(); }
    if (I.cine) { I.cine.t += dt; if (I.cine.t > T.intro) endCine(); }
    updateMother(dt); updateSites(dt);
    if (I.state === 'arrival' && !I.cine && M.state === 'shielded' && sites.every(s => s.state === 'landed')) { I.state = 'ships'; landed = true; }
    updateHero(dt); collideHero();
    updateWarriors(dt); updateAir(dt); updateShots(dt); updateStrikes(dt); updateBlasts(dt);
    if (I.state === 'mopup') { mopT -= dt; let n = 0; for (const w of warriors) if (!w.dead) n++; for (const a of air) if (a.st !== 'down') n++; I.left = n; if (M.state === 'gone' && (n === 0 || mopT <= 0)) win(); }
    if (over > 0) { over -= dt; if (over <= 0) { over = 1e9; finish(); } }
    for (let i = G.foes.length - 1; i >= 0; i--) if (G.foes[i].gone) { G.foes[i] = G.foes[G.foes.length - 1]; G.foes.pop(); }
    H.update(dt);
  };
  function win() {
    if (I.state === 'won') return; I.state = 'won'; over = 4.2; safe = 9;
    for (const w of warriors) if (!w.dead) { w.hp = 0; killWarrior(w, 0, 1); } for (const a of air) if (a.st !== 'down') downAir(a);
    say('The city is saved', NAME() + ' forces are retreating', 'good', 5); au.ring(); later(.25, () => au.ring()); if (G.heroReact) G.heroReact('victory', UP.clone(), 1);
    tally.cityPts = Math.round(I.city) * 150; tally.timePts = Math.max(0, Math.round((780 - I.t) * 40)); tally.koPts = I.kos ? 0 : 8000; G.scoring = true; const m = st.mult; st.mult = 1; G.addPts(tally.cityPts + tally.timePts + tally.koPts); st.mult = m; G.scoring = false;
    G.unlock('inv_win'); if (!I.kos) G.unlock('inv_clean'); if (I.t < 480) G.unlock('inv_fast');
    prof.stats.invWins = (prof.stats.invWins || 0) + 1; I.isBest = !prof.best.invasion || I.t < prof.best.invasion; if (I.isBest) prof.best.invasion = I.t;
  }
  function lose(why) {
    if (I.state === 'lost' || I.state === 'won') return; I.state = 'lost'; I.why = why; over = why === 'ko' ? 3 : 3.6;
    say(why === 'ko' ? 'Knocked out' : 'The city has fallen', why === 'ko' ? 'The invaders press on' : 'Too many strikes got through', 'bad', 5); au.power(1); au.rumble(1);
  }
  function finish() {
    if (st.score > (prof.best.invasionScore || 0)) prof.best.invasionScore = st.score; SB.saveProfile();
    race.state = 'done'; G.release(); document.body.classList.add('inv-done'); results();
  }

  /* =================== cinematic camera =================== */
  const shot3 = { ok: false, p: new V3() };
  I.camera = dt => {
    const c = I.cine; if (!c || I.state === 'off') return false;
    const t = c.t; let fov = 58;
    if (t < 4.6) { camera.position.set(STATION[0] + 95 - t * 5, 9 + t * 1.2, STATION[1] + 190 - t * 6); camera.lookAt(_a.set(STATION[0], lerp(M.pos.y, M.y1, .35) * .8 + 16, STATION[1])); fov = 66; }
    else if (t < 9.4) { const k = (t - 4.6) / 4.8; camera.position.set(lerp(430, 370, k), lerp(330, 290, k), lerp(520, 470, k)); camera.lookAt(_a.set(-60, 90, -10)); fov = 54; }
    else {
      const s = sites[0];
      if (!shot3.ok) { // an unobstructed view of the first landing
        shot3.ok = true; let bs = -1;
        for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; for (const [r, h] of [[62, 10], [54, 24], [66, 40]]) { _a.set(s.pos.x + Math.cos(a) * r, h, s.pos.z + Math.sin(a) * r); if (W.cellAt(_a) >= 0) continue; _b.set(s.pos.x, 16, s.pos.z).sub(_a); const l = _b.length(), q = W.raycast(_a, _b.multiplyScalar(1 / l), l), sc = (q < 0 ? 100 : q) - h * .6; if (sc > bs) { bs = sc; shot3.p.copy(_a); } } }
      }
      camera.position.copy(shot3.p); camera.lookAt(_a.set(s.pos.x, lerp(12, s.ship.root.position.y, .8), s.pos.z)); fov = 62;
    }
    if (t < 9.4) shot3.ok = false;
    const gy = ground(camera.position.x, camera.position.z) + 1; if (camera.position.y < gy) camera.position.y = gy;
    FX.shake *= Math.exp(-4 * dt); if (FX.shake > .01) camera.position.add(_b.set(rnd() - .5, rnd() - .5, rnd() - .5).multiplyScalar(FX.shake * .6));
    if (camera.aspect < 1) fov += 18;
    camera.fov = fov; camera.updateProjectionMatrix(); SB.Sky.update(camera.position);
    FX.fire.mat.uniforms.uScale.value = FX.smoke.mat.uniforms.uScale.value = SB.renderer.domElement.height / (2 * Math.tan(fov * PI / 360));
    SB.updateSun(_a); FX.cone.visible = false; return true;
  };
  addEventListener('keydown', e => { if (I.cine && !st.paused && !e.repeat && ['Space', 'Enter', 'KeyE'].includes(e.code)) I.skip(); });
  addEventListener('pointerdown', e => { if (I.cine && !st.paused && st.mode === 'invasion' && !(e.target.closest && e.target.closest('#modal,#menu,.hpause'))) I.skip(); });

  /* =================== HUD =================== */
  const hudEl = document.createElement('div'); hudEl.id = 'inv'; hudEl.className = 'hidden';
  const ic = { core: '<svg viewBox="0 0 24 24"><path d="M12 2l4 6v9H8V8zM8 13l-4 5v3h16v-3l-4-5M12 9v6"/></svg>', mother: '<svg viewBox="0 0 24 24"><path d="M2 13c3-4 6-6 10-6s7 2 10 6c-3 3-6 4-10 4S5 16 2 13zM12 17v4"/></svg>', rocket: '<svg viewBox="0 0 24 24"><path d="M12 2c4 4 4 9 3 14H9C8 11 8 6 12 2zM9 14l-4 5 4-1M15 14l4 5-4-1"/></svg>', shield: '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/></svg>' };
  hudEl.innerHTML = `<div class="iv-bars top"></div><div class="iv-bars bot"></div><div class="iv-hurt"></div><div class="iv-dir"><i></i></div><div class="iv-white"></div>
    <div class="iv-marks"></div>
    <div class="iv-left"><div class="iv-row hp"><span>${ic.shield}</span><div class="bar"><i></i><b></b></div><em></em></div><div class="iv-row city"><span><svg viewBox="0 0 24 24"><path d="M3 21V9l5-3v15M8 21V3h8v18M16 21V11l5 2v8M2 21h20"/></svg></span><div class="bar"><i></i></div><em></em></div><div class="iv-lives"></div><div class="iv-score"></div></div>
    <div class="iv-top"><div class="iv-obj"><div class="iv-emb"></div><div><div class="o"></div><div class="s"></div></div></div><div class="iv-pips">${'<i></i>'.repeat(5)}</div>
      <div class="iv-boss"><div class="n"><span></span><em></em></div><div class="bar"><i></i></div></div><div class="iv-hint"></div></div>
    <div class="iv-say"><div class="a"></div><div class="b"></div></div><div class="iv-hm"></div>
    <div class="iv-ko"><div class="a">Knocked out</div><div class="bar"><i></i></div><div class="b"></div></div><div class="iv-skip">Press <kbd>Space</kbd> to skip</div>`;
  document.getElementById('hud').appendChild(hudEl);
  const $ = s => hudEl.querySelector(s), E = { hp: $('.hp .bar i'), hpG: $('.hp .bar b'), hpT: $('.hp em'), hpRow: $('.hp'), city: $('.city .bar i'), cityT: $('.city em'), cityRow: $('.city'), lives: $('.iv-lives'), score: $('.iv-score'), obj: $('.iv-obj .o'), sub: $('.iv-obj .s'), emb: $('.iv-emb'), pips: [...hudEl.querySelectorAll('.iv-pips i')], pipBox: $('.iv-pips'), boss: $('.iv-boss'), bossN: $('.iv-boss .n span'), bossV: $('.iv-boss .n em'), bossB: $('.iv-boss .bar i'), hint: $('.iv-hint'), say: $('.iv-say'), sayA: $('.iv-say .a'), sayB: $('.iv-say .b'), hurt: $('.iv-hurt'), dir: $('.iv-dir'), white: $('.iv-white'), hm: $('.iv-hm'), ko: $('.iv-ko'), koB: $('.iv-ko .bar i'), koT: $('.iv-ko .b'), marks: $('.iv-marks'), skip: $('.iv-skip') };
  const cache = new Map();
  const put = (el, k, v) => { let c = cache.get(el); if (!c) cache.set(el, c = {}); if (c[k] === v) return; c[k] = v; if (k === 'text') el.textContent = v; else if (k === 'html') el.innerHTML = v; else if (k === 'cls') el.className = v; else el.style[k] = v; };
  const marks = Array.from({ length: 14 }, () => { const d = document.createElement('div'); d.className = 'iv-m off'; d.innerHTML = '<svg class="ar" viewBox="0 0 24 24"><path d="M12 3l7 16-7-4-7 4z"/></svg><div class="ic"></div><div class="bar"><i></i></div><span></span>'; E.marks.appendChild(d); return { d, ar: d.children[0], ic: d.children[1], bar: d.children[2], fill: d.children[2].firstChild, tx: d.children[3] }; });
  const msg = { t: 0, q: [] }, note = { t: 0, last: '', at: -9 };
  function say(a, b, cls = '', dur = 2.6) { msg.t = dur; put(E.sayA, 'text', a); put(E.sayB, 'text', b || ''); put(E.say, 'cls', 'iv-say ' + cls); void E.say.offsetWidth; E.say.classList.add('on'); cache.get(E.say).cls = null; }
  const warn = (a, b) => { say(a, b, 'bad', 2.8); au.siren(.08); };
  function hint(t) { if (note.last === t && time - note.at < 5) { note.t = Math.max(note.t, 1); return; } if (note.t > 1.2 && note.last !== t) return; note.last = t; note.at = time; note.t = 3; put(E.hint, 'text', t); }
  const H = { wound: 0, dirK: 0, dirA: 0, cityT: 0, white: 0, mark: { t: 0, big: false }, textT: 0,
    reset() { this.wound = this.dirK = this.cityT = this.white = 0; msg.t = note.t = 0; note.last = ''; E.emb.innerHTML = (SB.FACTION && SB.FACTION.emblem) || ic.core; shot3.ok = false; },
    update(dt) {
      const low = I.hp / I.maxHp;
      this.wound = Math.max(0, this.wound - dt * 1.6); this.dirK = Math.max(0, this.dirK - dt * 1.3); this.cityT = Math.max(0, this.cityT - dt * 1.2); this.white = Math.max(0, this.white - dt * 1.4); this.mark.t -= dt; msg.t -= dt; note.t -= dt;
      const red = Math.max(this.wound * .8, running() && low < .35 ? .35 + .2 * Math.sin(time * 6) : 0);
      put(E.hurt, 'opacity', red.toFixed(2)); put(E.white, 'opacity', this.white.toFixed(2)); put(E.dir, 'opacity', this.dirK.toFixed(2)); if (this.dirK > 0) put(E.dir, 'transform', `rotate(${(wrap(G.getYaw() + PI - this.dirA) * 180 / PI).toFixed(0)}deg)`);
      put(E.hm, 'cls', 'iv-hm' + (this.mark.t > 0 ? ' on' : '') + (this.mark.big ? ' kill' : '')); if (msg.t <= 0) E.say.classList.remove('on'); put(E.hint, 'opacity', note.t > 0 ? '1' : '0');
      put(E.hp, 'width', (clamp(low, 0, 1) * 100).toFixed(1) + '%'); put(E.hpRow, 'cls', 'iv-row hp' + (low < .35 ? ' low' : '') + (safe > 0 && I.state !== 'won' ? ' safe' : ''));
      this.textT -= dt; if (this.textT <= 0) { this.textT = .1; this.text(); }
      const ko = I.ko > 0 && I.state !== 'lost'; put(E.ko, 'display', ko ? 'flex' : 'none'); if (ko) put(E.koB, 'width', ((1 - I.ko / T.koTime) * 100).toFixed(0) + '%');
    },
    low: -.66,
    text() {
      const ctl = parseFloat(document.documentElement.style.getPropertyValue('--ctl-h')) || 0; this.low = 1 - 2 * (innerHeight - ctl - 26) / innerHeight; // lowest place for a label beside the touch controls
      put(E.hpT, 'text', String(Math.max(0, Math.ceil(I.hp)))); put(E.city, 'width', I.city.toFixed(1) + '%'); put(E.cityT, 'text', Math.ceil(I.city) + '%'); put(E.cityRow, 'cls', 'iv-row city' + (I.city < 30 ? ' low' : '') + (this.cityT > 0 ? ' hit' : ''));
      const left = Math.max(0, T.lives - I.kos); put(E.lives, 'html', '<i></i>'.repeat(left) + '<i class="x"></i>'.repeat(T.lives - left)); put(E.score, 'text', UI.fmt(st.score) + (st.mult > 1 ? '  x' + st.mult : '')); put(E.koT, 'text', left > 1 ? left + ' knock-outs left' : 'Last chance');
      sites.forEach((s, i) => put(E.pips[i], 'cls', s.state === 'gone' || s.state === 'dying' ? 'x' : s.charge < 7 && running() ? 'hot' : ''));
      let o = '', b = '';
      const n = 5 - I.killed, near = I.near;
      if (I.state === 'arrival') { o = NAME() + ' ships inbound'; b = 'Brace for landing'; }
      else if (I.state === 'ships') {
        o = n ? 'Destroy the rocket cores' : 'The shield is failing'; b = n ? `${n} ${n > 1 ? 'ships' : 'ship'} left` : '';
        if (near && near.state === 'landed') { const c = I.nearD < 130 ? carriers(near) : 0; b += c ? ` \u00b7 ${c} shield ${c > 1 ? 'carriers' : 'carrier'} here` : ` \u00b7 nearest: ${near.name} ${Math.round(I.nearD)} m`; }
      } else if (I.state === 'mothership') { o = 'Destroy the mothership'; b = 'Hit the rocket core under its hull'; }
      else if (I.state === 'mopup') { o = 'Clear the last invaders'; b = M && M.state === 'gone' ? `${I.left || 0} left \u00b7 ${Math.max(0, Math.ceil(mopT))} s` : 'The mothership is falling'; }
      else if (I.state === 'won') { o = 'City defended'; b = ''; } else if (I.state === 'lost') { o = 'Invasion lost'; b = ''; }
      put(E.obj, 'text', o); put(E.sub, 'text', b);
      const show = M && (M.state === 'shielded' || M.state === 'open') && (I.state === 'ships' || I.state === 'mothership'), sh = M && M.state === 'shielded'; put(E.boss, 'cls', 'iv-boss' + (show ? '' : ' hide') + (sh ? ' sh' : ''));
      if (show) { put(E.bossN, 'text', sh ? 'Mothership shield' : 'Mothership core'); put(E.bossV, 'text', sh ? n + ' / 5 generators' : Math.ceil(M.hp / M.max * 100) + '%'); put(E.bossB, 'width', (sh ? n / 5 * 100 : M.hp / M.max * 100).toFixed(1) + '%'); }
      put(E.pipBox, 'display', I.state === 'mothership' || I.state === 'mopup' ? 'none' : ''); put(E.skip, 'display', I.cine && I.cine.t > .8 ? 'block' : 'none'); if (I.cine) put(E.skip, 'html', G.isTouch() ? 'Tap to skip' : 'Press <kbd>Space</kbd> to skip');
    },
    markers() {
      let k = 0; const hide = I.cine || over;
      const add = (p, y, icon, cls, frac, always) => {
        if (k >= marks.length) return; const m = marks[k++], d = hero.pos.distanceTo(p); _a.set(p.x, y, p.z).project(camera);
        const behind = _a.z > 1; let x = _a.x, v = _a.y; if (behind) { x = -x; v = -v; } const t = G.isTouch(), lx = innerWidth < 500 ? .84 : .9, hi = innerHeight < 560 ? .28 : t ? .44 : .6; let lo = t ? (Math.abs(x) > .35 ? this.low : Math.min(this.low, -.25)) : -.66; const on = !behind && Math.abs(x) < lx && v < hi && v > lo;
        if (!on) { if (!always) { k--; return; } const s = Math.max(Math.abs(x) / lx, v > 0 ? v / hi : v / lo, 1e-3); x /= s; v /= s; const c = innerWidth < 900 ? .3 : .38; if (t && Math.abs(x) > .35) v = Math.max(v, this.low); if (Math.abs(x) > .55 && v > Math.max(c, this.low)) v = Math.max(c, t ? this.low : c); } // stay clear of the health column and the minimap
        put(m.d, 'cls', 'iv-m ' + cls + (on ? '' : ' edge')); put(m.d, 'transform', `translate(${((x + 1) / 2 * innerWidth).toFixed(0)}px,${((1 - v) / 2 * innerHeight).toFixed(0)}px)`); put(m.ar, 'transform', on ? 'rotate(180deg)' : `rotate(${(Math.atan2(x, v) * 180 / PI).toFixed(0)}deg)`);
        put(m.ic, 'html', icon); put(m.tx, 'text', d < 10 ? '' : Math.round(d) + ' m'); put(m.bar, 'display', frac == null ? 'none' : ''); if (frac != null) put(m.fill, 'width', (clamp(frac, 0, 1) * 100).toFixed(0) + '%');
      };
      if (!hide) {
        if (I.state === 'arrival' || I.state === 'ships') for (const s of sites) if (s.state === 'landed') add(s.corePos, s.corePos.y + 22, ic.core, s.charge < 7 && landed ? 'core hot' : 'core', s.hp < s.max ? s.hp / s.max : null, true); else if (s.state === 'fly') add(s.pos, 24, ic.core, 'core', null, true);
        for (const e of strikes) if (!e.gone) add(e.pos, e.pos.y, ic.rocket, 'rocket', null, true);
        if (M && M.state === 'open') { M.core.root.getWorldPosition(_c); add(_c, _c.y + 10, ic.core, 'core boss', M.hp / M.max, true); } else if (M && M.state === 'shielded') add(M.pos, M.pos.y + M.R + 6, ic.mother, 'mother', null, false);
        if (I.near && I.nearD < 140) for (const w of warriors) if (w.kind === 'shield' && !w.dead) add(w.pos, w.pos.y + 2.2, ic.shield, 'carrier', w.hp / w.K.hp, false);
        if (I.state === 'mopup' && M.state === 'gone') { for (const w of warriors) if (!w.dead) add(w.pos, w.pos.y + 2.2, '', 'carrier', null, true); for (const a of air) if (a.st !== 'down') add(a.pos, a.pos.y + 6, ic.mother, 'rocket', null, true); }
        else for (const a of air) if (a.big && a.st !== 'down' && a.pos.distanceTo(hero.pos) < 260) add(a.pos, a.pos.y + 14, ic.mother, 'bship', a.hp / a.max, false);
      }
      for (; k < marks.length; k++) put(marks[k].d, 'cls', 'iv-m off');
    },
  };

  /* =================== minimap, thumbnail, results =================== */
  // called by ui.js with the map centred on the hero and rotated by the view (k = pixels per metre, R = half the canvas)
  I.drawMap = (g, h, k, R, yaw) => {
    const dot = (p, r, c, clampIt, ring) => { let x = (p.x - h.x) * k, y = (p.z - h.z) * k; const l = Math.hypot(x, y), m = R - 16; if (l > m) { if (!clampIt) return; x *= m / l; y *= m / l; } g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); if (ring) { g.strokeStyle = ring; g.lineWidth = 3; g.stroke(); } };
    if (M && M.state !== 'gone' && M.state !== 'arrive') { const x = (M.pos.x - h.x) * k, y = (M.pos.z - h.z) * k; g.fillStyle = 'rgba(162,75,255,.28)'; g.beginPath(); g.arc(x, y, M.R * k, 0, 7); g.fill(); }
    for (const w of warriors) if (!w.dead) dot(w.pos, w.kind === 'shield' ? 5 : 3.5, w.kind === 'shield' ? '#e9c9ff' : '#ff5d7a');
    for (const a of air) if (a.st !== 'down') dot(a.pos, a.big ? 8 : 4.5, '#ff8a4d');
    for (const e of strikes) dot(e.pos, 7, '#ffd56a', true, '#1a0a22');
    for (const s of sites) if (s.state === 'landed' || s.state === 'fly') dot(s.pos, 11, s.charge < 7 && (time * 5 | 0) % 2 ? '#fff' : '#b45cff', true, '#fff');
    if (M && M.state === 'open') dot(M.pos, 14, '#ff4fd0', true, '#fff');
  };
  // menu picture: the mothership over the park, staged for one frame
  G.invasionShot = () => {
    const ship = make('buildShip', FB.ship, 'mothership'), R = Math.max(ship.size.x, ship.size.z) * .585, sh = make('buildShield', FB.shield, R), extra = [], g = new THREE.Group();
    ship.root.position.set(STATION[0], R + 13, STATION[1]); sh.mesh.position.copy(ship.root.position); if (sh.setStrength) sh.setStrength(1); g.add(ship.root, sh.mesh);
    for (const [k, x, y, z, ry, rz] of [['lander', -90, 150, 120, 2.3, .25], ['battleship', -390, 120, 90, 1.1, -.12], ['fighter', -150, 105, 215, 2.6, .5], ['fighter', -196, 122, 200, 2.4, .35], ['fighter', -300, 92, 190, 1.9, -.3]]) { const s = make('buildShip', FB.ship, k); s.root.position.set(x, y, z); s.root.rotation.set(-.05, ry, rz, 'YXZ'); s.setGear && s.setGear(0); s.update && s.update(.016, 1, 1); g.add(s.root); extra.push(s); }
    scene.add(g); ship.update && ship.update(.016, 1, .5); for (let i = 0; i < 30; i++) sh.update(.05, i * .05);
    const url = G.capture(new V3(-150, 60, 330), new V3(-238, 92, 0), 56, 720, 380, true);
    scene.remove(g); ship.dispose && ship.dispose(); sh.dispose && sh.dispose(); extra.forEach(s => s.dispose && s.dispose()); return url;
  };
  function results() {
    const w = I.state === 'won', t = tally, f = UI.fmt, row = (a, b) => `<div><span>${a}</span><b>${b}</b></div>`;
    const grade = !w ? '' : I.city >= 65 && !I.kos ? 'S' : I.city >= 50 && I.kos < 2 ? 'A' : I.city >= 30 ? 'B' : 'C';
    UI.openModal('results', `<div class="dlg panel res iv-res"><h2 class="h"><small>${NAME().toUpperCase()} INVASION</small>${w ? 'City saved' : I.why === 'ko' ? 'Knocked out' : 'City lost'}</h2>
      ${w ? `<div class="iv-grade g${grade}">${grade}</div>` : `<div class="lbl">${I.killed < 5 ? I.killed + ' of 5 ships destroyed' : 'The mothership had ' + Math.ceil(M.hp / M.max * 100) + '% left'}</div>`}
      <div class="time">${f(st.score)}</div><div>${w && I.isBest ? '<span class="nb">NEW BEST TIME</span>' : `<span class="best">Best time <b>${prof.best.invasion ? UI.fmtDur(prof.best.invasion) : '\u2014'}</b></span>`}</div>
      <div class="iv-tab">${row('Time', UI.fmtDur(I.t))}${row('City integrity', Math.ceil(I.city) + '%')}${row('Ships destroyed', t.ships + t.mother + ' / 6')}${row('Warriors', f(t.warriors))}${row('Fighters', t.fighters)}${row('Battleships', t.battleships)}${row('Strikes intercepted', t.intercepted)}${row('Knock-outs', I.kos)}</div>
      <button class="btn" data-m="retry">${UI.icon('redo')} ${w ? 'Defend again' : 'Try again'}</button><button class="btn ghost" data-m="quit">${UI.icon('exit')} Back to menu</button></div>`);
  }
  // read-only view for tests and tools
  I.debug = () => ({ sites, M, warriors, air, strikes, shots, tally, timers, over });
})();

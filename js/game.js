/* Skybreaker — game: state, scoring, achievements, modes (sandbox, racing), menu thumbnails, main loop.  OWNER: lead (integration) */
(() => {
  const SB = window.SB, C = SB.C, U = SB.U, W = SB.W, A = SB.A, FX = SB.FX, au = SB.audio;
  const { V3, Qt, rnd, clamp, lerp, sstep, UP, ONE } = U;
  const { CW, HALF, WORLD, PITCH, GRAV } = C;
  const scene = SB.scene, camera = SB.camera, renderer = SB.renderer;
  const prof = SB.profile;
  const _v = new V3(), _v2 = new V3(), _v3 = new V3(), _q = new Qt(), _m = new THREE.Matrix4();
  const G = SB.G = {};
  /* =================== state =================== */
  const st = G.st = { mode: 'menu', view: 'home', paused: false, score: 0, combo: 0, comboT: 0, mult: 1, session: null, time: 0 };
  const newSession = () => ({ towers: 0, cars: 0, people: 0, blocks: 0, topSpeed: 0 });
  st.session = newSession();
  const hero = G.hero = { pos: A.SHOW.clone(), vel: new V3(), q: new Qt(), held: null, holdT: 0, holdFrom: new V3(), dash: 0, dashCd: 0, slam: false, boomed: false, model: null, D: A.HEROES[0], idx: 0, grabCd: 0, emberBoom: false };
  const camF = G.camF = new V3(), camR = G.camR = new V3(), camFF = G.camFF = new V3();
  const loose = G.props = [];          // loose throwable chunks (slabs, building chunks)
  G.foes = [];                         // enemies and their hit volumes (see ARCHITECTURE.md, Invasion)
  const K = G.K = {}, T = G.T = { mx: 0, mz: 0, up: false, down: false, boost: false };

  /* =================== achievements & scoring =================== */
  G.ACH = [
    { id: 'liftoff', name: 'Liftoff', desc: 'Take to the skies for the first time.' },
    { id: 'sonic', name: 'Sound Barrier', desc: 'Break the sound barrier.' },
    { id: 'mach', name: 'Mach One', desc: 'Fly faster than 1,235 km/h.' },
    { id: 'topple', name: 'Timber', desc: 'Bring down a building.' },
    { id: 'topple10', name: 'Urban Renewal', desc: 'Bring down 10 buildings in total.' },
    { id: 'skyscraper', name: 'Skyline Changer', desc: 'Topple a skyscraper.' },
    { id: 'throwcar', name: 'Car Toss', desc: 'Throw a car.' },
    { id: 'bus', name: 'Next Stop', desc: 'Throw a bus.' },
    { id: 'cars25', name: 'Scrapyard', desc: 'Wreck 25 cars in total.' },
    { id: 'ground', name: 'Bedrock', desc: 'Tear a slab out of the street.' },
    { id: 'slam', name: 'Crater Maker', desc: 'Land a ground slam.' },
    { id: 'combo', name: 'Chain Reaction', desc: 'Reach a x5 combo.' },
    { id: 'race', name: 'Checkered Flag', desc: 'Finish a race.' },
    { id: 'gold', name: 'Gold Rush', desc: 'Win a gold medal in Racing.' },
    { id: 'score', name: 'Wrecking Ball', desc: 'Score 100,000 points in one session.' },
    { id: 'inv_core', name: 'Core Breaker', desc: 'Destroy a rocket core during an invasion.' },
    { id: 'inv_shield', name: 'Shields Down', desc: 'Destroy all five ships and collapse the mothership\u2019s shield.' },
    { id: 'inv_win', name: 'City Defender', desc: 'Win an invasion.' },
    { id: 'inv_clean', name: 'Still Standing', desc: 'Win an invasion without being knocked out.' },
    { id: 'inv_fast', name: 'Swift Response', desc: 'Win an invasion in under 8 minutes.' },
    { id: 'inv_shot', name: 'Interceptor', desc: 'Shoot down 5 strike rockets in one invasion.' },
  ];
  G.unlock = id => {
    if (prof.ach[id]) return;
    prof.ach[id] = Date.now(); SB.saveProfile();
    const a = G.ACH.find(x => x.id === id);
    if (a) SB.UI.toast('Achievement unlocked', a.name, 'trophy');
  };
  const live = G.live = () => st.mode === 'sandbox' || st.mode === 'race' || st.mode === 'invasion';
  // G.muted is set while enemy fire wrecks things: no points, no statistics, no harm to other enemies.
  // During an invasion only invasion.js awards points (it sets G.scoring): breaking the city you defend earns nothing.
  G.muted = G.scoring = false;
  const scores = () => live() && !G.muted && (st.mode !== 'invasion' || G.scoring);
  G.addPts = (n, label) => {
    if (!scores()) return 0;
    const p = Math.round(n * st.mult);
    st.score += p; prof.stats.points += p; prof.xp += p;
    if (label) SB.UI.pop(label, p);
    if (st.score >= 100000) G.unlock('score');
    return p;
  };
  G.comboAdd = k => {
    if (!scores()) return;
    st.combo += k; st.comboT = 3; st.mult = 1 + Math.min(9, Math.floor(st.combo / 40));
    if (st.mult >= 5) G.unlock('combo');
  };
  G.onBlocks = n => { if (!live() || G.muted) return; G.comboAdd(n); G.addPts(n); st.session.blocks += n; prof.stats.blocks += n; };
  G.onTowerDown = (b, n, pos) => {
    au.rumble(clamp(n / 400, .4, 1), pos);
    if (!live()) return;
    if (st.mode === 'invasion') { G.invasion.onTower(b, pos); return; }
    st.session.towers++; prof.stats.towers++;
    G.comboAdd(25);
    G.addPts(250 + Math.min(1500, n * 2), n > 300 ? 'Skyscraper down!' : 'Building down!');
    G.unlock('topple'); if (prof.stats.towers >= 10) G.unlock('topple10'); if (n > 300) G.unlock('skyscraper');
  };
  G.shakeAt = (p, a) => { FX.shake = Math.max(FX.shake, a * clamp(1 - p.distanceTo(hero.pos) / 350, 0, 1)); };
  au.setDistance(p => p ? clamp(1 - p.distanceTo(hero.pos) / 500, .04, 1) : 1);

  /* =================== racing =================== */
  const race = G.race = { rings: [], idx: 0, t: 0, state: 'off', cd: 0, prev: new V3(), medals: [20, 30, 45], N: 0 };
  const ringGeo = new THREE.TorusGeometry(9, .6, 12, 72);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 600, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd25e, transparent: true, opacity: .16, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
  beam.visible = false; scene.add(beam);
  G.buildRace = () => {
  race.rings.forEach(r => scene.remove(r.m)); race.rings = [];
  W.map.raceCourse.forEach(p => {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffd25e, transparent: true, opacity: 1, toneMapped: false }));
    m.position.copy(p); m.visible = false; scene.add(m);
    race.rings.push({ m, c: m.position, n: new V3() });
  });
  race.N = race.rings.length;
  race.rings.forEach((r, i) => {
    const o = race.rings[i + 1] || race.rings[i - 1];
    r.n.copy(o.c).sub(r.c).normalize(); if (!race.rings[i + 1]) r.n.negate();
    r.m.quaternion.setFromUnitVectors(_v.set(0, 0, 1), r.n);
  });
  };
  race.setVisible = v => { race.rings.forEach(r => { r.m.visible = v; }); beam.visible = false; };
  function raceSetup() {
    race.idx = 0; race.t = 0; race.state = 'count'; race.cd = 3.5; race.lastBeep = 4;
    race.setVisible(true);
  }
  function raceUpdate(dt) {
    if (race.state === 'off') return;
    const T = st.time;
    race.rings.forEach((r, i) => {
      r.m.visible = i >= race.idx;
      const cur = i === race.idx;
      r.m.material.opacity = cur ? 1 : i === race.idx + 1 ? .55 : .25;
      r.m.material.color.set(cur ? 0xffd25e : 0x8fd0ff);
      const s = cur ? 1 + Math.sin(T * 5) * .04 : 1; r.m.scale.set(s, s, s);
    });
    const nx = race.rings[race.idx];
    beam.visible = !!nx && race.state === 'run';
    if (nx) beam.position.set(nx.c.x, nx.c.y + 300, nx.c.z);
    if (race.state === 'count') {
      race.cd -= dt;
      const n = Math.ceil(race.cd);
      if (n < race.lastBeep && n >= 0) { race.lastBeep = n; au.beep(n === 0); }
      if (race.cd <= 0) { race.state = 'run'; race.prev.copy(hero.pos); }
      return;
    }
    if (race.state !== 'run') return;
    race.t += dt;
    const r = race.rings[race.idx];
    const s0 = _v.copy(race.prev).sub(r.c).dot(r.n), s1 = _v.copy(hero.pos).sub(r.c).dot(r.n);
    let passed = hero.pos.distanceTo(r.c) < 6;
    if (!passed && (s0 < 0) !== (s1 < 0)) {
      const k = s0 / (s0 - s1);
      _v.lerpVectors(race.prev, hero.pos, k);
      passed = _v.distanceTo(r.c) < 9.6;
    }
    race.prev.copy(hero.pos);
    if (passed) {
      au.ring(); FX.ring(r.c, r.n, 9, 22, .6, .9, 0xffd25e);
      race.idx++;
      if (race.idx >= race.N) raceFinish();
    }
  }
  function raceFinish() {
    race.state = 'done'; beam.visible = false;
    const t = race.t, best = prof.best.race;
    const medal = t <= race.medals[0] ? 'gold' : t <= race.medals[1] ? 'silver' : t <= race.medals[2] ? 'bronze' : null;
    const isBest = !best || t < best;
    if (isBest) prof.best.race = t;
    prof.stats.races++; G.unlock('race'); if (medal === 'gold') G.unlock('gold');
    SB.saveProfile();
    setTimeout(() => { if (st.mode === 'race') { G.release(); SB.UI.results({ time: t, best: prof.best.race, isBest, medal, medals: race.medals }); } }, 900);
  }

  /* =================== modes =================== */
  function resetRun() {
    keepBest(); if (G.invasion) G.invasion.stop();
    st.score = 0; st.combo = 0; st.mult = 1; st.comboT = 0; st.session = newSession();
    hero.vel.set(0, 0, 0); hero.held = null; hero.slam = false; hero.dash = 0;
    G.look(0, -.08); FX.shake = 0;
  }
  function begin() {
    au.init(); st.paused = false;
    A.platform.visible = false;
    SB.UI.enterGame(st.mode);
    if (!G.isTouch()) G.tryLock();
    G.unlock('liftoff');
  }
  G.startSandbox = () => { resetRun(); st.mode = 'sandbox'; race.state = 'off'; race.setVisible(false); hero.pos.copy(W.map.spawn); begin(); };
  G.startRace = () => {
    if (hero.D.flight === false) { // the course hangs in the air
      const n = hero.D.name, i = Math.max(0, A.HEROES.findIndex(h => h.flight !== false)); G.setHero(i, true);
      SB.UI.onHero(i); SB.UI.toast(n + ' cannot fly', 'Racing as ' + A.HEROES[i].name, 'gear');
    }
    resetRun(); st.mode = 'race';
    if (hero.held) { hero.held.state = 'fly'; hero.held = null; }
    hero.pos.copy(W.map.raceStart); raceSetup(); begin();
  };
  // the invasion starts from an undamaged city
  function cityDamaged() {
    if (W.groundDamaged && W.groundDamaged()) return true;
    for (const b of W.blds) if (b.down) return true;
    for (let i = 0, n = W.cellCount(); i < n; i++) if (!W.cAlive[i]) return true;
    return false;
  }
  G.startInvasion = () => {
    if (!G.invasion) return;
    if (G.abilities) G.abilities.clear();
    if (hero.held) { hero.held.state = 'fly'; hero.held = null; }
    resetRun(); race.setVisible(false); race.state = 'off';
    hero.pos.copy(W.map.spawn);
    if (cityDamaged()) G.rebuild();
    hero.pos.copy(W.map.spawn); st.mode = 'invasion';
    G.invasion.start(); begin();
  };
  G.restart = () => { if (st.mode === 'race') G.startRace(); else if (st.mode === 'invasion') G.startInvasion(); else { G.rebuild(); G.startSandbox(); } };
  G.pause = () => {
    if (!live() || st.paused) return;
    st.paused = true; st.pausedAt = performance.now(); G.release(); for (const k in K) K[k] = false;
    keepBest();
    au.wind(0, false); SB.saveProfile(); SB.UI.showPause();
  };
  G.resume = () => { if (!st.paused) return; st.paused = false; SB.UI.hidePause(); if (!G.isTouch()) G.tryLock(); };
  function keepBest() { if (st.mode === 'sandbox' && st.score > prof.best.score) prof.best.score = st.score; }
  G.quitToMenu = () => {
    keepBest(); if (G.invasion) G.invasion.stop(); if (G.abilities) G.abilities.clear();
    st.mode = 'menu'; st.paused = false; race.state = 'off'; race.setVisible(false);
    if (hero.held) { hero.held.state = 'fly'; hero.held = null; }
    G.release(); au.wind(0, false); SB.saveProfile();
    A.platform.visible = true;
    SB.UI.showMenu('home');
  };
  G.rebuild = () => {
    W.clearDynamic(); W.generate(); A.initTraffic(); W.clearGroundDamage && W.clearGroundDamage();
    for (const o of loose) { scene.remove(o.mesh); o.mesh.geometry.dispose(); }
    if (G.abilities) G.abilities.clear();
    loose.length = 0; hero.held = null; FX.clearDecals(); FX.fire.clear(); FX.smoke.clear();
    if (W.cellAt(hero.pos) >= 0 || hero.pos.y < 20) hero.pos.y = Math.max(hero.pos.y, 300);
  };
  G.setView = v => { st.view = v; };

  /* thumbnails for menus (rendered from the live scene) */
  G.capture = (pos, look, fovv, w, h, hideHero) => {
    const old = renderer.getPixelRatio();
    renderer.setPixelRatio(1); renderer.setSize(w, h, false);
    const cam = new THREE.PerspectiveCamera(fovv, w / h, .5, 5200);
    cam.position.copy(pos); cam.lookAt(look);
    SB.Sky.update(pos); SB.updateSun(look);
    const vis = hero.model.root.visible; if (hideHero) hero.model.root.visible = false;
    renderer.render(scene, cam);
    const url = renderer.domElement.toDataURL('image/jpeg', .82);
    hero.model.root.visible = vis;
    renderer.setPixelRatio(old); SB.resize();
    return url;
  };
  G.portrait = i => {
    G.setHero(i, true);
    hero.pos.copy(A.SHOW);
    camera.position.set(A.SHOW.x, A.SHOW.y + .55, A.SHOW.z + 3);
    G.pose(1, 0, true);
    hero.model.root.updateMatrixWorld(true);
    const pv = A.platform.visible; A.platform.visible = false;
    // frame the face: eye height and size come from the rig when it provides them
    // aim at the head bone itself (crests, horns and hair sit above eye height)
    const md = hero.model, k = (md.height || 1.9) / 1.9;
    if (md.head && md.head.getWorldPosition) md.head.getWorldPosition(_v2).y += .1 * k;
    else _v2.set(A.SHOW.x, A.SHOW.y + (md.headY != null ? md.headY : .62), A.SHOW.z);
    const url = G.capture(_v.set(_v2.x + .28 * k, _v2.y + .04 * k, _v2.z + 1.3 * k), _v2, 30, 220, 220, false);
    A.platform.visible = pv;
    return url;
  };
  G.raceShot = () => { race.setVisible(true); race.rings.forEach(r => { r.m.material.opacity = 1; }); const s = W.map.raceStart, f = race.rings[0].c; const u = G.capture(new V3(s.x, s.y + 4, s.z - 105), _v2.copy(f).lerp(race.rings[1].c, .5), 60, 720, 380, true); race.setVisible(false); return u; };

  /* =================== speed lines =================== */
  const fxc = document.getElementById('fx'), fxg = fxc.getContext('2d');
  let fxOn = false;
  function drawSpeedFx() {
    const k = live() && !st.paused && SB.settings.speedFx ? sstep(90, 330, hero.vel.length()) : 0;
    if (k < .02) { if (fxOn) { fxg.clearRect(0, 0, fxc.width, fxc.height); fxOn = false; } return; }
    fxOn = true;
    const w = fxc.width, h = fxc.height, cx = w / 2, cy = h / 2, R = Math.hypot(cx, cy);
    fxg.clearRect(0, 0, w, h);
    fxg.strokeStyle = `rgba(255,255,255,${.25 * k})`; fxg.lineWidth = 1.5; fxg.beginPath();
    for (let i = 0; i < 40 * k; i++) {
      const a = rnd() * 6.28, r0 = R * (.45 + rnd() * .4), r1 = r0 + R * (.15 + rnd() * .3);
      fxg.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); fxg.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    }
    fxg.stroke();
  }

  /* =================== loop =================== */
  let last = performance.now(), saveT = 0, perfT = 0, perfN = 0, perfDone = false;
  G.frame = now => {
    requestAnimationFrame(G.frame);
    let rdt = (now - last) / 1000; last = now;
    const dt = Math.min(rdt, .05);
    st.time += dt;
    const playing = live() && !st.paused;
    if (playing) { // race.state 'count' = controls locked, 'done' = finished (the invasion uses both)
      G.steer(dt); G.camBasis();
      if (race.state === 'count') { hero.vel.set(0, 0, 0); }
      else if (race.state !== 'done') G.heroUpdate(dt);
      else hero.vel.multiplyScalar(Math.exp(-3 * dt));
      G.updateHeld(dt);
      if (G.abilities && race.state !== 'count') G.abilities.update(dt);
      if (st.mode === 'race') raceUpdate(dt);
      if (st.mode === 'invasion') G.invasion.update(dt);
      if (st.comboT > 0) { st.comboT -= dt; if (st.comboT <= 0) { st.combo = 0; st.mult = 1; } }
      prof.stats.flight += dt;
      saveT += dt; if (saveT > 10) { saveT = 0; SB.saveProfile(); }
    }
    if (!st.paused) {
      A.updateNPC(dt, st.time);
      G.updateProps(dt, st.time);
      W.updateGroups(dt);
      W.processDirty(3);
      W.updateDebris(dt);
      FX.fire.update(dt); FX.smoke.update(dt);
      FX.updateRings(dt);
    }
    FX.flash.intensity *= Math.exp(-7 * dt);
    A.writeInstances();
    if (st.mode === 'menu') { G.showCamera(dt, st.time); G.pose(dt, st.time, true); FX.cone.visible = false; }
    else { G.pose(dt, st.time, false); if (!(st.mode === 'invasion' && G.invasion.camera(st.paused ? 0 : dt))) G.playCamera(dt); }
    if (st.mode === 'invasion') G.invasion.overlay();
    W.flush();
    au.wind(hero.vel.length(), playing);
    SB.UI.tick(dt);
    drawSpeedFx();
    renderer.render(scene, camera);
    // if the machine is struggling, step quality down once
    if (playing && !perfDone && !document.hidden && rdt < .25) {
      perfT += rdt; perfN++;
      if (perfT > 6) {
        perfDone = true;
        if (perfT / perfN > 1 / 28 && SB.settings.quality !== 'low') {
          SB.settings.quality = SB.settings.quality === 'high' ? 'medium' : 'low';
          SB.saveSettings(); SB.applySettings();
          SB.UI.toast('Graphics lowered', 'Change it any time in Settings', 'gear');
        }
      }
    }
  };
})();

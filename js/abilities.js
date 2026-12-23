/* Skybreaker — abilities: hero-specific specials (keys G / V / T), conjured weapons, carried gear.
   Every hero keeps the base kit in hero.js (punch, grab, smash, slam, dodge, flight); this file only adds to it.
   Each entry of SETS[heroId] is up to three slots: {name, icon, cd (s), use() → false if it could not start}.
   Longer effects live in `live` as {update(dt, t) → true when finished, end()}. */
(() => {
  const SB = window.SB, U = SB.U, W = SB.W, A = SB.A, FX = SB.FX, au = SB.audio, G = SB.G;
  const { V3, Qt, rnd, clamp, lerp, sstep, UP } = U;
  const scene = SB.scene, hero = G.hero, camF = G.camF, camR = G.camR, KIT = A._kit;
  const PI = Math.PI, TAU = PI * 2;
  const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _q = new Qt(), _q2 = new Qt(), Z = new V3(0, 0, 1);
  const effects = [];
  const shake = k => { FX.shake = Math.max(FX.shake, k * SB.settings.shake); };
  const ground = (x, z) => W.groundHeightAt ? Math.max(-3, W.groundHeightAt(x, z)) : 0;
  const each = f => { A.cars.forEach(f); A.people.forEach(f); G.props.forEach(f); G.foes.forEach(f); };
  // enemies can be ships: measure from their surface, and let effects that touch them every frame land only every `s` seconds
  const gap = (q, l) => q.big ? Math.max(0, l - q.r) : l;
  const rest = (q, s) => { if (q.type !== 'foe') return false; const o = q.owner || q; if (G.st.time < (o.nextTick || 0)) return true; o.nextTick = G.st.time + s; return false; };
  const spark = (p, n, sp, c, size = .6, life = .5) => { for (let i = 0; i < n; i++) FX.fire.emit(p.x, p.y, p.z, (rnd() - .5) * sp, (rnd() - .5) * sp, (rnd() - .5) * sp, c[0], c[1], c[2], size * (.6 + rnd() * .8), life * (.6 + rnd() * .8), -.4, 1.5, 0, .9); };
  const rgb = () => hero.D.trail;
  const palm = (side, out) => G.handPos(side, out) || out.copy(hero.pos);
  // one hit: carve buildings, fling whatever is loose
  function blast(p, R, dir, spd, push, chain) {
    const n = W.destroySphere(p, R, dir || null, spd || 40);
    if (push) G.impulse(p, R * 2 + 3, push, !!chain);
    if (p.y < 12 && W.hitFurniture) W.hitFurniture(p, R + 1.5, dir ? dir.x * 30 : 0, dir ? dir.z * 30 : 0);
    return n;
  }

  // extra weight against enemies only: one blow of `v` to each enemy touching the sphere (a ship counts once)
  const bashed = new Set();
  function bash(p, R, d, v) {
    if (!G.foes.length) return; bashed.clear(); const l = d.length() || 1;
    for (const q of G.foes) { const w = q.owner || q; if (q.state === 'held' || bashed.has(w) || q.pos.distanceTo(p) > q.r + R) continue; bashed.add(w); G.hitPoint.copy(p); G.launch(q, d.x / l * v, d.y / l * v, d.z / l * v); }
  }

  /* =================== materials and meshes =================== */
  // hard light: bright fresnel edges over a translucent body
  function lightMat(hex, k = 1) {
    return new THREE.ShaderMaterial({
      uniforms: { uC: { value: new THREE.Color(hex) }, uA: { value: k } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main() { vec4 p = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
      fragmentShader: 'uniform vec3 uC; uniform float uA; varying vec3 vN; varying vec3 vV; void main() { float f = 1. - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(mix(uC, vec3(1.), f * f * .7), uA * (.38 + .9 * f * f)); }',
    });
  }
  const glowMat = (hex, o = 1) => new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
  const free = m => { if (m.parent) m.parent.remove(m); m.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); };
  const slab = (pts, depth, bev) => { const g = KIT.extrude(pts, depth, bev); g.translate(0, 0, -depth / 2); return g; };
  const group = (mat, ...geos) => { const g = new THREE.Group(); geos.forEach(x => g.add(new THREE.Mesh(x, mat))); return g; };
  const at = (g, x, y, z) => { g.translate(x, y, z); return g; };
  // solid cel-shaded prop with an ink shell, matching the hero models. parts: [[geometry, '#colour'], ...]
  const RAMP = (() => { const t = new THREE.DataTexture(new Uint8Array([70, 70, 150, 255]), 4, 1, THREE.LuminanceFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
  function solid(parts) {
    const geo = U.merge(parts.map(([g, c]) => [g.index ? g.toNonIndexed() : g, c, null]));
    const g = new THREE.Group(), m = new THREE.Mesh(geo, new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: RAMP })); m.castShadow = true;
    g.add(m, new THREE.Mesh(geo, KIT.inkMaterial(false))); return g;
  }

  /* ---- Prism's constructs: +Y runs from the grip to the business end, about one unit long ---- */
  const FORMS = [
    { id: 'hammer', name: 'Light Hammer', icon: 'fist', cd: 1.6, build: m => group(m, new THREE.CylinderGeometry(.025, .032, .85, 8).translate(0, .42, 0), slab([[-.3, -.15], [-.24, -.19], [.24, -.19], [.3, -.15], [.3, .15], [.24, .19], [-.24, .19], [-.3, .15]], .3, .02).translate(0, .92, 0), at(new THREE.TorusGeometry(.2, .018, 6, 6), 0, .92, .19), at(new THREE.OctahedronGeometry(.06), 0, -.04, 0)) },
    { id: 'blade', name: 'Light Blade', icon: 'spin', cd: 1.1, build: m => group(m, new THREE.CylinderGeometry(.02, .024, .22, 8).translate(0, .06, 0), slab([[-.17, .16], [0, .2], [.17, .16], [.06, .23], [-.06, .23]], .05, .008), slab([[-.055, .22], [.055, .22], [.075, .85], [0, 1.12], [-.045, .85]], .012, .008), at(new THREE.OctahedronGeometry(.04), 0, -.07, 0)) },
    { id: 'lance', name: 'Light Lance', icon: 'beam', cd: 1.3, build: m => group(m, new THREE.CylinderGeometry(.014, .02, .9, 8).translate(0, .4, 0), new THREE.ConeGeometry(.075, .36, 6).translate(0, 1.0, 0), new THREE.ConeGeometry(.12, .12, 6, 1, true).translate(0, .78, 0), slab([[0, .02], [.1, -.1], [0, .2], [-.1, -.1]], .01, .004)) },
    { id: 'shards', name: 'Shard Storm', icon: 'burst', cd: 2.4, build: m => { const g = new THREE.Group(); for (let i = 0; i < 5; i++) { const a = i / 5 * TAU, s = new THREE.Mesh(new THREE.OctahedronGeometry(.07), m); s.scale.y = 2.6; s.position.set(Math.cos(a) * .22, .3 + (i % 2) * .1, Math.sin(a) * .22); g.add(s); } return g; } },
  ];
  let form = 0;

  /* ---- Grimhorn's axe, "Hornsplitter": forged crescent and a back spike lashed to a bone haft ---- */
  function buildAxe() {
    const wrap = []; for (let i = 0; i < 5; i++) wrap.push([new THREE.TorusGeometry(.043, .012, 5, 10).rotateX(PI / 2).translate(0, -.32 + i * .1, 0), '#5a2f1c']);
    const crescent = slab([[.03, -.16], [.2, -.2], [.42, -.42], [.52, -.2], [.55, 0], [.52, .2], [.42, .42], [.2, .2], [.03, .16]], .05, .014).translate(0, .82, 0);
    const edge = slab([[.41, -.44], [.53, -.2], [.56, 0], [.53, .2], [.41, .44], [.6, .22], [.64, 0], [.6, -.22]], .012, .006).translate(0, .82, 0);
    return solid([[new THREE.CylinderGeometry(.034, .042, 1.75, 9).translate(0, .15, 0), '#c9bfa8'], ...wrap, [crescent, '#4a4f57'], [edge, '#d6dbe2'],
      [new THREE.BoxGeometry(.13, .34, .13).translate(0, .82, 0), '#8a6a34'], [new THREE.ConeGeometry(.07, .42, 6).rotateZ(PI / 2).translate(-.26, .82, 0), '#d9d0bd'],
      [new THREE.ConeGeometry(.05, .2, 6).translate(0, 1.12, 0), '#d9d0bd'], [new THREE.SphereGeometry(.065, 8, 6).translate(0, -.74, 0), '#8a6a34'], [new THREE.TorusGeometry(.075, .02, 5, 6).rotateY(PI / 2).translate(.22, .82, .04), '#1f706b']]);
  }
  /* ---- Warden's tower shield ---- */
  function buildShield() {
    const o = [[-.5, .62], [-.3, .74], [.3, .74], [.5, .62], [.46, -.3], [0, -.8], [-.46, -.3]], sc = k => o.map(p => [p[0] * k, p[1] * k]);
    return solid([[slab(o, .08, .02), '#8c5f33'], [slab(sc(.86), .12, .01), '#1f4a3a'],
      [slab([[-.2, .4], [-.09, .4], [-.09, .28], [.09, .28], [.09, .4], [.2, .4], [.2, -.2], [0, -.42], [-.2, -.2]], .17, .012), '#d9a95e'], [new THREE.CylinderGeometry(.09, .12, .22, 6).rotateX(PI / 2), '#573a20']]);
  }

  /* =================== carried gear =================== */
  const gear = { obj: null, back: null, mat: null, kind: '', md: null };
  function setForm() {
    if (gear.kind !== 'form' || !gear.md) return;
    if (gear.obj) free(gear.obj);
    gear.mat = lightMat('#38e8ff'); gear.obj = FORMS[form].build(gear.mat); gear.obj.scale.setScalar(1.25); gear.obj.rotation.x = 1.15;
    gear.md.handR.add(gear.obj);
  }
  function equip(md, D) {
    clear(true); // the old model (with its gear) has already been disposed
    Object.assign(gear, { obj: null, back: null, mat: null, kind: '', md });
    const S = md.height / 2.05;
    if (D.weapon === 'axe') {
      gear.kind = 'axe'; gear.obj = buildAxe(); gear.obj.scale.setScalar(1.15 * S); gear.obj.rotation.set(.95, 0, 0); md.handR.add(gear.obj);
      gear.back = buildAxe(); gear.back.scale.setScalar(1.05 * S); gear.back.position.set(0, .05 * S, -.52 * S); gear.back.rotation.z = .7; gear.back.visible = false; md.chest.add(gear.back);
    } else if (D.id === 'prism') { gear.kind = 'form'; setForm(); }
    for (const k in cds) delete cds[k];
  }
  function updateGear(t) {
    if (!gear.obj) return;
    if (gear.kind === 'axe') { gear.obj.visible = hero.armed && !hero.held; gear.back.visible = hero.armed && !!hero.held; }
    else { gear.obj.visible = !hero.held && !hero.conjuring; gear.mat.uniforms.uA.value = .8 + Math.sin(t * 5) * .15; if (FORMS[form].id === 'shards') gear.obj.rotateY(.04); }
  }

  /* =================== effect helpers =================== */
  function run(e) { e.t = 0; effects.push(e); return e; }
  function clear(quiet) { for (const e of effects) if (e.end) e.end(quiet); effects.length = 0; hero.buff = 1; hero.spinT = 0; hero.conjuring = false; hero.armed = true; if (!quiet) updateGear(0); }
  const aimDir = (from, out) => { G.aimPoint(out); out.sub(from); const l = out.length(); return l > 3 ? out.multiplyScalar(1 / l) : out.copy(camF); };
  // straight-flying projectile. o: {mesh, pos, dir, speed, range, step(p, dist), hit(p), radius, pierce}
  function shoot(o) {
    scene.add(o.mesh); const p = o.pos.clone(), d = o.dir.clone(), struck = new Set(); let dist = 0;
    return run({
      update(dt) {
        const L = o.speed * dt, n = Math.max(1, Math.ceil(L / 3));
        for (let i = 0; i < n; i++) {
          p.addScaledVector(d, L / n); dist += L / n;
          const floor = p.y < ground(p.x, p.z) + .4, wall = W.cellAt(p) >= 0; let body = false;
          each(q => {
            if (q.state === 'held' || q.pos.distanceTo(p) >= (q.r || 1) + (o.radius || 1)) return; body = true;
            const w = q.owner || q; if (q.type === 'foe' && o.push && !struck.has(w)) { struck.add(w); G.hitPoint.copy(p); G.launch(q, d.x * o.push, d.y * o.push + 4, d.z * o.push); }
          });
          if (o.pierce && (wall || body)) o.step(p, d);
          if (floor || (!o.pierce && (wall || body)) || dist > o.range) { if (floor || wall || body || o.pierce) o.hit(p, d); return true; }
        }
        o.mesh.position.copy(p); if (o.anim) o.anim(o.mesh, dt, p); return false;
      }, end() { free(o.mesh); },
    });
  }

  /* =================== Warden =================== */
  function shieldThrow() {
    G.cast('hurl', () => {
      const m = buildShield(), p = palm(-1, new V3()), d = aimDir(p, new V3()), tgt = new V3(), done = new Set(); let hops = 5, back = false;
      m.scale.setScalar(1.7); scene.add(m); au.whoosh();
      const pick = () => { // nearest thing in reach that has not been struck yet
        let best = null, bd = 45; each(q => { if (q.state === 'held' || done.has(q)) return; if (q.owner && done.has(q.owner)) return; const l = gap(q, q.pos.distanceTo(p)); if (l < bd) { bd = l; best = q; } });
        if (best) d.copy(best.pos).sub(p).normalize(); return best; // a ship counts as one target
      };
      run({
        update(dt, t) {
          m.rotateZ(dt * 22);
          const v = back ? 150 : 125, n = Math.max(1, Math.ceil(v * dt / 2));
          for (let i = 0; i < n; i++) {
            if (back) { d.copy(hero.pos).sub(p); if (d.length() < 3) { au.ring(); FX.ring(hero.pos, camF, .4, 3, .25, .7, hero.accHex); return true; } d.normalize(); }
            p.addScaledVector(d, v * dt / n);
            if (back) continue;
            let hit = blast(p, 2.2, d, 90, 0) > 0;
            each(q => { if (done.has(q) || (q.owner && done.has(q.owner)) || q.state === 'held' || q.pos.distanceTo(p) > (q.r || 1) + 1.8) return; done.add(q); if (q.owner) done.add(q.owner); hit = true; G.hitPoint.copy(p); const s = q.big ? 150 : q.type === 'person' ? 14 : 46 / Math.sqrt(q.mass || 1) + 12; G.launch(q, d.x * s, 9, d.z * s); if (q.type === 'car') G.explodeCar(q, .1); });
            const g = ground(p.x, p.z) + .6; if (p.y < g) { p.y = g; d.y = Math.abs(d.y) * .4; }
            if (hit) { hops--; shake(.3); au.crunch(.7, p); FX.ring(p, d, .3, 5, .25, .8, 0xffd9a0); if (hops <= 0 || !pick()) back = true; }
          }
          if (t > 1.5) back = true;
          tgt.copy(d); m.position.copy(p); FX.fire.emit(p.x, p.y, p.z, 0, 0, 0, 1, .75, .4, .7, .25, -1, 0, 0, .6);
          return t > 8;
        }, end() { free(m); },
      });
    });
  }
  function faultLine() {
    G.cast('over', () => {
      const p = new V3(hero.pos.x, 0, hero.pos.z), f = new V3(camF.x, 0, camF.z).normalize(), s = new V3(f.z, 0, -f.x); let next = 0, d = 4;
      shake(1); au.boom(1, hero.pos);
      run({ update(dt, t) {
        while (t >= next) {
          const j = (rnd() - .5) * 5; _a.copy(p).addScaledVector(f, d).addScaledVector(s, j); _a.y = ground(_a.x, _a.z) + 1.2;
          const w = 1 - d / 150; W.destroySphere(_b.copy(_a).setY(_a.y + 2), 3 + 3 * w, f, 50); G.impulse(_a, 9, 30, true);
          if (W.crater) W.crater(_a.x, _a.z, 2.6 + 1.6 * w, 1 + w, { scorch: .1 }); else FX.crater(_a.x, _a.z, 3);
          if (W.hitFurniture) W.hitFurniture(_a, 6, f.x * 20, f.z * 20);
          for (let i = 0; i < 4; i++) { const v = 10 + rnd() * 14; W.spawnDebris(_a.x + (rnd() - .5) * 5, .6, _a.z + (rnd() - .5) * 5, (rnd() - .5) * 8, v, (rnd() - .5) * 8, .42, .4, .37, .8 + rnd() * 1.1, false, W.K_CON || 0); FX.puff(_a.x, 1.5, _a.z, 1.2); }
          shake(.5 * w + .1); if (Math.round(d / 7) % 3 === 0) au.rumble(.4, _a); d += 7; next += .045;
          if (d > 145) return true;
        } return false;
      } });
    }, { wind: .22, hold: .3 });
  }
  function bastion() {
    G.cast('spread', () => {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), lightMat('#ffb765', .5)); scene.add(m); hero.buff = 1.7; let pulse = 0; au.boom(.6); shake(.4);
      run({ dur: 7, slot: 2, update(dt, t) {
        const R = 3.4 * Math.min(1, t * 5); m.scale.setScalar(R * (1 + .02 * Math.sin(t * 12))); m.rotation.y += dt * .8; m.position.copy(hero.pos); m.material.uniforms.uA.value = .5 * sstep(7, 6.2, t);
        each(q => { if (q.state === 'held') return; const l = q.pos.distanceTo(hero.pos); if (l < R + 3 + (q.r || 0) && !rest(q, .4)) { _a.copy(q.pos).sub(hero.pos).normalize(); const s = 24 / Math.sqrt(q.mass || 1) + 12; G.launch(q, _a.x * s, 9, _a.z * s); FX.ring(q.pos, _a, .3, 3, .25, .6, hero.accHex); } });
        pulse += dt; if (pulse > 1) { pulse = 0; FX.ring(hero.pos, UP, 2, 12, .6, .5, hero.accHex); G.impulse(hero.pos, 12, 14, false); }
        return t > 7;
      }, end() { free(m); hero.buff = 1; } });
    });
  }

  /* =================== Prism: weapons shaped from light =================== */
  function conjure(size) { const m = lightMat('#38e8ff', 1), g = FORMS[form].build(m); g.scale.setScalar(size); scene.add(g); hero.conjuring = true; spark(palm(-1, _a), 20, 14, rgb()); au.ring(); return g; }
  const FORM_USE = {
    hammer() { // a house-sized hammer swings over her head and lands ahead of her
      G.cast('over', null, { wind: .34, hold: .3 });
      const L = 17, g = conjure(L), f = new V3(camF.x, 0, camF.z).normalize(), r = new V3(-f.z, 0, f.x), T0 = .36; let hit = false;
      run({ update(dt, t) {
        const k = t < T0 ? lerp(-1.1, -.55, sstep(0, T0, t)) : lerp(-.55, 1.62, Math.min(1, ((t - T0) / .14) ** 2)), low = clamp(Math.asin(clamp((hero.pos.y - ground(hero.pos.x, hero.pos.z) - 2) / L, 0, 1)), 0, 1);
        const a = Math.min(k, PI / 2 + low); _a.copy(UP).applyAxisAngle(r, -a);
        g.position.copy(hero.pos).addScaledVector(f, .8); g.quaternion.setFromUnitVectors(UP, _a); g.scale.setScalar(L * Math.min(1, .2 + t * 5));
        if (!hit && t > T0 + .14) {
          hit = true; _b.copy(hero.pos).addScaledVector(_a, L * .92); const low2 = _b.y - ground(_b.x, _b.z) < 6;
          blast(_b, 7, f, 90, 48, true); bash(_b, 9, _a, 170); if (low2) G.shockwave(_b, 26); else { FX.ring(_b, UP, 1, 20, .6, .9, 0x38e8ff); au.boom(1, _b); } spark(_b, 60, 60, rgb(), 1.2, .8); shake(1.3);
        }
        g.children[0].material.uniforms.uA.value = t > T0 + .35 ? 1 - (t - T0 - .35) / .25 : 1; return t > T0 + .6;
      }, end() { free(g); hero.conjuring = false; } });
    },
    blade() { // one wide sweep that slices everything on a level plane
      G.cast('hurl', null, { wind: .14, hold: .22 });
      const L = 21, g = conjure(L), f = new V3(camF.x, clamp(camF.y, -.35, .6), camF.z).normalize(), s = new V3().crossVectors(UP, f).normalize(), n = new V3().crossVectors(f, s).normalize(); let prev = -1.35; const struck = new Set();
      run({ update(dt, t) {
        const k = lerp(-1.35, 1.35, sstep(.12, .38, t)); g.position.copy(hero.pos); _a.copy(f).applyAxisAngle(n, k);
        g.quaternion.setFromUnitVectors(UP, _a); _q.setFromAxisAngle(UP, 0); g.scale.setScalar(L * Math.min(1, .15 + t * 8));
        for (let q = prev + .16; q <= k + 1e-3; q += .16) { // sample the arc so fast swings leave no gaps
          prev = q; _b.copy(f).applyAxisAngle(n, q);
          for (let l = 5; l <= L * 1.08; l += 4) { _c.copy(hero.pos).addScaledVector(_b, l); W.destroySphere(_c, .9, _b, 55); if (rnd() < .5) FX.fire.emit(_c.x, _c.y, _c.z, 0, 0, 0, .35, .95, 1, 1.4, .3, -3, 0, 0, .7); }
          each(o => { if (struck.has(o) || o.state === 'held') return; _d.copy(o.pos).sub(hero.pos); const h = Math.abs(_d.dot(n)), l = _d.length(); if (h > (o.r || 1) + 1.5 || gap(o, l) > L * 1.1 || (o.big ? _d.dot(_b) < Math.sqrt(Math.max(0, l * l - o.r * o.r)) * .96 : _d.dot(_b) < l * .96)) return; if (o.owner) { if (struck.has(o.owner)) return; struck.add(o.owner); } struck.add(o); const v = o.big ? 120 : 34 / Math.sqrt(o.mass || 1) + 8; G.launch(o, _b.x * v, 12, _b.z * v); if (o.type === 'car') G.explodeCar(o, .25); });
        }
        if (t > .12 && t - dt <= .12) { au.whoosh(); shake(.4); }
        g.children[0].material.uniforms.uA.value = t > .42 ? 1 - (t - .42) / .2 : 1; return t > .62;
      }, end() { free(g); hero.conjuring = false; } });
    },
    lance() { // thrown spear: punches a clean tunnel, bursts at the end of its flight
      G.cast('hurl', () => {
        const g = conjure(9), p = palm(-1, new V3()), d = aimDir(p, new V3()); g.position.copy(p); g.quaternion.setFromUnitVectors(UP, d); au.sonic(); shake(.4); hero.vel.addScaledVector(d, -8);
        FX.ring(p, d, .5, 7, .35, .8, 0x38e8ff);
        const e = shoot({ mesh: g, pos: p, dir: d, speed: 330, range: 330, radius: 2.5, pierce: true, push: 130,
          step(q) { blast(q, 2.6, d, 110, 22, true); }, hit(q) { blast(q, 6, d, 80, 45, true); FX.ring(q, d, 1, 18, .5, .9, 0x38e8ff); spark(q, 50, 55, rgb(), 1.2, .7); au.boom(.9, q); shake(.7); },
          anim(m, dt, q) { m.rotateY(dt * 14); for (let i = 0; i < 3; i++) FX.fire.emit(q.x - d.x * i * 2, q.y - d.y * i * 2, q.z - d.z * i * 2, 0, 0, 0, .35, .95, 1, 1.1, .35, -2, 0, 0, .7); } });
        const end = e.end; e.end = () => { end(); hero.conjuring = false; };
      });
    },
    shards() { // a dozen homing splinters
      G.cast('raise', () => {
        const seen = []; each(o => { if (o.state !== 'held' && !o.burnt && !o.immune) { _a.copy(o.pos).sub(hero.pos); const l = _a.length(); if (gap(o, l) < 130 && _a.dot(camF) > l * .5) seen.push([gap(o, l) - (o.type === 'foe' ? 90 : o.type === 'car' ? 40 : 0), o]); } }); seen.sort((a, b) => a[0] - b[0]);
        const aim = G.aimPoint(new V3()).clone();
        for (let i = 0; i < 12; i++) {
          const m = new THREE.Mesh(new THREE.OctahedronGeometry(.4), lightMat('#38e8ff')); m.scale.y = 3.4; scene.add(m);
          const a = i / 12 * TAU, tgt = seen.length ? seen[i % seen.length][1] : null, p = hero.pos.clone(), v = new V3().copy(camR).multiplyScalar(Math.cos(a)).addScaledVector(UP, Math.sin(a) + .5).multiplyScalar(26), jit = new V3((rnd() - .5) * 12, (rnd() - .5) * 12, (rnd() - .5) * 12), wait = .25 + i * .05;
          run({ update(dt, t) {
            if (t < wait) v.multiplyScalar(Math.exp(-3 * dt)); else { if (tgt) _a.copy(tgt.pos); else _a.copy(aim).add(jit); _a.sub(p).normalize().multiplyScalar(125); v.lerp(_a, 1 - Math.exp(-7 * dt)); }
            const n = Math.max(1, Math.ceil(v.length() * dt / 2)); let hit = false;
            for (let k = 0; k < n && !hit; k++) { p.addScaledVector(v, dt / n); hit = p.y < ground(p.x, p.z) + .3 || W.cellAt(p) >= 0 || !!(G.foes.length && G.foeAt(p, .6)) || (tgt && p.distanceTo(tgt.pos) < (tgt.r || 1) + 1); }
            m.position.copy(p); m.quaternion.setFromUnitVectors(UP, _b.copy(v).normalize()); FX.fire.emit(p.x, p.y, p.z, 0, 0, 0, .35, .95, 1, .6, .3, -1, 0, 0, .7);
            if (hit) { blast(p, 2, _b, 60, 24, true); FX.ring(p, _b, .3, 4, .25, .8, 0x38e8ff); spark(p, 10, 26, rgb(), .8); au.crunch(.4, p); shake(.18); return true; } return t > 4;
          }, end() { free(m); } });
        } au.ring();
      }, { wind: .2, hold: .35 });
    },
  };
  function cycleForm() { form = (form + 1) % FORMS.length; setForm(); spark(palm(-1, _a), 24, 12, rgb(), .5); FX.ring(_a, camF, .2, 1.8, .3, .9, hero.accHex); au.ring(); SB.UI.toast(FORMS[form].name, 'Press G to strike', 'bolt'); }
  function dome() {
    G.cast('spread', () => {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), lightMat('#38e8ff', .45)), wire = new THREE.LineSegments(new THREE.WireframeGeometry(m.geometry), new THREE.LineBasicMaterial({ color: 0x9ff4ff, transparent: true, opacity: .6 })); m.add(wire); scene.add(m); au.ring();
      run({ dur: 6, slot: 2, update(dt, t) {
        const out = t > 5.6, R = out ? 9 + (t - 5.6) * 55 : 9 * sstep(0, .25, t) + .1; m.position.copy(hero.pos); m.scale.setScalar(R); m.rotation.y += dt * .4; const f = out ? 1 - (t - 5.6) / .4 : 1; m.material.uniforms.uA.value = .45 * f; wire.material.opacity = .6 * f;
        each(q => { if (q.state === 'held') return; _a.copy(q.pos).sub(hero.pos); const l = _a.length(); if (l > R + (q.r || 0) || rest(q, out ? .5 : .35)) return; _a.multiplyScalar(1 / (l || 1)); const s = (out ? 60 : 20) / Math.sqrt(q.mass || 1) + 10; G.launch(q, _a.x * s, 10, _a.z * s); FX.ring(q.pos, _a, .3, 3.5, .3, .8, 0x38e8ff); });
        if (out && t - dt <= 5.6) { au.boom(.8); shake(.6); FX.ring(hero.pos, UP, 9, 34, .5, .9, 0x38e8ff); W.destroySphere(hero.pos, 9, null, 30); }
        return t > 6;
      }, end() { free(m); } });
    });
  }

  /* =================== Torrak: plasma and gravity =================== */
  const orb = (r, c, c2) => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.SphereGeometry(r * .6, 16, 12), glowMat(c2)), new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), lightMat(c, .9))); return g; };
  function mortar() {
    G.cast('over', () => {
      const m = orb(1.3, '#ffb02e', '#fff0c0'), p = palm(-1, new V3()).add(new V3(0, 1, 0)), v = G.ballistic(p, G.aimPoint(new V3()), 105, new V3()); scene.add(m); au.whoosh(); shake(.3);
      run({ update(dt, t) {
        const n = Math.max(1, Math.ceil(v.length() * dt / 2)); let hit = false;
        for (let i = 0; i < n && !hit; i++) { v.y -= SB.C.GRAV * dt / n; p.addScaledVector(v, dt / n); hit = p.y < ground(p.x, p.z) + .5 || W.cellAt(p) >= 0 || !!(G.foes.length && G.foeAt(p, 1.3)); }
        m.position.copy(p); m.rotation.x += dt * 9; for (let i = 0; i < 2; i++) FX.fire.emit(p.x, p.y, p.z, (rnd() - .5) * 5, (rnd() - .5) * 5, (rnd() - .5) * 5, 1, .6, .15, 2, .5, -2, 0, 0, .8);
        if (hit) { // burst, then six bomblets
          FX.boom(p, 2.2); blast(p, 9, null, 60, 60, true); bash(p, 6, v, 200); if (p.y < 6 && W.crater) W.crater(p.x, p.z, 6, 2.4, { scorch: .7 }); FX.ring(p, UP, 1, 30, .7, .9, 0xffb02e); au.boom(1.3, p); shake(1.2);
          for (let k = 0; k < 6; k++) { const a = k / 6 * TAU + rnd() * .5, q = p.clone().add(new V3(Math.cos(a) * 13, 0, Math.sin(a) * 13)); run({ update: (d, s) => { if (s < .18 + k * .08) return false; q.y = Math.max(p.y - 2, ground(q.x, q.z) + 1); FX.boom(q, .9); blast(q, 4, null, 50, 26, true); au.boom(.5, q); return true; } }); }
          return true;
        } return t > 10;
      }, end() { free(m); } });
    }, { wind: .28 });
  }
  function gravityWell() {
    G.cast('thrust', () => {
      const c = G.aimPoint(new V3()); _a.copy(c).sub(hero.pos); if (_a.length() > 90) c.copy(hero.pos).addScaledVector(_a.normalize(), 90); c.y = Math.max(c.y + (c.y > ground(c.x, c.z) + 30 && W.cellAt(c) < 0 ? 0 : 7), ground(c.x, c.z) + 9);
      const m = new THREE.Group(), core = new THREE.Mesh(new THREE.SphereGeometry(1.6, 24, 16), new THREE.MeshBasicMaterial({ color: 0x050208 })); m.add(core);
      for (let i = 0; i < 3; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(2.6 + i * .9, .12, 6, 48), glowMat(i % 2 ? 0xffe2a0 : 0xffb02e, .9)); r.rotation.set(rnd() * 3, rnd() * 3, 0); m.add(r); } m.position.copy(c); scene.add(m); au.rumble(.8, c); let chew = 0;
      run({ dur: 3.4, slot: 1, update(dt, t) {
        m.children.forEach((r, i) => { if (i) { r.rotation.x += dt * (3 + i); r.rotation.y += dt * (4 - i); } }); m.scale.setScalar(sstep(0, .4, t) * (1 + .08 * Math.sin(t * 20)));
        each(q => { if (q.state === 'held') return; _a.copy(c).sub(q.pos); const l = _a.length(); if (l > 42) return; if (q.big) { if (gap(q, l) < 16 && !rest(q, .3)) { G.hitPoint.copy(c); G.launch(q, _a.x / l * 45, 0, _a.z / l * 45); } return; }
          if (q.state !== 'fly') G.launch(q, 0, 7, 0);
          _a.multiplyScalar(1 / (l || 1)); const pull = 95 * dt * (l > 5 ? 1 : .2); q.vel.addScaledVector(_a, pull); q.vel.y += SB.C.GRAV * dt; _b.crossVectors(_a, UP); q.vel.addScaledVector(_b, 26 * dt); q.vel.multiplyScalar(Math.exp(-(l < 9 ? 3 : .8) * dt)); });
        chew += dt; if (chew > .3) { chew = 0; const a = rnd() * TAU; _b.set(c.x + Math.cos(a) * 9, c.y + (rnd() - .5) * 10, c.z + Math.sin(a) * 9); W.destroySphere(_b, 2.5, _a.copy(c).sub(_b), 40); if (W.pushDebris) W.pushDebris(c, 20, -20); }
        for (let i = 0; i < 4; i++) { const a = rnd() * TAU, R = 8 + rnd() * 10; _b.set(Math.cos(a) * R, (rnd() - .5) * 10, Math.sin(a) * R); FX.fire.emit(c.x + _b.x, c.y + _b.y, c.z + _b.z, -_b.x * 2, -_b.y * 2, -_b.z * 2, 1, .65, .2, .8, .5, -1, 0, 0, .8); }
        shake(.15);
        if (t > 3.4) { G.impulse(c, 48, 110, true); bash(c, 22, UP, 260); blast(c, 10, null, 80, 0); FX.boom(c, 2); FX.ring(c, UP, 2, 50, .8, 1, 0xffb02e); FX.ring(c, camF, 2, 36, .6, .9, 0xffe2a0); au.boom(1.4, c); shake(1.4); return true; } return false;
      }, end() { free(m); } });
    });
  }
  function meteorCharge() {
    if (hero.held) return false;
    const d = camF.clone(), sh = orb(2.4, '#ffb02e', '#ff8a1e'); sh.children[0].material.opacity = .25; scene.add(sh); hero.act = null; hero.mode = 'air'; hero.falling = false; hero.slam = false; au.sonic(); FX.ring(hero.pos, d, 1, 16, .5, .9, 0xffb02e); let boom = 0;
    run({ dur: 1.1, slot: 2, update(dt, t) {
      hero.dash = .1; hero.mode = 'air'; d.lerp(camF, 1 - Math.exp(-5 * dt)).normalize(); hero.vel.copy(d).multiplyScalar(230); sh.position.copy(hero.pos); sh.rotation.x += dt * 12;
      for (let i = 0; i < 5; i++) FX.fire.emit(hero.pos.x + (rnd() - .5) * 3, hero.pos.y + (rnd() - .5) * 3, hero.pos.z + (rnd() - .5) * 3, -d.x * 20, -d.y * 20, -d.z * 20, 1, .5 + rnd() * .3, .12, 2.6, .5, -2, 0, 0, .85);
      _a.copy(hero.pos).addScaledVector(d, 5); const n = blast(_a, 4.5, d, 120, 30, true); boom -= dt; if ((n || _a.y < 5) && boom <= 0) { boom = .14; FX.boom(_a, 1.2); au.boom(.6, _a); shake(.6); }
      return t > 1.1;
    }, end(quiet) { free(sh); if (!quiet) hero.vel.multiplyScalar(.45); } });
  }

  /* =================== Malgrim: ruin =================== */
  function ruinBeam() {
    const D = 2.2; G.cast('thrust', null, { wind: .3, hold: D - .2, track: true });
    const g = new THREE.Group(), cyl = r => new THREE.CylinderGeometry(r, r, 1, 14, 1, true).translate(0, .5, 0); g.add(new THREE.Mesh(cyl(.35), glowMat(0xffffff, .95)), new THREE.Mesh(cyl(.8), glowMat(0xff2a3c, .55)), new THREE.Mesh(cyl(1.5), glowMat(0x8a0a1c, .35))); g.visible = false; scene.add(g);
    const fl = orb(1.1, '#ff2a3c', '#ffd0d4'); scene.add(fl); const p = new V3(), e = new V3(), d = new V3(); let tick = 0, burn = 0;
    run({ dur: D, slot: 0, update(dt, t) {
      palm(-1, p); fl.position.copy(p); fl.scale.setScalar(.3 + Math.min(1, t / .3) + Math.sin(t * 60) * .1);
      if (t < .32) { spark(p, 3, 10, rgb(), .8, .25); return false; }
      if (!g.visible) { g.visible = true; au.sonic(); shake(.8); }
      aimDir(p, d); let l = W.raycast ? W.raycast(p, d, 420) : -1; if (d.y < -.001) { const q = (ground(p.x + d.x * 20, p.z + d.z * 20) - p.y) / d.y; if (q > 0 && (l < 0 || q < l)) l = q; } if (l < 0) l = 420; if (G.foes.length) { const q = G.foeRay(p, d, l); if (q >= 0) l = q + 2; }
      const k = sstep(D, D - .2, t); e.copy(p).addScaledVector(d, l); g.position.copy(p); g.quaternion.setFromUnitVectors(UP, d); const w = (1 + Math.sin(t * 90) * .12) * k; g.scale.set(w, l, w); g.children[2].rotation.y += dt * 9;
      tick += dt; while (tick > .05) { tick -= .05; _a.copy(e).addScaledVector(d, 1.5); W.setCrunchBudget(1); blast(_a, 3.4, d, 85, 0);
        each(q => { if (q.state === 'held') return; _b.copy(q.pos).sub(p); const s = clamp(_b.dot(d), 0, l + 2); _c.copy(p).addScaledVector(d, s); if (_c.distanceTo(q.pos) > (q.r || 1) + 1.6) return; const v = 40 / Math.sqrt(q.mass || 1) + 8; G.hitPoint.copy(e); G.launch(q, d.x * v, 10, d.z * v); if (q.type === 'car') G.explodeCar(q); }); }
      burn += dt; if (burn > .3) { burn = 0; FX.boom(e, .3); G.impulse(e, 9, 20, true); if (e.y < 2 && W.crater) W.crater(e.x, e.z, 2.6, 1, { scorch: .9 }); au.boom(.35, e); }
      spark(e, 5, 34, [1, .3, .25], 1.3, .5); shake(.3); if (hero.mode !== 'ground') hero.vel.addScaledVector(d, -14 * dt); return t > D;
    }, end() { free(g); free(fl); } });
  }
  function skyfall() {
    G.cast('raise', () => {
      const c = G.aimPoint(new V3()); _a.copy(c).sub(hero.pos).setY(0); if (_a.length() > 220) { c.copy(hero.pos).addScaledVector(_a.normalize(), 220); } c.y = ground(c.x, c.z); au.rumble(1, c); FX.ring(_b.copy(c).setY(c.y + 1), UP, 4, 40, 1.4, .8, 0xff2a3c);
      for (let i = 0; i < 9; i++) {
        const R = i ? 9 + rnd() * 26 : 0, a = rnd() * TAU, size = i ? 1.3 + rnd() * 1.4 : 3.4, end = new V3(c.x + Math.cos(a) * R, 0, c.z + Math.sin(a) * R), wait = i ? .2 + i * .17 : 1.7, d = new V3(.35, -1, .2).normalize();
        const g = new THREE.IcosahedronGeometry(size, 1), pa = g.attributes.position, seed = rnd() * 9; for (let k = 0; k < pa.count; k++) { const n = 1 + .22 * Math.sin(pa.getX(k) * 3.1 + seed) * Math.cos(pa.getY(k) * 2.7 + pa.getZ(k) * 2.3); pa.setXYZ(k, pa.getX(k) * n, pa.getY(k) * n, pa.getZ(k) * n); } g.computeVertexNormals();
        const m = solid([[g, '#3a1a1c']]); m.add(new THREE.Mesh(new THREE.IcosahedronGeometry(size * 1.25, 1), lightMat('#ff3a2c', .7))); m.visible = false; scene.add(m); const p = end.clone().addScaledVector(d, -260);
        run({ update(dt, t) {
          if (t < wait) return false; m.visible = true; const v = 190, n = Math.max(1, Math.ceil(v * dt / 3)); let hit = false;
          for (let k = 0; k < n && !hit; k++) { p.addScaledVector(d, v * dt / n); hit = p.y < ground(p.x, p.z) + size * .5 || W.cellAt(p) >= 0 || !!(G.foes.length && G.foeAt(p, size)); }
          m.position.copy(p); m.rotation.x += dt * 5; m.rotation.z += dt * 3; for (let k = 0; k < 2; k++) FX.fire.emit(p.x + (rnd() - .5) * size, p.y + size, p.z + (rnd() - .5) * size, -d.x * 14, 14, -d.z * 14, 1, .35, .12, size * 1.7, .7, -1.5, 0, 0, .85);
          if (hit) { const s = size / 1.6; FX.boom(p, .8 + s * .5); blast(p, 3 + size * 1.7, d, 80, 26 + size * 9, true); bash(p, 3 + size, d, 50 + size * 35); if (p.y < size + 3 && W.crater) W.crater(p.x, p.z, 2.5 + size * 1.3, .8 + size * .7, { scorch: .8 }); au.boom(.4 + s * .4, p); shake(.35 + s * .35); if (!i) FX.ring(p, UP, 2, 46, .8, 1, 0xff2a3c); return true; }
          return t > 8;
        }, end() { free(m); } });
      }
    }, { wind: .3, hold: .5 });
  }
  function nova() {
    G.cast('spread', () => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), lightMat('#ff2a3c', .8)); m.position.copy(hero.pos); scene.add(m); const c = hero.pos.clone(), done = new Set(); let last = 0; au.boom(1.4); shake(1.5); FX.ring(c, UP, 2, 40, .7, 1, 0xff2a3c); FX.ring(c, camF, 2, 30, .6, .8, 0xff8a95);
      run({ update(dt, t) {
        const R = 32 * (1 - (1 - Math.min(1, t / .6)) ** 2); m.scale.setScalar(R + .1); m.material.uniforms.uA.value = .8 * (1 - t / .6);
        each(q => { if (done.has(q) || q.state === 'held') return; _a.copy(q.pos).sub(c); const l = _a.length(); if (gap(q, l) > R) return; if (q.owner) { if (done.has(q.owner)) return; done.add(q.owner); } done.add(q); _a.multiplyScalar(1 / (l || 1)); const v = q.big ? 230 : 58 / Math.sqrt(q.mass || 1) + 14; G.launch(q, _a.x * v, 16, _a.z * v); if (q.type === 'car') G.explodeCar(q, .15); });
        if (R - last > 3) { last = R; if (R < 20) W.destroySphere(c, R * .8, null, 60); if (W.pushDebris) W.pushDebris(c, R, 40); } return t > .6;
      }, end() { free(m); } });
    }, { wind: .3, hold: .35 });
  }

  /* =================== Grimhorn: the axe and the hunt =================== */
  function axeHurl() {
    if (!hero.armed) return false;
    G.cast('hurl', () => {
      hero.armed = false; const m = buildAxe(), S = 1.15 * hero.model.height / 2.05; const hold = new THREE.Group(); m.scale.setScalar(S * 1.35); m.position.y = -.8 * S; hold.add(m); scene.add(hold);
      const p = palm(-1, new V3()), d = aimDir(p, new V3()), side = new V3().crossVectors(d, UP).normalize(), done = new Set(); let spin = 0, back = false, dist = 0; au.whoosh(); shake(.3);
      run({ update(dt, t) {
        const v = back ? 120 + t * 40 : 115, n = Math.max(1, Math.ceil(v * dt / 2));
        for (let i = 0; i < n; i++) {
          if (back) { d.copy(hero.pos).sub(p); if (d.length() < 3.5) { au.crunch(.5, p); shake(.2); return true; } d.normalize(); }
          p.addScaledVector(d, v * dt / n); dist += v * dt / n; const g = ground(p.x, p.z) + 1.6; if (p.y < g && !back) { p.y = g; d.y = Math.max(0, d.y); d.normalize(); }
          if (i % 2 === 0) { const c = blast(p, 3, d, 85, 0); if (c) shake(.3); }
          each(q => { if (q.state === 'held' || done.has(q) || q.pos.distanceTo(p) > (q.r || 1) + 2.4) return; if (q.owner) { if (done.has(q.owner)) return; done.add(q.owner); } done.add(q); G.hitPoint.copy(p); const s = q.big ? 125 * hero.buff : 40 / Math.sqrt(q.mass || 1) + 10; G.launch(q, d.x * s, 14, d.z * s); if (q.type === 'car') G.explodeCar(q, .08); au.crunch(.6, p); });
          if (!back && dist > 135) { back = true; done.clear(); }
        }
        spin -= dt * 24; hold.position.copy(p); _q.setFromUnitVectors(Z, side); hold.quaternion.copy(_q); hold.rotateZ(spin); FX.fire.emit(p.x, p.y, p.z, 0, 0, 0, .5, 1, .65, 1, .25, -1, 0, 0, .5); return t > 9;
      }, end() { free(hold); hero.armed = true; } });
    }, { wind: .2 });
  }
  function whirl() {
    if (!hero.armed) return false;
    const D = 1.7; G.cast('spin', null, { wind: .1, hold: D, free: true }); hero.spinT = D; let tick = 0; const R = 5.2 * hero.buff; au.whoosh();
    run({ dur: D, slot: 1, update(dt, t) {
      tick += dt; const push = hero.mode === 'ground' ? 26 : 12; _a.set(camF.x, 0, camF.z).normalize(); hero.vel.x = lerp(hero.vel.x, _a.x * push, 1 - Math.exp(-8 * dt)); hero.vel.z = lerp(hero.vel.z, _a.z * push, 1 - Math.exp(-8 * dt));
      if (tick > .09) { tick = 0; const y = hero.pos.y + .4;
        for (let k = 0; k < 6; k++) { const a = k / 6 * TAU + t * 5; _b.set(hero.pos.x + Math.cos(a) * R * .75, y + 1.2, hero.pos.z + Math.sin(a) * R * .75); _c.set(-Math.sin(a), .2, Math.cos(a)); if (W.destroySphere(_b, 1.6, _c, 70)) shake(.35); }
        each(q => { if (q.state === 'held') return; _b.copy(q.pos).sub(hero.pos); if (Math.abs(_b.y) > 5 + (q.big ? q.r : 0) || Math.hypot(_b.x, _b.z) > R + (q.r || 1)) return; _b.y = 0; _b.normalize(); const s = 44 / Math.sqrt(q.mass || 1) + 10; G.launch(q, (_b.x - _b.z * .6) * s, 15, (_b.z + _b.x * .6) * s); if (q.type === 'car') G.explodeCar(q, .2); });
        if (W.hitFurniture) W.hitFurniture(hero.pos, R, 0, 0); FX.ring(_b.set(hero.pos.x, y, hero.pos.z), UP, R * .7, R * 1.1, .2, .6, hero.accHex); if (hero.mode === 'ground' && rnd() < .4) FX.puff(hero.pos.x, y - 1, hero.pos.z, .35); if (rnd() < .4) au.whoosh(); }
      return t > D || hero.spinT <= 0;
    }, end() { hero.spinT = 0; } });
  }
  function roar() {
    G.cast('spread', () => {
      hero.buff = 1.6; const base = hero.P.rate, sp = hero.P.sprint; hero.P.rate = base * 1.35; hero.P.sprint = sp * 1.4; const P = hero.P; au.rumble(.9); au.boom(.7); shake(1.2); let n = 0;
      const head = hero.pos.clone(); for (const o of A.people) if (o.pos.distanceTo(head) < 50 && o.state === 'walk') { o.state = 'flee'; o.t = 5; o.fx = head.x; o.fz = head.z; }
      run({ dur: 9, slot: 2, update(dt, t) {
        if (n < 4 && t > n * .13) { n++; FX.ring(_a.copy(hero.pos).setY(hero.pos.y + 1), camF, 1, 14 + n * 5, .6, .8, hero.accHex); FX.ring(_a, UP, 1, 16 + n * 6, .6, .6, hero.accHex); G.impulse(hero.pos, 16 + n * 3, 20, false); if (W.pushDebris) W.pushDebris(hero.pos, 24, 25); }
        for (let i = 0; i < 2; i++) FX.fire.emit(hero.pos.x + (rnd() - .5) * 1.8, hero.pos.y - 1 + rnd() * 2, hero.pos.z + (rnd() - .5) * 1.8, 0, 5 + rnd() * 4, 0, .3, 1, .5, .7, .5, -.6, 0, 2, .7);
        return t > 9;
      }, end() { hero.buff = 1; P.rate = base; P.sprint = sp; } });
    }, { wind: .25, hold: .6 });
  }

  /* =================== slots =================== */
  const SETS = {
    warden: [{ name: 'Shield', icon: 'tower', cd: 3, use: shieldThrow }, { name: 'Fault Line', icon: 'crack', cd: 6, use: faultLine }, { name: 'Bastion', icon: 'dome', cd: 14, use: bastion }],
    prism: [{ form: true, name: '', icon: '', cd: 1, use: () => FORM_USE[FORMS[form].id]() }, { name: 'Reshape', icon: 'gear', cd: .25, instant: true, use: cycleForm }, { name: 'Dome', icon: 'dome', cd: 11, use: dome }],
    torrak: [{ name: 'Mortar', icon: 'burst', cd: 3.5, use: mortar }, { name: 'Gravity', icon: 'well', cd: 10, use: gravityWell }, { name: 'Meteor', icon: 'meteor', cd: 7, use: meteorCharge }],
    malgrim: [{ name: 'Ruin Beam', icon: 'beam', cd: 6, use: ruinBeam }, { name: 'Skyfall', icon: 'meteor', cd: 13, use: skyfall }, { name: 'Nova', icon: 'burst', cd: 9, use: nova }],
    grimhorn: [{ name: 'Axe Hurl', icon: 'axe', cd: 1.5, use: axeHurl }, { name: 'Whirl', icon: 'spin', cd: 5, use: whirl }, { name: 'Roar', icon: 'bolt', cd: 16, use: roar }],
  };
  const cds = {}, HUD = [null, null, null], NONE = [];
  const set = () => SETS[hero.D.id] || NONE;
  const total = s => s.form ? FORMS[form].cd : s.cd;
  function use(i) {
    const s = set()[i]; if (!s || !G.canAct() || cds[i] > 0) return false;
    if (!s.instant) { if (hero.held || hero.slam || hero.hardT > .35 || hero.spinT > 0) return false; const a = hero.act; if (a && a.kind !== 'punch') return false; }
    if (s.use() === false) return false;
    cds[i] = total(s); return true;
  }
  G.abilities = {
    SETS, FORMS, use, clear, equip, effects,
    // protective bubbles (Bastion, Dome): radius in metres while one is up, else 0
    guard() { const id = hero.D.id; if (id !== 'warden' && id !== 'prism') return 0; for (const e of effects) if (e.slot === 2 && e.t > .15) return id === 'prism' ? 9 : 4; return 0; },
    key(code) { const i = code === 'KeyG' ? 0 : code === 'KeyV' ? 1 : code === 'KeyT' ? 2 : -1; if (i < 0) return false; use(i); return true; },
    update(dt) {
      for (const k in cds) if (cds[k] > 0) cds[k] -= dt;
      // effects may add new ones while running; those start next frame
      for (let i = effects.length - 1; i >= 0; i--) { const e = effects[i]; if (!e) continue; e.t += dt; if (e.update(dt, e.t)) { const k = effects.indexOf(e); if (k >= 0) { effects.splice(k, 1); if (e.end) e.end(); } } }
      updateGear(G.st.time);
    },
    hud() {
      const S = set();
      for (let i = 0; i < 3; i++) {
        const s = S[i]; if (!s) { HUD[i] = null; continue; }
        const o = HUD[i] || (HUD[i] = {}); o.name = s.form ? FORMS[form].name.replace('Light ', '') : s.name; o.icon = s.form ? FORMS[form].icon : s.icon;
        o.cd = clamp((cds[i] || 0) / total(s), 0, 1); o.active = effects.some(e => e.slot === i);
      }
      return HUD;
    },
  };
})();

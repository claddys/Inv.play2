// Runs inside the browser game. Collects models, city and animation data, already converted to Unity's left-handed axes
// (x is mirrored: position (-x, y, z), rotation (x, -y, -z, w), triangles reversed). Colours stay linear.
window.EX = (() => {
  const SB = window.SB, A = SB.A, W = SB.W, G = SB.G, C = SB.C;
  class Out {
    constructor() { this.b = new ArrayBuffer(1 << 20); this.v = new DataView(this.b); this.n = 0; }
    need(k) { if (this.n + k > this.b.byteLength) { const nb = new ArrayBuffer(Math.max(this.b.byteLength * 2, this.n + k)); new Uint8Array(nb).set(new Uint8Array(this.b)); this.b = nb; this.v = new DataView(nb); } }
    u8(x) { this.need(1); this.v.setUint8(this.n, Math.max(0, Math.min(255, Math.round(x)))); this.n++; }
    i16(x) { this.need(2); this.v.setInt16(this.n, Math.max(-32768, Math.min(32767, Math.round(x))), true); this.n += 2; }
    i32(x) { this.need(4); this.v.setInt32(this.n, x, true); this.n += 4; }
    f(x) { if (!isFinite(x)) throw new Error('non-finite value'); this.need(4); this.v.setFloat32(this.n, x, true); this.n += 4; }
    s(t) { const e = new TextEncoder().encode(t); this.i32(e.length); for (const c of e) this.u8(c); }
    col(r, g, b, a) { for (const c of [r, g, b]) this.u8(Math.sqrt(Math.max(0, c) / 2) * 255); this.u8(a * 255); }   // value = (byte/255)^2 * 2
    b64() { const u = new Uint8Array(this.b, 0, this.n); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }
  }
  const tex = {}, texName = new Map();
  function texture(t, name) {
    if (!t || !t.image) return '';
    if (texName.has(t.image)) return texName.get(t.image);
    let c = t.image; if (!c.toDataURL) return '';
    texName.set(c, name); tex[name] = c.toDataURL('image/png').split(',')[1]; return name;
  }
  // kindTint: vehicles are only tinted by the instance colour where the vertex kind is 1 (paint)
  function mesh(o, name, geo, mat, opt = {}) {
    const a = geo.attributes, p = a.position, n = a.normal, uv = a.uv, cl = a.color, ka = a.ka, sk = opt.skin, rep = mat.map ? mat.map.repeat : { x: 1, y: 1 };
    o.s(name); o.s(mat.map ? texture(mat.map, opt.tex || (mat.name || name).replace(/^ground-/, 'ground_')) : '');
    o.s(opt.orm || ''); o.s(opt.emit || '');
    const mc = mat.color || { r: 1, g: 1, b: 1 }; o.f(mc.r); o.f(mc.g); o.f(mc.b); o.f(mat.roughness == null ? .7 : mat.roughness); o.f(mat.metalness || 0);
    o.i32((mat.alphaTest > 0 ? 1 : 0) | (mat.side === 2 ? 2 : 0) | (mat.name === 'water' ? 4 : 0) | (sk ? 8 : 0) | (mat.polygonOffset ? 16 : 0));
    o.i32(p.count);
    for (let i = 0; i < p.count; i++) {
      o.f(-p.getX(i)); o.f(p.getY(i)); o.f(p.getZ(i));
      const l = Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) || 1; o.i16(-n.getX(i) / l * 32767); o.i16(n.getY(i) / l * 32767); o.i16(n.getZ(i) / l * 32767);
      if (uv) { o.f(uv.getX(i) * rep.x); o.f(uv.getY(i) * rep.y); } else { o.f(ka ? ka.getX(i) : 0); o.f(0); }
      const tint = opt.kindTint ? (Math.round(ka.getX(i)) === 1 ? 1 : 0) : 1;
      if (cl && mat.vertexColors !== false) o.col(cl.getX(i), cl.getY(i), cl.getZ(i), tint); else o.col(1, 1, 1, tint);
      if (sk) { const si = a.skinIndex, sw = a.skinWeight; for (const g of ['getX', 'getY', 'getZ', 'getW']) o.u8(si[g](i)); for (const g of ['getX', 'getY', 'getZ', 'getW']) o.u8(sw[g](i) * 255); }
    }
    const ix = geo.index, cnt = ix ? ix.count : p.count; o.i32(cnt);
    for (let i = 0; i < cnt; i += 3) { const g = k => ix ? ix.getX(i + k) : i + k; o.i32(g(0)); o.i32(g(2)); o.i32(g(1)); }
  }
  const pq = (o, p, q) => { o.f(-p.x); o.f(p.y); o.f(p.z); o.f(q.x); o.f(-q.y); o.f(-q.z); o.f(q.w); };
  const V = THREE.Vector3, Q = THREE.Quaternion;

  /* ---------- the city ---------- */
  function city() {
    const o = new Out(); o.s('SBCITY1'); o.i32(C.GX); o.i32(C.GY); o.i32(C.GZ); o.f(C.CW); o.f(C.CH);
    o.i32(W.STYLES.length); W.STYLES.forEach(s => { const c = SB.U.col(s.debris); o.s(s.name); o.col(c.r, c.g, c.b, 1); o.u8(s.glass ? 1 : 0); });
    const at = W.cityMesh.geometry.attributes.aTile.array, cc = W.cityMesh.instanceColor.array;
    o.i32(W.blds.length);
    for (const b of W.blds) {
      const x0 = C.GX - b.x0 - b.w; o.u8(b.style); o.i16(x0); o.i16(b.z0); o.u8(b.w); o.u8(b.d); o.u8(b.h); o.i32(b.end - b.start);
      for (let i = b.start; i < b.end; i++) {
        let v = 0, bd = 9; for (let k = 0; k < 4; k++) { const t = W.TUV(b.style, k), d = Math.abs(t[0] - at[i * 2]) + Math.abs(t[1] - at[i * 2 + 1]); if (d < bd) { bd = d; v = k; } }
        if (bd > 1e-4) throw new Error('tile ' + i);
        o.u8(C.GX - 1 - W.cX[i] - x0); o.u8(W.cY[i]); o.u8(W.cZ[i] - b.z0); o.u8(v); o.col(cc[i * 3], cc[i * 3 + 1], cc[i * 3 + 2], 1);
      }
    }
    // surface kinds, 1 m, run-length coded; index 0 is the west (Unity -x) edge
    const N = Math.round(C.HALF * 2), names = ['void', 'road', 'sidewalk', 'grass', 'plaza', 'lot', 'water', 'sand', 'pier']; o.i32(N); o.i32(names.length); names.forEach(n => o.s(n));
    let run = 0, last = -1; const flush = () => { if (run) { o.u8(last); o.i32(run); } };
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
      const wx = C.HALF - x - .5, wz = z - C.HALF + .5; let s = names.indexOf(W.map.isWater(wx, wz) ? 'water' : W.map.surfaceAt(wx, wz)); if (s < 0) s = 0;
      if (s === last) run++; else { flush(); last = s; run = 1; }
    }
    flush(); o.u8(255);
    // untouched ground heights in cm, 5 m apart
    const S = 5, M = N / S + 1; o.i32(M); o.f(S); for (let z = 0; z < M; z++) for (let x = 0; x < M; x++) { const wx = Math.max(-C.HALF + .1, Math.min(C.HALF - .1, C.HALF - x * S)), wz = Math.min(C.HALF - .1, z * S - C.HALF + .1); o.i16((W.map.isWater(wx, wz) ? W.map.waterLevel - 5 : W.groundHeightAt(wx, wz)) * 100); }
    o.f(W.map.waterLevel); const sp = W.map.spawn; o.f(-sp.x); o.f(sp.y); o.f(sp.z);
    return o.b64();
  }

  /* ---------- everything standing on the ground ---------- */
  function scenery() {
    const o = new Out(); o.s('SBMESH1'); const list = [], inst = [];
    const g = SB.scene.getObjectByName('map-ground'), og = SB.scene.getObjectByName('map-outskirts');
    for (const m of [...g.children, ...og.children]) (m.isInstancedMesh ? inst : list).push([m.name || (g.children.includes(m) ? 'statics' : 'land'), m]);
    const fur = new Map(W.FTYPES.map((t, i) => [t.mesh, t.name || 'type' + i])), veh = new Set(A.VTYPES.map(t => t.mesh)); let k = 0;
    for (const m of SB.scene.children) if (m.isInstancedMesh && m.count > 1 && !m.geometry.attributes.aTile && !m.geometry.attributes.aAnim && !veh.has(m) && m.material.isMeshStandardMaterial && m.visible) inst.push(['furn:' + (fur.get(m) || (m.geometry.attributes.ka ? 'street' : 'roof') + k++), m]);
    o.i32(list.length); for (const [n, m] of list) { mesh(o, n, m.geometry, m.material); m.updateMatrixWorld(); o.f(m.position.y); }
    o.i32(inst.length); const mm = new THREE.Matrix4(), p = new V(), q = new Q(), s = new V(), info = [];
    for (const [n, m] of inst) {
      mesh(o, n, m.geometry, m.material); const L = [];
      for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, mm); if (!mm.elements[15] || mm.determinant() < 1e-9) continue; L.push(i); }
      o.i32(L.length); info.push(n + ':' + L.length);
      for (const i of L) { m.getMatrixAt(i, mm); mm.decompose(p, q, s); pq(o, p, q); o.f(s.x); o.f(s.y); o.f(s.z); const c = m.instanceColor && m.instanceColor.array; o.col(c ? c[i * 3] : 1, c ? c[i * 3 + 1] : 1, c ? c[i * 3 + 2] : 1, 1); }
    }
    const types = A.VTYPES.filter(t => t.used && !t.rail && !t.boat); o.i32(types.length);
    for (const t of types) { mesh(o, t.name, t.geo, t.mesh.material, { kindTint: true }); o.f(t.r); o.f(t.hy); o.f(t.mass); o.f(t.len); o.f(t.w); }
    const cars = A.cars.filter(c => types.includes(c.T) && c.pos.y < 30 && Math.abs(c.pos.x) < C.HALF && Math.abs(c.pos.z) < C.HALF); o.i32(cars.length);
    for (const c of cars) { o.i32(types.indexOf(c.T)); pq(o, c.pos, c.q); const a = c.T.mesh.instanceColor.array; o.col(a[c.i * 3], a[c.i * 3 + 1], a[c.i * 3 + 2], 1); }
    // driving lanes so traffic can come next
    return { b: o.b64(), info: info.concat(list.map(l => l[0])), cars: cars.length };
  }
  function shared() {
    texture(W.atlasMap, 'city_atlas'); texture(W.atlasORM, 'city_atlas_orm'); texture(W.matRoof.map, 'city_roof'); texture(W.TEX_CON, 'concrete');
    let wm = null; SB.scene.getObjectByName('map-ground').children.forEach(m => { if (m.material.name === 'water') wm = m.material; }); texture(wm.normalMap, 'water_n');
  }

  /* ---------- heroes ---------- */
  const JN = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'elbowL', 'wristL', 'shoulderR', 'elbowR', 'wristR', 'hipL', 'kneeL', 'ankleL', 'hipR', 'kneeR', 'ankleR'];
  const step1 = () => step(1, false, 1000 / 30);
  function bones() {
    const md = G.hero.model, r = [], h = md.hips;
    r.push(-h.position.x, h.position.y, h.position.z); for (const n of JN) { const q = md[n].quaternion; r.push(q.x, -q.y, -q.z, q.w); } return r;
  }
  const relAll = () => { for (const k in G.K) G.K[k] = false; };
  let spot = null;
  function findSpot() { // longest straight, building-free run on a flat road
    let best = 0; for (const l of W.map.lanes) { const a = l.a || l.p0, b = l.b || l.p1; if (!a || !b) continue; }
    for (let z = -700; z < 450; z += 10) for (let x = -700; x < 700; x += 10) for (let k = 0; k < 4; k++) {
      const y = k * Math.PI / 2, d = new V(-Math.sin(y), 0, -Math.cos(y)); if (W.map.surfaceAt(x, z) !== 'road' || W.cellAt(new V(x, 2, z)) >= 0) continue;
      let t = W.raycast(new V(x, 3, z), d, 700); if (t < 0) t = 700; let n = 0; while (n < t - 20 && Math.abs(x + d.x * n) < 780 && Math.abs(z + d.z * n) < 470 && W.map.surfaceAt(x + d.x * n, z + d.z * n) === 'road') n += 5;
      if (n > best) { best = n; spot = { x, z, yaw: y, n }; }
    }
    return spot;
  }
  function put(h) { relAll(); const H = G.hero; if (H.held) { H.held.state = 'rest'; H.held = null; } H.act = null; H.slam = false; H.dash = 0; H.dashCd = 0; H.grabCd = 0; H.ko = null; H.mode = 'air'; H.pos.set(spot.x, h, spot.z); H.vel.set(0, 0, 0); G.look(spot.yaw, 0); if (G.abilities) G.abilities.clear(); }
  const stand = () => { put(2.2); G.K.KeyC = true; for (let i = 0; i < 60 && G.hero.mode !== 'ground'; i++) step1(); G.K.KeyC = false; for (let i = 0; i < 40; i++) step1(); if (G.hero.mode !== 'ground') throw new Error('not standing ' + G.hero.pos.y); };
  function clips(hi) {
    const H = G.hero, out = {}, K = G.K, D = A.HEROES[hi], fly = D.flight !== false; G.setHero(hi);
    const rec = n => { const f = []; for (let i = 0; i < n; i++) { step1(); H.gest = null; H.idleT = 0; f.push(bones()); } return f; };
    const add = (name, f, loop, ev) => { out[name] = { f, loop: !!loop, ev: ev || 0 }; };
    const LEN = 90, TAIL = 15;
    stand(); H.comboT = 0; for (let i = 0; i < 40; i++) { step1(); H.idleT = 0; H.gest = null; } add('idle', rec(LEN + TAIL), 1);
    // gaits: resampled by phase so the loop is exact
    const gait = (name, set, speed) => {
      stand(); set(); for (let i = 0; i < speed; i++) step1();
      const S = []; let ph = H.ph, tot = 0; while (tot < Math.PI * 2 + .6 && S.length < 200) { step1(); let d = H.ph - ph; if (d < 0) d += Math.PI * 2; ph = H.ph; S.push([H.ph, bones()]); tot += d; if (H.vel.length() < 1) throw new Error(name + ' blocked'); }
      const N = 24, f = []; for (let k = 0; k < N; k++) { const w = k / N * Math.PI * 2; let b = null, bd = 9; for (let i = 1; i < S.length; i++) { let a0 = S[i - 1][0], a1 = S[i][0]; let da = a1 - a0; if (da < 0) da += Math.PI * 2; let t = w - a0; if (t < 0) t += Math.PI * 2; if (t <= da && da > 0) { const u = t / da; b = S[i - 1][1].map((v, q) => v + (S[i][1][q] - v) * u); break; } } if (!b) throw new Error(name + ' phase'); f.push(b); }
      const sp = Math.hypot(H.vel.x, H.vel.z); out[name] = { f, loop: true, ev: sp }; relAll();
    };
    gait('walk', () => { K.KeyX = K.KeyW = true; }, 40); gait('run', () => { K.KeyW = true; }, 35); gait('sprint', () => { K.KeyW = K.ShiftLeft = true; }, 45);
    const act = (name, start, max = 60) => { start(); const imp = H.act ? H.act.imp : 0; const f = []; for (let i = 0; i < max; i++) { step1(); f.push(bones()); if (!H.act) break; } add(name, f, 0, imp); };
    stand(); H.combos = -1; H.combo = 3; H.comboT = 0;
    const sets = D.weapon ? 1 : 3; for (let s = 0; s < sets; s++) for (let k = 0; k < 4; k++) act('punch' + s + k, () => G.punch());
    stand(); act('stomp', () => G.slam());
    stand(); act('victory', () => G.heroReact && G.heroReact('victory'), 120);
    if (fly) {
      put(150); for (let i = 0; i < 40; i++) step1(); add('hover', rec(LEN + TAIL), 1);
      put(150); step1(); H.comboT = 0; H.combos = -1; for (let k = 0; k < 4; k++) act('air' + k, () => G.punch());
      put(150); K.KeyW = true; for (let i = 0; i < 60; i++) step1(); add('fly', rec(60 + TAIL), 1);
      K.ShiftLeft = true; for (let i = 0; i < 60; i++) step1(); add('boost', rec(45 + TAIL), 1); act('flypunch', () => G.punch(), 40); relAll();
      put(150); K.KeyW = true; for (let i = 0; i < 60; i++) step1(); relAll(); K.KeyS = true; for (let i = 0; i < 5; i++) step1(); add('brake', rec(10), 0); relAll();
    } else {
      stand(); K.Space = true; add('leapcharge', rec(25), 0); K.Space = false; add('leapup', rec(24), 0); for (let i = 0; i < 90 && H.vel.y > -20; i++) step1(); add('leapdown', rec(16), 0);
    }
    put(150); G.smash(); add('dash', rec(9), 0);
    put(150); for (let i = 0; i < 20; i++) step1(); G.slam(); add('slam', rec(6), 0); for (let i = 0; i < 90 && H.slam; i++) step1(); add('hardland', rec(34), 0);
    put(150); H.falling = true; H.vel.y = -5; add('fall', (() => { for (let i = 0; i < 12; i++) step1(); const f = []; for (let i = 0; i < 24; i++) { H.falling = true; step1(); f.push(bones()); } return f; })(), 0);
    // grab and throw with a real car
    const car = A.cars.find(c => c.state === 'parked' && c.T.name === 'sedan') || A.cars.find(c => c.state === 'parked');
    for (const air of fly ? [0, 1] : [0]) {
      if (air) { put(150); for (let i = 0; i < 30; i++) step1(); } else stand();
      const s = air ? 'air' : ''; car.state = 'rest'; car.burnt = false; car.pos.copy(H.pos); car.pos.x += -Math.sin(spot.yaw) * 3; car.pos.z += -Math.cos(spot.yaw) * 3; car.vel && car.vel.set(0, 0, 0);
      act('grab' + s, () => { const p = G.grab(); if (!p) throw new Error('grab ' + D.id + s); });
      add('carry' + s, rec(30 + TAIL), 1); act('throw' + s, () => G.interact());
    }
    relAll(); put(30);
    return out;
  }
  function hero(i) {
    G.setHero(i); const H = G.hero, md = H.model, D = A.HEROES[i], o = new Out(), root = md.root;
    if (G.abilities) G.abilities.clear();
    // rest pose before anything else
    const P = G.heroStats(i), rig = G.heroRig();
    o.s('SBHERO1'); o.s(D.id); for (const v of [md.height, rig.footY, rig.headY, P.cruise, P.boost, P.accel, P.turn, P.radius, P.throw, P.slam, P.punch, P.power, P.run, P.sprint, rig.sc]) o.f(v);
    o.u8(D.size === 'brute' ? 1 : 0); o.u8(D.flight === false ? 0 : 1); const ink = root.children.find(c => c.isSkinnedMesh && c !== md.mesh), ic = ink.material.color; o.f(ic.r); o.f(ic.g); o.f(ic.b);
    const sk = md.mesh.skeleton, names = sk.bones.map(b => b.name); o.i32(names.length);
    const rest = b => b.userData.rest || b.position;
    for (const b of sk.bones) { o.s(b.name); o.i32(b.parent && b.parent.isBone ? names.indexOf(b.parent.name) : -1); const r = rest(b); o.f(-r.x); o.f(r.y); o.f(r.z); const inv = sk.boneInverses[names.indexOf(b.name)].elements; for (const [k, w] of [[0, 1], [5, 1], [10, 1], [1, 0], [2, 0], [4, 0]]) if (Math.abs(inv[k] - w) > 1e-4) throw new Error('rotated bind ' + b.name); o.f(-inv[12]); o.f(inv[13]); o.f(inv[14]); }
    const m = md.mesh.material; mesh(o, D.id, md.mesh.geometry, m, { skin: true, tex: 'hero_' + D.id, orm: texture(skinOrm(md), 'hero_' + D.id + '_orm'), emit: texture(m.emissiveMap, 'hero_' + D.id + '_glow') });
    // rigid parts: cape, axe
    root.updateMatrixWorld(true); const parts = [];
    root.traverse(n => { if (n.isMesh && !n.isSkinnedMesh && n.visible && n.material && n.material.side !== 1 && !n.material.transparent) { let v = true, q = n; while (q && q !== root) { v = v && q.visible; q = q.parent; } if (v) parts.push(n); } });
    o.i32(parts.length); const names2 = [];
    for (const n of parts) { let b = n.parent; while (b && !b.isBone) b = b.parent; const rel = new THREE.Matrix4().copy(b.matrixWorld).invert().multiply(n.matrixWorld), p = new V(), q = new Q(), s = new V(); rel.decompose(p, q, s); const cape = n === md.cape; o.s(b.name); o.u8(cape ? 1 : 0); pq(o, p, q); o.f(s.x);
      const g = n.geometry.clone(); if (cape) { g.setAttribute('position', new THREE.BufferAttribute(md.capeBase.slice(), 3)); g.computeVertexNormals(); } mesh(o, cape ? 'cape' : 'gear', g, n.material, { tex: 'hero_' + D.id }); names2.push(b.name + (cape ? ':cape' : ':gear')); }
    const cl = clips(i); o.i32(JN.length); JN.forEach(n => o.s(n)); const keys = Object.keys(cl); o.i32(keys.length); const sum = [];
    for (const k of keys) { const c = cl[k]; let f = c.f; if (c.loop && !/walk|run|sprint/.test(k)) { const T = 15, L = f.length - T; f = f.slice(0, L).map((fr, a) => { if (a >= T) return fr; const u = a / T, e = c.f[L + a]; return fr.map((v, q) => { let w = e[q]; if (q > 2) { const j = q - (q - 3) % 4; let d = 0; for (let z = 0; z < 4; z++) d += fr[j + z] * e[j + z]; if (d < 0) w = -w; } return w + (v - w) * u; }); }); }
      o.s(k); o.u8(c.loop ? 1 : 0); o.f(c.ev); o.i32(f.length); for (const fr of f) { for (let q = 0; q < 3; q++) o.f(fr[q]); for (let j = 3; j < fr.length; j += 4) { const l = Math.hypot(fr[j], fr[j + 1], fr[j + 2], fr[j + 3]); for (let z = 0; z < 4; z++) o.i16(fr[j + z] / l * 32767); } } sum.push(k + f.length); }
    return { b: o.b64(), parts: names2, clips: sum.join(' ') };
  }
  // the roughness/metal texture only lives in the compiled shader uniforms
  let ormT = null; function skinOrm(md) { const m = md.mesh.material, s = { uniforms: {}, fragmentShader: '' }; m.onBeforeCompile(s); return s.uniforms.uOrm.value; }
  return { city, scenery, hero, shared, findSpot, tex };
})();

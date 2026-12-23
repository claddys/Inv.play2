/* Skybreaker — core: constants, helpers, settings, renderer, sky, effects, audio */
window.SB = {};
(() => {
  const SB = window.SB;

  /* ---------- world constants ---------- */
  // The playable city is GX x GZ cells of CW metres (1600 m square, centred on the origin), GY cells tall.
  // The street plan is irregular (see map.js): BLOCKS / PITCH are only a nominal grid kept for older code;
  // use SB.W.map (lanes, blocks, surfaceAt...) for anything that depends on the layout.
  // MAXCELLS: building cells the map may create (the destruction arrays should be at least this big).
  const C = SB.C = { CW: 5, CH: 4, BLOCKS: 20, PC: 16, RC: 3, LC: 13, GY: 70, GRAV: 22, MAXCELLS: 200000, WATER: -1.6 };
  C.PITCH = C.PC * C.CW; C.GX = C.BLOCKS * C.PC; C.GZ = C.GX; C.WORLD = C.GX * C.CW; C.HALF = C.WORLD / 2;

  /* ---------- helpers ---------- */
  const V3 = THREE.Vector3, Qt = THREE.Quaternion, rnd = Math.random;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const col = h => new THREE.Color(h).convertSRGBToLinear();
  function M(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    return new THREE.Matrix4().compose(new V3(x, y, z), new Qt().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(sx, sy, sz));
  }
  function merge(parts) {
    const pos = [], nor = [], cl = [];
    for (const [g0, c, m] of parts) {
      const g = g0.index ? g0.toNonIndexed() : g0.clone();
      if (m) g.applyMatrix4(m);
      const p = g.attributes.position.array, n = g.attributes.normal.array, cc = col(c);
      for (let i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(n[i]); }
      for (let i = 0; i < p.length / 3; i++) cl.push(cc.r, cc.g, cc.b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
    return geo;
  }
  const lathe = (pts, seg = 18) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg);
  // tapered capsule hanging down from the origin along -Y
  function capsule(r1, r2, len, seg = 14) {
    const pts = [], n = 6;
    for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + i / n * Math.PI / 2; pts.push([Math.max(1e-4, Math.cos(a) * r2), -len + Math.sin(a) * r2]); }
    for (let i = 0; i <= n; i++) { const a = i / n * Math.PI / 2; pts.push([Math.max(1e-4, Math.cos(a) * r1), Math.sin(a) * r1]); }
    return lathe(pts, seg);
  }
  function cnv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
  function noise(g, x, y, w, h, n, a) {
    for (let i = 0; i < n; i++) {
      g.fillStyle = `rgba(${rnd() < .5 ? '0,0,0' : '255,255,255'},${(rnd() * a).toFixed(3)})`;
      g.fillRect(x + rnd() * w, y + rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
    }
  }
  const store = {
    load(k, d) {
      const base = JSON.parse(JSON.stringify(d));
      try { const v = JSON.parse(localStorage.getItem(k)); return v && typeof v === 'object' ? Object.assign(base, v) : base; } catch (e) { return base; }
    },
    save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
  };
  SB.U = { V3, Qt, rnd, clamp, lerp, sstep, col, M, merge, lathe, capsule, cnv, noise, store, UP: new V3(0, 1, 0), ONE: new V3(1, 1, 1) };

  /* ---------- settings & profile (one viewer's browser) ---------- */
  SB.DEFAULTS = { quality: 'high', shadows: true, renderScale: 1, particles: 1, drawDist: 1, master: .8, sfx: 1, wind: .6,
    sens: 1, invertY: false, touch: 'auto', fov: 72, camDist: 1, shake: 1, speedFx: true, weather: 'clear', time: 'day',
    touchSize: 1, touchAlpha: .85, touchSens: 1, lefty: false, haptics: true, autoFull: true };
  // What we are running on. Phones and tablets start lighter; anything the player has saved wins over these defaults.
  const mq = q => !!(window.matchMedia && matchMedia(q).matches), nav = navigator;
  const DEV = SB.device = { coarse: mq('(pointer: coarse)'), hasTouch: (nav.maxTouchPoints || 0) > 0 || 'ontouchstart' in window, phone: false };
  DEV.phone = DEV.coarse && Math.min(screen.width || innerWidth, screen.height || innerHeight) < 600;
  if (DEV.coarse) {
    // Safari hides memory and under-reports cores, so only trust the numbers where memory is known; game.js steps down if frames are slow
    const weak = !!nav.deviceMemory && (nav.deviceMemory <= 4 || (nav.hardwareConcurrency || 8) <= 4);
    Object.assign(SB.DEFAULTS, { quality: weak ? 'low' : 'medium', particles: weak ? .5 : .7, drawDist: DEV.phone ? .85 : 1 });
  }
  // Touch or mouse? 'auto' follows the last input used (touch.js updates DEV.touch), so hybrid laptops can do both.
  DEV.touch = DEV.coarse;
  SB.isTouch = () => SB.settings.touch === 'on' || (SB.settings.touch !== 'off' && DEV.touch);
  SB.settings = store.load('skybreaker.settings', SB.DEFAULTS);
  const PDEF = { name: 'Pilot', xp: 0, hero: 0, ach: {},
    stats: { points: 0, towers: 0, cars: 0, people: 0, blocks: 0, topSpeed: 0, flight: 0, races: 0, slams: 0, throws: 0 },
    best: { race: 0, score: 0 } };
  const prof = store.load('skybreaker.profile', PDEF);
  prof.stats = Object.assign({}, PDEF.stats, prof.stats || {});
  prof.best = Object.assign({}, PDEF.best, prof.best || {});
  prof.ach = prof.ach || {};
  SB.profile = prof;
  SB.saveSettings = () => store.save('skybreaker.settings', SB.settings);
  SB.saveProfile = () => store.save('skybreaker.profile', SB.profile);

  /* ---------- renderer / scene ---------- */
  const canvas = document.getElementById('c');
  const renderer = SB.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = SB.scene = new THREE.Scene();
  const FOG_HEX = SB.FOG_HEX = '#c6d6e4';
  scene.fog = new THREE.Fog(col(FOG_HEX), 320, 1750);
  const camera = SB.camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, .5, 5200);
  camera.rotation.order = 'YXZ';

  const sunDir = SB.sunDir = new V3(-.42, .72, .55).normalize();
  const hemi = SB.hemi = new THREE.HemisphereLight(col('#dbe8fa'), col('#7d7366'), .62);
  scene.add(hemi);
  const sun = SB.sun = new THREE.DirectionalLight(col('#fff3df'), 1.45);
  const SHR = 150;
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -SHR, right: SHR, top: SHR, bottom: -SHR, near: 10, far: 1300 });
  sun.shadow.bias = -.0004;
  sun.shadow.normalBias = .4;
  scene.add(sun, sun.target);
  // Keep the shadow map steady: snap its centre to whole shadow texels in light space,
  // so shadows don't crawl or flicker as the camera moves.
  const lR = new V3().crossVectors(new V3(0, 1, 0), sunDir).normalize(), lU = new V3().crossVectors(sunDir, lR).normalize();
  SB.updateSun = c => {
    const tx = 2 * SHR / sun.shadow.mapSize.x;
    const a = Math.round(c.dot(lR) / tx) * tx, b = Math.round(c.dot(lU) / tx) * tx, d = c.dot(sunDir);
    sun.target.position.copy(lR).multiplyScalar(a).addScaledVector(lU, b).addScaledVector(sunDir, d);
    sun.position.copy(sun.target.position).addScaledVector(sunDir, 650);
  };

  // image-based light for glass and paint reflections
  {
    // a small equirectangular sky/ground gradient, prefiltered for rough and smooth surfaces
    const [ec, eg] = cnv(256, 128);
    const gr = eg.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, '#4b7fc4'); gr.addColorStop(.42, '#a9c1d8'); gr.addColorStop(.5, '#c6d6e4'); gr.addColorStop(.53, '#8a857c'); gr.addColorStop(1, '#5e5a54');
    eg.fillStyle = gr; eg.fillRect(0, 0, 256, 128);
    const sg = eg.createRadialGradient(40, 30, 0, 40, 30, 26); sg.addColorStop(0, 'rgba(255,248,230,1)'); sg.addColorStop(1, 'rgba(255,248,230,0)');
    eg.fillStyle = sg; eg.fillRect(0, 0, 256, 64);
    const et = new THREE.CanvasTexture(ec); et.encoding = THREE.sRGBEncoding; et.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(renderer);
    SB.envTex = pm.fromEquirectangular(et).texture;
    scene.environment = SB.envTex;
    et.dispose(); pm.dispose();
  }

  /* shared prop factory: cars, people and loose chunks are all "props" (see ARCHITECTURE.md) */
  SB.mkProp = (type, o) => Object.assign({ type, pos: new V3(), vel: new V3(), q: new Qt(), av: new V3(), state: 'idle', t: 0 }, o);

  /* ---------- particles ---------- */
  const PVS = 'attribute vec3 aColor;attribute float aSize;attribute float aAlpha;uniform float uScale;varying vec3 vC;varying float vA;void main(){vC=aColor;vA=aAlpha;vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;gl_PointSize=aAlpha>0.001?aSize*uScale/max(-mv.z,.5):0.;}';
  const PFS = 'varying vec3 vC;varying float vA;void main(){vec2 d=gl_PointCoord-.5;float r=dot(d,d)*4.;if(r>1.)discard;gl_FragColor=vec4(vC,vA*(1.-r)*(1.-r*.4));}';
  function PSys(N, additive) {
    const geo = new THREE.BufferGeometry();
    const P = new Float32Array(N * 3), Cc = new Float32Array(N * 3), S = new Float32Array(N), A = new Float32Array(N);
    const att = (a, n) => { const b = new THREE.BufferAttribute(a, n); b.setUsage(THREE.DynamicDrawUsage); return b; };
    const aP = att(P, 3), aC = att(Cc, 3), aS = att(S, 1), aA = att(A, 1);
    geo.setAttribute('position', aP); geo.setAttribute('aColor', aC); geo.setAttribute('aSize', aS); geo.setAttribute('aAlpha', aA);
    const mat = new THREE.ShaderMaterial({ uniforms: { uScale: { value: 600 } }, vertexShader: PVS, fragmentShader: PFS, transparent: true, depthWrite: false, toneMapped: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = additive ? 3 : 2; scene.add(pts);
    const V = new Float32Array(N * 3), L = new Float32Array(N), ML = new Float32Array(N), GR = new Float32Array(N), DR = new Float32Array(N), BU = new Float32Array(N), A0 = new Float32Array(N);
    let head = 0;
    return {
      mat,
      emit(x, y, z, vx, vy, vz, r, g, b, size, life, grow = 0, drag = 0, buoy = 0, a = 1) {
        if (SB.settings.particles < 1 && rnd() > SB.settings.particles) return;
        const i = head; head = (head + 1) % N;
        P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; V[i * 3] = vx; V[i * 3 + 1] = vy; V[i * 3 + 2] = vz;
        Cc[i * 3] = r; Cc[i * 3 + 1] = g; Cc[i * 3 + 2] = b; S[i] = size; L[i] = life; ML[i] = life; GR[i] = grow; DR[i] = drag; BU[i] = buoy; A0[i] = a; A[i] = a;
      },
      clear() { L.fill(0); A.fill(0); aA.needsUpdate = true; },
      update(dt) {
        for (let i = 0; i < N; i++) {
          if (L[i] <= 0) { A[i] = 0; continue; }
          L[i] -= dt;
          if (L[i] <= 0) { A[i] = 0; continue; }
          const k = Math.exp(-DR[i] * dt), o = i * 3;
          V[o] *= k; V[o + 1] = V[o + 1] * k + BU[i] * dt; V[o + 2] *= k;
          P[o] += V[o] * dt; P[o + 1] += V[o + 1] * dt; P[o + 2] += V[o + 2] * dt;
          if (P[o + 1] < .3) { P[o + 1] = .3; V[o + 1] = Math.abs(V[o + 1]) * .2; }
          S[i] += GR[i] * dt;
          A[i] = A0[i] * Math.min(1, (L[i] / ML[i]) * 2.2);
        }
        aP.needsUpdate = aC.needsUpdate = aS.needsUpdate = aA.needsUpdate = true;
      }
    };
  }
  const FX = SB.FX = { fire: PSys(3200, true), smoke: PSys(4000, false), shake: 0 };
  FX.puff = (x, y, z, s = 1, tint) => {
    const c = tint || (.66 + rnd() * .14);
    FX.smoke.emit(x, y, z, (rnd() - .5) * 6, rnd() * 3, (rnd() - .5) * 6, c, c * .96, c * .9, (5 + rnd() * 5) * s, 2.5 + rnd() * 2.5, 4 * s, .8, .6, .75);
  };
  const flash = new THREE.PointLight(col('#ffb070'), 0, 170, 1.6);
  scene.add(flash); FX.flash = flash;
  FX.boom = (p, power) => {
    const { fire, smoke } = FX;
    for (let i = 0; i < 26 * power; i++) {
      const a = rnd() * 6.28, u = rnd() * 2 - 1, s = (8 + rnd() * 22) * power, r = Math.sqrt(1 - u * u);
      fire.emit(p.x, p.y, p.z, Math.cos(a) * r * s, Math.abs(u) * s + 4, Math.sin(a) * r * s, 1, .55 + rnd() * .3, .15, (3 + rnd() * 4) * power, .5 + rnd() * .6, 6 * power, 2.5, 6);
    }
    for (let i = 0; i < 18 * power; i++) {
      const c = .22 + rnd() * .2;
      smoke.emit(p.x + (rnd() - .5) * 3, p.y + rnd() * 2, p.z + (rnd() - .5) * 3, (rnd() - .5) * 14 * power, 4 + rnd() * 8, (rnd() - .5) * 14 * power, c, c, c, (6 + rnd() * 6) * power, 3 + rnd() * 3, 5 * power, 1, 3, .85);
    }
    for (let i = 0; i < 24; i++) fire.emit(p.x, p.y, p.z, (rnd() - .5) * 60, rnd() * 40, (rnd() - .5) * 60, 1, .85, .5, .6, .7 + rnd() * .5, 0, .5, -15);
    flash.position.copy(p); flash.intensity = Math.max(flash.intensity, 5 * power);
  };
  FX.glass = (x, y, z, n = 6) => {
    for (let i = 0; i < n; i++) FX.fire.emit(x + (rnd() - .5) * 4, y + (rnd() - .5) * 3, z + (rnd() - .5) * 4, (rnd() - .5) * 18, rnd() * 8, (rnd() - .5) * 18, .75, .9, 1, .35 + rnd() * .3, .7 + rnd() * .6, 0, .4, -18, .9);
  };

  // expanding rings (shockwaves, sonic booms)
  const rings = [];
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(new THREE.RingGeometry(.86, 1, 64), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false }));
    m.visible = false; m.renderOrder = 4; scene.add(m); rings.push({ m, t: 0, dur: 1, s0: 1, s1: 10, a: .8 });
  }
  let ringI = 0; const _z = new V3(0, 0, 1);
  FX.ring = (p, normal, s0, s1, dur, a = .8, color = 0xffffff) => {
    const r = rings[ringI]; ringI = (ringI + 1) % rings.length;
    r.m.position.copy(p); r.m.quaternion.setFromUnitVectors(_z, normal);
    r.m.material.color.set(color); r.t = 0; r.dur = dur; r.s0 = s0; r.s1 = s1; r.a = a; r.m.visible = true;
  };
  FX.updateRings = dt => {
    for (const r of rings) {
      if (!r.m.visible) continue;
      r.t += dt; const k = r.t / r.dur;
      if (k >= 1) { r.m.visible = false; continue; }
      const s = lerp(r.s0, r.s1, 1 - Math.pow(1 - k, 3)); r.m.scale.set(s, s, s);
      r.m.material.opacity = r.a * (1 - k);
    }
  };
  const cone = FX.cone = new THREE.Mesh(new THREE.ConeGeometry(2.6, 6, 32, 1, true), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
  cone.geometry.translate(0, -3, 0); cone.renderOrder = 4; scene.add(cone);

  // craters
  const decals = FX.decals = new THREE.Group(); scene.add(decals);
  const craterMat = new THREE.MeshBasicMaterial({ color: col('#2c241d'), transparent: true, opacity: .82, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  FX.crater = (x, z, r) => {
    const g = new THREE.CircleGeometry(r, 14), pa = g.attributes.position;
    for (let i = 1; i < pa.count; i++) { const k = .75 + rnd() * .45; pa.setX(i, pa.getX(i) * k); pa.setY(i, pa.getY(i) * k); }
    const m = new THREE.Mesh(g, craterMat); m.rotation.x = -Math.PI / 2; m.rotation.z = rnd() * 6; m.position.set(x, .08, z);
    decals.add(m);
    if (decals.children.length > 60) { const o = decals.children.shift(); o.geometry.dispose(); }
  };
  FX.clearDecals = () => { while (decals.children.length) decals.children.pop().geometry.dispose(); };

  /* ---------- audio ---------- */
  const au = SB.audio = { ctx: null };
  let noiseBuf = null, master = null, sfxG = null, windG = null, windF = null;
  au.init = () => {
    if (au.ctx) { if (au.ctx.state === 'suspended') au.ctx.resume(); return; }
    try {
      const AC = au.ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = AC.createGain(); master.connect(AC.destination);
      sfxG = AC.createGain(); sfxG.connect(master);
      noiseBuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
      const src = AC.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      windF = AC.createBiquadFilter(); windF.type = 'bandpass'; windF.frequency.value = 300; windF.Q.value = .6;
      windG = AC.createGain(); windG.gain.value = 0;
      src.connect(windF); windF.connect(windG); windG.connect(master); src.start();
      au.apply();
    } catch (e) { au.ctx = null; }
  };
  au.apply = () => { if (!au.ctx) return; master.gain.value = SB.settings.master; sfxG.gain.value = SB.settings.sfx; };
  au.wind = (speed, on) => { if (!windG) return; windG.gain.value = on ? clamp(speed / 300, 0, 1) * .5 * SB.settings.wind : 0; windF.frequency.value = 200 + speed * 6; };
  let vol = () => 1;
  au.setDistance = fn => { vol = fn; };
  function noiseHit(v, f0, f1, dur, type = 'lowpass') {
    const AC = au.ctx; if (!AC || v < .01) return;
    const t = AC.currentTime, s = AC.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = .7 + rnd() * .6;
    const f = AC.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = AC.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
    s.connect(f); f.connect(g); g.connect(sfxG); s.start(t, rnd()); s.stop(t + dur);
  }
  function tone(v, f0, f1, dur, type = 'sine') {
    const AC = au.ctx; if (!AC || v < .01) return;
    const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
    o.connect(g); g.connect(sfxG); o.start(t); o.stop(t + dur);
  }
  au.boom = (v = 1, p) => { v *= vol(p); noiseHit(v, 1800, 50, 1.6); tone(v * .9, 110, 28, 1); };
  au.crunch = (v = .5, p) => { v *= vol(p); noiseHit(v * .7, 2500, 200, .35, 'bandpass'); tone(v * .35, 140, 50, .2); };
  au.rumble = (v = .8, p) => { v *= vol(p); noiseHit(v, 500, 40, 3.5); tone(v * .7, 60, 25, 2.5); };
  au.whoosh = () => noiseHit(.35, 400, 2400, .35, 'bandpass');
  au.sonic = () => { noiseHit(1, 3000, 60, 1.2); tone(1, 160, 30, .7); };
  au.ring = () => { tone(.25, 880, 1320, .25, 'triangle'); tone(.18, 1320, 1760, .3, 'sine'); };
  // invasion: energy weapons, shield, sirens. p = where it happens (quieter with distance)
  au.laser = (v = .3, p) => { v *= vol(p); tone(v * .5, 1500 + rnd() * 300, 320, .14, 'sawtooth'); tone(v * .5, 900, 180, .16, 'square'); };
  au.plasma = (v = .4, p) => { v *= vol(p); tone(v, 220, 70, .4, 'sawtooth'); noiseHit(v * .5, 900, 200, .3, 'bandpass'); };
  au.shield = (v = .5, p) => { v *= vol(p); tone(v, 340, 720, .3, 'triangle'); tone(v * .7, 510, 1080, .4, 'sine'); noiseHit(v * .3, 3000, 900, .25, 'bandpass'); };
  au.hurt = (v = .5) => { noiseHit(v, 900, 120, .18); tone(v * .8, 190, 70, .2, 'square'); };
  au.charge = (v = .5, dur = 1.6, p) => { v *= vol(p); tone(v * .5, 70, 620, dur, 'sawtooth'); tone(v * .4, 140, 1240, dur, 'sine'); };
  au.power = (v = .8, p) => { v *= vol(p); tone(v, 900, 40, 1.8, 'sawtooth'); noiseHit(v * .6, 4000, 80, 1.6); };
  au.siren = (v = .16) => { const AC = au.ctx; if (!AC) return; const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain(); o.type = 'triangle';
    for (let i = 0; i < 3; i++) { o.frequency.setValueAtTime(420, t + i * 1.1); o.frequency.linearRampToValueAtTime(840, t + i * 1.1 + .55); o.frequency.linearRampToValueAtTime(420, t + i * 1.1 + 1.1); }
    g.gain.setValueAtTime(v, t); g.gain.setValueAtTime(v, t + 2.9); g.gain.linearRampToValueAtTime(.0001, t + 3.3); o.connect(g); g.connect(sfxG); o.start(t); o.stop(t + 3.35); };
  au.ui = () => tone(.12, 620, 900, .08, 'triangle');
  au.beep = (hi) => tone(.25, hi ? 1200 : 700, hi ? 1200 : 700, hi ? .5 : .18, 'square');

  /* ---------- quality / resize ---------- */
  // The canvas fills the visible page, so its laid-out size stays right while mobile browsers show or hide their bars.
  const view = { z: 1, x: 0, y: 0 }, _sz = new THREE.Vector2();
  function applyView() {
    const { x: w, y: h } = renderer.getSize(_sz), { z, x, y } = view;
    if (z === 1 && !x && !y) { if (camera.view && camera.view.enabled) camera.clearViewOffset(); return; }
    camera.setViewOffset(w, h, w / 2 - (w / 2 + x) / z, h / 2 - (h / 2 + y) / z, w / z, h / z);
  }
  // zoom the picture by z and move its centre by x, y pixels without touching the game camera (menus and portrait play)
  SB.frameView = (z = 1, x = 0, y = 0) => { if (z === view.z && x === view.x && y === view.y) return; view.z = z; view.x = x; view.y = y; applyView(); };
  SB.resize = () => {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    renderer.getSize(_sz); if (_sz.x !== w || _sz.y !== h) renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix(); applyView();
    const fx = document.getElementById('fx'); if (fx.width !== w || fx.height !== h) { fx.width = w; fx.height = h; }
  };
  addEventListener('resize', SB.resize);
  let shadowSize = 0;
  SB.applySettings = () => {
    const s = SB.settings;
    const q = { low: { pr: .75, sh: 0, fog: 1150 }, medium: { pr: 1, sh: 1024, fog: 1450 }, high: { pr: Math.min(devicePixelRatio || 1, 1.5), sh: 2048, fog: 1750 } }[s.quality] || { pr: 1, sh: 1024, fog: 1450 };
    if (DEV.coarse) { // small dense screens: 0.75x looks blurry, but the full 3x of a phone is far too many pixels
      const dpr = devicePixelRatio || 1, px = innerWidth * innerHeight, cap = { low: .7e6, medium: 1.1e6, high: 2e6 }[s.quality] || 1.1e6;
      q.pr = Math.min(dpr, { low: 1.1, medium: 1.5, high: 2 }[s.quality] || 1.5, Math.sqrt(cap / px));
    }
    renderer.setPixelRatio(clamp(q.pr * s.renderScale, .5, 2));
    const want = s.shadows && q.sh ? q.sh : 0;
    if (want !== shadowSize) {
      const toggled = !!want !== !!shadowSize;
      shadowSize = want;
      renderer.shadowMap.enabled = !!want; sun.castShadow = !!want;
      if (want) { sun.shadow.mapSize.set(want, want); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
      if (toggled) scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => m.needsUpdate = true); });
    }
    scene.fog.far = q.fog * s.drawDist; scene.fog.near = Math.min(320, scene.fog.far * .25);
    au.apply();
    // weather and time of day come from the sky module (sky.js); ignore names it doesn't offer
    const Sky = SB.Sky;
    if (Sky) {
      if (Sky.setWeather && (!Sky.weathers || Sky.weathers.includes(s.weather))) Sky.setWeather(s.weather);
      if (Sky.setTime && (!Sky.times || Sky.times.includes(s.time))) Sky.setTime(s.time);
    }
    SB.resize();
  };
})();

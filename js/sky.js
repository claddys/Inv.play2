/* Skybreaker — sky: sky dome, sun & moon, layered clouds, weather (rain, storms, fog), time of day.  OWNER: npc, traffic & environment agent */
(() => {
  const SB = window.SB, U = SB.U, { V3, rnd, col, cnv, clamp, lerp, sstep } = U;
  const scene = SB.scene, renderer = SB.renderer, sunDir = SB.sunDir, sun = SB.sun, hemi = SB.hemi;
  const _v = new V3(), _c = new THREE.Color();

  /* shared uniforms other modules read (npc.js: street lamps, headlights, signals) */
  const SU = {
    night: { value: 0 },   // 0 day .. 1 full night (stars, window lights)
    lamp: { value: 0 },    // street lamp / headlight glow 0..1 (on from dusk, and in dark weather)
    time: { value: 0 },    // seconds, for flicker / sirens
    wet: { value: 0 },     // ground wetness 0..1
    flash: { value: 0 },   // lightning flash 0..1
  };

  /* =================== presets =================== */
  const dirOf = (az, el) => { az *= Math.PI / 180; el *= Math.PI / 180; return new V3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)); };
  const P = (o) => {
    const r = {};
    for (const k in o) r[k] = typeof o[k] === 'string' ? col(o[k]) : Array.isArray(o[k]) ? dirOf(o[k][0], o[k][1]) : o[k];
    return r;
  };
  // colours are sRGB hex here (converted to linear); directions are [azimuth, elevation] in degrees
  const TIMES = {
    dawn: P({ sun: [62, 9], moon: [240, 30], zen: '#4a6aa6', hor: '#efc4a4', gnd: '#6f6a6a', sunCol: '#ffc290', sunI: 1.05, hSky: '#cfc6dc', hGnd: '#6c5f58', hI: .55,
      cLit: '#ffdcc0', cShade: '#8e8aa2', glow: '#ffb27a', stars: .08, lamp: .35, win: .35, haze: 1.6 }),
    day: P({ sun: [127, 46], moon: [300, 20], zen: '#2c6bcd', hor: '#bed3e6', gnd: '#8f9399', sunCol: '#fff3df', sunI: 1.45, hSky: '#dbe8fa', hGnd: '#7d7366', hI: .62,
      cLit: '#ffffff', cShade: '#aab7c8', glow: '#fff0d0', stars: 0, lamp: 0, win: 0, haze: .7 }),
    dusk: P({ sun: [205, 6], moon: [40, 25], zen: '#2a3b78', hor: '#f09a6c', gnd: '#5d5258', sunCol: '#ff9a5c', sunI: .9, hSky: '#aa9cc6', hGnd: '#54463f', hI: .46,
      cLit: '#ffb48c', cShade: '#6a5c80', glow: '#ff8a4a', stars: .15, lamp: .85, win: .75, haze: 1.9 }),
    night: P({ sun: [150, 52], moon: [150, 52], zen: '#04070f', hor: '#1a2640', gnd: '#10131a', sunCol: '#9db6ee', sunI: .34, hSky: '#3a4d78', hGnd: '#14151b', hI: .34,
      cLit: '#4a5878', cShade: '#161c2a', glow: '#2a3550', stars: 1, lamp: 1, win: 1, haze: .3 }),
  };
  const TIME_NAMES = ['dawn', 'day', 'dusk', 'night'];
  const WEATHERS = {
    clear: { cover: .2, puff: .6, dark: 0, fogK: 1, sunK: 1, grey: 0, rain: 0, bolt: 0, wind: .6, fogNear: 1 },
    cloudy: { cover: .48, puff: 1, dark: .08, fogK: .9, sunK: .85, grey: .12, rain: 0, bolt: 0, wind: .9, fogNear: 1 },
    overcast: { cover: .92, puff: .75, dark: .45, fogK: .62, sunK: .3, grey: .6, rain: 0, bolt: 0, wind: 1, fogNear: .6 },
    rain: { cover: .98, puff: .65, dark: .6, fogK: .45, sunK: .2, grey: .72, rain: .75, bolt: 0, wind: 1.4, fogNear: .3 },
    storm: { cover: 1, puff: .7, dark: .8, fogK: .34, sunK: .1, grey: .82, rain: 1, bolt: 1, wind: 2.4, fogNear: .2 },
    fog: { cover: .55, puff: .15, dark: .22, fogK: .13, sunK: .45, grey: .7, rain: 0, bolt: 0, wind: .3, fogNear: 0 },
  };

  // current (blended) state
  const cloneP = p => { const r = {}; for (const k in p) r[k] = p[k] && p[k].clone ? p[k].clone() : Array.isArray(p[k]) ? p[k].slice() : p[k]; return r; };
  const T = cloneP(TIMES.day), Tt = cloneP(TIMES.day);
  const Wc = Object.assign({}, WEATHERS.clear);
  let weatherName = 'clear', timeName = 'day', Wt = WEATHERS.clear, started = false, snap = true;
  let cycle = false, clock = .45;
  function lerpP(a, b, k) {
    for (const key in b) {
      const v = b[key];
      if (typeof v === 'number') a[key] += (v - a[key]) * k;
      else if (v && v.isColor) a[key].lerp(v, k);
      else if (v && v.isVector3) { a[key].lerp(v, k).normalize(); }
    }
  }
  function blendInto(out, a, b, k) { for (const key in a) { const x = a[key], y = b[key]; if (typeof x === 'number') out[key] = x + (y - x) * k; else if (x && x.isColor) out[key].copy(x).lerp(y, k); else if (x && x.isVector3) out[key].copy(x).lerp(y, k).normalize(); } }

  /* =================== sky dome =================== */
  const SKY_V = 'varying vec3 vP;void main(){vP=position;vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position=p.xyww;}';
  const SKY_F = `
uniform vec3 uZen,uHor,uGnd,uSun,uSunCol,uGlow,uMoon;uniform float uSunVis,uStars,uFlash,uTime,uHaze;varying vec3 vP;
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
void main(){
  vec3 d=normalize(vP);float h=d.y;
  vec3 c=mix(uHor,uZen,pow(clamp(h,0.,1.),.55));
  float s=max(dot(d,uSun),0.);
  float lowSun=1.-clamp(uSun.y*2.5,0.,1.);
  c+=uGlow*(pow(s,6.)*.22+pow(s,40.)*.35)*uHaze*(1.-.6*clamp(h*1.5,0.,1.))*uSunVis;
  c=mix(c,uHor,exp(-abs(h)*14.)*.5);
  c+=uGlow*exp(-abs(h)*9.)*pow(s,2.)*.25*lowSun*uSunVis;
  c+=uSunCol*smoothstep(.99955,.9998,s)*7.*uSunVis*step(0.,h);
  if(uStars>.01&&h>0.){
    vec3 q=d*230.;vec3 i=floor(q);vec3 f=fract(q)-.5;float r=h31(i);
    float st=step(.982,r)*smoothstep(.22,.02,length(f-(vec3(h31(i+7.),h31(i+13.),h31(i+29.))-.5)*.5));
    c+=vec3(.85,.9,1.)*st*uStars*smoothstep(0.,.2,h)*(.55+.45*sin(uTime*2.3+r*90.))*1.5;
    float m=dot(d,uMoon);
    c+=vec3(.92,.94,1.)*smoothstep(.9992,.99945,m)*uStars*1.4+vec3(.25,.33,.5)*pow(max(m,0.),120.)*uStars*.35;
  }
  c=mix(c,uGnd,smoothstep(0.,-.1,h));
  c+=uFlash*vec3(.55,.6,.75)*(.4+.6*clamp(h*2.,0.,1.));
  gl_FragColor=linearToOutputTexel(vec4(max(c,0.),1.));
}`;
  const skyU = {
    uZen: { value: T.zen.clone() }, uHor: { value: T.hor.clone() }, uGnd: { value: T.gnd.clone() }, uSun: { value: sunDir }, uSunCol: { value: new THREE.Color() },
    uGlow: { value: new THREE.Color() }, uMoon: { value: new V3(0, 1, 0) }, uSunVis: { value: 1 }, uStars: { value: 0 }, uFlash: SU.flash, uTime: SU.time, uHaze: { value: 1 },
  };
  const sky = SB.sky = new THREE.Mesh(new THREE.SphereGeometry(4600, 40, 20),
    new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, uniforms: skyU, vertexShader: SKY_V, fragmentShader: SKY_F }));
  sky.renderOrder = -3; sky.frustumCulled = false; scene.add(sky);

  /* =================== cloud noise (tileable fbm, built once) =================== */
  const NOISE = (() => {
    const N = 256, [c, g] = cnv(N, N), img = g.createImageData(N, N), acc = new Float32Array(N * N);
    let amp = 1, tot = 0;
    for (const cells of [4, 8, 16, 32, 64]) {
      const L = new Float32Array(cells * cells); for (let i = 0; i < L.length; i++) L[i] = rnd();
      const k = cells / N;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const fx = x * k, fy = y * k, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const x0 = ix % cells, x1 = (ix + 1) % cells, y0 = iy % cells, y1 = (iy + 1) % cells;
        const a = L[y0 * cells + x0], b = L[y0 * cells + x1], cc = L[y1 * cells + x0], d = L[y1 * cells + x1];
        acc[y * N + x] += amp * ((a + (b - a) * sx) * (1 - sy) + (cc + (d - cc) * sx) * sy);
      }
      tot += amp; amp *= .5;
    }
    for (let i = 0; i < N * N; i++) { const v = clamp((acc[i] / tot - .5) * 1.9 + .5, 0, 1) * 255; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    return t;
  })();

  /* =================== cloud deck (shader plane high above the city) =================== */
  const DECK_H = 760;
  const deckU = {
    uNoise: { value: NOISE }, uOff: { value: new THREE.Vector2() }, uCover: { value: .3 }, uDark: { value: 0 }, uSun: { value: sunDir },
    uLit: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uFogCol: { value: new THREE.Color() }, uCam: { value: new V3() }, uFlash: SU.flash, uAlpha: { value: 1 },
  };
  const deck = new THREE.Mesh(new THREE.PlaneGeometry(10400, 10400, 1, 1), new THREE.ShaderMaterial({
    uniforms: deckU, transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader: `uniform sampler2D uNoise;uniform vec2 uOff;uniform float uCover,uDark,uFlash,uAlpha;uniform vec3 uSun,uLit,uShade,uFogCol,uCam;varying vec3 vW;
float dens(vec2 p){return texture2D(uNoise,p).r*.58+texture2D(uNoise,p*2.7+vec2(.31,.17)).r*.29+texture2D(uNoise,p*6.3-vec2(.13,.41)).r*.13;}
void main(){
  vec2 p=vW.xz/3400.+uOff;
  float n=dens(p);
  float th=1.-uCover;
  float a=smoothstep(th-.02,th+.2,n);
  if(a<.004)discard;
  float n2=dens(p+uSun.xz*.012);
  float lit=clamp(.62+(n-n2)*5.5-a*.25,0.,1.);
  vec3 c=mix(uShade,uLit,lit);
  c=mix(c,uShade*.8,uDark*smoothstep(th,th+.45,n));
  float d=length(vW.xz-uCam.xz);
  c=mix(c,uFogCol,smoothstep(900.,4600.,d)*.75);
  c+=uFlash*vec3(.7,.75,.9)*a;
  gl_FragColor=linearToOutputTexel(vec4(c,a*uAlpha*(1.-smoothstep(3400.,5000.,d))));
}` }));
  deck.rotation.x = -Math.PI / 2; deck.renderOrder = -2; deck.frustumCulled = false; scene.add(deck);

  /* =================== cumulus sprites (layered billboards drifting with the wind) =================== */
  function puffTex(seed) {
    const W_ = 256, H_ = 160, [c, g] = cnv(W_, H_);
    const blobs = [];
    const n = 16 + (seed % 3) * 4;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), x = 40 + t * 176 + (rnd() - .5) * 26, base = 112;
      const r = (20 + rnd() * 26) * (1 - Math.abs(t - .5) * .9);
      blobs.push([x, base - r * (.55 + rnd() * .5), r]);
    }
    for (let i = 0; i < 7; i++) blobs.push([80 + rnd() * 96, 70 - rnd() * 25, 22 + rnd() * 18]);
    // shadowed body, then lit tops offset toward the sky
    for (const [x, y, r] of blobs) {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(190,198,212,1)'); gr.addColorStop(.7, 'rgba(198,205,218,.85)'); gr.addColorStop(1, 'rgba(205,212,225,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    for (const [x, y, r] of blobs) {
      const gr = g.createRadialGradient(x - r * .15, y - r * .3, 0, x - r * .15, y - r * .3, r * .85);
      gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(.6, 'rgba(250,252,255,.5)'); gr.addColorStop(1, 'rgba(250,252,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x - r * .15, y - r * .3, r * .85, 0, 7); g.fill();
    }
    // flat soft base
    const fb = g.createLinearGradient(0, 100, 0, 125); fb.addColorStop(0, 'rgba(0,0,0,0)'); fb.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = fb; g.fillRect(0, 100, W_, 60);
    const fs = g.createLinearGradient(0, 0, W_, 0); fs.addColorStop(0, 'rgba(0,0,0,1)'); fs.addColorStop(.12, 'rgba(0,0,0,0)'); fs.addColorStop(.88, 'rgba(0,0,0,0)'); fs.addColorStop(1, 'rgba(0,0,0,1)');
    g.fillStyle = fs; g.fillRect(0, 0, W_, H_);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  const PUFF_TEX = [0, 1, 2].map(puffTex);
  const NPUFF = 46, BOX = 8000;
  const puffs = [];
  const puffGroup = new THREE.Group(); scene.add(puffGroup);
  for (let i = 0; i < NPUFF; i++) {
    const m = new THREE.SpriteMaterial({ map: PUFF_TEX[i % 3], transparent: true, opacity: 0, fog: false, depthWrite: false, toneMapped: false });
    const s = new THREE.Sprite(m), k = 520 + rnd() * 900;
    s.scale.set(k, k * (.55 + rnd() * .15), 1); s.center.set(.5, .3); s.renderOrder = -1;
    puffs.push({ s, bx: (rnd() - .5) * BOX, bz: (rnd() - .5) * BOX, y: 380 + rnd() * 330, k, rank: rnd(), shade: .82 + rnd() * .18 });
    puffGroup.add(s);
  }
  const wrapD = (v, c) => { const d = v - c; return c + (d - Math.round(d / BOX) * BOX); };

  /* =================== rain (GPU streaks around the camera, world-anchored) =================== */
  const RMAX = 14000, RBOX = 90, RH = 55;
  const rain = (() => {
    const pos = new Float32Array(RMAX * 6), end = new Float32Array(RMAX * 2);
    for (let i = 0; i < RMAX; i++) {
      const x = rnd(), y = rnd(), z = rnd();
      pos.set([x, y, z, x, y, z], i * 6); end[i * 2] = 0; end[i * 2 + 1] = 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    const u = { uCam: { value: new V3() }, uTime: SU.time, uWind: { value: new THREE.Vector2(3, 1) }, uCol: { value: new THREE.Color() }, uAlpha: { value: .5 }, uLen: { value: .9 } };
    const m = new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, fog: false, toneMapped: false,
      vertexShader: `uniform vec3 uCam;uniform float uTime,uLen;uniform vec2 uWind;attribute float aEnd;varying float vA;
const float B=${RBOX.toFixed(1)},H=${RH.toFixed(1)},S=26.;
void main(){
  vec3 s=position;
  float ux=s.x*B+uTime*uWind.x, uz=s.z*B+uTime*uWind.y, uy=s.y*H-uTime*S;
  vec3 p=vec3(uCam.x+(fract((ux-uCam.x)/B)-.5)*B, uCam.y+(fract((uy-uCam.y)/H)-.5)*H, uCam.z+(fract((uz-uCam.z)/B)-.5)*B);
  vec3 v=normalize(vec3(uWind.x,-S,uWind.y));
  p-=v*uLen*aEnd*(1.+fract(s.x*91.7)*.6);
  float d=length(p-uCam);
  vA=step(0.,p.y)*(1.-smoothstep(B*.25,B*.5,d))*smoothstep(.5,2.5,d);
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`,
      fragmentShader: 'uniform vec3 uCol;uniform float uAlpha;varying float vA;void main(){if(vA<.01)discard;gl_FragColor=linearToOutputTexel(vec4(uCol,vA*uAlpha));}' });
    const l = new THREE.LineSegments(g, m); l.frustumCulled = false; l.renderOrder = 5; l.visible = false; scene.add(l);
    return { l, g, u };
  })();
  // splashes: little rings flashing on the ground near the camera
  const splash = (() => {
    const N = 1600, pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) pos.set([rnd(), rnd(), rnd()], i * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const u = { uCam: { value: new V3() }, uTime: SU.time, uCol: { value: new THREE.Color() }, uAlpha: { value: 0 }, uScale: { value: 600 } };
    const m = new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, fog: false, toneMapped: false,
      vertexShader: `uniform vec3 uCam;uniform float uTime,uScale;varying float vA;
void main(){vec3 s=position;float B=40.;float t=fract(s.y+uTime*1.7);float cyc=floor(s.y+uTime*1.7);
  float ox=fract(s.x+cyc*.618),oz=fract(s.z+cyc*.381);
  vec3 p=vec3(uCam.x+(fract(ox-uCam.x/B)-.5)*B,.06,uCam.z+(fract(oz-uCam.z/B)-.5)*B);
  vec4 mv=viewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;
  vA=(1.-t)*step(uCam.y,60.)*(1.-smoothstep(10.,20.,length(p.xz-uCam.xz)));
  gl_PointSize=(.15+t*.35)*uScale/max(-mv.z,.5);}`,
      fragmentShader: 'uniform vec3 uCol;uniform float uAlpha;varying float vA;void main(){vec2 d=gl_PointCoord-.5;float r=length(d)*2.;float ring=smoothstep(.6,.85,r)*(1.-smoothstep(.85,1.,r));if(ring*vA<.01)discard;gl_FragColor=linearToOutputTexel(vec4(uCol,ring*vA*uAlpha));}' });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.visible = false; pts.renderOrder = 5; scene.add(pts);
    return { pts, u };
  })();

  /* =================== lightning =================== */
  const BOLT_N = 3 * 26;
  const bolt = (() => {
    const g = new THREE.BufferGeometry(), pos = new Float32Array(BOLT_N * 2 * 3), idx = [];
    for (let b = 0; b < 3; b++) for (let i = 0; i < 25; i++) { const a = (b * 26 + i) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.3, 3), transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 6; scene.add(mesh);
    return { mesh, pos, g, t: 0, next: 6 };
  })();
  const _p0 = new V3(), _p1 = new V3(), _side = new V3(), _toC = new V3();
  function strike(cam) {
    const a = rnd() * 6.283, r = 250 + rnd() * 1300;
    const gx = cam.x + Math.cos(a) * r, gz = cam.z + Math.sin(a) * r;
    const P0 = bolt.pos;
    const ribbon = (b, x0, y0, z0, x1, y1, z1, w, jit) => {
      let px = x0, py = y0, pz = z0;
      for (let i = 0; i < 26; i++) {
        const t = i / 25;
        const tx = lerp(x0, x1, t) + (i && i < 25 ? (rnd() - .5) * jit : 0), ty = lerp(y0, y1, t), tz = lerp(z0, z1, t) + (i && i < 25 ? (rnd() - .5) * jit : 0);
        _toC.set(cam.x - tx, cam.y - ty, cam.z - tz).normalize();
        _side.set(tx - px, ty - py, tz - pz); if (_side.lengthSq() < 1e-6) _side.set(0, -1, 0);
        _side.cross(_toC).normalize().multiplyScalar(w * (1 - t * .6));
        const o = (b * 26 + i) * 6;
        P0[o] = tx - _side.x; P0[o + 1] = ty - _side.y; P0[o + 2] = tz - _side.z; P0[o + 3] = tx + _side.x; P0[o + 4] = ty + _side.y; P0[o + 5] = tz + _side.z;
        px = tx; py = ty; pz = tz;
      }
    };
    const top = DECK_H - 60;
    ribbon(0, gx + (rnd() - .5) * 200, top, gz + (rnd() - .5) * 200, gx, 0, gz, 2.6, 70);
    const by = top * (.4 + rnd() * .3);
    ribbon(1, gx + (rnd() - .5) * 80, by + 120, gz + (rnd() - .5) * 80, gx + (rnd() - .5) * 260, by - 160, gz + (rnd() - .5) * 260, 1.3, 50);
    ribbon(2, gx + (rnd() - .5) * 120, top, gz + (rnd() - .5) * 120, gx + (rnd() - .5) * 300, by, gz + (rnd() - .5) * 300, 1, 40);
    bolt.g.attributes.position.needsUpdate = true;
    bolt.mesh.visible = true; bolt.t = .32;
    SU.flash.value = 1;
    const delay = r / 343;
    const au = SB.audio;
    if (au && au.ctx) setTimeout(() => { if (au.rumble) au.rumble(clamp(1.1 - r / 1800, .25, .9)); }, delay * 1000);
  }

  /* =================== rain ambience (procedural noise, only once audio is running) =================== */
  let rainAudio = null;
  function rainSound(v) {
    const au = SB.audio, AC = au && au.ctx;
    if (!AC) return;
    if (!rainAudio) {
      if (v < .01) return;
      const buf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
      const src = AC.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = AC.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 900;
      const f2 = AC.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = 7000;
      const g = AC.createGain(); g.gain.value = 0;
      src.connect(f); f.connect(f2); f2.connect(g); g.connect(AC.destination); src.start();
      rainAudio = g;
    }
    const s = SB.settings, playing = SB.G && SB.G.st && !SB.G.st.paused;
    rainAudio.gain.value = playing ? v * .1 * (s.master == null ? 1 : s.master) * (s.sfx == null ? 1 : s.sfx) : 0;
  }

  /* =================== environment maps per time of day (reflections in paint and glass) =================== */
  const envCache = {};
  function envFor(name, overcast) {
    const key = name + (overcast ? '_o' : '');
    if (envCache[key]) return envCache[key];
    const raw = { dawn: ['#5878b0', '#d6bfb6', '#efc4a4', '#7a6e68', '#585250'], day: ['#4b7fc4', '#a9c1d8', '#c6d6e4', '#8a857c', '#5e5a54'],
      dusk: ['#2f4282', '#b9879a', '#f09a6c', '#5a4a4a', '#3a3434'], night: ['#060a16', '#1b2640', '#2a3550', '#141519', '#0c0c10'] }[name];
    const [ec, eg] = cnv(256, 128), gr = eg.createLinearGradient(0, 0, 0, 128);
    let cs = raw;
    if (overcast) cs = raw.map((h, i) => { const c = new THREE.Color(h), l = c.r * .3 + c.g * .55 + c.b * .15; c.lerp(new THREE.Color(l, l, l * 1.05), .75).multiplyScalar(i < 3 ? .8 : .9); return '#' + c.getHexString(); });
    gr.addColorStop(0, cs[0]); gr.addColorStop(.42, cs[1]); gr.addColorStop(.5, cs[2]); gr.addColorStop(.53, cs[3]); gr.addColorStop(1, cs[4]);
    eg.fillStyle = gr; eg.fillRect(0, 0, 256, 128);
    if (!overcast && name !== 'night') {
      const d = TIMES[name].sun, u = ((Math.atan2(d.z, d.x) / (Math.PI * 2)) + 1) % 1 * 256, v = (.5 - Math.asin(d.y) / Math.PI) * 128;
      const sg = eg.createRadialGradient(u, v, 0, u, v, 26); sg.addColorStop(0, 'rgba(255,240,215,1)'); sg.addColorStop(1, 'rgba(255,240,215,0)');
      eg.fillStyle = sg; eg.fillRect(0, 0, 256, 128);
    }
    const et = new THREE.CanvasTexture(ec); et.encoding = THREE.sRGBEncoding; et.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(renderer);
    const tex = pm.fromEquirectangular(et).texture; et.dispose(); pm.dispose();
    return (envCache[key] = tex);
  }
  if (SB.envTex) envCache.day = SB.envTex;
  let envKey = 'day';

  /* =================== shadows follow the (moving) sun: rebuild the light-space basis when sunDir changes =================== */
  {
    const lR = new V3(), lU = new V3(), last = new V3(), up = new V3(0, 1, 0);
    SB.updateSun = c => {
      if (!last.equals(sunDir)) { last.copy(sunDir); lR.crossVectors(up, sunDir).normalize(); lU.crossVectors(sunDir, lR).normalize(); }
      const SHR = sun.shadow.camera.right, tx = 2 * SHR / sun.shadow.mapSize.x;
      const a = Math.round(c.dot(lR) / tx) * tx, b = Math.round(c.dot(lU) / tx) * tx, d = c.dot(sunDir);
      sun.target.position.copy(lR).multiplyScalar(a).addScaledVector(lU, b).addScaledVector(sunDir, d);
      sun.position.copy(sun.target.position).addScaledVector(sunDir, 650);
    };
  }

  /* =================== wet ground & lit windows (patch other modules' materials at run time, defensively) =================== */
  let wetApplied = -1;
  function applyWet(k) {
    if (Math.abs(k - wetApplied) < .01) return;
    wetApplied = k;
    const W = SB.W; if (!W) return;
    const list = (W.groundMaterials || []).concat(W.matRoof ? [W.matRoof] : []);
    for (const m of list) {
      if (!m || !m.color) continue;
      const o = m.userData.skyDry || (m.userData.skyDry = { c: m.color.clone(), r: m.roughness, e: m.envMapIntensity == null ? 1 : m.envMapIntensity });
      m.color.copy(o.c).multiplyScalar(1 - .38 * k);
      if (m.roughness != null) m.roughness = lerp(o.r, Math.min(o.r, .28), k);
      m.envMapIntensity = o.e + k * .9;
    }
  }
  const winU = { value: 0 };
  let winPatched = false;
  function applyWindows(k) {
    const W = SB.W; if (!W) return;
    if (W.setNightLights) { W.setNightLights(k); return; }
    if (winPatched || k < .02) { winU.value = k; return; }
    const m = W.matSide;
    if (!m || !m.isMeshStandardMaterial) return;
    winPatched = true;
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = function (sh, r) {
      if (prev) prev.call(this, sh, r);
      sh.uniforms.uWinK = winU;
      sh.fragmentShader = 'uniform float uWinK;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ vec3 a=diffuseColor.rgb; float lit=smoothstep(.62,.85,a.r)*smoothstep(.22,.42,a.r-a.b);
  totalEmissiveRadiance+=vec3(1.,.78,.45)*lit*uWinK*1.6; }`);
    };
    const pk = m.customProgramCacheKey;
    m.customProgramCacheKey = function () { return (pk ? pk.call(this) : '') + 'skyWin'; };
    m.needsUpdate = true;
    winU.value = k;
  }

  /* =================== update =================== */
  let lastNow = performance.now(), fogFar = -1, fogNear = -1, baseFar = scene.fog.far, baseNear = scene.fog.near, wet = 0, boltT = 0;
  const flashH = { v: 0 };
  const lum = c => c.r * .3 + c.g * .55 + c.b * .15;
  const greyed = (out, c, g, dark) => { const l = lum(c); out.copy(c).lerp(_c.setRGB(l, l * 1.02, l * 1.08), g).multiplyScalar(1 - dark); return out; };
  const hor = new THREE.Color(), zen = new THREE.Color(), gnd = new THREE.Color();
  const windOff = new THREE.Vector2(), CYC = [[0, 'night'], [.19, 'night'], [.27, 'dawn'], [.36, 'day'], [.64, 'day'], [.73, 'dusk'], [.81, 'night'], [1, 'night']];

  function update(cam, _dt) {
    const now = performance.now();
    let dt = clamp((now - lastNow) / 1000, 0, .1); lastNow = now;
    if (!started) { started = true; dt = 10; }
    if (snap) { dt = 10; snap = false; }
    SU.time.value = (SU.time.value + dt) % 3600;
    // targets
    if (cycle) {
      clock = (clock + dt / 720) % 1;
      let i = 0; while (i < CYC.length - 2 && clock > CYC[i + 1][0]) i++;
      const [t0, a] = CYC[i], [t1, b] = CYC[i + 1];
      blendInto(Tt, TIMES[a], TIMES[b], sstep(t0, t1, clock));
    }
    const kT = 1 - Math.exp(-dt * (cycle ? 4 : .9)), kW = 1 - Math.exp(-dt * .6);
    lerpP(T, Tt, kT);
    for (const k in Wt) Wc[k] += (Wt[k] - Wc[k]) * kW;
    const dark = Wc.dark, grey = Wc.grey;

    // sun / moon light
    sunDir.copy(T.sun);
    if (sunDir.y < .12) { sunDir.y = .12; sunDir.normalize(); }
    const flash = SU.flash.value;
    sun.color.copy(T.sunCol).lerp(_c.setRGB(.8, .82, .88), grey * .6);
    sun.intensity = T.sunI * lerp(1, Wc.sunK, 1) + flash * 1.5;
    greyed(hemi.color, T.hSky, grey * .7, dark * .35);
    hemi.groundColor.copy(T.hGnd).multiplyScalar(1 - dark * .3);
    hemi.intensity = T.hI * (1 + grey * .25 - dark * .15) + flash * 2.2;

    // sky colours
    greyed(zen, T.zen, grey, dark * .55);
    greyed(hor, T.hor, grey * .9, dark * .4);
    greyed(gnd, T.gnd, grey, dark * .3);
    skyU.uZen.value.copy(zen); skyU.uHor.value.copy(hor); skyU.uGnd.value.copy(gnd);
    skyU.uSunCol.value.copy(T.sunCol); skyU.uGlow.value.copy(T.glow);
    skyU.uSunVis.value = clamp(1 - Wc.cover * 1.05 + .05, 0, 1) * (1 - T.stars);
    skyU.uStars.value = T.stars * clamp(1 - Wc.cover * 1.1, 0, 1);
    skyU.uMoon.value.copy(T.moon);
    skyU.uHaze.value = T.haze * (1 - grey * .8);
    scene.fog.color.copy(hor);
    if (renderer.getClearColor) renderer.setClearColor(hor);

    // fog distance: respect whatever applySettings wrote last
    if (scene.fog.far !== fogFar) baseFar = scene.fog.far;
    if (scene.fog.near !== fogNear) baseNear = scene.fog.near;
    scene.fog.far = fogFar = Math.max(120, baseFar * Wc.fogK);
    scene.fog.near = fogNear = Math.min(baseNear, scene.fog.far * .25) * Wc.fogNear;

    // night lights
    const lampK = clamp(T.lamp + dark * .55 * (1 - T.lamp), 0, 1);
    SU.lamp.value = lampK; SU.night.value = T.win;
    applyWindows(clamp(T.win + dark * .25, 0, 1));

    // environment reflections
    const tName = cycle ? TIME_NAMES.reduce((best, n) => (TIMES[n].sunI - T.sunI) ** 2 + (TIMES[n].lamp - T.lamp) ** 2 < (TIMES[best].sunI - T.sunI) ** 2 + (TIMES[best].lamp - T.lamp) ** 2 ? n : best, 'day') : timeName;
    const ek = tName + (dark > .35 ? '_o' : '');
    if (ek !== envKey) { envKey = ek; scene.environment = envFor(tName, dark > .35); }

    // clouds
    windOff.x += dt * Wc.wind * .0016; windOff.y += dt * Wc.wind * .0007;
    deckU.uOff.value.copy(windOff);
    deckU.uCover.value = Wc.cover; deckU.uDark.value = dark;
    greyed(deckU.uLit.value, T.cLit, grey * .8, dark * .55);
    greyed(deckU.uShade.value, T.cShade, grey * .6, dark * .45);
    deckU.uFogCol.value.copy(hor);
    deckU.uCam.value.copy(cam);
    deck.position.set(cam.x, DECK_H, cam.z);
    const above = clamp((cam.y - (DECK_H - 40)) / 60, 0, 1);
    deckU.uAlpha.value = 1 - above * .35;
    const puffCol = greyed(_c, T.cLit, grey * .7, dark * .5);
    const drift = SU.time.value * Wc.wind * 5.5;
    for (const p of puffs) {
      const x = wrapD(p.bx + drift, cam.x), z = wrapD(p.bz + drift * .45, cam.z);
      p.s.position.set(x, p.y, z);
      const dx = x - cam.x, dz = z - cam.z, dy = p.y - cam.y, d = Math.sqrt(dx * dx + dz * dz + dy * dy);
      const show = clamp((Wc.puff - p.rank * .9) * 3, 0, 1);
      const op = show * (1 - sstep(2600, 3900, d)) * sstep(p.k * .35, p.k * .8, d);
      p.s.visible = op > .01;
      p.s.material.opacity = op * .95;
      p.s.material.color.copy(puffCol).multiplyScalar(p.shade).lerp(hor, sstep(1000, 3600, d) * .55);
      if (flash > .05) p.s.material.color.addScalar(flash * .5);
    }

    // rain + wetness
    const rk = Wc.rain;
    rain.l.visible = rk > .02 && cam.y < DECK_H;
    if (rain.l.visible) {
      const n = Math.floor(RMAX * clamp(rk, 0, 1));
      rain.g.setDrawRange(0, n * 2);
      rain.u.uCam.value.copy(cam);
      rain.u.uWind.value.set(Wc.wind * 2.2, Wc.wind * .9);
      const rc = greyed(_c, T.hSky, .5, .1).multiplyScalar(.75 + T.sunI * .2);
      rain.u.uCol.value.copy(rc).addScalar(.08);
      rain.u.uAlpha.value = .32 + rk * .18;
      rain.u.uLen.value = .7 + rk * .6;
    }
    splash.pts.visible = rk > .1 && cam.y < 60;
    if (splash.pts.visible) { splash.u.uCam.value.copy(cam); splash.u.uCol.value.copy(rain.u.uCol.value); splash.u.uAlpha.value = rk * .6; splash.u.uScale.value = renderer.domElement.height / (2 * Math.tan((SB.camera.fov || 70) * Math.PI / 360)); }
    wet = clamp(wet + (rk > .1 ? dt * .12 * rk : -dt * .015), 0, 1);
    SU.wet.value = wet; applyWet(wet);
    rainSound(rk);

    // lightning
    SU.flash.value = Math.max(0, flash - dt * 5);
    if (bolt.t > 0) {
      bolt.t -= dt;
      bolt.mesh.material.opacity = bolt.t > 0 ? (.6 + .4 * Math.sin(bolt.t * 70)) : 0;
      if (bolt.t > .1 && rnd() < .2) SU.flash.value = Math.max(SU.flash.value, .7);
      if (bolt.t <= 0) bolt.mesh.visible = false;
    }
    if (Wc.bolt > .5 && Wt.bolt > .5) { boltT -= dt; if (boltT <= 0) { boltT = 3 + rnd() * 9; strike(cam); } }

    sky.position.copy(cam);
    flashH.v = SU.flash.value;
  }

  /* =================== public API =================== */
  SB.Sky = {
    U: SU,
    weathers: Object.keys(WEATHERS),
    times: TIME_NAMES.concat(['cycle']),
    update,
    get weather() { return weatherName; },
    get timeOfDay() { return cycle ? 'cycle' : timeName; },
    setWeather(name, instant) {
      if (!WEATHERS[name]) return false;
      weatherName = name; Wt = WEATHERS[name];
      if (instant || !started) { Object.assign(Wc, Wt); snap = true; }
      if (Wt.bolt) boltT = 2 + rnd() * 3;
      return true;
    },
    setTime(name, instant) {
      if (name === 'cycle') { if (!cycle) { cycle = true; const i = TIME_NAMES.indexOf(timeName); clock = [.25, .45, .75, .02][i < 0 ? 1 : i]; } return true; }
      if (!TIMES[name]) return false;
      cycle = false; timeName = name;
      blendInto(Tt, TIMES[name], TIMES[name], 0);
      if (instant || !started) { blendInto(T, TIMES[name], TIMES[name], 0); snap = true; }
      return true;
    },
    // 0..1 day clock for the 'cycle' mode (0 = midnight, .5 = noon)
    get clock() { return clock; }, set clock(v) { clock = ((v % 1) + 1) % 1; },
    strike: () => strike(SB.camera.position),
    get lamp() { return SU.lamp.value; }, get night() { return SU.night.value; }, get wet() { return SU.wet.value; },
  };
  SB.Sky.setWeather('clear', true); SB.Sky.setTime('day', true);
})();

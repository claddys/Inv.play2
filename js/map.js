/* Skybreaker — map: street network (avenues + streets, irregular blocks), land use (downtown towers, mid-rise, apartments,
   houses, industry, port), central park, pocket parks, civic plaza, stadium, parking lots, waterfront (promenade, beach,
   pier, bay), elevated rail corridor, ground surfaces, water, outskirts, building placement, race course, minimap.
   OWNER: map & buildings agent.  Contract: SB.W.map (see ARCHITECTURE.md). */
(() => {
  const SB = window.SB, C = SB.C, U = SB.U;
  const { V3, clamp, lerp, sstep, col, M, merge, cnv, noise } = U;
  const { CW, CH, GX, GY, GZ, HALF } = C;
  const W = SB.W = SB.W || {};
  const scene = SB.scene, texOf = W.texOf;
  const WL = typeof C.WATER === 'number' ? C.WATER : -1.6;   // bay water level (ground is y = 0)
  const PH = .15;                 // kerb height: sidewalks, lawns and plazas are raised pads
  const SB0 = -.12;               // pad side faces reach a little below the road
  const KB = .3;                  // kerb stone width
  const EDGE = HALF - 4;          // 796: the city's paved area ends here (outskirts beyond)
  const QUAY = 540, PQUAY = 560;  // promenade quay line, port quay line
  const CAPC = Math.min(C.MAXCELLS || 2e5, W.MAXC || 175000) - 3000;
  const DTX = 135, DTZ = -40;     // downtown centre
  const _m = new THREE.Matrix4(), _v = new V3(), _q = new THREE.Quaternion(), _s = new V3(), _c = new THREE.Color(), UP = U.UP;
  const PI = Math.PI;

  /* deterministic layout (buildings' own tint/setbacks still use Math.random) */
  let seed = 1;
  function R() { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
  const RR = (a, b) => a + R() * (b - a), RI = (a, b) => a + Math.floor(R() * (b - a + 1)), PK = a => a[Math.floor(R() * a.length)];
  const PKW = l => { let t = 0; for (const e of l) t += e[1]; let r = R() * t; for (const e of l) { r -= e[1]; if (r <= 0) return e[0]; } return l[0][0]; };
  const mr = Math.random;

  /* =================== street network =================== */
  // S: street (12 m kerb to kerb: 2 lanes + parking both sides, 4 m sidewalks). A: avenue (20 m: 4 lanes, painted median, parking, 5 m sidewalks)
  const RD = {
    S: { c: 6, sw: 4, lanes: [1.75], pk: 4.75, edge: 3.5, per: 18, cap: 6 },
    A: { c: 10, sw: 5, lanes: [2.75, 6.25], pk: 9, edge: 8, per: 30, cap: 10 },
  };
  // road centre lines (multiples of 5 so block interiors sit on the 5 m building grid)
  const XL = [[-790, 'S'], [-700, 'S'], [-610, 'S'], [-520, 'S'], [-430, 'A'], [-340, 'S'], [-250, 'S'], [-160, 'S'], [-60, 'A'], [40, 'S'], [130, 'S'], [220, 'S'], [310, 'A'], [420, 'S'], [530, 'S'], [650, 'S'], [790, 'S']];
  const ZL = [[-790, 'S'], [-700, 'S'], [-610, 'S'], [-520, 'S'], [-420, 'S'], [-300, 'A'], [-200, 'S'], [-110, 'S'], [-20, 'S'], [70, 'A'], [160, 'S'], [250, 'S'], [340, 'S'], [470, 'A']];
  const NXL = XL.length, NZL = ZL.length, BLVD = NZL - 1, RAILZ = -300;
  const SUPER = [
    { i0: 4, i1: 8, j0: 6, j1: 10, use: 'park' },
    { i0: 10, i1: 13, j0: 0, j1: 2, use: 'stadium' },
    { i0: 10, i1: 13, j0: 2, j1: 3, use: 'biglot' },
    { i0: 13, i1: 15, j0: 2, j1: 4, use: 'ind' },
    { i0: 14, i1: 16, j0: 6, j1: 8, use: 'ind' },
    { i0: 13, i1: 15, j0: 9, j1: 11, use: 'ind' },
    { i0: 13, i1: 16, j0: 12, j1: 13, use: 'port' },
  ];
  const xs = XL.map(() => ZL.slice(1).map(() => true));   // xs[i][j]: N-S road on line i between ZL[j] and ZL[j+1]
  const zs = ZL.map(() => XL.slice(1).map(() => true));   // zs[j][i]: E-W road on line j between XL[i] and XL[i+1]
  for (const S of SUPER) {
    for (let i = S.i0 + 1; i < S.i1; i++) for (let j = S.j0; j < S.j1; j++) xs[i][j] = false;
    for (let j = S.j0 + 1; j < S.j1; j++) for (let i = S.i0; i < S.i1; i++) zs[j][i] = false;
  }
  for (let i = 13; i < NXL - 1; i++) zs[BLVD][i] = false;   // the boulevard ends at the port gate
  xs[NXL - 1][12] = false;                                  // the east edge road ends at the port
  const hasX = (i, j) => (j > 0 && xs[i][j - 1]) || (j < NZL - 1 && xs[i][j]);
  const hasZ = (i, j) => (i > 0 && zs[j][i - 1]) || (i < NXL - 1 && zs[j][i]);
  const isJ = (i, j) => hasX(i, j) && hasZ(i, j);

  /* =================== shoreline =================== */
  const beachS = x => 536 + 11 * Math.sin(x / 61 + .7) + 5 * Math.sin(x / 23 + 2.1);
  const PIER = [[123, 540, 137, 700], [100, 700, 160, 718]];
  const COAST_E = [[796, 560], [1000, 560], [1250, 700], [1500, 1000], [1800, 1700], [2000, 3000], [2100, 6900]];
  const COAST_W = [[-1200, 620], [-1450, 900], [-1800, 1700], [-2000, 3000], [-2100, 6900]];
  function interpZ(pts, x) { // pts sorted by |x| ascending along the coast
    for (let k = 1; k < pts.length; k++) { const a = pts[k - 1], b = pts[k]; if ((x - a[0]) * (x - b[0]) <= 0) return lerp(a[1], b[1], (x - a[0]) / ((b[0] - a[0]) || 1)); }
    return pts[pts.length - 1][1];
  }
  function bayWater(x, z) {
    if (z < 480) return false;
    for (const p of PIER) if (x >= p[0] && x <= p[2] && z >= p[1] && z <= p[3]) return false;
    if (x < -EDGE) return x >= -1200 ? z > beachS(x) : z > interpZ(COAST_W, x);
    if (x > EDGE) return z > interpZ(COAST_E, x);
    if (x < -250) return z > beachS(x);
    if (x < 426) return z > QUAY;
    return z > PQUAY;
  }
  function beachH(x, z) {
    const d = z - beachS(x);
    if (d < -14) return PH;
    if (d < 0) return PH + (WL - PH) * Math.pow((d + 14) / 14, 1.6);
    return Math.max(-7, WL - d * .14);
  }

  /* =================== surface raster (1 m) =================== */
  const SN = Math.round(HALF * 2), SURF = new Uint8Array(SN * SN);
  const SNAME = ['void', 'road', 'sidewalk', 'grass', 'plaza', 'lot', 'water', 'sand', 'pier'];
  const S_ROAD = 1, S_SIDE = 2, S_GRASS = 3, S_PLAZA = 4, S_LOT = 5, S_WATER = 6, S_SAND = 7, S_PIER = 8;
  function sRect(x0, z0, x1, z1, v) {
    const a = clamp(Math.round(x0 + HALF), 0, SN), b = clamp(Math.round(x1 + HALF), 0, SN), c0 = clamp(Math.round(z0 + HALF), 0, SN), d = clamp(Math.round(z1 + HALF), 0, SN);
    for (let z = c0; z < d; z++) SURF.fill(v, z * SN + a, z * SN + b);
  }
  function sDisc(x, z, r, v, only) {
    const x0 = Math.max(0, Math.floor(x - r + HALF)), x1 = Math.min(SN - 1, Math.ceil(x + r + HALF)), z0 = Math.max(0, Math.floor(z - r + HALF)), z1 = Math.min(SN - 1, Math.ceil(z + r + HALF));
    for (let zz = z0; zz <= z1; zz++) for (let xx = x0; xx <= x1; xx++) {
      const dx = xx + .5 - HALF - x, dz = zz + .5 - HALF - z;
      if (dx * dx + dz * dz <= r * r && (!only || SURF[zz * SN + xx] === only)) SURF[zz * SN + xx] = v;
    }
  }
  function sLine(pts, r, v, only) { for (let k = 1; k < pts.length; k++) { const a = pts[k - 1], b = pts[k], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.2); for (let t = 0; t <= n; t++) sDisc(lerp(a[0], b[0], t / n), lerp(a[1], b[1], t / n), r, v, only); } }
  const sAt = (x, z) => { const ix = Math.floor(x + HALF), iz = Math.floor(z + HALF); return ix < 0 || iz < 0 || ix >= SN || iz >= SN ? -1 : SURF[iz * SN + ix]; };

  /* =================== contract object (fields exist at load time) =================== */
  const MAP = W.map = {
    showcase: new V3(170, 34, 650),     // over the bay beside the pier, looking north at downtown
    spawn: new V3(130, 42, 515),        // above the promenade at the pier root
    raceStart: new V3(130, 24, 610),    // over the pier
    raceCourse: [],
    lanes: [], intersections: [], blocks: [], walkways: [], paths: [], parking: [], rail: [], railDrawn: false, boatRoutes: [],
    lots: [], parks: [],
    waterLevel: WL, waterDepth: 6,
    views: { overview: [new V3(520, 420, 900), new V3(60, 0, -120)], sandbox: [new V3(260, 120, 560), new V3(60, 40, 120)] },
    surfaceAt(x, z) {
      const s = sAt(x, z);
      if (s >= 0) return SNAME[s];
      return bayWater(x, z) ? 'water' : 'void';
    },
    isWater: (x, z) => bayWater(x, z),
    heightAt(x, z) { // base terrain height (the beach slopes into the bay); 0 elsewhere on land
      if (x < -250 && x > -1200 && z > 493) return beachH(x, z);
      return bayWater(x, z) ? WL : 0;
    },
  };
  const bayRoutes = [
    [[-720, 600], [-420, 588], [-300, 630], [-360, 730], [-620, 770], [-770, 700]],
    [[240, 600], [460, 620], [720, 640], [780, 760], [520, 785], [240, 740]],
    [[200, 760], [620, 900], [960, 1500], [300, 1950], [-420, 1550], [-320, 900]],
  ];

  /* =================== ground materials & textures =================== */
  const MAT = {};
  W.groundMaterials = W.groundMaterials || [];
  const wrapTex = (c, srgb = true) => { const t = texOf(c, srgb); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
  function blot(g, w, h, n, cols, r0, r1) {
    for (let i = 0; i < n; i++) {
      const x = mr() * w, y = mr() * h, r = r0 + mr() * (r1 - r0), c = cols[(mr() * cols.length) | 0];
      for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
        if (x + ox + r < 0 || x + ox - r > w || y + oy + r < 0 || y + oy - r > h) continue;
        const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); gr.addColorStop(0, c); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r);
      }
    }
  }
  function specks(g, w, h, n, cols, s0 = 1, s1 = 2) { for (let i = 0; i < n; i++) { g.fillStyle = cols[(mr() * cols.length) | 0]; const s = s0 + mr() * (s1 - s0); g.fillRect(mr() * w, mr() * h, s, s); } }
  function asphaltBase(g, w, h, base) {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    blot(g, w, h, 18, ['rgba(0,0,0,.10)', 'rgba(255,255,255,.05)', 'rgba(60,50,40,.07)'], 30, 110);
    noise(g, 0, 0, w, h, w * h / 16, .14);
    specks(g, w, h, w * h / 70, ['rgba(210,205,195,.16)', 'rgba(10,10,12,.2)'], 1, 1.6);
  }
  function cracks(g, w, h, n, c = 'rgba(15,15,15,.35)') {
    g.strokeStyle = c; g.lineWidth = 1.2;
    for (let i = 0; i < n; i++) { let x = mr() * w, y = mr() * h; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (mr() - .5) * 40; y += (mr() - .5) * 40; g.lineTo(x, y); } g.stroke(); }
  }
  function roadTex(K) {
    const k = RD[K], [c, g] = cnv(512, 1024), p = 512 / (2 * k.c);
    const X = a => (a + k.c) * p, PER = 768;
    asphaltBase(g, 512, 1024, '#3c3d41');
    const lanes = K === 'S' ? [-1.75, 1.75] : [-6.25, -2.75, 2.75, 6.25];
    for (const L of lanes) for (const d of [-.8, .8]) { g.fillStyle = 'rgba(16,16,18,.16)'; g.fillRect(X(L + d) - .35 * p, 0, .7 * p, 1024); }
    g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(0, 0, .4 * p, 1024); g.fillRect(512 - .4 * p, 0, .4 * p, 1024);
    cracks(g, 512, 1024, 5);
    const WH = '#e4e2da', YE = '#dcb23c';
    const vline = (a, w, y0, y1, cl) => { g.fillStyle = cl; g.fillRect(X(a) - w * p / 2, y0, w * p, y1 - y0); };
    const Y = m => PER - m * p, Yc = m => 1024 - m * p;
    // ---- period region (straight road)
    for (const s of [-1, 1]) vline(s * k.edge, .13, 0, PER, WH);
    const ticks = (yf, m0, m1) => { for (let m = m0; m < m1; m += 6) for (const s of [-1, 1]) { const a0 = s < 0 ? -k.c + .35 : k.edge, a1 = s < 0 ? -k.edge : k.c - .35; g.fillStyle = WH; g.fillRect(X(a0), yf(m) - .07 * p, (a1 - a0) * p, .14 * p); } };
    ticks(Y, 0, k.per - .1);
    if (K === 'S') { vline(-.13, .1, 0, PER, YE); vline(.13, .1, 0, PER, YE); }
    else {
      vline(-.95, .13, 0, PER, YE); vline(.95, .13, 0, PER, YE);
      g.save(); g.beginPath(); g.rect(X(-.88), 0, 1.76 * p, PER); g.clip(); g.strokeStyle = YE; g.lineWidth = .16 * p;
      for (let m = -3; m < k.per + 3; m += 3) { g.beginPath(); g.moveTo(X(-.9), Y(m)); g.lineTo(X(.9), Y(m + 1.8)); g.stroke(); }
      g.restore();
      for (const s of [-1, 1]) for (let m = 1; m < k.per; m += 10) { g.fillStyle = WH; g.fillRect(X(s * 4.5) - .07 * p, Y(m + 3), .14 * p, 3 * p); }
    }
    // ---- cap region (crosswalk + stop line), m = 0 at the junction
    g.fillStyle = '#3c3d41'; g.fillRect(0, PER, 512, 256);
    noise(g, 0, PER, 512, 256, 5000, .14);
    for (const L of lanes) for (const d of [-.8, .8]) { g.fillStyle = 'rgba(16,16,18,.16)'; g.fillRect(X(L + d) - .35 * p, PER, .7 * p, 256); }
    const z0 = K === 'S' ? .6 : .8, z1 = z0 + (K === 'S' ? 3 : 4), sl = z1 + 1;
    g.fillStyle = WH;
    for (let a = -k.c + .55; a + .55 <= k.c - .3; a += 1.1) g.fillRect(X(a), Yc(z1), .55 * p, (z1 - z0) * p);
    g.fillRect(X(-k.c + .4), Yc(sl + .45), (k.c - .4) * p, .45 * p);
    for (const s of [-1, 1]) vline(s * k.edge, .13, PER, Yc(sl + .45), WH);
    if (K === 'S') { vline(-.13, .1, PER, Yc(sl + .45), YE); vline(.13, .1, PER, Yc(sl + .45), YE); }
    else { vline(-.95, .13, PER, Yc(sl + .45), YE); vline(.95, .13, PER, Yc(sl + .45), YE); vline(-2.9 - 1.6, .13, PER, Yc(sl + .45), WH); vline(4.5, .13, PER, Yc(sl + .45), WH); }
    g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(0, PER, .4 * p, 256); g.fillRect(512 - .4 * p, PER, .4 * p, 256);
    return texOf(c);
  }
  function tileTex(S, draw) { const [c, g] = cnv(S, S); draw(g, S); return wrapTex(c); }
  function initMaterials() {
    if (MAT.asph) return;
    const std = (key, map, o = {}) => {
      const m = new THREE.MeshStandardMaterial(Object.assign({ map, roughness: .93, metalness: 0, envMapIntensity: .35, vertexColors: true }, o));
      m.name = 'ground-' + key; MAT[key] = m; W.groundMaterials.push(m); return m;
    };
    std('asph', tileTex(512, (g, S) => { asphaltBase(g, S, S, '#3c3d41'); cracks(g, S, S, 4); blot(g, S, S, 4, ['rgba(20,20,20,.25)'], 8, 22); }));
    std('str', roadTex('S')); std('ave', roadTex('A'));
    std('side', tileTex(512, (g, S) => {
      g.fillStyle = '#bcb8af'; g.fillRect(0, 0, S, S);
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const v = (mr() - .5) * 16; g.fillStyle = `rgba(${v > 0 ? '255,255,250' : '40,38,35'},${Math.abs(v) / 100})`; g.fillRect(i * 256, j * 256, 256, 256); }
      blot(g, S, S, 10, ['rgba(70,64,55,.09)', 'rgba(255,255,255,.06)'], 15, 60);
      noise(g, 0, 0, S, S, 14000, .12);
      g.fillStyle = 'rgba(60,58,54,.55)'; for (const t of [0, 256]) { g.fillRect(t, 0, 2, S); g.fillRect(0, t, S, 2); }
      g.fillStyle = 'rgba(255,255,255,.25)'; for (const t of [2, 258]) { g.fillRect(t, 0, 1, S); g.fillRect(0, t, S, 1); }
      specks(g, S, S, 14, ['rgba(40,40,40,.35)', 'rgba(70,60,50,.3)'], 3, 6);
    }));
    std('kerb', tileTex(128, (g, S) => { g.fillStyle = '#d3d0c8'; g.fillRect(0, 0, S, S); noise(g, 0, 0, S, S, 2500, .16); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, 0, 2, S); }), { roughness: .85 });
    std('grass', tileTex(512, (g, S) => {
      g.fillStyle = '#5b8a3a'; g.fillRect(0, 0, S, S);
      blot(g, S, S, 26, ['rgba(120,160,70,.22)', 'rgba(40,70,25,.22)', 'rgba(150,150,80,.14)'], 30, 120);
      specks(g, S, S, 26000, ['rgba(30,60,20,.35)', 'rgba(130,170,80,.3)', 'rgba(90,130,50,.35)'], 1, 2.2);
    }), { roughness: 1, envMapIntensity: .25 });
    std('plaza', tileTex(512, (g, S) => {
      g.fillStyle = '#c9c0ae'; g.fillRect(0, 0, S, S);
      const ph = 64, pw = 128;  // 0.5 x 1 m pavers, running bond
      for (let r = 0; r < S / ph; r++) for (let q = -1; q < S / pw + 1; q++) {
        const x = q * pw + (r % 2 ? pw / 2 : 0), v = mr();
        g.fillStyle = v < .33 ? '#cfc6b3' : v < .66 ? '#c2b9a6' : '#d6cdbb'; g.fillRect(x + 1, r * ph + 1, pw - 2, ph - 2);
      }
      noise(g, 0, 0, S, S, 12000, .1); blot(g, S, S, 8, ['rgba(60,50,40,.08)'], 20, 70);
    }));
    std('yard', tileTex(512, (g, S) => {
      g.fillStyle = '#9e9b94'; g.fillRect(0, 0, S, S);
      blot(g, S, S, 16, ['rgba(0,0,0,.08)', 'rgba(255,255,255,.06)', 'rgba(90,70,40,.08)'], 20, 90);
      noise(g, 0, 0, S, S, 16000, .13);
      g.fillStyle = 'rgba(40,38,35,.5)'; for (const t of [0, 256]) { g.fillRect(t, 0, 2, S); g.fillRect(0, t, S, 2); }
      blot(g, S, S, 3, ['rgba(20,20,20,.25)'], 10, 26);
    }));
    { // parking-lot stalls: tile = 5.2 m (2 stalls) x 18 m (two back-to-back rows + 7.2 m aisle)
      const [c, g] = cnv(256, 1024), py = 1024 / 18, px = 256 / 5.2;
      asphaltBase(g, 256, 1024, '#38393c');
      g.fillStyle = '#e8e6df';
      for (const x of [0, 2.6]) { g.fillRect(x * px - 2, 0, 4, 5.4 * py); g.fillRect(x * px - 2, 1024 - 5.4 * py, 4, 5.4 * py); }
      g.fillRect(0, 0, 256, 3); g.fillRect(0, 1021, 256, 3);
      g.fillStyle = 'rgba(0,0,0,.18)'; for (const y of [3.6, 14.4]) g.fillRect(0, y * py - 18, 256, 36);
      MAT.lotTex = wrapTex(c);
    }
    std('lot', MAT.lotTex);
    std('sand', tileTex(512, (g, S) => {
      g.fillStyle = '#d9c59b'; g.fillRect(0, 0, S, S);
      blot(g, S, S, 16, ['rgba(255,250,230,.18)', 'rgba(150,120,80,.12)'], 30, 100);
      g.strokeStyle = 'rgba(150,120,80,.14)'; g.lineWidth = 3;
      for (let y = 0; y < S; y += 22) { g.beginPath(); for (let x = 0; x <= S; x += 16) g.lineTo(x, y + Math.sin(x / S * 6.283 * 3 + y) * 5); g.stroke(); }
      specks(g, S, S, 20000, ['rgba(120,100,70,.3)', 'rgba(255,255,245,.35)'], 1, 2);
    }), { roughness: 1 });
    std('pier', tileTex(512, (g, S) => {
      const n = 20, h = S / n;
      for (let i = 0; i < n; i++) { const v = .85 + mr() * .3; g.fillStyle = `rgb(${138 * v | 0},${106 * v | 0},${74 * v | 0})`; g.fillRect(0, i * h, S, h); g.fillStyle = 'rgba(30,20,12,.8)'; g.fillRect(0, i * h, S, 2.5); }
      for (let i = 0; i < n; i++) { const off = mr() * S; g.fillStyle = 'rgba(30,20,12,.6)'; g.fillRect(off, i * h, 2, h); }
      noise(g, 0, 0, S, S, 12000, .14);
      for (let i = 0; i < 900; i++) { g.fillStyle = 'rgba(40,30,20,.25)'; g.fillRect(mr() * S, mr() * S, 30 + mr() * 60, 1); }
    }), { roughness: .9 });
    std('quay', tileTex(256, (g, S) => {
      g.fillStyle = '#8f8b83'; g.fillRect(0, 0, S, S); noise(g, 0, 0, S, S, 6000, .16);
      g.fillStyle = 'rgba(30,30,28,.45)'; for (let y = 0; y < S; y += 64) g.fillRect(0, y, S, 3); for (let y = 0; y < S; y += 64) for (let x = (y / 64 % 2) * 64; x < S; x += 128) g.fillRect(x, y, 3, 64);
    }));
    std('outland', tileTex(512, (g, S) => {
      g.fillStyle = '#7a8a5c'; g.fillRect(0, 0, S, S);
      for (let i = 0; i < 14; i++) { g.fillStyle = ['rgba(150,140,90,.35)', 'rgba(90,110,60,.35)', 'rgba(120,130,80,.3)', 'rgba(140,120,80,.25)'][i % 4]; g.fillRect(mr() * S, mr() * S, 60 + mr() * 180, 60 + mr() * 180); }
      blot(g, S, S, 20, ['rgba(60,80,40,.25)', 'rgba(170,170,120,.18)'], 30, 120);
      specks(g, S, S, 9000, ['rgba(40,60,25,.3)', 'rgba(180,180,140,.25)'], 1, 3);
    }), { vertexColors: false });
    MAT.outland.map.repeat.set(1 / 70, 1 / 70);
    for (const [k, src] of [['outS', 'str'], ['outA', 'ave']]) {
      const m = MAT[src].clone(); m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4; m.name = 'ground-' + k; MAT[k] = m; W.groundMaterials.push(m);
    }
    // canvases drawn per layout: central park, pocket-park atlas, stadium field
    for (const [k, S0, S1] of [['park', 2048, 2048], ['pocket', 2048, 2048], ['field', 1024, 512]]) {
      const [c, g] = cnv(S0, S1); MAT[k + 'C'] = [c, g];
      std(k, texOf(c), { alphaTest: k === 'park' ? .5 : 0, roughness: .95 });
    }
    // bay water: two scrolling normal-map layers, cheap
    const [wc, wg] = cnv(256, 256), id = wg.createImageData(256, 256), H = new Float32Array(256 * 256);
    const waves = [[3, 1, .9], [-2, 4, .7], [5, -3, .45], [1, 7, .35], [-7, 2, .3], [9, 5, .18], [4, 11, .15], [-12, -5, .1]].map(w => [...w, mr() * 6.283]);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { let h = 0; for (const [kx, ky, a, ph] of waves) h += a * Math.sin(6.283 * (kx * x + ky * y) / 256 + ph); H[y * 256 + x] = h; }
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const dx = H[y * 256 + ((x + 1) & 255)] - H[y * 256 + ((x + 255) & 255)], dy = H[((y + 1) & 255) * 256 + x] - H[((y + 255) & 255) * 256 + x];
      const nx = -dx * 2.2, ny = -dy * 2.2, l = Math.hypot(nx, ny, 1), o = (y * 256 + x) * 4;
      id.data[o] = (nx / l * .5 + .5) * 255; id.data[o + 1] = (ny / l * .5 + .5) * 255; id.data[o + 2] = (1 / l * .5 + .5) * 255; id.data[o + 3] = 255;
    }
    wg.putImageData(id, 0, 0);
    const wn = wrapTex(wc, false);
    const water = MAT.water = new THREE.MeshStandardMaterial({ color: col('#2b5d74'), vertexColors: true, roughness: .12, metalness: .02, envMapIntensity: 1, normalMap: wn, normalScale: new THREE.Vector2(.5, .5) });
    water.name = 'water';
    const wU = { value: 0 };
    water.onBeforeCompile = sh => {
      sh.uniforms.uWT = wU;
      sh.fragmentShader = 'uniform float uWT;\n' + sh.fragmentShader.replace('vec3 mapN = texture2D( normalMap, vUv ).xyz * 2.0 - 1.0;',
        'vec3 mapN = texture2D( normalMap, vUv + uWT * vec2(.011, .006) ).xyz * 2.0 - 1.0;\n vec3 mapN2 = texture2D( normalMap, vUv * 2.3 + vec2(.37, .71) + uWT * vec2(-.008, .013) ).xyz * 2.0 - 1.0;\n mapN = normalize(vec3(mapN.xy + mapN2.xy * .7, mapN.z));');
    };
    water.customProgramCacheKey = () => 'sbwater2';
    MAT.waterU = wU;
    MAT.static = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .72, metalness: .12, envMapIntensity: .6 });
    MAT.out = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9, metalness: 0, envMapIntensity: .3 });
  }

  /* =================== geometry buffers =================== */
  let GB = {};
  const gbuf = k => GB[k] || (GB[k] = { p: [], n: [], u: [], c: [] });
  function quad(k, P, T, n, cl) {
    const b = gbuf(k), a = P[0];
    const ux = P[1][0] - a[0], uy = P[1][1] - a[1], uz = P[1][2] - a[2], vx = P[2][0] - a[0], vy = P[2][1] - a[1], vz = P[2][2] - a[2];
    const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
    const idx = gx * n[0] + gy * n[1] + gz * n[2] < 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
    for (const i of idx) {
      b.p.push(P[i][0], P[i][1], P[i][2]); b.n.push(n[0], n[1], n[2]); b.u.push(T[i][0], T[i][1]);
      const c = cl ? (Array.isArray(cl[0]) ? cl[i] : cl) : null; b.c.push(c ? c[0] : 1, c ? c[1] : 1, c ? c[2] : 1);
    }
  }
  const NUP = [0, 1, 0];
  function hrect(k, x0, z0, x1, z1, y, uv, cl) {
    if (x1 - x0 < 1e-3 || z1 - z0 < 1e-3) return;
    const P = [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]];
    const T = typeof uv === 'function' ? P.map(p => uv(p[0], p[2])) : uv < 0 ? P.map(p => [p[2] / -uv, p[0] / -uv]) : P.map(p => [p[0] / uv, -p[2] / uv]);
    quad(k, P, T, NUP, cl);
  }
  function vface(k, ax, az, bx, bz, y0, y1, n, tile = 1, cl) {
    if (Math.hypot(bx - ax, bz - az) < 1e-3 || y1 - y0 < 1e-3) return;
    const along = Math.abs(n[2]) > Math.abs(n[0]) ? (x, z) => x : (x, z) => z;
    const P = [[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]];
    quad(k, P, P.map(p => [along(p[0], p[2]) / tile, p[1] / tile]), n, cl);
  }
  // box faces of a raised rect (top + 4 sides), used for pier decks etc.
  const groundGroup = new THREE.Group(); groundGroup.name = 'map-ground'; scene.add(groundGroup);
  function clearGroup(g) { while (g.children.length) { const o = g.children.pop(); if (o.geometry) o.geometry.dispose(); if (o.userData.ownMat) o.material.dispose(); } }
  function flushGround() {
    for (const k in GB) {
      const b = GB[k]; if (!b.p.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, MAT[k]); m.receiveShadow = true; m.matrixAutoUpdate = false; m.name = 'ground-' + k; groundGroup.add(m);
    }
    GB = {};
  }

  /* =================== street furniture (instanced, owned by the map) =================== */
  const F = W.MAPFURN = (() => {
    const CYL = (a, b, h, s) => new THREE.CylinderGeometry(a, b, h, s), ICO = (r, d) => new THREE.IcosahedronGeometry(r, d), BOX = (a, b, c) => new THREE.BoxGeometry(a, b, c), CONE = (r, h, s) => new THREE.ConeGeometry(r, h, s);
    const reg = (name, max, h, parts, o) => W.registerFurn(Object.assign({ name, h, max, geo: merge(parts) }, o || {}));
    const palmParts = [[CYL(.2, .26, 2.6, 6), '#8a6d4c', M(0, 1.3, 0)], [CYL(.17, .2, 2.6, 6), '#8f7351', M(.12, 3.8, 0, 0, 0, -.06)], [CYL(.14, .17, 2.4, 6), '#94775a', M(.3, 6.2, 0, 0, 0, -.1)]];
    for (let k = 0; k < 7; k++) { const a = k / 7 * 6.283; palmParts.push([BOX(.55, .05, 3.2), '#4f8a3a', M(.35 + Math.cos(a) * 1.3, 7.1, Math.sin(a) * 1.3, Math.sin(a) * .45, -a + PI / 2, Math.cos(a) * .45)]); }
    return {
      tree: reg('tree', 3600, 7, [[CYL(.16, .26, 3.2, 6), '#6b4a30', M(0, 1.6, 0)], [ICO(2, 1), '#4c8a33', M(0, 4.4, 0, 0, 0, 0, 1, .95, 1)], [ICO(1.5, 0), '#5c9c3d', M(.8, 5.3, .3)], [ICO(1.35, 0), '#518f37', M(-.7, 5.0, -.5)]], { leaves: true, debris: [.4, .28, .18], size: 1.2 }),
      conifer: reg('conifer', 900, 8, [[CYL(.14, .22, 2, 6), '#5e4330', M(0, 1, 0)], [CONE(1.9, 4, 8), '#2f6a3a', M(0, 3.6, 0)], [CONE(1.4, 3.2, 8), '#367540', M(0, 5.6, 0)]], { leaves: true, debris: [.25, .4, .25], size: 1.1 }),
      palm: reg('palm', 200, 8, palmParts, { leaves: true, debris: [.5, .4, .28], size: 1 }),
      bush: reg('bush', 1600, 1.3, [[ICO(.9, 1), '#3f7a32', M(0, .6, 0, 0, 0, 0, 1.2, .75, 1)], [ICO(.6, 1), '#4b8a38', M(.5, .55, .3)]], { leaves: true, debris: [.3, .45, .2], size: .7 }),
      hydrant: reg('hydrant', 700, 1, [[CYL(.16, .2, .75, 10), '#c92a2a', M(0, .37, 0)], [new THREE.SphereGeometry(.17, 10, 6), '#c92a2a', M(0, .76, 0)], [CYL(.06, .06, .5, 8), '#c92a2a', M(0, .5, 0, 0, 0, PI / 2)]], { debris: [.6, .1, .1], size: .6 }),
      bench: reg('bench', 900, 1, [[BOX(1.8, .08, .5), '#8a5a35', M(0, .48, 0)], [BOX(1.8, .45, .07), '#8a5a35', M(0, .78, -.24)], [BOX(.08, .48, .5), '#2a2a2a', M(-.8, .24, 0)], [BOX(.08, .48, .5), '#2a2a2a', M(.8, .24, 0)]], { debris: [.5, .32, .2], size: .6 }),
      bin: reg('bin', 500, 1, [[CYL(.28, .25, .9, 10), '#2f4a3a', M(0, .45, 0)], [CYL(.31, .31, .08, 10), '#24382c', M(0, .92, 0)]], { debris: [.2, .3, .22], size: .5 }),
      planter: reg('planter', 400, 1.6, [[BOX(1.6, .6, 1.6), '#bdb6a8', M(0, .3, 0)], [ICO(.8, 1), '#3e7a30', M(0, 1, 0, 0, 0, 0, 1, .7, 1)]], { leaves: true, debris: [.6, .58, .55], size: .8 }),
      umbrella: reg('umbrella', 160, 2.5, [[CYL(.04, .04, 2.4, 5), '#dddddd', M(0, 1.2, 0)], [CONE(1.5, .6, 10), '#ffffff', M(0, 2.4, 0)]], { debris: [.8, .8, .8], size: .5 }),
    };
  })();
  const TREE_TINT = [[1, 1, 1], [.92, 1.02, .9], [1.08, 1.05, .9], [.85, .95, .85], [1.15, 1.08, .8], [1.3, 1.05, .55]];
  const HOUSE_TINT = ['#f4f1ea', '#e8dcc4', '#cfdbe3', '#d9e2cc', '#f0e2b6', '#e7c9b8', '#c9ccd2', '#e9e9e9', '#d8c7a8'];
  const CONT_TINT = ['#c0432f', '#2f5f9e', '#2f8a5a', '#d08a2a', '#8a8f95', '#3b8a96', '#e8e6df', '#7a3b2f', '#c9b03a', '#5a4a8a'];
  const UMB_TINT = ['#e0473a', '#f2c230', '#3a8fd0', '#ffffff', '#46a35a', '#e07a2a'];

  /* =================== layout state (rebuilt by generate) =================== */
  const occ = new Uint8Array(GX * GZ);
  let specs = [], fspecs = [], statics = [], blocks = [], gaps = [], pieces = [];
  const STY = { glass: 0, office: 1, brick: 2, stone: 3, modern: 4, teal: 5, deco: 6, apt: 7, house: 8, brickhouse: 9, warehouse: 10, factory: 11, rowshop: 12, garage: 13, container: 14, concrete: 15 };
  const MIDS = [1, 2, 3, 12, 15, 1, 2, 12, 3];
  const fur = (t, x, z, ry = 0, s = 1, tint) => fspecs.push([t, x, z, ry, s, tint]);
  const stat = (geo, hex, m) => statics.push([geo, hex, m]);
  const treeTint = () => PKW([[TREE_TINT[0], 4], [TREE_TINT[1], 3], [TREE_TINT[2], 2], [TREE_TINT[3], 2], [TREE_TINT[4], .6], [TREE_TINT[5], .35]]);
  const tree = (x, z, s = 1) => fur(R() < .12 ? F.conifer : F.tree, x, z, R() * 6.28, s * RR(.8, 1.15), treeTint());

  /* =================== blocks =================== */
  const PLZ = 1, GRS = 2, YRD = 3, LOT = 4, YD0 = 5, CNV = 6;
  const RAISED = [0, 1, 1, 1, 0, 0, 1], RSURF = [0, S_PLAZA, S_GRASS, S_PLAZA, S_LOT, S_LOT, S_GRASS];
  function mkBlock(i0, i1, j0, j1, use) {
    const B = { i0, i1, j0, j1, use, gapList: [], lots: [], canvas: null, lvl0: false, skipFace: {} };
    B.x0 = XL[i0][0] + RD[XL[i0][1]].c; B.x1 = XL[i1][0] - RD[XL[i1][1]].c;
    B.z0 = ZL[j0][0] + RD[ZL[j0][1]].c; B.z1 = ZL[j1][0] - RD[ZL[j1][1]].c;
    B.sw = { n: RD[ZL[j0][1]].sw, s: RD[ZL[j1][1]].sw, w: RD[XL[i0][1]].sw, e: RD[XL[i1][1]].sw };
    return B;
  }
  function initInterior(B, code) {
    B.ix0 = B.x0 + B.sw.w; B.ix1 = B.x1 - B.sw.e; B.iz0 = B.z0 + B.sw.n; B.iz1 = B.z1 - B.sw.s;
    B.nx = Math.floor((B.ix1 - B.ix0) / CW + 1e-6); B.nz = Math.floor((B.iz1 - B.iz0) / CW + 1e-6);
    B.gx0 = Math.round((B.ix0 + HALF) / CW); B.gz0 = Math.round((B.iz0 + HALF) / CW);
    B.r = new Uint8Array(B.nx * B.nz).fill(code); B.def = code;
    B.cx = (B.x0 + B.x1) / 2; B.cz = (B.z0 + B.z1) / 2;
    B.f = Math.exp(-((B.cx - DTX) ** 2 + (B.cz - DTZ) ** 2) / (300 * 300));
  }
  const cx2w = (B, c) => B.ix0 + c * CW, cz2w = (B, c) => B.iz0 + c * CW;
  function setR(B, x, z, w, d, code) { for (let zz = Math.max(0, z); zz < Math.min(B.nz, z + d); zz++) for (let xx = Math.max(0, x); xx < Math.min(B.nx, x + w); xx++) B.r[zz * B.nx + xx] = code; }
  function bld(B, x, z, w, d, h, style, o = {}) {
    if (x < 0 || z < 0 || x + w > B.nx || z + d > B.nz || w < 1 || d < 1 || h < 1) return null;
    const gx = B.gx0 + x, gz = B.gz0 + z;
    for (let zz = gz; zz < gz + d; zz++) for (let xx = gx; xx < gx + w; xx++) if (occ[zz * GX + xx]) return null;
    for (let zz = gz; zz < gz + d; zz++) occ.fill(1, zz * GX + gx, zz * GX + gx + w);
    for (let zz = z; zz < z + d; zz++) for (let xx = x; xx < x + w; xx++) if (B.r[zz * B.nx + xx] !== CNV) B.r[zz * B.nx + xx] = B.lvl0 ? YD0 : YRD;
    const s = { gx, gz, w, d, h: Math.min(Math.round(h), GY - 2), style, tint: o.tint, roof: o.roof !== false, fixed: !!o.fixed };
    specs.push(s); return s;
  }
  const free = (gx, gz) => gx >= 0 && gz >= 0 && gx < GX && gz < GZ && !occ[gz * GX + gx];
  const freeW = (x, z) => free(Math.floor((x + HALF) / CW), Math.floor((z + HALF) / CW));
  function gap(B, side, a0, a1) { const g = { B, side, a0, a1 }; B.gapList.push(g); gaps.push(g); }

  /* ---------- fillers ---------- */
  function split(x, z, w, d, depth, out) {
    if (depth > 0 && w * d > 160 && R() < .78) {
      if (w >= d && w >= 12) { const a = clamp(Math.round(w * RR(.4, .6)), 6, w - 6); split(x, z, a, d, depth - 1, out); split(x + a, z, w - a, d, depth - 1, out); return; }
      if (d >= 12) { const a = clamp(Math.round(d * RR(.4, .6)), 6, d - 6); split(x, z, w, a, depth - 1, out); split(x, z + a, w, d - a, depth - 1, out); return; }
    }
    out.push({ x, z, w, d });
  }
  function plazaParcel(B, p) {
    setR(B, p.x, p.z, p.w, p.d, PLZ);
    for (let zz = p.z + 1; zz < p.z + p.d - 1; zz += 2) for (let xx = p.x + 1; xx < p.x + p.w - 1; xx += 2) {
      const x = cx2w(B, xx) + 2.5, z = cz2w(B, zz) + 2.5;
      if (p.w >= 7 && p.d >= 7 && Math.abs(xx - (p.x + p.w / 2)) < 2 && Math.abs(zz - (p.z + p.d / 2)) < 2) continue;
      if (R() < .7) tree(x, z, .9); else fur(F.planter, x, z, 0, 1);
    }
    if (p.w >= 7 && p.d >= 7) fountain(cx2w(B, p.x) + p.w * 2.5, cz2w(B, p.z) + p.d * 2.5, Math.min(p.w, p.d) * .9);
    for (let k = 0; k < 4; k++) fur(F.bench, cx2w(B, p.x) + RR(2, p.w * 5 - 2), cz2w(B, p.z) + RR(2, p.d * 5 - 2), PK([0, PI / 2, PI, -PI / 2]));
  }
  function towerParcel(B, p, f, opts = {}) {
    const m = opts.m != null ? opts.m : (p.w >= 9 && p.d >= 9 ? PK([0, 1, 1, 2]) : PK([0, 0, 1]));
    const tw = Math.max(4, Math.min(p.w - 2 * m, opts.tw || RI(5, 8))), td = Math.max(4, Math.min(p.d - 2 * m, opts.td || RI(5, 8)));
    const tx = p.x + m + RI(0, Math.max(0, p.w - 2 * m - tw)), tz = p.z + m + RI(0, Math.max(0, p.d - 2 * m - td));
    const h = opts.h || clamp(Math.round((14 + 48 * f) * RR(.62, 1.12)), 8, GY - 3);
    const style = opts.style != null ? opts.style : PKW([[0, 3], [4, 3], [5, 2], [6, .6 + f * 2], [1, .7], [15, .3]]);
    bld(B, tx, tz, tw, td, h, style);
    if (R() < (opts.podium != null ? opts.podium : .55)) {
      const ph = RI(2, 4), ps = PK([1, 3, 12, 15, 3]);
      const parts = [[p.x, p.z, p.w, tz - p.z], [p.x, tz + td, p.w, p.z + p.d - tz - td], [p.x, tz, tx - p.x, td], [tx + tw, tz, p.x + p.w - tx - tw, td]];
      const skip = RI(0, 3);
      parts.forEach((q, k) => { if (k !== skip && q[2] > 0 && q[3] > 0) bld(B, q[0], q[1], q[2], q[3], ph, ps); });
    } else {
      // forecourt: trees and planters around the tower
      for (let zz = p.z; zz < p.z + p.d; zz++) for (let xx = p.x; xx < p.x + p.w; xx++) {
        const edge = xx === p.x || zz === p.z || xx === p.x + p.w - 1 || zz === p.z + p.d - 1;
        if (edge && (xx + zz) % 2 === 0 && R() < .5) { const x = cx2w(B, xx) + 2.5, z = cz2w(B, zz) + 2.5; if (R() < .6) tree(x, z, .85); else fur(F.planter, x, z, 0); }
      }
    }
  }
  function fillTower(B) {
    initInterior(B, PLZ);
    if (B.landmark) {
      const p = { x: 0, z: 0, w: B.nx, d: B.nz };
      towerParcel(B, p, 1, { m: 2, tw: 9, td: 9, h: GY - 2, style: STY.deco, podium: 1 });
      return;
    }
    const P = []; split(0, 0, B.nx, B.nz, 2, P);
    for (const p of P) {
      if (p.w < 5 || p.d < 5) { bld(B, p.x, p.z, p.w, p.d, RI(3, 8), PK(MIDS)); continue; }
      if (!B.plazaDone && P.length > 1 && R() < .14) { B.plazaDone = true; plazaParcel(B, p); continue; }
      towerParcel(B, p, B.hotel ? .42 : B.f);
    }
  }
  function perimeter(B, depth, hFn, styleFn, gapP, cornerBoost = 0) {
    const nx = B.nx, nz = B.nz, d = Math.min(depth, Math.floor(nz / 2) - 1, Math.floor(nx / 2) - 1);
    if (d < 2) { bld(B, 0, 0, nx, nz, hFn(), styleFn()); return 0; }
    const run = (horiz, fixed, a0, a1) => {
      let a = a0;
      while (a < a1) {
        let pw = Math.min(RI(3, 6), a1 - a); if (a1 - a - pw < 3) pw = a1 - a;
        if (R() >= gapP) { const h = hFn() + ((a === a0 || a + pw === a1) ? cornerBoost : 0), s = styleFn(); horiz ? bld(B, a, fixed, pw, d, h, s) : bld(B, fixed, a, d, pw, h, s); }
        a += pw;
      }
    };
    run(true, 0, 0, nx); run(true, nz - d, 0, nx); run(false, 0, d, nz - d); run(false, nx - d, d, nz - d);
    return d;
  }
  function courtyard(B, d, code) {
    for (let zz = d; zz < B.nz - d; zz++) for (let xx = d; xx < B.nx - d; xx++) if (B.r[zz * B.nx + xx] === B.def) B.r[zz * B.nx + xx] = code;
    if (code === GRS) { const n = Math.floor((B.nx - 2 * d) * (B.nz - 2 * d) / 5); for (let k = 0; k < n; k++) { const xx = RI(d, B.nx - d - 1), zz = RI(d, B.nz - d - 1); tree(cx2w(B, xx) + RR(1, 4), cz2w(B, zz) + RR(1, 4), .9); } }
  }
  function fillMid(B) {
    initInterior(B, YRD);
    const f = B.f, d = perimeter(B, RI(3, 4), () => Math.max(2, Math.round((3 + 12 * f) * RR(.6, 1.3))), () => PK(MIDS), .08, RI(0, 2));
    courtyard(B, d, R() < .5 ? GRS : YRD);
  }
  function fillApt(B) {
    initInterior(B, GRS);
    const near = B.nearPark ? 3 : 0;
    const d = perimeter(B, 3, () => RI(3, 6) + near, () => PKW([[7, 6], [2, 2], [12, 1], [3, 1], [15, .5]]), .16);
    courtyard(B, d, GRS);
  }
  function fillAptTall(B) {
    initInterior(B, GRS);
    const rows = B.nz >= 15 ? [1, Math.floor(B.nz / 2) - 1, B.nz - 4] : [1, B.nz - 4];
    for (const z of rows) {
      let x = 1;
      while (x < B.nx - 3) { const w = Math.min(RI(5, 9), B.nx - 1 - x); bld(B, x, z, w, 3, RI(7, 15), PKW([[7, 4], [15, 1], [5, 1]])); x += w + 1; }
    }
    for (let k = 0; k < 10; k++) tree(RR(B.ix0 + 2, B.ix1 - 2), RR(B.iz0 + 2, B.iz1 - 2));
  }
  function fillHouse(B) {
    initInterior(B, GRS);
    const rows = B.nz >= 11 ? [0, 1] : [B.sw.n >= B.sw.s ? 0 : 1];
    for (const side of rows) {
      let x = R() < .5 ? 0 : 1;
      while (x < B.nx - 1) {
        const lw = PKW([[3, 3], [4, 2]]); if (x + lw > B.nx) break;
        const hw = lw === 4 ? PK([2, 3]) : 2, hd = PK([2, 2, 3]), floors = PKW([[1, 2], [2, 3]]);
        const hz = side === 0 ? 1 : B.nz - 1 - hd;
        const s = bld(B, x, hz, hw, hd, floors, PK([STY.house, STY.house, STY.brickhouse]), { tint: PK(HOUSE_TINT), fixed: true, roof: false });
        if (s) {
          // driveway and yards
          if (hw < lw) setR(B, x + hw, side === 0 ? 0 : B.nz - 1 - hd, 1, hd + 1, YRD);
          const fz = side === 0 ? cz2w(B, 0) + 2.5 : cz2w(B, B.nz - 1) + 2.5;
          if (R() < .45) tree(cx2w(B, x) + RR(1.5, 8), fz, .8);
          if (R() < .6) fur(F.bush, cx2w(B, x) + RR(1, hw * 5 - 1), side === 0 ? cz2w(B, 1) - .8 : cz2w(B, B.nz - 1) + .8, R() * 6, RR(.7, 1.1));
          const by0 = side === 0 ? hz + hd : Math.ceil(B.nz / 2), by1 = side === 0 ? Math.floor(B.nz / 2) : hz;
          if (by1 > by0) { const n = RI(1, 2); for (let k = 0; k < n; k++) tree(cx2w(B, x) + RR(1.5, lw * 5 - 1.5), RR(cz2w(B, by0) + 1.5, cz2w(B, by1) - 1.5)); }
        }
        x += lw;
      }
    }
  }
  function containers(B, x, z, w, d, maxH = 3) {
    for (let zz = z; zz < z + d; zz += 3) for (const r of [0, 1]) {
      if (zz + r >= z + d) break;
      for (let xx = x; xx + 3 <= x + w; xx += 3) if (R() < .82) bld(B, xx, zz + r, 3, 1, RI(1, maxH), STY.container, { tint: PK(CONT_TINT), fixed: true, roof: false });
    }
  }
  function fillInd(B) {
    initInterior(B, YD0); B.lvl0 = true;
    const nx = B.nx, nz = B.nz;
    const big = nx > 20 || nz > 20;
    const w1 = clamp(nx - RI(2, 5), 4, big ? 30 : 18), d1 = clamp(Math.round(nz * RR(.32, .5)), 4, big ? 16 : 10);
    const x1 = RI(1, Math.max(1, nx - w1 - 1)), z1 = 1, fac = R() < .35;
    bld(B, x1, z1, w1, d1, fac ? RI(3, 5) : RI(2, 3), fac ? STY.factory : STY.warehouse);
    if (fac) bld(B, x1 > 1 ? x1 - 1 : x1 + w1, z1 + 1, 1, 1, RI(9, 15), STY.concrete, { fixed: true, roof: false });
    // loading yard: trucks and cars parked along the shed
    const yz = cz2w(B, z1 + d1) + 4;
    for (let x = cx2w(B, x1) + 3; x < cx2w(B, x1 + w1) - 3; x += RR(6.5, 12)) if (R() < .55) MAP.parking.push({ x, z: yz, ry: PI });
    const z2 = z1 + d1 + 3;
    if (nz - z2 - 1 >= 4) {
      const r = R();
      if (r < .45) bld(B, RI(1, 3), z2, nx - RI(3, 6), nz - z2 - 1, RI(2, 3), PK([10, 10, 11, 15]));
      else if (r < .8) containers(B, 1, z2, nx - 2, nz - z2 - 1, 2);
      else { const L = { x0: cx2w(B, 1), z0: cz2w(B, z2), x1: cx2w(B, nx - 1), z1: cz2w(B, nz - 1) }; setR(B, 1, z2, nx - 2, nz - z2 - 1, LOT); B.lots.push(L); }
    }
    const za = cz2w(B, z1 + d1), zb = cz2w(B, z1 + d1 + 3);
    if (B.sw.w) gap(B, 'w', za + 1, zb - 1); if (B.sw.e) gap(B, 'e', za + 1, zb - 1);
  }
  function fillLot(B) {
    initInterior(B, LOT); B.lvl0 = true;
    B.lots.push({ x0: B.ix0, z0: B.iz0, x1: B.ix1, z1: B.iz1 });
    const sides = ['n', 's', 'w', 'e'].filter(s => B.sw[s]);
    for (const s of [PK(sides), PK(sides)]) {
      const horiz = s === 'n' || s === 's', a0 = horiz ? B.ix0 : B.iz0, a1 = horiz ? B.ix1 : B.iz1, a = RR(a0 + 6, a1 - 16);
      if (!B.gapList.some(g => g.side === s)) gap(B, s, a, a + 9);
    }
  }
  function fillMidLot(B) {
    initInterior(B, YRD);
    const d = Math.min(4, (B.nz >> 1) - 1), f = B.f;
    let x = 0;
    while (x < B.nx) { const pw = Math.min(B.nx - x, RI(3, 6)); bld(B, x, 0, pw, d, Math.max(2, Math.round((3 + 9 * f) * RR(.6, 1.3))), PK(MIDS)); x += pw; }
    if (R() < .3) { bld(B, B.nx - 7, d + 1, 7, Math.min(9, B.nz - d - 1), RI(4, 6), STY.garage); }
    setR(B, 0, d, B.nx, 1, GRS);
    for (let xx = 1; xx < B.nx; xx += 2) tree(cx2w(B, xx) + 2.5, cz2w(B, d) + 2.5, .8);
    const L = { x0: B.ix0, z0: cz2w(B, d + 1), x1: B.ix1, z1: B.iz1 };
    for (let zz = d + 1; zz < B.nz; zz++) for (let xx = 0; xx < B.nx; xx++) if (B.r[zz * B.nx + xx] === YRD && !occ[(B.gz0 + zz) * GX + B.gx0 + xx]) B.r[zz * B.nx + xx] = LOT;
    B.lots.push(L);
    if (B.sw.s) gap(B, 's', B.ix0 + RR(8, (B.ix1 - B.ix0) / 2 - 10), 0); else if (B.sw.w) gap(B, 'w', L.z0 + 10, 0);
    const g = B.gapList[B.gapList.length - 1]; if (g) g.a1 = g.a0 + 9;
  }

  /* ---------- static structures (merged, not destructible) ---------- */
  const CYLg = (a, b, h, s = 12) => new THREE.CylinderGeometry(a, b, h, s), BOXg = (a, b, c) => new THREE.BoxGeometry(a, b, c);
  function fountain(x, z, r) {
    r = clamp(r, 4, 9);
    stat(CYLg(r, r + .2, .7, 28), '#cdc6b6', M(x, .35 + PH, z));
    stat(CYLg(r - .45, r - .45, .1, 28), '#5f93b0', M(x, .62 + PH, z));
    stat(CYLg(.5, .7, 2.2, 10), '#c6bfaf', M(x, 1.1 + PH, z));
    stat(CYLg(1.8, .5, .5, 16), '#cdc6b6', M(x, 2.3 + PH, z));
    stat(CYLg(1.6, 1.6, .08, 16), '#6a9cb8', M(x, 2.52 + PH, z));
    stat(CYLg(.12, .25, 1.2, 8), '#d8f0ff', M(x, 3.1 + PH, z));
  }
  function bandstand(x, z) {
    stat(CYLg(6.2, 6.6, 1.1, 8), '#c9c1ae', M(x, .55 + PH, z));
    for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283 + PI / 8; stat(CYLg(.16, .16, 3.4, 8), '#f2efe8', M(x + Math.cos(a) * 5.6, 2.8 + PH, z + Math.sin(a) * 5.6)); }
    stat(new THREE.ConeGeometry(7.2, 2.8, 8), '#5b7466', M(x, 5.9 + PH, z, 0, PI / 8, 0));
    stat(CYLg(.25, .25, 1, 8), '#d9c58a', M(x, 7.6 + PH, z));
  }
  function floodlight(x, z, h, ry) {
    stat(CYLg(.35, .6, h, 8), '#9aa0a6', M(x, h / 2, z));
    stat(BOXg(7, 3.2, .5), '#6c7279', M(x, h + 1, z, -.35, ry, 0));
    stat(BOXg(6.4, 2.6, .1), '#fffbe6', M(x + Math.sin(ry) * .3, h + 1, z + Math.cos(ry) * .3, -.35, ry, 0));
  }
  function crane(x, colr) {
    const zA = 528, zB = 553, top = 44;
    for (const dx of [-8, 8]) for (const z of [zA, zB]) stat(BOXg(1.4, top, 1.4), colr, M(x + dx, top / 2, z));
    for (const z of [zA, zB]) { stat(BOXg(18, 1.6, 1.6), colr, M(x, top - 1, z)); stat(BOXg(18, 1, 1), colr, M(x, 12, z)); stat(BOXg(1, 1, 1), '#333', M(x, .5, z)); }
    for (const dx of [-8, 8]) { stat(BOXg(1.2, 1.2, zB - zA), colr, M(x + dx, top - 1, (zA + zB) / 2)); stat(BOXg(.6, .6, 30), colr, M(x + dx, 24, (zA + zB) / 2, .95, 0, 0)); }
    stat(BOXg(5, 2.6, 118), colr, M(x, top + 1.4, 560));             // boom over the water and back-reach
    stat(BOXg(9, 6, 10), '#e8e4da', M(x, top + 5.4, 530));            // machinery house
    stat(BOXg(3, 2.4, 3), '#3a3f45', M(x, top - 1.4, 585));           // trolley
    stat(BOXg(.15, 20, .15), '#222', M(x, top - 12, 585));
    stat(BOXg(6, 1.2, 2.6), '#e2b23a', M(x, top - 22.6, 585));        // spreader
    for (const dx of [-2.3, 2.3]) stat(BOXg(.5, 12, .5), colr, M(x + dx, top + 8, 548, 0, 0, 0));
    stat(BOXg(5, .5, .5), colr, M(x, top + 14, 548));
  }
  function railing(pts, h = 1.05, c = '#6c7177') {
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1], [bx, bz] = pts[k], L = Math.hypot(bx - ax, bz - az), ry = Math.atan2(bx - ax, bz - az);
      if (L < .1) continue;
      for (let t = 0; t <= L; t += 2.2) stat(BOXg(.07, h, .07), c, M(lerp(ax, bx, t / L), PH + h / 2, lerp(az, bz, t / L)));
      for (const y of [h, h * .55]) stat(BOXg(.05, .05, L), c, M((ax + bx) / 2, PH + y, (az + bz) / 2, 0, ry, 0));
    }
  }
  function lifeguard(x, z) {
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) stat(BOXg(.15, 3, .15), '#e8e4dc', M(x + a * .9, 1.4, z + b * .9));
    stat(BOXg(2.4, .15, 2.4), '#e8e4dc', M(x, 2.9, z)); stat(BOXg(2, 1.4, 2), '#d6463a', M(x, 3.7, z)); stat(BOXg(2.6, .15, 2.6), '#f0ece2', M(x, 4.45, z));
    stat(BOXg(.9, .05, 3.2), '#e8e4dc', M(x, 1.5, z + 2.1, -.9, 0, 0));
  }

  /* =================== central park =================== */
  function catmull(pts, n = 8) {
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      for (let t = 0; t < n; t++) {
        const s = t / n, s2 = s * s, s3 = s2 * s;
        out.push([.5 * (2 * p1[0] + (-p0[0] + p2[0]) * s + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * s2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * s3),
          .5 * (2 * p1[1] + (-p0[1] + p2[1]) * s + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * s2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * s3)]);
      }
    }
    out.push(pts[pts.length - 1]); return out;
  }
  function wiggle(a, b, amp, n = 5) {
    const pts = [a];
    for (let k = 1; k < n; k++) { const t = k / n, dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; const o = amp * Math.sin(t * PI) * Math.sin(t * 6.283 * RR(.5, 1.2) + RR(0, 6)); pts.push([a[0] + dx * t - dz / L * o, a[1] + dz * t + dx / L * o]); }
    pts.push(b); return catmull(pts, 6);
  }
  function blobPoly(cx, cz, rx, rz, n, j) { const pts = []; const ph = [RR(0, 6), RR(0, 6)]; for (let k = 0; k < n; k++) { const a = k / n * 6.283, r = 1 + j * (.6 * Math.sin(a * 2 + ph[0]) + .4 * Math.sin(a * 3 + ph[1])); pts.push([cx + Math.cos(a) * rx * r, cz + Math.sin(a) * rz * r]); } return pts; }
  function inPoly(pts, x, z) { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
  let pondPoly = null;
  function buildPark(B) {
    initInterior(B, CNV);
    const X0 = B.ix0, Z0 = B.iz0, PW = B.ix1 - B.ix0, PD = B.iz1 - B.iz0;
    const [cv, g] = MAT.parkC, S = cv.width, kx = S / PW, kz = S / PD;
    const P = (x, z) => [(x - X0) * kx, (z - Z0) * kz];
    B.canvas = { key: 'park', u0: 0, v0: 0, u1: 1, v1: 1 };
    // features (world coordinates)
    const cxp = X0 + PW * .52, czp = Z0 + PD * .48;                       // fountain plaza
    const pond = pondPoly = blobPoly(X0 + PW * .27, Z0 + PD * .72, 56, 36, 48, .16);
    const band = [X0 + PW * .76, Z0 + PD * .26];
    const courts = [X0 + 34, Z0 + 30, X0 + 128, Z0 + 92];
    const lawn = [X0 + PW * .6, Z0 + PD * .58, X0 + PW - 26, Z0 + PD - 26];
    const inset = 10, r0 = 28;
    const loop = []; { const xa = X0 + inset, xb = X0 + PW - inset, za = Z0 + inset, zb = Z0 + PD - inset;
      const corners = [[xb - r0, za + r0, -PI / 2], [xb - r0, zb - r0, 0], [xa + r0, zb - r0, PI / 2], [xa + r0, za + r0, PI]];
      for (const [cx, cz, a0] of corners) for (let t = 0; t <= 8; t++) { const a = a0 + t / 8 * PI / 2; loop.push([cx + Math.cos(a) * r0, cz + Math.sin(a) * r0]); }
      loop.push(loop[0]); }
    const pondLoop = blobPoly(X0 + PW * .27, Z0 + PD * .72, 77, 57, 40, .07); pondLoop.push(pondLoop[0]);
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const paths = [
      { w: 5, pts: loop }, { w: 3.6, pts: catmull(pondLoop, 3) },
      { w: 4, pts: wiggle([X0 + PW / 2, Z0], [cxp, czp - 22], 14) },
      { w: 4, pts: wiggle([X0, Z0 + PD / 2], [cxp - 22, czp], 16) },
      { w: 4, pts: wiggle([X0 + PW, Z0 + PD * .45], [cxp + 22, czp], 14) },
      { w: 4, pts: wiggle([X0 + PW * .45, Z0 + PD], [cxp, czp + 22], 12) },
      { w: 3.5, pts: wiggle([X0 + PW - 14, Z0 + 14], [band[0] + 9, band[1] - 9], 10, 3).concat(wiggle([band[0] - 10, band[1] + 8], [cxp + 16, czp - 16], 12, 4)) },
      { w: 3.5, pts: wiggle([X0 + 14, Z0 + 14], [courts[0] - 4, courts[3] + 6], 8, 3).concat(wiggle([courts[2] - 20, courts[3] + 6], [cxp - 16, czp - 16], 14, 4)) },
      { w: 3.5, pts: wiggle([X0 + 14, Z0 + PD - 14], [X0 + PW * .2, Z0 + PD * .86], 6, 3) },
      { w: 3.5, pts: wiggle([X0 + PW - 14, Z0 + PD - 14], [cxp + 16, czp + 16], 22, 5) },
      { w: 3, pts: wiggle([X0 + PW * .38, Z0 + PD * .62], [cxp - 18, czp + 12], 8, 3) },
    ];
    // ---- draw
    g.clearRect(0, 0, S, S);
    g.fillStyle = '#5c8b3b'; g.fillRect(0, 0, S, S);
    blot(g, S, S, 70, ['rgba(120,165,70,.28)', 'rgba(40,75,25,.25)', 'rgba(150,160,80,.16)', 'rgba(70,110,40,.3)'], 40, 200);
    g.save(); g.translate(...P(lawn[0], lawn[1])); g.fillStyle = 'rgba(255,255,255,.035)';
    for (let x = 0; x < (lawn[2] - lawn[0]) * kx; x += 16 * kx) g.fillRect(x, 0, 8 * kx, (lawn[3] - lawn[1]) * kz); g.restore();
    specks(g, S, S, 90000, ['rgba(30,60,20,.3)', 'rgba(130,170,80,.25)', 'rgba(90,130,50,.3)'], 1, 2.5);
    // flower beds
    for (let k = 0; k < 10; k++) { const [x, z] = P(RR(X0 + 30, X0 + PW - 30), RR(Z0 + 30, Z0 + PD - 30)); g.fillStyle = 'rgba(100,70,40,.9)'; g.beginPath(); g.ellipse(x, z, 18 + mr() * 20, 10 + mr() * 12, mr() * 3, 0, 7); g.fill(); for (let i = 0; i < 160; i++) { g.fillStyle = PK(['#d94a6a', '#f2d24a', '#e8e8f0', '#b05ad0', '#e87a3a']); g.fillRect(x + (mr() - .5) * 34, z + (mr() - .5) * 18, 3, 3); } }
    const stroke = (pts, w, cl) => { g.strokeStyle = cl; g.lineWidth = w * kx; g.lineJoin = g.lineCap = 'round'; g.beginPath(); pts.forEach((p, i) => { const q = P(p[0], p[1]); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.stroke(); };
    for (const pa of paths) stroke(pa.pts, pa.w + .9, '#a99c7f');
    for (const pa of paths) stroke(pa.pts, pa.w, '#d2c6a8');
    for (const pa of paths) { g.save(); g.setLineDash([2, 5]); stroke(pa.pts, pa.w * .6, 'rgba(160,150,125,.25)'); g.restore(); }
    // fountain plaza, bandstand pad
    const disc = (x, z, r, cl) => { const q = P(x, z); g.fillStyle = cl; g.beginPath(); g.ellipse(q[0], q[1], r * kx, r * kz, 0, 0, 7); g.fill(); };
    disc(cxp, czp, 24, '#b3a88f'); disc(cxp, czp, 23, '#d8cfbb');
    for (let r = 8; r < 23; r += 3) { const q = P(cxp, czp); g.strokeStyle = 'rgba(150,135,110,.5)'; g.lineWidth = 2; g.beginPath(); g.ellipse(q[0], q[1], r * kx, r * kz, 0, 0, 7); g.stroke(); }
    disc(band[0], band[1], 12, '#b3a88f'); disc(band[0], band[1], 11, '#d8cfbb');
    // sports courts
    { const [a, b] = P(courts[0], courts[1]), [c2, d2] = P(courts[2], courts[3]); g.fillStyle = '#7d8873'; g.fillRect(a, b, c2 - a, d2 - b);
      const court = (x, z, w, d, cl) => { const [p, q] = P(x, z); g.fillStyle = cl; g.fillRect(p, q, w * kx, d * kz); g.strokeStyle = '#f2f2ee'; g.lineWidth = 2; g.strokeRect(p + 3, q + 3, w * kx - 6, d * kz - 6); g.beginPath(); g.moveTo(p + w * kx / 2, q + 3); g.lineTo(p + w * kx / 2, q + d * kz - 3); g.stroke(); g.beginPath(); g.arc(p + w * kx / 2, q + d * kz / 2, 1.8 * kx, 0, 7); g.stroke(); };
      court(courts[0] + 4, courts[1] + 4, 28, 15, '#3d6c8f'); court(courts[0] + 4, courts[1] + 23, 28, 15, '#3d6c8f'); court(courts[0] + 40, courts[1] + 8, 36, 18, '#4f7f4a');
      g.strokeStyle = 'rgba(40,40,40,.6)'; g.lineWidth = 2; g.strokeRect(a + 2, b + 2, c2 - a - 4, d2 - b - 4); }
    // pond: stone rim, then cut out (water is a separate mesh slightly below)
    const poly = (pts, cl, grow = 0) => { g.fillStyle = cl; g.beginPath(); const c0 = pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length], [0, 0]); pts.forEach((p, i) => { const L = Math.hypot(p[0] - c0[0], p[1] - c0[1]) || 1, q = P(p[0] + (p[0] - c0[0]) / L * grow, p[1] + (p[1] - c0[1]) / L * grow); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.closePath(); g.fill(); };
    poly(pond, '#8f8a7e', 2.2); poly(pond, '#a7a294', 1.1);
    g.save(); g.globalCompositeOperation = 'destination-out'; poly(pond, '#000', 0); g.restore();
    MAT.park.map.needsUpdate = true;
    // ---- surface raster
    sRect(B.ix0, B.iz0, B.ix1, B.iz1, S_GRASS);
    for (const pa of paths) sLine(pa.pts, pa.w / 2, S_PLAZA);
    sDisc(cxp, czp, 23, S_PLAZA); sDisc(band[0], band[1], 11, S_PLAZA); sRect(courts[0], courts[1], courts[2], courts[3], S_PLAZA);
    for (let z = Math.floor(Z0 + PD * .5); z < Z0 + PD; z++) for (let x = Math.floor(X0); x < X0 + PW * .6; x++) if (inPoly(pond, x + .5, z + .5)) SURF[(z + HALF) * SN + x + HALF] = S_WATER;
    // ---- structures and dressing
    fountain(cxp, czp, 7.5); bandstand(band[0], band[1]);
    const SG = 2, nG = Math.ceil(PW / SG), mG = Math.ceil(PD / SG), clr = new Uint8Array(nG * mG);
    const mark = (x, z, r) => { for (let zz = Math.max(0, Math.floor((z - r - Z0) / SG)); zz <= Math.min(mG - 1, Math.ceil((z + r - Z0) / SG)); zz++) for (let xx = Math.max(0, Math.floor((x - r - X0) / SG)); xx <= Math.min(nG - 1, Math.ceil((x + r - X0) / SG)); xx++) clr[zz * nG + xx] = 1; };
    for (const pa of paths) for (let k = 1; k < pa.pts.length; k++) { const a = pa.pts[k - 1], b = pa.pts[k], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2); for (let t = 0; t <= n; t++) mark(lerp(a[0], b[0], t / n), lerp(a[1], b[1], t / n), pa.w / 2 + 2.6); }
    mark(cxp, czp, 28); mark(band[0], band[1], 15);
    const okAt = (x, z) => { const xx = Math.floor((x - X0) / SG), zz = Math.floor((z - Z0) / SG); return xx >= 0 && zz >= 0 && xx < nG && zz < mG && !clr[zz * nG + xx]; };
    const used = [];
    const spaced = (x, z, d) => { for (const u of used) if ((u[0] - x) ** 2 + (u[1] - z) ** 2 < d * d) return false; return true; };
    for (let k = 0; k < 9000 && used.length < 760; k++) {
      const x = RR(X0 + 2, X0 + PW - 2), z = RR(Z0 + 2, Z0 + PD - 2);
      if (!okAt(x, z)) continue;
      if (x > courts[0] - 4 && x < courts[2] + 4 && z > courts[1] - 4 && z < courts[3] + 4) continue;
      if (inPoly(pond, x, z) || Math.hypot(x - (X0 + PW * .27), (z - (Z0 + PD * .72)) * 56 / 36) < 66) continue;
      const edge = Math.min(x - X0, X0 + PW - x, z - Z0, Z0 + PD - z) < inset - 2;
      const n = .5 + .5 * Math.sin(x / 37 + 1.3) * Math.sin(z / 29 + .4);
      let p = edge ? .95 : .25 + .75 * n * n;
      if (x > lawn[0] && x < lawn[2] && z > lawn[1] && z < lawn[3]) p *= .06;
      if (R() > p) continue;
      if (!spaced(x, z, edge ? 7 : 6)) continue;
      used.push([x, z]); tree(x, z, RR(.9, 1.35));
    }
    // a few trees right at the pond edge, weeping over the water
    for (let k = 0; k < pond.length; k += 5) { const p = pond[k], c0 = [X0 + PW * .27, Z0 + PD * .72], L = Math.hypot(p[0] - c0[0], p[1] - c0[1]); const x = p[0] + (p[0] - c0[0]) / L * 6, z = p[1] + (p[1] - c0[1]) / L * 6; if (okAt(x, z)) tree(x, z, 1.1); }
    // benches along paths, facing the path
    for (const pa of paths) {
      let acc = 0, side = 1;
      for (let k = 1; k < pa.pts.length; k++) {
        const a = pa.pts[k - 1], b = pa.pts[k], L = Math.hypot(b[0] - a[0], b[1] - a[1]); acc += L;
        if (acc < 30 || L < .1) continue; acc = 0; side = -side;
        const nx = -(b[1] - a[1]) / L * side, nz = (b[0] - a[0]) / L * side, off = pa.w / 2 + 1.1;
        fur(F.bench, b[0] + nx * off, b[1] + nz * off, Math.atan2(-nx, -nz));
        if (R() < .3) fur(F.bin, b[0] + nx * off + (b[0] - a[0]) / L * 1.8, b[1] + nz * off + (b[1] - a[1]) / L * 1.8, 0);
      }
    }
    for (const pa of paths) MAP.paths.push({ points: pa.pts.filter((p, i) => i % 2 === 0 || i === pa.pts.length - 1).map(p => new V3(p[0], 0, p[1])), kind: 'park' });
    MAP.parks.push({ x0: B.ix0, z0: B.iz0, x1: B.ix1, z1: B.iz1, kind: 'central', pond });
    // pond water + stone rim wall
    const sh = new THREE.Shape(pond.map(p => new THREE.Vector2(p[0], -p[1])));
    const pg = new THREE.ShapeGeometry(sh); pg.rotateX(-PI / 2);
    pg.setAttribute('color', new THREE.Float32BufferAttribute(new Array(pg.attributes.position.count * 3).fill(1.05), 3));
    const pm = new THREE.Mesh(pg, MAT.water); pm.position.y = .0; pm.receiveShadow = true; pm.name = 'pond'; groundGroup.add(pm);
    const c0 = [X0 + PW * .27, Z0 + PD * .72];
    for (let k = 0; k < pond.length; k++) {
      const a = pond[k], b = pond[(k + 1) % pond.length], mx = (a[0] + b[0]) / 2 - c0[0], mz = (a[1] + b[1]) / 2 - c0[1], L = Math.hypot(mx, mz);
      vface('kerb', a[0], a[1], b[0], b[1], -.4, PH, [-mx / L, 0, -mz / L], 1, [[.6, .6, .6], [.6, .6, .6], [1, 1, 1], [1, 1, 1]]);
    }
  }

  /* =================== pocket parks & civic plaza (one 4x4 atlas of 512 px designs) =================== */
  const DESIGNS = [];
  function drawDesigns() {
    const [cv, g] = MAT.pocketC, S = 512;
    g.clearRect(0, 0, 2048, 2048);
    const lawnBase = () => { g.fillStyle = '#5c8b3b'; g.fillRect(0, 0, S, S); blot(g, S, S, 14, ['rgba(120,165,70,.28)', 'rgba(40,75,25,.25)'], 30, 120); specks(g, S, S, 9000, ['rgba(30,60,20,.3)', 'rgba(130,170,80,.25)'], 1, 2.2); };
    const pave = (cl = '#d2c6a8', edge = '#a99c7f') => [cl, edge];
    const path = (pts, w, cl = '#d2c6a8') => { for (const [ww, c] of [[w + 4, '#a99c7f'], [w, cl]]) { g.strokeStyle = c; g.lineWidth = ww; g.lineCap = g.lineJoin = 'round'; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0] * S, p[1] * S) : g.moveTo(p[0] * S, p[1] * S)); g.stroke(); } };
    const circ = (x, y, r, cl) => { g.fillStyle = cl; g.beginPath(); g.arc(x * S, y * S, r * S, 0, 7); g.fill(); };
    const designs = [
      () => { // A: crossing diagonals with a round planter
        lawnBase(); path([[0, 0], [1, 1]], 26); path([[1, 0], [0, 1]], 26); circ(.5, .5, .16, '#a99c7f'); circ(.5, .5, .15, '#d2c6a8'); circ(.5, .5, .07, '#5a3f2a'); circ(.5, .5, .06, '#4f8a3a');
        const t = []; for (let k = 0; k < 14; k++) { const a = k / 14 * 6.283, r = .36 + (k % 2) * .06; t.push([.5 + Math.cos(a) * r, .5 + Math.sin(a) * r]); }
        return { trees: t.filter(p => Math.abs(p[0] - p[1]) > .12 && Math.abs(p[0] + p[1] - 1) > .12), benches: [[.36, .5, PI / 2], [.64, .5, -PI / 2], [.5, .36, 0], [.5, .64, PI]], paths: [[[0, 0], [1, 1]], [[1, 0], [0, 1]]], plazas: [[.5, .5, .15]] };
      },
      () => { // B: loop path, playground, basketball half court
        lawnBase(); path([[.12, .12], [.88, .12], [.88, .88], [.12, .88], [.12, .12]], 22); path([[.5, 0], [.5, .12]], 22); path([[.5, .88], [.5, 1]], 22);
        g.fillStyle = '#c4553e'; g.beginPath(); g.ellipse(.32 * S, .32 * S, .13 * S, .1 * S, 0, 0, 7); g.fill(); g.fillStyle = '#3f7fb5'; g.beginPath(); g.ellipse(.36 * S, .36 * S, .06 * S, .05 * S, 0, 0, 7); g.fill();
        g.fillStyle = '#d9c59b'; g.beginPath(); g.ellipse(.26 * S, .4 * S, .05 * S, .05 * S, 0, 0, 7); g.fill();
        g.fillStyle = '#3d6c8f'; g.fillRect(.56 * S, .56 * S, .26 * S, .24 * S); g.strokeStyle = '#f2f2ee'; g.lineWidth = 3; g.strokeRect(.58 * S, .58 * S, .22 * S, .2 * S); g.beginPath(); g.arc(.69 * S, .58 * S, .07 * S, 0, PI); g.stroke();
        return { trees: [[.05, .05], [.05, .3], [.05, .6], [.05, .95], [.95, .05], [.95, .4], [.95, .7], [.95, .95], [.3, .05], [.7, .05], [.3, .95], [.75, .95], [.25, .7], [.7, .3]], benches: [[.18, .5, PI / 2], [.82, .5, -PI / 2], [.5, .18, 0]], paths: [[[.12, .12], [.88, .12], [.88, .88], [.12, .88], [.12, .12]]], plazas: [[.32, .32, .12], [.69, .68, .14]] };
      },
      () => { // C: paved square with a grid of trees
        lawnBase(); g.fillStyle = '#a99c7f'; g.fillRect(.08 * S, .08 * S, .84 * S, .84 * S); g.fillStyle = '#d8cfbb'; g.fillRect(.1 * S, .1 * S, .8 * S, .8 * S);
        g.strokeStyle = 'rgba(150,135,110,.45)'; g.lineWidth = 2; for (let k = .1; k <= .9; k += .05) { g.beginPath(); g.moveTo(k * S, .1 * S); g.lineTo(k * S, .9 * S); g.stroke(); g.beginPath(); g.moveTo(.1 * S, k * S); g.lineTo(.9 * S, k * S); g.stroke(); }
        const t = []; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const x = .2 + i * .2, y = .2 + j * .2; circ(x, y, .035, '#5a4a3a'); t.push([x, y]); }
        return { trees: t, benches: [[.3, .5, PI / 2], [.7, .5, -PI / 2], [.5, .3, 0], [.5, .7, PI]], paths: [[[.1, .5], [.9, .5]], [[.5, .1], [.5, .9]]], plazas: [[.5, .5, .42]], square: true };
      },
      () => { // D: meandering path, meadow
        lawnBase(); const pts = catmull([[0, .2], [.3, .35], [.55, .25], [.75, .55], [1, .7]], 8); path(pts, 20); path(catmull([[.4, 1], [.45, .7], [.55, .25]], 6), 18);
        return { trees: [[.1, .05], [.2, .6], [.15, .85], [.35, .55], [.65, .1], [.85, .2], [.9, .4], [.6, .8], [.8, .9], [.3, .1], [.08, .45], [.95, .95]], benches: [[.3, .42, PI], [.75, .47, 0]], paths: [pts], plazas: [] };
      },
      () => { // E: civic plaza: concentric paving, fountain in the lower half, flower beds
        g.fillStyle = '#d6ccb7'; g.fillRect(0, 0, S, S);
        for (let r = .44; r > .02; r -= .04) circ(.5, .62, r, r * 25 % 2 < 1 ? '#d9cfba' : '#cbbfa8');
        g.strokeStyle = 'rgba(140,125,100,.4)'; g.lineWidth = 2; for (let k = 0; k < 24; k++) { const a = k / 24 * 6.283; g.beginPath(); g.moveTo(.5 * S, .62 * S); g.lineTo((.5 + Math.cos(a) * .44) * S, (.62 + Math.sin(a) * .44) * S); g.stroke(); }
        for (const [x, y] of [[.12, .5], [.88, .5], [.12, .9], [.88, .9]]) { g.fillStyle = '#5a3f2a'; g.fillRect((x - .07) * S, (y - .05) * S, .14 * S, .1 * S); for (let i = 0; i < 80; i++) { g.fillStyle = PK(['#d94a6a', '#f2d24a', '#e8e8f0', '#4f8a3a']); g.fillRect((x - .065 + mr() * .13) * S, (y - .045 + mr() * .09) * S, 3, 3); } }
        noise(g, 0, 0, S, S, 9000, .08);
        return { trees: [[.06, .3], [.94, .3], [.06, .7], [.94, .7], [.3, .95], [.7, .95]], benches: [[.3, .62, PI / 2], [.7, .62, -PI / 2], [.5, .85, PI]], paths: [], plazas: [[.5, .62, .48]], fountain: [.5, .62], square: true };
      },
      () => { // F: community garden beds
        lawnBase(); path([[.5, 0], [.5, 1]], 20); path([[0, .5], [1, .5]], 20);
        for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) for (let r = 0; r < 5; r++) { const x = .08 + i * .5, y = .08 + j * .5 + r * .075; g.fillStyle = '#6b4a30'; g.fillRect(x * S, y * S, .34 * S, .05 * S); for (let n = 0; n < 40; n++) { g.fillStyle = PK(['#3f7a32', '#5a9a3c', '#8ab34a', '#c94f3a']); g.fillRect((x + mr() * .34) * S, (y + mr() * .05) * S, 4, 4); } }
        return { trees: [[.04, .04], [.96, .04], [.04, .96], [.96, .96]], benches: [[.5, .44, 0], [.44, .5, PI / 2]], paths: [[[.5, 0], [.5, 1]], [[0, .5], [1, .5]]], plazas: [] };
      },
    ];
    designs.forEach((fn, i) => { g.save(); g.translate((i % 4) * S, (i >> 2) * S); g.beginPath(); g.rect(0, 0, S, S); g.clip(); DESIGNS[i] = fn(); g.restore(); });
    MAT.pocket.map.needsUpdate = true;
  }
  function fillDesign(B, slot) {
    initInterior(B, CNV);
    const D = DESIGNS[slot], S = 2048, u0 = (slot % 4) * 512 / S, v0 = (slot >> 2) * 512 / S;
    B.canvas = { key: 'pocket', u0, v0, u1: u0 + .25, v1: v0 + .25 };
    const Wd = B.ix1 - B.ix0, Dd = B.iz1 - B.iz0, P = (u, v) => [B.ix0 + u * Wd, B.iz0 + v * Dd];
    sRect(B.ix0, B.iz0, B.ix1, B.iz1, D.square ? S_PLAZA : S_GRASS);
    for (const pl of D.plazas) { const [x, z] = P(pl[0], pl[1]); sDisc(x, z, pl[2] * Wd, S_PLAZA); }
    for (const pa of D.paths) sLine(pa.map(p => P(p[0], p[1])), 2.6, S_PLAZA);
    for (const t of D.trees) { const [x, z] = P(t[0], t[1]); tree(x, z, RR(.9, 1.2)); }
    for (const b of D.benches) { const [x, z] = P(b[0], b[1]); fur(F.bench, x, z, b[2]); }
    if (D.fountain) { const [x, z] = P(D.fountain[0], D.fountain[1]); fountain(x, z, 7); }
    for (const pa of D.paths) MAP.paths.push({ points: pa.map(p => { const [x, z] = P(p[0], p[1]); return new V3(x, 0, z); }), kind: 'pocket' });
    MAP.parks.push({ x0: B.ix0, z0: B.iz0, x1: B.ix1, z1: B.iz1, kind: slot === 4 ? 'plaza' : 'pocket' });
  }
  function fillCivic(B) {
    fillDesign(B, 4);
    bld(B, 2, 0, B.nx - 4, 4, RI(7, 9), STY.stone);
    bld(B, Math.floor(B.nx / 2) - 2, 4, 4, 1, 3, STY.stone, { fixed: true });
  }

  /* =================== stadium =================== */
  function buildStadium(B) {
    initInterior(B, PLZ);
    const fx0 = 5, fz0 = 5, fx1 = B.nx - 5, fz1 = B.nz - 5;
    // stepped stands: the innermost row is the lowest
    const xa = 10, xb = B.nx - 10, za = 9, zb = B.nz - 9;
    for (let r = 0; r < 4; r++) {
      const h = 4 - r;
      for (let x = xa; x < xb; x += 6) { const w = Math.min(6, xb - x); bld(B, x, 1 + r, w, 1, h, STY.concrete, { fixed: true, roof: false }); bld(B, x, B.nz - 2 - r, w, 1, h, STY.concrete, { fixed: true, roof: false }); }
      for (let z = za; z < zb; z += 6) { const d = Math.min(6, zb - z); bld(B, 1 + r, z, 1, d, h, STY.concrete, { fixed: true, roof: false }); bld(B, B.nx - 2 - r, z, 1, d, h, STY.concrete, { fixed: true, roof: false }); }
    }
    setR(B, fx0, fz0, fx1 - fx0, fz1 - fz0, CNV);
    const X0 = cx2w(B, fx0), Z0 = cz2w(B, fz0), X1 = cx2w(B, fx1), Z1 = cz2w(B, fz1);
    B.canvas = { key: 'field', u0: 0, v0: 0, u1: 1, v1: 1, x0: X0, z0: Z0, x1: X1, z1: Z1 };
    const [cv, g] = MAT.fieldC, S0 = cv.width, S1 = cv.height, kx = S0 / (X1 - X0), kz = S1 / (Z1 - Z0);
    const cxm = (X1 - X0) / 2, czm = (Z1 - Z0) / 2;
    g.fillStyle = '#8d877d'; g.fillRect(0, 0, S0, S1); noise(g, 0, 0, S0, S1, 20000, .1);
    const oval = (r, cl) => { g.fillStyle = cl; g.beginPath(); const s = 42.2; g.moveTo((cxm - s) * kx, (czm - r) * kz); g.lineTo((cxm + s) * kx, (czm - r) * kz); g.ellipse((cxm + s) * kx, czm * kz, r * kx, r * kz, -PI / 2, 0, PI); g.lineTo((cxm - s) * kx, (czm + r) * kz); g.ellipse((cxm - s) * kx, czm * kz, r * kx, r * kz, PI / 2, 0, PI); g.closePath(); g.fill(); };
    oval(46.6, '#b3553e');
    for (let l = 0; l <= 8; l++) { g.save(); g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 1.2; const r = 36.5 + l * 1.22, s = 42.2; g.beginPath(); g.moveTo((cxm - s) * kx, (czm - r) * kz); g.lineTo((cxm + s) * kx, (czm - r) * kz); g.ellipse((cxm + s) * kx, czm * kz, r * kx, r * kz, -PI / 2, 0, PI); g.lineTo((cxm - s) * kx, (czm + r) * kz); g.ellipse((cxm - s) * kx, czm * kz, r * kx, r * kz, PI / 2, 0, PI); g.stroke(); g.restore(); }
    oval(36.4, '#4f9a3c');
    for (let k = -6; k < 6; k++) { g.fillStyle = k % 2 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.04)'; g.fillRect((cxm + k * 8.75) * kx, (czm - 34) * kz, 8.75 * kx, 68 * kz); }
    g.strokeStyle = '#f4f4ef'; g.lineWidth = 2.2;
    const rect = (x, z, w, d) => g.strokeRect((cxm + x) * kx, (czm + z) * kz, w * kx, d * kz);
    rect(-52.5, -34, 105, 68); g.beginPath(); g.moveTo(cxm * kx, (czm - 34) * kz); g.lineTo(cxm * kx, (czm + 34) * kz); g.stroke();
    g.beginPath(); g.ellipse(cxm * kx, czm * kz, 9.15 * kx, 9.15 * kz, 0, 0, 7); g.stroke();
    for (const s of [-1, 1]) { rect(s < 0 ? -52.5 : 52.5 - 16.5, -20.15, 16.5, 40.3); rect(s < 0 ? -52.5 : 52.5 - 5.5, -9.15, 5.5, 18.3); g.fillStyle = '#f4f4ef'; g.fillRect((cxm + s * 41.5) * kx - 2, czm * kz - 2, 4, 4); }
    MAT.field.map.needsUpdate = true;
    sRect(X0, Z0, X1, Z1, S_GRASS);
    for (const [x, z] of [[X0 + 6, Z0 + 6], [X1 - 6, Z0 + 6], [X0 + 6, Z1 - 6], [X1 - 6, Z1 - 6]]) floodlight(x, z, 34, Math.atan2(B.cx - x, B.cz - z));
    // goals
    for (const s of [-1, 1]) { const gx = X0 + cxm + s * 52.5, gz = Z0 + czm; for (const dz of [-3.66, 3.66]) stat(CYLg(.07, .07, 2.44, 6), '#ffffff', M(gx, PH + 1.22, gz + dz)); stat(CYLg(.07, .07, 7.32, 6), '#ffffff', M(gx, PH + 2.44, gz, PI / 2, 0, 0)); }
    for (let k = 0; k < 16; k++) tree(RR(B.ix0 + 2, B.ix1 - 2), PK([B.iz0 + 2.5, B.iz1 - 2.5]), .9);
    MAP.parks.push({ x0: X0, z0: Z0, x1: X1, z1: Z1, kind: 'stadium' });
  }

  /* =================== port =================== */
  function buildPort(B) {
    B.x1 = EDGE; B.sw.e = 0; B.z1 = PQUAY; B.sw.s = 0;
    initInterior(B, YD0); B.lvl0 = true;
    B.extra = [[B.ix0 + B.nx * CW, B.iz0, EDGE, B.iz1]];
    // freight rail corridor along z = 515 and the crane apron stay free
    const railRow0 = Math.floor((505 - B.iz0) / CW), apron = Math.floor((525 - B.iz0) / CW);
    // sheds and an office near the gate
    bld(B, 1, 1, 14, 9, 3, STY.warehouse); bld(B, 17, 1, 12, 9, 3, STY.warehouse);
    bld(B, B.nx - 8, 1, 6, 4, 3, STY.concrete);
    for (let x = cx2w(B, 31) + 3; x < cx2w(B, B.nx - 9); x += 3) MAP.parking.push({ x, z: cz2w(B, 1) + 3, ry: 0 });
    containers(B, 2, 12, B.nx - 4, railRow0 - 13, 3);
    MAP.rail.push({ points: [new V3(432, 0, 515), new V3(EDGE, 0, 515), new V3(1250, 0, 515)], elevated: false, kind: 'freight' });
    setR(B, 0, apron, B.nx, B.nz - apron, YD0);
    crane(520, '#2f6fa8'); crane(620, '#c4512a'); crane(720, '#2f6fa8');
    for (let x = 440; x < EDGE - 4; x += 18) stat(CYLg(.3, .35, .7, 8), '#2a2d30', M(x, .35, PQUAY - 1));
    gap(B, 'n', 600, 616);
    B.skipFace.w = [480, PQUAY];
  }

  /* =================== waterfront: promenade, beach, pier =================== */
  function buildWaterfront() {
    const k = RD.A, kz0 = ZL[BLVD][0] + k.c;  // 480 kerb
    // promenade pad x -250..426, z 480..540 (quay)
    const px0 = -250, px1 = XL[13][0] + RD.S.c;
    hrect('kerb', px0, kz0, px1, kz0 + KB, PH, 1); hrect('side', px0, kz0 + KB, px1, kz0 + k.sw, PH, 3);
    hrect('plaza', px0, kz0 + k.sw, px1, QUAY, PH, 4);
    vface('kerb', px1, kz0, px0, kz0, SB0, PH, [0, 0, -1]);
    sRect(px0, kz0, px1, kz0 + k.sw, S_SIDE); sRect(px0, kz0 + k.sw, px1, QUAY, S_PLAZA);
    const dark = [[.55, .58, .55], [.55, .58, .55], [1, 1, 1], [1, 1, 1]];
    for (const [a, b] of [[px0, PIER[0][0]], [PIER[0][2], px1]]) vface('quay', a, QUAY, b, QUAY, -4.5, PH, [0, 0, 1], 4, dark);
    vface('quay', px0, QUAY, px0, kz0, -4.5, PH, [-1, 0, 0], 4, dark);
    vface('quay', px1, QUAY, px1, PQUAY, -4.5, PH, [-1, 0, 0], 4, dark);
    vface('quay', px1, PQUAY, px1 + 4, PQUAY, -4.5, PH, [0, 0, 1], 4, dark); vface('quay', px1 + 4, PQUAY, EDGE, PQUAY, -4.5, 0, [0, 0, 1], 4, dark);
    railing([[px0 + .5, QUAY - .4], [PIER[0][0] - .4, QUAY - .4]]); railing([[PIER[0][2] + .4, QUAY - .4], [px1 - .5, QUAY - .4]]);
    for (let x = px0 + 8; x < px1 - 4; x += 12) { if (x > PIER[0][0] - 12 && x < PIER[0][2] + 12) continue; tree(x, kz0 + k.sw + 5, 1); }
    for (let x = px0 + 14; x < px1 - 6; x += 18) { if (x > PIER[0][0] - 6 && x < PIER[0][2] + 6) continue; fur(F.bench, x, QUAY - 3, 0); if (R() < .4) fur(F.bin, x + 2, QUAY - 3.4, 0); }
    MAP.blocks.push({ x0: px0, z0: kz0, x1: px1, z1: QUAY });
    MAP.walkways.push({ ax: 'x', o: QUAY - 7, from: px0, to: px1 });
    MAP.paths.push({ points: [new V3(px0 + 2, 0, QUAY - 9), new V3(px1 - 2, 0, QUAY - 9)], kind: 'promenade' });
    // gateway arch at the pier root
    { const x = (PIER[0][0] + PIER[0][2]) / 2, z = QUAY - 6, cl = '#d7dde2';
      for (const s of [-1, 1]) stat(BOXg(1.2, 12, 1.2), cl, M(x + s * 9, PH + 6, z));
      stat(new THREE.TorusGeometry(9, .5, 8, 24, PI), cl, M(x, PH + 12, z));
      stat(BOXg(10, 1.6, .3), '#2f5f9e', M(x, PH + 13.2, z)); }
    // pier: deck, sides, pilings, railings, lamps (npc) along its centre path
    for (const [x0, z0, x1, z1] of PIER) {
      hrect('pier', x0, z0, x1, z1, PH, z0 === PIER[0][1] ? 4 : -4);
      sRect(x0, z0, x1, z1, S_PIER);
      for (let x = x0 + 1; x < x1; x += 5) for (const z of [z0 + 1, z1 - 1]) stat(CYLg(.28, .3, 6, 8), '#5a4634', M(x, -3, z));
      for (let z = z0 + 1; z < z1; z += 5) for (const x of [x0 + 1, x1 - 1]) stat(CYLg(.28, .3, 6, 8), '#5a4634', M(x, -3, z));
    }
    const [s0, h0] = PIER;
    vface('pier', s0[0], s0[1], s0[0], s0[3], -.45, PH, [-1, 0, 0], 4); vface('pier', s0[2], s0[3], s0[2], s0[1], -.45, PH, [1, 0, 0], 4);
    vface('pier', h0[0], h0[1], s0[0], h0[1], -.45, PH, [0, 0, -1], 4); vface('pier', s0[2], h0[1], h0[2], h0[1], -.45, PH, [0, 0, -1], 4);
    vface('pier', h0[0], h0[3], h0[2], h0[3], -.45, PH, [0, 0, 1], 4); vface('pier', h0[0], h0[1], h0[0], h0[3], -.45, PH, [-1, 0, 0], 4); vface('pier', h0[2], h0[3], h0[2], h0[1], -.45, PH, [1, 0, 0], 4);
    railing([[s0[0] + .3, s0[1] + 1], [s0[0] + .3, h0[1] + .3], [h0[0] + .3, h0[1] + .3], [h0[0] + .3, h0[3] - .3], [h0[2] - .3, h0[3] - .3], [h0[2] - .3, h0[1] + .3], [s0[2] - .3, h0[1] + .3], [s0[2] - .3, s0[1] + 1]]);
    for (let z = s0[1] + 20; z < s0[3]; z += 22) { fur(F.bench, s0[0] + 1.6, z, PI / 2); fur(F.bench, s0[2] - 1.6, z + 11, -PI / 2); }
    for (let x = h0[0] + 6; x < h0[2] - 4; x += 12) fur(F.bench, x, h0[3] - 1.8, PI);
    MAP.paths.push({ points: [new V3(130, 0, QUAY + 2), new V3(130, 0, 640), new V3(130, 0, 709), new V3(104, 0, 709)], kind: 'pier' });
    MAP.paths.push({ points: [new V3(130, 0, 709), new V3(156, 0, 709)], kind: 'pier' });
    MAP.walkways.push({ ax: 'z', o: 130, from: QUAY - 4, to: 714 });
    // beach: sidewalk + boardwalk pad, then sand sloping into the bay
    const bx0 = -EDGE, bx1 = px0, bw = kz0 + k.sw + 8;
    hrect('kerb', bx0, kz0, bx1, kz0 + KB, PH, 1); hrect('side', bx0, kz0 + KB, bx1, kz0 + k.sw, PH, 3);
    hrect('pier', bx0, kz0 + k.sw, bx1, bw, PH, -4);
    vface('kerb', bx1, kz0, bx0, kz0, SB0, PH, [0, 0, -1]); vface('kerb', bx0, kz0, bx0, bw, -.3, PH, [-1, 0, 0]);
    sRect(bx0, kz0, bx1, kz0 + k.sw, S_SIDE); sRect(bx0, kz0 + k.sw, bx1, bw, S_PIER);
    beachGrid(-EDGE, bx1, bw, 660); beachGrid(-1200, -EDGE, kz0 + 5, 660);
    for (let z = Math.floor(bw); z < 600; z++) for (let x = Math.floor(bx0); x < bx1; x++) SURF[(z + HALF) * SN + x + HALF] = z + .5 < beachS(x + .5) ? S_SAND : S_WATER;
    MAP.blocks.push({ x0: bx0, z0: kz0, x1: bx1, z1: bw });
    MAP.walkways.push({ ax: 'x', o: kz0 + k.sw + 4, from: bx0, to: bx1 });
    MAP.paths.push({ points: [new V3(bx0 + 2, 0, kz0 + k.sw + 4), new V3(bx1 - 2, 0, kz0 + k.sw + 4)], kind: 'boardwalk' });
    for (let x = bx0 + 10; x < bx1 - 6; x += 16) fur(F.palm, x + RR(-2, 2), bw + 3, R() * 6, RR(.85, 1.15));
    for (let k2 = 0; k2 < 70; k2++) { const x = RR(bx0 + 20, bx1 - 20), z = RR(bw + 9, beachS(x) - 9); fur(F.umbrella, x, z, R() * 6, RR(.9, 1.1), (() => { const c = new THREE.Color(PK(UMB_TINT)); return [c.r, c.g, c.b]; })()); }
    for (const x of [-660, -430]) lifeguard(x, beachS(x) - 11);
    for (const x of [-560, -330]) { const z = beachS(x) - 22; for (const dx of [-4.5, 4.5]) stat(CYLg(.06, .06, 2.5, 6), '#dddddd', M(x + dx, 1.25, z)); stat(BOXg(9, .9, .04), '#2a2a2a', M(x, 2, z)); }
  }
  function beachGrid(x0, x1, z0, z1) {
    const dx = 5, dz = 2.5, nx = Math.ceil((x1 - x0) / dx), nz = Math.ceil((z1 - z0) / dz);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const xa = x0 + i * dx, xb = Math.min(x1, xa + dx), za = z0 + j * dz, zb = Math.min(z1, za + dz);
      const P = [[xa, beachH(xa, za), za], [xb, beachH(xb, za), za], [xb, beachH(xb, zb), zb], [xa, beachH(xa, zb), zb]];
      const cl = P.map(p => { const d = p[2] - beachS(p[0]); const w = 1 - .24 * sstep(-16, -3, d); return [w, w * .98, w * .95]; });
      // normal from the slope
      const n0 = [0, 1, 0]; const sy = (P[3][1] - P[0][1]) / dz; const L = Math.hypot(sy, 1); n0[1] = 1 / L; n0[2] = -sy / L;
      quad('sand', P, P.map(p => [p[0] / 6, -p[2] / 6]), n0, cl);
    }
  }

  /* =================== emission: blocks =================== */
  function sub(intervals, a0, a1) { // [a0,a1] minus intervals → list
    let out = [[a0, a1]];
    for (const [c0, c1] of intervals) { const nx = []; for (const [p, q] of out) { if (c1 <= p || c0 >= q) nx.push([p, q]); else { if (c0 > p) nx.push([p, c0]); if (c1 < q) nx.push([c1, q]); } } out = nx; }
    return out.filter(([p, q]) => q - p > .01);
  }
  function emitBlock(B) {
    const { x0, z0, x1, z1, sw } = B, k = KB, N = sw.n, S = sw.s, Wd = sw.w, E = sw.e;
    const gl = s => B.gapList.filter(g => g.side === s).map(g => [g.a0, g.a1]);
    // kerb strips + sidewalks (ring), cut by driveway gaps
    const ring = [];
    if (N) { ring.push(['kerb', 'n', x0, z0, x1, z0 + k], ['side', 'n', x0 + (Wd ? k : 0), z0 + k, x1 - (E ? k : 0), z0 + N]); }
    if (S) { ring.push(['kerb', 's', x0, z1 - k, x1, z1], ['side', 's', x0 + (Wd ? k : 0), z1 - S, x1 - (E ? k : 0), z1 - k]); }
    if (Wd) { ring.push(['kerb', 'w', x0, z0 + (N ? k : 0), x0 + k, z1 - (S ? k : 0)], ['side', 'w', x0 + k, z0 + N, x0 + Wd, z1 - S]); }
    if (E) { ring.push(['kerb', 'e', x1 - k, z0 + (N ? k : 0), x1, z1 - (S ? k : 0)], ['side', 'e', x1 - E, z0 + N, x1 - k, z1 - S]); }
    for (const [mat, side, a, b, c, d] of ring) {
      const horiz = side === 'n' || side === 's';
      for (const [p, q] of sub(gl(side), horiz ? a : b, horiz ? c : d)) {
        if (horiz) { hrect(mat, p, b, q, d, PH, mat === 'kerb' ? 1 : 3); sRect(p, b, q, d, S_SIDE); } else { hrect(mat, a, p, c, q, PH, mat === 'kerb' ? 1 : 3); sRect(a, p, c, q, S_SIDE); }
      }
    }
    // driveway gaps (level with the road)
    for (const g of B.gapList) {
      const r = g.side === 'n' ? [g.a0, z0, g.a1, z0 + N] : g.side === 's' ? [g.a0, z1 - S, g.a1, z1] : g.side === 'w' ? [x0, g.a0, x0 + Wd, g.a1] : [x1 - E, g.a0, x1, g.a1];
      hrect('yard', r[0], r[1], r[2], r[3], 0, 6); sRect(r[0], r[1], r[2], r[3], S_LOT);
      const horiz = g.side === 'n' || g.side === 's';
      if (horiz) { vface('kerb', g.a0, r[1], g.a0, r[3], SB0, PH, [1, 0, 0]); vface('kerb', g.a1, r[3], g.a1, r[1], SB0, PH, [-1, 0, 0]); }
      else { vface('kerb', r[2], g.a0, r[0], g.a0, SB0, PH, [0, 0, 1]); vface('kerb', r[0], g.a1, r[2], g.a1, SB0, PH, [0, 0, -1]); }
    }
    // outer kerb faces toward the roads
    const skip = s => (B.skipFace[s] ? [B.skipFace[s]] : []).concat(gl(s));
    if (N) for (const [p, q] of sub(skip('n'), x0, x1)) vface('kerb', q, z0, p, z0, SB0, PH, [0, 0, -1]);
    if (S) for (const [p, q] of sub(skip('s'), x0, x1)) vface('kerb', p, z1, q, z1, SB0, PH, [0, 0, 1]);
    if (Wd) for (const [p, q] of sub(skip('w'), z0, z1)) vface('kerb', x0, p, x0, q, SB0, PH, [-1, 0, 0]);
    if (E) for (const [p, q] of sub(skip('e'), z0, z1)) vface('kerb', x1, q, x1, p, SB0, PH, [1, 0, 0]);
    // interior
    const { nx, nz, r } = B;
    const tileOf = { [PLZ]: ['plaza', PH, 4], [GRS]: ['grass', PH, 8], [YRD]: ['yard', PH, 6], [YD0]: ['yard', 0, 6] };
    const used = new Uint8Array(nx * nz);
    for (let zz = 0; zz < nz; zz++) for (let xx = 0; xx < nx; xx++) {
      const i = zz * nx + xx, code = r[i]; if (used[i] || !tileOf[code]) continue;
      let w = 1; while (xx + w < nx && r[i + w] === code && !used[i + w]) w++;
      let h = 1; outer: while (zz + h < nz) { for (let t = 0; t < w; t++) { const j = (zz + h) * nx + xx + t; if (r[j] !== code || used[j]) break outer; } h++; }
      for (let a = 0; a < h; a++) used.fill(1, (zz + a) * nx + xx, (zz + a) * nx + xx + w);
      const [mat, y, tile] = tileOf[code], tint = code === GRS ? (() => { const v = RR(.9, 1.06); return [v, v * RR(.98, 1.03), v * .97]; })() : null;
      const ax = cx2w(B, xx), az = cz2w(B, zz), bx = cx2w(B, xx + w), bz = cz2w(B, zz + h);
      hrect(mat, ax, az, bx, bz, y, tile, tint); sRect(ax, az, bx, bz, RSURF[code]);
    }
    if (B.extra) for (const e of B.extra) { hrect('yard', e[0], e[1], e[2], e[3], 0, 6); sRect(e[0], e[1], e[2], e[3], S_LOT); }
    // faces between raised and level-0 areas inside the block
    const lvl = (xx, zz) => xx < 0 || zz < 0 || xx >= nx || zz >= nz ? 2 : RAISED[r[zz * nx + xx]];
    for (let zz = 0; zz < nz; zz++) for (let xx = 0; xx < nx; xx++) {
      if (lvl(xx, zz)) continue;
      const ax = cx2w(B, xx), az = cz2w(B, zz), bx = ax + CW, bz = az + CW;
      // neighbours: raised interior cell or the ring (2 = outside the raster: ring if that side has a sidewalk)
      const nb = [[xx, zz - 1, 'n', ax, az, bx, az, [0, 0, 1]], [xx, zz + 1, 's', bx, bz, ax, bz, [0, 0, -1]], [xx - 1, zz, 'w', ax, bz, ax, az, [1, 0, 0]], [xx + 1, zz, 'e', bx, az, bx, bz, [-1, 0, 0]]];
      for (const [qx, qz, side, pa, pb, qa, qb, n] of nb) {
        const L = lvl(qx, qz);
        if (L === 1) vface('kerb', pa, pb, qa, qb, SB0, PH, n);
        else if (L === 2 && sw[side]) {
          const horiz = side === 'n' || side === 's', a = horiz ? Math.min(pa, qa) : Math.min(pb, qb), b = horiz ? Math.max(pa, qa) : Math.max(pb, qb);
          for (const [p, q] of sub(gl(side), a, b)) horiz ? vface('kerb', pa < qa ? p : q, pb, pa < qa ? q : p, qb, SB0, PH, n) : vface('kerb', pa, pb < qb ? p : q, qa, pb < qb ? q : p, SB0, PH, n);
        }
      }
    }
    // lots (level 0) with stalls; margins as plain yard
    for (const L of B.lots) emitLot(L);
    // canvases
    if (B.canvas) {
      const c = B.canvas, X0 = c.x0 != null ? c.x0 : B.ix0, Z0 = c.z0 != null ? c.z0 : B.iz0, X1 = c.x1 != null ? c.x1 : B.ix1, Z1 = c.z1 != null ? c.z1 : B.iz1;
      hrect(c.key, X0, Z0, X1, Z1, PH, (x, z) => [lerp(c.u0, c.u1, (x - X0) / (X1 - X0)), 1 - lerp(c.v0, c.v1, (z - Z0) / (Z1 - Z0))]);
    }
    MAP.blocks.push({ x0, z0, x1, z1 });
  }
  function emitLot(L) {
    const mod = 18, nMod = Math.max(1, Math.floor((L.z1 - L.z0) / mod + 1e-6)), mz = ((L.z1 - L.z0) - nMod * mod) / 2;
    const nst = Math.floor((L.x1 - L.x0) / 2.6), mx = ((L.x1 - L.x0) - nst * 2.6) / 2;
    const ax = L.x0 + mx, bx = L.x1 - mx, az = L.z0 + mz, bz = L.z1 - mz;
    if ((L.z1 - L.z0) < mod - .1) { hrect('yard', L.x0, L.z0, L.x1, L.z1, 0, 6); sRect(L.x0, L.z0, L.x1, L.z1, S_LOT); return; }
    hrect('lot', ax, az, bx, bz, 0, (x, z) => [(x - ax) / 5.2, (z - az) / mod]);
    hrect('yard', L.x0, L.z0, L.x1, az, 0, 6); hrect('yard', L.x0, bz, L.x1, L.z1, 0, 6);
    hrect('yard', L.x0, az, ax, bz, 0, 6); hrect('yard', bx, az, L.x1, bz, 0, 6);
    sRect(L.x0, L.z0, L.x1, L.z1, S_LOT);
    for (let m = 0; m < nMod; m++) for (const [dz, ry] of [[2.7, 0], [mod - 2.7, PI]]) for (let s = 0; s < nst; s++) MAP.parking.push({ x: ax + 1.3 + s * 2.6, z: az + m * mod + dz, ry, lot: true });
    MAP.lots.push({ x0: L.x0, z0: L.z0, x1: L.x1, z1: L.z1 });
  }

  /* =================== emission: roads =================== */
  function roadQuad(key, ax, c, hw, a0, a1, v0, v1, y = 0) {
    const sg = Math.sign(a1 - a0) || 1, u = ax === 'x' ? [0, 0, sg] : [-sg, 0, 0];
    const at = (a, uu) => { const off = (uu - .5) * 2 * hw; return ax === 'x' ? [a + u[0] * off, y, c + u[2] * off] : [c + u[0] * off, y, a + u[2] * off]; };
    quad(key, [at(a0, 0), at(a1, 0), at(a1, 1), at(a0, 1)], [[0, v0], [0, v1], [1, v1], [1, v0]], NUP);
  }
  function piece(ax, c, K, a0, a1, cap0, cap1, key) {
    const k = RD[K], L = a1 - a0; key = key || (K === 'A' ? 'ave' : 'str');
    if (L <= .5) return;
    let m0 = a0, m1 = a1;
    const capOk = L > 2 * k.cap + 4;
    if (cap0 && capOk) { roadQuad(key, ax, c, k.c, a0, a0 + k.cap, 0, .25); m0 += k.cap; }
    if (cap1 && capOk) { roadQuad(key, ax, c, k.c, a1, a1 - k.cap, 0, .25); m1 -= k.cap; }
    const n = Math.max(1, Math.round((m1 - m0) / k.per)), tl = (m1 - m0) / n;
    for (let t = 0; t < n; t++) roadQuad(key, ax, c, k.c, m0 + t * tl, m0 + (t + 1) * tl, .25, 1);
    if (key === 'str' || key === 'ave') pieces.push({ ax, c, K, a0: m0, a1: m1 });
  }
  function buildRoads() {
    // x-lines: N-S roads (and every junction square)
    for (let i = 0; i < NXL; i++) {
      const [c, K] = XL[i], k = RD[K];
      let st = null;
      for (let j = 0; j < NZL; j++) {
        const sIn = j > 0 && xs[i][j - 1], sOut = j < NZL - 1 && xs[i][j];
        if (!sIn && !sOut) continue;
        const z = ZL[j][0], hz = RD[ZL[j][1]].c, J = hasZ(i, j);
        if (J) { hrect('asph', c - k.c, z - hz, c + k.c, z + hz, 0, 16); MAP.intersections.push({ x: c, z }); }
        if (sIn && st && (J || !sOut)) { piece('z', c, K, st.a, J ? z - hz : z, st.cap, J); st = null; }
        if (sOut && !st) st = { a: J ? z + hz : z, cap: J };
      }
    }
    for (let j = 0; j < NZL; j++) {
      const [c, K] = ZL[j];
      let st = null;
      for (let i = 0; i < NXL; i++) {
        const sIn = i > 0 && zs[j][i - 1], sOut = i < NXL - 1 && zs[j][i];
        if (!sIn && !sOut) continue;
        const x = XL[i][0], hx = RD[XL[i][1]].c, J = hasX(i, j);
        if (sIn && st && (J || !sOut)) { piece('x', c, K, st.a, J ? x - hx : x, st.cap, J); st = null; }
        if (sOut && !st) st = { a: J ? x + hx : x, cap: J };
      }
    }
    // lanes and walkways along each run of consecutive segments
    const runs = (n, has) => { const out = []; let a = -1; for (let t = 0; t <= n; t++) { if (t < n && has(t)) { if (a < 0) a = t; } else if (a >= 0) { out.push([a, t]); a = -1; } } return out; };
    XL.forEach(([c, K], i) => {
      const k = RD[K];
      for (const [ja, jb] of runs(NZL - 1, j => xs[i][j])) {
        const from = ja === 0 ? -HALF : ZL[ja][0], to = jb === NZL - 1 ? ZL[jb][0] : ZL[jb][0];
        for (const o of k.lanes) { MAP.lanes.push({ ax: 'z', o: c - o, dir: 1, from, to }, { ax: 'z', o: c + o, dir: -1, from, to }); }
        for (const s of [-1, 1]) { const o = c + s * (k.c + k.sw / 2); if (Math.abs(o) < EDGE) MAP.walkways.push({ ax: 'z', o, from: Math.max(from, -EDGE), to }); }
      }
    });
    ZL.forEach(([c, K], j) => {
      const k = RD[K];
      for (const [ia, ib] of runs(NXL - 1, i => zs[j][i])) {
        const from = ia === 0 ? -HALF : XL[ia][0], to = ib === NXL - 1 ? HALF : XL[ib][0];
        for (const o of k.lanes) { MAP.lanes.push({ ax: 'x', o: c + o, dir: 1, from, to }, { ax: 'x', o: c - o, dir: -1, from, to }); }
        for (const s of [-1, 1]) { const o = c + s * (k.c + k.sw / 2); if (Math.abs(o) < EDGE) MAP.walkways.push({ ax: 'x', o, from: Math.max(from, -EDGE), to: Math.min(to, EDGE) }); }
      }
    });
  }
  // kerbside parking, street trees, hydrants, bins: after blocks and roads are known
  function streetDressing() {
    const nearGap = (x, z, r) => { for (const g of gaps) { const B = g.B; let rx0, rz0, rx1, rz1; if (g.side === 'n' || g.side === 's') { rx0 = g.a0; rx1 = g.a1; rz0 = g.side === 'n' ? B.z0 - 8 : B.z1 - B.sw.s; rz1 = g.side === 'n' ? B.z0 + B.sw.n : B.z1 + 8; } else { rz0 = g.a0; rz1 = g.a1; rx0 = g.side === 'w' ? B.x0 - 8 : B.x1 - B.sw.e; rx1 = g.side === 'w' ? B.x0 + B.sw.w : B.x1 + 8; } if (x > rx0 - r && x < rx1 + r && z > rz0 - r && z < rz1 + r) return true; } return false; };
    let nPark = 0;
    for (const P of pieces) {
      const k = RD[P.K];
      for (const s of [-1, 1]) {
        const o = P.c + s * k.pk;
        const side = P.c + s * (k.c + 1);
        if (Math.abs(side) > EDGE - 2) continue;
        for (let a = P.a0 + 4; a < P.a1 - 4; a += 6.5) {
          const x = P.ax === 'x' ? a : o, z = P.ax === 'x' ? o : a;
          if (z > 482 && z < 600) continue;
          const f = Math.exp(-((x - DTX) ** 2 + (z - DTZ) ** 2) / (300 * 300));
          if (R() > (f > .5 ? .32 : .5) || nearGap(x, z, 3)) continue;
          if (nPark > 1500) continue;
          nPark++;
          MAP.parking.push({ x, z, ry: P.ax === 'x' ? (s > 0 ? PI / 2 : -PI / 2) : (s > 0 ? PI : 0) });
        }
      }
    }
    for (const B of blocks) {
      if (!B.dress) continue;
      const { x0, z0, x1, z1, sw } = B;
      const sides = [['n', x0, z0, 1, 0, x1 - x0, 1, 8], ['s', x0, z1, 1, 0, x1 - x0, -1, 30], ['w', x0, z0, 0, 1, z1 - z0, 1, 8], ['e', x1, z0, 0, 1, z1 - z0, -1, 30]];
      for (const [side, ex, ez, ax, az, len, inw, lamp0] of sides) {
        if (!sw[side]) continue;
        const ix = az ? inw : 0, iz = ax ? inw : 0, d = 1.3;
        const lamps = []; for (let t = lamp0; t < len - 6; t += 44) lamps.push(t);
        const step = B.dress.treeStep || 11, p = B.dress.trees != null ? B.dress.trees : .85;
        for (let t = 9; t < len - 9; t += step) {
          if (lamps.some(l => Math.abs(l - t) < 3.2)) continue;
          const x = ex + ax * t + ix * d, z = ez + az * t + iz * d;
          if (nearGap(x, z, 2.5) || R() > p) continue;
          tree(x, z, .85);
        }
        if (R() < .55) { const t = RR(14, len - 14); const x = ex + ax * t + ix * .8, z = ez + az * t + iz * .8; if (!nearGap(x, z, 3)) fur(F.hydrant, x, z, 0); }
        if (R() < .35) { const t = PK([12, len - 12]); fur(F.bin, ex + ax * t + ix * 1, ez + az * t + iz * 1, 0); }
        if (B.dress.bench && R() < .45) { const t = RR(16, len - 16); fur(F.bench, ex + ax * t + ix * (sw[side] - 1), ez + az * t + iz * (sw[side] - 1), Math.atan2(-ix, -iz)); }
      }
    }
  }

  /* =================== rail: elevated line over the rail avenue =================== */
  function buildRail() {
    const pts = [], y = 9.5, jx = XL.map(([x, K]) => [x, RD[K].c]);
    let x = -1400;
    pts.push(new V3(x, y, RAILZ));
    while (x < 1400) {
      let nx = x + 24;
      for (const [jc, hw] of jx) { if (nx > jc - hw - 1.5 && nx < jc + hw + 1.5) { nx = (jc - hw - 1.5 > x + 4) ? jc - hw - 1.5 : jc + hw + 1.5; break; } }
      x = Math.min(1400, nx); pts.push(new V3(x, y, RAILZ));
    }
    MAP.rail.push({ points: pts, elevated: true, kind: 'metro' });
  }

  /* =================== outskirts =================== */
  const outGroup = new THREE.Group(); outGroup.name = 'map-outskirts'; scene.add(outGroup);
  function buildOutskirts() {
    // land: everything except the city square and the bay, slightly below the city ground
    const sh = new THREE.Shape([[-7000, -7000], [7000, -7000], [7000, 7000], [-7000, 7000]].map(p => new THREE.Vector2(p[0], -p[1])));
    const hole = [[-EDGE, -EDGE], [EDGE, -EDGE], ...COAST_E, ...COAST_W.slice().reverse(), [-1200, 485], [-EDGE, 485]];
    sh.holes.push(new THREE.Path(hole.map(p => new THREE.Vector2(p[0], -p[1]))));
    const lg = new THREE.ShapeGeometry(sh); lg.rotateX(-PI / 2);
    const land = new THREE.Mesh(lg, MAT.outland); land.position.y = -.1; land.receiveShadow = true; outGroup.add(land);
    // coast walls
    const coast = [...COAST_E, null, ...COAST_W.slice().reverse(), [-1200, 485]];
    for (let k = 1; k < coast.length; k++) {
      const a = coast[k - 1], b = coast[k]; if (!a || !b) continue;
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      let n = [-dz / L, 0, dx / L]; if (n[0] * (0 - mx) + n[2] * (2400 - mz) < 0) n = [-n[0], 0, -n[2]];
      vface('quay', a[0], a[1], b[0], b[1], -6, -.1, n, 6, [[.5, .5, .48], [.5, .5, .48], [.9, .9, .88], [.9, .9, .88]]);
    }
    // roads continuing out of the city
    const ext = [];
    XL.forEach(([c, K]) => ext.push({ ax: 'z', c, K, a0: -EDGE, a1: -2600 }));
    ZL.forEach(([c, K], j) => { if (zs[j][0]) ext.push({ ax: 'x', c, K, a0: -EDGE, a1: -2600 }); if (zs[j][NXL - 2]) ext.push({ ax: 'x', c, K, a0: EDGE, a1: 2600 }); });
    for (const c of [-1150, -1650]) ext.push({ ax: 'x', c, K: 'S', a0: -2600, a1: 2600, out: true });
    for (const c of [-1150, 1150, -1700, 1700]) ext.push({ ax: 'z', c, K: 'S', a0: -2600, a1: c < 0 ? Math.min(400, interpZ(COAST_W, c) - 30) : Math.min(500, interpZ(COAST_E, c) - 30), out: true });
    const roadsZ = ext.filter(e => e.ax === 'z'), roadsX = ext.filter(e => e.ax === 'x');
    const inWorld = (x, z) => Math.abs(x) < EDGE + 1 && z > -EDGE - 1 && z < 800;
    for (const e of ext) {
      const lo = Math.min(e.a0, e.a1), hi = Math.max(e.a0, e.a1), hw = RD[e.K].c;
      const cuts = [];
      if (e.ax === 'z') { for (const o of roadsX) { const ol = Math.min(o.a0, o.a1), oh = Math.max(o.a0, o.a1); if (e.c > ol && e.c < oh) cuts.push([o.c - RD[o.K].c, o.c + RD[o.K].c]); } }
      // world square is not outskirts
      const parts = sub(cuts, lo, hi).flatMap(([p, q]) => {
        if (e.ax === 'z' && Math.abs(e.c) < EDGE + 1) return sub([[-EDGE, 800]], p, q);
        if (e.ax === 'x' && e.c > -EDGE - 1 && e.c < 800) return sub([[-EDGE, EDGE]], p, q);
        return [[p, q]];
      });
      for (const [p, q] of parts) { if (q - p < 1) continue; piece(e.ax, e.c, e.K, p, q, false, false, e.K === 'A' ? 'outA' : 'outS'); }
    }
    const nearRoad = (x, z, r) => { for (const e of ext) { const lo = Math.min(e.a0, e.a1), hi = Math.max(e.a0, e.a1), hw = RD[e.K].c + r; if (e.ax === 'z' ? (Math.abs(x - e.c) < hw && z > lo - hw && z < hi + hw) : (Math.abs(z - e.c) < hw && x > lo - hw && x < hi + hw)) return true; } return false; };
    const outWater = (x, z) => z > 470 && (x < -EDGE ? z > (x >= -1200 ? 470 : interpZ(COAST_W, x) - 15) : x > EDGE ? z > interpZ(COAST_E, x) - 15 : true);
    // buildings: houses near the city, taller clusters further out
    const boxes = [], N = 3400, towns = [[-1400, -1300], [1350, -1250], [0, -1900], [-1700, 200], [1600, 350], [-600, -1500], [700, -1600]];
    for (let k = 0; k < 16000 && boxes.length < N; k++) {
      const x = RR(-2700, 2700), z = RR(-2700, 1300);
      if (inWorld(x, z) || Math.abs(x) < EDGE + 14 && z < 800 && z > -EDGE - 14 || outWater(x, z) || nearRoad(x, z, 9)) continue;
      const dEdge = Math.max(Math.abs(x) - EDGE, -EDGE - z, 0);
      let town = 0; for (const [tx, tz] of towns) town = Math.max(town, Math.exp(-((x - tx) ** 2 + (z - tz) ** 2) / (260 * 260)));
      const p = .35 + .65 * Math.exp(-dEdge / 700) + town; if (R() > p * .8) continue;
      const tall = R() < .04 + town * .5;
      const w = tall ? RR(18, 34) : RR(9, 16), d = tall ? RR(18, 34) : RR(9, 14), h = tall ? RR(25, 70 + town * 90) : RR(5, 10);
      boxes.push([x, z, w, d, h, tall]);
    }
    const bg = new THREE.BoxGeometry(1, 1, 1); bg.translate(0, .5, 0);
    const bc = []; for (let i = 0; i < bg.attributes.position.count; i++) { const y = bg.attributes.position.getY(i), ny = bg.attributes.normal.getY(i); const v = ny > .5 ? .62 : .72 + .28 * y; bc.push(v, v, v); }
    bg.setAttribute('color', new THREE.Float32BufferAttribute(bc, 3));
    const im = new THREE.InstancedMesh(bg, MAT.out, boxes.length);
    boxes.forEach(([x, z, w, d, h, tall], i) => {
      im.setMatrixAt(i, _m.compose(_v.set(x, -.1, z), _q.set(0, 0, 0, 1), _s.set(w, h, d)));
      _c.set(tall ? PK(['#aab4bf', '#c9c3b6', '#8d9aa8', '#b9b0a4', '#9fb2be']) : PK(['#e8e2d6', '#d8cbb4', '#c9b8a0', '#bfc6cc', '#e2d0bc', '#d4d8cc'])).convertSRGBToLinear(); im.setColorAt(i, _c);
    });
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    outGroup.add(im);
    // trees
    const tg = merge([[new THREE.CylinderGeometry(.2, .3, 3, 5), '#6b4a30', M(0, 1.5, 0)], [new THREE.IcosahedronGeometry(2.6, 0), '#4d7f35', M(0, 4.6, 0)]]);
    const trees = [];
    for (let k = 0; k < 12000 && trees.length < 2600; k++) {
      const x = RR(-2600, 2600), z = RR(-2600, 1200);
      if (inWorld(x, z) || Math.abs(x) < EDGE + 4 && z > -EDGE - 4 && z < 800 || outWater(x, z) || nearRoad(x, z, 3)) continue;
      const n = Math.sin(x / 140) * Math.sin(z / 110 + 1); if (R() > .25 + .6 * n * n) continue;
      trees.push([x, z, RR(.8, 1.5)]);
    }
    const ti = new THREE.InstancedMesh(tg, MAT.out, trees.length);
    trees.forEach(([x, z, s], i) => { ti.setMatrixAt(i, _m.compose(_v.set(x, -.1, z), _q.setFromAxisAngle(UP, R() * 6), _s.set(s, s * RR(.85, 1.2), s))); _c.setRGB(RR(.85, 1.1), RR(.9, 1.1), RR(.8, 1)); ti.setColorAt(i, _c); });
    ti.instanceMatrix.needsUpdate = true; if (ti.instanceColor) ti.instanceColor.needsUpdate = true;
    outGroup.add(ti);
  }
  function buildWater() {
    // one opaque sheet for the bay (hidden under all land), lighter near the shore
    const xs_ = [-7000, -1300, -800, -250, 420, 800, 1300, 7000], zs_ = [480, 545, 600, 700, 900, 1500, 3000, 7000];
    const shade = z => { const t = sstep(545, 1300, z); return [lerp(1.25, .72, t), lerp(1.3, .8, t), lerp(1.12, .9, t)]; };
    const p = [], n = [], u = [], cl = [];
    for (let i = 0; i < xs_.length - 1; i++) for (let j = 0; j < zs_.length - 1; j++) {
      const P = [[xs_[i], zs_[j]], [xs_[i + 1], zs_[j]], [xs_[i + 1], zs_[j + 1]], [xs_[i], zs_[j + 1]]];
      for (const k of [0, 2, 1, 0, 3, 2]) { const [x, z] = P[k]; p.push(x, WL, z); n.push(0, 1, 0); u.push(x / 46, -z / 46); cl.push(...shade(z)); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
    const m = new THREE.Mesh(g, MAT.water); m.name = 'bay'; m.receiveShadow = true;
    m.onBeforeRender = () => { MAT.waterU.value = performance.now() / 1000 % 10000; };
    groundGroup.add(m);
    // rocks: riprap along the quays and groynes on the beach
    const rocks = [];
    for (let x = -248; x < 424; x += 2.6) if (x < PIER[0][0] - 1 || x > PIER[0][2] + 1) rocks.push([x + RR(-.6, .6), QUAY + RR(.8, 2.2), RR(.9, 1.6)]);
    for (let x = 428; x < 1000; x += 2.8) rocks.push([x + RR(-.6, .6), PQUAY + RR(.8, 2.2), RR(.9, 1.7)]);
    for (const gx of [-720, -540, -380]) { const s = beachS(gx); for (let z = s - 12; z < s + 40; z += 1.7) for (const dx of [-2, 0, 2]) rocks.push([gx + dx + RR(-.7, .7), z + RR(-.5, .5), RR(1, 1.8)]); }
    for (let z = 484; z < QUAY + 4; z += 2.2) rocks.push([-252 + RR(-1.5, .5), z, RR(1, 1.6)]);
    const rg = new THREE.DodecahedronGeometry(1, 0);
    const rgC = []; for (let i = 0; i < rg.attributes.position.count; i++) rgC.push(1, 1, 1); rg.setAttribute('color', new THREE.Float32BufferAttribute(rgC, 3));
    const ri = new THREE.InstancedMesh(rg, MAT.static, rocks.length);
    rocks.forEach(([x, z, s], i) => {
      const y = x < -250 && x > -800 ? Math.max(beachH(x, z), WL - 1) : WL - .2;
      ri.setMatrixAt(i, _m.compose(_v.set(x, y + s * .25, z), _q.setFromEuler(new THREE.Euler(R() * 3, R() * 3, R() * 3)), _s.set(s * RR(.8, 1.3), s * RR(.6, .9), s * RR(.8, 1.3))));
      const v = RR(.42, .62); _c.setRGB(v, v * .97, v * .92); ri.setColorAt(i, _c);
    });
    ri.instanceMatrix.needsUpdate = true; if (ri.instanceColor) ri.instanceColor.needsUpdate = true; ri.castShadow = true; ri.receiveShadow = true;
    groundGroup.add(ri);
  }

  /* =================== race course: ~2.6 km between the towers =================== */
  function clearAt(p, r) {
    const x0 = W.toI(p.x - r), x1 = W.toI(p.x + r), z0 = W.toI(p.z - r), z1 = W.toI(p.z + r), y0 = Math.max(0, W.toY(p.y - r)), y1 = Math.min(GY - 1, W.toY(p.y + r));
    for (let y = y0; y <= y1; y++) for (let z = Math.max(0, z0); z <= Math.min(GZ - 1, z1); z++) for (let x = Math.max(0, x0); x <= Math.min(GX - 1, x1); x++) if (W.grid[W.gi(x, y, z)]) return false;
    return true;
  }
  function buildRace() {
    const pts = [[130, 18, 505], [-60, 32, 330], [-60, 42, 150], [-60, 34, -120], [60, 30, RAILZ], [220, 40, RAILZ], [310, 36, -150], [310, 30, 70], [130, 44, 70], [-60, 40, 70], [-320, 14, 60], [-20, 24, 515]];
    MAP.raceCourse.length = 0;
    for (const [x, y, z] of pts) {
      const p = new V3(x, y, z);
      for (let k = 0; k < 40 && !clearAt(p, 11.5); k++) p.y += 4;
      MAP.raceCourse.push(p);
    }
  }

  /* =================== generate =================== */
  W.generate = () => {
    const t0 = performance.now();
    seed = 20261220;
    initMaterials();
    if (!DESIGNS.length) drawDesigns();
    clearGroup(groundGroup); clearGroup(outGroup);
    for (const k of ['lanes', 'intersections', 'blocks', 'walkways', 'paths', 'parking', 'rail', 'boatRoutes', 'lots', 'parks']) MAP[k].length = 0;
    MAP.railDrawn = false;
    occ.fill(0); SURF.fill(S_ROAD); GB = {};
    specs = []; fspecs = []; statics = []; blocks = []; gaps = []; pieces = [];
    // ---- blocks and land use
    const covered = new Set();
    for (const S of SUPER) { for (let i = S.i0; i < S.i1; i++) for (let j = S.j0; j < S.j1; j++) covered.add(i + ',' + j); }
    const pocketFixed = { '2,5': 0, '1,9': 1, '5,1': 3, '8,2': 2, '3,11': 5, '0,6': 0, '6,4': 1, '2,1': 5 };
    for (let i = 0; i < NXL - 1; i++) for (let j = 0; j < NZL - 1; j++) {
      if (covered.has(i + ',' + j)) continue;
      let use;
      if (j === 12) use = i < 6 ? 'aptTall' : i === 10 ? 'midlot' : i === 7 || i === 9 ? 'hotel' : 'mid';
      else if (i >= 8 && i <= 11 && j >= 5 && j <= 10) use = 'tower';
      else if (i >= 13) use = 'ind';
      else if ((i === 7 || i === 12) && j >= 4 && j <= 11) use = 'mid';
      else if (i >= 8 && i <= 12 && (j === 3 || j === 4 || j === 11)) use = 'mid';
      else if (j <= 2) use = i <= 4 ? 'house' : 'apt';
      else if (i <= 1) use = 'house';
      else use = 'apt';
      const key = i + ',' + j;
      if (key in pocketFixed) use = 'pocket';
      else if (key === '9,8') use = 'civic';
      else if (key === '11,9' || key === '12,4' || key === '3,3') use = 'lot';
      else if (key === '10,7') use = 'landmark';
      else if (use === 'mid' && R() < .14) use = 'midlot';
      else if ((use === 'apt' || use === 'house') && R() < .05) use = 'pocket';
      const B = mkBlock(i, i + 1, j, j + 1, use);
      if (use === 'pocket') B.slot = key in pocketFixed ? pocketFixed[key] : PK([0, 1, 2, 3, 5]);
      blocks.push(B);
    }
    for (const S of SUPER) blocks.push(mkBlock(S.i0, S.i1, S.j0, S.j1, S.use));
    for (const B of blocks) {
      const nearPark = B.i1 >= 4 && B.i0 <= 8 && (B.j1 === 6 || B.j0 === 10) || (B.j0 >= 6 && B.j1 <= 10 && (B.i1 === 4 || B.i0 === 8));
      B.nearPark = nearPark;
      switch (B.use) {
        case 'park': buildPark(B); B.dress = { trees: .9, treeStep: 10 }; break;
        case 'stadium': buildStadium(B); B.dress = { trees: .6 }; break;
        case 'port': buildPort(B); B.dress = { trees: .2 }; break;
        case 'biglot': case 'lot': fillLot(B); B.dress = { trees: .8 }; break;
        case 'ind': fillInd(B); B.dress = { trees: .25, treeStep: 15 }; break;
        case 'tower': fillTower(B); B.dress = { trees: .55, treeStep: 12, bench: true }; break;
        case 'landmark': B.landmark = true; fillTower(B); B.dress = { trees: .7, bench: true }; break;
        case 'hotel': B.hotel = true; fillTower(B); B.dress = { trees: .8, bench: true }; break;
        case 'mid': fillMid(B); B.dress = { trees: .7, bench: true }; break;
        case 'midlot': fillMidLot(B); B.dress = { trees: .7 }; break;
        case 'apt': fillApt(B); B.dress = { trees: .9 }; break;
        case 'aptTall': fillAptTall(B); B.dress = { trees: .9, bench: true }; break;
        case 'house': fillHouse(B); B.dress = { trees: .95, treeStep: 13 }; break;
        case 'pocket': fillDesign(B, B.slot); B.dress = { trees: .9 }; break;
        case 'civic': fillCivic(B); B.dress = { trees: .8, bench: true }; break;
        default: initInterior(B, PLZ);
      }
    }
    // ---- building budget: scale tall buildings so the total fits the destruction arrays
    let fixed = 0, vari = 0;
    for (const s of specs) { const v = s.w * s.d * s.h; if (s.fixed || s.h <= 4) fixed += v; else vari += v; }
    const k = vari > 0 ? clamp((CAPC - fixed) / vari, .3, 1) : 1;
    if (k < 1) for (const s of specs) if (!s.fixed && s.h > 4) s.h = Math.max(4, Math.floor(s.h * (k + (1 - k) * .35 * (s.h / GY))));
    // ---- city cells
    W.beginCity();
    const CC = W.cityMesh && W.cityMesh.instanceColor ? W.cityMesh.instanceColor.array : null;
    for (const s of specs) {
      const n0 = W.blds.length;
      W.addBuilding(s.gx, s.gz, s.w, s.d, s.h, s.style);
      const b = W.blds[n0]; if (!b) continue;
      if (s.tint && CC) { _c.set(s.tint).convertSRGBToLinear(); for (let i = b.start; i < b.end; i++) { CC[i * 3] *= _c.r * 1.08; CC[i * 3 + 1] *= _c.g * 1.08; CC[i * 3 + 2] *= _c.b * 1.08; } }
      if (s.roof && b.h >= 3) {
        const top = []; for (let i = b.start; i < b.end; i++) if (W.cY[i] === b.h - 1) top.push(i);
        const n = Math.min(top.length, 1 + Math.floor(R() * (b.w * b.d > 30 ? 4 : 2)));
        const tank = (b.style === 2 || b.style === 7 || b.style === 3 || b.style === 12) && R() < .45;
        for (let q = 0; q < n; q++) W.addRoofProp(top[Math.floor(R() * top.length)], tank && q === 0 ? 1 : 0);
      }
    }
    // ---- ground
    buildRoads();
    for (const B of blocks) emitBlock(B);
    buildWaterfront();
    for (let z = 480; z < HALF; z++) for (let x = -HALF; x < HALF; x++) if (bayWater(x + .5, z + .5)) SURF[(z + HALF) * SN + x + HALF] = S_WATER;
    buildRail();
    streetDressing();
    // ---- furniture
    for (const id of Object.values(F)) { const T = W.FTYPES[id]; T.mesh.count = T.max; }
    for (const [t, x, z, ry, s, tint] of fspecs) {
      if (!freeW(x, z) || Math.abs(x) > EDGE || Math.abs(z) > HALF) continue;
      const f = W.addFurn(t, x, z, ry, s);
      if (f && tint && W.FTYPES[t].mesh.instanceColor) W.FTYPES[t].mesh.instanceColor.array.set(tint, f.i * 3);
    }
    for (const id of Object.values(F)) { const T = W.FTYPES[id]; if (T.mesh.instanceColor) T.mesh.instanceColor.needsUpdate = true; }
    W.endCity();
    for (let k2 = MAP.parking.length - 1; k2 >= 0; k2--) { const p = MAP.parking[k2]; if (!freeW(p.x, p.z)) MAP.parking.splice(k2, 1); }
    for (const id of Object.values(F)) { const T = W.FTYPES[id]; T.mesh.count = Math.max(1, T.n); }
    // ---- statics, ground meshes, water, outskirts
    for (let k2 = 0; k2 < statics.length; k2 += 2500) {
      const g = merge(statics.slice(k2, k2 + 2500)); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, MAT.static); m.castShadow = m.receiveShadow = true; groundGroup.add(m);
    }
    buildWater();
    buildOutskirts();
    flushGround();
    MAP.boatRoutes.push(...bayRoutes.map(r => r.map(([x, z]) => new V3(x, 0, z))));
    buildRace();
    W.drawMapBase();
    W.mapGenMs = performance.now() - t0;
  };

  /* =================== minimap base =================== */
  const MK = .5, [mapC, mg] = cnv(Math.round(HALF * 2 * MK), Math.round(HALF * 2 * MK));
  W.mapBase = mapC; W.MAPK = MK;
  const MCOL = ['#76866a', '#7b8189', '#aaa69d', '#6c9752', '#bdb39f', '#8e9298', '#3f7394', '#d8c592', '#9b7a55'].map(h => { const c = new THREE.Color(h); return [c.r * 255, c.g * 255, c.b * 255]; });
  W.drawMapBase = () => {
    const w = mapC.width, h = mapC.height, id = mg.createImageData(w, h), st = 1 / MK;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = Math.floor(x * st + st / 2), sz = Math.floor(y * st + st / 2);
      let s = SURF[sz * SN + sx];
      if (!s) s = bayWater(sx - HALF, sz - HALF) ? S_WATER : 0;
      const c = MCOL[s], o = (y * w + x) * 4; id.data[o] = c[0]; id.data[o + 1] = c[1]; id.data[o + 2] = c[2]; id.data[o + 3] = 255;
    }
    mg.putImageData(id, 0, 0);
    for (const b of W.blds || []) {
      const k = clamp(b.h / 50, 0, 1);
      mg.fillStyle = b.down ? '#6e655b' : `rgb(${30 + 30 * (1 - k)},${42 + 34 * (1 - k)},${62 + 36 * (1 - k)})`;
      mg.fillRect((W.wx(b.x0) - CW / 2 + HALF) * MK, (W.wx(b.z0) - CW / 2 + HALF) * MK, b.w * CW * MK, b.d * CW * MK);
    }
  };
  W.markMapDown = b => { mg.fillStyle = '#6e655b'; mg.fillRect((W.wx(b.x0) - CW / 2 + HALF) * MK, (W.wx(b.z0) - CW / 2 + HALF) * MK, b.w * CW * MK, b.d * CW * MK); };
})();

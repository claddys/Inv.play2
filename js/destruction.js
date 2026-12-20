/* Skybreaker — destruction: destructible building cells, structural collapse (shear, lean, pancake), falling sections,
   ground damage (holes, craters, splashes), debris kinds, rubble piles, street furniture that topples, collision queries.
   OWNER: physics agent */
(() => {
  const SB = window.SB, C = SB.C, U = SB.U, FX = SB.FX;
  const { V3, Qt, rnd, clamp, col, cnv, noise } = U;
  const { CW, CH, GX, GY, GZ, HALF, WORLD, GRAV } = C;
  const W = SB.W = SB.W || {};
  const renderer = SB.renderer, scene = SB.scene, UP = U.UP, ONE = U.ONE;
  const _v = new V3(), _v2 = new V3(), _v3 = new V3(), _q = new Qt(), _q2 = new Qt(), _m = new THREE.Matrix4(), _s = new V3(), _e = new THREE.Euler();
  const { STYLES, TUV, INNER, atlasMap, atlasORM, matSide, matRoof, TEX_CON } = W;
  const lin = h => col(h);

  /* =================== city cells =================== */
  const MAXC = 175000, FMAX = 16000;
  const grid = new Int32Array(GX * GY * GZ);
  const gi = (x, y, z) => (y * GZ + z) * GX + x;
  const cX = new Int16Array(MAXC), cY = new Int16Array(MAXC), cZ = new Int16Array(MAXC), cB = new Int32Array(MAXC);
  const cAlive = new Uint8Array(MAXC), cVis = new Uint8Array(MAXC), cDmg = new Uint8Array(MAXC), cS = new Uint8Array(MAXC), cSag = new Uint8Array(MAXC);
  const cProp = new Int32Array(MAXC), visit = new Int32Array(MAXC), bfsQ = new Int32Array(MAXC), comp = new Int32Array(MAXC);
  let nCells = 0, blds = [], stamp = 1;
  const wx = i => -HALF + (i + .5) * CW, wy = i => (i + .5) * CH;
  const toI = x => Math.floor((x + HALF) / CW), toY = y => Math.floor(y / CH);
  Object.assign(W, { grid, gi, cX, cY, cZ, cB, cAlive, wx, wy, toI, toY, MAXC });

  function instMesh(geo, mat, n, shadow = true) {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
    m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = true;
    m.instanceMatrix.array.fill(0);
    scene.add(m);
    return m;
  }
  W.instMesh = instMesh;
  const geoCity = new THREE.BoxGeometry(CW, CH, CW), geoFall = new THREE.BoxGeometry(CW, CH, CW);
  const AT = new Float32Array(MAXC * 2), FT = new Float32Array(FMAX * 2);
  const atCity = new THREE.InstancedBufferAttribute(AT, 2), atFall = new THREE.InstancedBufferAttribute(FT, 2);
  atCity.setUsage(THREE.DynamicDrawUsage); atFall.setUsage(THREE.DynamicDrawUsage);
  geoCity.setAttribute('aTile', atCity); geoFall.setAttribute('aTile', atFall);
  const mats = [matSide, matSide, matRoof, matRoof, matSide, matSide];
  const cityMesh = instMesh(geoCity, mats, MAXC), fallMesh = instMesh(geoFall, mats, FMAX);
  const CM = cityMesh.instanceMatrix.array, CC = cityMesh.instanceColor.array;
  const FM = fallMesh.instanceMatrix.array, FC = fallMesh.instanceColor.array;
  W.cityMesh = cityMesh;
  let dMin = 1e9, dMax = -1, cityFull = true;

  function setT(arr, i, x, y, z, s) {
    const o = i * 16;
    arr[o] = s; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0; arr[o + 4] = 0; arr[o + 5] = s; arr[o + 6] = 0; arr[o + 7] = 0;
    arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = s; arr[o + 11] = 0; arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
  }
  const zeroT = (arr, i) => arr.fill(0, i * 16, i * 16 + 16);
  W.zeroT = zeroT;
  const markDirty = i => { if (i < dMin) dMin = i; if (i > dMax) dMax = i; };
  function setTile(i, col_) { const [u, v] = TUV(cS[i], col_); AT[i * 2] = u; AT[i * 2 + 1] = v; markDirty(i); }
  // cell matrix; sagging cells (no support below) drop a little and tilt, so damaged floors look like they bend
  function writeCell(i) {
    const s = cSag[i];
    if (!s) { setT(CM, i, wx(cX[i]), wy(cY[i]), wx(cZ[i]), 1); markDirty(i); return; }
    const h = (i * 2654435761 >>> 0) / 4294967296;
    _e.set((h - .5) * .09 * s, 0, ((h * 7.31) % 1 - .5) * .09 * s);
    _m.compose(_v.set(wx(cX[i]), wy(cY[i]) - .22 * s, wx(cZ[i])), _q.setFromEuler(_e), ONE);
    _m.toArray(CM, i * 16); markDirty(i);
  }
  function showCell(i) { cVis[i] = 1; writeCell(i); }

  /* rooftop props */
  const acGeo = U.merge([[new THREE.BoxGeometry(2.4, 1.3, 1.8), '#c9ccd0', U.M(0, .65, 0)], [new THREE.CylinderGeometry(.6, .6, .12, 14), '#55595e', U.M(-.4, 1.34, 0)], [new THREE.BoxGeometry(2.5, .1, 1.9), '#8d9196', U.M(0, 1.3, 0)]]);
  const tankGeo = U.merge([[new THREE.CylinderGeometry(1.3, 1.3, 2.4, 14), '#8a5f3e', U.M(0, 2.6, 0)], [new THREE.ConeGeometry(1.4, .9, 14), '#6e4a30', U.M(0, 4.25, 0)],
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => [new THREE.BoxGeometry(.15, 1.4, .15), '#3b3b3b', U.M(a * .8, .7, b * .8)])]);
  const roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7, metalness: .2 });
  const RMAX = 2600;
  const roofMeshes = [instMesh(acGeo, roofMat, RMAX), instMesh(tankGeo, roofMat, 700)];
  const roofCount = [0, 0];
  function addRoofProp(cell, type) {
    const mesh = roofMeshes[type], k = roofCount[type];
    if (k >= mesh.instanceMatrix.count) return;   // capacity (mesh.count is only the drawn part)
    roofCount[type]++;
    _m.compose(_v.set(wx(cX[cell]) + (rnd() - .5) * 1.5, wy(cY[cell]) + CH / 2, wx(cZ[cell]) + (rnd() - .5) * 1.5), _q.setFromAxisAngle(UP, Math.floor(rnd() * 4) * Math.PI / 2), ONE);
    _m.toArray(mesh.instanceMatrix.array, k * 16);
    cProp[cell] = (type << 20 | k) + 1;
  }
  function killRoofProp(cell) {
    const p = cProp[cell] - 1; if (p < 0) return;
    cProp[cell] = 0;
    const type = p >> 20, k = p & 0xfffff, mesh = roofMeshes[type];
    const a = mesh.instanceMatrix.array, o = k * 16;
    // the AC unit / water tank tumbles off as a debris piece
    if (a[o + 15]) spawnDebris(a[o + 12], a[o + 13] + 1, a[o + 14], (rnd() - .5) * 10, 4 + rnd() * 5, (rnd() - .5) * 10, .55, .56, .58, 1.6, false, K_STEEL_BOX);
    zeroT(a, k); mesh.instanceMatrix.needsUpdate = true;
  }

  function addBuilding(x0, z0, w, d, h, style) {
    const id = blds.length;
    const b = { id, style, start: nCells, w, d, h, x0, z0, layerT: new Int32Array(h), layerA: new Int32Array(h), dirty: false, down: false, chk: [],
      cx: wx(x0) + (w - 1) * CW / 2, cz: wx(z0) + (d - 1) * CW / 2, dc: col(STYLES[style].debris) };
    const tint = .94 + rnd() * .1;
    const setY = (w >= 4 && d >= 4 && h > 14 && rnd() < .65) ? Math.floor(h * (.55 + rnd() * .25)) : 999;
    for (let y = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
      if (y >= setY && (x === 0 || z === 0 || x === w - 1 || z === d - 1)) continue;
      if (nCells >= MAXC) continue;
      const gx = x0 + x, gz = z0 + z;
      if (gx < 0 || gz < 0 || gx >= GX || gz >= GZ || y >= GY) continue;
      const i = nCells++;
      cX[i] = gx; cY[i] = y; cZ[i] = gz; cB[i] = id; cAlive[i] = 1; cVis[i] = 0; cDmg[i] = 0; cS[i] = style; cProp[i] = 0; cSag[i] = 0;
      grid[gi(gx, y, gz)] = i + 1;
      b.layerT[y]++; b.layerA[y]++;
      const v = tint * (.95 + rnd() * .05);
      CC[i * 3] = v; CC[i * 3 + 1] = v; CC[i * 3 + 2] = v;
      const [u, vv] = TUV(style, y === 0 ? 1 : (rnd() < .14 ? 3 : 0)); AT[i * 2] = u; AT[i * 2 + 1] = vv;
    }
    b.end = nCells; b.total = b.end - b.start;
    blds.push(b);
  }

  /* =================== ground damage: holes, craters, rubble piles, water =================== */
  // A depth field over the city (GRS metres per texel, depth stored in DQ-metre steps). It drives three things:
  //  1. W.groundHeightAt(x, z) for physics (props, debris, rubble, falling sections, and anyone else who asks),
  //  2. a mask texture: every ground material is patched to discard its fragments where the depth is real,
  //  3. "pit" meshes (16 m tiles) that render the dug surface: pavement edge, dirt walls, scorched bottoms.
  const GRS = Math.max(.5, WORLD / 2048), GN = Math.ceil(WORLD / GRS), G0 = -HALF, DQ = .05, HOLE_T = .08;
  const gD = new Uint8Array(GN * GN), gScorch = new Uint8Array(GN * GN);
  let gAny = false, groundEpoch = 0;
  const maskTex = new THREE.DataTexture(gD, GN, GN, THREE.LuminanceFormat, THREE.UnsignedByteType);
  maskTex.magFilter = maskTex.minFilter = THREE.LinearFilter; maskTex.generateMipmaps = false; maskTex.flipY = false; maskTex.unpackAlignment = 1;
  maskTex.needsUpdate = true;
  const holeU = { tex: { value: maskTex }, box: { value: new THREE.Vector4(G0, G0, 1 / (GN * GRS), HOLE_T / (255 * DQ)) } };
  let dX0 = 1e9, dZ0 = 1e9, dX1 = -1, dZ1 = -1;
  const scratch = new Uint8Array(GN * GN);

  // rubble pile heights and the water mask, on a coarse grid
  const PR = 2.5, NP = Math.ceil(WORLD / PR);
  const pileH = new Float32Array(NP * NP), wMask = new Uint8Array(NP * NP);
  let pAny = false, anyWater = false, waterY = 0, waterBed = -5;
  function buildWaterMask() {
    wMask.fill(0); anyWater = false;
    const m = W.map;
    if (!m || typeof m.isWater !== 'function') return;
    waterY = typeof m.waterLevel === 'number' ? m.waterLevel : 0;
    waterBed = waterY - (typeof m.waterDepth === 'number' ? m.waterDepth : 5);
    try {
      for (let z = 0; z < NP; z++) for (let x = 0; x < NP; x++)
        if (m.isWater(G0 + (x + .5) * PR, G0 + (z + .5) * PR)) { wMask[z * NP + x] = 1; anyWater = true; }
    } catch (e) { anyWater = false; }
  }
  const waterAt = (x, z) => {
    const ix = Math.floor((x - G0) / PR), iz = Math.floor((z - G0) / PR);
    if (ix >= 0 && iz >= 0 && ix < NP && iz < NP) return wMask[iz * NP + ix] === 1;
    const m = W.map;
    if (!m || typeof m.isWater !== 'function') return false;
    try { return !!m.isWater(x, z); } catch (e) { return false; }
  };
  const gv = (x, z) => (x < 0 || z < 0 || x >= GN || z >= GN) ? 0 : gD[z * GN + x];
  function holeDepth(x, z) {
    if (!gAny) return 0;
    const fx = (x - G0) / GRS - .5, fz = (z - G0) / GRS - .5, ix = Math.floor(fx), iz = Math.floor(fz);
    if (ix < -1 || iz < -1 || ix >= GN || iz >= GN) return 0;
    const tx = fx - ix, tz = fz - iz;
    return ((gv(ix, iz) * (1 - tx) + gv(ix + 1, iz) * tx) * (1 - tz) + (gv(ix, iz + 1) * (1 - tx) + gv(ix + 1, iz + 1) * tx) * tz) * DQ;
  }
  const pv = (x, z) => (x < 0 || z < 0 || x >= NP || z >= NP) ? 0 : pileH[z * NP + x];
  function pileAt(x, z) {
    if (!pAny) return 0;
    const fx = (x - G0) / PR - .5, fz = (z - G0) / PR - .5, ix = Math.floor(fx), iz = Math.floor(fz);
    if (ix < -1 || iz < -1 || ix >= NP || iz >= NP) return 0;
    const tx = fx - ix, tz = fz - iz;
    return (pv(ix, iz) * (1 - tx) + pv(ix + 1, iz) * tx) * (1 - tz) + (pv(ix, iz + 1) * (1 - tx) + pv(ix + 1, iz + 1) * tx) * tz;
  }
  // solid floor height: 0 on untouched ground, negative in holes/craters, positive on rubble piles, the river/sea bed in water
  function groundHeightAt(x, z) {
    if (anyWater && waterAt(x, z)) return waterBed;
    return pileAt(x, z) - holeDepth(x, z);
  }
  W.groundHeightAt = groundHeightAt;
  W.holeDepthAt = holeDepth;
  W.waterAt = (x, z) => anyWater && waterAt(x, z);
  W.waterLevel = () => waterY;
  W.groundDamaged = () => gAny;
  W.groundEpoch = () => groundEpoch;

  // irregular rim: the same function shapes holes and the slabs torn out of them, so a slab fits its hole
  const rimK = (a, ph) => 1 + .1 * Math.sin(3 * a + ph) + .06 * Math.sin(5 * a + ph * 1.7) + .035 * Math.sin(11 * a + ph * 2.3);
  W.rimK = rimK;

  const PCH = 32, NCH = Math.ceil(GN / PCH), MAXPIT = 220;
  const pits = new Map(), pitDirty = [];
  function stampGround(cx, cz, R, depthFn, scorch, ph) {
    const Rm = R * 1.25;
    const x0 = Math.max(0, Math.floor((cx - Rm - G0) / GRS)), x1 = Math.min(GN - 1, Math.floor((cx + Rm - G0) / GRS));
    const z0 = Math.max(0, Math.floor((cz - Rm - G0) / GRS)), z1 = Math.min(GN - 1, Math.floor((cz + Rm - G0) / GRS));
    if (x0 > x1 || z0 > z1) return false;
    // every pit tile this touches must exist first, or the hole would show the void
    const c0 = Math.floor(Math.max(0, x0 - 1) / PCH), c1 = Math.floor(Math.min(GN - 1, x1 + 1) / PCH);
    const r0 = Math.floor(Math.max(0, z0 - 1) / PCH), r1 = Math.floor(Math.min(GN - 1, z1 + 1) / PCH);
    let need = 0;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (!pits.has(r * NCH + c)) need++;
    if (pits.size + need > MAXPIT) return false;
    let any = false;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const dx = G0 + (x + .5) * GRS - cx, dz = G0 + (z + .5) * GRS - cz, d = Math.sqrt(dx * dx + dz * dz);
      if (d > Rm) continue;
      const t = d / (R * rimK(Math.atan2(dz, dx), ph));
      if (t >= 1) continue;
      const k = z * GN + x, q = Math.min(255, Math.round(depthFn(t) / DQ));
      if (q > gD[k]) { gD[k] = q; any = true; }
      if (scorch) { const sc = Math.min(255, Math.round(scorch * 255 * (1 - t * t))); if (sc > gScorch[k]) gScorch[k] = sc; }
    }
    if (!any) return false;
    gAny = true; groundEpoch++;
    if (x0 < dX0) dX0 = x0; if (z0 < dZ0) dZ0 = z0; if (x1 > dX1) dX1 = x1; if (z1 > dZ1) dZ1 = z1;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const key = r * NCH + c;
      let p = pits.get(key);
      if (!p) { p = makePit(c, r); pits.set(key, p); }
      if (!p.dirty) { p.dirty = true; pitDirty.push(p); }
    }
    patchGroundAll();
    return true;
  }

  // pit tiles
  const dirtTex = (() => {
    const [c, g] = cnv(256, 256);
    g.fillStyle = '#b8ab9c'; g.fillRect(0, 0, 256, 256);
    noise(g, 0, 0, 256, 256, 9000, .2);
    for (let i = 0; i < 260; i++) {
      const v = 70 + rnd() * 90 | 0; g.fillStyle = `rgba(${v + 20},${v + 8},${v - 10},${(.3 + rnd() * .5).toFixed(2)})`;
      g.beginPath(); g.ellipse(rnd() * 256, rnd() * 256, 1 + rnd() * 4, 1 + rnd() * 3, rnd() * 3, 0, 7); g.fill();
    }
    for (let i = 0; i < 40; i++) { g.strokeStyle = `rgba(40,28,18,${(.1 + rnd() * .2).toFixed(2)})`; g.lineWidth = 1 + rnd() * 2; g.beginPath(); const y = rnd() * 256; g.moveTo(0, y); g.bezierCurveTo(80, y + (rnd() - .5) * 30, 170, y + (rnd() - .5) * 30, 256, y + (rnd() - .5) * 20); g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); return t;
  })();
  const pitMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: dirtTex, roughness: 1, metalness: 0, envMapIntensity: .25 });
  const PIT_PAVE = lin('#6c6a66'), PIT_DIRT = lin('#8f7864'), PIT_DEEP = lin('#5c4c40'), PIT_BURN = lin('#262220');
  const pitGroup = new THREE.Group(); scene.add(pitGroup);
  function makePit(c, r) {
    const n = PCH + 1, pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), cl = new Float32Array(n * n * 3), idx = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, X = G0 + (c * PCH + i + .5) * GRS, Z = G0 + (r * PCH + j + .5) * GRS;
      pos[k * 3] = X; pos[k * 3 + 1] = -.3; pos[k * 3 + 2] = Z; uv[k * 2] = X * .2; uv[k * 2 + 1] = Z * .2;
    }
    for (let j = 0; j < PCH; j++) for (let i = 0; i < PCH; i++) { const a = j * n + i, b = a + 1, cc = a + n, d = cc + 1; idx.push(a, cc, b, b, cc, d); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(cl, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * n * 3), 3));
    geo.setIndex(idx);
    const half = PCH * GRS / 2;
    geo.boundingSphere = new THREE.Sphere(new V3(G0 + c * PCH * GRS + half, -4, G0 + r * PCH * GRS + half), half * 1.5 + 8);
    geo.boundingBox = new THREE.Box3(new V3(G0 + c * PCH * GRS, -14, G0 + r * PCH * GRS), new V3(G0 + (c + 1) * PCH * GRS, 0, G0 + (r + 1) * PCH * GRS));
    const mesh = new THREE.Mesh(geo, pitMat); mesh.receiveShadow = true; mesh.castShadow = true;
    pitGroup.add(mesh);
    return { c, r, mesh, geo, dirty: false };
  }
  function rebuildPit(p) {
    p.dirty = false;
    const n = PCH + 1, pa = p.geo.attributes.position.array, ca = p.geo.attributes.color.array;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, tx = Math.min(GN - 1, p.c * PCH + i), tz = Math.min(GN - 1, p.r * PCH + j), t = tz * GN + tx;
      const dep = gD[t] * DQ;
      pa[k * 3 + 1] = dep >= HOLE_T ? -dep : -.3;
      const h = ((tx * 73856093 ^ tz * 19349663) >>> 0) / 4294967296, v = .82 + h * .3;
      let r, g, b;
      if (dep < .32) { r = PIT_PAVE.r; g = PIT_PAVE.g; b = PIT_PAVE.b; }
      else { const f = clamp((dep - .32) / 2.2, 0, 1); r = PIT_DIRT.r + (PIT_DEEP.r - PIT_DIRT.r) * f; g = PIT_DIRT.g + (PIT_DEEP.g - PIT_DIRT.g) * f; b = PIT_DIRT.b + (PIT_DEEP.b - PIT_DIRT.b) * f; }
      const s = gScorch[t] / 255 * .85;
      ca[k * 3] = (r + (PIT_BURN.r - r) * s) * v; ca[k * 3 + 1] = (g + (PIT_BURN.g - g) * s) * v; ca[k * 3 + 2] = (b + (PIT_BURN.b - b) * s) * v;
    }
    p.geo.attributes.position.needsUpdate = true; p.geo.attributes.color.needsUpdate = true;
    p.geo.computeVertexNormals();
  }
  function uploadMask() {
    if (dX1 < 0) return;
    const tp = renderer.properties.get(maskTex);
    if (!tp.__webglTexture || tp.__version !== maskTex.version) maskTex.needsUpdate = true;
    else {
      try {
        const gl = renderer.getContext(), w = dX1 - dX0 + 1, h = dZ1 - dZ0 + 1;
        for (let z = 0; z < h; z++) scratch.set(gD.subarray((dZ0 + z) * GN + dX0, (dZ0 + z) * GN + dX0 + w), z * w);
        renderer.state.bindTexture(gl.TEXTURE_2D, tp.__webglTexture);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, dX0, dZ0, w, h, gl.LUMINANCE, gl.UNSIGNED_BYTE, scratch.subarray(0, w * h));
      } catch (e) { maskTex.needsUpdate = true; }
    }
    dX0 = dZ0 = 1e9; dX1 = dZ1 = -1;
  }

  // patch every ground material so it discards fragments over holes (chains any onBeforeCompile the map already set)
  const patched = new WeakSet();
  function patchMat(mat) {
    if (!mat || patched.has(mat) || mat.transparent || mat === pitMat) return;
    patched.add(mat);
    const prev = mat.onBeforeCompile;
    let key = '';
    try { key = String(mat.customProgramCacheKey ? mat.customProgramCacheKey() : (prev ? prev.toString() : '')); } catch (e) { key = String(prev); }
    mat.onBeforeCompile = function (sh, r) {
      if (prev) prev.call(this, sh, r);
      if (sh.vertexShader.indexOf('#include <project_vertex>') < 0 || sh.fragmentShader.indexOf('void main() {') < 0) return;
      sh.uniforms.uSBHole = holeU.tex; sh.uniforms.uSBHoleB = holeU.box;
      sh.vertexShader = 'varying vec3 vSBW;\n' + sh.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\n{ vec4 sbw = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nsbw = instanceMatrix * sbw;\n#endif\nvSBW = (modelMatrix * sbw).xyz; }');
      sh.fragmentShader = 'uniform sampler2D uSBHole;\nuniform vec4 uSBHoleB;\nvarying vec3 vSBW;\n' + sh.fragmentShader.replace('void main() {',
        'void main() {\nif (vSBW.y < .6) { vec2 sbuv = (vSBW.xz - uSBHoleB.xy) * uSBHoleB.z; if (sbuv.x > 0. && sbuv.y > 0. && sbuv.x < 1. && sbuv.y < 1. && texture2D(uSBHole, sbuv).r > uSBHoleB.w) discard; }');
    };
    mat.customProgramCacheKey = () => key + '|sbhole1';
    mat.needsUpdate = true;
  }
  let scanned = false;
  const _box = new THREE.Box3(), _bs = new V3();
  function patchGroundAll() {
    const gm = W.groundMaterials;
    if (Array.isArray(gm) && gm.length) { for (const m of gm) [].concat(m).forEach(patchMat); return; }
    if (scanned) return;
    scanned = true;
    // fallback: anything big, flat and at ground level counts as ground
    scene.traverse(o => {
      if (!o.isMesh || o.isInstancedMesh || o.parent === pitGroup || !o.geometry || o === cityMesh) return;
      _box.setFromObject(o); _box.getSize(_bs);
      if (_bs.y < .8 && Math.abs(_box.min.y) < .7 && _bs.x * _bs.z > 1500) [].concat(o.material).forEach(patchMat);
    });
  }
  W.patchGroundMaterial = patchMat;

  // dig a bowl crater (shockwaves, heavy impacts). In water it splashes instead. Returns false if nothing was dug.
  W.crater = (x, z, R, depth, opts) => {
    opts = opts || {};
    if (anyWater && waterAt(x, z)) { W.splash(x, z, clamp(R / 5, .6, 3)); return false; }
    // bowl with a steep, broken outer wall
    const ph = rnd() * 6.28, dug = stampGround(x, z, R, t => t < .7 ? depth * (1 - .4 * (t / .7) * (t / .7)) : depth * .6 * Math.pow(1 - (t - .7) / .3, .6),
      opts.scorch === undefined ? .55 : opts.scorch, ph);
    W.hitFurniture(_v3.set(x, 0, z), R * .9);
    if (opts.rubble !== false) {
      const n = Math.min(26, 3 + R * 1.6 | 0), c = opts.color || DIRT_C;
      for (let k = 0; k < n; k++) { const a = rnd() * 6.28, r = R * (.9 + rnd() * .4); addRubble(x + Math.cos(a) * r, z + Math.sin(a) * r, .35 + rnd() * Math.min(1.1, R * .07), rnd() < .5 ? c : ASPH_C); }
    }
    if (opts.debris !== false) {
      const n = Math.min(30, 4 + R * 2 | 0);
      for (let k = 0; k < n; k++) {
        const a = rnd() * 6.28, s = 6 + rnd() * 14, road = rnd() < .5;
        spawnDebris(x + Math.cos(a) * R * .4, .5, z + Math.sin(a) * R * .4, Math.cos(a) * s, 8 + rnd() * 16, Math.sin(a) * s,
          road ? .07 : .32, road ? .07 : .24, road ? .08 : .17, .5 + rnd() * 1.1, false, K_CON);
      }
    }
    return dug;
  };
  // tear a slab-shaped hole (frustum: steep walls, flat bottom). Matches the slab built by props.js with the same rimK/ph.
  W.digHole = (x, z, r, depth, ph) => {
    if (anyWater && waterAt(x, z)) { W.splash(x, z, 1.2); return false; }
    const dug = stampGround(x, z, r, t => t < .52 ? depth : depth * (1 - (t - .52) / .48), 0, ph);
    W.hitFurniture(_v3.set(x, 0, z), r * 1.1);
    return dug;
  };
  W.splash = (x, z, s = 1) => {
    const y = waterY + .2;
    FX.ring(_v3.set(x, y + .1, z), UP, s, 7 * s + 4, 1, .7, 0xdff2ff);
    const n = 14 + s * 16 | 0;
    for (let k = 0; k < n; k++) {
      const a = rnd() * 6.28, h = rnd(), sp = (2 + rnd() * 6) * s;
      FX.smoke.emit(x + Math.cos(a) * s, y, z + Math.sin(a) * s, Math.cos(a) * sp, (10 + h * 18) * Math.sqrt(s), Math.sin(a) * sp, .82, .9, .96, (1.5 + rnd() * 3) * s, 1.2 + rnd() * 1.2, 2 * s, .4, -GRAV * .9, .85);
    }
    for (let k = 0; k < 6; k++) FX.smoke.emit(x, y, z, (rnd() - .5) * 8 * s, rnd() * 2, (rnd() - .5) * 8 * s, .9, .94, .97, 6 * s, 2.5, 4 * s, 1.5, .2, .5);
    SB.audio.crunch && SB.audio.crunch(.25, _v3.set(x, y, z));
  };
  W.clearGroundDamage = () => {
    gD.fill(0); gScorch.fill(0); gAny = false; groundEpoch++;
    maskTex.needsUpdate = true; dX0 = dZ0 = 1e9; dX1 = dZ1 = -1;
    for (const p of pits.values()) { pitGroup.remove(p.mesh); p.geo.dispose(); }
    pits.clear(); pitDirty.length = 0;
    pileH.fill(0); pAny = false;
  };

  /* =================== street furniture: registry, toppling, flying, hydrant fountains =================== */
  const furnMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75, metalness: .15 });
  const FTYPES = W.FTYPES = [];
  W.furnMat = furnMat;
  W.registerFurn = def => {
    const t = Object.assign({ mat: furnMat, h: 2, debris: [.15, .16, .18], size: 1.2, beam: false, leaves: false }, def);
    t.mesh = instMesh(t.geo, t.mat, t.max); t.n = 0; FTYPES.push(t); return FTYPES.length - 1;
  };
  let furn = [], fMoving = [], fountains = [];
  const FB = 30, FBN = Math.ceil(WORLD / FB) + 1;
  let fBuckets = [];
  function addFurn(type, x, z, ry, s = 1) {
    const T = FTYPES[type]; if (!T || T.n >= T.max) return;
    const f = { type, i: T.n++, x, z, ry, s, y: 0, alive: true, st: 0, ang: 0, angV: 0, ax: 1, az: 0, p: null, v: null, q: null, av: null };
    _m.compose(_v.set(x, 0, z), _q.setFromAxisAngle(UP, ry), _s.set(s, s, s));
    _m.toArray(T.mesh.instanceMatrix.array, f.i * 16);
    furn.push(f);
    const bx = clamp(Math.floor((x + HALF) / FB), 0, FBN - 1), bz = clamp(Math.floor((z + HALF) / FB), 0, FBN - 1);
    (fBuckets[bz * FBN + bx] = fBuckets[bz * FBN + bx] || []).push(f);
    return f;
  }
  function furnMatrix(f) {
    const T = FTYPES[f.type];
    if (f.st === 3) _m.compose(f.p, f.q, _s.set(f.s, f.s, f.s));
    else {
      _q.setFromAxisAngle(_v.set(f.ax, 0, f.az), f.ang); _q.multiply(_q2.setFromAxisAngle(UP, f.ry));
      _m.compose(_v.set(f.x, f.y, f.z), _q, _s.set(f.s, f.s, f.s));
    }
    _m.toArray(T.mesh.instanceMatrix.array, f.i * 16); T.mesh.instanceMatrix.needsUpdate = true;
  }
  function breakFurn(f, vx, vz) {
    const T = FTYPES[f.type], c = T.debris, px = f.st === 3 && f.p ? f.p.x : f.x, pz = f.st === 3 && f.p ? f.p.z : f.z;
    f.alive = false; f.st = 4;
    zeroT(T.mesh.instanceMatrix.array, f.i); T.mesh.instanceMatrix.needsUpdate = true;
    for (let k = 0; k < 2; k++) spawnDebris(px, 1, pz, vx * .3 + (rnd() - .5) * 8, 4 + rnd() * 5, vz * .3 + (rnd() - .5) * 8, c[0], c[1], c[2], T.size * .7, T.beam, T.beam ? K_STEEL : K_CON);
    if (T.leaves) for (let k = 0; k < 5; k++) FX.smoke.emit(px, 1.5, pz, (rnd() - .5) * 8, rnd() * 4, (rnd() - .5) * 8, .3, .5, .2, 2.5, 1.5, 2, 1, -2, .9);
  }
  // hit a piece of furniture: it snaps and topples away from the hit, or flies if the hit is hard; a second hit breaks it
  function knockFurn(f, vx, vz) {
    const T = FTYPES[f.type], sp = Math.sqrt(vx * vx + vz * vz);
    if (f.st === 2) { breakFurn(f, vx, vz); return; }
    if (f.st !== 0) return;
    if (/hydrant/i.test(T.name || '')) { fountains.push({ x: f.x, z: f.z, t: 7 + rnd() * 5 }); breakFurn(f, vx, vz); return; }
    const c = T.debris;
    spawnDebris(f.x, .6, f.z, vx * .25 + (rnd() - .5) * 5, 3 + rnd() * 4, vz * .25 + (rnd() - .5) * 5, c[0], c[1], c[2], T.size * .5, false, K_CON);
    if (T.leaves) for (let k = 0; k < 7; k++) FX.smoke.emit(f.x, 3 + rnd() * 3, f.z, (rnd() - .5) * 10 + vx * .2, rnd() * 6, (rnd() - .5) * 10 + vz * .2, .35, .55, .22, 3, 1.5, 2, 1, -2, .9);
    else FX.puff(f.x, .8, f.z, .4);
    let dx = vx, dz = vz;
    if (sp < .01) { const a = rnd() * 6.28; dx = Math.cos(a); dz = Math.sin(a); } else { dx /= sp; dz /= sp; }
    f.y = groundHeightAt(f.x, f.z);
    if (sp > 55 || (T.h < 1.6 && sp > 18)) {
      f.st = 3; f.p = new V3(f.x, f.y + .2, f.z); f.v = new V3(vx * .45, 5 + Math.min(18, sp * .12), vz * .45);
      f.q = new Qt().setFromAxisAngle(UP, f.ry); f.av = new V3((rnd() - .5) * 9, (rnd() - .5) * 5, (rnd() - .5) * 9);
    } else { f.st = 1; f.ax = dz; f.az = -dx; f.ang = 0; f.angV = .5 + Math.min(2.5, sp * .03); }
    fMoving.push(f);
  }
  function updateFurn(dt) {
    for (let k = fMoving.length - 1; k >= 0; k--) {
      const f = fMoving[k], T = FTYPES[f.type];
      if (!f.alive) { fMoving.splice(k, 1); continue; }
      if (f.st === 1) {
        f.angV += GRAV / Math.max(1.5, T.h * f.s * .6) * Math.sin(f.ang + .12) * 1.2 * dt;
        f.ang += f.angV * dt;
        if (f.ang >= 1.5) {
          f.ang = 1.5;
          const tip = T.h * f.s * .8, tx = f.x + f.az * -tip, tz = f.z + f.ax * tip;
          if (f.angV > 1.4) { f.angV *= -.22; FX.puff(tx, .6, tz, .6); if (T.h > 4 && SB.G && SB.G.shakeAt) SB.G.shakeAt(_v.set(tx, 0, tz), .12); }
          else { f.st = 2; f.angV = 0; fMoving.splice(k, 1); }
        }
      } else if (f.st === 3) {
        f.v.y -= GRAV * dt; f.p.addScaledVector(f.v, dt);
        const w = f.av.length();
        if (w > .01) { _q.setFromAxisAngle(_v.copy(f.av).multiplyScalar(1 / w), w * dt); f.q.premultiply(_q); }
        const fl = groundHeightAt(f.p.x, f.p.z) + .2;
        if (f.p.y < fl) {
          f.p.y = fl;
          if (f.v.y < -7) { f.v.y *= -.3; f.v.x *= .6; f.v.z *= .6; f.av.multiplyScalar(.5); }
          else {
            // lie down where it landed
            const sp = Math.hypot(f.v.x, f.v.z) || 1;
            f.x = f.p.x; f.z = f.p.z; f.y = fl - .15; f.st = 2; f.ang = 1.5;
            f.ax = f.v.z / sp || 1; f.az = -f.v.x / sp || 0;
            fMoving.splice(k, 1);
          }
        }
      }
      furnMatrix(f);
    }
    for (let k = fountains.length - 1; k >= 0; k--) {
      const F = fountains[k]; F.t -= dt;
      if (F.t <= 0) { fountains.splice(k, 1); continue; }
      const p = Math.min(1, F.t / 2), base = groundHeightAt(F.x, F.z);
      for (let n = 0; n < 3; n++) FX.smoke.emit(F.x + (rnd() - .5) * .3, base + .6, F.z + (rnd() - .5) * .3, (rnd() - .5) * 2.5, (13 + rnd() * 5) * p, (rnd() - .5) * 2.5,
        .8, .88, .96, .9 + rnd() * .8, 1.3 + rnd() * .4, 1.2, .2, -GRAV * .85, .75);
    }
  }
  // knock down street furniture near p (only if p is low enough to touch it)
  W.hitFurniture = (p, R, vx = 0, vz = 0) => {
    const b0x = clamp(Math.floor((p.x - R + HALF) / FB), 0, FBN - 1), b1x = clamp(Math.floor((p.x + R + HALF) / FB), 0, FBN - 1);
    const b0z = clamp(Math.floor((p.z - R + HALF) / FB), 0, FBN - 1), b1z = clamp(Math.floor((p.z + R + HALF) / FB), 0, FBN - 1);
    let n = 0;
    for (let bz = b0z; bz <= b1z; bz++) for (let bx = b0x; bx <= b1x; bx++) {
      const L = fBuckets[bz * FBN + bx]; if (!L) continue;
      for (let k = 0; k < L.length; k++) {
        const f = L[k];
        if (!f.alive || f.st === 1 || f.st === 3) continue;
        const T = FTYPES[f.type], top = f.st === 2 ? 1.5 : T.h * f.s;
        if (p.y - f.y > top + R) continue;
        const dx = f.x - p.x, dz = f.z - p.z;
        if (dx * dx + dz * dz < R * R) { knockFurn(f, vx || dx * 3, vz || dz * 3); n++; }
      }
    }
    return n;
  };
  W.addFurn = addFurn;
  W.furnList = () => furn;

  /* =================== city lifecycle (the map module lays buildings out between begin and end) =================== */
  W.beginCity = () => {
    grid.fill(0); nCells = 0; blds = []; furn = []; fBuckets = []; fMoving = []; fountains = [];
    CM.fill(0); AT.fill(0); cProp.fill(0); cSag.fill(0);
    roofMeshes.forEach(m => m.instanceMatrix.array.fill(0)); roofCount[0] = roofCount[1] = 0;
    FTYPES.forEach(t => { t.mesh.instanceMatrix.array.fill(0); t.n = 0; });
    W.blds = blds;
  };
  W.addBuilding = addBuilding;
  W.addRoofProp = addRoofProp;
  W.endCity = () => {
    // only draw cells that touch air
    for (let i = 0; i < nCells; i++) {
      const x = cX[i], y = cY[i], z = cZ[i];
      const open = x === 0 || z === 0 || x === GX - 1 || z === GZ - 1 || y === GY - 1 ||
        !grid[gi(x + 1, y, z)] || !grid[gi(x - 1, y, z)] || !grid[gi(x, y + 1, z)] || !grid[gi(x, y, z + 1)] || !grid[gi(x, y, z - 1)];
      if (open) { cVis[i] = 1; setT(CM, i, wx(x), wy(y), wx(z), 1); }
    }
    FTYPES.forEach(t => { t.mesh.instanceMatrix.needsUpdate = true; });
    roofMeshes.forEach((m, t) => { m.count = roofCount[t]; m.instanceMatrix.needsUpdate = true; });
    cityMesh.count = nCells;   // cells are allocated in order, so nothing past nCells is ever drawn
    cityMesh.instanceColor.needsUpdate = true;
    cityFull = true;
    W.blds = blds;
    buildWaterMask();
    scanned = false;
    try { patchGroundAll(); } catch (e) { console.warn('ground patch', e); }
  };
  W.cellCount = () => nCells;

  /* =================== falling sections =================== */
  const freeSlots = [];
  for (let i = FMAX - 1; i >= 0; i--) freeSlots.push(i);
  fallMesh.count = 0;
  let groups = [];
  W.groupCount = () => groups.length;
  W._groups = () => groups;
  W.debugGroups = () => groups.map(g => ({ mode: g.mode, alive: g.alive, ang: +g.ang.toFixed(2), y: +g.pos.y.toFixed(1), vy: +g.vel.y.toFixed(1), splits: g.splits, small: g.small }));
  const DIRT_C = lin('#6b5644'), ASPH_C = lin('#4a4a4c'), _gm = new THREE.Matrix4();

  function newGroup(b) {
    return { cells: [], pos: new V3(), vel: new V3(), q: new Qt(), av: new V3(), b, t: 0, mode: 0, pivot: null, axis: null, pos0: null,
      ang: 0, angV: 0, angR: .5, lean: 0, Hc: 10, sup: null, supK: 0, hitT: 0, splits: 0, dustT: 0, craters: 0, alive: 0, dbP: 1, rbP: .8, small: false };
  }
  function groupRates(g) {
    g.alive = 0; for (const c of g.cells) if (c.on) g.alive++;
    g.dbP = Math.min(1, 170 / Math.max(1, g.alive)); g.rbP = Math.min(.8, 260 / Math.max(1, g.alive));
  }
  // list: cell indices that break away together. opts.hinge = {pivot, d, lean, sup} makes it lean over a hinge before falling.
  function makeGroup(list, b, opts) {
    opts = opts || {};
    if (!list.length) return null;
    if ((list.length < 4 && !opts.small) || freeSlots.length < list.length || groups.length > 400) {
      for (const i of list) killCell(i, list.length < 30 || rnd() < .15 ? 1 : 0);
      return null;
    }
    let sx = 0, sy = 0, sz = 0;
    for (const i of list) { sx += wx(cX[i]); sy += wy(cY[i]); sz += wx(cZ[i]); }
    const n = list.length, g = newGroup(b);
    g.pos.set(sx / n, sy / n, sz / n); g.small = !!opts.small;
    for (const i of list) {
      const slot = freeSlots.pop();
      if (slot >= fallMesh.count) fallMesh.count = slot + 1;   // draw only up to the highest slot in use
      FC[slot * 3] = CC[i * 3]; FC[slot * 3 + 1] = CC[i * 3 + 1]; FC[slot * 3 + 2] = CC[i * 3 + 2];
      FT[slot * 2] = AT[i * 2]; FT[slot * 2 + 1] = AT[i * 2 + 1];
      g.cells.push({ s: slot, lx: wx(cX[i]) - g.pos.x, ly: wy(cY[i]) - g.pos.y, lz: wx(cZ[i]) - g.pos.z, on: true });
      killCell(i, 0);
    }
    const H = opts.hinge;
    if (H) {
      g.mode = 1; g.pivot = H.pivot.clone(); g.axis = new V3(H.d.z, 0, -H.d.x).normalize(); g.pos0 = g.pos.clone();
      g.lean = H.lean; g.Hc = Math.max(4, g.pos.y - g.pivot.y); g.angR = .38 + rnd() * .22; g.sup = H.sup; g.supK = 0;
    } else {
      const a = rnd() * 6.28, k = g.small ? 1.5 + rnd() * 2 : .02 + rnd() * .08;
      g.vel.set((rnd() - .5) * 1.5, g.small ? -1 : -2, (rnd() - .5) * 1.5);
      g.av.set(Math.cos(a) * k, g.small ? (rnd() - .5) * 2 : 0, Math.sin(a) * k);
    }
    groupRates(g);
    fallMesh.instanceColor.needsUpdate = true; atFall.needsUpdate = true;
    groups.push(g);
    if (n > 40 && !b.down) { b.down = true; SB.G && SB.G.onTowerDown(b, n, g.pos); W.markMapDown && W.markMapDown(b); }
    return g;
  }
  // a section that hits hard breaks into a few pieces that keep tumbling on their own
  function splitGroup(g) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const c of g.cells) if (c.on) { if (c.lx < x0) x0 = c.lx; if (c.lx > x1) x1 = c.lx; if (c.ly < y0) y0 = c.ly; if (c.ly > y1) y1 = c.ly; if (c.lz < z0) z0 = c.lz; if (c.lz > z1) z1 = c.lz; }
    const ex = x1 - x0, ey = y1 - y0, ez = z1 - z0, ax = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
    const lo = ax === 0 ? x0 : ax === 1 ? y0 : z0, span = (ax === 0 ? ex : ax === 1 ? ey : ez) + 1e-3;
    const k = clamp(Math.round(g.alive / 140), 2, 4), ph = rnd() * 6;
    const bins = []; for (let i = 0; i < k; i++) bins.push([]);
    for (const c of g.cells) {
      if (!c.on) continue;
      const v = ax === 0 ? c.lx : ax === 1 ? c.ly : c.lz, o1 = ax === 0 ? c.ly : c.lx, o2 = ax === 2 ? c.ly : c.lz;
      const t = (v - lo) / span + .09 * Math.sin(o1 * .45 + ph) + .07 * Math.sin(o2 * .6 + ph * 2);
      bins[clamp(Math.floor(t * k), 0, k - 1)].push(c);
    }
    const axisW = new V3(ax === 0 ? 1 : 0, ax === 1 ? 1 : 0, ax === 2 ? 1 : 0).applyQuaternion(g.q);
    const base = { pos: g.pos.clone(), vel: g.vel.clone(), av: g.av.clone(), q: g.q.clone() };
    g.splits++;
    let first = true;
    for (let bI = 0; bI < k; bI++) {
      const L = bins[bI]; if (!L.length) continue;
      const ng = first ? g : newGroup(g.b), isFirst = first; first = false;
      let lx = 0, ly = 0, lz = 0;
      for (const c of L) { lx += c.lx; ly += c.ly; lz += c.lz; }
      lx /= L.length; ly /= L.length; lz /= L.length;
      for (const c of L) { c.lx -= lx; c.ly -= ly; c.lz -= lz; }
      ng.cells = L; ng.q.copy(base.q); ng.pos.set(lx, ly, lz).applyQuaternion(base.q).add(base.pos);
      const side = (bI + .5) / k - .5;
      ng.vel.copy(base.vel).addScaledVector(axisW, side * (4 + rnd() * 4)); ng.vel.x += (rnd() - .5) * 2; ng.vel.z += (rnd() - .5) * 2;
      ng.av.copy(base.av); ng.av.x += (rnd() - .5) * .5; ng.av.y += (rnd() - .5) * .3; ng.av.z += (rnd() - .5) * .5;
      ng.hitT = g.hitT; ng.splits = g.splits; ng.t = g.t; ng.dustT = g.dustT; ng.craters = g.craters;
      groupRates(ng);
      if (!isFirst) groups.push(ng);
    }
  }
  function dustCloud(x, y, z, R, n, c) {
    const r = .45 + c.r * .5, gg = .43 + c.g * .5, bb = .4 + c.b * .5;
    for (let k = 0; k < n; k++) {
      const a = rnd() * 6.28, s = R * (.5 + rnd() * .7), v = .9 + rnd() * .2;
      FX.smoke.emit(x + Math.cos(a) * R * .25, y + rnd() * 3, z + Math.sin(a) * R * .25, Math.cos(a) * s, 1 + rnd() * 4, Math.sin(a) * s,
        r * v, gg * v, bb * v, 9 + rnd() * 9, 5 + rnd() * 4, 3.5, 1.1, .35, .8);
    }
  }
  W.dustCloud = dustCloud;

  W.updateGroups = dt => {
    if (!groups.length) return;
    for (let gI = groups.length - 1; gI >= 0; gI--) {
      const g = groups[gI];
      g.t += dt; g.dustT -= dt;
      if (g.mode === 1) {
        // leaning over the hinge: gravity torque grows as it tips, the remaining supports shear one by one
        g.angV += GRAV / g.Hc * (Math.sin(g.ang) + g.lean) * 1.35 * dt;
        g.ang += g.angV * dt;
        _q.setFromAxisAngle(g.axis, g.ang); g.q.copy(_q);
        g.pos.copy(g.pos0).sub(g.pivot).applyQuaternion(_q).add(g.pivot);
        if (g.sup) {
          const want = Math.floor(clamp(g.ang / g.angR, 0, 1) * g.sup.length);
          while (g.supK < want) {
            const j = g.sup[g.supK++];
            if (cAlive[j]) { killCell(j, 1, null, 0); if (rnd() < .4) FX.puff(wx(cX[j]), wy(cY[j]), wx(cZ[j]), 1.2); }
          }
          if (rnd() < .3) SB.audio.crunch(.35, g.pivot);
        }
        if (g.ang >= g.angR || g.t > 6) {
          g.mode = 0; g.av.copy(g.axis).multiplyScalar(g.angV);
          _v.copy(g.pos).sub(g.pivot); g.vel.crossVectors(g.av, _v);
          SB.audio.rumble && SB.audio.rumble(.6, g.pos);
        }
      } else {
        g.vel.y -= GRAV * dt;
        g.pos.addScaledVector(g.vel, dt);
        const w = g.av.length();
        if (w > 1e-4) { _q.setFromAxisAngle(_v.copy(g.av).multiplyScalar(1 / w), w * dt); g.q.premultiply(_q); }
        if (!g.small) g.av.multiplyScalar(Math.exp(-.12 * dt));
      }
      _gm.makeRotationFromQuaternion(g.q);
      const e = _gm.elements;
      let crushN = 0, cx = 0, cy = 0, cz = 0, dust = 0, gN = 0, gx = 0, gz = 0, gy = 0, bN = 0, bx = 0, by = 0, bz = 0, wet = 0;
      const dc = g.b.dc;
      for (const c of g.cells) {
        if (!c.on) continue;
        const x = g.pos.x + e[0] * c.lx + e[4] * c.ly + e[8] * c.lz;
        const y = g.pos.y + e[1] * c.lx + e[5] * c.ly + e[9] * c.lz;
        const z = g.pos.z + e[2] * c.lx + e[6] * c.ly + e[10] * c.lz;
        let crush = false;
        if (y < 3 * CH || gAny || pAny || anyWater) {
          const fl = groundHeightAt(x, z);
          if (y - CH * .5 < fl) { crush = true; gN++; gx += x; gy += y; gz += z; if (anyWater && fl === waterBed) wet++; }
        }
        if (!crush) {
          const ix = toI(x), iy = toY(y), iz = toI(z);
          if (ix >= 0 && iz >= 0 && ix < GX && iz < GZ && iy >= 0 && iy < GY) {
            const j = grid[gi(ix, iy, iz)] - 1;
            if (j >= 0) {
              killCell(j, 1, g.vel, 30); bN++; bx += x; by += y; bz += z;
              if (rnd() < .45) crush = true;
            }
          }
        }
        if (crush) {
          c.on = false; g.alive--; zeroT(FM, c.s); freeSlots.push(c.s);
          crushN++; cx += x; cy += y; cz += z;
          const r = FC[c.s * 3], gg = FC[c.s * 3 + 1], bb = FC[c.s * 3 + 2];
          const fl = y < 3 * CH ? groundHeightAt(x, z) : 0;
          if (rnd() < g.dbP) cellDebris(g.b, x, Math.max(y, fl + 1), z, g.vel.x * .3 + (rnd() - .5) * 14, 4 + rnd() * 10, g.vel.z * .3 + (rnd() - .5) * 14, dc.r * r, dc.g * gg, dc.b * bb);
          if (y < fl + CH * 2 && rnd() < g.rbP) addRubble(x + (rnd() - .5) * 4, z + (rnd() - .5) * 4, 1.2 + rnd() * 2.6, dc);
          if (dust < 14 && rnd() < .5) { dust++; FX.puff(x, Math.max(fl + 2, y), z, 1); }
          SB.G && SB.G.onBlocks(1, false);
          continue;
        }
        const o = c.s * 16;
        FM[o] = e[0]; FM[o + 1] = e[1]; FM[o + 2] = e[2]; FM[o + 3] = 0; FM[o + 4] = e[4]; FM[o + 5] = e[5]; FM[o + 6] = e[6]; FM[o + 7] = 0;
        FM[o + 8] = e[8]; FM[o + 9] = e[9]; FM[o + 10] = e[10]; FM[o + 11] = 0; FM[o + 12] = x; FM[o + 13] = y; FM[o + 14] = z; FM[o + 15] = 1;
      }
      let split = false;
      if (gN) {
        gx /= gN; gy /= gN; gz /= gN;
        const impact = Math.max(0, -g.vel.y);
        if (!g.hitT) g.hitT = g.t;
        if (g.mode === 0 && g.alive > 24 && impact > 9 && g.splits < 2 && !g.small) split = true;
        // contact off-centre makes it pivot over the contact (tall sections topple instead of sinking straight)
        _v.set(gx - g.pos.x, gy - g.pos.y, gz - g.pos.z);
        _v2.set(_v.z, 0, -_v.x); // r x UP
        g.av.addScaledVector(_v2, -.012 * Math.min(impact, 30) * gN / Math.max(20, g.alive + gN));
        g.vel.y *= Math.pow(.992, gN);
        const fr = Math.exp(-gN / Math.max(10, g.alive + gN) * 3);
        g.vel.x *= fr; g.vel.z *= fr;
        if (wet) { if (g.dustT <= 0) { W.splash(gx, gz, clamp(Math.sqrt(wet) * .6, .8, 3.5)); g.dustT = .6; } }
        else if (g.dustT <= 0 && impact > 5 && gN > 3) {
          dustCloud(gx, Math.max(1, gy - CH * .5), gz, clamp(Math.sqrt(gN) * 3, 6, 28), Math.min(40, 6 + gN), dc);
          g.dustT = .7;
          if (impact > 14 && g.craters < 2 && gN > 6) { g.craters++; W.crater(gx, gz, clamp(Math.sqrt(gN) * 1.5, 3, 11), clamp(impact * .045, .4, 2.2), { scorch: .1, color: dc, debris: false }); }
        }
      }
      if (bN) {
        // shove off whatever it ploughed into and twist away from it
        _v.set(g.pos.x - bx / bN, 0, g.pos.z - bz / bN); const L = _v.length();
        if (L > .1) { _v.multiplyScalar(1 / L); g.vel.addScaledVector(_v, Math.min(3, bN * .15)); }
        g.vel.multiplyScalar(Math.pow(.985, bN));
        _v.set(bx / bN - g.pos.x, by / bN - g.pos.y, bz / bN - g.pos.z);
        _v2.set(g.vel.x, 0, g.vel.z).normalize();
        _v3.crossVectors(_v, _v2).multiplyScalar(-.002 * bN / Math.max(20, g.alive));
        g.av.add(_v3);
      }
      const wl = g.av.length(); if (wl > 1.4) g.av.multiplyScalar(1.4 / wl);
      if (crushN) {
        cx /= crushN; cy /= crushN; cz /= crushN;
        if (cy < 10 + Math.max(0, groundHeightAt(cx, cz))) { SB.G && SB.G.impulse(_v.set(cx, 1, cz), 16, 10, false); W.hitFurniture(_v.set(cx, 1, cz), 12); }
        SB.G && SB.G.shakeAt(_v.set(cx, cy, cz), Math.min(1.4, crushN * .02));
        if (rnd() < .3) SB.audio.crunch(.5, _v);
      }
      if (split) splitGroup(g);
      const settled = g.hitT && g.t - g.hitT > 5 && g.vel.lengthSq() < 4;
      if (g.alive <= 0 || g.t > 25 || settled) {
        for (const c of g.cells) if (c.on) {
          const o = c.s * 16;
          if (rnd() < .6) addRubble(FM[o + 12] + (rnd() - .5) * 3, FM[o + 14] + (rnd() - .5) * 3, 1.4 + rnd() * 2.4, dc);
          if (rnd() < .3) FX.puff(FM[o + 12], FM[o + 13], FM[o + 14], 1);
          zeroT(FM, c.s); freeSlots.push(c.s);
        }
        groups.splice(gI, 1);
      }
    }
    fallMesh.instanceMatrix.needsUpdate = true;
  };

  /* =================== damage =================== */
  let dirtyB = [];
  const NB = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  function queueChk(j) {
    const b = blds[cB[j]]; if (!b) return;
    if (b.chk.length < 600) b.chk.push(j);
    if (!b.dirty) { b.dirty = true; dirtyB.push(b); }
  }
  // the debris a smashed cell throws, by building style (glass towers shed shards, brick buildings bricks, all have some steel)
  function cellDebris(b, px, py, pz, vx, vy, vz, r, g, bl) {
    const S = STYLES[b.style], u = rnd();
    if (S.glass && u < .38) {
      spawnDebris(px, py, pz, vx * 1.2, vy, vz * 1.2, .62, .76, .86, .5 + rnd() * .8, false, K_GLASS);
      spawnDebris(px, py, pz, vx * 1.3, vy * 1.1, vz * 1.3, .7, .82, .9, .4 + rnd() * .6, false, K_GLASS);
    } else if (S.name === 'brick' && u < .62) {
      const k = .85 + rnd() * .3;
      spawnDebris(px, py, pz, vx, vy, vz, r * k, g * k, bl * k, .6 + rnd() * .7, false, K_BRICK);
      spawnDebris(px, py, pz, vx * 1.1, vy, vz * 1.1, r * k * .9, g * k * .9, bl * k * .9, .4 + rnd() * .5, false, K_BRICK);
    } else spawnDebris(px, py, pz, vx, vy, vz, r, g, bl, 1 + rnd() * 2, false, K_CON);
    if (rnd() < .07) spawnDebris(px, py, pz, vx, vy, vz, .3, .22, .17, 1, true);
  }
  // mode 0: silent removal, 1: smashed (debris + points)
  function killCell(i, mode, dir, spd) {
    if (!cAlive[i]) return;
    cAlive[i] = 0;
    const x = cX[i], y = cY[i], z = cZ[i];
    grid[gi(x, y, z)] = 0;
    if (cVis[i]) { zeroT(CM, i); markDirty(i); }
    if (cProp[i]) killRoofProp(i);
    const b = blds[cB[i]];
    b.layerA[y]--;
    if (!b.dirty) { b.dirty = true; dirtyB.push(b); }
    for (let k = 0; k < 6; k++) {
      const nx = x + NB[k][0], ny = y + NB[k][1], nz = z + NB[k][2];
      if (nx < 0 || nz < 0 || ny < 0 || nx >= GX || nz >= GZ || ny >= GY) continue;
      const j = grid[gi(nx, ny, nz)] - 1;
      if (j < 0) continue;
      if (!cDmg[j] && rnd() < .75) { cDmg[j] = 1; setTile(j, 2); }
      if (!cVis[j]) showCell(j);
      if (k !== 3) queueChk(j);
    }
    if (mode === 1) {
      SB.G && SB.G.onBlocks(1, true);
      const px = wx(x), py = wy(y), pz = wx(z), dc = b.dc;
      let vx = (rnd() - .5) * 12, vy = 2 + rnd() * 8, vz = (rnd() - .5) * 12;
      if (dir) { const s = Math.min(spd || 0, 120) * .35 / Math.max(dir.length(), 1e-3); vx += dir.x * s; vy += dir.y * s; vz += dir.z * s; }
      cellDebris(b, px, py, pz, vx, vy, vz, dc.r, dc.g, dc.b);
      if (rnd() < .35) FX.puff(px, py, pz, .8);
      if (STYLES[b.style].glass && rnd() < .6) FX.glass(px, py, pz, 5);
      if (y < 2 && rnd() < .25) addRubble(px + (rnd() - .5) * 3, pz + (rnd() - .5) * 3, 1 + rnd() * 1.8, dc);
    }
  }
  W.killCell = killCell;
  let crunchBudget = 0;
  W.setCrunchBudget = n => { crunchBudget = n; };
  W.destroySphere = (p, R, dir, spd) => {
    const r2 = (R + 2) * (R + 2);
    const x0 = Math.max(0, toI(p.x - R)), x1 = Math.min(GX - 1, toI(p.x + R));
    const z0 = Math.max(0, toI(p.z - R)), z1 = Math.min(GZ - 1, toI(p.z + R));
    const y0 = Math.max(0, toY(p.y - R)), y1 = Math.min(GY - 1, toY(p.y + R));
    if (y1 < 0 || y0 >= GY || x1 < 0 || z1 < 0 || x0 >= GX || z0 >= GZ || x0 > x1 || z0 > z1 || y0 > y1) return 0;
    let n = 0;
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const j = grid[gi(x, y, z)] - 1;
      if (j < 0) continue;
      const dx = wx(x) - p.x, dy = wy(y) - p.y, dz = wx(z) - p.z;
      if (dx * dx + dy * dy + dz * dz > r2) continue;
      killCell(j, 1, dir, spd); n++;
    }
    if (n && crunchBudget > 0) { crunchBudget--; SB.audio.crunch(Math.min(1, .3 + n * .08), p); }
    return n;
  };
  // one-off heavy impact (thrown props, explosions): destroys the core and cracks a shell around it; cracked cells that
  // take enough hits crumble on their own, so repeated punches erode a wall
  W.damageSphere = (p, R, shell, dir, spd) => {
    let n = W.destroySphere(p, R, dir, spd);
    const Ro = R + 2 + shell, ro2 = Ro * Ro;
    const x0 = Math.max(0, toI(p.x - Ro)), x1 = Math.min(GX - 1, toI(p.x + Ro));
    const z0 = Math.max(0, toI(p.z - Ro)), z1 = Math.min(GZ - 1, toI(p.z + Ro));
    const y0 = Math.max(0, toY(p.y - Ro)), y1 = Math.min(GY - 1, toY(p.y + Ro));
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const j = grid[gi(x, y, z)] - 1;
      if (j < 0) continue;
      const dx = wx(x) - p.x, dy = wy(y) - p.y, dz = wx(z) - p.z;
      if (dx * dx + dy * dy + dz * dz > ro2) continue;
      if (cDmg[j] < 1) setTile(j, 2);
      cDmg[j] = Math.min(250, cDmg[j] + 1 + (rnd() < .5 ? 1 : 0));
      if (cDmg[j] >= 4) { killCell(j, 1, dir, spd * .3); n++; }
    }
    return n;
  };
  W.cellAt = p => {
    const x = toI(p.x), y = toY(p.y), z = toI(p.z);
    if (x < 0 || z < 0 || y < 0 || x >= GX || z >= GZ || y >= GY) return -1;
    return grid[gi(x, y, z)] - 1;
  };
  W.nearestCell = (p, reach) => {
    let best = -1, bd = reach * reach;
    const Rr = Math.ceil(reach / CW), ix = toI(p.x), iy = toY(p.y), iz = toI(p.z);
    for (let y = Math.max(0, iy - 2); y <= Math.min(GY - 1, iy + 2); y++)
      for (let z = Math.max(0, iz - Rr); z <= Math.min(GZ - 1, iz + Rr); z++)
        for (let x = Math.max(0, ix - Rr); x <= Math.min(GX - 1, ix + Rr); x++) {
          const j = grid[gi(x, y, z)] - 1; if (j < 0) continue;
          const dx = wx(x) - p.x, dy = wy(y) - p.y, dz = wx(z) - p.z, d = dx * dx + dy * dy + dz * dz;
          if (d < bd) { bd = d; best = j; }
        }
    return best;
  };
  W.carveGround = (p, R) => {
    const x0 = Math.max(0, toI(p.x - R)), x1 = Math.min(GX - 1, toI(p.x + R)), z0 = Math.max(0, toI(p.z - R)), z1 = Math.min(GZ - 1, toI(p.z + R));
    for (let y = 0; y <= 2; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const j = grid[gi(x, y, z)] - 1; if (j < 0) continue;
      const d = Math.hypot(wx(x) - p.x, wx(z) - p.z) / R;
      if (d < 1 && rnd() > d * .8) killCell(j, 1, _v.set(wx(x) - p.x, 3, wx(z) - p.z), 60);
    }
  };

  /* =================== collision queries =================== */
  // first alive cell along a ray (voxel DDA). Returns the distance, or -1. Does not test the ground.
  const GXW = GX * CW, GZW = GZ * CW, GYH = GY * CH;
  W.raycast = (o, d, maxD) => {
    let t0 = 0, t1 = maxD;
    const B = [[o.x + HALF, d.x, GXW], [o.y, d.y, GYH], [o.z + HALF, d.z, GZW]];
    for (let k = 0; k < 3; k++) {
      const [p, v, L] = B[k];
      if (Math.abs(v) < 1e-9) { if (p < 0 || p > L) return -1; continue; }
      let a = (0 - p) / v, b = (L - p) / v; if (a > b) { const tt = a; a = b; b = tt; }
      if (a > t0) t0 = a; if (b < t1) t1 = b;
      if (t0 > t1) return -1;
    }
    let t = t0 + 1e-4;
    const px = o.x + HALF + d.x * t, py = o.y + d.y * t, pz = o.z + HALF + d.z * t;
    let ix = clamp(Math.floor(px / CW), 0, GX - 1), iy = clamp(Math.floor(py / CH), 0, GY - 1), iz = clamp(Math.floor(pz / CW), 0, GZ - 1);
    const sx = d.x > 0 ? 1 : -1, sy = d.y > 0 ? 1 : -1, sz = d.z > 0 ? 1 : -1;
    const dxT = Math.abs(d.x) > 1e-9 ? CW / Math.abs(d.x) : 1e30, dyT = Math.abs(d.y) > 1e-9 ? CH / Math.abs(d.y) : 1e30, dzT = Math.abs(d.z) > 1e-9 ? CW / Math.abs(d.z) : 1e30;
    let tx = Math.abs(d.x) > 1e-9 ? t + ((sx > 0 ? (ix + 1) * CW : ix * CW) - px) / d.x : 1e30;
    let ty = Math.abs(d.y) > 1e-9 ? t + ((sy > 0 ? (iy + 1) * CH : iy * CH) - py) / d.y : 1e30;
    let tz = Math.abs(d.z) > 1e-9 ? t + ((sz > 0 ? (iz + 1) * CW : iz * CW) - pz) / d.z : 1e30;
    for (let n = 0; n < 2000 && t <= t1; n++) {
      if (grid[gi(ix, iy, iz)]) return t;
      if (tx < ty && tx < tz) { t = tx; tx += dxT; ix += sx; if (ix < 0 || ix >= GX) return -1; }
      else if (ty < tz) { t = ty; ty += dyT; iy += sy; if (iy < 0 || iy >= GY) return -1; }
      else { t = tz; tz += dzT; iz += sz; if (iz < 0 || iz >= GZ) return -1; }
    }
    return -1;
  };
  // push a sphere out of building cells and the ground, removing the velocity that points into the surface
  // (collide-and-slide). bounce 0 = slide, 1 = elastic. Returns the number of contacts; the last normal is in W.hitNormal.
  const hitN = W.hitNormal = new V3();
  W.resolveSphere = (p, v, R, bounce = 0, friction = 0) => {
    let hits = 0;
    const R2 = R * R, hx = CW / 2, hy = CH / 2;
    for (let it = 0; it < 3; it++) {
      let moved = false;
      const x0 = Math.max(0, toI(p.x - R)), x1 = Math.min(GX - 1, toI(p.x + R));
      const z0 = Math.max(0, toI(p.z - R)), z1 = Math.min(GZ - 1, toI(p.z + R));
      const y0 = Math.max(0, toY(p.y - R)), y1 = Math.min(GY - 1, toY(p.y + R));
      if (x0 > x1 || z0 > z1 || y0 > y1) break;
      let bx = 0, by = 0, bz = 0, best = 0;
      for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        if (!grid[gi(x, y, z)]) continue;
        const cx = wx(x), cy = wy(y), cz = wx(z);
        const qx = clamp(p.x, cx - hx, cx + hx), qy = clamp(p.y, cy - hy, cy + hy), qz = clamp(p.z, cz - hx, cz + hx);
        let dx = p.x - qx, dy = p.y - qy, dz = p.z - qz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= R2) continue;
        let pen;
        if (d2 > 1e-8) { const d = Math.sqrt(d2); pen = R - d; dx /= d; dy /= d; dz /= d; }
        else {
          // centre inside the box: leave through the nearest face
          const ox = hx - Math.abs(p.x - cx), oy = hy - Math.abs(p.y - cy), oz = hx - Math.abs(p.z - cz);
          if (ox < oy && ox < oz) { dx = Math.sign(p.x - cx) || 1; dy = dz = 0; pen = ox + R; }
          else if (oy < oz) { dy = Math.sign(p.y - cy) || 1; dx = dz = 0; pen = oy + R; }
          else { dz = Math.sign(p.z - cz) || 1; dx = dy = 0; pen = oz + R; }
        }
        if (pen > best) { best = pen; bx = dx; by = dy; bz = dz; }
      }
      if (best > 0) {
        p.x += bx * best; p.y += by * best; p.z += bz * best;
        const vn = v.x * bx + v.y * by + v.z * bz;
        if (vn < 0) {
          v.x -= (1 + bounce) * vn * bx; v.y -= (1 + bounce) * vn * by; v.z -= (1 + bounce) * vn * bz;
          if (friction) { const k = Math.max(0, 1 + friction * vn / Math.max(1e-3, v.length())); v.multiplyScalar(k); }
        }
        hitN.set(bx, by, bz); hits++; moved = true;
      }
      if (!moved) break;
    }
    const fl = groundHeightAt(p.x, p.z);
    if (p.y < fl + R) {
      p.y = fl + R;
      if (v.y < 0) v.y = -v.y * bounce;
      hitN.set(0, 1, 0); hits++;
    }
    return hits;
  };
  // is a sphere touching any cell?
  W.sphereHitsCells = (p, R) => {
    const R2 = R * R, hx = CW / 2, hy = CH / 2;
    const x0 = Math.max(0, toI(p.x - R)), x1 = Math.min(GX - 1, toI(p.x + R));
    const z0 = Math.max(0, toI(p.z - R)), z1 = Math.min(GZ - 1, toI(p.z + R));
    const y0 = Math.max(0, toY(p.y - R)), y1 = Math.min(GY - 1, toY(p.y + R));
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      if (!grid[gi(x, y, z)]) continue;
      const cx = wx(x), cy = wy(y), cz = wx(z);
      const dx = p.x - clamp(p.x, cx - hx, cx + hx), dy = p.y - clamp(p.y, cy - hy, cy + hy), dz = p.z - clamp(p.z, cz - hx, cz + hx);
      if (dx * dx + dy * dy + dz * dz < R2) return true;
    }
    return false;
  };

  /* =================== structure: collapse, lean, overhangs =================== */
  const lN = new Float32Array(GY), lX = new Float32Array(GY), lZ = new Float32Array(GY);
  const aN = new Float32Array(GY + 1), aX = new Float32Array(GY + 1), aZ = new Float32Array(GY + 1);
  function processBuilding(b) {
    b.dirty = false;
    if (b.end <= b.start) { b.chk = []; return; }
    // per-layer support: count and centroid of what is left in each floor
    lN.fill(0, 0, b.h); lX.fill(0, 0, b.h); lZ.fill(0, 0, b.h);
    for (let i = b.start; i < b.end; i++) if (cAlive[i]) { const y = cY[i]; lN[y]++; lX[y] += wx(cX[i]); lZ[y] += wx(cZ[i]); }
    aN[b.h] = 0; aX[b.h] = 0; aZ[b.h] = 0;
    for (let y = b.h - 1; y >= 0; y--) { aN[y] = aN[y + 1] + lN[y]; aX[y] = aX[y + 1] + lX[y]; aZ[y] = aZ[y + 1] + lZ[y]; }
    let cut = -1, hinge = null;
    for (let y = 0; y < b.h - 1; y++) {
      if (!b.layerT[y] || aN[y + 1] <= 0) continue;
      const ratio = lN[y] / b.layerT[y];
      if (ratio >= .72) continue;
      // centre of mass above vs centre of the floor holding it up
      const ox = aX[y + 1] / aN[y + 1], oz = aZ[y + 1] / aN[y + 1];
      const sxC = lN[y] ? lX[y] / lN[y] : b.cx, szC = lN[y] ? lZ[y] / lN[y] : b.cz;
      let dx = ox - sxC, dz = oz - szC; const off = Math.sqrt(dx * dx + dz * dz);
      const half = Math.max(CW, (off > 1e-3 ? (Math.abs(dx) * b.w + Math.abs(dz) * b.d) / off : (b.w + b.d) * .5) * CW * .5);
      const rel = off / half;
      if (ratio < .4 || (ratio < .72 && rel > .42)) {
        cut = y;
        if (lN[y] > 0 && rel > .22 && aN[y + 1] > 8) {
          dx /= off; dz /= off;
          // hinge on the edge of the remaining support that faces the missing side
          let maxP = -1e9; const sup = [];
          for (let i = b.start; i < b.end; i++) if (cAlive[i] && cY[i] === y) {
            const pp = (wx(cX[i]) - sxC) * dx + (wx(cZ[i]) - szC) * dz;
            if (pp > maxP) maxP = pp; sup.push(i);
          }
          const pr = new Map(); for (const i of sup) pr.set(i, (wx(cX[i]) - sxC) * dx + (wx(cZ[i]) - szC) * dz);
          sup.sort((a, c) => pr.get(c) - pr.get(a));
          hinge = { pivot: new V3(sxC + dx * (maxP + CW * .5), wy(y) + CH * .5, szC + dz * (maxP + CW * .5)), d: new V3(dx, 0, dz), lean: clamp(rel * .25, .05, .35), sup };
        }
        break;
      }
    }
    if (cut >= 0) {
      const fall = [];
      for (let i = b.start; i < b.end; i++) if (cAlive[i]) { if (cY[i] > cut) fall.push(i); else if (cY[i] === cut && !hinge) killCell(i, 1); }
      makeGroup(fall, b, hinge ? { hinge } : null);
    }
    // whatever is no longer connected to the ground breaks away, each island on its own
    stamp++;
    let qh = 0, qt = 0;
    for (let i = b.start; i < b.end; i++) if (cAlive[i] && cY[i] === 0) { visit[i] = stamp; bfsQ[qt++] = i; }
    while (qh < qt) {
      const i = bfsQ[qh++], x = cX[i], y = cY[i], z = cZ[i];
      for (let k = 0; k < 6; k++) {
        const nx = x + NB[k][0], ny = y + NB[k][1], nz = z + NB[k][2];
        if (nx < 0 || nz < 0 || ny < 0 || nx >= GX || nz >= GZ || ny >= GY) continue;
        const j = grid[gi(nx, ny, nz)] - 1;
        if (j >= 0 && cB[j] === b.id && visit[j] !== stamp) { visit[j] = stamp; bfsQ[qt++] = j; }
      }
    }
    let islands = 0;
    for (let i = b.start; i < b.end && islands < 12; i++) {
      if (!cAlive[i] || visit[i] === stamp) continue;
      islands++;
      const isl = []; qh = 0; qt = 0; visit[i] = stamp; bfsQ[qt++] = i;
      while (qh < qt) {
        const c = bfsQ[qh++]; isl.push(c);
        const x = cX[c], y = cY[c], z = cZ[c];
        for (let k = 0; k < 6; k++) {
          const nx = x + NB[k][0], ny = y + NB[k][1], nz = z + NB[k][2];
          if (nx < 0 || nz < 0 || ny < 0 || nx >= GX || nz >= GZ || ny >= GY) continue;
          const j = grid[gi(nx, ny, nz)] - 1;
          if (j >= 0 && cB[j] === b.id && visit[j] !== stamp) { visit[j] = stamp; bfsQ[qt++] = j; }
        }
      }
      makeGroup(isl, b, { small: isl.length < 4 });
    }
    // overhangs next to fresh damage: weakly held cells drop off, the rest sag a little
    let drops = 0;
    const chk = b.chk; b.chk = [];
    for (let k = 0; k < chk.length; k++) {
      const i = chk[k];
      if (!cAlive[i] || cY[i] === 0) continue;
      const x = cX[i], y = cY[i], z = cZ[i];
      if (grid[gi(x, y - 1, z)]) continue;
      let lat = 0;
      if (x + 1 < GX && grid[gi(x + 1, y, z)]) lat++; if (x > 0 && grid[gi(x - 1, y, z)]) lat++;
      if (z + 1 < GZ && grid[gi(x, y, z + 1)]) lat++; if (z > 0 && grid[gi(x, y, z - 1)]) lat++;
      const above = y + 1 < GY && grid[gi(x, y + 1, z)] ? 1 : 0;
      if (lat + above <= 1 && drops < 30) { drops++; makeGroup([i], b, { small: true }); }
      else {
        const s = lat <= 2 ? 2 : 1;
        if (cSag[i] < s) { cSag[i] = s; if (cVis[i]) writeCell(i); if (!cDmg[i]) { cDmg[i] = 1; setTile(i, 2); } }
      }
    }
  }
  W.processDirty = budget => {
    while (dirtyB.length && budget-- > 0) { const b = dirtyB.shift(); if (b.dirty) processBuilding(b); }
  };

  /* chunk torn off a building, for throwing */
  W.makeChunk = list => {
    let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
    for (const i of list) { x0 = Math.min(x0, cX[i]); x1 = Math.max(x1, cX[i]); y0 = Math.min(y0, cY[i]); y1 = Math.max(y1, cY[i]); z0 = Math.min(z0, cZ[i]); z1 = Math.max(z1, cZ[i]); }
    const s = cS[list[0]], b = blds[cB[list[0]]];
    const sx = (x1 - x0 + 1) * CW, sy = (y1 - y0 + 1) * CH, sz = (z1 - z0 + 1) * CW;
    const geo = new THREE.BoxGeometry(sx, sy, sz, 2, 2, 2);
    // ragged edges: jitter the box vertices a little so it reads as torn rather than cut
    const pa = geo.attributes.position, seen = new Map();
    for (let k = 0; k < pa.count; k++) {
      const key = pa.getX(k).toFixed(2) + ',' + pa.getY(k).toFixed(2) + ',' + pa.getZ(k).toFixed(2);
      let o = seen.get(key); if (!o) { o = [(rnd() - .5) * .9, (rnd() - .5) * .7, (rnd() - .5) * .9]; seen.set(key, o); }
      pa.setXYZ(k, pa.getX(k) + o[0], pa.getY(k) + o[1], pa.getZ(k) + o[2]);
    }
    geo.computeVertexNormals();
    const [u, v] = TUV(s, 2), uv = geo.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, u + uv.getX(k) * INNER, v + uv.getY(k) * INNER);
    const side = new THREE.MeshStandardMaterial({ map: atlasMap, roughnessMap: atlasORM, metalnessMap: atlasORM, roughness: 1, metalness: 1 });
    const m = new THREE.Mesh(geo, [side, side, matRoof, matRoof, side, side]);
    m.castShadow = true; m.receiveShadow = true; scene.add(m);
    const pos = new V3((wx(x0) + wx(x1)) / 2, (wy(y0) + wy(y1)) / 2, (wx(z0) + wx(z1)) / 2);
    for (const i of list) killCell(i, 0);
    for (let k = 0; k < 6; k++) cellDebris(b, pos.x, pos.y, pos.z, (rnd() - .5) * 10, rnd() * 6, (rnd() - .5) * 10, b.dc.r, b.dc.g, b.dc.b);
    return { mesh: m, pos, r: Math.max(sx, sy, sz) * .5, hy: sy * .5, dc: b.dc, n: list.length, glass: !!STYLES[b.style].glass };
  };

  /* =================== debris: concrete, brick, glass, steel =================== */
  const K_CON = 0, K_BRICK = 1, K_GLASS = 2, K_STEEL = 3, K_STEEL_BOX = 4;
  Object.assign(W, { K_CON, K_BRICK, K_GLASS, K_STEEL, K_STEEL_BOX });
  const rockGeo = (() => {
    const g = new THREE.DodecahedronGeometry(.62, 0), pa = g.attributes.position, off = new Map();
    for (let i = 0; i < pa.count; i++) {
      const key = pa.getX(i).toFixed(3) + pa.getY(i).toFixed(3) + pa.getZ(i).toFixed(3);
      let k = off.get(key); if (k === undefined) { k = .72 + rnd() * .5; off.set(key, k); }
      pa.setXYZ(i, pa.getX(i) * k, pa.getY(i) * k, pa.getZ(i) * k);
    }
    g.computeVertexNormals(); return g;
  })();
  const shardGeo = (() => {
    const g = new THREE.BufferGeometry(), t = .035;
    const P = [[-.5, 0, -.3], [.55, 0, -.42], [.05, 0, .62]];
    const v = [];
    const tri = (a, b, c) => v.push(...a, ...b, ...c);
    const T = P.map(p => [p[0], t, p[2]]), B = P.map(p => [p[0], -t, p[2]]);
    tri(T[0], T[2], T[1]); tri(B[0], B[1], B[2]);
    for (let k = 0; k < 3; k++) { const n = (k + 1) % 3; tri(T[k], T[n], B[n]); tri(T[k], B[n], B[k]); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); return g;
  })();
  const beamGeo = (() => {
    // an I-beam (flanges + web), 1 m long along z
    const parts = [new THREE.BoxGeometry(1, .16, 1).translate(0, .42, 0), new THREE.BoxGeometry(1, .16, 1).translate(0, -.42, 0), new THREE.BoxGeometry(.18, .7, 1)];
    const g = U.merge(parts.map(p => [p, '#ffffff', null])); g.deleteAttribute('color'); return g;
  })();
  const DK = [
    { n: 1100, geo: rockGeo, mat: new THREE.MeshStandardMaterial({ map: TEX_CON, roughness: .93, metalness: 0, envMapIntensity: .4, flatShading: true }), e: .22, fr: 5, shadow: true },
    { n: 600, geo: new THREE.BoxGeometry(1, .55, .55), mat: new THREE.MeshStandardMaterial({ map: TEX_CON, roughness: .9, metalness: 0, envMapIntensity: .3 }), e: .25, fr: 6, shadow: false },
    { n: 700, geo: shardGeo, mat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .03, metalness: .92, envMapIntensity: 2.6, side: THREE.DoubleSide }), e: .12, fr: 8, shadow: false },
    { n: 280, geo: beamGeo, mat: new THREE.MeshStandardMaterial({ roughness: .42, metalness: .8, envMapIntensity: .9 }), e: .3, fr: 7, shadow: true },
    { n: 120, geo: new THREE.BoxGeometry(1, 1, 1), mat: new THREE.MeshStandardMaterial({ roughness: .5, metalness: .6, envMapIntensity: .8 }), e: .2, fr: 6, shadow: true },
  ];
  for (const k of DK) {
    k.mesh = instMesh(k.geo, k.mat, k.n, k.shadow);
    k.M = k.mesh.instanceMatrix.array; k.C = k.mesh.instanceColor.array; k.head = 0; k.live = 0; k.cdirty = false;
    k.mesh.count = 0;   // grows to the highest pool slot used, so empty pools cost nothing to draw
    k.items = [];
    for (let i = 0; i < k.n; i++) k.items.push({ p: new V3(), v: new V3(), q: new Qt(), av: new V3(), s: new V3(), life: 0, on: false, rest: false, hy: .5, ep: 0 });
  }
  const debris = W.debris = DK[0].items;
  // spawnDebris(x, y, z, vx, vy, vz, r, g, b, size, beam?, kind?) - kind: W.K_CON (default), W.K_BRICK, W.K_GLASS, W.K_STEEL (beam = true also means steel)
  function spawnDebris(x, y, z, vx, vy, vz, r, g, b, size, beam, kind) {
    const K = beam ? K_STEEL : (kind | 0), P = DK[K] || DK[0], i = P.head, d = P.items[i];
    P.head = (P.head + 1) % P.n;
    if (i >= P.mesh.count) P.mesh.count = i + 1;
    if (!d.on) P.live++;
    d.on = true; d.rest = false; d.ep = groundEpoch;
    d.p.set(x + (rnd() - .5) * 3, y + (rnd() - .5) * 2, z + (rnd() - .5) * 3); d.v.set(vx, vy, vz);
    d.q.setFromEuler(_e.set(rnd() * 6.3, rnd() * 6.3, rnd() * 6.3));
    const spin = K === K_STEEL ? 4 : K === K_GLASS ? 14 : 10;
    d.av.set((rnd() - .5) * spin, (rnd() - .5) * spin, (rnd() - .5) * spin);
    if (K === K_STEEL) {
      if (rnd() < .5) { d.s.set(.3, .36, 2.5 + rnd() * 3); r = .3; g = .21; b = .15; }          // rusty I-beam
      else { d.s.set(.09, .09, 1.6 + rnd() * 2.4); r = .19; g = .12; b = .08; }                  // rebar
      d.hy = d.s.y * .45;
    } else if (K === K_GLASS) { const s = size * (.7 + rnd() * .7); d.s.set(s, 1, s); d.hy = .05; }
    else if (K === K_BRICK) { const s = size * (.7 + rnd() * .5); d.s.set(s, s * (.8 + rnd() * .4), s * (.8 + rnd() * .5)); d.hy = d.s.y * .27; }
    else if (K === K_STEEL_BOX) { d.s.set(size * 1.3, size * .7, size); d.hy = d.s.y * .5; }
    else { d.s.set(size * (.6 + rnd() * .8), size * (.45 + rnd() * .55), size * (.6 + rnd() * .8)); d.hy = d.s.y * .45; }
    d.life = (K === K_GLASS ? 6 : 10) + rnd() * 6;
    P.C[i * 3] = r; P.C[i * 3 + 1] = g; P.C[i * 3 + 2] = b; P.cdirty = true;
  }
  W.spawnDebris = spawnDebris;
  function bounceCell(d, j, e) {
    const cx = wx(cX[j]), cy = wy(cY[j]), cz = wx(cZ[j]);
    const dx = d.p.x - cx, dy = d.p.y - cy, dz = d.p.z - cz;
    const ax = Math.abs(dx) / (CW / 2), ay = Math.abs(dy) / (CH / 2), az = Math.abs(dz) / (CW / 2);
    if (ax >= ay && ax >= az) { const s = dx >= 0 ? 1 : -1; d.p.x = cx + s * (CW / 2 + .05); if (d.v.x * s < 0) d.v.x = -d.v.x * e; d.v.y *= .8; d.v.z *= .8; }
    else if (ay >= az) { const s = dy >= 0 ? 1 : -1; d.p.y = cy + s * (CH / 2 + .05); if (d.v.y * s < 0) d.v.y = -d.v.y * e; d.v.x *= .8; d.v.z *= .8; if (s > 0 && Math.abs(d.v.y) < 2.5) { d.v.y = 0; d.v.x *= .7; d.v.z *= .7; } }
    else { const s = dz >= 0 ? 1 : -1; d.p.z = cz + s * (CW / 2 + .05); if (d.v.z * s < 0) d.v.z = -d.v.z * e; d.v.x *= .8; d.v.y *= .8; }
    d.av.multiplyScalar(.7);
  }
  const GTOP = GY * CH;
  W.updateDebris = dt => {
    updateFurn(dt);
    for (let K = 0; K < DK.length; K++) {
      const P = DK[K];
      if (!P.live) continue;
      const items = P.items, A = P.M;
      let live = 0;
      for (let i = 0; i < P.n; i++) {
        const d = items[i];
        if (!d.on) continue;
        d.life -= dt;
        if (d.life <= 0) {
          // big concrete lumps that settled become part of the rubble pile instead of vanishing
          if (K === K_CON && d.rest && d.s.x > 1.5 && rnd() < .5) addRubble(d.p.x, d.p.z, d.s.x * .55, _c.setRGB(P.C[i * 3], P.C[i * 3 + 1], P.C[i * 3 + 2]), true);
          d.on = false; zeroT(A, i); continue;
        }
        live++;
        if (!d.rest) {
          d.v.y -= GRAV * dt;
          if (K === K_GLASS) { const k = Math.exp(-.7 * dt); d.v.x *= k; d.v.z *= k; }
          const sp2 = d.v.x * d.v.x + d.v.y * d.v.y + d.v.z * d.v.z;
          const steps = sp2 > 3600 ? 3 : sp2 > 900 ? 2 : 1, h = dt / steps;
          let landed = false;
          for (let s = 0; s < steps; s++) {
            d.p.x += d.v.x * h; d.p.y += d.v.y * h; d.p.z += d.v.z * h;
            if (d.p.y < GTOP && d.p.y > 0) {
              const ix = toI(d.p.x), iy = toY(d.p.y), iz = toI(d.p.z);
              if (ix >= 0 && iz >= 0 && ix < GX && iz < GZ) { const j = grid[gi(ix, iy, iz)] - 1; if (j >= 0) bounceCell(d, j, P.e); }
            }
            const fl = (d.p.y < 14 || gAny || pAny || anyWater) ? groundHeightAt(d.p.x, d.p.z) : 0;
            if (d.p.y < fl + d.hy) {
              if (anyWater && fl === waterBed && waterAt(d.p.x, d.p.z)) {
                // into the water: a small splash, then it is gone
                if (rnd() < .3) FX.smoke.emit(d.p.x, waterY + .2, d.p.z, (rnd() - .5) * 3, 5 + rnd() * 5, (rnd() - .5) * 3, .85, .92, .97, 1.2, .9, 1, .3, -GRAV * .8, .7);
                d.on = false; zeroT(A, i); landed = true; break;
              }
              d.p.y = fl + d.hy;
              if (d.v.y < -3) {
                if (K === K_GLASS && d.v.y < -8 && rnd() < .55) { FX.glass(d.p.x, d.p.y + .2, d.p.z, 2); d.on = false; zeroT(A, i); landed = true; break; }
                d.v.y *= -P.e; d.v.x *= .65; d.v.z *= .65;
                const r = Math.max(.15, d.hy * 1.6); d.av.set(d.v.z / r, d.av.y * .5, -d.v.x / r);
              } else {
                d.v.y = 0;
                const f = Math.exp(-P.fr * h); d.v.x *= f; d.v.z *= f;
                const r = Math.max(.15, d.hy * 1.6); d.av.set(d.v.z / r * .6, 0, -d.v.x / r * .6);
                if (d.v.x * d.v.x + d.v.z * d.v.z < .2) {
                  d.v.set(0, 0, 0); d.av.set(0, 0, 0); d.rest = true; d.ep = groundEpoch;
                  _v.set(0, 0, 1).applyQuaternion(d.q);
                  d.q.setFromEuler(_e.set((rnd() - .5) * .25, Math.atan2(_v.x, _v.z), (rnd() - .5) * .25));
                  d.life = Math.max(d.life, K === K_GLASS ? 8 + rnd() * 6 : 16 + rnd() * 14);
                  break;
                }
              }
            }
          }
          if (!d.on) continue;
          if (!d.rest) {
            const w = d.av.length();
            if (w > .01) { _q.setFromAxisAngle(_v.copy(d.av).multiplyScalar(1 / w), w * dt); d.q.premultiply(_q); }
          }
        } else if (d.ep !== groundEpoch) {
          // the ground under it changed (a crater, a hole): fall again if unsupported
          d.ep = groundEpoch;
          if (d.p.y > groundHeightAt(d.p.x, d.p.z) + d.hy + .25) d.rest = false;
        }
        const k = d.life < 1.2 ? d.life / 1.2 : 1;
        _m.compose(d.p, d.q, _v.copy(d.s).multiplyScalar(k));
        _m.toArray(A, i * 16);
      }
      P.live = live;
      P.mesh.instanceMatrix.needsUpdate = true;
      if (P.cdirty) { P.mesh.instanceColor.needsUpdate = true; P.cdirty = false; }
    }
  };
  const _c = new THREE.Color();
  W.pushDebris = (p, R, power) => {
    const R2 = R * R;
    for (const P of DK) {
      if (!P.live) continue;
      for (const d of P.items) if (d.on) {
        const dx = d.p.x - p.x, dz = d.p.z - p.z, d2 = dx * dx + dz * dz;
        if (d2 < R2 && Math.abs(d.p.y - p.y) < R) { const k = (1 - Math.sqrt(d2) / R) * power * .6; d.v.x += dx * k * .1; d.v.z += dz * k * .1; d.v.y += k; d.rest = false; }
      }
    }
  };
  W.debrisCount = () => DK.reduce((a, P) => a + P.live, 0);

  /* =================== rubble piles =================== */
  const rubGeo = (() => {
    const g = new THREE.IcosahedronGeometry(1, 0), pa = g.attributes.position;
    for (let i = 0; i < pa.count; i++) { const k = .7 + rnd() * .5; pa.setXYZ(i, pa.getX(i) * k, pa.getY(i) * k * .7, pa.getZ(i) * k); }
    g.computeVertexNormals(); return g;
  })();
  const RUBMAX = 6000;
  const rubMesh = instMesh(rubGeo, new THREE.MeshStandardMaterial({ map: TEX_CON, roughness: .95, metalness: 0, flatShading: true, envMapIntensity: .4 }), RUBMAX, true);
  let rubHead = 0; rubMesh.count = 0;   // grows with the highest slot used
  // rubble stacks: each piece sits on top of the pile already there, and raises it
  function addRubble(x, z, s, c, noGrow) {
    if (anyWater && waterAt(x, z)) return;
    const i = rubHead; rubHead = (rubHead + 1) % RUBMAX;
    if (i >= rubMesh.count) rubMesh.count = i + 1;
    const base = groundHeightAt(x, z);
    _m.compose(_v.set(x, base + s * (.05 + rnd() * .3), z), _q.setFromEuler(_e.set((rnd() - .5) * .8, rnd() * 6, (rnd() - .5) * .8)), _s.set(s * (.8 + rnd() * .5), s, s * (.8 + rnd() * .5)));
    _m.toArray(rubMesh.instanceMatrix.array, i * 16);
    const v = .8 + rnd() * .3, a = rubMesh.instanceColor.array;
    a[i * 3] = c.r * v; a[i * 3 + 1] = c.g * v; a[i * 3 + 2] = c.b * v;
    rubMesh.instanceMatrix.needsUpdate = true; rubMesh.instanceColor.needsUpdate = true;
    if (noGrow) return;
    const ix = Math.floor((x - G0) / PR), iz = Math.floor((z - G0) / PR);
    if (ix < 0 || iz < 0 || ix >= NP || iz >= NP) return;
    const k = iz * NP + ix, add = s * .16;
    pileH[k] = Math.min(7, pileH[k] + add);
    if (ix > 0) pileH[k - 1] = Math.min(7, pileH[k - 1] + add * .35); if (ix < NP - 1) pileH[k + 1] = Math.min(7, pileH[k + 1] + add * .35);
    if (iz > 0) pileH[k - NP] = Math.min(7, pileH[k - NP] + add * .35); if (iz < NP - 1) pileH[k + NP] = Math.min(7, pileH[k + NP] + add * .35);
    pAny = true; groundEpoch++;
  }
  W.addRubble = addRubble;
  W.pileAt = pileAt;

  W.clearDynamic = () => {
    for (const g of groups) for (const c of g.cells) if (c.on) { zeroT(FM, c.s); freeSlots.push(c.s); }
    groups = []; fallMesh.instanceMatrix.needsUpdate = true;
    freeSlots.length = 0; for (let i = FMAX - 1; i >= 0; i--) freeSlots.push(i); fallMesh.count = 0;
    for (const P of DK) { for (const d of P.items) d.on = false; P.M.fill(0); P.live = 0; P.head = 0; P.mesh.count = 0; P.mesh.instanceMatrix.needsUpdate = true; }
    rubMesh.instanceMatrix.array.fill(0); rubMesh.instanceMatrix.needsUpdate = true; rubHead = 0; rubMesh.count = 0;
    pileH.fill(0); pAny = false; fountains = []; fMoving = [];
    dirtyB = [];
  };

  /* upload changed city instances and ground damage */
  W.flush = () => {
    if (cityFull) {
      cityMesh.instanceMatrix.updateRange.count = -1; cityMesh.instanceMatrix.needsUpdate = true;
      atCity.updateRange.count = -1; atCity.needsUpdate = true;
      cityFull = false; dMin = 1e9; dMax = -1;
    } else if (dMax >= dMin) {
      const a = cityMesh.instanceMatrix;
      a.updateRange.offset = dMin * 16; a.updateRange.count = (dMax - dMin + 1) * 16; a.needsUpdate = true;
      atCity.updateRange.offset = dMin * 2; atCity.updateRange.count = (dMax - dMin + 1) * 2; atCity.needsUpdate = true;
      dMin = 1e9; dMax = -1;
    }
    for (let n = 0; n < 8 && pitDirty.length; n++) rebuildPit(pitDirty.shift());
    uploadMask();
  };
})();

/* Skybreaker — warriors and weapons of the invasion mode (contract in ARCHITECTURE.md, "Invasion mode").

   A warrior is ONE skinned geometry (body, armour and the carried weapon) drawn twice: cel-shaded, then as an ink shell.
   That is 2 draw calls (+1 in the shadow pass, +1 for an energy shield). Everything heavy is shared: geometry is cached per
   kind + weapon + detail level, and there is one texture, one cel material and one ink material for the whole army.
   What differs per instance (hit flash, skin tone, glow) travels in the unused 20th bone matrix, so nothing is cloned.

   HOLDING A WEAPON (for the animation code)
   - Weapon space: origin = centre of the closed fist on the grip, +Z = barrel / firing direction, +Y = top of the gun.
   - It hangs on `rig.weaponMount`, a child of handR turned by rotation.x = +90°. So in hand space the barrel runs along −Y
     (it continues the forearm) and the top of the gun faces +Z (the thumb side).
   - Hence shoulderR.rotation.x = −90° with a straight elbow aims exactly along the body's +Z, gun upright. In general the gun
     points forward and level when the x-rotations of spine … wristR add up to −90° (e.g. shoulder −30, elbow −80, wrist +20).
     At rest the barrel points at the ground.
   - `rig.muzzle` is the barrel end (+Z out). `rig.grip2` (null on one-handed guns) is where the left palm belongs: bring handL there.
   - The shield projector sits on the outside of the left forearm (child of elbowL) and faces the forearm's +X; hold the forearm
     across the body to turn it to the front. A 'shield' warrior also carries a blaster, and that is where rig.muzzle is.
     `rig.field` is the energy disc (or null): rig.setField(true/false). */
(() => {
  const SB = window.SB, ARMY = SB.ARMY = SB.ARMY || {}, U = SB.U, KIT = SB.A._kit;
  const { V3, clamp, lerp, sstep, col } = U;
  const { surf, spline, bumps, g1, ga, MAT, mul, MIRROR, IDM } = KIT;
  const PI = Math.PI, TAU = 2 * PI, sin = Math.sin, cos = Math.cos, abs = Math.abs;
  const spow = (x, p) => (x < 0 ? -1 : 1) * Math.pow(abs(x), p);

  /* =================== the faction =================== */
  const wing = '<path d="M62 122 418 320 428 346 415 366 288 297 293 322 365 386 463 690 306 566 299 520 290 530 195 477 90 283 268 405 245 335 135 250Z"/><path d="M432 133C388 142 332 184 305 222L348 249C358 208 398 176 432 133Z"/>';
  SB.FACTION = {
    name: 'Flaxan', adj: 'Flaxan',
    // set the CSS variable --emblem to recolour it
    emblem: `<svg viewBox="40 10 968 740" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><g fill="var(--emblem,#8b45e8)">${wing}<g transform="matrix(-1 0 0 1 1048 0)">${wing}</g><path d="M524 28 607 195 568 172C552 236 553 312 566 390L590 362 622 405 524 735 426 405 458 362 482 390C495 312 496 236 480 172L441 195Z"/></g></svg>`,
    col: { armor: '#cfcbe8', dark: '#34324a', skin: '#8a76c4', glow: '#a855ff' },
  };
  const C = {
    armor: '#d6d2ec', armor2: '#b9b2dc', lilac: '#a99fd4', suit: '#35334b', suit2: '#282639', violet: '#8468bd', plum: '#5c4888', glove: '#4b3d6e',
    skin: '#8c78c8', skinD: '#6b57a6', ink: '#0d0b16', skirt: '#1f1c2e', glow: '#a548ff', hot: '#eed2ff', gun: '#2e2b40', gun2: '#4a4560',
  };

  /* =================== geometry builder =================== */
  const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'elbowL', 'wristL', 'shoulderR', 'elbowR', 'wristR', 'hipL', 'kneeL', 'ankleL', 'hipR', 'kneeR', 'ankleR', 'weapon', 'mountL', 'fx'];
  const PARENT = { hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', shoulderL: 'chest', elbowL: 'shoulderL', wristL: 'elbowL', shoulderR: 'chest', elbowR: 'shoulderR', wristR: 'elbowR', hipL: 'hips', kneeL: 'hipL', ankleL: 'kneeL', hipR: 'hips', kneeR: 'hipR', ankleR: 'kneeR' };
  const BI = {}; BONES.forEach((n, i) => BI[n] = i);
  const WHITEUV = [(768 + 128) / 1024, 1 - (512 + 128) / 1024];   // a spot of the atlas that stays white
  const _p = new V3(), _n = new V3(), _m3 = new THREE.Matrix3(), _a = new V3(), _b = new V3(), _c = new V3();

  class Bld {
    constructor(q) { this.q = q; this.P = []; this.N = []; this.T = []; this.C = []; this.X = []; this.SI = []; this.SW = []; this.I = []; this.n = 0; }
    // o: m matrix, w bone name or p => [[bone, weight]...], c colour, rg atlas region, glow 0..1, skin 0/1
    add(g, o) {
      const m = o.m || IDM, flip = m.determinant() < 0; _m3.getNormalMatrix(m);
      const pa = g.attributes.position, na = g.attributes.normal, ta = g.attributes.uv, ca = g.attributes.color, N = pa.count, base = this.n;
      const rg = o.rg ? KIT.RG[o.rg] : null, cc = col(o.c || '#ffffff');
      for (let k = 0; k < N; k++) {
        _p.fromBufferAttribute(pa, k).applyMatrix4(m); _n.fromBufferAttribute(na, k).applyMatrix3(_m3).normalize();
        this.P.push(_p.x, _p.y, _p.z); this.N.push(_n.x, _n.y, _n.z);
        if (rg) this.T.push(rg[0] + ta.getX(k) * (rg[2] - rg[0]), rg[1] + ta.getY(k) * (rg[3] - rg[1])); else this.T.push(WHITEUV[0], WHITEUV[1]);
        if (ca) this.C.push(ca.getX(k), ca.getY(k), ca.getZ(k)); else this.C.push(cc.r, cc.g, cc.b);
        this.X.push(o.glow || 0, o.skin || 0);
        const w = typeof o.w === 'string' ? [[o.w, 1]] : o.w(_p).filter(e => e[1] > .004).sort((a, b) => b[1] - a[1]);
        let tot = 0; for (let i = 0; i < 4 && i < w.length; i++) tot += w[i][1];
        for (let i = 0; i < 4; i++) { const e = w[i]; this.SI.push(e ? BI[e[0]] : 0); this.SW.push(e ? e[1] / tot : 0); }
      }
      const ix = g.index ? g.index.array : null, L = ix ? ix.length : N;
      for (let t = 0; t < L; t += 3) { const a = ix ? ix[t] : t, b = ix ? ix[t + 1] : t + 1, d = ix ? ix[t + 2] : t + 2; flip ? this.I.push(base + a, base + d, base + b) : this.I.push(base + a, base + b, base + d); }
      this.n += N; return this;
    }
    // left part and its mirror image; `bone` names end in L
    both(g, o) {
      const R = s => s.replace(/L$/, 'R'), w = o.w, m = o.m || IDM;
      this.add(g, o);
      this.add(g, Object.assign({}, o, { m: mul(MIRROR, m), w: typeof w === 'string' ? R(w) : p => { const x = p.x; p.x = -x; const r = w(p); p.x = x; return r.map(e => [/L$/.test(e[0]) ? R(e[0]) : e[0].replace(/R$/, 'L'), e[1]]); } }));
    }
    geo(skinned) {
      const g = new THREE.BufferGeometry(), F = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
      // ink normals: averaged over coincident points, so the outline shell has no gaps at hard edges
      const map = new Map(), S = new Float32Array(this.P.length), key = k => `${Math.round(this.P[k * 3] * 4000)},${Math.round(this.P[k * 3 + 1] * 4000)},${Math.round(this.P[k * 3 + 2] * 4000)}`;
      const ks = []; for (let k = 0; k < this.n; k++) { const s = key(k); ks.push(s); let e = map.get(s); if (!e) map.set(s, e = [0, 0, 0]); for (let i = 0; i < 3; i++) e[i] += this.N[k * 3 + i]; }
      for (let k = 0; k < this.n; k++) { const e = map.get(ks[k]), l = Math.hypot(e[0], e[1], e[2]) || 1; for (let i = 0; i < 3; i++) S[k * 3 + i] = e[i] / l; }
      F('position', this.P, 3); F('normal', this.N, 3); F('uv', this.T, 2); F('color', this.C, 3); F('aFx', this.X, 2);
      g.setAttribute('aInk', new THREE.BufferAttribute(S, 3));
      if (skinned) { g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.SI, 4)); F('skinWeight', this.SW, 4); }
      g.setIndex(this.n > 65000 ? new THREE.Uint32BufferAttribute(this.I, 1) : new THREE.Uint16BufferAttribute(this.I, 1));
      return g;
    }
  }

  // geometry from triangles [[V3,V3,V3], ...] with normals smoothed only across edges softer than `ang`
  function facet(tris, ang, cols) {
    const P = [], N = [], Cc = [], fn = tris.map(t => _a.subVectors(t[1], t[0]).cross(_b.subVectors(t[2], t[0])).clone()), un = fn.map(n => n.clone().normalize()), map = new Map();
    const key = v => `${Math.round(v.x * 5000)},${Math.round(v.y * 5000)},${Math.round(v.z * 5000)}`, lim = cos(ang);
    tris.forEach((t, i) => t.forEach(v => { const k = key(v); (map.get(k) || map.set(k, []).get(k)).push(i); }));
    tris.forEach((t, i) => t.forEach(v => {
      _c.set(0, 0, 0); if (ang) { for (const j of map.get(key(v))) if (un[i].dot(un[j]) >= lim) _c.add(fn[j]); } else _c.copy(fn[i]);
      _c.normalize(); P.push(v.x, v.y, v.z); N.push(_c.x, _c.y, _c.z); if (cols) Cc.push(cols[i].r, cols[i].g, cols[i].b);
    }));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    if (cols) g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3));
    return THREE_weld(g);
  }
  // merge identical vertices (keeps the vertex count, and so the skinning cost, down)
  function THREE_weld(g) {
    const A = Object.values(g.attributes).map(a => [a.array, a.itemSize]), names = Object.keys(g.attributes), n = g.attributes.position.count, map = new Map(), out = A.map(() => []), I = [];
    let c = 0;
    for (let k = 0; k < n; k++) {
      let s = ''; for (const [a, z] of A) for (let i = 0; i < z; i++) s += Math.round(a[k * z + i] * 5000) + ',';
      let e = map.get(s); if (e == null) { e = c++; map.set(s, e); A.forEach(([a, z], j) => { for (let i = 0; i < z; i++) out[j].push(a[k * z + i]); }); }
      I.push(e);
    }
    const r = new THREE.BufferGeometry(); names.forEach((nm, j) => r.setAttribute(nm, new THREE.Float32BufferAttribute(out[j], A[j][1]))); r.setIndex(I); return r;
  }

  /* An armour plate on a surface F(a, t, out, off): four sides (polylines in (a, t) space, bottom/top along a, left/right along t),
     raised by `off` metres, with a drawn ink edge of constant width and a dark skirt down to the body.
     o: nu, nv, h(u, v) extra height, c, m, w, ang crease angle, ink width, both */
  function plate(B, F, s, off, o) {
    const hi = B.q > 0, nu = hi ? o.nu || 6 : Math.max(2, Math.round((o.nu || 6) * .5)), nv = hi ? o.nv || 5 : Math.max(2, Math.round((o.nv || 5) * .5));
    const samp = (pts, n) => { // n segments along the polyline, corners kept
      const m = pts.length - 1; if (n < m) { const r = []; for (let i = 0; i <= n; i++) { const f = i / n * m, k = Math.min(m - 1, Math.floor(f)); r.push([lerp(pts[k][0], pts[k + 1][0], f - k), lerp(pts[k][1], pts[k + 1][1], f - k)]); } return r; }
      const cnt = new Array(m).fill(1), len = i => Math.hypot(pts[i + 1][0] - pts[i][0], (pts[i + 1][1] - pts[i][1]) * 8);
      for (let r = n - m; r > 0; r--) { let b = 0; for (let i = 1; i < m; i++) if (len(i) / cnt[i] > len(b) / cnt[b]) b = i; cnt[b]++; }
      const r = [pts[0]]; for (let i = 0; i < m; i++) for (let k = 1; k <= cnt[i]; k++) r.push([lerp(pts[i][0], pts[i + 1][0], k / cnt[i]), lerp(pts[i][1], pts[i + 1][1], k / cnt[i])]); return r;
    };
    const bt = samp(s.b, nu), tp = samp(s.t, nu), lf = samp(s.l || [s.b[0], s.t[0]], nv), rt = samp(s.r || [s.b[s.b.length - 1], s.t[s.t.length - 1]], nv);
    const co = (i, j, k) => { const u = i / nu, v = j / nv; return (1 - v) * bt[i][k] + v * tp[i][k] + (1 - u) * lf[j][k] + u * rt[j][k] - ((1 - u) * (1 - v) * bt[0][k] + u * (1 - v) * bt[nu][k] + (1 - u) * v * tp[0][k] + u * v * tp[nu][k]); };
    const q = [0, 0, 0], pt = (a, t, e) => { F(a, t, q, e); return new V3(q[0], q[1], q[2]); };
    const H = (u, v) => off + (o.h ? o.h(u, v) : 0);
    const par = [], out = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const a = co(i, j, 0), t = co(i, j, 1); par.push([a, t]); out.push(pt(a, t, H(i / nu, j / nv))); }
    const id = (i, j) => j * (nu + 1) + i, ring = [];
    for (let i = 0; i < nu; i++) ring.push([i, 0]); for (let j = 0; j < nv; j++) ring.push([nu, j]); for (let i = nu; i > 0; i--) ring.push([i, nv]); for (let j = nv; j > 0; j--) ring.push([0, j]);
    const top = out.slice(), iw = o.ink != null ? o.ink : .0055;
    if (hi && iw) for (const [i, j] of ring) { // pull the pale top in from the edge
      const k = id(i, j), e = id(clamp(i, 1, nu - 1), clamp(j, 1, nv - 1)), corner = (i === 0 || i === nu) && (j === 0 || j === nv);
      const f = Math.min(.45, iw * (corner ? 1.5 : 1.1) * (i === 0 && o.li ? o.li : 1) / (out[k].distanceTo(out[e]) + 1e-6)), a = lerp(par[k][0], par[e][0], f), t = lerp(par[k][1], par[e][1], f);
      top[k] = pt(a, t, lerp(H(i / nu, j / nv), H(clamp(i, 1, nu - 1) / nu, clamp(j, 1, nv - 1) / nv), f));
    }
    const T = [], E = [], K2 = [], sk = o.sink != null ? o.sink : -.004;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = top[id(i, j)], b = top[id(i + 1, j)], c = top[id(i + 1, j + 1)], d = top[id(i, j + 1)];
      if ((i < nu / 2) === (j < nv / 2)) T.push([a, b, c], [a, c, d]); else T.push([a, b, d], [b, c, d]);
    }
    ring.forEach((r, k) => {
      const n = ring[(k + 1) % ring.length], a = id(...r), b = id(...n), lo = x => pt(par[x][0], par[x][1], sk), la = lo(a), lb = lo(b);
      if (hi && iw) E.push([out[a], out[b], top[b]], [out[a], top[b], top[a]]);
      if (!(o.li && r[0] === 0 && n[0] === 0)) K2.push([la, lb, out[b]], [la, out[b], out[a]]);
    });
    // face outward?
    const cI = id(nu >> 1, nv >> 1), up = pt(par[cI][0], par[cI][1], .05).sub(pt(par[cI][0], par[cI][1], 0));
    let d = 0; for (const t of T) d += _a.subVectors(t[1], t[0]).cross(_b.subVectors(t[2], t[0])).dot(up);
    if (d < 0) for (const L of [T, E, K2]) for (const t of L) { const x = t[1]; t[1] = t[2]; t[2] = x; }
    const put = o.single ? 'add' : 'both', good = L => L.filter(t => _a.subVectors(t[1], t[0]).cross(_b.subVectors(t[2], t[0])).lengthSq() > 1e-16);
    B[put](facet(good(T), o.ang || .6), o);
    if (E.length) B[put](facet(good(E), .3), Object.assign({}, o, { c: o.edge || C.ink, glow: 0, skin: 0 }));
    B[put](facet(good(K2), .3), Object.assign({}, o, { c: o.edge || C.skirt, glow: 0, skin: 0 }));
    if (o.inside) B[put](facet(good(T).map(t => [t[0], t[2], t[1]].map(p => p.clone().multiply(_c.set(o.shrink, 1, o.shrink)))), .6), Object.assign({}, o, { c: o.inside }));
  }
  // a drawn line lying on a surface; only in the detailed model
  function stroke(B, F, pts, wd, off, o) {
    if (!B.q) return;
    const q = [0, 0, 0], P = pts.map(p => { F(p[0], p[1], q, off); return new V3(q[0], q[1], q[2]); }), T = [], n = P.length;
    const L = P.map((p, i) => {
      const t = new V3().subVectors(P[Math.min(n - 1, i + 1)], P[Math.max(0, i - 1)]); F(pts[i][0], pts[i][1], q, off + .02); const up = new V3(q[0], q[1], q[2]).sub(p);
      const s = t.cross(up).normalize().multiplyScalar(wd * .5 * (i === 0 || i === n - 1 ? .25 : 1)); return [p.clone().add(s), p.clone().sub(s)];
    });
    for (let i = 0; i < n - 1; i++) T.push([L[i][0], L[i][1], L[i + 1][1]], [L[i][0], L[i + 1][1], L[i + 1][0]]);
    F(pts[0][0], pts[0][1], q, off + .05); const up = new V3(q[0], q[1], q[2]).sub(P[0]);
    if (_a.subVectors(T[0][1], T[0][0]).cross(_b.subVectors(T[0][2], T[0][0])).dot(up) < 0) for (const t of T) { const x = t[1]; t[1] = t[2]; t[2] = x; }
    B[o.single ? 'add' : 'both'](facet(T, .8), Object.assign({ c: C.ink }, o));
  }
  /* A solid from a side profile [(z, y)...], half-width w (number or (z, y) => number), bevelled; the bevel is the ink line.
     o.map(v) moves every finished point. */
  function slab(B, pts, w, o) {
    const n = pts.length, W = typeof w === 'function' ? w : () => w, bev = o.bev != null ? o.bev : .0045;
    let ar = 0; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; ar += a[0] * b[1] - b[0] * a[1]; }
    const P = ar > 0 ? pts : pts.slice().reverse();
    const ins = P.map((p, i) => { // mitred inset
      const a = P[(i + n - 1) % n], b = P[(i + 1) % n], e = (u, v) => { const x = v[0] - u[0], y = v[1] - u[1], l = Math.hypot(x, y) || 1; return [-y / l, x / l]; };
      const n1 = e(a, p), n2 = e(p, b), k = bev / Math.max(.35, 1 + n1[0] * n2[0] + n1[1] * n2[1]); return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
    });
    const f = o.map || (v => v), v3 = (p, x) => f(new V3(x, p[1], p[0]));
    const F = THREE.ShapeUtils.triangulateShape(P.map(p => new THREE.Vector2(p[0], p[1])), []), T = [], E = [];
    const cap = B.q > 0 && bev ? ins : P;
    for (const s of [1, -1]) {
      for (const t of F) { const V = t.map(i => v3(cap[i], s * W(P[i][0], P[i][1]))); T.push(s > 0 ? [V[0], V[2], V[1]] : [V[0], V[1], V[2]]); }
      if (cap === ins) for (let i = 0; i < n; i++) { const j = (i + 1) % n, wi = W(...P[i]), wj = W(...P[j]), a = v3(ins[i], s * wi), b = v3(ins[j], s * wj), c = v3(P[j], s * (wj - bev * .5)), d = v3(P[i], s * (wi - bev * .5)); s > 0 ? E.push([a, b, c], [a, c, d]) : E.push([a, c, b], [a, d, c]); }
    }
    const e = cap === ins ? bev * .5 : 0;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, wi = W(...P[i]) - e, wj = W(...P[j]) - e, a = v3(P[i], wi), b = v3(P[j], wj), c = v3(P[j], -wj), d = v3(P[i], -wi); T.push([a, b, c], [a, c, d]); }
    const mir = o.both ? 'both' : 'add';
    if (o.map || o.fix) { let vol = 0; for (const t of T) vol += t[0].dot(_a.crossVectors(t[1], t[2])); if (vol < 0) for (const L of [T, E]) for (const t of L) { const x = t[1]; t[1] = t[2]; t[2] = x; } }
    B[mir](facet(T, o.ang || .35), o);
    if (E.length) B[mir](facet(E, .3), Object.assign({}, o, { c: o.edge || C.ink, glow: 0, skin: 0 }));
  }
  // solid of revolution about +Z: profile [(z, r)...], n sides; the surface faces outward where z grows, +Z where r shrinks
  function turn(B, prof, n, o) {
    const T = [], k = B.q ? n : Math.max(6, Math.round(n * .6)), sy = o.sy || 1, tw = o.tw || 0;
    const pt = (p, i) => { const a = (i + tw) / k * TAU; return new V3(sin(a) * p[1], (o.y || 0) + cos(a) * p[1] * sy, p[0]); };
    for (let j = 0; j < prof.length - 1; j++) for (let i = 0; i < k; i++) {
      const a = pt(prof[j], i), b = pt(prof[j], i + 1), c = pt(prof[j + 1], i + 1), d = pt(prof[j + 1], i);
      if (prof[j][1] > 1e-5) T.push([a, c, b]); if (prof[j + 1][1] > 1e-5) T.push([a, d, c]);
    }
    if (o.x) for (const t of T) for (const v of t) v.x += o.x;   // every vertex object is unique here
    B.add(facet(T, o.ang != null ? o.ang : .7), o);
  }
  // bent tube through points with radii (fingers, handles)
  function tube(B, pts, rad, n, o) {
    const T = [], N = pts.length, up = o.up || new V3(0, 0, 1), rings = pts.map((p, i) => {
      const t = new V3().subVectors(pts[Math.min(N - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize(), s = new V3().crossVectors(t, up).normalize(), u = new V3().crossVectors(s, t), r = [];
      for (let k = 0; k < n; k++) { const a = (k + .5) / n * TAU; r.push(p.clone().addScaledVector(s, cos(a) * rad[i]).addScaledVector(u, sin(a) * rad[i])); } return r;
    });
    for (let i = 0; i < N - 1; i++) for (let k = 0; k < n; k++) { const l = (k + 1) % n; T.push([rings[i][k], rings[i][l], rings[i + 1][l]], [rings[i][k], rings[i + 1][l], rings[i + 1][k]]); }
    for (const e of [0, N - 1]) for (let k = 1; k < n - 1; k++) T.push(e ? [rings[e][0], rings[e][k], rings[e][k + 1]] : [rings[e][0], rings[e][k + 1], rings[e][k]]);
    let vol = 0; for (const t of T) vol += _a.subVectors(t[0], pts[0]).dot(_c.crossVectors(_b.subVectors(t[1], pts[0]), new V3().subVectors(t[2], pts[0]))); if (vol < 0) for (const t of T) { const x = t[1]; t[1] = t[2]; t[2] = x; }
    B[o.single ? 'add' : 'both'](facet(T, .9), o);
  }

  /* =================== texture =================== */
  let _tex = null;
  const YT0 = .9, YT1 = 1.665, tv = y => (y - YT0) / (YT1 - YT0), tu = th => th / TAU + .5;
  function atlas() {
    if (_tex) return _tex;
    const P = KIT.Painter(), ink = { c: C.ink };
    const both = (rg, s, pts, lw, smooth) => { for (const k of [1, -1]) { const q = P.poly(pts.map(p => [k > 0 ? p[0] : 1 - p[0], p[1]]), !lw, smooth); lw ? P.line(rg, s, lw, q) : P.fill(rg, s, q); } };
    const panel = (rg, c, pts, lw = 3, smooth) => { both(rg, { c }, pts, 0, smooth); both(rg, ink, pts.concat([pts[0]]), lw, false); };
    /* torso undersuit */
    const T = pts => pts.map(p => [tu(p[0]), tv(p[1])]);
    P.fill('torso', { c: C.suit });
    panel('torso', '#4b4169', T([[.62, 1.335], [1.05, 1.39], [1.35, 1.44], [1.5, 1.36], [1.3, 1.27], [.75, 1.25], [.6, 1.29]]));            // ribs
    panel('torso', C.suit2, T([[.6, 1.24], [.78, 1.235], [1.3, 1.255], [1.42, 1.19], [1.0, 1.12], [.5, 1.16]]));
    panel('torso', '#403a5a', T([[1.62, 1.44], [2.1, 1.47], [2.6, 1.36], [2.75, 1.3], [2.3, 1.24], [1.65, 1.3]]));                           // lats
    both('torso', ink, T([[2.75, 1.3], [2.82, 1.2], [2.4, 1.12], [1.5, 1.1]]), 3); both('torso', ink, T([[1.62, 1.3], [1.6, 1.12]]), 2.4);
    both('torso', ink, T([[1.6, 1.12], [.95, 1.09], [.52, 1.0], [.38, .93]]), 3.4);                                                            // pelvis brief
    both('torso', ink, T([[.4, 1.135], [.55, 1.08], [.75, 1.06]]), 2.4);
    P.line('torso', ink, 3, P.poly(T([[-PI + .01, 1.09], [-PI + .01, .9]]))); P.line('torso', ink, 3, P.poly(T([[PI - .01, 1.09], [PI - .01, .9]])));
    both('torso', ink, T([[2.0, .97], [2.5, .945], [3.0, .93]]), 3, true);
    /* limbs: v runs from the body outward */
    P.fill('arm', { c: C.suit });
    panel('arm', C.violet, [[.5, .38], [.585, .42], [.6, .6], [.545, .8], [.46, .66], [.45, .5]], 3);                                           // biceps
    P.fill('arm', { c: '#ffffff', a: .12 }, P.poly([[.5, .4], [.53, .42], [.52, .7], [.48, .64]], true));
    const tri = [[.93, .33], [1.02, .38], [1.02, .74], [.95, .84], [.86, .7], [.84, .48]]; P.fill('arm', { c: C.violet }, P.poly(tri, true)); P.line('arm', ink, 3, P.poly(tri, true));   // triceps (wraps the back seam)
    const tri2 = [[-.02, .37], [.07, .36], [.12, .5], [.09, .72], [.02, .84], [-.02, .8]]; P.fill('arm', { c: C.violet }, P.poly(tri2, true)); P.line('arm', ink, 3, P.poly(tri2, true));
    P.line('arm', ink, 2.4, P.poly([[.72, .4], [.74, .62], [.68, .85]], false, true)); P.line('arm', ink, 2.4, P.poly([[.28, .4], [.26, .62], [.32, .85]], false, true));
    P.fill('fore', { c: C.suit });
    P.fill('thigh', { c: C.suit });
    P.line('thigh', ink, 2.6, P.poly([[.40, .22], [.42, .5], [.47, .78]], false, true)); P.line('thigh', ink, 2.4, P.poly([[.27, .2], [.3, .5], [.38, .84]], false, true));
    P.line('thigh', ink, 2.4, P.poly([[.98, .3], [.95, .6], [.9, .86]], false, true)); P.line('thigh', ink, 2.4, P.poly([[.84, .3], [.86, .6], [.9, .86], [.98, .93]], false, true));
    P.fill('thigh', { c: C.suit2 }, P.poly([[.02, .72], [.1, .84], [.1, 1.1], [-.02, 1.1], [-.02, .74]], true)); P.fill('thigh', { c: C.suit2 }, P.poly([[.98, .72], [.9, .84], [.9, 1.1], [1.02, 1.1]], true));
    P.fill('shin', { c: C.suit2 });
    P.fill('foot', { c: C.armor }); // u: 0/1 = sole centre, .5 = top; v: heel → toe
    P.fill('foot', { c: C.armor2 }, P.rect(-.1, -.1, .235, 1.1)); P.fill('foot', { c: C.armor2 }, P.rect(.765, -.1, 1.1, 1.1));
    P.fill('foot', { c: '#3a3650' }, P.rect(-.1, -.1, .125, 1.1)); P.fill('foot', { c: '#3a3650' }, P.rect(.875, -.1, 1.1, 1.1));
    for (const u of [.235, .765, .125, .875]) P.line('foot', ink, 3, P.vl(u));
    P.line('foot', ink, 4, P.poly([[.235, .6], [.36, .6], [.5, .66], [.64, .6], [.765, .6]])); P.line('foot', ink, 3, P.poly([[.235, .2], [.3, .3], [.33, .6]])); P.line('foot', ink, 3, P.poly([[.765, .2], [.7, .3], [.67, .6]]));
    P.fill('foot', { c: C.armor2 }, P.poly([[.24, -.1], [.24, .19], [.3, .28], [.36, -.1]], true)); P.fill('foot', { c: C.armor2 }, P.poly([[.76, -.1], [.76, .19], [.7, .28], [.64, -.1]], true));
    /* neck: skin behind and at the sides, suit over the throat */
    P.fill('neck', { c: C.skinD }); const thr = [[.31, -.1], [.33, .5], [.4, 1.1], [.6, 1.1], [.67, .5], [.69, -.1]];
    P.fill('neck', { c: C.suit2 }, P.poly(thr, true)); P.line('neck', ink, 3, P.poly(thr));
    /* face, in head coordinates: a = angle from the front, y = cm */
    const hp = (a, y) => [tu(a), HV(y)], hpts = L => L.map(p => hp(...p));
    P.fill('head', { c: C.skin });
    const shade = (pts, a = .5, sm) => both('head', { c: C.skinD, a }, hpts(pts), 0, sm), line = (pts, w = 3, sm = true) => both('head', ink, hpts(pts), w, sm);
    shade([[.62, -1.2], [.78, -3.0], [.8, -6.5], [.62, -9.6], [.74, -10.6], [.98, -7], [.98, -3.4]], .75);                                       // cheek hollow
    shade([[.06, 3.0], [.2, 2.2], [.62, 3.3], [.86, 3.6], [.8, 1.8], [.62, .3], [.3, .2], [.1, 1.2]], .85);                                      // eye socket
    shade([[1.2, 13], [1.25, 6], [1.45, 5.2], [2.1, 7], [2.4, 13]], .22); shade([[0, -8.6], [.16, -8.4], [.12, -9.2], [0, -9.3]], .5);
    P.fill('head', { c: C.skinD, a: .8 }, P.rect(0, -.02, 1, HV(-12.1)));
    P.fill('head', { c: '#ffffff', a: .14 }, P.poly(hpts([[.12, 6], [.4, 6.4], [.55, 9.5], [.3, 10.5], [.1, 9]]), true)); P.fill('head', { c: '#ffffff', a: .14 }, P.poly(hpts([[-.12, 6], [-.4, 6.4], [-.55, 9.5], [-.3, 10.5], [-.1, 9]]), true));
    line([[.05, 1.9], [.17, 1.55], [.42, 2.55], [.8, 3.75]], 5.5); line([[.17, 3.5], [.22, 4.6], [.5, 6.4]], 2);     // brow, frown
    line([[.76, -.9], [.86, -2.6], [.84, -6.4], [.64, -9.4]], 3); line([[.24, .1], [.4, -1.1]], 1.8); line([[.2, -3.4], [.34, -5.4]], 1.6);                  // cheekbone, under-eye
    P.line('head', ink, 4, P.poly(hpts([[-.34, -7.2], [-.2, -6.55], [0, -6.35], [.2, -6.55], [.34, -7.2]]), false, true)); P.line('head', { c: C.ink, a: .8 }, 2, P.poly(hpts([[-.12, -8.1], [0, -7.95], [.12, -8.1]]), false, true));
    const t = new THREE.CanvasTexture(P.cvs.c); t.encoding = THREE.sRGBEncoding; t.anisotropy = Math.min(4, SB.renderer.capabilities.getMaxAnisotropy());
    return (_tex = t);
  }

  /* =================== the body =================== */
  const H0 = 1.98, Y0 = 1;   // standing height; the rig's origin is 1 m above the soles
  const J = {
    hips: [0, 1.02, 0], spine: [0, 1.15, -.01], chest: [0, 1.32, -.015], neck: [0, 1.645, -.03], head: [0, 1.715, -.015],
    shoulderL: [.25, 1.582, -.015], elbowL: [.292, 1.252, -.03], wristL: [.314, .975, -.008], hipL: [.1, .975, 0], kneeL: [.106, .55, .008], ankleL: [.108, .095, -.022],
  };
  for (const k in J) { const p = J[k]; J[k] = new V3(p[0], p[1] - Y0, p[2]); }
  for (const k of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle']) { J[k + 'R'] = J[k + 'L'].clone(); J[k + 'R'].x *= -1; }
  const HAND = new V3(-.025, -.09, 0), FOREX = .13;   // fist centre from the left wrist; projector position down the forearm

  // torso: [height, half-width, half-depth, z, squareness]
  const TOR = spline([[.9, .09, .08, 0, 2.2], [.93, .135, .1, -.004, 2.2], [.98, .168, .12, -.01, 2.3], [1.03, .175, .12, -.01, 2.3], [1.1, .16, .108, -.004, 2.4], [1.17, .146, .1, 0, 2.4], [1.25, .156, .106, .003, 2.4],
    [1.33, .18, .12, .006, 2.4], [1.41, .207, .132, .008, 2.5], [1.48, .222, .132, .004, 2.5], [1.54, .213, .12, -.006, 2.4], [1.585, .172, .102, -.016, 2.3], [1.625, .12, .086, -.024, 2.1], [1.665, .086, .078, -.027, 2]]);
  const TB = [[.5, 1.45, .5, .05, .011, 1, .1], [1.9, 1.42, .45, .09, .012, 1], [2.5, 1.5, .35, .06, .01, 1], [PI, 1.35, .1, .22, -.01, 0], [2.45, .99, .5, .055, .026, 1], [1.05, 1.1, .35, .05, .006, 1]];
  const LIFT = .04;   // the torso heights below are written for a slightly shorter chest
  const torsoF = (a, y, q, off = 0) => {
    const k = TOR(y), s = sin(a), c = cos(a), e = 2 / k[3]; let x = k[0] * spow(s, e), z = k[1] * spow(c, e);
    const nx = x / (k[0] * k[0]), nz = z / (k[1] * k[1]), l = Math.hypot(nx, nz) || 1, m = bumps(TB, a, y) + off;
    q[0] = x + nx / l * m; q[1] = y + LIFT * sstep(1.26, 1.52, y) - Y0; q[2] = z + nz / l * m + k[2];
  };
  const torsoW = p => {
    const y = p.y + Y0, a = sstep(1.07, 1.2, y), b = sstep(1.22, 1.42, y), n = sstep(1.64, 1.71, y) * .4, ax = abs(p.x), S = p.x > 0 ? 'L' : 'R';
    const sh = sstep(.13, .215, ax) * sstep(1.34, 1.54, y) * .45, hp = sstep(1.05, .92, y) * sstep(.01, .08, ax) * .7, k = 1 - sh - hp;
    return [['hips', (1 - a) * k], ['spine', a * (1 - b) * k], ['chest', a * b * (1 - n) * k], ['neck', a * b * n * k], ['shoulder' + S, sh], ['hip' + S, hp]];
  };
  // a limb loft: keys [t metres along, rx, rz, ox, oz]
  function limb(keys, bl, from, to) {
    const K = spline(keys), t0 = keys[0][0], t1 = keys[keys.length - 1][0], [m, L] = KIT.alignY(from, to);
    const F = (a, t, q, off = 0) => { const k = K(t), s = sin(a), c = cos(a), x = k[0] * s, z = k[1] * c, nx = x / (k[0] * k[0]), nz = z / (k[1] * k[1]), l = Math.hypot(nx, nz) || 1, e = bumps(bl, a, t) + off; q[0] = x + nx / l * e + (k[2] || 0); q[1] = -t; q[2] = z + nz / l * e + (k[3] || 0); };
    const dir = new V3().subVectors(to, from).normalize();
    return { F, t0, t1, L, m, along: p => _c.subVectors(p, from).dot(dir) };
  }
  const UA = limb([[-.055, .03, .03], [-.035, .06, .06], [0, .08, .08], [.06, .08, .08], [.13, .067, .073], [.2, .061, .069], [.28, .051, .054], [.335, .046, .047], [.37, .043, .044]], [[0, .17, .7, .06, .009, 0], [PI, .14, .7, .07, .01, 0]], J.shoulderL, J.elbowL);
  const FA = limb([[-.03, .041, .042], [0, .048, .049], [.05, .057, .054], [.1, .054, .052], [.17, .043, .042], [.23, .031, .034], [.275, .029, .033]], [[1.2, .06, .6, .04, .006, 0]], J.elbowL, J.wristL);
  const TH = limb([[-.1, .06, .07], [-.06, .085, .1], [0, .101, .112, -.002, -.006], [.07, .106, .113, 0, -.004], [.16, .1, .105, 0, .002], [.27, .083, .084, 0, .004], [.36, .066, .069], [.425, .06, .062], [.46, .057, .06]], [[.2, .22, .7, .09, .01, 0], [-1.2, .33, .5, .05, .007, 0], [PI, .22, .6, .1, .006, 0]], J.hipL, J.kneeL);
  const SH = limb([[-.045, .053, .056], [0, .058, .06], [.07, .063, .068, 0, -.008], [.14, .064, .073, 0, -.014], [.22, .057, .064, 0, -.012], [.31, .047, .051, 0, -.004], [.4, .042, .046, 0, 0], [.46, .042, .048, 0, 0]], [[2.4, .13, .5, .06, .006, 0], [-2.4, .15, .5, .06, .008, 0]], J.kneeL, J.ankleL);
  const wArm = p => { const t = UA.along(p), c = sstep(.04, -.06, t) * .3, k = sstep(-.035, .035, t - UA.L); return [['chest', c], ['shoulderL', (1 - c) * (1 - k)], ['elbowL', (1 - c) * k]]; };
  const wFore = p => { const t = FA.along(p), k = sstep(-.03, .03, t), w = sstep(-.02, .015, t - FA.L); return [['shoulderL', 1 - k], ['elbowL', k * (1 - w)], ['wristL', k * w]]; };
  const wThigh = p => { const t = TH.along(p), c = sstep(.05, -.08, t) * .55, k = sstep(-.045, .045, t - TH.L); return [['hips', c], ['hipL', (1 - c) * (1 - k)], ['kneeL', (1 - c) * k]]; };
  const wShin = p => { const t = SH.along(p), k = sstep(-.035, .03, t), a = sstep(-.03, .02, t - SH.L); return [['hipL', 1 - k], ['kneeL', k * (1 - a)], ['ankleL', k * a]]; };

  /* head, in cm around its centre: [y, half-width, front z, back z, squareness of the front] */
  const HC = new V3(0, 1.847 - Y0, .012), HM = MAT(HC.x, HC.y, HC.z, 0, 0, 0, .01, .01, .01), HY = 13.2;
  const HK = spline([[-13.2, 1.9, 8.3, 4.6, 2.6], [-12.4, 3.7, 9.4, 2.4, 2.9], [-10.5, 4.75, 9.7, -.6, 2.8], [-8, 5.6, 9.2, -3.8, 2.6], [-5, 6.4, 9.0, -6.6, 2.5], [-2, 7.05, 8.7, -8.2, 2.4], [1, 7.3, 8.7, -9, 2.5], [3.6, 7.5, 9.7, -9.9, 2.7], [6, 7.45, 9.2, -10.5, 2.5],
    [8.5, 7.1, 8.1, -10.2, 2.4], [10.6, 6.1, 6.2, -9.0, 2.3], [12.2, 4.4, 3.4, -6.6, 2.2], [13.2, .4, -.8, -2.2, 2]]);
  const HV = y => clamp((y + HY) / (2 * HY), 0, 1);
  const headF = (a, y, q, off = 0) => {
    const k = HK(y), s = sin(a), c = cos(a), e = 2 / k[3], zm = lerp(k[1], k[2], .56), fr = Math.max(0, c);
    let x = k[0] * spow(s, e), z = zm + (c > 0 ? (k[1] - zm) * spow(c, e) : (zm - k[2]) * spow(c, .95));
    z += .55 * (ga(a, .42, .34) + ga(a, -.42, .34)) * g1(y, 3.2 + abs(a) * 1.1, .85);                      // brow ridge
    z -= 1.15 * (ga(a, .4, .24) + ga(a, -.4, .24)) * g1(y, 1.1, 1.25);                                      // sockets
    const ch = g1(y, -1.6, 1.3) * (ga(a, .84, .28) + ga(a, -.84, .28)); z += .55 * ch; x += .35 * ch * Math.sign(s);   // cheekbones
    const ho = g1(y, -5.4, 2) * (ga(a, .95, .3) + ga(a, -.95, .3)); z -= .5 * ho; x -= .55 * ho * Math.sign(s);          // hollow cheeks
    z += .35 * g1(y, -6.8, 1.6) * fr * fr * fr; z -= .35 * g1(y, -8.3, .6) * ga(a, 0, .35); z += .5 * g1(y, -11.2, 1.3) * ga(a, 0, .34);      // muzzle, chin
    if (off) { const l = Math.hypot(s, c) || 1; x += s / l * off * 100; z += c / l * off * 100; }
    q[0] = x; q[1] = y; q[2] = z;
  };

  function buildBody(B, kind) {
    const hi = B.q > 0, D = (a, b) => hi ? a : b, heavy = kind === 'cannon' || kind === 'rocket';
    const loft = (L, nu, nv, rg, w) => B.both(surf(nu, nv, (u, v, q) => L.F((u - .5) * TAU, lerp(L.t0, L.t1, v), q)), { m: L.m, rg, w });
    /* undersuit */
    B.add(surf(D(22, 14), D(16, 11), (u, v, q) => torsoF((u - .5) * TAU, lerp(YT0, YT1, v), q)), { rg: 'torso', w: torsoW });
    loft(UA, D(12, 7), D(10, 6), 'arm', wArm); loft(FA, D(8, 6), D(6, 4), 'fore', wFore);
    loft(TH, D(13, 8), D(10, 6), 'thigh', wThigh); loft(SH, D(9, 6), D(7, 5), 'shin', wShin);
    B.add(surf(D(12, 8), D(4, 3), (u, v, q) => { const a = (u - .5) * TAU, r = lerp(.074, .062, sstep(0, .6, v)); q[0] = sin(a) * r; q[1] = lerp(1.62, 1.8, v) - Y0; q[2] = cos(a) * r * lerp(1, .9, v) - .024 + .014 * v; }), { rg: 'neck', skin: 1, w: p => { const y = p.y + Y0, a = sstep(1.61, 1.68, y), b = sstep(1.7, 1.77, y); return [['chest', 1 - a], ['neck', a * (1 - b)], ['head', a * b]]; } });

    /* head */
    const um = u => { const s = 2 * u - 1; return .5 + .5 * (.45 * s + .55 * s * s * s); };
    B.add(surf(D(24, 12), D(21, 12), (u, v, q) => headF((u - .5) * TAU, lerp(-HY, HY, v), q), { um }), { m: HM, rg: 'head', skin: 1, w: 'head' });
    { // nose: a faceted wedge
      const q = [0, 0, 0], fz = y => { headF(0, y, q); return q[2]; }, v = (x, y, z) => new V3(x, y, fz(y) + z);
      const a = v(0, 3, .1), t = v(0, -3.7, 2.1), b = v(0, -4.9, .3), L = s => [v(.75 * s, 2.4, -.5), v(.75 * s, -1.2, .5), v(1.55 * s, -4.2, -.1)], T = [];
      for (const s of [1, -1]) { const [p, m, w] = L(s), R = v(0, -.8, 1.25), f = (x, y, z) => T.push([x, y, z]); f(a, p, R); f(p, m, R); f(R, m, t); f(m, w, t); f(t, w, b); const o = v(1.5 * s, -1, -1.2); f(p, o, m); f(m, o, w); }
      for (const t of T) { const o = t[0].clone().add(t[1]).add(t[2]).multiplyScalar(1 / 3); o.x -= Math.sign(o.x) * .2; o.z -= fz(o.y) - 2.5; o.y = 0; if (_a.subVectors(t[1], t[0]).cross(_b.subVectors(t[2], t[0])).dot(o) < 0) { const x = t[1]; t[1] = t[2]; t[2] = x; } }
      B.add(facet(T, .25), { m: HM, c: C.skin, skin: 1, w: 'head' });
      if (hi) for (const s of [1, -1]) stroke(B, (x, y, p, off) => { p[0] = x; p[1] = y; p[2] = fz(y) + .75 + off * 100; }, [[.2 * s, -4.95], [.95 * s, -4.75], [1.75 * s, -4.1], [1.5 * s, -3.2]], .35, 0, { m: HM, w: 'head', single: true });
    }
    // eyes: glowing almonds under the brow
    plate(B, headF, { b: [[.19, .7], [.33, .25], [.52, .75], [.68, 2.05]], t: [[.19, .85], [.33, 1.45], [.52, 2.05], [.68, 2.15]] }, .0035, { m: HM, nu: 6, nv: 2, glow: 1, ink: .3, w: 'head', c: C.hot, sink: 0 });
    if (hi) plate(B, headF, { b: [[.36, .75], [.43, .62], [.5, .95]], t: [[.35, 1.35], [.42, 1.6], [.5, 1.6]] }, .0042, { m: HM, nu: 2, nv: 2, glow: 1, ink: 0, w: 'head', c: '#9a4be0', edge: '#9a4be0', sink: .003 });
    // ears: long fins growing out of the jaw hinge and temple, swept back and up
    {
      const E = [[4.2, 2.6], [.5, 4.6], [-4, 6.4], [-8.6, 8.2], [-12.4, 9.8], [-12.5, 6.4], [-11, 2.8], [-8.2, -.6], [-4.8, -3.1], [-.8, -4.5], [3.6, -4.6]];
      const out = z => 5.3 + (4 - z) * .33;
      slab(B, E, (z) => lerp(1.0, .3, clamp((3.4 - z) / 17, 0, 1)), { m: HM, both: true, bev: .4, c: C.skin, skin: 1, w: 'head', ang: .3, map: v => { v.x += out(v.z) - .5 * g1(v.y - (2 - v.z * .35), 0, 3); return v; } });
      slab(B, [[-6.4, 1.2], [-9.6, 5], [-11.7, 8.2], [-11.6, 6.4], [-10.3, 3.2], [-7.9, .3], [-4.9, -2], [-2.2, -3.3]], .1, { m: HM, both: true, bev: 0, c: C.skinD, skin: 1, w: 'head', map: v => { v.x += out(v.z) + 1.02 - (3.4 - v.z) * .036; return v; } });
    }

    /* torso armour. Angles are from the front (0) round the left side (90°) to the back (180°); heights in metres */
    const A = { w: torsoW, c: C.armor }, k = heavy ? 1.35 : 1;
    plate(B, torsoF, { b: [[0, 1.432], [.38, 1.4], [.9, 1.41], [1.28, 1.45]], t: [[0, 1.555], [.42, 1.598], [.8, 1.626], [1.4, 1.622]], r: [[1.28, 1.45], [1.42, 1.52], [1.4, 1.622]] }, .016 * k, { ...A, nu: 8, nv: 5, li: .3, ang: .42, h: (u, v) => .007 * k * sstep(0, .3, v) * sstep(1, .3, v) * sstep(0, .25, u) });
    plate(B, torsoF, { b: [[0, 1.362], [.34, 1.358], [.5, 1.33], [.72, 1.338], [1.12, 1.395]], t: [[0, 1.425], [.38, 1.393], [.9, 1.403], [1.14, 1.42]] }, .012 * k, { ...A, nu: 7, nv: 2, li: .3 });
    const ab = (y0, y1, a0, a1, c, off) => plate(B, torsoF, { b: [[-a0, y0], [-a0 * .6, y0 - .008], [a0 * .6, y0 - .008], [a0, y0]], t: [[-a1, y1], [a1, y1]], l: [[-a0, y0], [-a1 - .03, lerp(y0, y1, .5)], [-a1, y1]], r: [[a0, y0], [a1 + .03, lerp(y0, y1, .5)], [a1, y1]] }, off, { w: torsoW, c, nu: 6, nv: 2, single: true });
    ab(1.312, 1.352, .4, .36, C.lilac, .009); ab(1.25, 1.302, .37, .4, C.violet, .008); ab(1.152, 1.24, .24, .35, C.violet, .007);
    // back: one shield-shaped plate, then two lumbar plates
    plate(B, torsoF, { b: [[PI, 1.362], [2.78, 1.372], [2.62, 1.41], [2.2, 1.455], [1.78, 1.5]], t: [[PI, 1.632], [2.6, 1.632], [2.05, 1.615], [1.7, 1.598]] }, .013 * k, { ...A, nu: 7, nv: 4, li: .3, h: (u, v) => .008 * k * g1(u, .45, .3) * g1(v, .55, .3) });
    stroke(B, torsoF, [[2.9, 1.585], [2.55, 1.575], [2.35, 1.54], [2.45, 1.49], [2.75, 1.455]], .005, .0225 * k + .001, { w: torsoW });
    plate(B, torsoF, { b: [[PI - .3, 1.268], [PI, 1.252], [PI + .3, 1.268]], t: [[PI - .42, 1.36], [PI, 1.35], [PI + .42, 1.36]] }, .008, { w: torsoW, c: C.violet, nu: 4, nv: 2, single: true });
    plate(B, torsoF, { b: [[PI - .08, 1.15], [PI + .08, 1.15]], t: [[PI - .3, 1.258], [PI, 1.242], [PI + .3, 1.258]] }, .007, { w: torsoW, c: C.violet, nu: 4, nv: 3, single: true });
    // collar: stands up behind the jaw, open at the throat
    const colF = (a, t, q, off) => { const r = .1 + off + t * .12 + .012 * abs(sin(a)); q[0] = sin(a) * r * 1.02; q[1] = 1.635 + t - Y0; q[2] = cos(a) * r * .95; };
    plate(B, colF, { b: [[.42, -.026], [1.1, -.008], [PI, -.005]], t: [[.72, .058], [1.25, .088], [2.2, .092], [PI, .078]] }, .006, { ...A, nu: 7, nv: 2, li: 1, inside: C.armor2, shrink: .93, sink: -.002, m: MAT(0, 0, -.026), w: p => [['chest', .75], ['neck', .25]] });

    /* arms */
    const PF = (g) => (a, f, q, off) => { const r = 1 + (off + g) / .09, lo = f > PI / 2; q[0] = .095 * r * sin(f) * sin(a) + .006; q[1] = (lo ? .15 : .096) * r * cos(f) + .004; q[2] = .102 * r * sin(f) * cos(a); };
    const PM = MAT(J.shoulderL.x, J.shoulderL.y, J.shoulderL.z, 0, 0, .06), pw = p => { const c = sstep(.19, .1, p.x) * .5; return [['chest', c], ['shoulderL', 1 - c]]; };
    const pad = (g, f0, f1, tip, c, off) => plate(B, PF(g), { b: [[-.72, f1 - .12], [.15, f1 + .02], [.95, tip], [PI / 2 + .35, tip - .06], [PI - .1, f1 + .02], [PI + .72, f1 - .1]], t: [[-.9, f0 + .18], [.5, f0], [PI - .5, f0], [PI + .9, f0 + .18]] }, off, { m: PM, w: pw, c, nu: 8, nv: 5, ang: .42, sink: -.012, h: (u, v) => .006 * g1(v, .5, .25) - .004 * g1(v, 0, .2) });
    pad(0, .16, 1.84, 2.36, C.armor, .008);
    if (heavy) pad(.013, .24, 1.2, 1.42, C.armor2, .008);
    else stroke(B, PF(0), [[.3, .55], [.55, 1.15], [.9, 1.6], [1.5, 1.82]], .004, .0165, { m: PM, w: pw });
    const el = 'elbowL', FW = { m: FA.m, w: el };
    plate(B, FA.F, { b: [[-PI / 2 + .02, .245], [0, .24], [PI / 2, .25], [PI, .24], [3 * PI / 2 - .02, .245]], t: [[-PI / 2 + .02, .07], [-.5, .06], [.4, .035], [1.75, -.018], [2.6, .035], [3.6, .06], [3 * PI / 2 - .02, .07]] }, .0125 * k, { ...FW, c: C.armor, nu: 10, nv: 4, ang: .45, h: (u, v) => -.004 * g1(v, 0, .15) + .004 * g1(v, .8, .25) });
    stroke(B, FA.F, [[.95, .03], [1.05, .11], [1.5, .17], [1.4, .235]], .004, .0175 * k, FW); stroke(B, FA.F, [[2.45, .05], [2.3, .13]], .004, .0175 * k, FW);
    plate(B, FA.F, { b: [[PI - .6, .035], [PI, .05], [PI + .6, .035]], t: [[PI - .5, -.03], [PI + .5, -.03]] }, .011, { m: FA.m, w: p => [['elbowL', .7], ['shoulderL', .3]], c: C.plum, nu: 4, nv: 3 });
    if (heavy) plate(B, FA.F, { b: [[.7, .2], [PI / 2, .215], [PI - .7, .2]], t: [[.8, .06], [PI / 2, .03], [PI - .8, .06]] }, .026, { ...FW, c: C.armor2, nu: 4, nv: 3 });

    /* hands: a loose fist, closed enough to hold a grip lying along the hand's z axis */
    {
      const HW = MAT(J.wristL.x, J.wristL.y, J.wristL.z), o = { m: HW, w: 'wristL', c: C.glove }, v = (x, y, z) => new V3(x, y, z);
      B.both(surf(D(8, 6), D(4, 2), (u, s, q) => { const a = (u - .5) * TAU, y = lerp(.012, -.094, s), w = lerp(.029, .043, sstep(0, .45, s)) * (s > .95 ? .9 : 1), t = lerp(.024, .017, s); q[0] = t * spow(sin(a), .65) - .001; q[1] = y; q[2] = w * spow(cos(a), .65); }), o);
      for (let f = 0; f < 4; f++) {
        const z = .031 - f * .0208, r = [.0112, .0118, .0112, .0098][f], s = [1, 1.06, 1, .86][f], x0 = .003, y0 = -.088;
        tube(B, [v(x0, y0 + .006, z), v(x0 - .012 * s, y0 - .033 * s, z), v(x0 - .047 * s, y0 - .024 * s, z), v(x0 - .05 * s, y0 + .008, z * .96)], [r, r, r * .94, r * .8], D(5, 4), o);
      }
      tube(B, [v(-.004, -.022, .034), v(-.026, -.048, .049), v(-.047, -.078, .045), v(-.05, -.1, .034)], [.0135, .0135, .012, .0095], D(5, 4), o);
      slab(B, [[.03, -.004], [.038, -.045], [.034, -.09], [0, -.1], [-.034, -.09], [-.036, -.045], [-.028, -.004]], .006, { ...o, both: true, c: C.armor, map: p => { p.x += .021; return p; } });
    }

    /* legs */
    const TW = { m: TH.m, w: p => { const t = TH.along(p), h = sstep(.06, -.03, t) * .45; return [['hips', h], ['hipL', 1 - h]]; } };
    plate(B, TH.F, { b: [[.55, .345], [.78, .39], [1.2, .345]], t: [[.6, .0], [1.0, -.035], [1.75, -.03]], l: [[.55, .345], [.3, .2], [.35, .08], [.6, .0]], r: [[1.2, .345], [1.7, .2], [1.9, .08], [1.75, -.03]] }, .012 * k, { ...TW, c: C.armor, nu: 4, nv: 5, ang: .4 });
    stroke(B, TH.F, [[1.35, -.01], [1.3, .12], [1.1, .24], [.85, .33]], .004, .0125 * k + .001, TW);
    const SW = { m: SH.m, w: 'kneeL' }, KW = { m: SH.m, w: p => [['kneeL', .65], ['hipL', .35]] };   // kneecaps ride half-way through the bend
    plate(B, SH.F, { b: [[-.38, .06], [0, .088], [.38, .06]], t: [[-.42, -.052], [0, -.072], [.42, -.052]], l: [[-.38, .06], [-.72, -.0], [-.42, -.052]], r: [[.38, .06], [.72, .0], [.42, -.052]] }, .02, { ...KW, c: C.plum, nu: 4, nv: 4, ang: .3, sink: -.01, h: (u, v) => .008 * g1(v, .5, .35) });
    plate(B, SH.F, { b: [[-.27, -.005], [0, .012], [.27, -.005]], t: [[-.28, -.045], [0, -.055], [.28, -.045]] }, .031, { ...KW, c: C.violet, nu: 2, nv: 2, sink: .015 });
    plate(B, SH.F, { b: [[-.8, .425], [0, .4], [.8, .425]], t: [[-1.0, .085], [-.72, .045], [-.4, .085], [0, .105], [.4, .085], [.72, .045], [1.0, .085]] }, .013 * k, { ...SW, c: C.armor, nu: 8, nv: 4, ang: .4, h: (u, v) => .008 * g1(u, .5, .22) });
    for (const s of [1, -1]) plate(B, SH.F, { b: [[s * .85, .31], [s * 1.35, .27]], t: [[s * 1.06, .08], [s * 1.5, .055], [s * 1.95, .09]], r: [[s * 1.35, .27], [s * 1.9, .19], [s * 1.95, .09]] }, .009, { ...SW, c: C.lilac, nu: 4, nv: 4 });
    plate(B, SH.F, { b: [[PI - 1.1, .41], [PI, .425], [PI + 1.1, .41]], t: [[PI - .95, .075], [PI, .062], [PI + .95, .075]], l: [[PI - 1.1, .41], [PI - 1.2, .28], [PI - 1.1, .19], [PI - .95, .075]], r: [[PI + 1.1, .41], [PI + 1.2, .28], [PI + 1.1, .19], [PI + .95, .075]] }, .009, { ...SW, c: C.armor2, nu: 6, nv: 4, ang: .4 });
    stroke(B, SH.F, [[PI - .8, .2], [PI - .3, .245], [PI + .3, .245], [PI + .8, .2]], .004, .0105, SW);
    /* boots */
    const FK = spline([[0, .041, .108, 0], [.1, .046, .118, 0], [.28, .048, .124, 0], [.42, .049, .106, 0], [.58, .053, .076, .002], [.76, .055, .06, .004], [.92, .048, .05, .002], [1, .036, .036, 0]]);   // half-width, top height, x
    const MF = MAT(J.ankleL.x, -Y0, J.ankleL.z, 0, .12, 0), wf = p => { const t = sstep(.13, .08, p.y + Y0); return [['kneeL', 1 - t], ['ankleL', t]]; };
    const nf = D(10, 7);
    B.both(surf(D(12, 8), nf, (u, v, q) => {
      const a = (u - .5) * TAU, k = FK(v), c = cos(a), end = v < .001 || v > .999 ? 0 : 1, e = end * lerp(.86, 1, sstep(0, .06, v) * sstep(1, .93, v));
      q[0] = spow(sin(a), .55) * k[0] * e * (c > 0 ? 1 - .22 * c : 1) + k[2]; q[1] = clamp(k[1] * (end ? .5 : .12) + k[1] * .52 * spow(c, c < 0 ? .3 : .75) * end, 0, 1); q[2] = -.086 + v * .3;
    }, { vm: x => x < .001 ? 0 : x > .999 ? 1 : .004 + (x * nf - 1) / (nf - 2) * .992 }), { m: MF, rg: 'foot', w: wf });
    // boot cuff
    const cuF = (a, t, q, off) => { const r = .053 + off - t * .1; q[0] = sin(a) * r; q[1] = t; q[2] = cos(a) * r * 1.12 - .001; };
    plate(B, cuF, { b: [[-PI, -.01], [-PI / 2, -.02], [0, -.025], [PI / 2, -.02], [PI, -.01]], t: [[-PI, .045], [-PI / 2, .028], [0, .05], [PI / 2, .028], [PI, .045]] }, .006, { m: MAT(J.ankleL.x, J.ankleL.y, J.ankleL.z), w: p => [['kneeL', .5], ['ankleL', .5]], c: C.armor, nu: 8, nv: 2 });
  }

  /* =================== weapons (weapon space: grip at the origin, +Z forward, +Y up) =================== */
  const box = (z0, y0, z1, y1) => [[z0, y0], [z1, y0], [z1, y1], [z0, y1]];
  const grip = (B, o, c, top = .07) => { slab(B, [[-.028, top], [.03, top], [.02, -.02], [.008, -.075], [-.012, -.088], [-.05, -.078], [-.038, -.03]], .0165, { ...o, c }); slab(B, [[-.036, -.05], [.014, -.05], [.006, -.09], [-.05, -.088]], .02, { ...o, c: C.armor2 }); };
  const guard = (B, o, y) => tube(B, [new V3(0, y, .03), new V3(0, y - .048, .042), new V3(0, y - .052, .085), new V3(0, y - .004, .108)], [.005, .005, .005, .005], 4, { ...o, c: C.gun, single: true, up: new V3(1, 0, 0) });
  // glowing barrel end: dark throat, bright lens; z = front of the rim, r = opening
  const lens = (B, o, y, z, r, deep, s = 1) => {
    turn(B, s > 0 ? [[z, r], [z - deep, r * .86]] : [[z + deep, r * .86], [z, r]], 14, { ...o, y, c: C.ink });
    turn(B, s > 0 ? [[z - deep, r * .92], [z - deep * .8, r * .7], [z - deep * .8, 0]] : [[z + deep * .8, 0], [z + deep * .8, r * .7], [z + deep, r * .92]], 14, { ...o, y, c: C.glow, glow: 1 });
    turn(B, s > 0 ? [[z - deep * .8 + .002, r * .5], [z - deep * .7, 0]] : [[z + deep * .7, 0], [z + deep * .8 - .002, r * .5]], 12, { ...o, y, c: C.hot, glow: 1 });
  };
  const WEAPONS = {
    rifle: {
      muzzle: [0, .118, .7], grip2: [0, .055, .3], bones: 'weapon',
      build(B, o) {
        slab(B, [[-.2, .165], [.3, .168], [.4, .13], [.3, .078], [-.02, .062], [-.18, .1]], .023, { ...o, c: C.gun });
        slab(B, [[-.37, -.012], [-.29, .15], [-.235, .19], [-.05, .182], [-.035, .15], [-.175, .108], [-.235, -.01], [-.3, -.036]], z => lerp(.018, .031, sstep(-.36, -.16, z)), { ...o, c: C.armor });
        slab(B, [[-.325, .03], [-.268, .135], [-.232, .15], [-.272, .03]], .031, { ...o, c: C.violet });
        slab(B, [[-.2, .186], [-.18, .207], [.03, .2], [.05, .17]], .012, { ...o, c: C.gun2 });
        slab(B, [[.0, .155], [.06, .192], [.17, .222], [.27, .214], [.46, .176], [.7, .121], [.45, .128], [.34, .15], [.14, .152]], z => lerp(.034, .003, Math.pow(sstep(.25, .72, z), .8)), { ...o, c: C.armor });
        slab(B, [[.15, .118], [.22, .14], [.45, .122], [.7, .117], [.46, .088], [.375, .076], [.37, .0], [.335, -.036], [.312, -.02], [.306, .04], [.25, .074], [.18, .08]], z => lerp(.031, .003, Math.pow(sstep(.3, .72, z), .8)), { ...o, c: C.armor2 });
        slab(B, [[.08, .2], [.1, .238], [.21, .24], [.24, .216]], .013, { ...o, c: C.plum }); slab(B, box(.2, .222, .222, .234), .015, { ...o, c: C.glow, glow: 1, bev: 0 });
        slab(B, [[.02, .112], [.03, .127], [.13, .13], [.12, .114]], .0255, { ...o, c: C.glow, glow: 1, bev: 0 }); slab(B, box(-.13, .125, -.03, .135), .0245, { ...o, c: C.violet, bev: 0 });
        slab(B, [[.36, .163], [.4, .178], [.52, .151], [.5, .142]], z => lerp(.032, .017, sstep(.35, .52, z)), { ...o, c: C.glow, glow: 1, bev: 0 });
        guard(B, o, .075); grip(B, o, C.armor2);
      },
    },
    blaster: {
      muzzle: [0, .1, .3], grip2: null, bones: 'weapon',
      build(B, o) {
        slab(B, [[-.06, .13], [.2, .122], [.2, .072], [.02, .058], [-.05, .07]], .021, { ...o, c: C.gun });
        turn(B, [[.12, 0], [.12, .031], [.24, .031]], 10, { ...o, y: .1, c: C.gun2 });
        turn(B, [[.235, .02], [.235, .037], [.25, .041], [.283, .041], [.293, .036], [.293, .024]], 10, { ...o, y: .1, c: C.gun2, ang: .3 });
        lens(B, o, .1, .292, .025, .016);
        slab(B, [[-.085, .118], [-.105, .146], [-.03, .166], [.03, .162], [.2, .14], [.235, .128], [.23, .11], [.05, .122], [-.03, .104]], z => lerp(.027, .02, sstep(0, .22, z)), { ...o, c: C.armor });
        slab(B, [[-.03, .16], [-.01, .182], [.07, .176], [.1, .15]], .011, { ...o, c: C.gun2 });
        slab(B, [[.07, .06], [.22, .072], [.225, .088], [.08, .09]], .024, { ...o, c: C.armor2 });
        slab(B, [[.03, .102], [.04, .117], [.12, .116], [.11, .103]], .0235, { ...o, c: C.glow, glow: 1, bev: 0 });
        slab(B, [[-.085, .118], [-.03, .11], [-.028, .05], [-.05, -.05], [-.066, -.04], [-.05, .03], [-.07, .08]], .018, { ...o, c: C.armor });
        guard(B, o, .062); grip(B, o, C.gun2, .062);
      },
    },
    rocket: {
      muzzle: [0, .165, .64], grip2: [0, .06, .34], bones: 'weapon',
      build(B, o) {
        const y = .165;
        turn(B, [[-.5, .062], [-.5, .078], [-.44, .084], [-.43, .072], [.5, .072]], 14, { ...o, y, c: C.gun, ang: .4 });
        turn(B, [[.5, .072], [.5, .1], [.6, .1], [.625, .09], [.625, .068]], 14, { ...o, y, c: C.gun2, ang: .4 });
        turn(B, [[.618, .071], [.632, .078], [.632, .062]], 14, { ...o, y, c: C.violet, ang: .3 }); lens(B, o, y, .63, .064, .03);
        lens(B, o, y, -.503, .062, .05, -1); turn(B, [[-.47, .0845], [-.45, .0855]], 14, { ...o, y, c: C.glow, glow: 1 });
        // forward collar: two half shells
        for (const s of [1, -1]) slab(B, [[.27, .03 * s], [.3, .1 * s], [.46, .108 * s], [.505, .085 * s], [.505, .03 * s]], z => .088, { ...o, c: s > 0 ? C.armor : C.armor2, fix: 1, map: v => { const f = 1 - .42 * sstep(.03, .108, abs(v.y)); v.x *= f; v.y += y; return v; } });
        slab(B, box(.35, .262, .45, .276), .03, { ...o, c: C.gun });
        // big rear cowl with the diagonal cheek
        slab(B, [[-.33, .16], [-.27, .262], [-.2, .285], [.06, .282], [.14, .25], [.15, .2], [.09, .19], [.02, .1], [-.05, .075], [-.12, .06], [-.16, .1], [-.27, .13]], (z, yy) => yy > .24 ? .062 : .096, { ...o, c: C.armor });
        slab(B, [[.02, .1], [.09, .19], [.16, .19], [.1, .06], [-.02, .045], [-.1, .06]], .09, { ...o, c: C.armor2 });
        slab(B, [[-.09, .17], [-.07, .2], [.06, .205], [.04, .178]], .0975, { ...o, c: C.glow, glow: 1, bev: 0 });
        slab(B, [[-.42, .09], [-.4, .04], [-.24, .035], [-.2, .09]], .04, { ...o, c: C.gun2 });   // shoulder rest
        slab(B, [[.17, .1], [.33, .1], [.3, .055], [.2, .055]], .03, { ...o, c: C.gun2 });
        slab(B, [[-.05, .1], [.12, .1], [.12, .06], [-.05, .06]], .03, { ...o, c: C.gun });
        guard(B, o, .068); grip(B, o, C.gun2, .075);
        slab(B, [[.31, .06], [.35, .06], [.365, -.05], [.32, -.05]], .016, { ...o, c: C.gun2 });
      },
    },
    cannon: {
      muzzle: [0, .15, .58], grip2: [0, -.005, .33], bones: 'weapon',
      build(B, o) {
        const y = .15;
        turn(B, [[-.05, .08], [.1, .085], [.1, .1], [.13, .1], [.13, .092], [.19, .092], [.19, .1], [.22, .1], [.22, .092], [.28, .092], [.28, .102], [.4, .102]], 14, { ...o, y, c: C.gun2, ang: .4 });
        turn(B, [[.385, .1], [.4, .126], [.54, .13], [.57, .118], [.57, .088]], 14, { ...o, y, c: C.armor, ang: .4 });
        turn(B, [[.565, .092], [.576, .098], [.576, .082]], 14, { ...o, y, c: C.ink, ang: .3 }); lens(B, o, y, .572, .09, .03);
        for (const a of [0, PI / 2, PI, -PI / 2]) slab(B, box(.44, .122, .53, .136), .016, { ...o, c: C.gun2, fix: 1, map: v => { const c = cos(a), s = sin(a), x = v.x, q = v.y; v.x = x * c + q * s; v.y = q * c - x * s + y; return v; } });
        // armoured body, rising and sweeping back to a point
        slab(B, [[-.52, .215], [-.3, .275], [-.05, .29], [.1, .262], [.16, .2], [.06, .16], [-.02, .1], [-.12, .1], [-.22, .16], [-.42, .19]], (z, yy) => (yy > .255 ? .045 : .09) * lerp(.25, 1, sstep(-.52, -.25, z)), { ...o, c: C.armor });
        slab(B, [[-.36, .19], [-.2, .165], [-.1, .1], [-.02, .1], [-.02, .055], [-.2, .06], [-.36, .13]], .05, { ...o, c: C.gun });
        slab(B, [[-.24, .222], [-.22, .242], [-.06, .25], [-.03, .226]], z => .0865, { ...o, c: C.glow, glow: 1, bev: 0 });
        slab(B, [[.02, .2], [.14, .22], [.2, .2], [.15, .1], [.12, .01], [.09, -.05], [.045, -.05], [.06, .06]], .098, { ...o, c: C.armor2 });   // diagonal cheek
        slab(B, [[.09, .0], [.44, .02], [.47, -.02], [.44, -.05], [.1, -.05]], .05, { ...o, c: C.armor }); slab(B, box(.14, .0, .4, .06), .034, { ...o, c: C.gun });
        slab(B, [[-.03, .08], [.08, .08], [.08, .045], [-.03, .045]], .025, { ...o, c: C.gun });
        tube(B, [new V3(0, .06, -.2), new V3(0, -.02, -.2), new V3(0, -.075, -.14), new V3(0, -.085, -.04)], [.013, .013, .012, .011], 4, { ...o, c: C.armor2, single: true, up: new V3(1, 0, 0) });
        guard(B, o, .058); grip(B, o, C.gun2, .06);
      },
    },
    missile: {
      muzzle: [0, 0, .33], grip2: null, bones: 'weapon',
      build(B, o) {
        turn(B, [[.33, 0], [.315, .008], [.27, .026], [.215, .042], [.17, .0475]].reverse(), 12, { ...o, c: C.armor, ang: .5 });
        turn(B, [[.135, .0485], [.17, .0485]], 12, { ...o, c: C.violet }); turn(B, [[.128, .044], [.128, .05], [.137, .05]], 12, { ...o, c: C.ink });
        turn(B, [[-.24, .046], [.13, .0475]], 12, { ...o, c: C.armor2 }); turn(B, [[-.3, .03], [-.28, .042], [-.24, .046]], 12, { ...o, c: C.gun2 });
        lens(B, o, 0, -.302, .03, .03, -1);
        for (let i = 0; i < 4; i++) { const a = i * PI / 2 + PI / 4, c = cos(a), s = sin(a); slab(B, [[-.13, .04], [-.24, .125], [-.35, .135], [-.32, .1], [-.27, .04]], .006, { ...o, c: i % 2 ? C.armor2 : C.gun2, fix: 1, map: v => { const x = v.x, y = v.y; v.x = x * c + y * s; v.y = y * c - x * s; return v; } }); }
      },
    },
    shield: { // lies in the XY plane facing +Z; origin at the handle behind it
      muzzle: [0, 0, .1], grip2: null, bones: 'mountL',
      build(B, o) {
        turn(B, [[.022, 0], [.022, .12], [.03, .135], [.06, .135], [.068, .12], [.068, .098]], 24, { ...o, c: C.gun, ang: .4 });
        turn(B, [[.05, .118], [.078, .11], [.084, .086], [.076, .076]], 24, { ...o, c: C.armor2, ang: .3 });
        turn(B, [[.077, .079], [.074, .058], [.082, 0]], 20, { ...o, c: C.glow, glow: 1 }); turn(B, [[.081, .04], [.09, .02], [.092, 0]], 14, { ...o, c: C.hot, glow: 1 });
        for (let i = 0; i < 8; i++) { // clamps round the rim
          const a = (i + .5) / 8 * TAU, c = cos(a), s = sin(a), big = i % 2, w = big ? .036 : .028;
          slab(B, [[.014, .112], [.014, .142], [.03, big ? .168 : .155], [.062, big ? .165 : .152], [.084, .135], [.084, .114]], (z, y) => w * lerp(.8, 1.1, sstep(.11, .165, y)), { ...o, c: big ? C.armor : C.armor2, map: v => { const x = v.x, y = v.y; v.x = x * c + y * s; v.y = y * c - x * s; return v; } });
        }
        slab(B, box(-.012, -.05, .03, .05), .04, { ...o, c: C.gun2 });
      },
    },
  };

  /* =================== materials (one of each for the whole army) =================== */
  let M = null; const ALB = .5;   // sun + sky add up to about 2: this brings lit armour back to the colours above
  function mats() {
    if (M) return M;
    const n = 32, d = new Uint8Array(n); for (let i = 0; i < n; i++) { const x = (i + .5) / n; d[i] = x < .5 ? 96 : x < .62 ? 190 : 255; }
    const ramp = new THREE.DataTexture(d, n, 1, THREE.LuminanceFormat); ramp.minFilter = ramp.magFilter = THREE.NearestFilter; ramp.needsUpdate = true;
    const orm = new THREE.DataTexture(new Uint8Array([255, 255, 0, 255]), 1, 1, THREE.RGBAFormat); orm.needsUpdate = true;
    // the 20th bone matrix is a data slot: translation = (hit flash, skin tone −1..1, glow 0..1)
    const cel = skinned => {
      const m = KIT.celMaterial({ map: atlas(), gradientMap: ramp, color: new THREE.Color(ALB, ALB, ALB) }, orm), base = m.onBeforeCompile; m.skinning = skinned;
      m.onBeforeCompile = s => {
        base(s);
        // only pale and skin surfaces catch a drawn highlight
        s.fragmentShader = s.fragmentShader.replace('cO = texture2D(uOrm, vUv).rgb;', 'cO = vec3(1., mix(.9, .3, smoothstep(.12, .3, diffuseColor.b)), .1);');
        s.vertexShader = 'attribute vec2 aFx;\nvarying vec4 vFx;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          vFx = vec4(aFx.x, 0., 0., aFx.x);
          #ifdef USE_SKINNING
            vec3 fxB = getBoneMatrix(19.)[3].xyz; vFx = vec4(aFx.x * fxB.z, aFx.y * fxB.y, fxB.x, aFx.x);
          #endif`);
        s.fragmentShader = 'varying vec4 vFx;\n' + s.fragmentShader
          .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 1. + vFx.y * vec3(.2, .06, -.1);')
          .replace('gl_FragColor = vec4( outgoingLight', 'outgoingLight = mix(outgoingLight, diffuseColor.rgb * mix(.15, 2.2, vFx.x), step(.5, vFx.w));\noutgoingLight = mix(outgoingLight, vec3(1., .86, 1.), vFx.z * .8);\ngl_FragColor = vec4( outgoingLight');
      };
      m.customProgramCacheKey = () => 'army'; return m;
    };
    const ink = skinned => {
      const m = new THREE.MeshBasicMaterial({ color: col(C.ink), side: THREE.BackSide }); m.skinning = skinned;
      m.onBeforeCompile = s => { s.vertexShader = 'attribute vec3 aInk;\n' + s.vertexShader.replace('#include <begin_vertex>', 'float iD = -(modelViewMatrix * vec4(position, 1.)).z;\nvec3 transformed = position + aInk * clamp(iD * .0014, .0028, .03);'); };
      m.customProgramCacheKey = () => 'armyInk'; return m;
    };
    const field = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uA: { value: 1 } },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 vP; uniform float uA;
        float hex(vec2 p){ p = abs(p); return max(dot(p, vec2(.5, .866)), p.x); }
        void main(){ float r = length(vP) / ${FR.toFixed(2)}; vec2 p = vP * 7., s = vec2(1., 1.732), a = mod(p, s) - s * .5, b = mod(p - s * .5, s) - s * .5; vec2 g = dot(a, a) < dot(b, b) ? a : b;
          float line = smoothstep(.43, .47, hex(g)), rim = smoothstep(.945, .965, r), in2 = smoothstep(.88, .895, r) * (1. - smoothstep(.905, .92, r));
          vec3 c = mix(vec3(.38, .1, .95), vec3(.86, .66, 1.), max(rim, max(in2, line * .55)));
          gl_FragColor = vec4(c, uA * max(max(rim * .95, in2 * .6), .17 + .22 * r * r + line * .26)); }`,
    });
    M = { cel: cel(true), ink: ink(true), celS: cel(false), inkS: ink(false), field };
    return M;
  }
  const FR = .72;
  let _fieldGeo = null;
  const fieldGeo = () => _fieldGeo || (_fieldGeo = (() => { const g = new THREE.CircleGeometry(FR, 40); const p = g.attributes.position; p.setZ(0, .12); const h = new THREE.RingGeometry(0, FR, 32, 4), a = h.attributes.position; for (let i = 0; i < a.count; i++) { const r = Math.hypot(a.getX(i), a.getY(i)) / FR; a.setZ(i, .14 * (1 - r * r)); } g.dispose(); h.computeBoundingSphere(); return h; })());

  /* =================== caches =================== */
  const geos = {}, wgeos = {};
  function warriorGeo(kind, weapon, q) {
    const key = `${kind}|${weapon || ''}|${q}`;
    if (geos[key]) return geos[key];
    const B = new Bld(q); buildBody(B, kind);
    // the weapon is modelled in its own space; the bind pose of its bone puts it in the hand
    const put = (name, m) => WEAPONS[name].build(B, { m, w: WEAPONS[name].bones });
    if (weapon && weapon !== 'shield') put(weapon, REST.weapon);
    if (weapon === 'shield') { put('blaster', REST.weapon); put('shield', REST.mountL); }
    const g = B.geo(true);
    // generous: covers any pose, including lying next to the root, so culling is safe while the rig moves about
    g.boundingSphere = new THREE.Sphere(new V3(0, 0, 0), 2.3); g.boundingBox = new THREE.Box3(new V3(-2, -2, -2), new V3(2, 2, 2));
    return (geos[key] = g);
  }
  const SK = {};   // bind positions of the extra bones
  const REST = (() => {
    const hr = J.wristR.clone().add(new V3(-HAND.x, HAND.y, HAND.z)), dir = new V3().subVectors(J.wristL, J.elbowL).normalize(), ml = J.elbowL.clone().addScaledVector(dir, FOREX); ml.x += .058;
    SK.handR = hr; SK.mountL = ml;
    return { weapon: MAT(hr.x, hr.y, hr.z, PI / 2, 0, 0), mountL: MAT(ml.x, ml.y, ml.z, 0, PI / 2, 0) };
  })();
  const INV = BONES.map(n => n === 'fx' ? new THREE.Matrix4() : n === 'weapon' ? REST.weapon.clone().invert() : n === 'mountL' ? REST.mountL.clone().invert() : MAT(-J[n].x, -J[n].y, -J[n].z));

  /* =================== warriors =================== */
  const KINDS = ['rifle', 'blaster', 'rocket', 'cannon', 'shield'];
  const SCALE = { rifle: 1, blaster: .985, rocket: 1.03, cannon: 1.05, shield: 1.01 };
  let serial = 0; const _cam = new V3();
  // distance at which the light model takes over
  const lodAt = () => SB.settings && SB.settings.quality === 'low' ? 13 : 26;
  ARMY.buildWarrior = (kind = 'rifle') => {
    if (!KINDS.includes(kind)) kind = 'rifle';
    const m = mats(), n = serial++, root = new THREE.Group(), body = new THREE.Group(), bones = {}, list = [];
    root.name = 'warrior-' + kind;
    const v = ((n * .618) % 1) * 2 - 1, scale = SCALE[kind] * (1 + v * .018);   // small, repeatable variety
    body.scale.setScalar(scale); root.add(body);
    for (const b of BONES) {
      const o = new THREE.Bone(); o.name = b; bones[b] = o; list.push(o);
      if (!(b in PARENT)) continue;
      if (PARENT[b]) { o.position.copy(J[b]).sub(J[PARENT[b]]); bones[PARENT[b]].add(o); } else { o.position.copy(J[b]); body.add(o); }
      o.userData.rest = o.position.clone();
    }
    const hand = S => { const o = new THREE.Object3D(); o.name = 'hand' + S; o.position.set(S === 'L' ? HAND.x : -HAND.x, HAND.y, HAND.z); bones['wrist' + S].add(o); return o; };
    const handL = hand('L'), handR = hand('R');
    bones.weapon.rotation.x = PI / 2; handR.add(bones.weapon);
    bones.mountL.position.copy(SK.mountL).sub(J.elbowL); bones.mountL.rotation.y = PI / 2; bones.elbowL.add(bones.mountL);
    // the data bone stays out of the scene graph: its world matrix is written by hand
    const fx = bones.fx.matrixWorld.elements; bones.fx.matrixAutoUpdate = false; fx[12] = 0; fx[13] = ((n * .381) % 1) * 1.1 - .55; fx[14] = 1;
    const skel = new THREE.Skeleton(list, INV.map(i => i.clone()));
    const mesh = new THREE.SkinnedMesh(undefined, m.cel), ink = new THREE.SkinnedMesh(undefined, m.ink);
    mesh.castShadow = true; mesh.receiveShadow = true; body.add(mesh, ink);
    mesh.bind(skel, IDM); ink.bind(skel, IDM);
    const muzzle = new THREE.Object3D(), grip2 = new THREE.Object3D(); muzzle.name = 'muzzle'; bones.weapon.add(muzzle, grip2);

    const rig = { root, mesh, kind, height: H0 * scale, footY: -Y0 * scale, headY: (HC.y + .015) * scale, scale, handL, handR, extras: [], weaponMount: bones.weapon, shieldMount: bones.mountL, muzzle, grip2: null, weapon: null, field: null };
    for (const b in PARENT) rig[b] = bones[b];
    let lod = 1;
    const apply = () => { mesh.geometry = ink.geometry = warriorGeo(kind, rig.weapon, lod); rig.tris = mesh.geometry.index.count / 3; };
    // choose the detail level from the distance to the camera; takes effect in the next frame
    mesh.onBeforeRender = (r, s, cam) => {
      const e = mesh.matrixWorld.elements, d = _cam.set(e[12], e[13], e[14]).distanceTo(_c.setFromMatrixPosition(cam.matrixWorld)) * (cam.fov || 60) / 72, far = lodAt(), want = rig.lod != null ? rig.lod : d > far * (lod ? 1.08 : .95) ? 0 : 1;
      if (want !== lod) { lod = want; apply(); }
    };
    rig.setWeapon = name => {
      rig.weapon = WEAPONS[name] ? name : null;
      const d = rig.weapon === 'shield' ? WEAPONS.blaster : rig.weapon ? WEAPONS[rig.weapon] : null;
      muzzle.position.set(...(d ? d.muzzle : [0, 0, .06])); rig.grip2 = d && d.grip2 ? grip2 : null; if (rig.grip2) grip2.position.set(...d.grip2);
      if (rig.weapon === 'shield' && !rig.field) { rig.field = new THREE.Mesh(fieldGeo(), m.field); rig.field.position.z = .13; rig.field.renderOrder = 2; bones.mountL.add(rig.field); }
      else if (rig.weapon !== 'shield' && rig.field) { bones.mountL.remove(rig.field); rig.field = null; }
      apply();
    };
    rig.setField = on => { if (rig.field) rig.field.visible = !!on; };
    rig.setFlash = k => { fx[12] = clamp(k, 0, 1); };
    rig.setGlow = k => { fx[14] = clamp(k, 0, 1); };   // eyes and gun cores: 1 lit, 0 dead
    // geometry, texture and materials belong to the army; only the bone texture is this warrior's own
    rig.dispose = () => { if (root.parent) root.parent.remove(root); skel.dispose(); };
    rig.setWeapon(kind);
    return rig;
  };

  /* =================== loose weapons =================== */
  ARMY.buildWeapon = name => {
    if (!WEAPONS[name]) name = 'rifle';
    const d = WEAPONS[name], m = mats(), g = new THREE.Group(); g.name = 'weapon-' + name;
    if (!wgeos[name]) { const B = new Bld(1); d.build(B, { w: 'weapon' }); wgeos[name] = B.geo(false); wgeos[name].computeBoundingSphere(); }
    const mesh = new THREE.Mesh(wgeos[name], m.celS), ink = new THREE.Mesh(wgeos[name], m.inkS); mesh.castShadow = true; g.add(mesh, ink);
    const at = p => { const o = new THREE.Object3D(); o.position.set(...p); g.add(o); return o; };
    g.userData.muzzle = at(d.muzzle); g.userData.grip2 = d.grip2 ? at(d.grip2) : null; g.userData.tris = wgeos[name].index.count / 3;
    if (name === 'shield') { const f = g.userData.field = new THREE.Mesh(fieldGeo(), m.field); f.position.z = .13; f.renderOrder = 2; g.add(f); }
    g.userData.shared = true;   // never dispose the geometry or materials of a loose weapon: just remove it
    return g;
  };

  // build everything up front (behind a loading screen or the mode's intro), so nothing hitches mid-battle
  ARMY.preload = () => {
    mats(); fieldGeo();
    for (const k of KINDS) for (const q of [1, 0]) { warriorGeo(k, k, q); }
    for (const w in WEAPONS) ARMY.buildWeapon(w);
  };
  ARMY.WARRIORS = KINDS; ARMY.WEAPONS = Object.keys(WEAPONS);
})();

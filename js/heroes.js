/* Skybreaker — heroes: playable roster, sculpted skinned hero models (rig contract in ARCHITECTURE.md), menu showcase platform.
   OWNER: character models agent.
   Each hero is ONE SkinnedMesh (one material, one draw call) whose bones are the contract pivots, plus an optional cape mesh.
   Surfaces are procedural (parametric lofts with muscle bumps), textured by a per-hero canvas atlas: colour, bump, roughness/metal, emissive. */
(() => {
  const SB = window.SB, U = SB.U, W = SB.W;
  const { V3, col, clamp, lerp, sstep } = U;
  const A = SB.A = SB.A || {};
  const scene = SB.scene;
  const PI = Math.PI, TAU = 2 * PI, sin = Math.sin, cos = Math.cos, abs = Math.abs, sqrt = Math.sqrt;

  /* =================== small math kit =================== */
  const g1 = (x, c, w) => { const d = (x - c) / w; return Math.exp(-d * d); };
  const wrapA = a => a - TAU * Math.round(a / TAU);
  const ga = (a, c, w) => { const d = wrapA(a - c) / w; return Math.exp(-d * d); };
  const spow = (x, p) => (x < 0 ? -1 : 1) * Math.pow(abs(x), p);
  // muscle bumps: [θ centre, t centre, θ width, t width, amplitude, mirrored(0/1), t width above centre]
  function bumps(L, th, t) {
    let s = 0;
    for (let i = 0; i < L.length; i++) {
      const b = L[i], w = b[6] != null && t > b[1] ? b[6] : b[3], d = (t - b[1]) / w;
      if (d * d > 9) continue;
      const e = Math.exp(-d * d);
      s += b[4] * e * (b[5] ? ga(th, b[0], b[2]) + ga(th, -b[0], b[2]) : ga(th, b[0], b[2]));
    }
    return s;
  }
  // Catmull-Rom through keys [[x, a, b, ...]] → fn(x) → shared array
  function spline(keys) {
    const n = keys.length, m = keys[0].length - 1, out = new Array(m).fill(0);
    return x => {
      let i = 0; while (i < n - 2 && x > keys[i + 1][0]) i++;
      const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(n - 1, i + 2)];
      const t = clamp((x - k1[0]) / (k2[0] - k1[0]), 0, 1), t2 = t * t, t3 = t2 * t;
      for (let j = 1; j <= m; j++) {
        const p0 = k0[j], p1 = k1[j], p2 = k2[j], p3 = k3[j];
        out[j - 1] = .5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3);
      }
      return out;
    };
  }
  // piecewise linear [[x, y]...]
  const plin = keys => x => {
    if (x <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) if (x <= keys[i][0]) { const a = keys[i - 1], b = keys[i]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); }
    return keys[keys.length - 1][1];
  };
  // rounded end caps: radius multiplier that closes a loft at t0 and t1
  const capk = (t, t0, t1, c0, c1) => t < t0 + c0 ? sqrt(Math.max(0, 1 - ((t0 + c0 - t) / c0) ** 2)) : t > t1 - c1 ? sqrt(Math.max(0, 1 - ((t - t1 + c1) / c1) ** 2)) : 1;

  /* parametric surface: F(u, v, out[3]); u wraps (0..1), v along (0..1). Returns indexed geometry with uv and smooth normals. */
  function surf(nu, nv, F, o = {}) {
    const cols = nu + 1, rows = nv + 1, N = cols * rows, P = new Float32Array(N * 3), T = new Float32Array(N * 2), q = [0, 0, 0];
    for (let j = 0; j < rows; j++) {
      const v = o.vm ? o.vm(j / nv) : j / nv;
      for (let i = 0; i < cols; i++) {
        const u = o.um ? o.um(i / nu) : i / nu, k = j * cols + i;
        F(u, v, q); P[k * 3] = q[0]; P[k * 3 + 1] = q[1]; P[k * 3 + 2] = q[2]; T[k * 2] = u; T[k * 2 + 1] = v;
      }
    }
    const I = new (N > 65000 ? Uint32Array : Uint16Array)(nu * nv * 6);
    let c = 0;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * cols + i, b = a + 1, d = a + cols + 1, e = a + cols; I[c++] = a; I[c++] = b; I[c++] = d; I[c++] = a; I[c++] = d; I[c++] = e; }
    if (!o.keep) { // make normals point outward (signed volume about the centroid)
      let cx = 0, cy = 0, cz = 0; for (let k = 0; k < N; k++) { cx += P[k * 3]; cy += P[k * 3 + 1]; cz += P[k * 3 + 2]; } cx /= N; cy /= N; cz /= N;
      let vol = 0;
      for (let t = 0; t < I.length; t += 3) {
        const a = I[t] * 3, b = I[t + 1] * 3, d = I[t + 2] * 3;
        const ax = P[a] - cx, ay = P[a + 1] - cy, az = P[a + 2] - cz, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[a], vy = P[d + 1] - P[a + 1], vz = P[d + 2] - P[a + 2];
        vol += ax * (uy * vz - uz * vy) + ay * (uz * vx - ux * vz) + az * (ux * vy - uy * vx);
      }
      if (vol < 0) for (let t = 0; t < I.length; t += 3) { const x = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = x; }
    } else if (o.flip) for (let t = 0; t < I.length; t += 3) { const x = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = x; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.BufferAttribute(T, 2)); g.setIndex(new THREE.BufferAttribute(I, 1));
    g.computeVertexNormals();
    const Nn = g.attributes.normal.array;
    const avg = ks => { let x = 0, y = 0, z = 0; for (const k of ks) { x += Nn[k * 3]; y += Nn[k * 3 + 1]; z += Nn[k * 3 + 2]; } const l = Math.hypot(x, y, z) || 1; for (const k of ks) { Nn[k * 3] = x / l; Nn[k * 3 + 1] = y / l; Nn[k * 3 + 2] = z / l; } };
    if (!o.open) for (let j = 0; j < rows; j++) avg([j * cols, j * cols + nu]);
    for (let j = 0; j < rows; j++) { // collapsed rows (poles) share one normal
      const a = j * cols; let ext = 0;
      for (let i = 1; i < cols; i++) { const k = a + i; ext = Math.max(ext, abs(P[k * 3] - P[a * 3]) + abs(P[k * 3 + 1] - P[a * 3 + 1]) + abs(P[k * 3 + 2] - P[a * 3 + 2])); }
      if (ext < 1e-5) { const ks = []; for (let i = 0; i < cols; i++) ks.push(a + i); avg(ks); }
    }
    return g;
  }
  // denser sampling near the front (u = .5) for faces
  const frontDense = k => u => { const s = 2 * u - 1; return .5 + .5 * (k * s + (1 - k) * s * s * s); };

  /* =================== texture atlas =================== */
  const AT = 1024;
  const REGPX = {
    torso: [0, 0, 512, 512], arm: [512, 0, 256, 256], fore: [768, 0, 256, 256], thigh: [512, 256, 256, 256], shin: [768, 256, 256, 256],
    head: [0, 512, 384, 384], eye: [384, 512, 128, 128], hair: [384, 640, 128, 256], foot: [512, 512, 256, 256], hand: [768, 512, 256, 256],
    cape: [512, 768, 512, 256], neck: [384, 896, 128, 128],
  };
  const RG = {};
  for (const k in REGPX) { const [x, y, w, h] = REGPX[k], p = 2; RG[k] = [(x + p) / AT, 1 - (y + h - p) / AT, (x + w - p) / AT, 1 - (y + p) / AT]; }
  const SW0 = [0, 896], SWN = 12, SWS = 32;
  const SWUV = i => [(SW0[0] + (i % SWN) * SWS + SWS / 2) / AT, 1 - (SW0[1] + Math.floor(i / SWN) * SWS + SWS / 2) / AT];
  // material swatches (roughness, metalness); glow swatches start at 36
  const SWD = { matte: [0, .85, 0], satin: [1, .55, 0], skin: [2, .52, 0], gloss: [3, .12, 0], leather: [4, .45, 0], metal: [5, .28, 1], dmetal: [6, .5, .85], horn: [7, .38, 0], rubber: [8, .72, 0], hair: [9, .6, 0], wet: [10, .22, 0], cloth: [11, .8, 0] };
  const S_ = k => SWD[k][0];
  const GLOW = i => 36 + i;

  let _noise = null;
  const NOISE = () => {
    if (_noise) return _noise;
    const [c, g] = U.cnv(256, 256), d = g.createImageData(256, 256);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    g.putImageData(d, 0, 0); return (_noise = c);
  };
  function Painter() {
    const [cc, gc] = U.cnv(AT, AT), [hc, gh] = U.cnv(AT, AT), [oc, go] = U.cnv(AT / 2, AT / 2), [ec, ge] = U.cnv(AT / 2, AT / 2);
    gc.fillStyle = '#ffffff'; gc.fillRect(0, 0, AT, AT);
    gh.fillStyle = '#808080'; gh.fillRect(0, 0, AT, AT);
    go.fillStyle = 'rgb(255,153,0)'; go.fillRect(0, 0, AT / 2, AT / 2);
    ge.fillStyle = '#000'; ge.fillRect(0, 0, AT / 2, AT / 2);
    const L = [['c', gc, 1], ['h', gh, 1], ['o', go, .5], ['e', ge, .5]];
    const gray = v => { const n = clamp(v * 255, 0, 255) | 0; return `rgb(${n},${n},${n})`; };
    const val = (k, s) => k === 'c' ? s.c : k === 'h' ? (s.h != null ? gray(s.h) : null)
      : k === 'o' ? (s.r != null || s.m != null ? `rgb(255,${clamp((s.r != null ? s.r : .6) * 255, 0, 255) | 0},${clamp((s.m || 0) * 255, 0, 255) | 0})` : null) : s.e;
    function draw(rg, s, path, lw) {
      const R = REGPX[rg], w = R[2], h = R[3];
      for (const [k, g, sc] of L) {
        const v = val(k, s); if (v == null) continue;
        g.save(); g.setTransform(sc, 0, 0, sc, R[0] * sc, R[1] * sc);
        g.beginPath(); g.rect(0, 0, w, h); g.clip();
        if (s.blur) g.filter = `blur(${(s.blur * sc).toFixed(2)}px)`;
        if (s.a != null) g.globalAlpha = s.a;
        g.beginPath(); path(g, w, h);
        if (lw) { g.lineWidth = lw; g.lineCap = g.lineJoin = 'round'; if (s.dash) g.setLineDash(s.dash); g.strokeStyle = v; g.stroke(); }
        else { g.fillStyle = v; g.fill(s.rule || 'nonzero'); }
        g.restore();
      }
    }
    const P = {
      cvs: { c: cc, h: hc, o: oc, e: ec },
      fill: (rg, s, path) => draw(rg, s, path || P.all, 0),
      line: (rg, s, lw, path) => draw(rg, s, path, lw),
      all: (g, w, h) => g.rect(-4, -4, w + 8, h + 8),
      rect: (u0, v0, u1, v1) => (g, w, h) => g.rect(u0 * w, (1 - v1) * h, (u1 - u0) * w, (v1 - v0) * h),
      // polyline through (u,v) points; smooth = quadratic through midpoints
      poly: (pts, close, smooth) => (g, w, h) => {
        const X = p => p[0] * w, Y = p => (1 - p[1]) * h;
        if (!smooth || pts.length < 3) { pts.forEach((p, i) => i ? g.lineTo(X(p), Y(p)) : g.moveTo(X(p), Y(p))); if (close) g.closePath(); return; }
        const n = pts.length;
        if (close) {
          const m0 = [(pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2]; g.moveTo(X(m0), Y(m0));
          for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; g.quadraticCurveTo(X(a), Y(a), (X(a) + X(b)) / 2, (Y(a) + Y(b)) / 2); }
          g.closePath();
        } else {
          g.moveTo(X(pts[0]), Y(pts[0]));
          for (let i = 1; i < n - 1; i++) { const a = pts[i], b = pts[i + 1]; g.quadraticCurveTo(X(a), Y(a), i === n - 2 ? X(b) : (X(a) + X(b)) / 2, i === n - 2 ? Y(b) : (Y(a) + Y(b)) / 2); }
        }
      },
      ell: (u, v, ru, rv, rot) => (g, w, h) => g.ellipse(u * w, (1 - v) * h, ru * w, rv * h, rot || 0, 0, TAU),
      hl: (v, u0 = -.02, u1 = 1.02) => P.poly([[u0, v], [u1, v]]),
      vl: (u, v0 = -.02, v1 = 1.02) => P.poly([[u, v0], [u, v1]]),
      // seam: indented groove with a faint colour line
      seam: (rg, path, c, w = 2.2) => { P.line(rg, { h: .28, blur: 1.2 }, w * 1.8, path); if (c) P.line(rg, { c, a: .5 }, w * .6, path); P.line(rg, { h: .6, blur: .8, a: .5, dash: [2, 3] }, .9, path); },
      // raised piping
      pipe: (rg, path, s, w = 5) => { P.line(rg, { h: .9, blur: 1.2 }, w + 2, path); P.line(rg, s, w, path); },
      // fine noise in the bump (and slight colour mottling)
      grain: (rg, amp, cell = 1, camp = 0) => {
        const R = REGPX[rg], pat = gh.createPattern(NOISE(), 'repeat');
        for (const [g, a] of [[gh, Math.min(1, amp * 1.6)], [gc, Math.min(1, camp * 1.5)]]) {
          if (!a) continue;
          g.save(); g.globalCompositeOperation = 'soft-light'; g.globalAlpha = a; g.fillStyle = pat;
          g.translate(R[0], R[1]); if (cell > 1) g.scale(cell, cell); g.fillRect(0, 0, R[2] / cell, R[3] / cell); g.restore();
        }
      },
      // woven fabric: tiny diagonal twill in the bump
      weave: (rg, a = .1) => {
        const R = REGPX[rg]; gh.save(); gh.beginPath(); gh.rect(R[0], R[1], R[2], R[3]); gh.clip();
        gh.globalAlpha = a; gh.strokeStyle = '#fff'; gh.lineWidth = .5;
        gh.beginPath(); for (let k = -R[3]; k < R[2]; k += 2) { gh.moveTo(R[0] + k, R[1]); gh.lineTo(R[0] + k + R[3], R[1] + R[3]); } gh.stroke();
        gh.restore();
      },
      swatch: (i, s) => { const x = SW0[0] + (i % SWN) * SWS, y = SW0[1] + Math.floor(i / SWN) * SWS; for (const [k, g, sc] of L) { const v = val(k, s); if (v == null) continue; g.fillStyle = v; g.fillRect(x * sc, y * sc, SWS * sc, SWS * sc); } },
    };
    for (const k in SWD) P.swatch(SWD[k][0], { c: '#ffffff', r: SWD[k][1], m: SWD[k][2], h: .5 });
    return P;
  }
  const maxAniso = Math.min(8, SB.renderer.capabilities.getMaxAnisotropy());
  function texOf(cv, srgb) { const t = new THREE.CanvasTexture(cv); if (srgb) t.encoding = THREE.sRGBEncoding; t.anisotropy = maxAniso; return t; }

  /* =================== geometry builder (skinned) =================== */
  const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'elbowL', 'wristL', 'shoulderR', 'elbowR', 'wristR', 'hipL', 'kneeL', 'ankleL', 'hipR', 'kneeR', 'ankleR', 'x0', 'x1', 'x2'];
  const PARENT = { hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', shoulderL: 'chest', elbowL: 'shoulderL', wristL: 'elbowL', shoulderR: 'chest', elbowR: 'shoulderR', wristR: 'elbowR', hipL: 'hips', kneeL: 'hipL', ankleL: 'kneeL', hipR: 'hips', kneeR: 'hipR', ankleR: 'kneeR' };
  const BI = {}; BONES.forEach((n, i) => BI[n] = i);
  const _p = new V3(), _nn = new V3(), _m3 = new THREE.Matrix3(), IDM = new THREE.Matrix4(), WHITE = new THREE.Color(1, 1, 1), _c = new THREE.Color();
  class Bld {
    constructor() { this.P = []; this.N = []; this.T = []; this.C = []; this.SI = []; this.SW = []; this.I = []; this.n = 0; }
    add(g, o) {
      const m = o.m || IDM, flip = m.determinant() < 0; _m3.getNormalMatrix(m);
      const pa = g.attributes.position, na = g.attributes.normal, ta = g.attributes.uv, N = pa.count;
      const rg = o.rg ? RG[o.rg] : null, sw = o.sw != null ? SWUV(o.sw) : null, cc = o.c != null ? (o.c.isColor ? o.c : col(o.c)) : WHITE;
      for (let k = 0; k < N; k++) {
        _p.fromBufferAttribute(pa, k).applyMatrix4(m); _nn.fromBufferAttribute(na, k).applyMatrix3(_m3).normalize();
        if (o.nflip) _nn.negate();
        this.P.push(_p.x, _p.y, _p.z); this.N.push(_nn.x, _nn.y, _nn.z);
        const u0 = ta ? ta.getX(k) : 0, v0 = ta ? ta.getY(k) : 0;
        if (sw) this.T.push(sw[0], sw[1]); else if (rg) this.T.push(rg[0] + u0 * (rg[2] - rg[0]), rg[1] + v0 * (rg[3] - rg[1])); else this.T.push(u0, v0);
        const c = o.cf ? (o.cf(_p, u0, v0, _c) || cc) : cc; this.C.push(c.r, c.g, c.b);
        const w = typeof o.w === 'string' ? [[o.w, 1]] : o.w(_p);
        w.sort((a, b) => b[1] - a[1]);
        let tot = 0; for (let i = 0; i < 4 && i < w.length; i++) tot += Math.max(0, w[i][1]);
        for (let i = 0; i < 4; i++) { const e = w[i]; this.SI.push(e && tot > 0 ? BI[e[0]] : 0); this.SW.push(e && tot > 0 ? Math.max(0, e[1]) / tot : (i ? 0 : 1)); }
      }
      const base = this.n;
      if (g.index) { const ix = g.index.array; for (let t = 0; t < ix.length; t += 3) flip ? this.I.push(base + ix[t], base + ix[t + 2], base + ix[t + 1]) : this.I.push(base + ix[t], base + ix[t + 1], base + ix[t + 2]); }
      else for (let t = 0; t < N; t += 3) flip ? this.I.push(base + t, base + t + 2, base + t + 1) : this.I.push(base + t, base + t + 1, base + t + 2);
      this.n += N;
      g.dispose();
      return this;
    }
    geo(skin) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(this.T, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
      if (skin) { g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.SI, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.SW, 4)); }
      g.setIndex(this.n > 65000 ? new THREE.Uint32BufferAttribute(this.I, 1) : new THREE.Uint16BufferAttribute(this.I, 1));
      return g;
    }
  }
  const MAT = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => U.M(x, y, z, rx, ry, rz, sx, sy, sz);
  const MIRROR = new THREE.Matrix4().makeScale(-1, 1, 1);
  const alignY = (from, to) => { // matrix: origin at `from`, local −Y pointing to `to`
    const d = new V3().subVectors(to, from), L = d.length(); d.multiplyScalar(1 / L);
    const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, -1, 0), d);
    return [new THREE.Matrix4().compose(from, q, new V3(1, 1, 1)), L];
  };
  const mul = (...ms) => ms.reduce((a, b) => new THREE.Matrix4().multiplyMatrices(a, b));
  // two-bone blend across a joint: t = signed distance along dir from the joint
  const blend2 = (p, A, B, j, d, r) => { const t = (p.x - j.x) * d.x + (p.y - j.y) * d.y + (p.z - j.z) * d.z, k = sstep(-r, r, t); return [[A, 1 - k], [B, k]]; };

  /* =================== the humanoid =================== */
  // b: build {sh shoulder-joint x, hw hip-joint x, ao arm out, wid, dep, bulk, limb, leg, neck, fem}
  function skeleton(H, nh, b) {
    const h = H / nh, y0 = H * .5;
    const J = {
      hips: [0, H - 3.72 * h, 0], spine: [0, H - 3.0 * h, -.04 * h], chest: [0, H - 2.32 * h, -.05 * h],
      neck: [0, H - 1.36 * h, -.1 * h], head: [0, H - .86 * h, -.04 * h],
      shoulderL: [b.sh * h, H - 1.66 * h, -.05 * h], elbowL: [(b.sh + b.ao) * h, H - 2.98 * h, -.12 * h], wristL: [(b.sh + b.ao * 1.55) * h, H - 4.02 * h, -.05 * h],
      hipL: [b.hw * h, H - 3.9 * h, 0], kneeL: [b.hw * .92 * h, .272 * H, .03 * h], ankleL: [b.hw * .86 * h, .046 * H, -.07 * h],
    };
    const out = { h, H, y0 };
    for (const k in J) { out[k] = new V3(J[k][0], J[k][1] - y0, J[k][2]); if (k.endsWith('L')) { const r = k.slice(0, -1) + 'R'; out[r] = out[k].clone(); out[r].x *= -1; } }
    return out;
  }

  /* ---- body part definitions (units: head heights h) ---- */
  // torso keys in head heights above the crotch: d, half-width, half-depth, z offset, superellipse n
  const TD0 = -.1, TD1 = 3.02;
  const TORSO_K = [
    [-.1, .34, .27, 0, 2.2], [.05, .47, .35, -.01, 2.2], [.22, .52, .4, -.03, 2.3], [.5, .54, .39, -.02, 2.4], [.84, .485, .355, 0, 2.4],
    [1.15, .465, .345, .01, 2.4], [1.45, .54, .4, .02, 2.4], [1.72, .64, .46, .03, 2.4], [1.98, .72, .5, .035, 2.5], [2.22, .82, .5, .03, 2.5],
    [2.42, .86, .47, .01, 2.4], [2.56, .8, .41, -.02, 2.3], [2.68, .64, .35, -.05, 2.2], [2.8, .46, .31, -.07, 2.1], [2.92, .33, .27, -.07, 2.0], [3.02, .28, .25, -.07, 2]];
  const TORSO_KF = [
    [-.1, .38, .29, 0, 2.2], [.05, .52, .37, -.01, 2.2], [.22, .62, .43, -.04, 2.3], [.5, .6, .4, -.03, 2.3], [.84, .5, .35, 0, 2.3],
    [1.15, .45, .32, .01, 2.3], [1.45, .5, .35, .02, 2.3], [1.72, .56, .39, .025, 2.3], [1.98, .6, .42, .03, 2.3], [2.22, .65, .41, .02, 2.4],
    [2.42, .7, .37, 0, 2.3], [2.56, .64, .32, -.03, 2.2], [2.68, .48, .28, -.05, 2.1], [2.8, .33, .24, -.06, 2.0], [2.92, .23, .21, -.06, 2.0], [3.02, .2, .19, -.06, 2]];
  const TORSO_B = [
    [.46, 1.98, .4, .07, .11, 1, .28], [.75, 2.2, .35, .15, .03, 1], [.5, 2.45, .5, .08, .015, 1], [0, 2.0, .09, .3, -.035, 0],
    [.13, 1.68, .1, .07, .02, 1], [.13, 1.48, .1, .07, .02, 1], [.13, 1.29, .1, .07, .02, 1], [.12, 1.06, .1, .08, .014, 1],
    [0, 1.4, .05, .4, -.014, 0], [0, 1.12, .05, .04, -.012, 0], [1.0, .84, .35, .17, .03, 1], [1.15, 1.74, .18, .08, .012, 1], [1.2, 1.57, .18, .07, .01, 1],
    [1.9, 1.8, .45, .3, .055, 1], [2.5, 2.18, .35, .2, .03, 1], [PI, 1.54, .1, 1.0, -.025, 0], [2.85, .98, .15, .4, .025, 1],
    [2.5, 2.6, .7, .2, .03, 1], [.95, 2.5, .35, .05, .018, 1], [2.4, .22, .55, .2, .085, 1]];
  const TORSO_BF = [
    [.42, 2.0, .42, .14, .1, 1, .2], [0, 2.0, .06, .17, -.012, 0], [.12, 1.4, .1, .14, .006, 1], [0, 1.12, .05, .04, -.01, 0], [1.0, .84, .35, .17, .012, 1],
    [1.9, 1.8, .45, .3, .025, 1], [2.5, 2.18, .35, .2, .02, 1], [PI, 1.54, .1, 1.0, -.018, 0], [.95, 2.5, .35, .05, .012, 1], [2.4, .22, .6, .2, .11, 1]];
  const ARM_K = [[-.12, .3, .32], [-.02, .345, .35], [.1, .36, .34], [.2, .325, .315], [.3, .28, .295], [.45, .28, .3], [.65, .26, .28], [.85, .22, .23], [1, .2, .2], [1.1, .18, .18]];
  const ARM_B = [[PI / 2, .05, .75, .13, .045, 0], [.55, -.02, .45, .1, .03, 0], [2.5, -.02, .5, .1, .03, 0], [0, .55, .75, .17, .055, 0], [PI, .38, .75, .17, .05, 0], [2.1, .3, .35, .12, .03, 0], [1.2, .34, .4, .05, -.015, 0]];
  const FORE_K = [[-.14, .16, .16], [-.05, .2, .21], [.08, .23, .22], [.2, .235, .215], [.4, .2, .19], [.6, .165, .165], [.8, .13, .15], [.95, .11, .14], [1.06, .1, .13]];
  const FORE_B = [[.95, .17, .5, .12, .035, 0], [-.75, .25, .6, .15, .025, 0], [2.4, .25, .5, .15, .02, 0]];
  const THIGH_K = [[-.32, .26, .26, 0, 0], [-.2, .33, .38, -.03, 0], [-.08, .385, .44, -.03, -.01], [.05, .41, .46, -.03, 0], [.25, .43, .45, -.01, .01], [.5, .41, .4, 0, .01], [.75, .32, .31, 0, 0], [.92, .26, .27, 0, 0], [1.02, .24, .25, 0, .01], [1.08, .23, .24, 0, 0]];
  const THIGH_B = [[0, .42, .75, .2, .05, 0], [1.35, .5, .4, .2, .03, 0], [-.75, .8, .4, .1, .05, 0], [-1.5, .12, .5, .15, .035, 0], [PI, .45, .6, .25, .03, 0], [0, 1.0, .35, .05, .035, 0], [1.75, .5, .12, .3, -.012, 0]];
  const SHIN_K = [[-.12, .2, .2, 0, 0], [-.04, .24, .24, 0, 0], [.08, .25, .25, 0, -.01], [.22, .26, .28, 0, -.04], [.4, .22, .24, 0, -.03], [.6, .17, .18, 0, -.01], [.8, .14, .15, 0, 0], [.95, .13, .14, 0, 0], [1.06, .13, .14, 0, 0]];
  const SHIN_B = [[-2.6, .25, .45, .1, .06, 0, .16], [2.65, .22, .4, .09, .045, 0, .14], [.6, .3, .3, .2, .015, 0], [0, .5, .2, .3, -.01, 0]];
  const FOOT_K = [[0, .13, .04, -.26, 0], [.08, .17, .16, -.35, 0], [.24, .185, .24, -.37, 0], [.44, .19, .08, -.37, .01], [.62, .205, -.05, -.37, .02], [.78, .21, -.13, -.37, .02], [.92, .18, -.17, -.36, .01], [1, .1, -.22, -.32, 0]];

  // generic limb: keys [t, rx, rz, ox?, oz?] (h units), along local −Y, length L. Returns F(θ, t, out) and its param range.
  function limb(keys, bl, t0, t1, c0, c1, L, h, thick, bulk) {
    const K = spline(keys);
    return {
      t0, t1, L,
      F(th, t, q, off = 0) {
        const k = K(t), cap = capk(t, t0, t1, c0, c1), s = sin(th), c = cos(th);
        let x = k[0] * s, z = k[1] * c;
        const nx = x / (k[0] * k[0]), nz = z / (k[1] * k[1]), nl = Math.hypot(nx, nz) || 1, m = bumps(bl, th, t) * bulk + off / h / thick;
        x += nx / nl * m; z += nz / nl * m;
        q[0] = (x * cap * thick + (k[2] || 0)) * h; q[1] = -t * L; q[2] = (z * cap * thick + (k[3] || 0)) * h;
      },
    };
  }
  const limbGeo = (D, nu, nv) => surf(nu, nv, (u, v, q) => D.F((u - .5) * TAU, lerp(D.t0, D.t1, v), q));
  // raised band around a loft between t0 and t1 (offset metres), with bevelled edges
  function band(F, ta, tb, off, nu, nv = 6) {
    return surf(nu, nv, (u, v, q) => {
      const th = (u - .5) * TAU;
      const t = v < .2 ? ta : v > .8 ? tb : lerp(ta, tb, (v - .2) / .6), o = v < .2 ? off * v / .2 : v > .8 ? off * (1 - v) / .2 : off;
      F(th, t, q, o * .999 + off * .001);
    });
  }

  /* ---- head (in centimetres, real-size head 23 cm; scaled to h) ---- */
  function headFn(fp) {
    const rx = 7.6 * (fp.w || 1), ry = 11.4, rz = 9.9 * (fp.d || 1);
    const jaw = plin([[-1, (fp.chin || .5) * .8], [-.85, ((fp.jaw || .88) + (fp.chin || .5)) / 2], [-.6, fp.jaw || .88], [-.35, .97], [0, 1], [1, 1]]);
    return (th, ph, q) => {
      const s = sin(th), c = cos(th), sp = sin(ph), ny = -cos(ph);
      const ex = 2 / 2.4;
      let x = rx * sp * spow(s, ex), y = ry * ny * (ny > 0 ? fp.crown || 1 : 1), z = rz * sp * spow(c, ex);
      x *= jaw(ny);
      if (z < 0) { z *= lerp(1, .62, sstep(-.2, -.95, ny)); y += sstep(-.4, -1, ny) * Math.max(0, -c) * 2; }
      const fr = Math.max(0, c);
      z += .5 * g1(ny, -.56, .25) * fr * fr;                                   // dental arch / muzzle
      z *= 1 - .05 * sstep(.3, 1, ny) * fr;                                    // forehead slope
      z += (fp.chinZ || .4) * g1(ny, -.88, .1) * ga(th, 0, .4);                // chin
      if (fp.chinCleft) z -= .15 * g1(ny, -.9, .06) * ga(th, 0, .06);
      z += (fp.brow || .5) * g1(ny, .19, .07) * (ga(th, .33, .3) + ga(th, -.33, .3)) * .8 + (fp.brow || .5) * .4 * g1(ny, .17, .06) * ga(th, 0, .2);
      z -= (fp.socket || 1) * g1(ny, .03, .1) * (ga(th, .34, .2) + ga(th, -.34, .2));
      const ck = g1(ny, -.12, .12) * (ga(th, .74, .25) + ga(th, -.74, .25)); z += (fp.cheek || .5) * ck; x *= 1 + .03 * g1(ny, -.1, .15);
      z -= .35 * g1(ny, -.38, .12) * (ga(th, .78, .25) + ga(th, -.78, .25));
      const lp = fp.lips || 1;
      z += .32 * lp * g1(ny, -.505, .035) * ga(th, 0, .27) + .38 * lp * g1(ny, -.6, .04) * ga(th, 0, .24) - .22 * g1(ny, -.553, .014) * ga(th, 0, .3);
      z -= .2 * g1(ny, -.56, .03) * (ga(th, .33, .06) + ga(th, -.33, .06));        // mouth corners
      if (fp.jawDef) x += fp.jawDef * g1(ny, -.62, .1) * (ga(th, 1.05, .3) + ga(th, -1.05, .3)) * abs(s);
      if (fp.extra) fp.extra(th, ny, q, x, y, z); else { q[0] = x; q[1] = y; q[2] = z; return; }
    };
  }
  const nyToV = ny => Math.acos(clamp(-ny, -1, 1)) / PI;
  const headUM = frontDense(.42), headVM = plin([[0, 0], [.14, .2], [.72, .64], [1, 1]]);

  /* ---- hands ---- */
  function addHand(K, side, o) {
    const B = K.B, h = K.h, S = side > 0 ? 'L' : 'R', wj = K.J['wrist' + S], ej = K.J['elbow' + S];
    const [mf] = alignY(K.J.wristL, K.J.wristL.clone().add(new V3().subVectors(K.J.wristL, K.J.elbowL).normalize()));
    const M0 = side > 0 ? mf : mul(MIRROR, mf);
    const hs = o.hs || 1, w = p => blend2(p, 'elbow' + S, 'wrist' + S, wj, new V3().subVectors(wj, ej).normalize(), .05 * h);
    const sw = o.sw, cl = o.c, lp = .4 * h * hs;
    // palm: rounded box loft
    const PK = spline([[-.06, .07, .1], [0, .075, .14], [.35, .07, .18], [.75, .062, .185], [1, .055, .17], [1.05, .05, .15]]);
    const palm = surf(18, 12, (u, v, q) => {
      const th = (u - .5) * TAU, t = lerp(-.06, 1.05, v), k = PK(t), cap = capk(t, -.06, 1.05, .05, .06);
      let x = k[0] * spow(sin(th), .6), z = k[1] * spow(cos(th), .6);
      z += .03 * g1(t, .3, .2) * g1(th, -1.2, .7);           // thenar pad
      x -= .012 * g1(t, .55, .3) * Math.max(0, -sin(th));    // cupped palm
      q[0] = x * cap * h * hs; q[1] = -t * lp; q[2] = z * cap * h * hs;
    });
    B.add(palm, { m: M0, sw, c: cl, w });
    // fingers: index → pinky, along −Y, curling toward the palm (−X on the left hand)
    const F = o.fingers || [[.125, .044, [.19, .12, .1]], [.045, .047, [.21, .13, .1]], [-.04, .045, [.2, .12, .1]], [-.115, .038, [.15, .1, .085]]];
    const curl = o.curl || [.75, .95, .7];
    for (let f = 0; f < F.length; f++) {
      const [zf, r, segs] = F[f];
      let M = mul(M0, MAT(0, -lp * .98, zf * h * hs, 0, 0, 0));
      for (let s = 0; s < segs.length; s++) {
        const L = segs[s] * h * hs, rr = r * h * hs * (1 - s * .1);
        M = mul(M, MAT(0, 0, 0, 0, 0, -curl[s] * (1 + f * .08)));
        const g = U.capsule(rr, rr * .88, L, 8);
        B.add(g, { m: M, sw, c: cl, w: 'wrist' + S });
        if (o.claw && s === segs.length - 1) {
          const cg = new THREE.ConeGeometry(rr * .7, rr * 3.2, 6); cg.translate(0, -rr * 1.6, 0);
          B.add(cg, { m: mul(M, MAT(-rr * .1, -L + rr * .3, 0, 0, 0, -.25)), sw: S_('horn'), c: o.claw, w: 'wrist' + S });
        }
        M = mul(M, MAT(0, -L, 0));
      }
    }
    // thumb
    let M = mul(M0, MAT(-.03 * h * hs, -.1 * h * hs, .15 * h * hs, .95, 0, -.45));
    const ts = o.thumb || [.17, .13];
    for (let s = 0; s < ts.length; s++) {
      const L = ts[s] * h * hs, rr = .055 * h * hs * (1 - s * .12);
      M = mul(M, MAT(0, 0, 0, 0, 0, -(s ? .35 : .2)));
      B.add(U.capsule(rr, rr * .85, L, 8), { m: M, sw, c: cl, w: 'wrist' + S });
      if (o.claw && s === ts.length - 1) { const cg = new THREE.ConeGeometry(rr * .7, rr * 3, 6); cg.translate(0, -rr * 1.5, 0); B.add(cg, { m: mul(M, MAT(-rr * .1, -L + rr * .3, 0, 0, 0, -.25)), sw: S_('horn'), c: o.claw, w: 'wrist' + S }); }
      M = mul(M, MAT(0, -L, 0));
    }
    return M0;
  }

  /* ---- hair: tapered flattened strand along a curve (points in head cm space) ---- */
  function strand(pts, wd, th, nu = 8, nv = 12, taper = 1) {
    const cr = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const fr = [], N = nv + 1;
    for (let j = 0; j < N; j++) {
      const v = j / nv, p = cr.getPoint(v), t = cr.getTangent(v).normalize();
      const n = p.clone().normalize(); n.addScaledVector(t, -n.dot(t)).normalize();
      fr.push([p, t, n, new V3().crossVectors(t, n)]);
    }
    return surf(nu, nv, (u, v, q) => {
      const j = Math.round(v * nv), [p, , n, b] = fr[j], a = (u - .5) * TAU, k = Math.pow(1 - v * .92, taper) * Math.min(1, v * 8 + .25);
      const x = cos(a) * wd * k, y = sin(a) * th * k;
      q[0] = p.x + b.x * x + n.x * y; q[1] = p.y + b.y * x + n.y * y; q[2] = p.z + b.z * x + n.z * y;
    });
  }

  /* ================== the hero builder ================== */
  // look L: { H, nh, build, skin, face, eyes, hair, hairStyle, hands, feet, paint(P,K), parts(K), cape }
  function buildBody(D) {
    const L = D.look, b = Object.assign({ sh: .9, hw: .36, ao: .07, wid: 1, dep: 1, bulk: 1, limb: 1, leg: 1, neck: .28, fem: 0, arm: 1 }, L.build);
    const H = D.height, nh = L.nh || 8, J = skeleton(H, nh, b), h = J.h;
    const K = { D, L, b, J, h, H, B: new Bld(), P: Painter(), y0: J.y0 };
    const B = K.B, P = K.P;

    /* torso */
    const TK = spline(b.fem ? TORSO_KF : TORSO_K), TBL = b.fem ? TORSO_BF : TORSO_B;
    const yB = H - 4.1 * h - J.y0;
    K.torsoY = d => yB + d * h;
    K.torsoT = y => (y - yB) / h;
    K.tv = d => (d - TD0) / (TD1 - TD0);   // torso height → atlas v
    K.torsoF = (th, t, q, off = 0) => {
      const k = TK(t), a = k[0] * b.wid * lerp(b.hipW || 1, b.chestW || 1, sstep(.6, 1.6, t)), d = k[1] * b.dep, cap = capk(t, TD0, TD1, .15, .1);
      const s = sin(th), c = cos(th), ex = 2 / k[3];
      let x = a * spow(s, ex), z = d * spow(c, ex);
      const nx = x / (a * a), nz = z / (d * d), nl = Math.hypot(nx, nz) || 1, m = bumps(TBL, th, t) * b.bulk + off / h;
      x += nx / nl * m; z += nz / nl * m;
      q[0] = x * cap * h; q[1] = K.torsoY(t); q[2] = (z * cap + k[2]) * h;
    };
    const ySp = J.spine.y, yCh = J.chest.y, yNk = J.neck.y, yHp = J.hipL.y, yShd = J.shoulderL.y;
    K.torsoW = p => {
      const a = sstep(ySp - .45 * h, ySp + .15 * h, p.y), c2 = sstep(yCh - .3 * h, yCh + .3 * h, p.y), n = sstep(yNk - .05 * h, yNk + .25 * h, p.y) * .5;
      const ws = [['hips', 1 - a], ['spine', a * (1 - c2)], ['chest', a * c2 * (1 - n)], ['neck', a * c2 * n]];
      const S = p.x > 0 ? 'L' : 'R', ax = abs(p.x);
      const wS = sstep(.5 * h * b.wid, .8 * h * b.wid, ax) * sstep(yShd - 1.0 * h, yShd - .25 * h, p.y) * .75;
      const wH = sstep(yHp + .3 * h, yHp - .25 * h, p.y) * sstep(.04 * h, .3 * h, ax) * .7;
      const k = 1 - wS - wH; for (const e of ws) e[1] *= k;
      ws.push(['shoulder' + S, wS], ['hip' + S, wH]);
      return ws;
    };
    B.add(surf(72, 60, (u, v, q) => K.torsoF((u - .5) * TAU, lerp(TD0, TD1, v), q)), { rg: 'torso', w: K.torsoW });

    /* neck */
    {
      const top = J.head.clone().add(new V3(0, .35 * h, .08 * h)), base = J.neck.clone().add(new V3(0, -.3 * h, -.04 * h));
      const L2 = top.distanceTo(base), r = b.neck;
      const NB = [[.7, .5, .35, .25, .025, 1], [0, .62, .12, .08, b.fem ? 0 : .012, 0]];
      const tr = b.trap || 1;
      const nF = (u, v, q) => {
        const th = (u - .5) * TAU, t = v, cap = capk(t, 0, 1, .04, .06), m = bumps(NB, th, t);
        // trapezius: the slope from the shoulders up to the skull at the sides and back
        const back = sstep(.6, 2.2, abs(th)), side = abs(sin(th));
        const trap = tr * (.07 * sstep(.5, .1, t) * (.3 + .7 * Math.max(side, back * .7)) + .03 * sstep(.8, .3, t) * back);
        const rr = (r * (1 - .14 * sstep(.45, 1, t)) + m + trap) * h * cap;
        q[0] = sin(th) * rr; q[1] = lerp(base.y, top.y, t); q[2] = cos(th) * rr * 1.02 + lerp(base.z, top.z, t);
      };
      const nj = J.neck, hj = J.head;
      B.add(surf(26, 16, nF), { rg: 'neck', w: p => { const a = sstep(nj.y - .3 * h, nj.y + .05 * h, p.y), c2 = sstep(hj.y - .05 * h, hj.y + .2 * h, p.y); return [['chest', 1 - a], ['neck', a * (1 - c2)], ['head', a * c2]]; } });
    }

    /* arms */
    const thick = b.limb, armB = b.bulk * (b.arm || 1);
    for (const side of [1, -1]) {
      const S = side > 0 ? 'L' : 'R', sj = J['shoulder' + S], ej = J['elbow' + S], wj = J['wrist' + S];
      const [mU, LU] = alignY(J.shoulderL, J.elbowL), [mF, LF] = alignY(J.elbowL, J.wristL);
      const MU = side > 0 ? mU : mul(MIRROR, mU), MF = side > 0 ? mF : mul(MIRROR, mF);
      const UA = limb(ARM_K, b.fem ? ARM_B.map(x => [x[0], x[1], x[2], x[3], x[4] * .4, x[5]]) : ARM_B, -.12, 1.1, .2, .06, LU, h, thick * (b.fem ? .82 : 1) * (b.arm || 1), armB);
      const FA = limb(FORE_K, FORE_B, -.14, 1.06, .07, .03, LF, h, thick * (b.fem ? .82 : 1) * (b.fore || b.arm || 1), armB);
      K['UA' + S] = { D: UA, M: MU }; K['FA' + S] = { D: FA, M: MF };
      const dU = new V3().subVectors(ej, sj).normalize(), dF = new V3().subVectors(wj, ej).normalize();
      const wU = p => { const t = (p.x - sj.x) * dU.x + (p.y - sj.y) * dU.y + (p.z - sj.z) * dU.z, top = sstep(.12 * h, -.2 * h, t) * .4, k = sstep(-.12 * h, .1 * h, t - LU); return [['chest', top], ['shoulder' + S, (1 - top) * (1 - k)], ['elbow' + S, (1 - top) * k]]; };
      B.add(limbGeo(UA, 32, 36), { m: MU, rg: 'arm', w: wU });
      B.add(limbGeo(FA, 28, 26), { m: MF, rg: 'fore', w: p => { const t = (p.x - ej.x) * dF.x + (p.y - ej.y) * dF.y + (p.z - ej.z) * dF.z; const k = sstep(-.1 * h, .1 * h, t), kw = sstep(LF - .05 * h, LF + .08 * h, t); return [['shoulder' + S, 1 - k], ['elbow' + S, k * (1 - kw)], ['wrist' + S, k * kw]]; } });
      addHand(K, side, Object.assign({ sw: S_('skin'), c: L.skin, hs: b.hand || 1 }, L.hands || {}));
    }

    /* legs */
    for (const side of [1, -1]) {
      const S = side > 0 ? 'L' : 'R', hj = J['hip' + S], kj = J['knee' + S], aj = J['ankle' + S];
      const [mT, LT] = alignY(J.hipL, J.kneeL), [mS, LS] = alignY(J.kneeL, J.ankleL);
      const MT = side > 0 ? mT : mul(MIRROR, mT), MS = side > 0 ? mS : mul(MIRROR, mS);
      const lt = thick * b.leg * (b.fem ? .95 : 1);
      const TH = limb(THIGH_K, THIGH_B, -.32, 1.08, .1, .05, LT, h, lt, b.bulk), SH = limb(SHIN_K, SHIN_B, -.12, 1.06, .06, .03, LS, h, lt * (b.calf || 1), b.bulk);
      K['TH' + S] = { D: TH, M: MT }; K['SH' + S] = { D: SH, M: MS };
      const dT = new V3().subVectors(kj, hj).normalize(), dS = new V3().subVectors(aj, kj).normalize();
      B.add(limbGeo(TH, 32, 28), { m: MT, rg: 'thigh', w: p => { const t = (p.x - hj.x) * dT.x + (p.y - hj.y) * dT.y + (p.z - hj.z) * dT.z, top = sstep(.15 * h, -.3 * h, t) * .55, k = sstep(-.12 * h, .12 * h, t - LT); return [['hips', top], ['hip' + S, (1 - top) * (1 - k)], ['knee' + S, (1 - top) * k]]; } });
      B.add(limbGeo(SH, 28, 28), { m: MS, rg: 'shin', w: p => { const t = (p.x - kj.x) * dS.x + (p.y - kj.y) * dS.y + (p.z - kj.z) * dS.z, k = sstep(-.1 * h, .08 * h, t), ka = sstep(LS - .1 * h, LS + .05 * h, t); return [['hip' + S, 1 - k], ['knee' + S, k * (1 - ka)], ['ankle' + S, k * ka]]; } });
      // foot
      const FK = spline(FOOT_K), FL = .98 * h * (b.foot || 1), fw = b.footW || 1;
      const foot = surf(26, 26, (u, v, q) => {
        const th = (u - .5) * TAU, t = v, k = FK(t), cap = capk(t, 0, 1, .07, .05);
        const s = sin(th), c = cos(th), mid = (k[1] + k[2]) / 2, hh = (k[1] - k[2]) / 2;
        const cy = c < 0 ? -Math.pow(-c, .35) : Math.pow(c, .8);
        q[0] = (s * k[0] * fw * cap + k[3] * -1) * h; q[1] = (mid + hh * cy * (cap * .7 + .3)) * h; q[2] = -.25 * FL + t * FL;
        if (L.footF) L.footF(th, t, q, h);
      });
      const MFt = mul(side > 0 ? IDM : MIRROR, MAT(J.ankleL.x, J.ankleL.y, J.ankleL.z, 0, .1, 0));
      B.add(foot, { m: MFt, rg: 'foot', w: p => { const k = sstep(J.ankleL.y + .25 * h, J.ankleL.y + .05 * h, p.y); return [['knee' + S, 1 - k], ['ankle' + S, k]]; } });
      K['FT' + S] = MFt;
    }

    /* head */
    const hk = b.head || 1.12, hs = h / 23 * hk, HC = new V3(0, H - h * (1 - .5 * hk) - J.y0, .05 * h);
    K.HM = MAT(HC.x, HC.y, HC.z, 0, 0, 0, hs, hs, hs);
    K.hs = hs; K.HC = HC;
    const fp = L.face || {};
    const HF = K.headF = headFn(fp);
    K.headPt = (th, ny, q) => HF(th, Math.acos(clamp(-ny, -1, 1)), q);
    {
    const q = [0, 0, 0], q2 = [0, 0, 0];
    const nrm = K.headN = (th, ph, out) => {
      const e = .01; K.headF(th, ph, q); K.headF(th + e, ph, q2);
      const ax = q2[0] - q[0], ay = q2[1] - q[1], az = q2[2] - q[2];
      K.headF(th, ph + e, q2); const bx = q2[0] - q[0], by = q2[1] - q[1], bz = q2[2] - q[2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      if (nx * q[0] + ny * q[1] + nz * q[2] < 0) { nx = -nx; ny = -ny; nz = -nz; }
      out[0] = q[0]; out[1] = q[1]; out[2] = q[2]; out[3] = nx; out[4] = ny; out[5] = nz;
    };
    const o6 = [0, 0, 0, 0, 0, 0];
    K.hairPt = K.surfPt = (th, ny, lift) => { nrm(th, Math.acos(clamp(-ny, -1, 1)), o6); return new V3(o6[0] + o6[3] * lift, o6[1] + o6[4] * lift, o6[2] + o6[5] * lift); };
    }
    if (!L.customHead) {
      B.add(surf(58, 44, (u, v, q) => HF((u - .5) * TAU, v * PI, q), { um: headUM, vm: headVM }), { m: K.HM, rg: 'head', w: 'head' });
      faceParts(K, fp);
    } else L.customHead(K);
    if (L.hairStyle && L.hairStyle !== 'none') hair(K, L.hairStyle);

    // costume and extra parts
    if (L.parts) L.parts(K);
    return K;
  }

  /* ---- nose, ears, eyes ---- */
  function faceParts(K, fp) {
    const B = K.B, L = K.L, q = [0, 0, 0], ns = fp.nose || 1;
    const fz = ny => { K.headPt(0, ny, q); return q[2]; };
    // nose
    if (!fp.noNose) {
    const NK = spline([[0, .5, .15], [.3, .55, .55], [.6, .7, 1.4], [.8, .85, 2.15], [.92, 1.25, 1.75], [1, .35, .6]]);
    const yb = 11.4 * .13, ye = 11.4 * -.34;
    const nose = surf(16, 14, (u, v, q2) => {
      const th = (u - .5) * TAU, k = NK(v), y = lerp(yb, ye, Math.pow(v, 1.1)) + (v > .88 ? (v - .88) * 3.2 : 0);
      const ny = y / 11.4, zf = fz(ny) - .5, s = sin(th), c = cos(th);
      const wing = 1 + .5 * sstep(.75, .95, v) * abs(s);
      let x = s * k[0] * ns * wing * (fp.noseW || 1), z = c > 0 ? c * (k[1] * ns + .5) : c * .5;
      const cap = capk(v, 0, 1, .02, .08);
      q2[0] = x * cap; q2[1] = y - (v > .9 ? .35 * abs(s) * sstep(.9, 1, v) : 0); q2[2] = zf + z * cap;
    });
    B.add(nose, { m: K.HM, sw: S_('skin'), c: L.skin, cf: (p, u, v, o) => v > .86 && abs((u - .5) * TAU) > 2.2 ? o.copy(col(L.skin)).multiplyScalar(.35) : null, w: 'head' });
    }
    // ears
    if (!fp.noEars) for (const side of [1, -1]) {
      K.headPt(1.55, -.2, q);
      const ex = q[0] + .3, ey = -2.3, ez = q[2] - .4;
      const ear = surf(14, 10, (u, v, q2) => {
        const th = (u - .5) * TAU, ph = v * PI, s = sin(th), c = cos(th), sp = sin(ph);
        let x = .55 * sp * c, y = -3.1 * cos(ph), z = 1.8 * sp * s;
        if (c > 0) x -= .55 * g1(y, -.2, 1.4) * g1(z, .1, .9);   // bowl
        z += .4 * g1(y, 2.4, 1.2); y -= .3 * g1(z, -.8, .5) * sstep(0, -3, y);
        q2[0] = x; q2[1] = y; q2[2] = z;
      });
      B.add(ear, { m: mul(side > 0 ? IDM : MIRROR, K.HM, MAT(ex, ey, ez, 0, .25, .18, fp.earS || 1, fp.earS || 1, fp.earS || 1)), sw: S_('skin'), c: L.skin, cf: (p, u, v, o) => o.copy(col(L.skin)).multiplyScalar(.82 + .18 * v), w: 'head' });
    }
    // eyes and lids
    const er = 1.5 * (fp.eyeS || 1);
    for (const side of [1, -1]) {
      const th = .34 * side * (fp.eyeX || 1), ny = .02 + (fp.eyeY || 0);
      K.headPt(th, ny, q);
      const ex = q[0] * .97, ey = q[1], ez = q[2] - er * .55 + (fp.eyeZ || 0);
      const eg = new THREE.SphereGeometry(er, 16, 12), uv = eg.attributes.uv, pa = eg.attributes.position;
      for (let k = 0; k < pa.count; k++) uv.setXY(k, .5 + pa.getX(k) / (2.4 * er), .5 + pa.getY(k) / (2.4 * er));
      const look = MAT(ex, ey, ez, -.03, side * .06, 0);
      B.add(eg, { m: mul(K.HM, look), rg: 'eye', w: 'head' });
      const lid = (t0, t1, tilt) => {
        const g = new THREE.SphereGeometry(er * 1.1, 16, 6, 0, TAU, t0, t1 - t0);
        return [g, mul(K.HM, look, MAT(0, 0, 0, tilt, 0, side * .1))];
      };
      const skinC = col(L.lid || L.skin), lash = col(L.lash || '#1a120e');
      const [ug, um] = lid(0, (fp.lid || .38) * PI, (fp.lidUp != null ? fp.lidUp : .12));
      B.add(ug, { m: um, sw: S_('skin'), cf: (p, u, v, o) => v < .3 ? o.copy(lash) : o.copy(skinC), w: 'head' });
      const [lg, lm] = lid(.72 * PI, PI, -.05);
      B.add(lg, { m: lm, sw: S_('skin'), c: skinC, w: 'head' });
    }
  }

  /* ---- hair styles ---- */
  function hair(K, style) {
    const B = K.B, L = K.L, nrm = K.headN, o6 = [0, 0, 0, 0, 0, 0];
    const lineK = L.hairLine || [[0, .5], [.5, .48], [.95, .3], [1.3, -.08], [1.45, -.2], [1.75, -.12], [2.3, -.38], [PI, -.45]];
    const line = plin(lineK);
    const thick = L.hairThick || ((th, v) => (1.0 + .9 * g1(th, 0, .9) * sstep(.05, .6, v) + .5 * sstep(.4, 1, v)) * Math.pow(sstep(0, .2, v), .6));
    const cap = surf(48, 16, (u, v, out) => {
      const th = (u - .5) * TAU, ph0 = Math.acos(clamp(-line(abs(th)), -1, 1)), ph = lerp(ph0, PI, Math.pow(v, .85));
      nrm(th, ph, o6); const t = thick(th, v) * (L.hairVol || 1);
      out[0] = o6[0] + o6[3] * t; out[1] = o6[1] + o6[4] * t; out[2] = o6[2] + o6[5] * t;
    }, { um: headUM });
    B.add(cap, { m: K.HM, rg: 'hair', c: L.hairTint || '#ffffff', w: 'head' });
    if (L.hairParts) L.hairParts(K, (pts, wd, th, o = {}) => B.add(strand(pts, wd, th, o.nu || 8, o.nv || 12, o.taper || 1), { m: K.HM, rg: 'hair', sw: o.sw, c: o.c || L.hairTint || '#ffffff', w: o.w || 'head' }));
  }

  /* ---- generic painting helpers ---- */
  function paintSkin(P, L, fp) {
    const skin = L.skin, sk = new THREE.Color(skin);
    const shade = (m) => '#' + sk.clone().multiplyScalar(m).getHexString();
    const warm = '#' + sk.clone().lerp(new THREE.Color('#c0392b'), .12).getHexString();
    P.fill('head', { c: skin, r: .5, m: 0, h: .5 });
    const hp = (th, ny) => [th / TAU + .5, nyToV(ny)];
    // cheeks, nose warmth, jaw shadow
    for (const s of [1, -1]) P.fill('head', { c: warm, a: .35, blur: 10 }, P.ell(...hp(.62 * s, -.2), .05, .06));
    P.fill('head', { c: shade(.86), a: .5, blur: 14 }, P.rect(0, 0, 1, nyToV(-.82)));
    if (L.stubble) P.fill('head', { c: L.stubble, a: L.stubbleA || .4, blur: 4, h: .52 }, P.poly([hp(-1.25, -.15), hp(-.9, -.42), hp(-.4, -.4), hp(-.25, -.47), hp(.25, -.47), hp(.4, -.4), hp(.9, -.42), hp(1.25, -.15), hp(1.3, -.6), hp(.6, -1), hp(-.6, -1), hp(-1.3, -.6)], true, true));
    // lips
    const lc = L.lipC || '#' + sk.clone().lerp(new THREE.Color('#8e3b3b'), .35).getHexString();
    P.fill('head', { c: lc, r: .32, blur: 1.5, h: .55 }, P.poly([hp(-.32, -.555), hp(-.15, -.505), hp(0, -.515), hp(.15, -.505), hp(.32, -.555), hp(.15, -.64), hp(0, -.65), hp(-.15, -.64)], true, true));
    P.line('head', { c: shade(.3), a: .95, h: .3 }, 2.2, P.poly([hp(-.33, -.555), hp(0, -.548), hp(.33, -.555)], false, true));
    // brows
    if (L.brow !== false) for (const s of [1, -1]) {
      const bc = L.browC || L.hairC || '#2a2018';
      P.fill('head', { c: bc, h: .7, a: .95 }, P.poly(L.fineBrow ? [hp(.1 * s, .215), hp(.32 * s, .285), hp(.6 * s, .22), hp(.32 * s, .245), hp(.1 * s, .18)] : [hp(.06 * s, .235), hp(.3 * s, .305), hp(.58 * s, .25), hp(.64 * s, .19), hp(.32 * s, .225), hp(.07 * s, .145)], true, true));
      const ik = { c: shade(.4), a: .7 };   // drawn creases: brow fold, cheekbone, nasolabial
      P.line('head', ik, 1.4, P.poly([hp(.2 * s, .115), hp(.36 * s, .135), hp(.54 * s, .09)], false, true));
      if (!L.fineBrow) { P.line('head', ik, 1.6, P.poly([hp(1.0 * s, -.16), hp(.82 * s, -.3), hp(.74 * s, -.5)], false, true)); P.line('head', ik, 1.2, P.poly([hp(.18 * s, -.32), hp(.32 * s, -.42)])); P.line('head', ik, 1.3, P.poly([hp(.04 * s, .23), hp(.035 * s, .13)])); }
    }
    if (L.faceExtra) L.faceExtra(P, hp);
    P.grain('head', .025, 1, .02);
  }
  // neck: skin above the collar line (v from the base up), suit below
  function paintNeck(P, skin, suit, vf = .5, vb = .58, trim, tw = 4) {
    P.fill('neck', { c: skin, r: .52, m: 0, h: .5 });
    if (!suit) return;
    const line = []; for (let i = 0; i <= 24; i++) { const u = i / 24, th = (u - .5) * TAU; line.push([u, lerp(vf, vb, sstep(.6, 2.6, abs(th)))]); }
    P.fill('neck', { c: suit.c || suit, r: suit.r != null ? suit.r : .6, m: suit.m || 0, h: .55 }, P.poly([[-.05, -.1], ...line.map(p => p), [1.05, -.1]], true));
    if (trim) P.pipe('neck', P.poly(line), trim, tw);
    P.line('neck', { h: .3, blur: 1 }, 3, P.poly(line.map(p => [p[0], p[1] + .02])));
  }
  function paintEye(P, iris, glow) {
    P.fill('eye', { c: '#f1ece6', r: .1, m: 0, h: .5 });
    P.fill('eye', { c: iris, r: .1, e: glow ? iris : undefined }, P.ell(.5, .5, .25, .25));
    P.fill('eye', { c: '#000000', a: .45 }, (g, w, h) => { g.arc(w / 2, h / 2, w * .23, 0, TAU); g.arc(w / 2, h / 2, w * .17, 0, TAU, true); });
    P.fill('eye', { c: '#050505', e: glow ? '#000' : undefined }, P.ell(.5, .5, .09, .09));
  }
  function paintHair(P, base, hi) {
    P.fill('hair', { c: base, r: .58, m: 0, h: .5 });
    const R = REGPX.hair, g = P.cvs;
    for (let i = 0; i < 220; i++) {
      const u = Math.random(), l = hi && Math.random() < .5;
      P.line('hair', { c: l ? hi : '#000000', a: .05 + Math.random() * .12, h: l ? .58 : .42 }, .8 + Math.random() * 1.2, P.poly([[u, 0], [u + (Math.random() - .5) * .04, 1]]));
    }
  }
  function paintHand(P, c, r = .55) { P.fill('hand', { c, r, m: 0, h: .5 }); P.grain('hand', .1); }

  /* ---- drawn anatomy: ink lines with a soft shadow under each, like an inked comic panel ---- */
  function inkBody(P, K, ink, o = {}) {
    const fem = K.b.fem, a = o.a != null ? o.a : .8, T = p => [p[0], K.tv(p[1])];
    const ln = (rg, pts, w = 2.4, sh = 1) => {
      if (sh) P.line(rg, { c: ink, a: .22 * a, blur: 5 }, w * 5, P.poly(pts, false, true));
      P.line(rg, { c: ink, a }, w, P.poly(pts, false, true));
    };
    const both = (rg, pts, w, sh) => { ln(rg, pts, w, sh); ln(rg, pts.map(p => [1 - p[0], p[1]]), w, sh); };
    const tor = (pts, w, sh) => both('torso', pts.map(T), w, sh);
    if (!o.noTorso) {
      if (fem) {
        tor([[.6, 1.86], [.565, 1.78], [.525, 1.84]], 1.8); tor([[.56, 1.5], [.565, 1.2], [.55, .9]], 1.4);
        ln('torso', [[.5, 1.5], [.5, .95]].map(T), 1.4); tor([[.63, .72], [.58, .45], [.53, .15]], 1.6);
        ln('torso', [[.002, .7], [.002, 2.2]].map(T), 2); ln('torso', [[.998, .7], [.998, 2.2]].map(T), 2); tor([[.9, 2.35], [.86, 2.1], [.93, 1.9]], 1.6);
      } else {
        tor([[.675, 2.28], [.645, 1.98], [.6, 1.82], [.54, 1.8], [.507, 1.92]], 3);               // pectoral shelf
        ln('torso', [[.5, 2.45], [.5, 1.85], [.5, 1.2], [.5, .5]].map(T), 2.2);                    // sternum, linea alba
        for (const d of [1.57, 1.36, 1.15]) tor([[.503, d], [.535, d - .02], [.565, d + .05]], 1.8);
        tor([[.572, 1.72], [.578, 1.35], [.57, .95], [.555, .7]], 1.8);                             // rectus edge
        for (let i = 0; i < 3; i++) tor([[.6 + i * .012, 1.7 - i * .15], [.63 + i * .008, 1.62 - i * .15], [.66, 1.68 - i * .15]], 1.6);  // serratus
        tor([[.655, .92], [.6, .62], [.545, .25]], 2.4);                                            // hip line
        tor([[.52, 2.6], [.58, 2.53], [.66, 2.56]], 1.8);                                           // collarbone
        ln('torso', [[.002, .5], [.002, 2.7]].map(T), 3); ln('torso', [[.998, .5], [.998, 2.7]].map(T), 3);
        tor([[.93, 2.45], [.87, 2.3], [.85, 2.05], [.91, 1.9], [.97, 2.05]], 2); tor([[.76, 1.9], [.82, 1.5], [.93, 1.05]], 2.2);
        tor([[.88, .62], [.93, .5], [.99, .42]], 2);
      }
    }
    const k = fem ? .6 : 1;
    if (!o.noArm) { ln('arm', [[.52, .42], [.62, .27], [.74, .2], [.86, .27], [.98, .42]].map(p => [p[0], 1 - p[1] - .12]), 2.4 * k); ln('arm', [[.63, .52], [.655, .35], [.64, .14]], 2 * k); ln('arm', [[.86, .5], [.9, .34], [.87, .2]], 1.8 * k); }
    if (!o.noFore) { ln('fore', [[.6, .92], [.63, .68], [.58, .42]], 1.8 * k); ln('fore', [[.33, .88], [.36, .65], [.42, .45]], 1.6 * k); }
    if (!o.noThigh) { ln('thigh', [[.44, .82], [.52, .5], [.6, .24]], 2 * k); ln('thigh', [[.4, .26], [.42, .15], [.5, .12], [.58, .15], [.62, .27]], 2 * k); ln('thigh', [[.73, .75], [.75, .45], [.7, .2]], 1.8 * k); ln('thigh', [[.97, .7], [.98, .3]], 1.8 * k); }
    if (!o.noShin) { ln('shin', [[.44, .9], [.5, .84], [.56, .9]], 2 * k); ln('shin', [[.08, .72], [.12, .56], [.22, .52]], 2 * k); ln('shin', [[.93, .74], [.88, .6], [.8, .56]], 2 * k); }
  }

  /* ---- comic look: three-step light, hard rim, a drawn highlight on metal and gloss, ink outline ---- */
  const RAMP = (() => { const n = 32, d = new Uint8Array(n); for (let i = 0; i < n; i++) { const x = (i + .5) / n; d[i] = x < .5 ? 60 : x < .6 ? 150 : 255; } const t = new THREE.DataTexture(d, n, 1, THREE.LuminanceFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
  function celMaterial(o, orm, lining) {
    const m = new THREE.MeshToonMaterial(Object.assign({ gradientMap: RAMP, vertexColors: true }, o));
    m.onBeforeCompile = s => {
      s.uniforms.uOrm = { value: orm }; s.uniforms.uLin = { value: col(lining || '#333333') };
      s.fragmentShader = 'uniform sampler2D uOrm;\nuniform vec3 uLin;\n' + s.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>' + (lining ? '\nif (!gl_FrontFacing) diffuseColor.rgb = uLin;' : ''))
        .replace('gl_FragColor = vec4( outgoingLight', `
          vec3 cN = normalize(normal), cV = normalize(vViewPosition), cO = texture2D(uOrm, vUv).rgb;
          float cR = 1. - saturate(dot(cN, cV)), sun = 0.; vec3 sunC = vec3(0.);
          #if NUM_DIR_LIGHTS > 0
            vec3 cL = directionalLights[0].direction; sunC = directionalLights[0].color * .32;
            vec3 cH = normalize(cL + cV); float nh = saturate(dot(cN, cH)), lit = step(.02, dot(cN, cL));
            float gl = smoothstep(.0, .02, nh - mix(.985, .93, cO.g)) * lit * (1. - smoothstep(.45, .6, cO.g));
            sun = gl * mix(.22, .5, cO.b);
            float up = cN.y * .5 + .5, bandM = smoothstep(.60, .62, up) * (1. - smoothstep(.70, .72, up)) + smoothstep(.2, .22, up) * (1. - smoothstep(.27, .29, up)) * .5;
            outgoingLight += diffuseColor.rgb * sunC * bandM * cO.b * .7;
            outgoingLight += sunC * step(.72, cR) * step(-.15, dot(cN, cL)) * .16 * mix(diffuseColor.rgb + .15, vec3(1.), .25);
          #endif
          outgoingLight += sunC * sun;
          gl_FragColor = vec4( outgoingLight`);
    };
    m.customProgramCacheKey = () => 'cel' + (lining ? 1 : 0);
    return m;
  }
  function inkMaterial(skinned, color) {
    const m = new THREE.MeshBasicMaterial({ color: col(color || '#0b0a10'), side: THREE.BackSide });
    m.skinning = skinned;
    m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', 'float iD = -(modelViewMatrix * vec4(position, 1.)).z;\nvec3 transformed = position + normal * clamp(iD * .0017, .0035, .035);'); };
    m.customProgramCacheKey = () => 'ink';
    return m;
  }

  /* ---- assemble rig ---- */
  const built = [];
  A.buildHero = D => {
    // free GPU textures of rigs that left the scene
    for (let i = built.length - 1; i >= 0; i--) if (!built[i].root.parent) { built[i].tex.forEach(t => t.dispose()); built.splice(i, 1); }
    const K = buildBody(D), L = D.look, P = K.P, J = K.J;
    if (L.paint) L.paint(P, K);
    const tc = texOf(P.cvs.c, true), th = texOf(P.cvs.h), to = texOf(P.cvs.o), te = texOf(P.cvs.e, true);
    const mat = celMaterial({ map: tc, bumpMap: th, bumpScale: L.bumpScale || .006, emissiveMap: te, emissive: new THREE.Color(1, 1, 1) }, to);
    mat.skinning = true;
    // skeleton
    const root = new THREE.Group(); root.name = D.id;
    const bones = {}, list = [];
    for (const n of BONES) {
      const bo = new THREE.Bone(); bo.name = n; bones[n] = bo; list.push(bo);
      if (n[0] === 'x') continue;
      const par = PARENT[n], pos = J[n];
      if (par) { bo.position.copy(pos).sub(J[par]); bones[par].add(bo); } else { bo.position.copy(pos); root.add(bo); }
    }
    // extras (ponytail, tail...): attach x0..x2 where the look asks
    const extras = [];
    (K.extras || []).forEach((e, i) => { const bo = bones['x' + i]; bo.position.copy(e.pos).sub(J[e.parent]); bones[e.parent].add(bo); extras.push(bo); });
    for (let i = (K.extras || []).length; i < 3; i++) bones.hips.add(bones['x' + i]);
    const geo = K.B.geo(true);
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    root.add(mesh);
    const ink = new THREE.SkinnedMesh(geo, inkMaterial(true, L.ink)); ink.frustumCulled = false; root.add(ink);
    root.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(list)); ink.bind(mesh.skeleton, mesh.bindMatrix);
    // hands
    const hand = S => { const o = new THREE.Object3D(); o.name = 'hand' + S; const d = new V3().subVectors(J['wrist' + S], J['elbow' + S]).normalize(); o.position.copy(d).multiplyScalar(.2 * K.h * (K.b.hand || 1)); o.position.x += (S === 'L' ? -1 : 1) * .02 * K.h; bones['wrist' + S].add(o); return o; };
    const rig = { root, mesh, height: D.height, footY: -K.y0, headY: K.HC.y, handL: hand('L'), handR: hand('R'), extras, tris: geo.index.count / 3 };
    for (const n of BONES) { bones[n].userData.rest = bones[n].position.clone(); if (n[0] !== 'x') rig[n] = bones[n]; }
    // cape
    if (K.cape) {
      const cm = celMaterial({ map: tc, side: THREE.DoubleSide }, to, K.cape.lining || '#333333');
      const cg = K.cape.B.geo(false);
      const cape = new THREE.Mesh(cg, cm); cape.castShadow = true; cape.frustumCulled = false;
      cape.position.copy(K.cape.pos).sub(J.chest); bones.chest.add(cape);
      rig.cape = cape; rig.capeBase = Float32Array.from(cg.attributes.position.array);
    }
    built.push({ root, tex: [tc, th, to, te] });
    return rig;
  };

  /* =================== costume helpers =================== */
  // conform a flat shape (x,y metres; z thickness) to the torso surface around (θc, tc)
  function conformTorso(K, geo, thc, tc, off) {
    const pa = geo.attributes.position, q = [0, 0, 0], q2 = [0, 0, 0], yc = K.torsoY(tc);
    K.torsoF(thc, tc, q);
    const R = Math.hypot(q[0], q[2]);
    for (let k = 0; k < pa.count; k++) {
      const x = pa.getX(k), y = pa.getY(k), z = pa.getZ(k);
      const th = thc + x / R, t = K.torsoT(yc + y);
      K.torsoF(th, t, q2, off + z);
      pa.setXYZ(k, q2[0], q2[1], q2[2]);
    }
    geo.computeVertexNormals();
    return geo;
  }
  const shapeOf = pts => new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1])));
  const extrude = (pts, depth, bev = .004, seg = 2) => { const g = new THREE.ExtrudeGeometry(shapeOf(pts), { depth, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: seg, curveSegments: 6 }); return g; };
  // band around a limb (K['UAL'] etc.) for both sides
  function limbBand(K, key, ta, tb, off, o) {
    for (const S of ['L', 'R']) {
      const LB = K[key + S]; const g = band(LB.D.F, ta, tb, off, o.nu || 24, o.nv || 6);
      K.B.add(g, Object.assign({ m: LB.M }, o, { w: typeof o.w === 'function' ? p => o.w(p, S) : o.w ? o.w + S : null }));
    }
  }

  // plate on a loft surface: θ range [a0,a1], t range [b0(θ), b1(θ)], raised `off` metres with tapered edges
  function patch(F, a0, a1, b0, b1, off, nu, nv, edge = .12, prof, uvmap) {
    const B0 = typeof b0 === 'function' ? b0 : () => b0, B1 = typeof b1 === 'function' ? b1 : () => b1;
    const g = surf(nu, nv, (u, v, q) => {
      const th = lerp(a0, a1, u), t = lerp(B0(th), B1(th), v), e = Math.min(u, 1 - u, v, 1 - v);
      F(th, t, q, off * (prof ? prof(u, v) : 1) * Math.pow(sstep(0, edge, e), .5) + .0015);
    }, { open: true });
    if (uvmap) { const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) { const u = uv.getX(k), v = uv.getY(k), th = lerp(a0, a1, u), r = uvmap(th, lerp(B0(th), B1(th), v)); uv.setXY(k, r[0], r[1]); } }
    return g;
  }
  const torsoUV = K => (th, t) => [wrapA(th) / TAU + .5, K.tv(t)];
  const limbUV = D => (th, t) => [wrapA(th) / TAU + .5, (t - D.t0) / (D.t1 - D.t0)];
  // cape sheet hanging from its top edge (cape-local space, top at y = 0); front face looks backwards (−Z)
  function capeSheet(K, o) {
    const h = K.h, wT = o.wTop, wB = o.wBot, L = o.len, B = new Bld(), hw = .84 * K.b.wid * h, hd = .43 * K.b.dep * h, pos = new V3(0, K.torsoY(o.d || 2.5), 0);
    const g = surf(o.nu || 30, o.nv || 30, (u, v, q) => {
      const s = u * 2 - 1, w = lerp(wT, wB, Math.pow(v, .8)) / 2, x0 = Math.min(.985, abs(s) * wT / 2 / hw);
      const zb = -hd * Math.pow(1 - Math.pow(x0, 2.3), 1 / 2.3) - (o.off || .08) * h, fall = sstep(.05, .55, v);
      const fold = o.fold ? cos(s * PI * o.fold) : 0;
      q[0] = s * w + (o.fold ? .035 * h * sin(s * PI * o.fold) * sstep(.1, .8, v) : 0);
      q[1] = -v * L * (o.rag ? 1 - o.rag * (.5 + .5 * sin(u * 37.1) * sin(u * 13.7 + 1)) * sstep(.6, 1, v) : 1);
      q[2] = lerp(zb, -hd - .2 * h, fall * (1 - .35 * abs(s))) + fold * .055 * h * sstep(.03, .6, v);
    }, { keep: true, open: true });
    B.add(g, { rg: 'cape', w: 'chest' });
    return { B, pos, lining: o.lining };
  }
  // thick roll of cloth or fur over the cape's top edge, from collarbone to collarbone behind the neck
  function mantle(K, o) {
    const q = [0, 0, 0], pts = [], h = K.h, e = o.end || .75;
    for (let i = 0; i <= 14; i++) { const th = lerp(e, TAU - e, i / 14), k = abs(i / 7 - 1); K.torsoF(th, lerp(o.d || 2.62, (o.d || 2.62) - (o.drop || .1), k * k), q, .02); pts.push(new V3(q[0], q[1], q[2])); }
    const cr = new THREE.CatmullRomCurve3(pts), r = (o.r || .1) * h;
    if (!o.fur) { K.B.add(new THREE.TubeGeometry(cr, 48, r, 10, false), { sw: S_('cloth'), c: o.c, w: K.torsoW }); for (const t of [0, 1]) { const p = cr.getPoint(t); K.B.add(new THREE.SphereGeometry(r, 10, 8), { m: MAT(p.x, p.y, p.z), sw: S_('cloth'), c: o.c, w: K.torsoW }); } return; }
    for (let i = 0; i < o.fur; i++) {
      const t = (i + .5) / o.fur, p = cr.getPoint(t), out = new V3(p.x, 0, p.z).normalize(), l = r * (1.5 + Math.random() * 1.3), jx = (Math.random() - .5) * r * 1.6;
      const p0 = p.clone().add(new V3(0, r * .5 + jx * .4, 0));
      K.B.add(strand([p0, p0.clone().addScaledVector(out, l * .6).add(new V3(jx * .3, r * .25, 0)), p0.clone().addScaledVector(out, l * .95).add(new V3(jx, -l * .9, 0))], r * .75, r * .4, 6, 6, .7), { sw: S_('hair'), c: o.cs[i % o.cs.length], w: K.torsoW });
    }
  }
  // cloth panel hanging from the belt, front (1) or back (−1)
  function tabard(K, o) {
    const h = K.h, q0 = [0, 0, 0], side = o.side || 1; K.torsoF(side > 0 ? 0 : PI, .35, q0, .02);
    const zt = q0[2], yt = K.torsoY(o.d || .8), L = o.len * h;
    const w = p => { const k = sstep(yt - .1 * h, yt - L * .7, p.y) * .5, r = sstep(-.35 * h, .35 * h, p.x); return [['hips', 1 - k], ['hipL', k * r], ['hipR', k * (1 - r)]]; };
    const mk = (grow, c, lift, sw) => K.B.add(surf(14, 16, (u, v, q) => {
      const s = u * 2 - 1, front = v < .5, t = front ? v * 2 : (1 - v) * 2, wd = lerp(o.w0, o.w1, t) * h / 2 + grow, tip = o.point ? o.point * h * (1 - abs(s)) * sstep(.75, 1, t) : 0;
      K.torsoF(side > 0 ? 0 : PI, lerp(o.d || .8, .3, Math.min(1, t * 2.2)), q0, .012);
      const bulge = lerp(q0[2], zt + side * .02 * h, sstep(.2, .6, t));
      q[0] = s * wd; q[1] = yt - t * L - tip - grow * t; q[2] = bulge - side * (s * s * .1 * h) + side * ((front ? .012 : -.004) * h + lift) + side * .018 * h * cos(s * PI * 2.5) * t;
    }), { sw: S_(sw || 'cloth'), c, w });
    if (o.trim) mk(.035 * h, o.trim, 0, o.trimSw || 'dmetal');
    mk(0, o.c, o.trim ? .008 * h : 0);
  }
  // boxy pouch or plate conformed to the torso
  const box = (w, d) => [[-w, -d], [w, -d], [w, d], [-w, d]];
  function pouch(K, th, t, w, d, c, o = {}) {
    const h = K.h; K.B.add(conformTorso(K, extrude(box(w * h, d * h), (o.dep || .05) * h, .012 * h), th, t, .012), { sw: S_(o.sw || 'leather'), c, w: K.torsoW });
    if (o.flap) K.B.add(conformTorso(K, extrude(box(w * h * 1.05, d * h * .35), .02 * h, .008 * h), th, t + d * .55, .012 + (o.dep || .05) * h), { sw: S_('leather'), c: o.flap, w: K.torsoW });
  }
  // flared cuff standing off a limb: t0 (snug) → t1 (flared by `fl` metres)
  function flare(K, key, bone, t0, t1, fl, o) {
    for (const S of ['L', 'R']) {
      const LB = K[key + S];
      K.B.add(surf(28, 10, (u, v, q) => { const out = v < .5, k = out ? v * 2 : (1 - v) * 2, th = (u - .5) * TAU, pt = o.point ? o.point * ga(th, o.pa || 0, .7) : 0; LB.D.F(th, lerp(t0, t1 + (t1 > t0 ? pt : -pt), k), q, .004 + fl * k * k + (out ? .008 : 0)); }), Object.assign({ m: LB.M, w: bone + S }, o));
    }
  }
  function torsoBand(K, ta, tb, off, o) { K.B.add(band(K.torsoF, ta, tb, off, o.nu || 56, o.nv || 6), Object.assign({ w: K.torsoW }, o)); }

  /* =================== the roster =================== */
  const VANGUARD = {
    H: 2.05, nh: 7.3,
    build: { sh: .95, hw: .36, ao: .1, wid: 1.02, dep: .98, bulk: 1.05, limb: .97, leg: .9, neck: .27, head: 1.1 },
    skin: '#d9a07a', hairC: '#16110d', eyes: '#4a6b8c',
    face: { jaw: .97, chin: .76, chinZ: .7, brow: .75, cheek: .5, nose: 1, lips: .95, jawDef: .35 },
    hairStyle: 'swept', hairTint: '#ffffff',
    hairLine: [[0, .52], [.45, .5], [.95, .3], [1.3, -.02], [1.45, -.16], [1.75, -.12], [2.3, -.42], [PI, -.52]],
    hairThick: (th, v) => (.6 + 1.6 * g1(th, .15, .9) * sstep(.02, .45, v) * sstep(1, .5, v) + .7 * sstep(.3, 1, v) * (1 - .4 * ga(th, PI, 1))) * Math.pow(sstep(0, .1, v), .7),
    hands: { sw: S_('satin'), c: '#d2602a' },
    hairParts(K, add) {
      // swept volume: locks from the front hairline up and back, drifting to his left
      for (let i = 0; i < 11; i++) {
        const th0 = -.75 + i * .15, ny0 = .5 - .12 * abs(th0);
        const lift = 1.8 + 1.2 * g1(th0, .1, .5);
        const pts = [K.hairPt(th0, ny0 - .02, .3), K.hairPt(th0 * .95 + .1, .72, lift + .6), K.hairPt(th0 * .7 + .25, .93, lift), K.hairPt(PI - th0 * .6 - .2, .8, lift * .6), K.hairPt(PI - th0 * .5 - .25, .5, .5)];
        add(pts, 1.7 + .4 * g1(th0, 0, .5), .6, { nu: 8, nv: 14, taper: .7 });
      }
      for (const s of [1, -1]) for (let i = 0; i < 3; i++) { // side locks combed back
        const th0 = s * (1.0 + i * .25), ny0 = .26 - i * .14;
        add([K.hairPt(th0, ny0, .2), K.hairPt(th0 + s * .4, ny0 + .12, .9), K.hairPt(th0 + s * .9, ny0 + .15, .8), K.hairPt(s * 2.6, ny0 + .05, .4)], 1.4, .45, { nu: 6, nv: 10 });
      }
    },
    paint(P, K) {
      const navy = '#16404a', navy2 = '#0f2c35', red = '#d2602a', gold = '#e6d6ae';
      const S = { c: navy, r: .62, m: 0, h: .5 };
      // torso (coordinates: u around, d = head heights above the crotch)
      const T = (u, d) => [u, K.tv(d)], TP = pts => pts.map(p => T(p[0], p[1]));
      P.fill('torso', S);
      for (const u of [.25, .75]) P.fill('torso', { c: navy2, r: .7 }, P.poly(TP([[u - .07, .5], [u + .07, .5], [u + .06, 1.9], [u - .06, 1.9]]), true));
      const chest = TP([[0, 3.3], [0, 2.2], [.08, 2.3], [.15, 2.5], [.22, 2.4], [.28, 2.1], [.345, 1.85], [.42, 1.66], [.5, 1.36], [.58, 1.66], [.655, 1.85], [.72, 2.1], [.78, 2.4], [.85, 2.5], [.92, 2.3], [1, 2.2], [1, 3.3]]);
      P.fill('torso', { c: red, r: .42, m: 0, h: .54 }, P.poly(chest, true));
      const edge = chest.slice(1, -1);
      P.pipe('torso', P.poly(edge), { c: gold, r: .3, m: 1 }, 5);
      P.seam('torso', P.poly(edge.map(p => [p[0], p[1] - .025])), '#071a20');
      for (const u of [.43, .57]) P.seam('torso', P.poly(TP([[u, .2], [u + (u - .5) * .2, .7], [u + (u - .5) * .1, 1.5]]), false, true), '#071a20');
      for (const u of [.18, .32, .68, .82]) P.seam('torso', P.poly(TP([[u, -.1], [u, 1.95]])), '#071a20');
      P.seam('torso', P.poly(TP([[.995, -.1], [.995, 2.2]])), '#071a20'); P.seam('torso', P.poly(TP([[.005, -.1], [.005, 2.2]])), '#071a20');
      // belt
      P.fill('torso', { c: '#0d2229', r: .45, h: .62 }, P.rect(0, K.tv(.86), 1, K.tv(1.0)));
      P.pipe('torso', P.hl(K.tv(.86)), { c: gold, r: .3, m: 1 }, 3); P.pipe('torso', P.hl(K.tv(1.0)), { c: gold, r: .3, m: 1 }, 3);
      P.weave('torso', .06); P.grain('torso', .03);
      // arms: red shoulder caps with gold edge, gauntlets
      P.fill('arm', S); P.fill('arm', { c: red, r: .42, h: .54 }, P.rect(0, -.1, 1, .27));
      P.pipe('arm', P.hl(.27), { c: gold, r: .3, m: 1 }, 4); P.seam('arm', P.vl(.25), '#071a20'); P.seam('arm', P.vl(.02), '#071a20');
      P.weave('arm', .06);
      P.fill('fore', S); P.fill('fore', { c: red, r: .5, h: .54 }, P.rect(0, .52, 1, 1.1));
      P.pipe('fore', P.hl(.52), { c: gold, r: .3, m: 1 }, 4); P.seam('fore', P.vl(.25, 0, .5), '#071a20');
      for (const v of [.7, .8, .9]) P.seam('fore', P.hl(v), '#8a3b15', 1.4);
      P.weave('fore', .06);
      // legs
      P.fill('thigh', S); for (const u of [.25, .75]) P.seam('thigh', P.vl(u), '#071a20');
      P.weave('thigh', .06);
      P.fill('shin', S); P.fill('shin', { c: red, r: .42, h: .54 }, P.poly([[-.1, .4], [.35, .36], [.5, .3], [.65, .36], [1.1, .4], [1.1, 1.1], [-.1, 1.1]], true));
      P.pipe('shin', P.poly([[-.1, .4], [.35, .36], [.5, .3], [.65, .36], [1.1, .4]]), { c: gold, r: .3, m: 1 }, 4);
      P.fill('shin', { c: navy2, r: .5, h: .58 }, P.ell(.5, .1, .16, .1));
      P.weave('shin', .06);
      P.fill('foot', { c: red, r: .42, m: 0, h: .5 }); P.fill('foot', { c: '#1a1416', r: .8 }, P.rect(-.1, -.1, .2, 1.1)); P.fill('foot', { c: '#1a1416', r: .8 }, P.rect(.8, -.1, 1.1, 1.1));
      P.seam('foot', P.vl(.2), '#000'); P.seam('foot', P.vl(.8), '#000'); P.seam('foot', P.vl(.5, .3, .8), '#7c3411');
      // ivory racing panels down the flanks and outer legs
      const iv = { c: '#efe9da', r: .6, m: 0, h: .54 };
      for (const sd of [1, -1]) {
        const X = u => .5 + sd * u;
        const fl = TP([[X(.165), 1.72], [X(.2), 1.9], [X(.25), 1.95], [X(.235), 1.02], [X(.175), 1.02], [X(.185), 1.4]]);
        P.fill('torso', iv, P.poly(fl, true)); P.pipe('torso', P.poly(fl, true), { c: gold, r: .3, m: 1 }, 2.5);
        const hp2 = TP([[X(.2), .86], [X(.27), .86], [X(.25), -.1], [X(.21), -.1]]); P.fill('torso', iv, P.poly(hp2, true));
      }
      const st = [[.7, 1.1], [.8, 1.1], [.77, .5], [.7, .08], [.66, .08], [.7, .5]]; P.fill('thigh', iv, P.poly(st, true, true)); P.line('thigh', { c: gold, r: .3, m: 1 }, 2.5, P.poly(st, true, true));
      P.fill('thigh', { c: navy2, r: .6 }, P.poly([[.34, .2], [.5, .28], [.66, .2], [.6, -.1], [.4, -.1]], true));
      inkBody(P, K, '#061215');
      paintHand(P, '#ffffff', .5);
      paintSkin(P, K.L, K.L.face); paintEye(P, K.L.eyes); paintHair(P, '#18120e', '#4a3a2c');
      paintNeck(P, K.L.skin, { c: red, r: .42 }, .5, .6, { c: gold, r: .3, m: 1 }, 4);
    },
    parts(K) {
      const h = K.h, gold = '#e6d6ae', B = K.B;
      // gold chevron emblem, extruded and conformed to the chest
      const s = .95 * h;
      const chev = [[-.5, .3], [-.3, .3], [0, -.02], [.3, .3], [.5, .3], [0, -.3]].map(p => [p[0] * s * .8, p[1] * s * .8]);
      B.add(conformTorso(K, extrude(chev, .006, .004), 0, 2.18, .002), { sw: S_('metal'), c: gold, w: K.torsoW });
      // belt band + buckle
      torsoBand(K, .865, .995, .006, { rg: 'torso' });
      const bk = [[-.09, -.055], [.09, -.055], [.09, .055], [-.09, .055]].map(p => [p[0] * h, p[1] * h]);
      B.add(conformTorso(K, extrude(bk, .008, .004), 0, .93, .006), { sw: S_('metal'), c: gold, w: K.torsoW });
      const bk2 = [[-.13, .07], [-.07, .07], [0, -.01], [.07, .07], [.13, .07], [0, -.08]].map(p => [p[0] * h * .5, p[1] * h * .5]);
      B.add(conformTorso(K, extrude(bk2, .004, .002), 0, .93, .016), { sw: S_('metal'), c: '#8c3b14', w: K.torsoW });
      // gauntlet cuffs and boot tops
      flare(K, 'FA', 'elbow', .6, .4, .03, { sw: S_('satin'), c: '#d2602a', point: .12, pa: PI / 2 });
      flare(K, 'SH', 'knee', .42, .24, .03, { sw: S_('satin'), c: '#d2602a', point: .1 });
      for (const S of ['L', 'R']) {
        const FA = K['FA' + S], SH = K['SH' + S], TH = K['TH' + S], el = 'elbow' + S, kn = 'knee' + S;
        for (let i = 0; i < 3; i++) B.add(patch(FA.D.F, .75, 2.4, .56 + i * .13, .66 + i * .13, .014, 10, 4, .2), { m: FA.M, sw: S_('metal'), c: gold, w: el });
        B.add(patch(SH.D.F, -.45, .45, th => .44 - .1 * (1 - abs(th) / .45), th => .56 - .1 * (1 - abs(th) / .45), .024, 14, 6, .12), { m: SH.M, sw: S_('metal'), c: gold, w: kn });
        B.add(patch(TH.D.F, -.85, .85, .9, 1.06, .018, 12, 6, .2), { m: TH.M, sw: S_('satin'), c: '#0f2c35', w: kn });
        B.add(band(K['UA' + S].D.F, .25, .29, .009, 28, 4), { m: K['UA' + S].M, sw: S_('metal'), c: gold, w: 'shoulder' + S });
      }
      { // stand-up collar, open at the throat
        const yb = K.torsoY(2.72), z0 = K.J.neck.z + .02 * h;
        B.add(surf(30, 8, (u, v, q) => { const th = (u - .5) * (TAU - 1.1) + PI, out = v < .5, t = out ? v * 2 : (1 - v) * 2, bk = .5 - .5 * cos(th), r = (.36 + .06 * t) * h + (out ? .02 * h : 0); q[0] = sin(th) * r; q[1] = yb + t * (.3 + .14 * bk) * h - .06 * h * cos(th); q[2] = cos(th) * r * .95 + z0; }, { open: true }), { sw: S_('satin'), c: '#d2602a', cf: (p, u, v, o) => abs(v - .5) < .14 ? o.copy(col(gold)) : null, w: p => [['chest', .8], ['neck', .2]] });
      }
    },
  };


  /* ---- Warden: veteran caped warrior. Charcoal suit, bronze plate, forest-green cape, grey crop and short boxed beard ---- */
  const WARDEN = {
    H: 2.18, nh: 7.4,
    build: { sh: 1.04, hw: .38, ao: .12, wid: 1.13, dep: 1.06, bulk: 1, limb: 1.06, leg: .92, neck: .31, trap: 1.25, head: 1.08 },
    skin: '#c98f6c', hairC: '#6f6a64', browC: '#5a544e', eyes: '#5d6f5a',
    face: { jaw: .95, chin: .72, chinZ: .45, brow: .85, cheek: .65, nose: 1.12, noseW: 1.1, lips: .8, jawDef: .3, socket: 1.25, lid: .4, lidUp: .16 },
    hairStyle: 'crop', hairTint: '#ffffff',
    hairLine: [[0, .46], [.35, .44], [.62, .33], [.85, .36], [1.3, -.02], [1.45, -.15], [1.75, -.12], [2.3, -.42], [PI, -.5]],
    hairThick: (th, v) => (.45 + .35 * sstep(.2, 1, v)) * Math.pow(sstep(0, .12, v), .7),
    hands: { sw: S_('leather'), c: '#2b2521' },
    stubble: '#6b645c', stubbleA: .25,
    faceExtra(P, hp) {
      const ln = { c: '#7a4a35', a: .35, h: .35, blur: .6 };
      for (const v of [.5, .44, .38]) P.line('head', ln, 1.2, P.poly([hp(-.5, v), hp(-.2, v + .02), hp(.2, v + .02), hp(.5, v)], false, true));
      for (const s of [1, -1]) {
        for (let k = 0; k < 3; k++) P.line('head', ln, 1, P.poly([hp(s * .58, .06 - k * .05), hp(s * .7, .03 - k * .07)]));
        P.line('head', { c: '#7a4a35', a: .4, h: .3, blur: 1 }, 2, P.poly([hp(s * .2, -.3), hp(s * .33, -.42), hp(s * .4, -.56)], false, true));
        P.line('head', ln, 1, P.poly([hp(s * .25, -.03), hp(s * .4, -.06)]));
      }
      P.line('head', { c: '#8a5a45', a: .6, h: .62 }, 1.6, P.poly([hp(.43, .23), hp(.5, .1), hp(.55, -.02)]));   // old scar through the left brow
    },
    hairParts(K, add) {
      // short boxed beard following the jaw, plus a trimmed moustache joined at the corners
      const top = plin([[0, -.64], [.3, -.62], [.48, -.5], [.8, -.32], [1.25, -.12], [1.5, -.02]]);
      const bg = surf(30, 12, (u, v, q) => {
        const th = lerp(-1.52, 1.52, u), ny0 = top(abs(th)), ny = lerp(ny0, -.985, v);
        const t = (.35 + .75 * sstep(0, .5, v) + .35 * g1(th, 0, .5) * v) * Math.pow(sstep(0, .15, v), .6) * (1 - .6 * sstep(1.3, 1.52, abs(th)));
        const p = K.surfPt(th, ny, t); q[0] = p.x; q[1] = p.y; q[2] = p.z;
      }, { open: true });
      K.B.add(bg, { m: K.HM, rg: 'hair', c: '#c4beb6', w: 'head' });
      add([K.surfPt(-.46, -.6, .15), K.surfPt(-.3, -.5, .32), K.surfPt(0, -.465, .38), K.surfPt(.3, -.5, .32), K.surfPt(.46, -.6, .15)], .55, .3, { nu: 6, nv: 12, taper: .4, c: '#bdb7af' });
    },
    paint(P, K) {
      const suit = '#272b2e', suit2 = '#1d2023', bronze = '#a77a45', green = '#1f4a3a';
      const S = { c: suit, r: .7, m: 0, h: .5 }, T = (u, d) => [u, K.tv(d)];
      P.fill('torso', S);
      // quilted padding visible at the sides and waist
      for (let i = -12; i < 24; i++) { P.line('torso', { h: .38, blur: .8, c: suit2, a: .6 }, 1.4, P.poly([T(i * .05, -.1), T(i * .05 + .5, 3.2)])); P.line('torso', { h: .38, blur: .8, c: suit2, a: .6 }, 1.4, P.poly([T(i * .05, 3.2), T(i * .05 + .5, -.1)])); }
      P.fill('torso', { c: '#2d2620', r: .5, h: .6 }, P.rect(0, K.tv(.84), 1, K.tv(1.04)));   // leather belt
      for (let i = 0; i < 16; i++) P.fill('torso', { c: bronze, r: .35, m: 1, h: .75 }, P.ell((i + .5) / 16, K.tv(.94), .006, .006));
      P.weave('torso', .05); P.grain('torso', .04);
      P.fill('arm', S); P.seam('arm', P.vl(.25), suit2); P.weave('arm', .05);
      P.fill('fore', S); P.fill('fore', { c: '#2b2521', r: .5, h: .5 }, P.rect(0, .8, 1, 1.1)); P.weave('fore', .05);
      P.fill('thigh', S); for (const u of [.25, .75]) P.seam('thigh', P.vl(u), suit2);
      for (let i = 0; i < 8; i++) P.seam('thigh', P.hl(.3 + i * .07, .4, .6), suit2, 1.2);
      P.weave('thigh', .05);
      P.fill('shin', S); P.fill('shin', { c: '#2b2521', r: .5, h: .5 }, P.rect(0, .45, 1, 1.1)); P.weave('shin', .05);
      P.fill('foot', { c: '#2b2521', r: .5, m: 0, h: .5 }); P.fill('foot', { c: '#141110', r: .8 }, P.rect(-.1, -.1, .2, 1.1)); P.fill('foot', { c: '#141110', r: .8 }, P.rect(.8, -.1, 1.1, 1.1));
      P.seam('foot', P.vl(.2), '#000'); P.seam('foot', P.vl(.8), '#000'); P.grain('foot', .08);
      paintHand(P, '#ffffff', .5);
      // bronze plate (misc swatch area is shared: plates use the 'hand' region? no — plates use their own swatch)
      // cape: weathered green wool with a bronze-thread hem
      P.fill('cape', { c: green, r: .85, m: 0, h: .5 });
      for (let i = 0; i < 40; i++) P.line('cape', { c: '#000', a: .06 + Math.random() * .08, h: .44 }, 2 + Math.random() * 4, P.vl(Math.random()));
      P.fill('cape', { c: '#5b4a24', r: .5, m: .5, h: .6 }, P.rect(-.1, .0, 1.1, .04));
      P.line('cape', { c: '#a77a45', r: .35, m: 1, h: .75 }, 2, P.hl(.05)); P.line('cape', { c: '#a77a45', r: .35, m: 1, h: .75 }, 2, P.hl(.08));
      P.line('cape', { h: .3, blur: 2 }, 3, P.hl(.97));
      P.weave('cape', .04);
      inkBody(P, K, '#0c0d0e', { noTorso: true, noFore: true });
      paintSkin(P, K.L, K.L.face); paintEye(P, K.L.eyes); paintHair(P, '#8b8680', '#c4beb6');
      paintNeck(P, K.L.skin, { c: suit, r: .7 }, .48, .62, { c: bronze, r: .35, m: 1 }, 3);
    },
    parts(K) {
      const h = K.h, B = K.B, bronze = '#8c5f33', dark = '#573a20', MS = S_('metal'), DM = S_('dmetal');
      // cuirass: front and back plates moulded over the chest
      const front = patch(K.torsoF, -1.45, 1.45, th => 1.15 + .15 * abs(th), th => 2.72 - .25 * sstep(.6, 1.45, abs(th)), .02, 32, 18, .08);
      B.add(front, { sw: MS, c: bronze, cf: (p, u, v, o) => (Math.min(u, 1 - u, v, 1 - v) < .035 ? o.copy(col(dark)) : null), w: K.torsoW });
      const back = patch(K.torsoF, PI - 1.35, PI + 1.35, 1.3, th => 2.62, .016, 26, 12, .08);
      B.add(back, { sw: DM, c: bronze, w: K.torsoW });
      // ab lames under the cuirass
      for (let i = 0; i < 3; i++) B.add(patch(K.torsoF, -1.2, 1.2, 1.12 - i * .1 - .1, 1.2 - i * .1, .014 - i * .002, 28, 3, .15), { sw: DM, c: i % 2 ? dark : bronze, w: K.torsoW });
      // tower-shield crest
      const s = h * .5;
      const crest = [[-.2, .26], [.2, .26], [.22, -.02], [0, -.3], [-.22, -.02]].map(p => [p[0] * s, p[1] * s]);
      B.add(conformTorso(K, extrude(crest, .005, .003), 0, 2.1, .02), { sw: DM, c: '#2c3a33', w: K.torsoW });
      const tower = [[-.06, .2], [-.02, .2], [-.02, .15], [.02, .15], [.02, .2], [.06, .2], [.06, -.12], [0, -.2], [-.06, -.12]].map(p => [p[0] * s, p[1] * s]);
      B.add(conformTorso(K, extrude(tower, .004, .002), 0, 2.1, .028), { sw: MS, c: '#d9a95e', w: K.torsoW });
      // pauldrons: three overlapping lames over each deltoid
      for (let i = 0; i < 3; i++) limbBandPatch(K, 'UA', -.6, PI + .6, -.2 + i * .14, .06 + i * .14, .024 - i * .003, i % 2 ? dark : bronze);
      // bracers and greaves
      for (const S of ['L', 'R']) {
        const FA = K['FA' + S], SH = K['SH' + S];
        B.add(band(FA.D.F, .38, .9, .012, 24, 8), { m: FA.M, sw: MS, c: bronze, w: 'elbow' + S });
        B.add(band(FA.D.F, .44, .5, .02, 24, 4), { m: FA.M, sw: DM, c: dark, w: 'elbow' + S });
        B.add(patch(SH.D.F, -1.7, 1.7, .12, .82, .016, 22, 14, .1), { m: SH.M, sw: MS, c: bronze, w: 'knee' + S });
        B.add(patch(K['TH' + S].D.F, -.9, .9, .9, 1.06, .02, 14, 6, .2), { m: K['TH' + S].M, sw: DM, c: dark, w: 'knee' + S });
      }
      torsoBand(K, .84, 1.04, .008, { rg: 'torso' });
      // cape clasps
      for (const sd of [1, -1]) {
        const g = new THREE.CylinderGeometry(.07 * h, .07 * h, .03 * h, 16); g.rotateX(PI / 2);
        B.add(conformTorso(K, g, .62 * sd, 2.7, .03), { sw: MS, c: '#d9a95e', w: K.torsoW });
      }
      K.cape = capeSheet(K, { wTop: 1.62 * h, wBot: 2.7 * h, len: 1.5, fold: 5, lining: '#6b5222' });
      mantle(K, { r: .1, c: '#1b4335', d: 2.62 });
      tabard(K, { side: 1, w0: .42, w1: .5, len: 1.35, point: .22, c: '#1f4a3a', trim: '#8c5f33' });
      for (const sd of [1, -1]) { pouch(K, 1.0 * sd, .92, .1, .1, '#3a2c20', { flap: '#4d3a29' }); pouch(K, 1.45 * sd, .92, .08, .09, '#3a2c20', { flap: '#4d3a29' }); }
      { // round tower-stamped buckle
        const g = new THREE.CylinderGeometry(.15 * h, .16 * h, .05 * h, 24); g.rotateX(PI / 2); B.add(conformTorso(K, g, 0, .93, .02), { sw: MS, c: '#c08a48', w: K.torsoW });
        const g2 = new THREE.CylinderGeometry(.1 * h, .1 * h, .05 * h, 6); g2.rotateX(PI / 2); B.add(conformTorso(K, g2, 0, .93, .034), { sw: DM, c: '#2c3a33', w: K.torsoW });
      }
      flare(K, 'FA', 'elbow', .42, .24, .035, { sw: MS, c: bronze, point: .1, pa: PI / 2 });
      flare(K, 'SH', 'knee', .2, .06, .03, { sw: MS, c: bronze, point: .06 });
    },
  };
  function limbBandPatch(K, key, a0, a1, t0, t1, off, c) {
    for (const S of ['L', 'R']) { const LB = K[key + S]; K.B.add(patch(LB.D.F, a0, a1, t0, t1, off, 20, 6, .12), { m: LB.M, sw: S_('metal'), c, w: p => [['shoulder' + S, .8], ['chest', .2]] }); }
  }


  /* ---- Prism: energy heroine. Indigo suit, pearl panels, cyan hard-light circuitry, hexagonal core, high ponytail ---- */
  const PRISM = {
    H: 1.96, nh: 7.3,
    build: { sh: .76, hw: .36, ao: .1, head: 1.12, wid: 1, dep: 1, bulk: .7, limb: .92, leg: .97, neck: .25, fem: 1, trap: .95, hand: .9, foot: .92, footW: .9, calf: .95 },
    skin: '#7b4c33', hairC: '#0f0d12', browC: '#140f0f', eyes: '#3fe6ff', lash: '#050405', lid: '#6d4230',
    face: { w: .96, earS: .85, jaw: .8, chin: .5, chinZ: .25, brow: .2, cheek: .75, nose: .85, noseW: .92, lips: 1.3, jawDef: 0, socket: .8, eyeS: 1.08, lid: .4, lidUp: .1 },
    lipC: '#6a3328',
    fineBrow: true, hairStyle: 'sleek', hairTint: '#ffffff',
    hairLine: [[0, .56], [.5, .53], [.95, .34], [1.3, .0], [1.45, -.12], [1.75, -.1], [2.3, -.4], [PI, -.5]],
    hairThick: (th, v) => (.35 + .35 * sstep(.3, 1, v) + .4 * g1(th, PI, .9) * sstep(.5, 1, v)) * Math.pow(sstep(0, .1, v), .7),
    hands: { sw: S_('satin'), c: '#c9cfe0', fingers: [[.12, .04, [.19, .12, .1]], [.042, .042, [.21, .13, .1]], [-.036, .04, [.2, .12, .1]], [-.105, .034, [.16, .1, .085]]] },
    faceExtra(P, hp) {
      for (const s of [1, -1]) { // winged liner and a cyan glint on the cheekbone
        P.line('head', { c: '#0a0708', a: .9 }, 1.6, P.poly([hp(s * .2, .075), hp(s * .45, .075), hp(s * .56, .11)], false, true));
        P.fill('head', { c: '#3a2a40', a: .25, blur: 3 }, P.ell(...hp(s * .34, .1), .035, .02));
      }
    },
    hairParts(K, add) {
      const q = [0, 0, 0], r0 = K.surfPt(PI, .62, .2);
      const pts = [r0, r0.clone().add(new V3(0, 2.2, -2.6)), r0.clone().add(new V3(0, -2, -7)), r0.clone().add(new V3(0, -12, -8.5)), r0.clone().add(new V3(0, -22, -7.5)), r0.clone().add(new V3(0, -30, -5.5))];
      const root = r0.clone().applyMatrix4(K.HM);
      K.extras = [{ pos: root, parent: 'head' }];
      const w = p => { const k = sstep(.02, .09, p.distanceTo(root)); return [['head', 1 - k], ['x0', k]]; };
      add(pts, 3.4, 2.8, { nu: 12, nv: 20, taper: .6, w });
      for (const [dx, dz, c] of [[4.2, 1.2, 1], [-4.2, 1.2, 1], [0, -2.6, 1], [2.6, -2, 0], [-2.6, -2, 0], [5.6, 2.4, 0], [-5.6, 2.4, 0]]) add(pts.map((p, i) => p.clone().add(new V3(dx * Math.sin(i / 5 * 2.6), -i * (c ? .5 : -.5), dz * i / 5))), c ? 1.1 : 1.9, c ? .8 : 1.3, Object.assign({ nu: 6, nv: 14, taper: .8, w }, c ? { sw: S_('hair'), c: '#1398ac' } : {}));
      // glowing hair cuff
      const ring = new THREE.TorusGeometry(1.5, .45, 8, 16); ring.rotateX(PI / 2 - .5);
      K.B.add(ring, { m: mul(K.HM, MAT(r0.x, r0.y + .4, r0.z - 1.6)), sw: GLOW(0), c: '#bff8ff', w: 'head' });
      // swept fringe on her right
      for (let i = 0; i < 4; i++) add([K.surfPt(-.15 - i * .12, .55, .3), K.surfPt(-.45 - i * .12, .62, 1.2), K.surfPt(-.95 - i * .1, .42, .9), K.surfPt(-1.25 - i * .06, .15, .4)], 1.5, .45, { nu: 6, nv: 12 });
    },
    paint(P, K) {
      const ind = '#1b1838', ind2 = '#121027', pearl = '#c3c9dd', cy = '#38e8ff', T = (u, d) => [u, K.tv(d)], TP = a => a.map(p => T(p[0], p[1]));
      const S = { c: ind, r: .38, m: 0, h: .5 }, PE = { c: pearl, r: .3, m: 0, h: .56 }, GL = { c: '#c8fbff', e: cy, r: .3, h: .6 };
      P.swatch(GLOW(0), { c: '#ffffff', r: .3, m: 0, e: cy });
      P.swatch(GLOW(1), { c: '#ffffff', r: .3, m: 0, e: '#9ff4ff' });
      // torso: pearl flanks rising into the shoulders, indigo front plunge
      P.fill('torso', S);
      for (const sd of [1, -1]) {
        const u = sd > 0 ? .75 : .25, fl = TP([[u - .1 * sd, -.1], [u - .09 * sd, .9], [u - .14 * sd, 1.7], [u - .2 * sd, 2.4], [u - .15 * sd, 3.2], [u + .17 * sd, 3.2], [u + .16 * sd, 2.2], [u + .1 * sd, 1.2], [u + .06 * sd, -.1]]);
        P.fill('torso', PE, P.poly(fl, true, true));
        P.line('torso', GL, 3, P.poly(fl.slice(0, 5), false, true));
        P.seam('torso', P.poly(fl.slice(4), false, true), '#9aa0b8');
      }
      P.line('torso', GL, 2, P.poly(TP([[.5, -.1], [.5, .8], [.44, 1.3], [.44, 1.75]]), false, true));
      P.line('torso', GL, 2, P.poly(TP([[.5, .8], [.56, 1.3], [.56, 1.75]]), false, true));
      P.line('torso', GL, 1.6, P.poly(TP([[0, .3], [.06, .9], [.0, 1.6], [.06, 2.4]]), false, true));
      P.line('torso', GL, 1.6, P.poly(TP([[1, .3], [.94, .9], [1, 1.6], [.94, 2.4]]), false, true));
      P.fill('torso', { c: ind2, r: .5, h: .58 }, P.rect(0, K.tv(.78), 1, K.tv(.9)));
      P.line('torso', GL, 2, P.hl(K.tv(.84)));
      P.grain('torso', .02);
      // arms: pearl shoulder caps, cyan lines down the outside
      P.fill('arm', S); P.fill('arm', PE, P.rect(0, -.1, 1, .3)); P.line('arm', GL, 2, P.hl(.3)); P.line('arm', GL, 1.6, P.vl(.75, .3, 1.1));
      P.fill('fore', S); P.fill('fore', PE, P.rect(0, .5, 1, 1.1)); P.line('fore', GL, 2, P.hl(.5)); P.line('fore', GL, 1.6, P.vl(.75, -.1, .5));
      for (const v of [.66, .74]) P.line('fore', GL, 1.2, P.hl(v));
      P.fill('thigh', S); P.fill('thigh', PE, P.poly([[.62, -.1], [.88, -.1], [.82, .8], [.7, 1.1], [.66, 1.1]], true, true));
      P.line('thigh', GL, 2, P.poly([[.62, -.1], [.62, .5], [.68, 1.1]], false, true)); P.seam('thigh', P.vl(.25), ind2);
      P.fill('shin', S); P.fill('shin', PE, P.poly([[-.1, .35], [.4, .3], [.5, .2], [.6, .3], [1.1, .35], [1.1, 1.1], [-.1, 1.1]], true));
      P.line('shin', GL, 2, P.poly([[-.1, .35], [.4, .3], [.5, .2], [.6, .3], [1.1, .35]])); P.line('shin', GL, 1.4, P.vl(.5, .35, 1.1));
      P.fill('foot', { c: pearl, r: .3, m: 0, h: .5 }); P.fill('foot', { c: ind, r: .6 }, P.rect(-.1, -.1, .2, 1.1)); P.fill('foot', { c: ind, r: .6 }, P.rect(.8, -.1, 1.1, 1.1));
      P.line('foot', GL, 2, P.vl(.2)); P.line('foot', GL, 2, P.vl(.8));
      inkBody(P, K, '#0a0818', { a: .7 });
      paintHand(P, '#ffffff', .35);
      paintSkin(P, K.L, K.L.face); paintEye(P, K.L.eyes, true); paintHair(P, '#121016', '#3a4a5a');
      paintNeck(P, K.L.skin, { c: ind, r: .38 }, .42, .5, GL, 2);
    },
    parts(K) {
      const h = K.h, B = K.B;
      // hexagonal light core with a pearl bezel
      const hex = r => { const a = []; for (let i = 0; i < 6; i++) a.push([cos(i * PI / 3 + PI / 6) * r, sin(i * PI / 3 + PI / 6) * r]); return a; };
      B.add(conformTorso(K, extrude(hex(.2 * h), .008, .005), 0, 2.2, .008), { sw: S_('gloss'), c: '#2b2658', w: K.torsoW });
      B.add(conformTorso(K, extrude(hex(.13 * h), .008, .003), 0, 2.2, .02), { sw: GLOW(0), c: '#6fe6f7', w: K.torsoW });
      // glowing bracelets and anklets
      limbBand(K, 'FA', .6, .66, .006, { sw: GLOW(1), c: '#c8fbff', w: 'elbow' });
      limbBand(K, 'SH', .62, .66, .006, { sw: GLOW(1), c: '#c8fbff', w: 'knee' });
      // faceted hard-light crystals: shoulders, bracers, shins, hips
      const cry = (M, x, y, z, rx, rz, r, l, w2) => { const g = new THREE.CylinderGeometry(r * .2, r, l, 6, 1).toNonIndexed(); g.computeVertexNormals(); g.translate(0, l / 2, 0); B.add(g, { m: mul(M, MAT(x, y, z, rx, 0, rz)), sw: GLOW(0), c: '#8fe9f7', w: w2 }); };
      const q = [0, 0, 0];
      for (const S of ['L', 'R']) {
        const UA = K['UA' + S], FA = K['FA' + S], SH = K['SH' + S], TH = K['TH' + S];
        for (let i = 0; i < 3; i++) { UA.D.F(PI / 2 + (i - 1) * .6, .06 + abs(i - 1) * .05, q, -.01); cry(UA.M, q[0], q[1], q[2], (i - 1) * .5, -1.0, .055 * h, (i === 1 ? .34 : .2) * h, 'shoulder' + S); }
        B.add(patch(UA.D.F, .3, 2.85, .02, .24, .02, 16, 6, .2), { m: UA.M, sw: S_('gloss'), c: '#c3c9dd', w: 'shoulder' + S });
        B.add(patch(FA.D.F, .8, 2.4, .3, .86, .022, 12, 8, .25), { m: FA.M, sw: S_('gloss'), c: '#c3c9dd', w: 'elbow' + S });
        B.add(patch(FA.D.F, 1.35, 1.85, .38, .78, .034, 6, 6, .3), { m: FA.M, sw: GLOW(0), c: '#8fe9f7', w: 'elbow' + S });
        B.add(patch(SH.D.F, -.8, .8, .02, .56, .018, 14, 10, .25), { m: SH.M, sw: S_('gloss'), c: '#c3c9dd', w: 'knee' + S });
        B.add(patch(SH.D.F, -.2, .2, .1, .46, .03, 6, 8, .3), { m: SH.M, sw: GLOW(0), c: '#8fe9f7', w: 'knee' + S });
        for (let i = 0; i < 2; i++) B.add(patch(TH.D.F, .7 + i * .75, 1.4 + i * .75, -.16, .2 + i * .1, .016, 8, 8, .3), { m: TH.M, sw: S_('satin'), c: '#2b2658', w: p => [['hip' + S, .75], ['hips', .25]] });
      }
      flare(K, 'SH', 'knee', .4, .22, .02, { sw: S_('gloss'), c: '#c3c9dd', point: .08 });
      // belt of light
      torsoBand(K, .8, .88, .004, { rg: 'torso' });
      // ear studs
      for (const sd of [1, -1]) { const q = K.surfPt(1.6 * sd, -.32, .5); B.add(new THREE.SphereGeometry(.35, 8, 6), { m: mul(K.HM, MAT(q.x, q.y, q.z)), sw: GLOW(0), c: '#c8fbff', w: 'head' }); }
    },
  };


  /* ---- Torrak: alien bruiser. Slate-teal hide, long ridged skull, amber eyes, gunmetal harness with amber plasma seams ---- */
  const TORRAK = {
    H: 2.62, nh: 7.6,
    build: { sh: 1.2, hw: .42, ao: .2, wid: 1.3, dep: 1.14, bulk: 1.45, limb: 1.26, leg: .88, neck: .35, head: 1.2, trap: 1, hand: 1.25, foot: 1.12, footW: 1.2, arm: 1.08, fore: 1.2, calf: 1.1, chestW: 1.06 },
    skin: '#5a8088', eyes: '#ffb02e', lash: '#1d2a2e', lid: '#4c6e76', brow: false, lipC: '#2d3d42',
    face: {
      w: 1.12, d: 1.05, jaw: 1.06, chin: .95, chinZ: .9, brow: 1.6, cheek: 1.1, lips: .6, jawDef: .5, socket: 1.1, eyeS: 1.35, eyeZ: .1, eyeX: 1.08, lid: .3, lidUp: .15,
      noNose: true, noEars: true,
      extra(th, ny, q, x, y, z) {
        // long skull swept back and up, three crest ridges, cheek plates
        if (z < 0) { const k = sstep(-.3, .6, ny); z *= 1 + .35 * k; y += 1.6 * k * Math.max(0, -cos(th)); }
        const top = sstep(.25, .95, ny) * sstep(1.02, .9, ny), rid = g1(x, 0, .9) * 1.2 + (g1(x, 2.6, .6) + g1(x, -2.6, .6)) * .6;
        y += top * rid; z += top * rid * .2 * Math.sign(z);
        z += .8 * g1(ny, -.28, .1) * (ga(th, .95, .22) + ga(th, -.95, .22));
        z += 1.2 * g1(ny, -.2, .18) * ga(th, 0, .22);              // flat nasal ridge
        q[0] = x * (1 + .06 * g1(ny, -.15, .3)); q[1] = y; q[2] = z;
      },
    },
    hairStyle: 'none',
    hands: { sw: S_('skin'), c: '#5a8088', claw: '#1c1d22', fingers: [[.1, .07, [.2, .14, .11]], [-.02, .072, [.21, .14, .11]], [-.13, .066, [.19, .13, .1]]], thumb: [.18, .14], curl: [.5, .6, .5] },
    faceExtra(P, hp) {
      for (let i = 0; i < 14; i++) { const th = (i / 14) * TAU - PI, s = .4 + Math.random() * .4; P.line('head', { c: '#2f4a52', a: .5, h: .45, blur: 1 }, 3 + Math.random() * 3, P.poly([hp(th, .9), hp(th + .2, .5), hp(th + .1, .1 - s)], false, true)); }
      for (const s of [1, -1]) { P.line('head', { c: '#152024', a: .9, h: .3 }, 2, P.poly([hp(s * .1, -.3), hp(s * .14, -.36)])); }   // nostril slits
    },
    paint(P, K) {
      const gm = '#3a3e46', gm2 = '#22252a', amb = '#ffb02e', skin = K.L.skin, T = (u, d) => [u, K.tv(d)], TP = a => a.map(p => T(p[0], p[1]));
      const S = { c: gm, r: .45, m: .2, h: .5 }, SK = { c: skin, r: .5, m: 0, h: .5 }, GL = { c: '#ffd28a', e: amb, r: .3, h: .45 };
      P.swatch(GLOW(0), { c: '#ffffff', r: .3, m: 0, e: amb });
      const stripes = (rg, n) => { for (let i = 0; i < n; i++) { const u = Math.random(), v = Math.random(); P.fill(rg, { c: '#36555d', a: .55, h: .46, blur: 1.5 }, P.poly([[u, v], [u + .06, v + .05], [u + .1, v + .2], [u + .03, v + .12]], true, true)); } };
      // torso: armoured jumpsuit with segmented plates and plasma seams; skin shows at the throat
      P.fill('torso', S);
      for (let i = 0; i < 7; i++) P.seam('torso', P.hl(K.tv(.3 + i * .2), .3, .7), gm2, 2.5);
      for (const u of [.25, .75, 0, 1]) P.seam('torso', P.vl(u), gm2, 2.5);
      P.line('torso', GL, 3, P.poly(TP([[.36, 1.9], [.45, 1.6], [.5, 1.5], [.55, 1.6], [.64, 1.9]]), false, true));
      P.line('torso', GL, 2.5, P.poly(TP([[.5, 1.5], [.5, .7]]))); P.line('torso', GL, 2.5, P.poly(TP([[.08, .5], [.02, 2.6]]))); P.line('torso', GL, 2.5, P.poly(TP([[.92, .5], [.98, 2.6]])));
      P.fill('torso', { c: gm2, r: .5, m: .4, h: .62 }, P.rect(0, K.tv(.7), 1, K.tv(.95)));
      P.grain('torso', .05, 2);
      P.fill('arm', SK); stripes('arm', 30); P.grain('arm', .03, 1, .02);
      P.fill('fore', SK); stripes('fore', 26); P.fill('fore', S, P.rect(0, .45, 1, 1.1)); P.line('fore', GL, 2.5, P.hl(.62)); P.line('fore', GL, 2, P.vl(.5, .62, 1.1)); P.grain('fore', .03);
      P.fill('thigh', S); for (const u of [.25, .75]) P.seam('thigh', P.vl(u), gm2, 2.5); P.line('thigh', GL, 2.5, P.vl(.75, -.1, .8)); P.grain('thigh', .04, 2);
      P.fill('shin', S); for (let i = 0; i < 4; i++) P.seam('shin', P.hl(.3 + i * .15), gm2, 2.5); P.line('shin', GL, 2.5, P.vl(.5, .2, 1.1)); P.grain('shin', .04, 2);
      P.fill('foot', { c: gm, r: .45, m: .3, h: .5 }); P.fill('foot', { c: '#101113', r: .8 }, P.rect(-.1, -.1, .22, 1.1)); P.fill('foot', { c: '#101113', r: .8 }, P.rect(.78, -.1, 1.1, 1.1)); P.line('foot', GL, 2, P.vl(.5, .3, .9));
      inkBody(P, K, '#0c1518', { noTorso: true, noShin: true });
      paintHand(P, '#ffffff', .5);
      paintSkin(P, K.L, K.L.face);
      // eyes: amber glow with a vertical slit
      P.fill('eye', { c: '#ffc25a', r: .1, m: 0, h: .5, e: '#ff9a10' });
      P.fill('eye', { c: '#130b02', e: '#000' }, P.ell(.5, .5, .05, .2));
      paintHair(P, '#222', null);
      P.fill('neck', SK); stripes('neck', 16);
      for (const sd of [.33, .67]) for (let i = 0; i < 3; i++) P.line('neck', { c: '#1e3036', h: .25 }, 2, P.poly([[sd - .04, .45 + i * .08], [sd + .04, .5 + i * .08]]));   // gills
      P.fill('neck', S, P.rect(-.1, -.1, 1.1, .3)); P.line('neck', GL, 3, P.hl(.3));
    },
    parts(K) {
      const h = K.h, B = K.B, DM = S_('dmetal'), gm = '#3b4049', bone = '#cfc8b4';
      // chest plates and a back plate
      for (const sd of [1, -1]) B.add(patch(K.torsoF, sd > 0 ? .08 : -1.3, sd > 0 ? 1.3 : -.08, 1.7, th => 2.55 - .2 * sstep(.8, 1.3, abs(th)), .03, 18, 12, .12), { sw: DM, c: gm, w: K.torsoW });
      B.add(patch(K.torsoF, PI - 1.2, PI + 1.2, 1.6, 2.7, .03, 22, 12, .1), { sw: DM, c: gm, w: K.torsoW });
      // plasma core in the belt
      torsoBand(K, .72, .93, .012, { sw: DM, c: '#202227' });
      const hex = []; for (let i = 0; i < 6; i++) hex.push([cos(i * PI / 3) * .14 * h, sin(i * PI / 3) * .14 * h]);
      B.add(conformTorso(K, extrude(hex, .01, .004), 0, .83, .012), { sw: GLOW(0), c: '#ffd28a', w: K.torsoW });
      // massive shoulder plates with bone spurs breaking through
      for (const S of ['L', 'R']) {
        const UA = K['UA' + S];
        B.add(patch(UA.D.F, -.9, PI + .9, -.2, .3, .045, 20, 8, .15), { m: UA.M, sw: DM, c: gm, w: p => [['shoulder' + S, .75], ['chest', .25]] });
        for (let i = 0; i < 3; i++) {
          const q = [0, 0, 0]; UA.D.F(PI / 2 + (i - 1) * .55, -.05 + i * .05, q, .04);
          const cg = new THREE.ConeGeometry(.07 * h, (.42 - i * .08) * h, 7); cg.translate(0, (.21 - i * .04) * h, 0);
          B.add(cg, { m: mul(UA.M, MAT(q[0], q[1], q[2], 0, 0, -.6 - i * .25 + .25)), sw: S_('horn'), c: bone, w: 'shoulder' + S });
        }
        // bony ridges along the forearm
        const FA = K['FA' + S];
        for (let i = 0; i < 3; i++) { const q = [0, 0, 0]; FA.D.F(PI * .75, .12 + i * .1, q); const cg = new THREE.ConeGeometry(.04 * h, .16 * h, 6); cg.translate(0, .08 * h, 0); B.add(cg, { m: mul(FA.M, MAT(q[0], q[1], q[2], -1.2, 0, -.6)), sw: S_('horn'), c: bone, w: 'elbow' + S }); }
        B.add(band(FA.D.F, .45, 1.0, .014, 22, 8), { m: FA.M, sw: DM, c: gm, w: 'elbow' + S });
        B.add(patch(K['SH' + S].D.F, -1.8, 1.8, .05, .9, .025, 20, 12, .1), { m: K['SH' + S].M, sw: DM, c: gm, w: 'knee' + S });
        B.add(patch(K['TH' + S].D.F, -1, 1, .85, 1.08, .03, 12, 6, .2), { m: K['TH' + S].M, sw: DM, c: gm, w: 'knee' + S });
      }
      // harness: crossed straps, glowing chest vents, layered back fins, tabard
      for (const sd of [1, -1]) {
        for (let i = 0; i < 3; i++) B.add(patch(K.torsoF, sd * (.42 + i * .2) - .06, sd * (.42 + i * .2) + .06, 2.0 - i * .02, 2.3 - i * .03, .036, 4, 6, .3), { sw: GLOW(0), c: '#ffc15a', w: K.torsoW });
        B.add(patch(K.torsoF, sd * 1.05 - .16, sd * 1.05 + .16, .95, 1.75, .022, 6, 12, .2), { sw: S_('leather'), c: '#6a4a2a', w: K.torsoW });
        pouch(K, sd * .75, .83, .12, .13, '#4b3621', { flap: '#6a4a2a', dep: .07 });
      }
      for (let i = 0; i < 4; i++) { const q = [0, 0, 0]; K.torsoF(PI, 2.5 - i * .3, q, .02); const cg = new THREE.ConeGeometry(.1 * h, (.42 - i * .06) * h, 5).scale(.45, 1, 1); cg.translate(0, (.2 - i * .03) * h, 0); B.add(cg, { m: MAT(q[0], q[1], q[2], -1.05, 0, 0), sw: S_('horn'), c: bone, w: K.torsoW }); }
      tabard(K, { side: 1, w0: .5, w1: .62, len: 1.5, point: .2, c: '#7a4a1c', trim: '#2a2d33' }); tabard(K, { side: -1, w0: .6, w1: .7, len: 1.35, c: '#7a4a1c', trim: '#2a2d33' });
      flare(K, 'FA', 'elbow', .46, .3, .04, { sw: DM, c: '#4d535e', point: .14, pa: PI / 2 }); flare(K, 'SH', 'knee', .16, 0, .035, { sw: DM, c: '#4d535e', point: .08 });
      // mandible tusks
      for (const sd of [1, -1]) { const q = K.surfPt(.38 * sd, -.62, .1); const cg = new THREE.ConeGeometry(.75, 3.6, 8); cg.translate(0, 1.7, 0); B.add(cg, { m: mul(K.HM, MAT(q.x, q.y, q.z - .3, .5, 0, -.3 * sd)), sw: S_('horn'), c: bone, w: 'head' }); }
    },
  };


  /* ---- Malgrim: grizzled conqueror. Bald, scarred, obsidian plate with crimson rune-cracks, flared gorget, ragged cape ---- */
  const MALGRIM = {
    H: 2.52, nh: 7.7,
    build: { sh: 1.16, hw: .42, ao: .18, wid: 1.24, dep: 1.12, bulk: 1.25, limb: 1.2, leg: .92, neck: .34, head: 1.14, trap: 1.15, hand: 1.18, foot: 1.1, footW: 1.1, fore: 1.12 },
    skin: '#b58468', eyes: '#ff2a3c', browC: '#77716c', lid: '#a4765c', lipC: '#7e5446',
    face: { w: 1.08, d: 1.04, crown: .88, jaw: 1.05, chin: .82, chinZ: .55, brow: 1.35, cheek: .85, nose: 1.15, noseW: 1.2, lips: .75, jawDef: .55, socket: 1.45, lid: .43, lidUp: .2, earS: 1.05 },
    hairStyle: 'none', stubble: '#5e5853', stubbleA: .45,
    hands: { sw: S_('dmetal'), c: '#2a2930' },
    faceExtra(P, hp) {
      P.fill('head', { c: '#6d625a', a: .22, blur: 6 }, P.poly([hp(-1.4, .1), hp(-.9, .45), hp(0, .55), hp(.9, .45), hp(1.4, .1), hp(2.3, -.3), hp(PI, -.45), hp(-2.3, -.3)], true, true));
      const sc = { c: '#d8a890', a: .8, h: .62 };
      P.line('head', sc, 2.5, P.poly([hp(-.75, .85), hp(-.35, .55), hp(-.25, .3)], false, true));        // scalp scar
      P.line('head', sc, 2, P.poly([hp(.2, .35), hp(.32, .15), hp(.42, -.12), hp(.5, -.3)], false, true));  // across the right eye
      P.line('head', sc, 1.6, P.poly([hp(-.15, -.6), hp(-.05, -.75)]));
      for (const s of [1, -1]) { P.line('head', { c: '#6e4232', a: .45, h: .32, blur: 1 }, 2, P.poly([hp(s * .2, -.28), hp(s * .34, -.44), hp(s * .38, -.58)], false, true)); P.line('head', { c: '#6e4232', a: .3, h: .35 }, 1, P.poly([hp(s * .05, .3), hp(s * .2, .33)])); }
      for (const v of [.45, .4]) P.line('head', { c: '#6e4232', a: .3, h: .35 }, 1.2, P.poly([hp(-.4, v), hp(0, v + .03), hp(.4, v)], false, true));
    },
    paint(P, K) {
      const ob = '#1b1a1f', ob2 = '#111014', gun = '#4d505a', cr = '#ff2a3c', cloth = '#4e0d15', T = (u, d) => [u, K.tv(d)], TP = a => a.map(p => T(p[0], p[1]));
      const S = { c: ob, r: .35, m: .7, h: .5 }, GL = { c: '#ff8a95', e: cr, r: .3, h: .42 }, RIM = { c: gun, r: .3, m: 1, h: .7 };
      P.swatch(GLOW(0), { c: '#ffffff', r: .3, m: 0, e: cr });
      const cracks = (rg, n, u0 = 0, u1 = 1, v0 = 0, v1 = 1) => { for (let i = 0; i < n; i++) { let u = lerp(u0, u1, Math.random()), v = lerp(v0, v1, Math.random()); const pts = [[u, v]]; for (let k = 0; k < 4; k++) { u += (Math.random() - .5) * .06; v += (Math.random() - .5) * .08; pts.push([u, v]); } P.line(rg, GL, 1.4, P.poly(pts)); } };
      // torso: obsidian cuirass (the moulded plate reads this texture) over dark mail
      P.fill('torso', { c: '#2a2a30', r: .55, m: .6, h: .5 });
      for (let y = 0; y < 512; y += 6) P.line('torso', { h: .35, a: .6 }, 1, P.hl(y / 512));
      P.fill('torso', S, P.poly(TP([[.27, 1.0], [.73, 1.0], [.78, 2.9], [.22, 2.9]]), true));
      P.pipe('torso', P.poly(TP([[.27, 1.04], [.73, 1.04]])), RIM, 5);
      P.line('torso', RIM, 3, P.poly(TP([[.5, 1.1], [.5, 2.7]])));
      P.line('torso', GL, 2.5, P.poly(TP([[.38, 1.9], [.46, 2.15], [.5, 2.35], [.54, 2.15], [.62, 1.9]]), false, true));
      P.line('torso', GL, 2.5, P.poly(TP([[.42, 1.75], [.5, 2.0], [.58, 1.75]]), false, true));
      cracks('torso', 4, .32, .68, K.tv(1.3), K.tv(2.5));
      P.fill('torso', S, P.poly(TP([[-.1, 1.4], [.22, 1.4], [.22, 2.9], [-.1, 2.9]]), true)); P.fill('torso', S, P.poly(TP([[.78, 1.4], [1.1, 1.4], [1.1, 2.9], [.78, 2.9]]), true));
      P.fill('torso', { c: '#141317', r: .45, m: .5, h: .62 }, P.rect(0, K.tv(.78), 1, K.tv(1.0)));
      P.pipe('torso', P.hl(K.tv(.78)), RIM, 3); P.pipe('torso', P.hl(K.tv(1.0)), RIM, 3);
      P.grain('torso', .04, 1, .03);
      P.fill('arm', { c: '#2a2a30', r: .55, m: .6, h: .5 }); for (let y = 0; y < 256; y += 6) P.line('arm', { h: .35, a: .6 }, 1, P.hl(y / 256));
      P.fill('fore', S); P.pipe('fore', P.hl(.4), RIM, 4); cracks('fore', 4, 0, 1, .45, 1); P.grain('fore', .04);
      P.fill('thigh', { c: '#2a2a30', r: .55, m: .6, h: .5 }); for (let y = 0; y < 256; y += 6) P.line('thigh', { h: .35, a: .6 }, 1, P.hl(y / 256));
      P.fill('thigh', S, P.rect(.3, .0, .7, .55)); cracks('thigh', 3, .35, .65, .05, .5);
      P.fill('shin', S); P.pipe('shin', P.hl(.15), RIM, 4); cracks('shin', 4, .3, .7, .2, .9); P.grain('shin', .04);
      P.fill('foot', S); P.fill('foot', { c: '#0b0b0d', r: .8 }, P.rect(-.1, -.1, .2, 1.1)); P.fill('foot', { c: '#0b0b0d', r: .8 }, P.rect(.8, -.1, 1.1, 1.1));
      for (const v of [.35, .55, .75]) P.pipe('foot', P.hl(v, .2, .8), RIM, 2);
      paintHand(P, '#ffffff', .4);
      P.fill('cape', { c: cloth, r: .9, m: 0, h: .5 });
      for (let i = 0; i < 50; i++) P.line('cape', { c: '#000', a: .1 + Math.random() * .1, h: .44 }, 2 + Math.random() * 5, P.vl(Math.random()));
      P.fill('cape', { c: '#000', a: .5, blur: 8 }, P.rect(-.1, -.1, 1.1, .25));
      P.weave('cape', .05);
      inkBody(P, K, '#050406', { noTorso: true, noFore: true, noShin: true });
      paintSkin(P, K.L, K.L.face);
      P.fill('eye', { c: '#ff6a70', r: .1, m: 0, h: .5, e: '#ff1a2a' }); P.fill('eye', { c: '#200', e: '#300' }, P.ell(.5, .5, .1, .1));
      paintHair(P, '#8a857e', '#b0aaa2');
      paintNeck(P, K.L.skin, { c: '#2a2a30', r: .55, m: .6 }, .42, .52);
    },
    parts(K) {
      const h = K.h, B = K.B, J = K.J, DM = S_('dmetal'), MS = S_('metal'), ob = '#26262e', gun = '#6b6f7a';
      // moulded cuirass (uses the painted torso texture), back plate
      B.add(patch(K.torsoF, -1.5, 1.5, th => 1.02 + .1 * abs(th), th => 2.88 - .35 * sstep(.7, 1.5, abs(th)), .028, 34, 20, .07, null, torsoUV(K)), { rg: 'torso', w: K.torsoW });
      B.add(patch(K.torsoF, PI - 1.4, PI + 1.4, 1.2, 2.75, .022, 26, 14, .08), { sw: DM, c: ob, w: K.torsoW });
      // flared gorget rising behind the jaw
      {
        const yb = K.torsoY(2.55), yt = J.head.y - .06 * h, rb = .62 * h, rt = .44 * h, z0 = J.neck.z - .04 * h;
        const g = surf(30, 8, (u, v, q) => {
          const th = (u - .5) * TAU, back = .35 + .65 * sstep(.4, 2.4, abs(th)), out = v < .5;
          const t = out ? v * 2 : (1 - v) * 2, y = lerp(yb, lerp(yb, yt, back), t), r = lerp(rb, rt + .15 * h * t * back, t) + (out ? .04 * h : 0);
          q[0] = sin(th) * r * 1.05; q[1] = y; q[2] = cos(th) * r * .95 + z0;
        });
        B.add(g, { sw: DM, c: ob, cf: (p, u, v, o) => (abs(v - .5) < .1 ? o.copy(col(gun)) : null), w: p => { const k = sstep(yb, yt, p.y) * .4; return [['chest', 1 - k], ['neck', k]]; } });
      }
      // stacked spiked pauldrons
      for (const S of ['L', 'R']) {
        const UA = K['UA' + S], w = p => [['shoulder' + S, .7], ['chest', .3]];
        for (let i = 0; i < 4; i++) B.add(patch(UA.D.F, -.35 + i * .08, PI + .35 - i * .08, -.22 + i * .12, .08 + i * .12, .07 - i * .012, 22, 7, .14), { m: UA.M, sw: i ? DM : MS, c: i % 2 ? gun : ob, w });
        for (let i = 0; i < 3; i++) {
          const q = [0, 0, 0]; UA.D.F(PI / 2 + (i - 1) * .7, -.08, q, .08);
          const cg = new THREE.ConeGeometry(.06 * h, (i === 1 ? .5 : .32) * h, 6); cg.translate(0, (i === 1 ? .25 : .16) * h, 0);
          B.add(cg, { m: mul(UA.M, MAT(q[0], q[1], q[2], (i - 1) * .4, 0, -.35)), sw: MS, c: gun, w: 'shoulder' + S });
        }
        const FA = K['FA' + S], SH = K['SH' + S], TH = K['TH' + S];
        B.add(patch(FA.D.F, -PI, PI, .38, 1.02, .016, 22, 10, .06, null, limbUV(FA.D)), { m: FA.M, rg: 'fore', w: 'elbow' + S });
        B.add(band(FA.D.F, .36, .44, .028, 22, 4), { m: FA.M, sw: MS, c: gun, w: 'elbow' + S });
        B.add(patch(SH.D.F, -2, 2, .05, .95, .02, 20, 12, .08, null, limbUV(SH.D)), { m: SH.M, rg: 'shin', w: 'knee' + S });
        B.add(patch(TH.D.F, -.9, .9, .88, 1.1, .035, 12, 6, .2), { m: TH.M, sw: MS, c: gun, w: 'knee' + S });
        // tassets: three plates over the outer thigh
        for (let i = 0; i < 3; i++) B.add(patch(TH.D.F, -.2, 2.2, -.12 + i * .17, .1 + i * .17, .045 - i * .006, 14, 5, .15), { m: TH.M, sw: DM, c: i % 2 ? gun : ob, w: p => [['hip' + S, .8], ['hips', .2]] });
      }
      torsoBand(K, .78, 1.0, .012, { rg: 'torso' });
      // the beard: short and grey, close to the jaw
      const top = plin([[0, -.66], [.3, -.62], [.48, -.52], [.8, -.38], [1.2, -.25], [1.45, -.15]]);
      B.add(surf(26, 10, (u, v, q) => {
        const th = lerp(-1.45, 1.45, u), ny = lerp(top(abs(th)), -.985, v), t = (.35 + .6 * sstep(0, .5, v)) * Math.pow(sstep(0, .2, v), .6) * (1 - .7 * sstep(1.2, 1.45, abs(th)));
        const p = K.surfPt(th, ny, t); q[0] = p.x; q[1] = p.y; q[2] = p.z;
      }, { open: true }), { m: K.HM, rg: 'hair', c: '#ffffff', w: 'head' });
      // crimson glowing circlet scar? no: a war-crown spike band would read as royalty; keep him bare-headed.
      K.cape = capeSheet(K, { wTop: 1.75 * h, wBot: 3 * h, len: 1.72, fold: 6, rag: .2, off: .1, lining: '#1a0a0d' });
      mantle(K, { r: .17, d: 2.58, end: .95, fur: 74, cs: ['#17151a', '#2a262d', '#3b363e'] });
      tabard(K, { side: 1, w0: .5, w1: .6, len: 1.7, point: .25, c: '#5b0f19', trim: '#5a5d66' });
      { // ruin core: a cracked crimson gem in a clawed iron setting
        const R1 = .2 * h, g = new THREE.CylinderGeometry(R1, R1 * 1.15, .05 * h, 8); g.rotateX(PI / 2); B.add(conformTorso(K, g, 0, 2.12, .045), { sw: MS, c: gun, w: K.torsoW });
        const g2 = new THREE.CylinderGeometry(R1 * .6, R1 * .75, .05 * h, 8); g2.rotateX(PI / 2); B.add(conformTorso(K, g2, 0, 2.12, .07), { sw: GLOW(0), c: '#ff6a78', w: K.torsoW });
        for (let i = 0; i < 4; i++) { const a = PI / 4 + i * PI / 2, q = [0, 0, 0], cg = new THREE.ConeGeometry(.045 * h, .3 * h, 5); cg.translate(0, .13 * h, 0); K.torsoF(cos(a) * .22 * h / (.5 * h), K.torsoT(K.torsoY(2.12) + sin(a) * R1), q, .06); B.add(cg, { m: MAT(q[0], q[1], q[2], 0, 0, a + PI / 2 + PI), sw: MS, c: gun, w: K.torsoW }); }
        const bg = new THREE.CylinderGeometry(.17 * h, .2 * h, .06 * h, 6); bg.rotateX(PI / 2); B.add(conformTorso(K, bg, 0, .9, .02), { sw: MS, c: gun, w: K.torsoW });
      }
    },
  };


  /* ---- Grimhorn: beast warrior. Dark brindled fur, ram horns, wolfish muzzle, shaggy mane, tail, teal war-kilt and iron ---- */
  const furStrokes = (P, rg, cols, n, len = .05, wd = 2) => {
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 1.04 - .02, v = Math.random() * 1.04 - .02, l = len * (.6 + Math.random() * .8), a = (Math.random() - .5) * .6;
      const c = cols[(Math.random() * cols.length) | 0];
      P.line(rg, { c, a: .35 + Math.random() * .4, h: .35 + Math.random() * .35 }, wd * (.6 + Math.random() * .8), P.poly([[u, v], [u + sin(a) * l * .4, v - cos(a) * l]]));
    }
  };
  const GRIMHORN = {
    H: 2.72, nh: 7.5,
    build: { sh: 1.2, hw: .42, ao: .22, wid: 1.3, dep: 1.16, bulk: 1.5, limb: 1.26, leg: .93, head: 1.2, neck: .42, trap: 1.35, hand: 1.3, foot: 1.18, footW: 1.3, fore: 1.25, arm: 1.08, calf: 1.05 },
    skin: '#3b2f27', eyes: '#6dff9a', lash: '#120d0a', lid: '#2e241e', brow: false, lipC: '#1a1210',
    face: {
      w: 1.12, d: 1.06, crown: .9, jaw: 1.08, chin: .85, chinZ: .2, brow: 1.7, cheek: 1.3, lips: .3, jawDef: .4, socket: 1.2, eyeS: 1.12, eyeX: 1.12, eyeY: .02, lid: .42, lidUp: .22,
      noNose: true, noEars: true,
      extra(th, ny, q, x, y, z) {
        const m = g1(ny, -.45, .32) * ga(th, 0, .55);
        z += 7.6 * m * (1 - .25 * sstep(-.35, -.8, ny)); x *= 1 - .32 * m;
        y -= 1.4 * g1(ny, -.9, .2) * ga(th, 0, .9);
        z -= .9 * g1(ny, -.56, .03) * ga(th, 0, .5);        // mouth line
        q[0] = x; q[1] = y; q[2] = z;
      },
    },
    hairStyle: 'mane', hairTint: '#ffffff', hairVol: 1,
    hairLine: [[0, .28], [.4, .22], [.8, .0], [1.2, -.3], [1.6, -.55], [2.3, -.85], [PI, -.95]],
    hairThick: (th, v) => (.9 + 1.4 * sstep(.8, 2.4, abs(th)) + .4 * sstep(.4, 1, v)) * Math.pow(sstep(0, .15, v), .6),
    hands: { sw: S_('skin'), c: '#2c231d', claw: '#d9d0bd', curl: [.6, .7, .55] },
    faceExtra(P, hp) {
      furStrokes(P, 'head', ['#2a211b', '#4a3b30', '#5e4c3d', '#1c1612'], 900, .05, 2.2);
      P.fill('head', { c: '#7d6750', a: .55, blur: 6 }, P.poly([hp(-.5, -.25), hp(0, -.15), hp(.5, -.25), hp(.4, -.8), hp(0, -.95), hp(-.4, -.8)], true, true));
      P.fill('head', { c: '#0d0a08', r: .2, h: .35 }, P.poly([hp(-.45, -.56), hp(0, -.58), hp(.45, -.56), hp(.4, -.6), hp(0, -.62), hp(-.4, -.6)], true, true));
    },
    hairParts(K, add) {
      const B = K.B;
      // mane clumps around the skull, cheeks and throat
      for (let i = 0; i < 34; i++) {
        const sd = i % 2 ? 1 : -1, th = sd * (1.0 + Math.random() * 2.1), ny = .55 - Math.random() * 1.25;
        const r0 = K.surfPt(th, ny, .4), out = r0.clone().normalize(), len = 7 + Math.random() * 8;
        const dir = out.clone().multiplyScalar(.7).add(new V3(0, -.55, -.35)).normalize();
        add([r0, r0.clone().addScaledVector(dir, len * .4).add(new V3(0, .8, 0)), r0.clone().addScaledVector(dir, len).add(new V3(0, -len * .3, 0))], 3.4 + Math.random() * 1.5, 1.3, { nu: 6, nv: 7, taper: .6 });
      }
      // nose pad, fangs, pointed ears, ram horns
      const tip = K.surfPt(0, -.3, -.2);
      B.add(new THREE.SphereGeometry(1.6, 12, 8).scale(1.2, .75, .8), { m: mul(K.HM, MAT(tip.x, tip.y + .3, tip.z - .1)), sw: S_('wet'), c: '#100c0b', w: 'head' });
      for (const sd of [1, -1]) {
        for (const [th, ny, up, L] of [[.24, -.56, 1, 2.2], [.13, -.58, 1, 1.2], [.2, -.6, -1, 1.5]]) {
          const q = K.surfPt(sd * th, ny, -.3), cg = new THREE.ConeGeometry(.38 * L / 2.2 + .15, L, 6); cg.translate(0, -L / 2, 0);
          B.add(cg, { m: mul(K.HM, MAT(q.x, q.y, q.z, up > 0 ? .25 : PI - .25, 0, 0)), sw: S_('horn'), c: '#efe6d2', w: 'head' });
        }
        const e0 = K.surfPt(sd * 1.25, .45, 1.6), eg = new THREE.ConeGeometry(2.8, 8.5, 8).scale(1, 1, .35); eg.translate(0, 3.8, 0);
        B.add(eg, { m: mul(K.HM, MAT(e0.x, e0.y, e0.z - .5, -.45, sd * .5, -sd * .9)), sw: S_('skin'), c: '#2a211b', w: 'head' });
        // horn: spiral from the temple, up, back, down and forward around the ear
        const p0 = K.surfPt(sd * .7, .72, -.6), C = p0.clone().add(new V3(0, -3.6, -3.2)), pts = [];
        const a0 = Math.atan2(p0.y - C.y, p0.z - C.z);
        for (let k = 0; k <= 12; k++) { const t = k / 12, a = a0 + t * 1.75 * PI, R = Math.hypot(p0.y - C.y, p0.z - C.z) * (1 + .5 * sstep(0, .4, t) - .45 * t); pts.push(new V3(p0.x + sd * (9.5 * sstep(0, .45, t) + 1.5 * t), C.y + sin(a) * R, C.z + cos(a) * R)); }
        B.add(strand(pts, 2.4, 2.4, 10, 34, .8), { m: K.HM, sw: S_('horn'), cf: (p, u, v, o) => o.copy(col('#d8ccb0')).lerp(col('#4f463b'), sstep(.55, 1, v)).multiplyScalar(.85 + .15 * sin(v * 70)), w: 'head' });
      }
    },
    paint(P, K) {
      const fur = ['#2a211b', '#3e3128', '#4c3d31', '#1d1713', '#5a4838'], lite = ['#8a735a', '#a08766', '#6d5a46'], teal = '#1d6b66', iron = '#5a5e63', T = (u, d) => [u, K.tv(d)], TP = a => a.map(p => T(p[0], p[1]));
      P.swatch(GLOW(0), { c: '#ffffff', r: .3, m: 0, e: '#6dff9a' });
      for (const rg of ['torso', 'arm', 'fore', 'thigh', 'shin', 'neck']) { P.fill(rg, { c: '#33281f', r: .8, m: 0, h: .5 }); furStrokes(P, rg, fur, rg === 'torso' ? 2600 : 900, rg === 'torso' ? .035 : .06, 2.4); }
      // lighter chest and belly fur
      P.fill('torso', { c: '#7a654e', a: .8, blur: 10 }, P.poly(TP([[.36, 2.7], [.64, 2.7], [.6, 1.4], [.55, .9], [.45, .9], [.4, 1.4]]), true, true));
      furStrokes(P, 'torso', lite, 500, .03, 2);
      for (let i = 0; i < 18; i++) P.line('torso', { c: '#1a1410', a: .4, h: .45, blur: 2 }, 6, P.poly(TP([[Math.random(), 1 + Math.random() * 1.6], [Math.random() * .05 + .1 * i / 18, 1.2 + Math.random()]])));  // brindle
      // war kilt wrap and a leather bandolier
      P.fill('torso', { c: teal, r: .85, m: 0, h: .55 }, P.rect(0, K.tv(-.1), 1, K.tv(.72)));
      for (let i = 0; i < 30; i++) P.line('torso', { c: '#0f3c39', a: .5, h: .4 }, 2, P.vl(i / 30, K.tv(-.1), K.tv(.72)));
      P.fill('torso', { c: '#3a2a1c', r: .5, m: 0, h: .62 }, P.rect(0, K.tv(.72), 1, K.tv(.92)));
      for (let i = 0; i < 12; i++) P.fill('torso', { c: iron, r: .35, m: 1, h: .8 }, P.ell((i + .5) / 12, K.tv(.82), .008, .01));
      const band = TP([[.62, 2.75], [.72, 2.6], [.42, 1.3], [.3, 1.45]]);
      P.fill('torso', { c: '#5a2f1c', r: .5, h: .65 }, P.poly(band, true)); P.line('torso', { c: '#c08a48', r: .35, m: 1 }, 4, P.poly(band, true));
      P.fill('foot', { c: '#2c231d', r: .7, m: 0, h: .5 }); furStrokes(P, 'foot', fur, 300, .08);
      inkBody(P, K, '#0c0806', { a: .9 });
      paintHand(P, '#ffffff', .6);
      paintSkin(P, K.L, K.L.face);
      P.fill('eye', { c: '#c8ffd8', r: .1, m: 0, h: .5, e: '#4dff80' }); P.fill('eye', { c: '#020', e: '#000' }, P.ell(.5, .5, .08, .14));
      P.fill('hair', { c: '#2a211b', r: .75, m: 0, h: .5 }); furStrokes(P, 'hair', ['#1a1410', '#2e241d', '#4a3d33', '#6e6258'], 700, .12, 2);
    },
    parts(K) {
      const h = K.h, B = K.B, J = K.J, iron = '#5c6066', DM = S_('dmetal');
      // iron bracers with spikes; a single heavy pauldron on the left shoulder; kilt strips over the thighs
      for (const S of ['L', 'R']) {
        const FA = K['FA' + S], TH = K['TH' + S];
        B.add(band(FA.D.F, .5, .95, .016, 22, 8), { m: FA.M, sw: DM, c: iron, w: 'elbow' + S });
        for (let i = 0; i < 3; i++) { const q = [0, 0, 0]; FA.D.F(PI * .7, .58 + i * .13, q, .016); const cg = new THREE.ConeGeometry(.035 * h, .14 * h, 6); cg.translate(0, .07 * h, 0); B.add(cg, { m: mul(FA.M, MAT(q[0], q[1], q[2], -1.3, 0, -.7)), sw: S_('metal'), c: '#8a8e94', w: 'elbow' + S }); }
        for (let i = 0; i < 3; i++) { const a = -.45 + i * .62; B.add(patch(TH.D.F, a, a + .42, -.2, .62 + (i % 2) * .08, .014, 5, 8, .25), { m: TH.M, sw: S_('cloth'), c: i % 2 ? '#1a5a56' : '#1f706b', w: p => [['hip' + S, .75], ['hips', .25]] }); }
      }
      const UA = K.UAL;
      for (let i = 0; i < 3; i++) B.add(patch(UA.D.F, -.4, PI + .4, -.2 + i * .13, .06 + i * .13, .05 - i * .008, 18, 6, .15), { m: UA.M, sw: DM, c: i % 2 ? '#3d4045' : iron, w: p => [['shoulderL', .75], ['chest', .25]] });
      { const q = [0, 0, 0]; UA.D.F(PI / 2, -.05, q, .05); const sk = new THREE.SphereGeometry(.12 * h, 10, 8).scale(1, .85, 1.1); B.add(sk, { m: mul(UA.M, MAT(q[0], q[1] + .02 * h, q[2])), sw: S_('horn'), c: '#d9d0bd', w: 'shoulderL' }); }
      torsoBand(K, .72, .92, .012, { rg: 'torso' });
      tabard(K, { side: 1, w0: .7, w1: .8, len: 1.7, point: .25, c: '#1f706b', trim: '#8a6a34' }); tabard(K, { side: -1, w0: .75, w1: .85, len: 1.45, c: '#1a5a56', trim: '#8a6a34' });
      { // beast-skull buckle
        const q = [0, 0, 0]; K.torsoF(0, .82, q, .02); const z = q[2], y = q[1];
        B.add(new THREE.SphereGeometry(.17 * h, 14, 10).scale(1, .9, .5), { m: MAT(0, y, z), sw: S_('horn'), c: '#d9d0bd', w: 'hips' }); B.add(new THREE.CylinderGeometry(.1 * h, .06 * h, .2 * h, 8).scale(1, 1, .7), { m: MAT(0, y - .17 * h, z + .01 * h), sw: S_('horn'), c: '#c9bfa8', w: 'hips' });
        for (const sd of [1, -1]) { B.add(new THREE.SphereGeometry(.045 * h, 8, 6), { m: MAT(sd * .065 * h, y, z + .075 * h), sw: S_('matte'), c: '#120c08', w: 'hips' }); const cg = new THREE.ConeGeometry(.05 * h, .3 * h, 6); cg.translate(0, .15 * h, 0); B.add(cg, { m: MAT(sd * .13 * h, y + .06 * h, z, 0, 0, -sd * 1.0), sw: S_('horn'), c: '#d9d0bd', w: 'hips' }); }
      }
      flare(K, 'FA', 'elbow', .52, .36, .04, { sw: S_('leather'), c: '#5a4028' }); limbBand(K, 'SH', .5, .56, .02, { sw: S_('leather'), c: '#5a4028', w: 'knee' }); limbBand(K, 'SH', .62, .68, .02, { sw: S_('leather'), c: '#5a4028', w: 'knee' }); limbBand(K, 'UA', .55, .62, .015, { sw: DM, c: '#8a6a34', w: 'shoulder' });
      // shoulder mane over the traps and upper back
      for (let i = 0; i < 26; i++) {
        const th = (i % 2 ? 1 : -1) * (.8 + Math.random() * 2.3), d = 2.55 + Math.random() * .4, q = [0, 0, 0]; K.torsoF(th, d, q, .01);
        const r0 = new V3(q[0], q[1], q[2]), out = new V3(q[0], 0, q[2]).normalize(), len = (.12 + Math.random() * .12) * h * 2;
        const pts = [r0, r0.clone().addScaledVector(out, len * .3).add(new V3(0, .04 * h, 0)), r0.clone().addScaledVector(out, len * .6).add(new V3(0, -len * .6, -len * .2))];
        B.add(strand(pts, .07 * h, .025 * h, 6, 6, .9), { rg: 'hair', w: K.torsoW });
      }
      // tail on an extras pivot
      const base = new V3(0, K.torsoY(.45), 0), q = [0, 0, 0]; K.torsoF(PI, .45, q); base.z = q[2] + .02;
      K.extras = [{ pos: base, parent: 'hips' }];
      const tp = [base.clone().add(new V3(0, 0, .04)), base.clone().add(new V3(0, -.1, -.26)), base.clone().add(new V3(.03, -.4, -.42)), base.clone().add(new V3(.06, -.72, -.42)), base.clone().add(new V3(.04, -.9, -.32))];
      const tw = p => { const k = sstep(.03, .2, p.distanceTo(base)); return [['hips', 1 - k], ['x0', k]]; };
      B.add(strand(tp, .075, .075, 10, 20, .7), { rg: 'thigh', w: tw });
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, off = new V3(cos(a) * .03, 0, sin(a) * .03); B.add(strand(tp.slice(2).map(p => p.clone().add(off)).concat([tp[4].clone().add(new V3(cos(a) * .06, -.18, sin(a) * .06))]), .045, .02, 6, 8, .8), { rg: 'hair', w: tw }); }
      // clawed toes
      for (const S of ['L', 'R']) for (let i = 0; i < 4; i++) {
        const cg = new THREE.ConeGeometry(.035 * h, .14 * h, 6); cg.translate(0, .07 * h, 0);
        const x = (i - 1.5) * .09 * h, M = K['FT' + S];
        B.add(cg, { m: mul(M, MAT(x - .02 * h, -.3 * h, .7 * h * 1.18, PI / 2 - .3, 0, 0)), sw: S_('horn'), c: '#d9d0bd', w: 'ankle' + S });
      }
    },
  };


  A.HEROES = [
    { id: 'vanguard', name: 'Vanguard', role: 'Powerhouse', tagline: 'Young. Fearless. Unbreakable.',
      blurb: 'A young powerhouse still finding the edge of his strength. Fast off the mark, tough as a bank vault, and he hits like a freight train.',
      accent: '#ff8a3c', suit: '#16404a', size: 'hero', height: 2.05, special: 'shockwave', trail: [1, .62, .3],
      stats: { strength: 9, speed: 9, durability: 8, power: 7, intelligence: 7 },
      abilities: ['Super strength', 'Supersonic flight', 'Shockwave finisher', 'Ground slam', 'Rapid-fire combos'], look: VANGUARD },
    { id: 'warden', name: 'Warden', role: 'Veteran', tagline: 'Old guard. Last line.',
      blurb: 'Forty years on the job and still the first one into the fire. His tower shield always comes back, and the ground splits where he points.',
      accent: '#c99a52', suit: '#2b3033', size: 'hero', height: 2.18, special: 'quake', trail: [1, .78, .45],
      stats: { strength: 9, speed: 7, durability: 10, power: 7, intelligence: 9 },
      abilities: ['Super strength', 'Flight', 'Tower Shield throw', 'Fault Line', 'Iron Bastion'], look: WARDEN },
    { id: 'prism', name: 'Prism', role: 'Energy', tagline: 'Shape the light.',
      blurb: 'She bends light into solid matter. A thought becomes a hammer, a blade or a lance, and nothing in the sky turns faster.',
      accent: '#38e8ff', suit: '#1d1a3d', size: 'hero', height: 1.96, special: 'energy', trail: [.35, .95, 1],
      stats: { strength: 6, speed: 8, durability: 6, power: 10, intelligence: 9 },
      abilities: ['Flight', 'Hard-light arsenal: hammer, blade, lance', 'Shard Storm', 'Barrier dome'],
      look: PRISM },
    { id: 'torrak', name: 'Torrak', role: 'Alien Bruiser', tagline: 'Far from home. Never backing down.',
      blurb: 'An exiled soldier from a high-gravity world. His plasma-charged fists detonate on the finisher and he shrugs off tank shells.',
      accent: '#ffb02e', suit: '#2a2d33', size: 'brute', height: 2.62, special: 'explode', trail: [1, .62, .2],
      stats: { strength: 10, speed: 6, durability: 10, power: 8, intelligence: 6 },
      abilities: ['Titan strength', 'Flight', 'Plasma Mortar', 'Gravity Well', 'Meteor Charge'],
      look: TORRAK },
    { id: 'malgrim', name: 'Malgrim', role: 'Conqueror', tagline: 'Kneel, or be broken.',
      blurb: 'A warlord who has flattened cities on six worlds. He burns streets open with a sustained ruin beam and calls fire from the sky.',
      accent: '#ff2a3c', suit: '#1a191e', size: 'brute', height: 2.52, special: 'beam', trail: [1, .25, .3],
      stats: { strength: 10, speed: 7, durability: 10, power: 9, intelligence: 8 },
      abilities: ['Crushing strength', 'Flight', 'Ruin Beam', 'Skyfall', 'Dread Nova'],
      look: MALGRIM },
    { id: 'grimhorn', name: 'Grimhorn', role: 'Beast', tagline: 'The hunt never ends.',
      blurb: 'Half legend, half nightmare. He cannot fly and has never needed to: he clears towers in a single bound and lands axe first.',
      accent: '#5cf2a0', suit: '#3b3028', flight: false, weapon: 'axe', size: 'brute', height: 2.72, special: 'rage', trail: [.5, 1, .65],
      stats: { strength: 10, speed: 8, durability: 9, power: 8, intelligence: 5 },
      abilities: ['Skyscraper leap (cannot fly)', 'Hornsplitter great axe', 'Axe Hurl', 'Reaping Whirl', 'Blood Roar'],
      look: GRIMHORN },
  ];

  /* =================== showcase platform =================== */
  A.SHOW = (W.map && W.map.showcase) ? W.map.showcase.clone() : new V3(7.5, 78, 352);
  const plat = A.platform = new THREE.Group();
  {
    const [c, g] = U.cnv(512, 512);
    g.translate(256, 256);
    g.fillStyle = '#0c1630'; g.beginPath(); g.arc(0, 0, 256, 0, 7); g.fill();
    const ring = (r, w, a, color) => { g.strokeStyle = color; g.globalAlpha = a; g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); };
    ring(240, 10, 1, '#f6b92b'); ring(214, 3, .7, '#7fb3ff'); ring(160, 2, .5, '#7fb3ff'); ring(90, 2, .4, '#7fb3ff');
    g.globalAlpha = .9; g.strokeStyle = '#f6b92b'; g.lineWidth = 6;
    for (let k = 0; k < 24; k++) { g.rotate(Math.PI / 12); if (k % 2) { g.beginPath(); g.arc(0, 0, 190, 0, .12); g.stroke(); } }
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
    const top = new THREE.Mesh(new THREE.CircleGeometry(1.6, 64), new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: new THREE.Color(.9, .9, .9), roughness: .35, metalness: .6 }));
    top.rotation.x = -Math.PI / 2; top.position.y = .001; top.receiveShadow = true;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.95, .3, 64), new THREE.MeshStandardMaterial({ color: col('#1b2740'), roughness: .4, metalness: .8 }));
    base.position.y = -.15;
    const glow = new THREE.Mesh(new THREE.TorusGeometry(1.82, .035, 8, 96), new THREE.MeshBasicMaterial({ color: col('#f6b92b'), toneMapped: false }));
    glow.rotation.x = Math.PI / 2; glow.position.y = -.05;
    plat.add(top, base, glow);
    plat.position.copy(A.SHOW).add(new V3(0, -1.05, 0));
    plat.userData.glow = glow;
    scene.add(plat);
  }
  A._kit = { celMaterial, inkMaterial, surf, spline, plin, bumps, g1, ga, capk, Painter, Bld, REGPX, RG, SWUV, S_, GLOW, headFn, strand, extrude, conformTorso, limbBand, torsoBand, patch, capeSheet, torsoUV, limbUV, paintSkin, paintEye, paintNeck, paintHair, paintHand, MAT, mul, MIRROR, IDM, alignY };
})();

/* Skybreaker — ships, rocket core, shield (see ARCHITECTURE.md, Invasion mode)
 *
 * How the models are made: a hull is a "loft" (rings of corner points). Armour plates are polygons drawn in the
 * loft's own (u, v) coordinates, so a plate bends over the hull's creases, gets a bevel and an inked skirt.
 * Everything rigid lives in one geometry per kind (shared by all instances); moving parts (legs, ramp, turrets)
 * are picked by a per-vertex part index and a small array of matrices. One ship = hull + ink shell + light = 3 draws.
 */
(() => {
  const SB = window.SB, ARMY = SB.ARMY = SB.ARMY || {};
  const { clamp, lerp, sstep, col, cnv } = SB.U;
  const V3 = THREE.Vector3, M4 = THREE.Matrix4, PI = Math.PI, TAU = PI * 2;
  const v3 = (x, y, z) => new V3(x, y, z);
  const ARM = '#918fb8', ARM2 = '#7b78a4', ARMD = '#58547a', MECH = '#35314f', MECHD = '#24213a', INK = '#0c0a14';
  const K_ARM = 0, K_MECH = 1, K_GLOW = 2, K_INK = 3, PARTS = 8;
  let seed = 1;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const rr = (a, b) => a + (b - a) * rand();
  const hexes = {}, C = h => typeof h === 'string' ? hexes[h] || (hexes[h] = col(h)) : h;

  /* =================== surfaces =================== */
  // rings: [{v, p: [[x, y, z]...]}] with v ascending. mirror: rings are the +X half, from the centre line to the centre line.
  // closed: rings wrap around. Otherwise an open sheet with its own u values.
  function loft(rings, o = {}) {
    rings = rings.slice().sort((a, b) => a.v - b.v);
    const P = rings.map(r => r.p.map(p => p.isVector3 ? p : v3(p[0], p[1], p[2]))), vs = rings.map(r => r.v), n = P[0].length, m = vs.length;
    const us = o.us || P[0].map((_, i) => i), mir = !!o.mirror, closed = !!o.closed;
    const L = { P, vs, us, n, m, mir, closed, open: !mir && !closed };
    const wrap = j => {
      if (closed) return [((j % n) + n) % n, 1];
      if (mir) { const q = 2 * (n - 1); j = ((j % q) + q) % q; return j <= n - 1 ? [j, 1] : [q - j, -1]; }
      return [clamp(j, 0, n - 1), 1];
    };
    const pt = L.pt = (i, j, out) => { const [k, s] = wrap(j), p = P[clamp(i, 0, m - 1)][k]; out.set(p.x * s, p.y, p.z); return out; };
    const a = v3(), b = v3(), c = v3(), d = v3();
    const N = P.map((r, i) => r.map((p, j) => {
      pt(i, j + 1, a).sub(pt(i, j - 1, b)); pt(i + 1, j, c).sub(pt(i - 1, j, d));
      return a.clone().normalize().cross(c.normalize()).normalize();
    }));
    let s = 0;
    for (let i = 0; i < m; i++) {
      const ct = o.centre ? o.centre.clone() : v3();
      if (!o.centre) { for (const p of P[i]) ct.add(p); ct.multiplyScalar(1 / n); if (mir) ct.x = 0; }
      for (let j = 0; j < n; j++) s += N[i][j].dot(a.copy(P[i][j]).sub(ct));
    }
    L.sgn = o.sgn || (s < 0 ? -1 : 1);
    N.forEach(r => r.forEach(q => { q.multiplyScalar(L.sgn); if (mir) { /* keep the seam straight */ } }));
    if (mir) N.forEach(r => { r[0].x = 0; r[0].normalize(); r[n - 1].x = 0; r[n - 1].normalize(); });
    const nrm = (i, j, out) => { const [k, q] = wrap(j), p = N[clamp(i, 0, m - 1)][k]; out.set(p.x * q, p.y, p.z); return out; };
    const cell = v => { let i = 0; while (i < m - 2 && v > vs[i + 1]) i++; return i; };
    const ucell = u => { if (!L.open) return Math.floor(u); let j = 0; while (j < n - 2 && u > us[j + 1]) j++; return j; };
    L.cell = cell; L.ucell = ucell;
    L.uf = (u, j) => L.open ? (u - us[j]) / (us[j + 1] - us[j]) : u - j;
    const bil = (f, u, v, out) => {
      const i = cell(v), j = ucell(u), t = (v - vs[i]) / (vs[i + 1] - vs[i]), w = L.uf(u, j);
      f(i, j, a); f(i, j + 1, b); f(i + 1, j, c); f(i + 1, j + 1, d);
      a.lerp(b, w); c.lerp(d, w); return out.copy(a).lerp(c, t);
    };
    L.S = (u, v, out = v3()) => bil(pt, u, v, out);
    L.N = (u, v, out = v3()) => { const t = u, w = v; bil(nrm, L.open ? clamp(t, us[0], us[n - 1]) : t, clamp(w, vs[0], vs[m - 1]), out); return out.normalize(); };
    L.at = (u, v, h) => { const p = L.S(u, v), q = L.N(u, v); return p.addScaledVector(q, h); };
    // grid lines crossed by the segment a..b, as fractions
    L.cuts = (p, q, ts) => {
      const add = t => { if (t > 1e-4 && t < 1 - 1e-4) ts.push(t); };
      if (Math.abs(q[0] - p[0]) > 1e-6) {
        if (L.open) us.forEach((x, k) => k && k < n - 1 && add((x - p[0]) / (q[0] - p[0])));
        else for (let x = Math.ceil(Math.min(p[0], q[0])); x <= Math.max(p[0], q[0]); x++) add((x - p[0]) / (q[0] - p[0]));
      }
      if (Math.abs(q[1] - p[1]) > 1e-6) vs.forEach((x, k) => k && k < m - 1 && add((x - p[1]) / (q[1] - p[1])));
    };
    L.metric = (u, v) => {
      const e = .02, U = L.open ? (us[n - 1] - us[0]) * .01 : e, W = (vs[m - 1] - vs[0]) * .005;
      return [Math.max(.08, L.S(u + U, v).distanceTo(L.S(u - U, v)) / (2 * U)), Math.max(.08, L.S(u, v + W).distanceTo(L.S(u, v - W)) / (2 * W))];
    };
    return L;
  }
  const sheet = (fn, us, vs, sgn) => loft(vs.map(v => ({ v, p: us.map(u => fn(u, v)) })), { us, sgn: sgn || 1 });

  /* =================== geometry builder =================== */
  function Builder(o) {
    const B = { pos: [], nor: [], cl: [], k: [], ik: [], uv: [], glows: [], fx: [], part: 0, mir: false, m: new M4(), tex: o.tex || 12, ph: o.ph || .3, lw: o.lw || .06 };
    const R = new M4().makeScale(-1, 1, 1), t1 = v3(), t2 = v3();
    const area2 = p => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
    const newell = p => { const n = v3(); for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; n.x += (a.y - b.y) * (a.z + b.z); n.y += (a.z - b.z) * (a.x + b.x); n.z += (a.x - b.x) * (a.y + b.y); } return n.lengthSq() > 1e-14 ? n.normalize() : n.set(0, 1, 0); };

    // faces: [{p: [V3...] convex, c: colour or [colour per corner], k: kind, n?: shared normal}]; o: {mir, ink, tone, part}
    B.add = (faces, q = {}) => {
      const mir = q.mir === undefined ? B.mir : q.mir, tone = q.tone || 1, ink = q.ink === undefined ? 1 : q.ink, part = q.part === undefined ? B.part : q.part;
      for (let pass = 0; pass < (mir ? 2 : 1); pass++) {
        const M = pass ? R.clone().multiply(B.m) : B.m, flip = M.determinant() < 0, acc = new Map(), out = [];
        for (const f of faces) {
          let p = f.p.map(x => x.clone().applyMatrix4(M)), c = Array.isArray(f.c) ? f.c.slice() : null, n = f.n ? f.n.clone().transformDirection(M) : null;
          if (flip) { p.reverse(); c && c.reverse(); }
          if (!n) n = newell(p);
          const keys = p.map(x => Math.round(x.x * 200) + ',' + Math.round(x.y * 200) + ',' + Math.round(x.z * 200));
          for (const k of new Set(keys)) { let l = acc.get(k); if (!l) acc.set(k, l = []); if (!l.some(x => x.dot(n) > .98)) l.push(n); }
          out.push({ p, c, n, f, keys });
        }
        const inkN = new Map();
        acc.forEach((l, k) => { const s = v3(); l.forEach(n => s.add(n)); if (s.lengthSq() < 1e-4) s.copy(l[0]); s.normalize(); let mn = 1; l.forEach(n => mn = Math.min(mn, n.dot(s))); s.multiplyScalar(Math.min(1.8, 1 / Math.max(.3, mn))); inkN.set(k, s); });
        for (const { p, c, n, f, keys } of out) {
          const kind = f.k || 0, ax = Math.abs(n.y) > .55 ? 1 : Math.abs(n.x) > Math.abs(n.z) ? 0 : 2, ts = 1 / (B.tex * (kind === K_MECH ? .55 : 1));
          for (let i = 1; i < p.length - 1; i++) {
            t1.copy(p[i]).sub(p[0]); t2.copy(p[i + 1]).sub(p[0]); if (t1.cross(t2).lengthSq() < 1e-9) continue;
            for (const j of [0, i, i + 1]) {
              const x = p[j], cc = C(c ? c[j] : f.c), q2 = inkN.get(keys[j]);
              B.pos.push(x.x, x.y, x.z); B.nor.push(n.x, n.y, n.z); B.cl.push(cc.r * tone, cc.g * tone, cc.b * tone);
              B.k.push(kind, 0, ink, part); B.ik.push(q2.x, q2.y, q2.z);
              ax === 1 ? B.uv.push(x.x * ts, x.z * ts) : ax === 0 ? B.uv.push(x.z * ts, x.y * ts) : B.uv.push(x.x * ts, x.y * ts);
            }
          }
        }
      }
    };

    // the loft itself. c: colour or (i, j) => colour
    B.hull = (L, q = {}) => {
      const F = [], j0 = L.mir ? -(L.n - 1) : 0, j1 = L.mir || L.closed ? j0 + (L.mir ? 2 * (L.n - 1) : L.n) : L.n - 1, k = q.k === undefined ? K_MECH : q.k;
      for (let i = 0; i < L.m - 1; i++) for (let j = j0; j < j1; j++) {
        const p = [L.pt(i, j, v3()), L.pt(i, j + 1, v3()), L.pt(i + 1, j + 1, v3()), L.pt(i + 1, j, v3())];
        if (L.sgn < 0) p.reverse();
        F.push({ p, k, c: typeof q.c === 'function' ? q.c(i, j) : q.c || MECH });
      }
      if (!L.open && !q.nocap) for (const i of [0, L.m - 1]) {
        const p = []; for (let j = j0; j < j1; j++) p.push(L.pt(i, j, v3()));
        const ct = p.reduce((a, b) => a.add(b), v3()).multiplyScalar(1 / p.length), rev = (i === 0) !== (L.sgn < 0);
        for (let j = 0; j < p.length; j++) { const t = [ct, p[j], p[(j + 1) % p.length]]; if (rev) t.reverse(); F.push({ p: t, k: q.capK === undefined ? k : q.capK, c: q.cap || (typeof q.c === 'function' ? q.c(i, 0) : q.c || MECH) }); }
      }
      B.add(F, Object.assign({ mir: L.mir ? false : undefined }, q));
    };

    const clip = (poly, ax, lim, keep) => { // keep = +1: >= lim
      const out = [];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length], da = (a[ax] - lim) * keep, db = (b[ax] - lim) * keep;
        if (da >= 0) out.push(a);
        if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
      }
      return out;
    };
    const offset = (L, poly, k) => { // k > 0 shrinks, in metres
      const s = Math.sign(area2(poly)), n = poly.length;
      return poly.map((p, i) => {
        const [mu, mv] = L.metric(p[0], p[1]), a = poly[(i + n - 1) % n], b = poly[(i + 1) % n];
        let ex = (p[0] - a[0]) * mu, ey = (p[1] - a[1]) * mv, fx = (b[0] - p[0]) * mu, fy = (b[1] - p[1]) * mv;
        const l1 = Math.hypot(ex, ey) || 1, l2 = Math.hypot(fx, fy) || 1; ex /= l1; ey /= l1; fx /= l2; fy /= l2;
        const nx = (-ey - fy) * s, ny = (ex + fx) * s, d = Math.max(.32, 1 + ex * fx + ey * fy);
        return [p[0] + nx / d * k / mu, p[1] + ny / d * k / mv];
      });
    };
    // polygon on a loft, as planar pieces (one normal per hull facet). calls back with (points uv, normal)
    const pieces = (L, poly, cb) => {
      let u0 = 1e9, u1 = -1e9, w0 = 1e9, w1 = -1e9;
      for (const p of poly) { u0 = Math.min(u0, p[0]); u1 = Math.max(u1, p[0]); w0 = Math.min(w0, p[1]); w1 = Math.max(w1, p[1]); }
      const ja = L.ucell(u0 + 1e-6), jb = L.ucell(u1 - 1e-6), ia = L.cell(w0 + 1e-6), ib = L.cell(w1 - 1e-6);
      for (let j = ja; j <= jb; j++) {
        let s = poly; const lo = L.open ? L.us[j] : j, hi = L.open ? L.us[j + 1] : j + 1;
        if (j > ja) s = clip(s, 0, lo, 1); if (j < jb && s.length) s = clip(s, 0, hi, -1);
        for (let i = ia; i <= ib && s.length > 2; i++) {
          let q = s; if (i > ia) q = clip(q, 1, L.vs[i], 1); if (i < ib && q.length) q = clip(q, 1, L.vs[i + 1], -1);
          if (q.length < 3 || Math.abs(area2(q)) < 1e-6) continue;
          const a = L.pt(i, j, v3()), b = L.pt(i, j + 1, v3()), c = L.pt(i + 1, j, v3()), d = L.pt(i + 1, j + 1, v3());
          const n = d.sub(a).cross(c.sub(b)); if (n.lengthSq() < 1e-10) continue;
          // the facets of one plate normal are (d - a) x (c - b) = du x dv up to scale
          cb(q, n.normalize().multiplyScalar(L.sgn));
        }
      }
    };
    const tris = q => {
      const pts = q.filter((p, i) => { const b = q[(i + 1) % q.length]; return Math.abs(p[0] - b[0]) + Math.abs(p[1] - b[1]) > 1e-6; });
      if (pts.length < 3) return [];
      const c = pts.map(p => new THREE.Vector2(p[0], p[1]));
      return THREE.ShapeUtils.triangulateShape(c, []).map(t => { const r = t.map(i => pts[i]); if (area2(r) < 0) r.reverse(); return r; });
    };
    /* armour plate. poly [[u, v]...]; h height, b bevel width, d how deep the skirt goes under the surface,
       solid: also close the underside (plates that overhang), both: a blade armoured on both faces, lift(u, v): extra height */
    B.plate = (L, poly, q = {}) => {
      const h = q.h === undefined ? B.ph : q.h, b = q.b === undefined ? Math.min(h * .6, B.ph * .8) : q.b, w = q.w === undefined ? B.lw : q.w, d = q.d === undefined ? h * .5 : q.d;
      const lift = q.lift || (() => 0), kind = q.k === undefined ? K_ARM : q.k, c = C(q.c || ARM), F = [];
      const hi = C(q.edge || (kind === K_ARM ? c.clone().lerp(C('#d9dcff'), .2) : c.clone().multiplyScalar(1.5))), lo = c.clone().multiplyScalar(.62), fl = L.sgn < 0;
      if (area2(poly) < 0) poly = poly.slice().reverse();
      const at = (p, k) => L.at(p[0], p[1], k + lift(p[0], p[1]));
      const inn = b > 0 ? offset(L, poly, b) : poly, outr = q.solid || q.both ? poly : offset(L, poly, -w), n = poly.length;
      const push = (p, cc, k, nn) => { if (fl) p.reverse(); F.push({ p, c: cc, k, n: nn }); };
      const grad = q.grad, cg = grad ? p => c.clone().lerp(C(grad.c), clamp((p[1] - grad.a) / (grad.b - grad.a), 0, 1)) : null;
      const flat = !q.lift;
      pieces(L, inn, (s, nn) => { for (const t of tris(s)) { const p = t.map(x => at(x, h)); let cc = c; if (cg) { cc = t.map(cg); if (fl) cc.reverse(); } push(p, cc, kind, flat ? nn : undefined); } });
      if (q.both || q.solid) pieces(L, q.both ? inn : poly, (s, nn) => { for (const t of tris(s)) push(t.map(x => at(x, q.both ? -h : -d)).reverse(), q.both ? c : C(q.under || MECH), q.both ? kind : K_MECH, flat ? nn.clone().negate() : undefined); });
      const eH = q.both ? 0 : h - b * .75;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, ts = [0, 1]; L.cuts(inn[i], inn[j], ts); L.cuts(poly[i], poly[j], ts); ts.sort((x, y) => x - y);
        const mix = (A, t) => [A[i][0] + (A[j][0] - A[i][0]) * t, A[i][1] + (A[j][1] - A[i][1]) * t];
        for (let k = 0; k < ts.length - 1; k++) {
          const s = ts[k], e = ts[k + 1]; if (e - s < 1e-4) continue;
          const Ia = mix(inn, s), Ib = mix(inn, e), Oa = mix(poly, s), Ob = mix(poly, e), Xa = mix(outr, s), Xb = mix(outr, e);
          if (b > 0) push([at(Ib, h), at(Ia, h), at(Oa, eH), at(Ob, eH)], kind === K_GLOW ? c : hi, kind);
          if (q.both) push([at(Ob, eH), at(Oa, eH), at(Ia, -h), at(Ib, -h)], kind === K_GLOW ? c : lo, kind);
          else push([at(Ob, eH), at(Oa, eH), at(Xa, -d), at(Xb, -d)], q.solid ? C(q.side || ARMD) : C(INK), q.solid ? K_ARM : K_INK);
        }
      }
      B.add(F, { mir: q.mir, ink: q.ink, part: q.part, tone: (q.tone || 1) * (kind === K_GLOW ? 1 : rr(.95, 1.04)) });
    };
    // flat strip along a line on a loft: glow strips, panel cuts
    B.strip = (L, line, w, h, q = {}) => {
      const F = [], kind = q.k === undefined ? K_GLOW : q.k, c = C(q.c || (kind === K_GLOW ? '#a64dff' : INK));
      const side = (p, dx, dy) => { const [mu, mv] = L.metric(p[0], p[1]); let ex = dx * mu, ey = dy * mv; const l = Math.hypot(ex, ey) || 1; ex /= l; ey /= l; return [-ey / mu * w / 2, ex / mv * w / 2]; };
      for (let i = 0; i < line.length - 1; i++) {
        const a = line[i], b = line[i + 1], ts = [0, 1]; L.cuts(a, b, ts); ts.sort((x, y) => x - y);
        const dx = b[0] - a[0], dy = b[1] - a[1];
        for (let k = 0; k < ts.length - 1; k++) {
          const p = [a[0] + dx * ts[k], a[1] + dy * ts[k]], r = [a[0] + dx * ts[k + 1], a[1] + dy * ts[k + 1]], sp = side(p, dx, dy), sr = side(r, dx, dy);
          const g = [L.at(p[0] - sp[0], p[1] - sp[1], h), L.at(r[0] - sr[0], r[1] - sr[1], h), L.at(r[0] + sr[0], r[1] + sr[1], h), L.at(p[0] + sp[0], p[1] + sp[1], h)];
          if (L.sgn < 0) g.reverse(); F.push({ p: g, c, k: kind });
        }
      }
      B.add(F, { mir: q.mir, ink: 0, part: q.part });
    };
    // little machinery blocks on a loft
    B.greeble = (L, u0, u1, w0, w1, n, s, q = {}) => {
      for (let i = 0; i < n; i++) {
        const u = rr(u0, u1), w = rr(w0, w1), p = L.S(u, w), nn = L.N(u, w), e = L.open ? .1 : .05;
        const a = L.S(u, w + (L.vs[L.m - 1] - L.vs[0]) * .01).sub(p).normalize(), b = nn.clone().cross(a).normalize();
        const X = rr(.4, 1.4) * s, Z = rr(.5, 2.2) * s, H = rr(.25, .8) * s, k = rr(.6, .9), r = rand();
        const P = (x, y, z) => p.clone().addScaledVector(b, x).addScaledVector(nn, y).addScaledVector(a, z);
        B.box(P, X, H, Z, k, r < .18 ? ARMD : r < .6 ? '#4a4462' : MECHD, r < .18 ? K_ARM : K_MECH, Object.assign({ ink: .35 }, q));
      }
    };
    // box with a tapered top; P maps (x, y, z) to space, y up from -0.3h to h
    B.box = (P, X, H, Z, k, c, kind, q) => {
      const y0 = -H * .3, a = [P(-X, y0, -Z), P(X, y0, -Z), P(X, y0, Z), P(-X, y0, Z)], b = [P(-X * k, H, -Z * k), P(X * k, H, -Z * k), P(X * k, H, Z * k), P(-X * k, H, Z * k)], F = [];
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; F.push({ p: [a[j], a[i], b[i], b[j]], c, k: kind }); }
      F.push({ p: [b[3], b[2], b[1], b[0]], c, k: kind });
      // make sure it faces out whatever the map's handedness
      const ct = P(0, 0, 0), nn = newell(F[4].p); if (nn.dot(b[0].clone().sub(ct)) < 0) F.forEach(f => f.p.reverse());
      B.add(F, q);
    };
    // chunk: closed loft from arbitrary rings of points
    B.chunk = (rings, q = {}) => { const L = loft(rings.map((p, i) => ({ v: i, p })), { closed: true, centre: q.centre }); B.hull(L, Object.assign({ c: MECH }, q)); return L; };
    B.tube = (a, b, r0, r1, n, q = {}) => {
      const d = b.clone().sub(a).normalize(), x = Math.abs(d.y) > .9 ? v3(1, 0, 0) : v3(0, 1, 0); x.cross(d).normalize(); const y = d.clone().cross(x);
      const ring = (c, r) => Array.from({ length: n }, (_, i) => c.clone().addScaledVector(x, Math.cos((i + .5) / n * TAU) * r).addScaledVector(y, Math.sin((i + .5) / n * TAU) * r));
      return B.chunk([ring(a, r0), ring(b, r1)], q);
    };
    /* faceted violet window in a frame. shape: [[x, y]...] metres in the plane at c facing n; f frame width */
    B.gem = (c, n, up, shape, f, q = {}) => {
      n = n.clone().normalize(); const r = up.clone().cross(n).normalize(), u = n.clone().cross(r), F = [];
      if (area2(shape) < 0) shape = shape.slice().reverse();
      const flatL = { metric: () => [1, 1] }, m = shape.length;
      const P = (p, h) => c.clone().addScaledVector(r, p[0]).addScaledVector(u, p[1]).addScaledVector(n, h);
      const cx = shape.reduce((a, p) => a + p[0], 0) / m, cy = shape.reduce((a, p) => a + p[1], 0) / m, sc = k => shape.map(p => [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k]);
      const o1 = offset(flatL, shape, -f), o2 = offset(flatL, shape, -f * .55), dep = q.dep === undefined ? f * .8 : q.dep, bul = q.bulge === undefined ? f * .5 : q.bulge;
      const deep = C('#4a10a6'), mid = C('#8b2cf2'), br = C('#c27aff'), hot = C('#e2b6ff'), fc = C(q.c || ARM2), fk = q.k === undefined ? K_ARM : q.k;
      const R = [[o1, -dep, 0], [o2, f * .35, 0], [shape, f * .12, 0], [sc(.93), -f * .25, 1], [sc(.55), bul, 1], [sc(.2), bul * 1.25, 1]];
      const cols = [null, null, null, [deep, mid], [mid, br], [br, hot]];
      for (let k = 0; k < R.length - 1; k++) for (let i = 0; i < m; i++) {
        const j = (i + 1) % m, A = R[k], D = R[k + 1], p = [P(A[0][i], A[1]), P(A[0][j], A[1]), P(D[0][j], D[1]), P(D[0][i], D[1])];
        if (k < 3) F.push({ p, k: k === 2 ? K_INK : fk, c: k === 2 ? C(INK) : k ? fc.clone().multiplyScalar(.7) : fc });
        else { const v = [1, .72, 1.12, .84, .95, .66][i % 6], g = cols[k + 1] || cols[5], a = (k === 3 ? deep : mid).clone().multiplyScalar(k === 3 ? 1 : v), b = (k === 3 ? mid : br).clone().multiplyScalar(k === 3 ? v : .7 + .3 * v); F.push({ p, k: K_GLOW, c: k === 4 ? b.lerp(a, .45) : [a, a, b, b] }); }
      }
      for (let i = 0; i < m; i++) F.push({ p: [P([cx, cy], bul * 1.3), P(R[5][0][i], R[5][1]), P(R[5][0][(i + 1) % m], R[5][1])], k: K_GLOW, c: br.clone().lerp(hot, i % 2 ? .75 : .25) });
      B.add(F, q);
      const s = Math.sqrt(Math.abs(area2(shape)));
      B.light(P([cx, cy], bul + f * .3), n, s * (q.spill || 1.6), q.halo === undefined ? s * .95 : q.halo, q.mir);
    };
    // light source: tints nearby surfaces (baked) and draws a soft halo
    const w3 = (p, x) => p.clone().applyMatrix4(x ? R.clone().multiply(B.m) : B.m), wd = (p, x) => p.clone().transformDirection(x ? R.clone().multiply(B.m) : B.m);
    const both = (mir, fn) => { fn(false); if (mir === undefined ? B.mir : mir) fn(true); };
    B.light = (p, n, spill, halo, mir) => both(mir, x => { const P = w3(p, x), N = wd(n, x); if (spill) B.glows.push({ p: P, n: N, r: spill }); if (halo) B.fx.push({ t: 0, p: P, n: N, a: halo, b: 0, part: B.part }); });
    B.flame = (p, d, w, len, mir) => both(mir, x => B.fx.push({ t: 1, p: w3(p, x), n: wd(d, x), a: w, b: len, part: 0 }));
    B.pt = p => w3(p, false);

    B.done = () => {
      const g = new THREE.BufferGeometry(), n = B.pos.length / 3, F = (a, k) => new THREE.BufferAttribute(new Float32Array(a), k);
      // light spilling from the windows onto the machinery around them
      const p = v3(), q = v3(), nn = v3();
      for (let i = 0; i < n; i++) {
        if (B.k[i * 4] >= K_GLOW) continue;
        p.set(B.pos[i * 3], B.pos[i * 3 + 1], B.pos[i * 3 + 2]); nn.set(B.nor[i * 3], B.nor[i * 3 + 1], B.nor[i * 3 + 2]); let s = 0;
        for (const l of B.glows) { q.copy(l.p).sub(p); const d = q.length(); if (d > l.r) continue; const f = 1 - d / l.r; q.multiplyScalar(1 / (d || 1)); s += f * f * Math.max(0, .35 + .65 * nn.dot(q)) * Math.max(0, .55 - q.dot(l.n)); }
        B.k[i * 4 + 1] = Math.min(1.2, s * 1.5);
      }
      g.setAttribute('position', F(B.pos, 3)); g.setAttribute('normal', F(B.nor, 3)); g.setAttribute('color', F(B.cl, 3)); g.setAttribute('uv', F(B.uv, 2)); g.setAttribute('aK', F(B.k, 4)); g.setAttribute('aInk', F(B.ik, 3));
      g.computeBoundingBox(); g.computeBoundingSphere();
      const x = { p: [], n: [], c: [], t: [] };
      B.fx.forEach((f, id) => { for (const [a, b] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) { x.p.push(f.p.x, f.p.y, f.p.z); x.n.push(f.n.x, f.n.y, f.n.z); x.c.push(a, b, f.a, f.b); x.t.push(f.t, (id * .37) % 1, f.part || 0); } });
      let fg = null;
      if (B.fx.length) { fg = new THREE.BufferGeometry(); fg.setAttribute('position', F(x.p, 3)); fg.setAttribute('normal', F(x.n, 3)); fg.setAttribute('aC', F(x.c, 4)); fg.setAttribute('aT', F(x.t, 3)); fg.boundingSphere = g.boundingSphere.clone(); fg.boundingSphere.radius *= 1.25; }
      return { geo: g, fx: fg };
    };
    return B;
  }
  // chamfered / pointed quad in (u, v): pf, pb push the middle of the two v edges out; k chamfers the corners
  const quad = (u0, u1, w0, w1, pf = 0, pb = 0, ku = 0, kv = 0) => {
    const m = (u0 + u1) / 2, p = [];
    p.push([u0 + ku, w0]); if (pb) p.push([m, w0 - pb]); p.push([u1 - ku, w0]); if (ku) p.push([u1, w0 + kv]);
    if (ku) p.push([u1, w1 - kv]); p.push([u1 - ku, w1]); if (pf) p.push([m, w1 + pf]); p.push([u0 + ku, w1]); if (ku) p.push([u0, w1 - kv]);
    if (ku) p.push([u0, w0 + kv]); return p;
  };
  // symmetric polygon from its +u half (first and last points on or near the centre line)
  const sym = h => h.concat(h.slice().reverse().filter(p => p[0] > 1e-6).map(p => [-p[0], p[1]]));

  /* =================== materials =================== */
  const ramp = (() => { const n = 32, d = new Uint8Array(n); for (let i = 0; i < n; i++) { const x = (i + .5) / n; d[i] = x < .5 ? 62 : x < .66 ? 150 : 255; } const t = new THREE.DataTexture(d, n, 1, THREE.LuminanceFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
  let texA = null, texM = null;
  function textures() {
    if (texA) return;
    seed = 77;
    const N = 512, wrapD = (g, fn) => { for (const x of [-N, 0, N]) for (const y of [-N, 0, N]) { g.save(); g.translate(x, y); fn(g); g.restore(); } };
    const mk = c => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = Math.min(4, SB.renderer.capabilities.getMaxAnisotropy()); return t; };
    { // armour: broad brushed tones, engraved lines, chips
      const [c, g] = cnv(N, N); g.fillStyle = '#ececec'; g.fillRect(0, 0, N, N);
      for (let i = 0; i < 26; i++) { const x = rr(0, N), y = rr(0, N), w = rr(60, 200), h = rr(20, 90), a = rr(-.3, .3), d = rand() < .5; wrapD(g, q => { q.translate(x, y); q.rotate(a); q.fillStyle = d ? 'rgba(120,110,140,.13)' : 'rgba(255,255,255,.3)'; q.beginPath(); q.moveTo(-w / 2, -h / 2); q.lineTo(w * .4, -h * .4); q.lineTo(w / 2, h * .3); q.lineTo(-w * .35, h / 2); q.fill(); }); }
      for (let i = 0; i < 8; i++) {
        const pts = [[rr(0, N), (i + rr(.2, .8)) * N / 8]]; let a = (i % 3 ? 0 : 1) * PI / 2 + rr(-.08, .08) + (rand() < .5 ? PI : 0), s = rand() < .5 ? -1 : 1;
        for (let k = 0; k < 3; k++) { const l = k === 1 ? rr(18, 44) : rr(60, 150), q = pts[pts.length - 1]; pts.push([q[0] + Math.cos(a) * l, q[1] + Math.sin(a) * l]); a += (k ? -s : s) * .8; }
        wrapD(g, q => { q.lineCap = 'round'; for (const [o, s, w] of [[1.8, 'rgba(255,255,255,.7)', 1.8], [0, 'rgba(38,30,56,.7)', 1.9]]) { q.strokeStyle = s; q.lineWidth = w; q.beginPath(); pts.forEach((p, j) => j ? q.lineTo(p[0], p[1] + o) : q.moveTo(p[0], p[1] + o)); q.stroke(); } });
      }
      for (let i = 0; i < 46; i++) { const x = rr(0, N), y = rr(0, N), l = rr(3, 15), a = rr(-.6, .6); wrapD(g, q => { q.strokeStyle = rand() < .5 ? 'rgba(60,50,80,.4)' : 'rgba(255,255,255,.7)'; q.lineWidth = 1.4; q.beginPath(); q.moveTo(x, y); q.lineTo(x + l, y + l * a); q.stroke(); }); }
      texA = mk(c);
    }
    { // machinery: stacked blocks, ribs, pipes; red channel tone, green channel small lights
      const [c, g] = cnv(N, N); g.fillStyle = '#8c008c'; g.fillRect(0, 0, N, N);
      const G = v => `rgb(${v},0,${v})`;
      for (let i = 0; i < 130; i++) {
        const x = Math.round(rr(0, 32)) * 16, y = Math.round(rr(0, 32)) * 16, w = 16 * Math.ceil(rr(1, 6)), h = 16 * Math.ceil(rr(.8, 5)), v = Math.round(rr(70, 215)), t = rand();
        wrapD(g, q => {
          q.fillStyle = G(20); q.fillRect(x - 2, y - 2, w + 4, h + 4); q.fillStyle = G(v); q.fillRect(x, y, w, h); q.fillStyle = G(Math.min(255, v + 45)); q.fillRect(x, y, w, 3);
          if (t < .3) { q.fillStyle = G(28); for (let k = 6; k < w - 4; k += 9) q.fillRect(x + k, y + 5, 4, h - 9); }
          else if (t < .5) { q.fillStyle = G(v * .55 | 0); q.fillRect(x + 5, y + h * .4, w - 10, 3); q.fillRect(x + 5, y + h * .65, w - 10, 3); }
        });
      }
      for (let i = 0; i < 3; i++) { const y = rr(0, N); wrapD(g, q => { q.fillStyle = G(18); q.fillRect(0, y, N, 9); q.fillStyle = G(150); q.fillRect(0, y + 2, N, 3); }); }
      for (let i = 0; i < 16; i++) { const x = rr(0, N), y = rr(0, N), w = rr(8, 34); wrapD(g, q => { q.fillStyle = '#ffffff'; q.fillRect(x, y, w, 4); }); }
      texM = mk(c);
    }
  }
  const NOISE = `
    float h3(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
    float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
      return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }\n`;
  const PART = `attribute vec4 aK; uniform mat4 uPart[${PARTS}];\n`;
  function hullMat(u) {
    const m = new THREE.MeshToonMaterial({ gradientMap: ramp, vertexColors: true });
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, u);
      s.vertexShader = PART + 'varying vec2 vT; varying vec3 vK; varying vec3 vP;\n' + s.vertexShader
        .replace('#include <beginnormal_vertex>', 'mat4 pM = uPart[int(aK.w + .5)]; vec3 objectNormal = mat3(pM) * normal;')
        .replace('#include <begin_vertex>', 'vec3 transformed = (pM * vec4(position, 1.)).xyz; vT = uv; vK = aK.xyz; vP = position;');
      s.fragmentShader = 'uniform sampler2D uTexA; uniform sampler2D uTexM; uniform float uTime, uDam, uFlash, uGlow, uN;\nvarying vec2 vT; varying vec3 vK; varying vec3 vP;\n' + NOISE + s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          float isM = step(.5, vK.x) * step(vK.x, 1.5), isG = step(1.5, vK.x) * step(vK.x, 2.5), isA = step(vK.x, .5);
          vec3 tA = texture2D(uTexA, vT).rgb, tM = texture2D(uTexM, vT).rgb;
          diffuseColor.rgb *= mix(vec3(1.), tA * tA, isA) * mix(1., .35 + tM.r * 1.5, isM);
          float lamp = isM * smoothstep(.4, .8, tM.g), burn = 0., ember = 0.;
          if (uDam > .001) {
            vec3 dP = vP * uN * 1.5 + 60.; float nz = n3(dP) * .55 + n3(dP * 2.7) * .3 + n3(dP * 8.) * .15, th = .84 - uDam * .42;
            burn = smoothstep(th, th + .05, nz); ember = smoothstep(th, th + .02, nz) * (1. - smoothstep(th + .02, th + .045, nz)) * (.5 + .5 * sin(uTime * 3. + vP.x + vP.z * 2.));
            diffuseColor.rgb *= 1. - burn * (1. - isG) * .66 - smoothstep(th - .1, th, nz) * .24;
          }`)
        .replace('gl_FragColor = vec4( outgoingLight', `
          vec3 cN = normalize(normal), cV = normalize(vViewPosition), wN = inverseTransformDirection(cN, viewMatrix);
          float cR = 1. - saturate(dot(cN, cV));
          #if NUM_DIR_LIGHTS > 0
            float hl = dot(cN, directionalLights[0].direction) * .5 + .5;
            outgoingLight *= mix(.8, 1.08, floor(hl * 6.) / 6.);
            outgoingLight += diffuseColor.rgb * directionalLights[0].color * step(.8, cR) * step(-.1, hl - .5) * .18 * isA;
          #endif
          outgoingLight += diffuseColor.rgb * vec3(.52, .42, .78) * max(0., .25 - wN.y * .75);   // violet bounce under the hull
          float beat = uGlow * (.88 + .12 * sin(uTime * 2.6 + vP.z * .05));
          outgoingLight += vec3(.42, .07, .95) * vK.y * beat * (.16 + diffuseColor.rgb * 1.6);
          outgoingLight = mix(outgoingLight, vec3(.55, .13, 1.) * beat, lamp * .85);
          vec3 gl = vColor * beat * (1. + .25 * step(.35, 1. - cR)) + vec3(.25, .12, .4) * smoothstep(.55, 1., cR) * .5;
          outgoingLight = mix(outgoingLight, gl * (1. - burn * .75), isG);
          outgoingLight += vec3(1., .22, .42) * ember * .6;
          outgoingLight = mix(outgoingLight, vec3(1., .86, 1.), uFlash * .75);
          gl_FragColor = vec4( outgoingLight`);
    };
    m.customProgramCacheKey = () => 'shipHull';
    return m;
  }
  function inkMat(u) {
    const m = new THREE.MeshBasicMaterial({ color: col(INK), side: THREE.BackSide });
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, u);
      // about one and a half pixels at any distance; small fittings lose their outline far away
      s.vertexShader = PART + 'attribute vec3 aInk; uniform float uInk;\n' + s.vertexShader.replace('#include <begin_vertex>', `
        mat4 pM = uPart[int(aK.w + .5)]; vec3 transformed = (pM * vec4(position, 1.)).xyz;
        float iD = length((modelViewMatrix * vec4(transformed, 1.)).xyz);
        transformed += mat3(pM) * aInk * clamp(iD * .0019, .02, uInk) * (aK.z > .9 ? 1. : aK.z * (1. - smoothstep(60., 220., iD)));`);
    };
    m.customProgramCacheKey = () => 'shipInk';
    return m;
  }
  function depthMat(u) {
    const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    m.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.vertexShader = PART + s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = (uPart[int(aK.w + .5)] * vec4(position, 1.)).xyz;'); };
    m.customProgramCacheKey = () => 'shipDepth';
    return m;
  }
  // additive light: halos (0) turn to the viewer, flames (1) and the core's beam (2) turn around their axis
  function fxMat(u) {
    return new THREE.ShaderMaterial({
      uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), u), fog: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: `attribute vec4 aC; attribute vec3 aT; uniform mat4 uPart[${PARTS}]; uniform float uThrust, uTime; varying vec2 vQ; varying float vA, vTy, vPh, vD;
        void main() {
          mat4 pM = uPart[int(aT.z + .5)]; vec4 c = modelViewMatrix * pM * vec4(position, 1.); vec3 n = normalize(normalMatrix * mat3(pM) * normal);
          float s = length(modelMatrix[0].xyz); vTy = aT.x; vPh = aT.y; vA = 1.;
          if (aT.x < .5) { vQ = vec2(aC.x, aC.y * 2. - 1.); vA = smoothstep(-.1, .6, dot(n, normalize(-c.xyz))); c.xyz += normalize(-c.xyz) * aC.z * s * .55; c.xy += vQ * aC.z * s; }
          else {
            float len = aC.w * s; if (aT.x < 1.5) len *= uThrust * (.92 + .08 * sin(uTime * 37. + aT.y * 40.));
            vQ = vec2(aC.x, aC.y); c.xyz += n * len * aC.y; vec3 sd = cross(n, normalize(c.xyz)); sd /= max(length(sd), .15);
            c.xyz += sd * aC.x * aC.z * s;
          }
          vD = -c.z; gl_Position = projectionMatrix * c;
        }`,
      fragmentShader: `uniform vec3 fogColor; uniform float fogNear, fogFar, uTime, uGlow, uDam, uFlash; varying vec2 vQ; varying float vA, vTy, vPh, vD;
        void main() {
          vec3 c; float a;
          if (vTy < .5) { float r = length(vQ); if (r > 1.) discard; a = pow(1. - r, 1.7) * .26 * vA; c = mix(vec3(.45, .08, 1.), vec3(.75, .45, 1.), pow(1. - r, 5.)); }
          else if (vTy < 1.5) {
            float e = 1. - abs(vQ.x), y = vQ.y, w = e - y * y * .75; w = clamp(w / .5, 0., 1.);
            a = w * w * (1. - y) * (.8 + .2 * sin(y * 24. - uTime * 40. + vPh * 9.)); c = mix(vec3(.42, .06, 1.), vec3(1., .82, 1.), smoothstep(.55, 1., e) * (1. - y));
          } else {
            float e = 1. - abs(vQ.x), y = vQ.y, k = smoothstep(.86, .97, e);
            a = (pow(e, 2.6) * .42 + k * .75) * (1. - smoothstep(.55, 1., y)) * (.86 + .14 * sin(y * 160. - uTime * 14.)) * (1. - uDam * .55 * step(.35, fract(sin(floor(uTime * 17.) * 12.9898) * 43758.5)));
            c = mix(vec3(.5, .1, 1.), vec3(1., .86, 1.), k);
          }
          float f = smoothstep(fogNear, fogFar, vD); if (vTy > 1.5) f *= .45;
          gl_FragColor = vec4(c * uGlow * (1. + uFlash), a * (1. - f));
        }`
    });
  }

  /* =================== the models =================== */
  const M = SB.U.M, DEF = {};
  // half ring of a hull, 7 corners: spine, ridge, shoulder, chine, flank, keel edge, keel
  const sec = (z, w, yt, ym, yb, o = {}) => ({ v: z, p: [[0, yt, z], [w * (o.a || .32), yt - (yt - ym) * .07, z], [w * (o.b || .74), lerp(yt, ym, o.s || .45), z], [w, ym, z], [w * .84, lerp(ym, yb, .38), z], [w * .42, lerp(ym, yb, .92), z], [0, yb, z]] });
  // wing section across x: leading edge, two top ridges, trailing edge, two bottom ridges
  const wsec = (x, le, te, y, t, o = {}) => ({ v: x, p: [[x, y, le], [x, y + t * .55, lerp(le, te, .22)], [x, y + t * .5, lerp(le, te, .68)], [x, y + (o.te || 0), te], [x, y - t * .45, lerp(le, te, .66)], [x, y - t * .5, lerp(le, te, .25)]] });
  // hollow thruster: dark barrel, glowing throat, flame
  function thruster(B, p, r, len, fl, q = {}) {
    const ring = (z, k, n = 8) => Array.from({ length: n }, (_, i) => { const a = (i + .5) / n * TAU; return v3(p.x + Math.cos(a) * r * k * (q.w || 1), p.y + Math.sin(a) * r * k, p.z + z); });
    B.chunk([ring(len, .7), ring(len * .55, 1.02), ring(.12 * r, 1), ring(0, .92)], { c: (i) => i === 1 ? '#5a5272' : MECH, nocap: false, cap: INK, capK: K_INK, mir: q.mir });
    const g = [ring(-.02 * r, .8), ring(-.05 * r, .42)], F = [], a = C('#7a1ff0'), b = C('#d08cff'), h = C('#fbeaff'), c = v3(p.x, p.y, p.z - .06 * r);
    for (let i = 0; i < 8; i++) { const j = (i + 1) % 8; F.push({ p: [g[0][j], g[0][i], g[1][i], g[1][j]], c: [a, a, b, b], k: K_GLOW }, { p: [g[1][j], g[1][i], c], c: [b, b, h], k: K_GLOW }); }
    B.add(F, { ink: 0, mir: q.mir });
    B.light(v3(p.x, p.y, p.z - .1 * r), v3(0, 0, -1), r * 4, r * 1.9, q.mir);
    B.flame(v3(p.x, p.y, p.z), v3(0, 0, -1), r * .95 * (q.w || 1), fl, q.mir);
  }
  // twin-barrel turret, authored at its own origin (base on y = 0, barrels along +Z)
  function turret(B, s, part, q = {}) {
    const old = B.m, pp = B.part; B.part = part; B.m = new M4().makeScale(s, s, s);
    const oct = (y, rx, rz, z0 = 0) => [[.5, 1], [1, .45], [1, -.6], [.6, -1], [-.6, -1], [-1, -.6], [-1, .45], [-.5, 1]].map(p => v3(p[0] * rx, y, p[1] * rz + z0));
    B.chunk([oct(-.35, .95, .95), oct(.12, .95, .95)], { c: MECHD, mir: false });
    const L = B.chunk([oct(.12, 1.05, 1.15), oct(.42, 1.15, 1.35), oct(.82, .62, .7, -.12)], { c: ARMD, k: K_ARM, mir: false });
    B.plate(L, [[-1.9, .1], [.9, .1], [.8, 1.75], [-1.8, 1.75]].map(p => [p[0] + 8, p[1]]), { h: .1, mir: false, c: ARM });
    for (const x of [-.42, .42]) {
      B.tube(v3(x, .42, .7), v3(x, .42, 2.1), .2, .16, 6, { c: MECH, mir: false }); B.tube(v3(x, .42, 2.05), v3(x, .42, 2.6), .23, .2, 6, { c: ARM2, k: K_ARM, mir: false });
      B.light(v3(x, .42, 2.62), v3(0, 0, 1), 0, .4, false);
    }
    B.tube(v3(0, .5, .8), v3(0, .5, 1.25), .22, .12, 6, { c: '#9a3dff', k: K_GLOW, ink: 0, mir: false });
    B.m = old; B.part = pp;
  }

  /* ---- fighter: patrol escort, arrowhead with forward claws ---- */
  DEF.fighter = () => {
    seed = 11; const B = Builder({ tex: 6, ph: .13, lw: .035 });
    const L = loft([sec(7.2, .08, -.3, -.36, -.42), sec(5, .85, .26, -.25, -.85), sec(2.6, 1.5, .8, -.1, -1.1), sec(0, 1.95, 1.2, .05, -1.1), sec(-2.6, 1.75, 1.08, .1, -.9), sec(-5, .8, .62, .1, -.42), sec(-7.2, .06, .22, .16, .1)], { mirror: true });
    B.hull(L);
    // nose, canopy, spine
    for (const s of [0]) {
      B.plate(L, sym([[0, 7.1], [1.5, 6.6], [2.5, 5.2], [2.2, 3.9], [.9, 4.4], [0, 4.1]]), { mir: false });
      B.plate(L, sym([[0, 4], [.8, 3.9], [1.05, 2.4], [.9, .9], [0, .3]]), { mir: false, h: .17, c: '#2c2742', k: K_MECH });
      B.plate(L, sym([[0, 3.7], [.42, 3.4], [.5, 2.2], [.34, 1.2], [0, .9]]), { mir: false, h: .23, b: .05, c: '#a24bff', k: K_GLOW, ink: 0, grad: { c: '#efd2ff', a: 1, b: 3.6 } });
      B.plate(L, sym([[0, .1], [.95, .7], [1.4, -1], [1.1, -3], [.7, -5.2], [0, -6.9]]), { mir: false, h: .2 });
    }
    B.mir = true;
    B.plate(L, [[1.2, 4], [2.4, 3.6], [2.75, 1.6], [2.6, -.4], [1.7, -.5], [1.3, 1]], { h: .17 });
    B.plate(L, [[1.6, -.8], [2.7, -.7], [2.85, -2.4], [2.2, -5], [1.4, -6.2], [1.25, -3.2]], { h: .15, c: ARM2 });
    B.plate(L, [[3.1, 6], [4.1, 5.2], [4.6, 2.6], [4.2, .4], [3.2, 1.2]], { c: ARM2 });
    B.plate(L, [[3.2, .6], [4.3, 0], [4.7, -2.4], [3.6, -4.6], [3.15, -2]], { c: ARMD });
    B.strip(L, [[2.93, 3.4], [2.93, .6]], .07, .06);
    B.mir = false;
    { const r = (z, w, a, b) => [[-1, a], [-.7, b], [.7, b], [1, a]].map(p => v3(p[0] * w, p[1], z)); B.chunk([r(1.5, .7, -.7, -1.2), r(4, .8, -.5, -1.3), r(5.5, .66, -.4, -1.28)], { c: MECH }); }
    B.gem(v3(0, -.82, 5.55), v3(0, -.2, 1), v3(0, 1, 0), [[-.42, .2], [-.26, .42], [.26, .42], [.42, .2], [.26, -.36], [-.26, -.36]], .17, { dep: .6, halo: 1.3 });
    // claws: an arm from the shoulder, outer point, forward tip
    const dro = x => .4 - Math.max(0, x - 2.2) * .34, W = sheet((x, z) => v3(x, dro(x) + (x > 5.6 ? (x - 5.6) * -.25 : 0), z), [1, 2.6, 4, 5.6, 7.2], [-5.5, -2.6, -.6, 1.4, 4], -1);
    B.mir = true;
    B.plate(W, [[1.1, .7], [2.9, 1], [4.3, .4], [5.6, -.6], [4.6, -2.7], [2.6, -3], [1, -2.2]], { solid: true, h: .22, d: .34, c: MECH, k: K_MECH, side: MECHD });
    B.plate(W, [[1.9, -.6], [2.4, -3.4], [3.1, -4.5], [3.5, -3.7], [4.9, -3.1], [4.5, -1.3], [3.2, -.5]], { solid: true, h: .42, d: -.1, b: .2 });
    B.plate(W, [[4.35, -1.5], [4.9, -3.2], [6.7, -.9], [5.5, 1.4], [3.9, 4.3], [4.0, 2.3], [4.8, .4]], { solid: true, h: .38, d: .1, b: .46, under: ARMD });
    B.plate(W, [[5, -.6], [5.8, -.7], [5, 1], [4.4, 2.2], [5.05, .5]], { h: .46, b: .04, d: -.3, c: '#9a3dff', k: K_GLOW, ink: 0 });
    B.greeble(W, 2.2, 4.4, -.3, .5, 6, .17);
    B.tube(v3(2.5, -.35, -.4), v3(2.5, -.35, 2.6), .17, .12, 6, { c: MECH }); B.tube(v3(2.5, -.35, 2.5), v3(2.5, -.35, 3.1), .17, .14, 6, { c: ARM2, k: K_ARM });
    thruster(B, v3(2.55, -.1, -3.7), .48, 2, 3.4);
    // tail fins
    const T = sheet((a, h) => v3(.55 + h * .42, .5 + h, a), [-7.5, -5, -2.5], [-.4, .6, 1.9], 0);
    B.plate(T, [[-2.7, -.2], [-5.2, -.2], [-7.2, 1.75], [-6, 1.5], [-4, .7]], { both: true, h: .09, b: .12 });
    B.mir = false;
    return { B, foot: 1.6, muz: [[-2.5, -.35, 3.2], [2.5, -.35, 3.2]], ink: .16, noise: .7,
      hit: [[0,0.1,-0.3,2.1],[0,-0.4,3.4,1.9],[3.4,-0.1,-2.1,1.3],[-3.4,-0.1,-2.1,1.3],[0,0.1,-3.3,1.8],[5.2,-0.6,-0.3,1.3],[-5.2,-0.6,-0.3,1.3],[2.2,-0.1,0.4,1.4],[-2.2,-0.1,0.4,1.4],[4.3,-0.4,2.4,1],[-4.3,-0.4,2.4,1]] };
  };

  /* ---- lander: troop transport ---- */
  DEF.lander = () => {
    seed = 21; const B = Builder({ tex: 13, ph: .3, lw: .075 }), FOOT = 7.4;
    const L = loft([sec(23, .12, -.5, -.6, -.7), sec(18.5, 1.7, .55, -.4, -1.35), sec(13, 3, 1.85, -.1, -2.2), sec(7, 4, 2.9, .2, -2.9), sec(1, 4.5, 3.3, .35, -3.1), sec(-5, 4.2, 2.9, .4, -3), sec(-10.5, 3.2, 2, .3, -2.2), sec(-16, 1.9, 1.15, .15, -1), sec(-23, .1, .15, .05, -.05)], { mirror: true });
    B.hull(L);
    // canopy: dark capsule with a violet slit
    B.plate(L, sym([[0, 20.6], [.9, 19], [1.45, 16], [1.35, 12.5], [.8, 9.9], [0, 9.2]]), { mir: false, h: .42, c: '#2a2540', k: K_MECH, b: .3 });
    B.plate(L, sym([[0, 19.2], [.5, 17.8], [.55, 13.4], [.3, 11.6], [0, 11.2]]), { mir: false, h: .56, b: .1, c: '#8a2cf2', k: K_GLOW, ink: 0, grad: { c: '#f3dcff', a: 11.5, b: 18.5 } });
    B.light(L.at(0, 15.5, .8), v3(0, 1, .2), 4, 2.6, false);
    // dorsal shell: three overlapping steps
    B.plate(L, sym([[0, -10.4], [.7, -9.2], [1.1, -5.5], [1.5, -4], [1.2, .2], [0, 1.4]]), { mir: false, h: .38 });
    B.plate(L, sym([[0, 9.6], [.75, 10.2], [1.35, 12.2], [1.75, 12.6], [1.9, 9], [1.5, 3], [1.75, 1.2], [.8, -2.6], [0, -4.2]]), { mir: false, h: .62, d: .1, b: .24 });
    B.strip(L, [[0, 9.2], [0, -3.6]], .1, .66, { k: K_INK, mir: false });
    B.mir = true;
    // mandibles: flare off the hull towards the back
    B.plate(L, [[1.1, 21.9], [2.5, 21.9], [3.05, 19], [3.1, 14], [2.86, 8.8], [2.62, 12], [2.05, 14.5], [1.62, 17.4], [1.2, 20.3]], { solid: true, h: .34, d: .16, lift: (u, z) => Math.max(0, 16 - z) * .2, under: MECHD });
    B.plate(L, [[1.95, 11.6], [2.55, 11.4], [2.75, 7], [2.7, 2], [2.2, .8], [1.62, 3.2], [2.02, 8.4]], { h: .45, c: ARM2 });
    B.plate(L, [[1.9, .4], [2.65, 1.2], [2.75, -3], [2.4, -8.4], [1.9, -10], [1.62, -5.2], [1.3, -4.4], [1.65, -2]], { h: .42 });
    B.plate(L, [[.9, -5.8], [1.5, -5.4], [1.85, -10.6], [2.3, -14.8], [1.6, -17.2], [.75, -13]], { h: .34, solid: true, d: .05, lift: (u, z) => Math.max(0, -11 - z) * .1 });
    // flank: overlapping scales, tails flared out
    B.plate(L, [[3.1, 16.5], [3.72, 14.6], [4.1, 9], [3.9, 4.4], [3.35, 5.8], [3.08, 9]], { h: .34, c: ARM });
    B.plate(L, [[3.1, 4.6], [3.95, 5.4], [4.3, .6], [3.95, -4.6], [3.35, -7.8], [3.1, -3]], { h: .4, solid: true, d: .05, lift: (u, z) => Math.max(0, -2 - z) * .14 });
    B.plate(L, [[3, -8.2], [3.8, -6.4], [4.15, -10], [3.6, -14.6], [2.9, -13.4]], { h: .28, c: ARM2 });
    B.plate(L, [[4.25, 12.4], [5, 10.4], [5.15, 5], [4.6, 2.2], [4.35, 7]], { h: .24, c: ARMD });
    B.plate(L, [[4.4, 1], [5.05, 1.4], [5.1, -6], [4.5, -9.6], [4.2, -5]], { h: .24, c: ARMD });
    B.strip(L, [[2.94, 7.6], [2.9, 1], [2.92, -7.4]], .2, .08);
    B.strip(L, [[3.62, 20], [3.6, 17.4]], .22, .08);
    B.greeble(L, 2.4, 3.1, -12, -8, 9, .3); B.greeble(L, 4.2, 5.8, -9, 12, 26, .32); B.greeble(L, .2, .8, -14, -10.6, 5, .28);
    // tail spike: a long violet exhaust blade
    B.plate(L, [[.12, -14], [1, -13.8], [1.5, -17.6], [.6, -21.6], [.1, -22.4]], { h: .3, b: .12, c: '#7a22e6', k: K_GLOW, ink: 0, grad: { c: '#d79cff', a: -16, b: -21 } });
    B.plate(L, [[2.8, -14.4], [3.8, -15.4], [3.4, -21], [2.6, -21.6]], { h: .2, c: ARMD });
    B.light(v3(0, 1.2, -17.5), v3(0, 1, -.3), 6, 3, false);

    // wings: arched arms, a dark spar carrying separate plates, drooping split tips
    const W = loft([wsec(2.6, 5.4, -7.6, .9, 2.5), wsec(6, 3.6, -8.2, 1.25, 2.1), wsec(9.5, 1.2, -9.4, .7, 1.7), wsec(12.6, -1.8, -11, -.6, 1.3), wsec(15.2, -6, -13.4, -2.3, .75), wsec(17.4, -12.6, -15.6, -4, .16)], { closed: true });
    B.hull(W, { nocap: true });
    B.plate(W, [[.12, 3.6], [.1, 6.7], [.95, 7.4], [2.1, 6.6], [2.7, 5], [2.3, 3.6]], { h: .34, d: .1 });
    B.plate(W, [[.1, 7.2], [.06, 10.6], [1.05, 11.6], [2.4, 10.3], [2.86, 7.6], [2.2, 7.1], [1.05, 7.9]], { h: .46, solid: true, d: 0, lift: (u, x) => Math.max(0, x - 9.5) * .1, c: ARM });
    B.plate(W, [[.04, 11.2], [.04, 14.8], [.6, 17.2], [1.5, 16], [2.2, 12.6], [2.9, 10.9], [2.45, 10.8], [1.1, 12.2]], { h: .3, solid: true, d: .06 });
    B.plate(W, [[2.3, 13.6], [1.9, 16.6], [2.7, 18.3], [2.95, 15], [2.9, 12.4]], { h: .22, solid: true, d: .1, c: ARM2 });
    B.plate(W, [[5.95, 7.4], [5.95, 13.4], [5.3, 14], [5, 10.6], [5.2, 7.6]], { h: .22, c: ARMD });
    B.plate(W, [[4.8, 4.4], [4.9, 10], [4.1, 11.6], [3.4, 9.4], [3.5, 5]], { h: .22, c: ARMD });
    B.strip(W, [[5.98, 6.6], [5.98, 14.6]], .22, .1);
    B.strip(W, [[1.55, 12.9], [1.35, 15.6]], .3, .34);
    B.greeble(W, 2.7, 3.4, 4, 12, 12, .28); B.greeble(W, 4, 5.8, 4, 12.5, 18, .3);
    // outrigger pods on the wings
    const px = 11.6, pod = (z, w, h, y = -.2) => [[0, 1], [.75, .55], [1, -.1], [.55, -.9], [-.55, -.9], [-1, -.1], [-.75, .55]].map(p => v3(px + p[0] * w, y + p[1] * h, z));
    const Pd = loft([[4.6, .08, .1, -.9], [1, .8, .7, -.7], [-4, 1.25, 1, -.4], [-9, 1.05, .85, -.3], [-15.6, .06, .08, -.5]].map(a => ({ v: a[0], p: pod(...a) })), { closed: true });
    B.hull(Pd, { c: MECHD });
    B.plate(Pd, [[-1.4, 1.2], [-.9, 3.8], [.9, 3.8], [1.9, 1], [1.7, -3], [.8, -4.4], [0, -3], [-.8, -4.4], [-1.5, -2.8]], { h: .28 });
    B.plate(Pd, [[-1.6, -5], [-.8, -4.9], [0, -3.9], [.8, -4.9], [1.8, -5.2], [1.4, -10.6], [0, -12.4], [-1.2, -10.6]], { h: .26, c: ARM2 });
    B.plate(Pd, [[-.8, -11.2], [0, -12.8], [.9, -11.2], [.4, -14.6], [-.4, -14.6]], { h: .16, b: .05, c: '#9a3dff', k: K_GLOW, ink: 0 });
    B.greeble(Pd, 2.4, 4.6, -8, 1, 10, .26);
    // engines under the wing roots
    thruster(B, v3(5.6, -.2, -9.6), 1.05, 5.5, 8, { w: 1.25 });
    B.mir = false;

    // brow and front core
    const ch = (z, w, yt, yb) => [[-.55, yt], [-1, lerp(yt, yb, .3)], [-.8, lerp(yt, yb, .75)], [-.4, yb], [.4, yb], [.8, lerp(yt, yb, .75)], [1, lerp(yt, yb, .3)], [.55, yt]].map(p => v3(p[0] * w, p[1], z));
    const Ch = B.chunk([ch(4, 2.4, -1.6, -3.4), ch(9, 2.6, -1.4, -4.1), ch(13.4, 2.3, -1.2, -4), ch(15.4, 1.8, -1.2, -3.6)], { c: MECH });
    B.gem(v3(0, -2.35, 15.5), v3(0, -.12, 1), v3(0, 1, 0), [[-.8, .95], [.8, .95], [1.3, .3], [.7, -1], [-.7, -1], [-1.3, .3]], .38, { dep: .8, spill: 3, halo: 3.4 });
    B.plate(Ch, [[.1, 1.2], [1.9, 1.3], [2.1, 2.8], [.9, 2.9], [.2, 2.4]], { h: .22, c: ARM2, mir: true });
    // belly bay
    const rampTop = v3(0, -3.0, -3.6);
    B.box((x, y, z) => v3(x, -2.85 - y, z), 1.7, .22, 4.6, .97, '#16131f', K_MECH, { ink: 0 });
    const parts = [];
    { // ramp, hinged at its back edge, authored closed (lying along +Z)
      const len = 9.6; B.part = 5; const S = sheet((x, z) => v3(x, -.12, z), [-1.5, 0, 1.5], [0, 3, 6, len], -1);
      B.plate(S, [[-1.5, 0], [1.5, 0], [1.5, len - .8], [1, len], [-1, len], [-1.5, len - .8]], { solid: true, h: .1, d: .22, b: .06, c: '#5d5675', k: K_ARM, under: ARMD });
      for (let i = 0; i < 9; i++) B.strip(S, [[-1.1, .9 + i], [1.1, .9 + i]], .12, .13, { k: K_INK });
      for (const x of [-1.34, 1.34]) B.strip(S, [[x, .4], [x, len - 1]], .12, .14);
      B.part = 0; parts[5] = { p: rampTop, open: Math.asin((FOOT + rampTop.y - .1) / len), len };
    }
    // legs
    [[3, -1.6, 8.6, 1, 1], [-3, -1.6, 8.6, 1, -1], [3.7, -1.7, -8.4, -1, 1], [-3.7, -1.7, -8.4, -1, -1]].forEach((g, i) => {
      B.part = 1 + i; const H = FOOT + g[1], sx = g[4], fx = 1.7 * sx, kz = .5 * g[3];
      const bar = (y, w, d, x, z) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(p => v3(x + p[0] * w, y, z + p[1] * d));
      B.chunk([bar(.5, .55, .6, 0, 0), bar(-H * .45, .42, .5, fx * .55, kz), bar(-H * .52, .4, .42, fx * .62, kz)], { c: '#55506e', k: K_MECH });
      const S = B.chunk([bar(-H * .3, .62, .66, fx * .36, kz * .6), bar(-H * .62, .5, .58, fx * .74, kz), bar(-H * .74, .3, .4, fx * .86, kz * .8)], { c: ARM, k: K_ARM });
      B.chunk([bar(-H * .6, .2, .22, fx * .7, kz), bar(-H + .3, .22, .24, fx, 0)], { c: '#77718c' });
      B.chunk([bar(-H + .42, .5, .6, fx, 0), bar(-H + .16, 1, 1.25, fx, 0), bar(-H, 1.05, 1.3, fx, 0)], { c: ARM2, k: K_ARM });
      parts[1 + i] = { p: v3(g[0], g[1], g[2]), fx: g[3], fz: -sx };
    });
    B.part = 0;
    return { B, foot: FOOT, ink: .3, noise: .23, parts, ramp: [0, -FOOT, rampTop.z + 9.6 * Math.cos(parts[5].open) + .8], core: [15.5, -FOOT, 13],
      muz: [[-11.6, -.9, 4.9], [11.6, -.9, 4.9], [0, -2.4, 16.2]],
      setGear(k, P) {
        for (let i = 1; i < 5; i++) { const g = parts[i], f = 1 - sstep(0, .7, k); P[i].rotation.set(-g.fx * f * 1.45, 0, g.fz * f * .1); P[i].scale.setScalar(lerp(1, .4, f)); P[i].position.copy(g.p); P[i].position.y += f * 1.3; P[i].position.x *= 1 - f * .35; }
        P[5].position.copy(parts[5].p); P[5].rotation.x = parts[5].open * sstep(.45, 1, k);
      },
      hit: [[0,0,4.8,5.3],[0,0,-5.2,4.8],[0,-1,12.8,4.5],[9.9,0.5,-3.2,2.9],[-9.9,0.5,-3.2,2.9],[11.9,-0.5,-7.2,2.6],[-11.9,-0.5,-7.2,2.6],[0,0,-12.2,3.7],[5.9,1,-0.2,3],[-5.9,1,-0.2,3],[5.9,0.5,-6.8,3],[-5.9,0.5,-6.8,3],[0,-0.5,18.8,2.6],[15.4,-2.5,-10.2,2],[-15.4,-2.5,-10.2,2],[0,0,-18.2,2.4],[0,0,-2.8,5],[10.9,-0.5,0.2,2.3],[-10.9,-0.5,0.2,2.3]] };
  };

  /* ---- battleship ---- */
  DEF.battleship = () => {
    seed = 31; const B = Builder({ tex: 17, ph: .42, lw: .1 });
    const L = loft([sec(37.5, .15, -.9, -1, -1.15), sec(29.5, 3, 1.4, -.6, -2.5), sec(20, 5.2, 3.3, -.3, -3.8), sec(11, 6.8, 4.7, 0, -4.8), sec(3, 7.2, 5.3, .3, -5.6), sec(-7, 7.6, 5.8, .5, -5.8), sec(-17, 6.8, 5.1, .4, -4.9), sec(-26, 4.8, 3.6, .3, -3.2), sec(-37.5, .3, .9, .4, 0)], { mirror: true });
    B.hull(L);
    /* prow: four stepped shells */
    B.plate(L, sym([[0, 37], [2.2, 36.4], [2.95, 31], [2.7, 25], [2.2, 26.6], [1.2, 24.6], [.5, 26.8], [0, 26]]), { mir: false, h: .42 });
    B.plate(L, sym([[0, 25.2], [.5, 26], [1.15, 23.7], [1.9, 24.6], [1.7, 18.4], [1.2, 14.4], [.4, 15.6], [0, 14.6]]), { mir: false, h: .66, b: .3 });
    B.strip(L, [[0, 36], [0, 27]], .14, .47, { k: K_INK, mir: false });
    B.mir = true;
    B.plate(L, [[2.15, 25.6], [2.75, 24], [3.05, 19], [2.95, 11.4], [2.5, 13.6], [1.95, 12.2], [1.6, 13.6], [1.95, 19]], { h: .6, solid: true, d: 0, lift: (u, z) => Math.max(0, 15 - z) * .12 });
    B.plate(L, [[3.12, 34], [3.9, 31], [4.3, 22], [4, 14.6], [3.5, 17], [3.12, 14]], { h: .5, c: ARM2 });
    B.plate(L, [[4.4, 24], [5.1, 21], [5.2, 13.5], [4.4, 12]], { h: .34, c: ARMD });
    B.strip(L, [[2.98, 33], [3.02, 22]], .3, .12); B.strip(L, [[3.7, 13.4], [3.7, 10.6]], .7, .1);
    /* midships: armoured shoulders with the machinery showing between them */
    B.plate(L, [[.12, 13.6], [1.1, 12.4], [1.7, 11.6], [1.85, 4.6], [1.3, 2.2], [.12, 3.4]], { h: .72, b: .3 });
    B.plate(L, [[1.95, 10.8], [2.6, 12.2], [2.98, 9], [2.98, 1.6], [2.5, -.6], [1.98, 1.4], [2.1, 5.4]], { h: .9, b: .36, c: ARM });
    B.plate(L, [[.12, -1.4], [1.4, -.4], [2.2, -2], [2.9, -2.6], [2.98, -11], [2.3, -14.4], [1.4, -12.6], [.8, -15], [.12, -14]], { h: .75, b: .34 });
    B.plate(L, [[1.05, -16.4], [2.2, -15.8], [2.95, -13.4], [2.98, -20], [2.6, -27], [1.9, -31], [1.7, -24], [1.05, -22]], { h: .62, solid: true, d: 0, lift: (u, z) => Math.max(0, -22 - z) * .12 });
    B.plate(L, [[3.1, 10.4], [3.95, 12.6], [4.35, 7], [4.1, 1.6], [3.6, 3.4], [3.1, .4]], { h: .62 });
    B.plate(L, [[3.1, -.8], [3.6, 1.6], [4.2, -.6], [4.45, -9], [3.9, -15.4], [3.3, -12.4], [3.1, -13.6]], { h: .7, solid: true, d: 0, lift: (u, z) => Math.max(0, -8 - z) * .14 });
    B.plate(L, [[3.1, -15], [3.7, -17], [4.1, -23], [3.4, -31], [3.05, -26]], { h: .45, c: ARM2 });
    B.plate(L, [[4.5, 1], [5.3, 0], [5.35, -11], [4.7, -16], [4.5, -9]], { h: .4, c: ARMD });
    // tail: overlapping scales down to the spike
    B.plate(L, [[.1, -24.6], [.95, -24], [1.7, -27], [1.75, -31.6], [1, -34], [.1, -36.4]], { h: .4, c: ARM2 }); B.plate(L, [[1.85, -30.4], [2.95, -27.6], [2.9, -33], [2, -36.6]], { h: .34 });
    // second skin on the shoulders, lifted clear at the back
    B.plate(L, [[1.5, 9.6], [2.3, 9.2], [2.75, 5], [2.6, -3.6], [2.05, -7.6], [1.75, -1], [1.35, 2.6], [1.7, 5.6]], { h: 1.5, b: .4, solid: true, d: -.8, lift: (u, z) => Math.max(0, 2 - z) * .1 });
    B.greeble(L, .3, 2.9, -.4, 1.4, 14, .5); B.greeble(L, .15, 1, -22, -15.6, 12, .5); B.greeble(L, 4.4, 5.8, -20, 10, 34, .5); B.greeble(L, 2, 3, 12, 15, 6, .4);
    B.strip(L, [[2.2, -1.1], [2.9, -1.4]], .4, .1);
    B.mir = false;

    /* wings: broad manta arms with forward claws */
    const W = loft([wsec(4, 11, -15, .4, 4), wsec(9, 8.5, -15.5, .9, 3.3), wsec(14, 4.5, -17, .1, 2.7), wsec(18.5, -.5, -18.6, -1.6, 2), wsec(23, -7, -20.6, -4, 1.1), wsec(27, -17, -23.6, -6.4, .22)], { closed: true });
    B.mir = true;
    B.hull(W, { nocap: true });
    B.plate(W, [[.1, 6.6], [.08, 12.4], [1, 13.4], [1.5, 11.6], [2.6, 12], [2.8, 8.6], [2, 6.8], [1, 7.8]], { h: .6 });
    B.plate(W, [[.04, 13], [.04, 19.6], [.8, 21.6], [1.7, 19.6], [2.6, 21.6], [2.92, 16.8], [2.9, 12.8], [2.6, 12.5], [1.6, 12.2], [1.05, 14]], { h: .72, solid: true, d: 0, b: .36, lift: (u, x) => Math.max(0, x - 17) * .1 });
    B.plate(W, [[.03, 20.2], [.03, 25.4], [.7, 27.4], [1.7, 27.6], [2.92, 27.2], [2.9, 22.4], [1.75, 20.4], [.85, 22.2]], { h: .4, solid: true, d: .1 });
    // pauldron over the wing root
    B.plate(W, [[.55, 5.4], [.5, 9.6], [.85, 11], [1.5, 10], [2.2, 11.6], [2.75, 9], [2.6, 5.4], [1.4, 6.4]], { h: 1.35, b: .45, solid: true, d: -.7, lift: (u, x) => Math.max(0, u - 1.4) * .5 });
    B.plate(W, [[5.95, 7], [5.95, 17], [5.2, 19], [5, 13], [5.2, 8]], { h: .36, c: ARMD }); B.plate(W, [[4.8, 8], [4.9, 16], [4, 18], [3.4, 13], [3.5, 9]], { h: .36, c: ARMD });
    B.strip(W, [[5.98, 9], [5.98, 21]], .34, .14); B.strip(W, [[1.1, 23], [.8, 25.4]], .4, .46); B.greeble(W, 4, 5.8, 8, 18, 16, .45); B.greeble(W, 2.7, 3.4, 7, 19, 12, .45);
    /* nacelles hung under the wings, engines aft */
    const nx = 13.2, ny = -3, nac = (z, w, h, y = 0) => [[0, 1], [.72, .62], [1, 0], [.62, -.8], [0, -1], [-.62, -.8], [-1, 0], [-.72, .62]].map(p => v3(nx + p[0] * w, ny + y + p[1] * h, z));
    const Nc = loft([[12.5, .3, .3, -.4], [8, 1.7, 1.5, -.2], [0, 2.5, 2.3, 0], [-10, 2.7, 2.5, 0], [-19, 2, 1.9, .2]].map(a => ({ v: a[0], p: nac(...a) })), { closed: true });
    B.hull(Nc, { c: MECHD });
    B.plate(Nc, [[-1.7, 7], [-1, 11.8], [1, 11.8], [2.6, 8], [2.4, 1], [1.2, -1.4], [0, .6], [-1.2, -1.4], [-1.9, 1]], { h: .45 });
    B.plate(Nc, [[1.4, -2.2], [2.7, 0], [3.2, -8], [2.6, -15], [1.2, -17], [.6, -9]], { h: .45 }); B.plate(Nc, [[-1.4, -2.2], [-2.7, 0], [-3.2, -8], [-2.6, -15], [-1.2, -17], [-.6, -9]], { h: .45, c: ARM2 });
    B.strip(Nc, [[0, -2], [0, -15]], .5, .1); B.greeble(Nc, 3, 5, -14, 6, 14, .45);
    thruster(B, v3(nx, ny + .2, -21), 1.75, 7, 15);
    B.mir = false;
    thruster(B, v3(-3.1, .4, -30.5), 1.15, 7, 10, { mir: true }); 

    /* reactor: the chin housing with the big window, looking forward and down */
    const ch = (z, w, yt, yb) => [[-.6, yt], [-1, lerp(yt, yb, .35)], [-.72, lerp(yt, yb, .8)], [-.34, yb], [.34, yb], [.72, lerp(yt, yb, .8)], [1, lerp(yt, yb, .35)], [.6, yt]].map(p => v3(p[0] * w, p[1], z));
    const Ch = B.chunk([ch(-17, 3, -4, -7), ch(-6, 5.6, -3.4, -9.6), ch(8, 6.2, -2.4, -10.4), ch(16, 5.2, -2.6, -9.6)], { c: MECH });
    B.gem(v3(0, -6.5, 16.2), v3(0, -.22, 1), v3(0, 1, 0), [[-2.9, 1.9], [-1, 2.3], [1, 2.3], [2.9, 1.9], [3.6, .7], [1.7, -2.5], [-1.7, -2.5], [-3.6, .7]], .75, { dep: 2.2, spill: 3, halo: 6.5 });
    B.plate(Ch, [[.05, 1.1], [1.1, .9], [1.95, 1.4], [2, 2.8], [.8, 2.86], [.1, 2.4]], { h: .5, mir: true }); B.plate(Ch, [[.2, .2], [1.9, .25], [2, .95], [.9, .72], [.1, .8]], { h: .4, c: ARM2, mir: true });
    B.gem(v3(6.25, -4.9, 5), v3(1, -.3, .05), v3(0, 1, 0), [[-3.4, .6], [2.6, .9], [3.4, 0], [2, -.8], [-2.6, -.7]], .4, { dep: .9, halo: 2.6, mir: true });
    // keel blade
    const Kl = sheet((z, y) => v3(0, y, z), [-24, -10, 4, 16], [-13, -9, -5], 0);
    B.plate(Kl, [[8, -7.5], [2, -10.6], [-6, -12.4], [-15, -11], [-21, -7.6], [-14, -5.4], [2, -5.4]], { both: true, h: .5, b: .9, mir: false, c: ARM2 });

    /* dorsal superstructure: a neck and stacked, swept decks (deliberately lopsided) */
    const nk = (y, w, z0, z1) => [[-.5, z1], [.5, z1], [1, lerp(z1, z0, .3)], [1, lerp(z1, z0, .75)], [.5, z0], [-.5, z0], [-1, lerp(z1, z0, .75)], [-1, lerp(z1, z0, .3)]].map(p => v3(p[0] * w, y, p[1]));
    const Nk = B.chunk([nk(4, 4, -20, 3), nk(6.4, 3.1, -18, -.5), nk(8, 2.6, -17, -2), nk(9.4, 3.4, -18, -1)], { c: MECH });
    B.plate(Nk, [[1.2, .1], [3.8, .1], [3.6, 1.3], [2.4, 1.6], [1.4, 1.2]], { h: .35, mir: true }); B.plate(Nk, [[1.4, 1.8], [3.6, 2], [3.4, 2.9], [1.6, 2.9]], { h: .3, c: ARM2, mir: true });
    B.gem(v3(0, 6.9, -.6), v3(0, .45, 1), v3(0, 1, 0), [[-1.2, .8], [1.2, .8], [1.6, .1], [.9, -.8], [-.9, -.8], [-1.6, .1]], .3, { dep: .8, halo: 2.4 });
    const D = sheet((x, z) => v3(x, 9.4 - Math.abs(x) * .11 - Math.max(0, -z - 10) * .02, z), [-18, -9, -3, 3, 9, 18], [-26, -16, -9, -2, 8], -1);
    B.plate(D, [[0, 6], [2.4, 2.4], [6, 1], [17.4, -9.6], [9.6, -9.4], [7.4, -13], [9.2, -19], [4.6, -16.4], [2.6, -21], [0, -18.4], [-2.6, -21], [-4.6, -16.4], [-8, -20.4], [-7.4, -13], [-9.6, -9.4], [-17.4, -9.6], [-6, 1], [-2.4, 2.4]], { solid: true, h: .75, d: .12, b: 1, under: ARMD });
    B.plate(D, [[0, 3.6], [1.8, .6], [4.6, -2], [9.6, -6.4], [4.4, -7.4], [3.4, -13.4], [0, -11.6], [-3.4, -13.4], [-4.4, -7.4], [-9.6, -6.4], [-4.6, -2], [-1.8, .6]], { h: 1.15, d: -.3, b: .4 });
    B.strip(D, [[2.6, -14.4], [2, -18]], .5, .62); B.strip(D, [[-2.6, -14.4], [-2, -18]], .5, .62);
    B.greeble(D, -3, 3, -11, -4, 8, .5);
    // upper deck, shifted to port
    const nk2 = (y, w) => nk(y, w, -15, -5).map(p => p.setX(p.x + 2.2)); B.chunk([nk2(9.6, 1.9), nk2(11.6, 1.5)], { c: MECH });
    const D2 = sheet((x, z) => v3(x + 2.2, 11.8 - Math.abs(x) * .06, z), [-12, -4, 0, 4, 12], [-22, -14, -8, 2], -1);
    B.plate(D2, [[0, .8], [2.8, -2.6], [11.4, -11], [5, -10.6], [6.6, -17.6], [2, -14], [0, -19.4], [-1.8, -14], [-4.4, -15.6], [-3.6, -10], [-7.4, -9.4], [-2.8, -2.6]], { solid: true, h: .65, d: .1, b: .85, under: ARMD });
    B.plate(D2, [[0, -2], [1.5, -5], [1.1, -11], [0, -12], [-1.1, -11], [-1.5, -5]], { h: .95, d: -.3, b: .3, c: ARM2 });
    B.strip(D2, [[2.4, -9], [2.2, -12.6]], .4, .58);
    // fins: tall raked blades, one more on starboard than on port
    const fin = (x, y, z, h, tilt, s) => { const F = sheet((a, b) => v3(x + Math.sin(tilt) * b, y + Math.cos(tilt) * b, z + a), [-16, -6, 2], [-1, 4, 9], 0); B.plate(F, [[2, -.8], [-5, -.8], [-7, h * .35], [-13 * s, h], [-9 * s, h * .92], [-2.4, h * .4]], { both: true, h: .2, b: .4, mir: false }); };
    fin(4.6, 4.2, -18, 7.4, .5, 1); fin(-4.6, 4.2, -18, 7.4, -.5, 1); fin(-6.2, 2.6, -13, 5.2, -.95, .9);
    // starboard sensor boom, port stabiliser (the uneven silhouette of the sheet)
    const Sb = sheet((x, z) => v3(x, -6 - Math.abs(x) * .12, z), [-16, -8, 0, 8, 16], [-24, -12, 0, 14], -1);
    B.plate(Sb, [[-3, 4], [-7, 7.4], [-15.4, -4], [-9.6, -5], [-11, -13], [-6, -9.6], [-3, -11]], { solid: true, h: .5, d: .1, b: .65, under: ARMD, c: ARM2, mir: false });
    B.plate(Sb, [[3, 1], [6, 2.4], [10.4, -7], [6, -9.6], [3, -9]], { solid: true, h: .5, d: .1, b: .65, under: ARMD, c: ARM2, mir: false });
    B.tube(v3(-3.4, 9.6, -13), v3(-3.6, 13.4, -17), .2, .06, 5, { c: ARMD }); B.tube(v3(4.4, 12, -14), v3(4.8, 16, -19), .2, .05, 5, { c: ARMD });

    const parts = [], T = [[0, L.S(0, 19).y + .7, 19, 1.35, 0], [11.4, 2.35, 1, 1.5, 0], [-11.4, 2.35, 1, 1.5, 0], [0, 5.9, -24, 1.4, PI], [0, -10, 0, 1.3, 0, PI]];
    T.forEach((t, i) => { turret(B, t[3], 1 + i); parts[1 + i] = { p: v3(t[0], t[1], t[2]), ry: t[4], rz: t[5] || 0, s: t[3], turret: true }; });
    return { B, foot: 13, ink: .45, noise: .14, parts, muzParts: [1, 2, 3, 4, 5],
      hit: [[0,1.6,-5.9,12.2],[0,-2.4,9.3,8.9],[10.3,0,-5.1,7.6],[-10.3,0,-5.1,7.6],[0,2.4,-16.3,9.3],[14.3,-1.6,-13.9,4.8],[-14.3,-1.6,-13.9,4.8],[0,0,20.5,6],[11.1,-1.6,1.3,6],[-11.1,-1.6,1.3,6],[0,0.8,-27.5,5.2],[20.7,-2.4,-7.5,3.6],[-20.7,-2.4,-7.5,3.6],[0,0,28.5,4.3],[22.3,-3.2,-13.9,3],[-22.3,-3.2,-13.9,3],[25.5,-4.8,-17.9,2.6],[-25.5,-4.8,-17.9,2.6],[0,-0.8,2.1,11],[1.5,3.2,-9.1,11.6],[-1.5,3.2,-9.1,11.6],[13.5,-4,9.3,2.6],[-13.5,-4,9.3,2.6],[14.3,-2.4,-17.9,3.6],[-14.3,-2.4,-17.9,3.6]] };
  };

  /* ---- mothership ---- */
  DEF.mothership = () => {
    seed = 41; const B = Builder({ tex: 46, ph: .95, lw: .24 });
    const NS = 28, A = 95, Bz = 68, pw = (x, e) => Math.sign(x) * Math.pow(Math.abs(x), e);
    // plan: a rounded lozenge, wider than long, with drooping points at the sides. u = 0 faces the nose (+Z)
    const rim = (j, r, y) => { const a = j / NS * TAU, s = Math.sin(a), c = Math.cos(a), k = Math.abs(s); return v3(A * pw(s, 1.22) * r, y - 5 * k * k * k * r * r, Bz * pw(c, 1.14) * r + (c > 0 ? 4 * c * c * r : 0)); };
    const ring = (r, y) => ({ v: r, p: Array.from({ length: NS }, (_, j) => rim(j, r, y)) });
    const Top = loft([ring(.12, 25.5), ring(.24, 24.2), ring(.42, 20.6), ring(.6, 15.2), ring(.78, 8.6), ring(.92, 3), ring(1, 0)], { closed: true, centre: v3(0, -40, 0) });
    B.hull(Top, { nocap: true, c: (i, j) => i < 5 ? MECH : MECHD });
    const Bot = loft([ring(.1, -15.5), ring(.3, -15), ring(.46, -12.5), ring(.58, -8), ring(.76, -5.6), ring(.92, -2.6), ring(1, -1)], { closed: true, centre: v3(0, 60, 0), });
    B.hull(Bot, { nocap: true, c: (i, j) => i > 3 ? (j % 2 ? '#37324c' : '#423c58') : MECHD });
    { // rim edge
      const F = []; for (let j = 0; j < NS; j++) { const a = rim(j, 1, 0), b = rim(j + 1, 1, 0), c = rim(j + 1, 1, -1), d = rim(j, 1, -1); F.push({ p: [d, c, b, a], c: ARMD, k: K_ARM }); } B.add(F);
    }
    /* roof: three tiers of overlapping plates, wide wedges with broken joints; trenches show the works */
    const wedge = (u0, u1, r0, r1, t) => { const w = u1 - u0, g = .025, n = [];
      n.push([u0 + g, r1 - (t & 1 ? .02 : 0)], [u0 + w * .5, r1 + .012], [u1 - g, r1 - (t & 2 ? .025 : 0)]);
      if (t & 4) n.push([u1 - g, lerp(r0, r1, .6)], [u1 - g - w * .14, lerp(r0, r1, .5)]);
      n.push([u1 - g - w * .04, r0 + (t & 2 ? .03 : 0)], [u0 + w * .55, r0 - (t & 1 ? .02 : .0)], [u0 + g + w * .05, r0 + (t & 1 ? .02 : .0)]);
      if (t & 2) n.push([u0 + g + w * .12, lerp(r0, r1, .45)], [u0 + g, lerp(r0, r1, .55)]); return n; };
    const trench = u => { u = ((u % NS) + NS) % NS; return [3.5, 24.5, 10.5, 17.5].some(t => Math.abs(u - t) < .4); };
    const row = (cuts, r0, r1, q) => { for (let k = 0; k < cuts.length - 1; k++) { const t = Math.floor(rand() * 8); B.plate(Top, wedge(cuts[k], cuts[k + 1], r0 + rr(0, .02), r1, t), Object.assign({ mir: false, c: rand() < .25 ? ARM2 : ARM }, q)); } };
    const arc = [[-3.2, 3.2], [3.8, 10.2], [10.8, 17.2], [17.8, 24.2]];
    const cutsOf = (a, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a[0], a[1], clamp(i / n + (i && i < n ? rr(-.05, .05) : 0), 0, 1)));
    arc.forEach((a, i) => {
      const w = i & 1;
      row(cutsOf(a, w ? 3 : 4), .77, .985, { h: 1.2, solid: true, d: .2, under: ARMD });
      row(cutsOf(a, w ? 4 : 3), .5, .79, { h: 1.8, d: .3 });
      row(cutsOf(a, 2), .215, .52, { h: 2.4, d: .3 });
    });
    // trenches: ribs, pipes, a glow line
    for (const u of [3.5, 24.5, 10.5, 17.5]) { B.strip(Top, [[u, .3], [u, .86]], .9, .5); B.greeble(Top, u - .2, u + .2, .3, .9, 16, 1.1, { mir: false }); }
    // long glow slots and vents between the plates
    for (const u of [1.5, 26.5, 6, 22, 8, 20]) { B.plate(Top, [[u - .2, .6], [u + .2, .6], [u + .16, .74], [u, .77], [u - .16, .74]], { h: 2.1, d: 1, c: MECHD, k: K_MECH, mir: false }); B.plate(Top, [[u - .1, .625], [u + .1, .625], [u + .08, .72], [u - .08, .72]], { h: 2.3, d: -1.6, b: .2, c: '#8a2cf2', k: K_GLOW, ink: 0, mir: false }); }
    for (let i = 0; i < 26; i++) B.greeble(Top, i * 1.08, i * 1.08 + .3, .45, .56, 1, 1.2, { mir: false });

    // raised scoops on the flanks, open towards the crown
    for (const u of [7, 21]) {
      B.plate(Top, [[u - .75, .32], [u - .3, .36], [u + .3, .36], [u + .75, .32], [u + 1.05, .5], [u + .6, .66], [u, .7], [u - .6, .66], [u - 1.05, .5]], { h: 2.9, solid: true, d: -1.7, b: .7, lift: (q, r) => Math.max(0, .58 - r) * 17, under: MECHD, mir: false });
      B.strip(Top, [[u - .5, .42], [u + .5, .42]], 1, 2.55, { mir: false }); B.greeble(Top, u - .6, u + .6, .36, .5, 8, 1.3, { mir: false });
    }
    /* crown */
    const cr = (y, w, d, z = 0) => Array.from({ length: 12 }, (_, i) => { const a = (i + .5) / 12 * TAU; return v3(Math.sin(a) * w, y, Math.cos(a) * d + z); });
    const Cr = B.chunk([cr(22, 22, 16), cr(27.6, 19, 13.4), cr(29.6, 14, 10), cr(31.4, 12.6, 9)], { c: MECH });
    for (let i = 0; i < 6; i++) B.plate(Cr, [[i * 2 - .42, .15], [i * 2 + 1.42, .15], [i * 2 + 1.3, .95], [i * 2 + .5, 1.12], [i * 2 - .3, .95]], { h: .8, c: i & 1 ? ARM2 : ARM });
    const Cp = sheet((x, z) => v3(x, 32.4 - Math.abs(x) * .14 - Math.abs(z) * .12, z), [-22, -8, 0, 8, 22], [-18, -7, 0, 7, 18], -1);
    B.plate(Cp, [[0, 13.4], [5, 11], [10, 10.6], [14.6, 5], [21.5, 1], [15, -1.4], [18.6, -8.6], [9.4, -7.6], [6, -14.6], [0, -11.4], [-6, -14.6], [-9.4, -7.6], [-15.6, -7.6], [-14, 3], [-10, 10.6], [-5, 11]], { solid: true, h: 1.1, d: .9, b: 1, under: ARMD });
    B.plate(Cp, [[0, 9.4], [6, 6.8], [9.4, 1], [6.4, -6], [0, -8.4], [-6.4, -6], [-9.4, 1], [-6, 6.8]], { h: 2.2, d: -.4, b: .8 });
    B.plate(Cp, [[0, 6], [2.4, 3], [2.2, -3], [0, -5.4], [-2.2, -3], [-2.4, 3]], { h: 2.7, d: -1.6, b: .4, c: '#8a2cf2', k: K_GLOW, ink: 0, grad: { c: '#e6b8ff', a: -5, b: 6 } });
    B.gem(v3(0, 28.3, 13.8), v3(0, .45, 1), v3(0, 1, 0), [[-4, 1.1], [4, 1.1], [5, 0], [3, -1.4], [-3, -1.4], [-5, 0]], .6, { dep: 1.4, halo: 5 });
    

    /* underside: rib plates near the rim, then the ring of window housings */
    for (let j = 0; j < NS; j++) if (!trench(j + .5)) B.plate(Bot, [[j + .08, .985], [j + .92, .985], [j + .86, .86], [j + .5, .8], [j + .14, .86]], { h: .55, c: j % 3 ? ARMD : ARM2, mir: false });
    for (let j = 0; j < NS; j += 2) B.plate(Bot, [[j + .3, .8], [j + 1.7, .8], [j + 1.5, .66], [j + .5, .66]], { h: .7, c: '#4b4563', k: K_MECH, mir: false });
    B.greeble(Bot, 0, NS, .6, .95, 70, 1.1, { mir: false });
    for (let j = 0; j < NS; j += 1) if (j % 7 === 2 || j % 7 === 5) B.strip(Bot, [[j + .5, .84], [j + .5, .95]], .8, .7, { mir: false });
    // housing: a hanging block with a slanted window; a angle from the nose, r distance from the centre
    const shapes = { big: [[-.5, .42], [-.2, .5], [.2, .5], [.5, .42], [.46, .16], [.2, -.42], [.1, -.5], [-.1, -.5], [-.2, -.42], [-.46, .16]], tri: [[-.5, .5], [.5, .32], [.42, -.02], [.12, -.5], [-.2, -.34], [-.44, .1]], irt: [[-.5, .32], [.5, .5], [.44, .1], [.2, -.34], [-.12, -.5], [-.42, -.02]] };
    const house = (a, r, w, h, y, sh, tilt) => {
      const old = B.m; B.m = new M4().makeRotationY(a).multiply(M(0, y, r));
      const rg = (z, k, yt, yb) => [[-.62, yt], [-1, lerp(yt, yb, .22)], [-.86, lerp(yt, yb, .55)], [-.42, yb], [.42, yb], [.86, lerp(yt, yb, .55)], [1, lerp(yt, yb, .22)], [.62, yt]].map(p => v3(p[0] * w * k * .62, p[1], z + (p[1]) * tilt));
      const H = B.chunk([rg(-w * .75, .8, h * .8, -h * .35), rg(-w * .2, 1.12, h * .8, -h * .62), rg(0, 1, h * .66, -h * .6)], { c: MECH });
      const n = v3(0, -tilt, 1).normalize();
      B.gem(v3(0, 0, .02), n, v3(0, 1, 0), shapes[sh].map(p => [p[0] * w, p[1] * h]), w * .045 + .35, { dep: 1.6, spill: 2.2, halo: Math.sqrt(w * h) * .75, bulge: w * .05, k: K_ARM, c: ARMD });
      B.plate(H, [[-.9, 1.05], [-.8, 1.95], [1.2, 1.95], [2.1, 1.75], [2, 1.05]].map(p => [p[0] + 7, p[1]]), { h: .7, c: ARM2 });
      B.plate(H, [[1.1, .4], [2.4, .4], [2.2, 1.7], [1.2, 1.9]], { h: .6, c: ARMD }); B.plate(H, [[5.9, .4], [4.6, .4], [4.8, 1.7], [5.8, 1.9]], { h: .6, c: ARMD });
      B.m = old;
    };
    house(0, 45, 30, 17, -14, 'big', .5); house(PI, 41, 25, 14, -13, 'big', .5);
    for (const s of [-1, 1]) {
      house(s * .72, 48, 22, 13.5, -12.6, s > 0 ? 'irt' : 'tri', .55); house(s * 1.24, 60, 16, 9, -10, s > 0 ? 'irt' : 'tri', .5); house(s * 1.62, 72, 9, 5, -8.6, s > 0 ? 'irt' : 'tri', .5);
      house(s * 2.0, 56, 16, 9.5, -10.4, s > 0 ? 'tri' : 'irt', .5); house(s * 2.52, 46, 19, 12, -12, s > 0 ? 'tri' : 'irt', .55);
    }
    // belly: the cradle ring, then prongs reaching down around the core
    const cb = (y, r, n = 12) => Array.from({ length: n }, (_, i) => { const a = (i + .5) / n * TAU; return v3(Math.sin(a) * r * 1.12, y, Math.cos(a) * r); });
    const Be = B.chunk([cb(-12, 34), cb(-17, 30), cb(-20.5, 21), cb(-21.6, 13)], { c: MECHD });
    for (let i = 0; i < 12; i++) { B.plate(Be, [[i + .1, 1.08], [i + .9, 1.08], [i + .8, 1.9], [i + .2, 1.9]], { h: .7, c: i & 1 ? ARMD : '#4b4563', k: i & 1 ? K_ARM : K_MECH }); if (i % 3 === 1) B.strip(Be, [[i + .5, 2.1], [i + .5, 2.9]], 1, .3); }
    B.greeble(Be, 0, 12, 1, 2.9, 40, 1.1);
    { const F = [], n = 12, p0 = cb(-21.7, 10.4), p1 = cb(-20.6, 5), a = C('#4a10a6'), b = C('#b061ff'); for (let i = 0; i < n; i++) { const j = (i + 1) % n; F.push({ p: [p0[j], p0[i], p1[i], p1[j]], c: [a, a, b, b], k: K_GLOW }, { p: [p1[j], p1[i], v3(0, -20.6, 0)], c: C('#c78aff'), k: K_GLOW }); } F.forEach(f => { f.p.reverse(); Array.isArray(f.c) && f.c.reverse(); }); B.add(F, { ink: 0 }); B.light(v3(0, -22.4, 0), v3(0, -1, 0), 26, 15); }
    const prong = (a, r, len, w) => {
      const old = B.m; B.m = new M4().makeRotationY(a).multiply(M(0, -17, r));
      const rg = (y, z, k, d) => [[-.5, .5], [.5, .5], [1, 0], [.45, -.6], [-.45, -.6], [-1, 0]].map(p => v3(p[0] * w * k, y, z + p[1] * w * d));
      const P = B.chunk([rg(3, -1, 1.5, 2.4), rg(-len * .28, 2.6, 1.5, 2.1), rg(-len * .62, 1.8, 1.05, 1.4), rg(-len, -2.6, .35, .4)], { c: MECHD });
      B.plate(P, [[-1, .5], [2, .5], [1.9, 1.2], [1.2, 1.7], [.5, 2.3], [-.2, 1.7], [-.9, 1.2]].map(p => [p[0] + 6, p[1]]), { h: .5, c: ARMD });
      B.strip(P, [[3.5, 1.1], [3.5, 2.5]], .9, .2);
      B.m = old;
    };
    [.42, -.42, 1.57, -1.57, PI - .5, PI + .5].forEach((a, i) => prong(a, i > 1 && i < 4 ? 26 : 23, i > 1 && i < 4 ? 14 : 17, 3.2));
    // drive ports along the back edge
    for (const s of [-1, 1]) for (const [x, z] of [[24, -57], [42, -46]]) thruster(B, v3(s * x, -2.6, z), 3.1, 14, 12, { w: 1.7, mir: false });

    return { B, foot: 24, ink: 1.05, noise: .05, core: [0, -21.4, 0, PI], muz: [[0, -20, 49], [0, -18, -45], [33, -19, 38], [-33, -19, 38], [58, -14, 21], [-58, -14, 21]],
      hit: [[0,5,-1,33.7],[0,-1,25,30.8],[18,1,-29,24.6],[-18,1,-29,24.6],[36,1,11,24.5],[-36,1,11,24.5],[48,1,-21,19],[-48,1,-21,19],[64,1,1,16.2],[-64,1,1,16.2],[32,1,41,16.2],[-32,1,41,16.2],[60,-1,27,13.7],[-60,-1,27,13.7],[10,1,57,12.8],[-10,1,57,12.8],[10,1,-59,10.4],[-10,1,-59,10.4],[76,-3,-17,10.4],[-76,-3,-17,10.4],[40,1,-49,9.8],[-40,1,-49,9.8],[80,-3,15,9.8],[-80,-3,15,9.8],[84,-3,-1,9.8],[-84,-3,-1,9.8],[20,3,1,30.4],[-20,3,1,30.4],[24,-1,-57,9.2],[-24,-1,-57,9.2],[30,-1,55,9.6],[-30,-1,55,9.6],[72,-3,-31,8.5],[-72,-3,-31,8.5],[46,-1,51,9.5],[-46,-1,51,9.5],[0,-1,-21,30.3],[30,-1,27,22.2],[-30,-1,27,22.2]] };
  };

  /* ---- rocket core ---- */
  DEF.core = () => {
    seed = 51; const B = Builder({ tex: 7, ph: .2, lw: .05 });
    const oct = (y, r, k = 1) => ({ v: y, p: Array.from({ length: 8 }, (_, j) => { const a = (Math.floor(j / 2) * .25 + (j % 2 ? .078 : -.078)) * TAU; return v3(Math.sin(a) * r, y, Math.cos(a) * r); }) });
    // faces 0, 2, 4, 6 look along the axes (energy slots); 1, 3, 5, 7 are the corners that carry the petals
    const L = loft([oct(.2, 2.6), oct(1.6, 2.5), oct(3, 2), oct(8, 1.9), oct(11.4, 1.95), oct(13.6, 1.5), oct(14.8, .95)], { closed: true });
    B.hull(L, { c: (i, j) => j % 2 ? MECH : MECHD, nocap: false });
    B.chunk([oct(14.7, 1.05).p, oct(15.4, 1.0).p, oct(16, .62).p], { c: (i, j) => i ? '#8a3be0' : j % 2 ? '#4a1796' : '#6a23c4', cap: '#c58aff', k: K_GLOW, ink: 1 });
    for (let j = 0; j < 8; j += 2) {
      // slot: a bright column in a violet well
      B.plate(L, [[j + .12, 2.9], [j + .88, 2.9], [j + .88, 10.2], [j + .74, 10.7], [j + .26, 10.7], [j + .12, 10.2]], { h: .06, b: .02, c: '#6a1fd6', k: K_GLOW, ink: 0 });
      B.plate(L, [[j + .36, 3.4], [j + .64, 3.4], [j + .7, 4], [j + .7, 9], [j + .5, 9.8], [j + .3, 9], [j + .3, 4]], { h: .22, b: .12, c: '#d597ff', k: K_GLOW, ink: 0, grad: { c: '#fff2ff', a: 3.4, b: 7 }, edge: '#9a3dff' });
      B.plate(L, [[j + .38, 11.4], [j + .62, 11.4], [j + .62, 13], [j + .5, 13.4], [j + .38, 13]], { h: .16, b: .05, c: '#b45cff', k: K_GLOW, ink: 0 });
      B.plate(L, [[j + .2, 10.75], [j + .8, 10.75], [j + .74, 11.2], [j + .26, 11.2]], { h: .3, c: ARMD });
      // foot under each slot
      const old = B.m; B.m = new M4().makeRotationY(j / 8 * TAU);
      const ft = (y, w, z0, z1) => [v3(-w, y, z1), v3(w, y, z1), v3(w * 1.05, y, z0), v3(-w * 1.05, y, z0)];
      const Ft = B.chunk([ft(0, 1.45, 1.6, 4.9), ft(.45, 1.42, 1.5, 4.75), ft(2.5, .85, 1.4, 2.9), ft(2.85, .7, 1.3, 2.4)], { c: ARM, k: K_ARM });
      B.plate(Ft, [[.3, .5], [.7, .5], [.64, 1.75], [.36, 1.75]], { h: .1, c: MECHD, k: K_MECH });
      B.plate(Ft, [[.05, 1.1], [.24, 1.1], [.3, 1.95], [.12, 1.95]], { h: .1, c: ARM2, mir: true });
      B.light(v3(0, 7, 2.3), v3(0, 0, 1), 4.6, 0);
      B.m = old;
    }
    for (let j = 1; j < 8; j += 2) {
      // upper petal, wrapping the corner and swelling towards its lower lip
      B.plate(L, [[j - .2, 13.9], [j + 1.2, 13.9], [j + 1.28, 12], [j + 1.28, 8.2], [j + 1.05, 7.2], [j + .5, 8.1], [j - .05, 7.2], [j - .28, 8.2], [j - .28, 12]], { solid: true, h: .42, d: 0, b: .22, lift: (u, y) => .15 + Math.max(0, 11 - y) * .06, under: MECHD });
      B.strip(L, [[j + .5, 13.2], [j + .5, 9.4]], .07, .74, { k: K_INK });
      B.plate(L, [[j + .1, 2.6], [j + .9, 2.6], [j + .9, 7.4], [j + .1, 7.4]], { h: .28, c: MECH, k: K_MECH });
      B.strip(L, [[j + .22, 3.2], [j + .22, 7]], .12, .3); B.strip(L, [[j + .78, 3.2], [j + .78, 7]], .12, .3);
      // outer slim petal and the elbow brace, standing off the corner
      const old = B.m; B.m = new M4().makeRotationY(j / 8 * TAU);
      const S = sheet((x, y) => v3(x, y, 2.95 + (y < 4 ? (4 - y) * -.22 : 0) + (y > 9 ? (y - 9) * -.18 : 0) - Math.abs(x) * .35), [-1.4, 0, 1.4], [1, 4, 9, 13], 1);
      B.plate(S, [[-.5, 4.2], [.5, 4.2], [.62, 8.6], [.3, 11], [0, 12.5], [-.3, 11], [-.62, 8.6]], { solid: true, h: .2, d: .16, b: .14, under: MECHD, c: ARM2 });
      const E = sheet((x, y) => v3(x, y, (y > 4.4 ? 3.9 - (y - 4.4) * .32 : 3.9 - (4.4 - y) * .36) - Math.abs(x) * .3), [-1.4, 0, 1.4], [.8, 2.6, 4.4, 7], 1);
      B.plate(E, [[-.45, 1], [.45, 1], [1, 4], [.85, 5.4], [0, 6.9], [-.85, 5.4], [-1, 4]], { solid: true, h: .26, d: .22, b: .18, under: MECHD });
      B.box((x, y, z) => v3(x, 3.4 + y, 2.7 + z), .3, .5, .9, .9, MECH, K_MECH, { ink: .4 }); B.box((x, y, z) => v3(x, 8 + y, 2.2 + z), .25, .4, .7, .9, MECH, K_MECH, { ink: .4 });
      B.box((x, y, z) => v3(x, .5 + y, 2.6 + z), .8, .9, 1, .7, MECH, K_MECH, { ink: .6 });
      B.m = old;
    }
    for (let j = 0; j < 8; j += 2) { const a = j / 8 * TAU; B.fx.push({ t: 0, p: v3(Math.sin(a) * 2.2, 6.6, Math.cos(a) * 2.2), n: v3(Math.sin(a), 0, Math.cos(a)), a: 3.6, b: 0 }); }
    B.fx.push({ t: 2, p: v3(0, 15.6, 0), n: v3(0, 1, 0), a: 1.7, b: 420 }, { t: 0, p: v3(0, 16, 0), n: v3(0, 1, 0), a: 3.4, b: 0 });
    return { B, foot: 0, ink: .16, noise: .5, hit: [[0, 1.4, 0, 3.6], [0, 5, 0, 3.4], [0, 8.6, 0, 3.1], [0, 12.2, 0, 2.6], [0, 15, 0, 1.4]] };
  };

  /* =================== cache and instances =================== */
  const cache = {};
  function get(kind) {
    if (cache[kind]) return cache[kind];
    textures();
    const d = DEF[kind](), g = d.B.done(), bb = g.geo.boundingBox, size = bb.getSize(v3());
    // places that smoke and spark when the hull is damaged
    const P = g.geo.attributes.position.array, K = g.geo.attributes.aK.array, sm = []; seed = 5;
    for (let n = 0; sm.length < 18 * 3 && n < 4000; n++) { const i = Math.floor(rand() * P.length / 3); if (K[i * 4] === 0 && K[i * 4 + 3] === 0 && K[i * 4 + 2] > .9) sm.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); }
    return cache[kind] = Object.assign(d, { geo: g.geo, fx: g.fx, size, smoke: sm, B: null, tris: P.length / 9 });
  }
  const U = SB.U, _p = new V3(), _q = new V3();
  function instance(kind) {
    const D = get(kind), root = new THREE.Group(); root.name = 'ship-' + kind;
    const mats = Array.from({ length: PARTS }, () => new M4());
    const u = { uPart: { value: mats }, uTexA: { value: texA }, uTexM: { value: texM }, uTime: { value: 0 }, uDam: { value: 0 }, uFlash: { value: 0 }, uGlow: { value: 1 }, uN: { value: D.noise }, uInk: { value: D.ink }, uThrust: { value: .3 } };
    const hm = hullMat(u), im = inkMat(u), dm = depthMat(u), fm = D.fx ? fxMat(u) : null;
    const hull = new THREE.Mesh(D.geo, hm); hull.castShadow = true; hull.receiveShadow = true; hull.customDepthMaterial = dm;
    const ink = new THREE.Mesh(D.geo, im); root.add(hull, ink);
    let fx = null; if (fm) { fx = new THREE.Mesh(D.fx, fm); fx.renderOrder = 3; root.add(fx); }
    const nodes = []; for (let i = 0; i < PARTS; i++) nodes.push(null);
    (D.parts || []).forEach((p, i) => { if (!p) return; const n = nodes[i] = new THREE.Object3D(); n.position.copy(p.p); if (p.turret) { n.rotation.order = 'ZYX'; n.rotation.set(0, p.ry, p.rz); } root.add(n); });
    const sync = () => { for (let i = 0; i < PARTS; i++) if (nodes[i]) { nodes[i].updateMatrix(); mats[i].copy(nodes[i].matrix); } };
    let dam = 0, flash = 0, thr = .3, spark = 0, dead = false;
    const at = (a, ry = 0, rz = 0) => { const o = new THREE.Object3D(); o.position.set(a[0], a[1], a[2]); o.rotation.set(0, ry, rz); root.add(o); return o; };
    const S = { root, D, u, sync, nodes, mesh: hull, fx, at,
      setDamage(k) { dam = clamp(k, 0, 1); u.uDam.value = dam; },
      setFlash(k) { flash = clamp(k, 0, 1); u.uFlash.value = flash; },
      tick(dt, t, thrust) {
        u.uTime.value = t;
        if (thrust !== undefined) { thr += (clamp(thrust, 0, 1.6) - thr) * Math.min(1, dt * 3); u.uThrust.value = .12 + thr * .95; }
        // a hurt ship's lights stutter
        const fl = dam > .25 ? (Math.sin(t * 31) * Math.sin(t * 13.7) > 1 - dam * .75 ? .35 : 1) : 1; u.uGlow.value = fl * (1 - dam * .22) + flash * .5;
        if (dam > .12 && SB.FX) {
          spark += dt * (dam * (kind === 'fighter' ? 7 : 12));
          while (spark > 1) {
            spark -= 1; const n = D.smoke.length / 3, i = Math.floor(U.rnd() * Math.max(1, Math.ceil(n * dam))) * 3; _p.set(D.smoke[i], D.smoke[i + 1], D.smoke[i + 2]); root.localToWorld(_p);
            const s = kind === 'mothership' ? 3 : kind === 'fighter' ? .6 : kind === 'core' ? .8 : 1.4, c = .16 + U.rnd() * .12;
            SB.FX.smoke.emit(_p.x, _p.y, _p.z, (U.rnd() - .5) * 3, 3 + U.rnd() * 4, (U.rnd() - .5) * 3, c, c * .92, c * 1.15, 2.8 * s, 1.4 + U.rnd() * 1.4, 2.6 * s, .6, 1.6, .5);
            if (U.rnd() < .5) for (let k = 0; k < 3; k++) SB.FX.fire.emit(_p.x, _p.y, _p.z, (U.rnd() - .5) * 22, U.rnd() * 14, (U.rnd() - .5) * 22, .85, .5, 1, .5 * Math.sqrt(s), .4 + U.rnd() * .5, 0, .6, -16);
          }
        }
      },
      dispose() { if (dead) return; dead = true; if (root.parent) root.parent.remove(root); hm.dispose(); im.dispose(); dm.dispose(); if (fm) fm.dispose(); }
    };
    return S;
  }

  ARMY.buildShip = kind => {
    if (!DEF[kind] || kind === 'core') kind = 'fighter';
    const S = instance(kind), D = S.D, muzzles = [], turrets = [];
    if (D.muz) D.muz.forEach(m => muzzles.push(S.at(m)));
    if (D.muzParts) D.muzParts.forEach((i, k) => { const p = D.parts[i], o = new THREE.Object3D(); o.position.set(0, .42 * p.s, 2.7 * p.s); S.nodes[i].add(o); muzzles.push(o); turrets.push({ n: S.nodes[i], ry: p.ry, k }); });
    const coreAt = D.core ? S.at(D.core, 0, D.core[3] || 0) : null, ramp = D.ramp ? S.at(D.ramp) : null;
    let gear = -1;
    const ship = {
      kind, root: S.root, size: { x: D.size.x, y: D.size.y, z: D.size.z }, footY: D.foot, hit: D.hit.map(h => ({ x: h[0], y: h[1], z: h[2], r: h[3] })), muzzles, turrets: turrets.map(t => t.n), ramp, coreAt,
      setDamage: S.setDamage, setFlash: S.setFlash,
      setGear(k) { k = clamp(k, 0, 1); if (k === gear || !D.setGear) return; gear = k; D.setGear(k, S.nodes); S.sync(); },
      update(dt, t, thrust = .3) {
        S.tick(dt, t, thrust);
        if (turrets.length) { for (const q of turrets) q.n.rotation.y = q.ry + Math.sin(t * .35 + q.k * 1.7) * .55; S.sync(); }
      },
      dispose: S.dispose
    };
    if (D.setGear) ship.setGear(0); else S.sync();
    return ship;
  };

  // scale is optional (the mothership's core reads better larger); height and hit already include it
  ARMY.buildCore = (scale = 1) => {
    const S = instance('core'), root = new THREE.Group(); root.name = 'rocket-core'; S.root.scale.setScalar(scale); root.add(S.root); S.sync(); S.fx.frustumCulled = false;
    let dam = 0;
    return {
      root, height: 16 * scale, hit: S.D.hit.map(h => ({ x: h[0] * scale, y: h[1] * scale, z: h[2] * scale, r: h[3] * scale })),
      setDamage(k) { dam = clamp(k, 0, 1); S.setDamage(k); }, setFlash: S.setFlash,
      update(dt, t) { S.tick(dt, t); S.u.uGlow.value *= 1 + .14 * Math.sin(t * (3 + dam * 9)); },
      dispose() { S.dispose(); if (root.parent) root.parent.remove(root); }
    };
  };

  /* =================== shield =================== */
  const RIP = 6; let shGeo = null;
  function shieldGeo() {
    if (shGeo) return shGeo;
    // every corner of a subdivided icosahedron is the centre of one hexagon: the seams run where two corners tie
    const g = new THREE.IcosahedronGeometry(1, 13), p = g.attributes.position.array, n = p.length / 3, b = new Float32Array(n * 3), c = new Float32Array(n * 3), r = new Float32Array(n * 3);
    const h = (x, y, z) => { const s = Math.sin(Math.round(x * 500) * 12.9898 + Math.round(y * 500) * 78.233 + Math.round(z * 500) * 37.719) * 43758.5453; return s - Math.floor(s); };
    for (let i = 0; i < n; i += 3) {
      const cx = (p[i * 3] + p[i * 3 + 3] + p[i * 3 + 6]) / 3, cy = (p[i * 3 + 1] + p[i * 3 + 4] + p[i * 3 + 7]) / 3, cz = (p[i * 3 + 2] + p[i * 3 + 5] + p[i * 3 + 8]) / 3;
      const id = [0, 1, 2].map(k => h(p[(i + k) * 3], p[(i + k) * 3 + 1], p[(i + k) * 3 + 2]));
      for (let k = 0; k < 3; k++) { b[(i + k) * 3 + k] = 1; c.set([cx, cy, cz], (i + k) * 3); r.set(id, (i + k) * 3); }
    }
    shGeo = new THREE.BufferGeometry(); shGeo.setAttribute('position', new THREE.BufferAttribute(p, 3)); shGeo.setAttribute('aB', new THREE.BufferAttribute(b, 3)); shGeo.setAttribute('aM', new THREE.BufferAttribute(c, 3)); shGeo.setAttribute('aR', new THREE.BufferAttribute(r, 3));
    shGeo.computeBoundingSphere(); g.dispose(); return shGeo;
  }
  const shieldMat = () => new THREE.ShaderMaterial({
    uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), { uTime: { value: 0 }, uK: { value: 1 }, uOut: { value: 0 }, uOn: { value: 0 }, uR: { value: 1 }, uRip: { value: Array.from({ length: RIP }, () => new THREE.Vector4(0, 1, 0, 99)) } }),
    fog: true, extensions: { derivatives: true }, transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    vertexShader: `attribute vec3 aB, aM, aR; uniform float uOut, uTime, uR; varying vec3 vB, vR, vO, vV, vN; varying float vD, vS;
      void main() {
        vec3 p = position; vB = aB; vR = aR; vO = normalize(position); vS = 0.;
        if (uOut > 0.) {
          float s = aR.x * .6 + aR.y * .4, k = max(0., uOut * 1.5 - (1. - aM.y) * .16 - s * .12), a = k * (3. + s * 9.); vS = k;
          vec3 d = p - aM, ax = normalize(vec3(aR.x - .5, aR.y - .5, aR.z - .5) + .001);
          d = d * cos(a) + cross(ax, d) * sin(a) + ax * dot(ax, d) * (1. - cos(a));
          p = aM * (1. + k * (.16 + s * .3)) + d * max(0., 1. - k * .75); p.y -= k * k * .35;
        }
        vec4 m = modelViewMatrix * vec4(p, 1.); vV = -m.xyz; vN = normalMatrix * vO; vD = -m.z; gl_Position = projectionMatrix * m;
      }`,
    fragmentShader: `uniform float uTime, uK, uOut, uOn, uR, fogNear, fogFar; uniform vec4 uRip[${RIP}]; varying vec3 vB, vR, vO, vV, vN; varying float vD, vS;
      void main() {
        float hi = max(vB.x, max(vB.y, vB.z)), lo = min(vB.x, min(vB.y, vB.z)), md = 1. - hi - lo, gap = hi - md, fw = fwidth(gap) + 1e-4;
        float id = vB.x >= hi ? vR.x : vB.y >= hi ? vR.y : vR.z;
        float line = 1. - smoothstep(.035, .035 + fw * 1.5, gap); line *= clamp(.22 / fw, 0., 1.);
        float facing = abs(dot(normalize(vN), normalize(vV))), f = pow(1. - facing, 3.6);
        float weak = 1. - uK, wave = .5 + .5 * sin(vO.y * 16. - uTime * 1.3 + sin(vO.x * 7. + uTime * .5) * 1.5);
        float cell = .5 + .5 * sin(uTime * (.8 + id * 2.) + id * 40.);
        // weak shields stutter cell by cell and lose cells altogether
        float drop = step(uK * 1.25 + .02, fract(id * 7.31 + floor(uTime * (4. + weak * 8.) + id * 5.) * .371)) * step(.02, weak);
        float body = .055 + .05 * cell * cell + .04 * wave, a = body + f * .6 + line * (.07 + .2 * f + .1 * wave * wave);
        vec3 c = mix(vec3(.60, .28, 1.), vec3(.92, .66, 1.), clamp(f * 1.1 + line * .35, 0., 1.));
        float hot = 0.;
        for (int i = 0; i < ${RIP}; i++) {
          float t = uRip[i].w; if (t > 1.6) continue; float d = acos(clamp(dot(vO, uRip[i].xyz), -1., 1.)) * uR, k = 1. - t / 1.6;
          float r = t * 62. * (1. - t * .22), w = 2.2 + t * 5.; hot += (exp(-pow((d - r) / w, 2.)) + .5 * exp(-pow((d - r * .62) / w, 2.)) + exp(-d * d / 60.) * smoothstep(1., .4, t) * 1.4) * k * k * (.45 + .9 * line + .4 * id);
        }
        a = a * (1. - drop * .6) * (1. - weak * .25 * step(.6, fract(sin(floor(uTime * 11.)) * 91.7))) + hot * .8; c = mix(c, vec3(1., .9, 1.), clamp(hot * .8, 0., 1.)); c = mix(c, vec3(1., .3, .75), weak * .45 * (1. - clamp(hot, 0., 1.)));
        a *= smoothstep(0., .35, uOn - (vO.y * .5 + .5) * .65);
        if (uOut > 0.) { a = (a + .45 * (1. - smoothstep(0., .35, vS)) + line * .3) * (1. - smoothstep(.55, 1.05, uOut)); c = mix(c, vec3(1., .85, 1.), .5 * (1. - vS)); }
        a = clamp(a, 0., .92) * (1. - .55 * smoothstep(fogNear, fogFar * 1.2, vD));
        gl_FragColor = vec4(c * a * 1.1, a * .82);   // colours are display values: no encoding step on blended light
      }`
  });
  ARMY.buildShield = radius => {
    const mat = shieldMat(), u = mat.uniforms, mesh = new THREE.Mesh(shieldGeo(), mat), rip = u.uRip.value; mesh.scale.setScalar(radius); mesh.renderOrder = 5; mesh.name = 'shield'; u.uR.value = radius;
    let k = 1, want = 1, out = -1, next = 0, dead = false;
    return {
      mesh, radius,
      setStrength(v) { want = clamp(v, 0, 1); },
      ripple(p) { const d = mesh.worldToLocal(_q.copy(p)); if (d.lengthSq() < 1e-6) d.set(0, 1, 0); d.normalize(); rip[next].set(d.x, d.y, d.z, 0); next = (next + 1) % RIP; },
      shatter() { if (out < 0) out = 0; },
      update(dt, t) {
        u.uTime.value = t; k += (want - k) * Math.min(1, dt * 4); u.uK.value = k; u.uOn.value = Math.min(1.2, u.uOn.value + dt * .8);
        for (const r of rip) if (r.w < 90) { r.w += dt; if (r.w > 2) r.w = 99; }
        if (out >= 0) { out += dt / 2.2; u.uOut.value = Math.max(1e-4, Math.min(1.1, out)); if (out >= 1.1) { mesh.visible = false; return true; } }
        return false;
      },
      dispose() { if (dead) return; dead = true; if (mesh.parent) mesh.parent.remove(mesh); mat.dispose(); }
    };
  };

  /* build everything ahead of time so the first wave does not stutter. The prototypes stay alive on purpose:
     they keep the shader programs in the renderer's cache when the last ship of a wave is disposed. */
  let proto = null;
  ARMY.preloadShips = () => {
    if (proto) return; const g = new THREE.Group(); proto = { list: [] };
    for (const k of ['fighter', 'lander', 'battleship', 'mothership']) { const s = ARMY.buildShip(k); proto.list.push(s); g.add(s.root); }
    const c = ARMY.buildCore(), sh = ARMY.buildShield(1); proto.list.push(c, sh); g.add(c.root, sh.mesh);
    try { SB.scene.add(g); SB.renderer.compile(SB.scene, SB.camera); } catch (e) { } SB.scene.remove(g);
  };
  ARMY._shipStats = () => Object.fromEntries(Object.keys(cache).map(k => [k, { tris: cache[k].tris, size: cache[k].size.toArray().map(x => +x.toFixed(1)), box: cache[k].geo.boundingBox }]));
})();

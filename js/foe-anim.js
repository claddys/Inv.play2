/* Skybreaker — shared animation kit (SB.A.anim, also used by hero.js) and warrior animation (ARMY.animate, see ARCHITECTURE.md, Invasion mode).
   Pose buffers hold three Euler channels for each of 17 joints plus the hips offset, all in units of a 2.05 m body.
   Legs are solved with two-bone IK, so planted feet stay planted.  OWNER: animation agent */
(() => {
  const SB = window.SB, U = SB.U, A = SB.A, ARMY = SB.ARMY = SB.ARMY || {};
  const { V3, Qt, clamp, lerp, sstep } = U;
  const PI = Math.PI, TAU = PI * 2, sin = Math.sin, cos = Math.cos;
  const JN = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR'];
  const NJ = JN.length, PX = NJ * 3, NC = PX + 3;
  const J = { hips: 0, spine: 1, chest: 2, neck: 3, head: 4 };
  const buf = () => new Float32Array(NC);
  const make = fn => { const b = buf(); fn(b); return b; };
  function set(b, j, x, y, z) { const k = j * 3; b[k] = x; b[k + 1] = y || 0; b[k + 2] = z || 0; }
  // s = +1 left, −1 right. arm: x flex (−fwd/up), z abduction (+out), tw internal twist, el elbow (−flex), wr wrist
  function arm(b, s, x, z, tw, el, wr) { const k = (s > 0 ? 5 : 6) * 3; b[k] = x; b[k + 1] = -s * tw; b[k + 2] = s * z; b[(s > 0 ? 7 : 8) * 3] = el; b[(s > 0 ? 9 : 10) * 3] = wr || 0; }
  function leg(b, s, x, z, tw, kn, an) { const k = (s > 0 ? 11 : 12) * 3; b[k] = x; b[k + 1] = -s * tw; b[k + 2] = s * z; b[(s > 0 ? 13 : 14) * 3] = kn; b[(s > 0 ? 15 : 16) * 3] = an || 0; }
  function hpos(b, x, y, z) { b[PX] = x; b[PX + 1] = y; b[PX + 2] = z; }
  function mix(o, a, b, t) { if (t >= 1) { if (o !== b) o.set(b); return; } if (t <= 0) { if (o !== a) o.set(a); return; } for (let i = 0; i < NC; i++) o[i] = a[i] + (b[i] - a[i]) * t; }
  const M_UP = buf(); for (let j = 1; j <= 10; j++) M_UP.fill(1, j * 3, j * 3 + 3); M_UP[1] = .5; M_UP[PX + 1] = .6;

  /* =================== legs =================== */
  // nominal proportions (2.05 m body): hip joint height above the sole, thigh, shin, ankle height, hip offset, rest angles of thigh and shin
  const NOM = { hy: .954, L1: .397, L2: .464, ah: .099, hx: .101, hd: .051, aA: .02, aB: -.06, sc: 1 };
  function measure(md, h) {
    const sc = (h || md.height || 2.05) / 2.05, k = md.kneeL, a = md.ankleL, hl = md.hipL;
    if (!k || !a || !hl || !md.hips) return Object.assign({}, NOM, { sc });
    const fy = md.footY != null ? md.footY : -h / 2, base = md.hips.userData.rest || (md.hips.userData.rest = md.hips.position.clone());
    const L1 = Math.hypot(k.position.y, k.position.z) / sc, L2 = Math.hypot(a.position.y, a.position.z) / sc, hy = (base.y + hl.position.y - fy) / sc;
    return { hy, L1, L2, ah: Math.max(.02, hy + (k.position.y + a.position.y) / sc), hx: Math.abs(hl.position.x) / sc, hd: -hl.position.y / sc, aA: Math.atan2(k.position.z, -k.position.y), aB: Math.atan2(a.position.z, -a.position.y), sc };
  }
  // flex one leg so that the ankle reaches (dy, dz) from the hip joint; rx = pitch of the pelvis, pitch = pitch of the foot (+ toes down)
  function legTo(b, s, dy, dz, pitch, z, tw, rx, D) {
    const L1 = D.L1, L2 = D.L2, d = clamp(Math.hypot(dy, dz), Math.abs(L1 - L2) + .06, (L1 + L2) * .9985), phi = Math.atan2(dz, -dy);
    const al = Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1)), be = Math.acos(clamp((L2 * L2 + d * d - L1 * L1) / (2 * L2 * d), -1, 1));
    const hw = D.aA - phi - al, sw = D.aB - phi + be, k = (s > 0 ? 11 : 12) * 3;
    b[k] = hw - rx; b[k + 1] = tw; b[k + 2] = z; b[(s > 0 ? 13 : 14) * 3] = sw - hw; b[(s > 0 ? 15 : 16) * 3] = pitch - sw;
  }
  // stand on a spot: x outwards, z forwards from the body centre. Call after the hips channels are set (build-time helper)
  const _pe = new THREE.Euler(), _pq = new Qt(), _pv = new V3();
  function plant(b, s, x, z, yaw, pitch, lift) {
    const D = NOM; _pe.set(b[0], b[1], b[2]); _pq.setFromEuler(_pe);
    _pv.set(s * x - b[PX], D.ah + (lift || 0) - (D.hy + D.hd) - b[PX + 1], z - b[PX + 2]).applyQuaternion(_pq.invert());
    _pv.x -= s * D.hx; _pv.y += D.hd;
    legTo(b, s, -Math.hypot(_pv.y, _pv.x), _pv.z, pitch || 0, Math.asin(clamp(_pv.x / _pv.length(), -.9, .9)), s * (yaw == null ? .15 : yaw) - b[1], b[0], D);
  }

  /* ---- running: the ankle follows a path; while the foot is down it moves back exactly as fast as the body moves forward ---- */
  // swing keys [z, y, foot pitch] from toe-off to contact, for walk / run / sprint
  const SWING = [
    [[-.40, .10, .62], [-.30, .20, .75], [.02, .13, .2], [.32, .10, -.22], [.37, .012, -.16]],
    [[-.62, .17, .95], [-.60, .52, 1.45], [-.02, .47, .75], [.46, .30, -.05], [.34, .015, -.12]],
    [[-.80, .24, 1.1], [-.74, .54, 1.6], [.0, .40, .9], [.58, .36, .05], [.38, .02, .05]],
  ];
  const _sw = new Float32Array(15);
  function cat(o, t) { // Catmull-Rom through the five keys
    const n = Math.min(3, Math.floor(t * 4)), f = t * 4 - n, i0 = Math.max(0, n - 1), i3 = Math.min(4, n + 2);
    const a = _sw[i0 * 3 + o], b = _sw[n * 3 + o], c = _sw[n * 3 + 3 + o], d = _sw[i3 * 3 + o];
    return b + .5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  }
  // (at full sprint the contact is kept longer than the stride says: a leg that sweeps back within one frame only flickers)
  // ph phase, r walk→run, k sprint, L distance covered per full cycle (2 steps, unit body), D proportions, o {brute, arms}
  function gait(b, ph, r, k, L, D, brute, arms) {
    b.fill(0);
    for (let i = 0; i < 15; i++) { const n = i % 3, j = (i - n) / 3; _sw[i] = lerp(lerp(SWING[0][j][n], SWING[1][j][n], r), SWING[2][j][n], k); }
    const zf = _sw[12], zb = _sw[0], S = zf - zb, duty = clamp(S / L, .06 + k * .2, .64), w = .015 + .012 * (1 - r) + brute * .05;
    const drop = lerp(.035, .1, r) + k * .05 + brute * .02, u0 = ph / TAU, bob = lerp(.016, .05, r) * (1 - .4 * k);
    const hY = -drop - bob * cos(2 * TAU * (u0 - duty * .5)), rx = lerp(.03, .1, r) + k * .14;
    for (let s = 1; s >= -1; s -= 2) {
      let u = u0 + (s > 0 ? 0 : .5); u -= Math.floor(u);
      let z, y, p;
      if (u < duty) { const f = u / duty, h = Math.max(0, f - .45) / .55; z = zf - S * f; y = _sw[13] + (_sw[1] - _sw[13]) * h * h; p = lerp(_sw[14] * Math.max(0, 1 - f * 4), _sw[2], h * h); }
      else { const t = (u - duty) / (1 - duty); z = cat(0, t); y = cat(1, t); p = cat(2, t); }
      legTo(b, s, D.ah + y - D.hy - hY, z, p, s * w, -s * .04, rx, D);
    }
    const sL = cos(TAU * (u0 - .06)), sx = lerp(.05, .16, r) + k * .2 + brute * .06;     // +1: left leg forward
    hpos(b, sin(TAU * u0) * .02 * (1 - r), hY, 0);
    set(b, 0, rx, -sL * lerp(.1, .2, r), sin(TAU * (u0 - .05)) * .045 * (1 + brute * .5));
    set(b, 1, sx - rx * .6, sL * .08, -b[2] * .8); set(b, 2, -.02, sL * lerp(.13, .3, r)); set(b, 3, -sx * .4); set(b, 4, -sx * .4, -sL * lerp(.08, .16, r));
    if (arms) {
      const B = lerp(.38, .85, r) + k * .3, e0 = lerp(.35, 1.5, r) + k * .1, ab = .1 + brute * .16;
      for (let s = 1; s >= -1; s -= 2) { const q = s * cos(TAU * (u0 - .03)); arm(b, s, B * q - .12 * r, ab + .06 * r * Math.max(0, q), .3 - .12 * Math.min(0, q), -e0 + .35 * r * Math.max(0, q), .1); }
    }
    return duty;
  }

  /* =================== two-bone IK on the finished skeleton (world space, matrices must be current) =================== */
  const _a = new V3(), _b = new V3(), _c = new V3(), _ab = new V3(), _ac = new V3(), _bc = new V3(), _at = new V3(), _ax = new V3(), _ay = new V3();
  const _q0 = new Qt(), _q1 = new Qt(), _q2 = new Qt(), _qp = new Qt(), _qs = new Qt(), _qr = new Qt();
  const acd = x => Math.acos(clamp(x, -1, 1));
  // up/mid/end joints reach `t`; side = −1 for knees, +1 for elbows (used when the limb is straight); w = weight
  function ik2(up, mid, end, t, side, w) {
    _a.setFromMatrixPosition(up.matrixWorld); _b.setFromMatrixPosition(mid.matrixWorld); _c.setFromMatrixPosition(end.matrixWorld);
    _ab.subVectors(_b, _a); _ac.subVectors(_c, _a); _bc.subVectors(_c, _b); _at.subVectors(t, _a);
    if (w != null && w < 1) _at.lerpVectors(_ac, _at, w);
    const l1 = _ab.length(), l2 = _bc.length(), lc = _ac.length(), lt = clamp(_at.length(), Math.abs(l1 - l2) + .02 * l1, (l1 + l2) * .9985);
    if (l1 < 1e-4 || l2 < 1e-4 || lc < 1e-4) return;
    const a0 = acd(_ac.dot(_ab) / (lc * l1)), b0 = acd(-_ab.dot(_bc) / (l1 * l2));
    const a1 = acd((l1 * l1 + lt * lt - l2 * l2) / (2 * l1 * lt)), b1 = acd((l1 * l1 + l2 * l2 - lt * lt) / (2 * l1 * l2));
    _ax.crossVectors(_ac, _ab);
    if (_ax.length() < 1e-3 * lc * l1) { _ax.setFromMatrixColumn(mid.matrixWorld, 0); if (side < 0) _ax.negate(); }
    _ax.normalize();
    _q0.setFromAxisAngle(_ax, a1 - a0); _q1.setFromAxisAngle(_ax, b1 - b0);
    _ay.crossVectors(_ac, _at); const sl = _ay.length();
    if (sl > 1e-6) _q2.setFromAxisAngle(_ay.multiplyScalar(1 / sl), Math.atan2(sl, _ac.dot(_at))); else _q2.set(0, 0, 0, 1);
    // world deltas back to local rotations
    worldQ(up, _qp); _qs.copy(_qp).invert(); _q2.multiply(_q0).multiply(_qp).premultiply(_qs); up.quaternion.multiply(_q2);
    worldQ(mid, _qp); _qs.copy(_qp).invert(); _q1.multiply(_qp).premultiply(_qs); mid.quaternion.multiply(_q1);
  }
  const _m = new THREE.Matrix4(), _s = new V3(), _dv = new V3();
  function worldQ(o, q) { o.matrixWorld.decompose(_dv, q, _s); return q; }

  // pull the ankle to t and keep the foot's own orientation
  function legIK(md, s, t, w) {
    const L = s > 0, h = L ? md.hipL : md.hipR, k = L ? md.kneeL : md.kneeR, a = L ? md.ankleL : md.ankleR;
    worldQ(a, _qr); ik2(h, k, a, t, -1, w); h.updateMatrixWorld(true);
    worldQ(k, _qs); a.quaternion.copy(_qs.invert().multiply(_qr)); a.updateMatrixWorld(true);
  }

  /* ---- contact: push the hips so that the lowest part of the body touches the ground ---- */
  const BODY = [['head', .15], ['chest', .17], ['shoulderL', .1], ['shoulderR', .1], ['elbowL', .07], ['elbowR', .07], ['handL', .07], ['handR', .07], ['hipL', .13], ['hipR', .13], ['kneeL', .085], ['kneeR', .085]];
  function lowest(md, D, whole) { // height of the lowest point (world)
    let lo = 1e9; const sc = D.sc;
    for (let i = 0; i < 2; i++) {
      const e = (i ? md.ankleR : md.ankleL).matrixWorld.elements, y0 = e[13] - e[5] * D.ah * sc, zz = e[9] * sc;
      lo = Math.min(lo, y0 + zz * .15, y0 - zz * .055, e[13] - .05 * sc);
    }
    if (whole) for (let i = 0; i < BODY.length; i++) { const o = md[BODY[i][0]]; if (o) lo = Math.min(lo, o.matrixWorld.elements[13] - BODY[i][1] * sc); }
    return lo;
  }

  /* ---- foot locking: a planted foot keeps its place in the world and takes a small step when the pose has moved away ---- */
  const newFeet = () => ({ on: false, p: [new V3(), new V3()], a: [new V3(), new V3()], t: [1, 1], w: 0 });
  const _f = new V3(), _g = new V3();
  function lockFeet(md, D, F, w, dt, lim) {
    if (w < .02) { F.on = false; return; }
    const sc = D.sc, max = (lim || .14) * sc;
    for (let i = 0; i < 2; i++) {
      const an = i ? md.ankleR : md.ankleL, P = F.p[i]; _f.setFromMatrixPosition(an.matrixWorld);
      if (!F.on) { P.copy(_f); F.t[i] = 1; }
      let lift = 0;
      if (F.t[i] < 1) {
        F.t[i] = Math.min(1, F.t[i] + dt / .16); const k = F.t[i], e = k * k * (3 - 2 * k);
        P.lerpVectors(F.a[i], _f, e); lift = sin(k * PI) * .075 * sc;
      } else {
        const d = Math.hypot(_f.x - P.x, _f.z - P.z);
        if (d > max && (F.t[1 - i] >= 1 || d > max * 3)) { F.t[i] = 0; F.a[i].copy(P); }
        if (d > max * 9) P.copy(_f);
      }
      _g.set(P.x, _f.y + lift, P.z); _g.lerpVectors(_f, _g, w);
      legIK(md, i ? -1 : 1, _g);
    }
    F.on = true;
  }

  /* =================== shared whole-body poses =================== */
  const POSE = {
    // flat on the back / on the front (the ground contact pass sets the height)
    lieBack: make(b => { set(b, 0, -PI / 2, .06); hpos(b, 0, -.88, -.42); set(b, 1, .03); set(b, 2, -.03, .05); set(b, 4, -.05, .5); arm(b, 1, .1, 1.15, .2, -.35, .1); arm(b, -1, .06, .62, -.3, -.2, .1); leg(b, 1, -.52, .16, -.2, .95, .35); leg(b, -1, .02, .2, -.35, .06, .45); }),
    lieFront: make(b => { set(b, 0, PI / 2, -.05); hpos(b, 0, -.88, .42); set(b, 1, -.06); set(b, 2, -.05); set(b, 3, -.1, .35); set(b, 4, -.1, .75); arm(b, 1, -2.35, .5, .6, -.95, 0); arm(b, -1, .05, .45, .4, -.25, 0); leg(b, 1, .02, .16, -.3, .08, 1.15); leg(b, -1, -.32, .4, -.5, .75, .9); }),
    slump: make(b => { set(b, 0, .1); hpos(b, 0, -.5, -.02); set(b, 1, .3); set(b, 2, .15); set(b, 3, .25); set(b, 4, .35, .15); arm(b, 1, -.12, .12, .2, -.12, .1); arm(b, -1, -.05, .16, .2, -.18, .1); leg(b, 1, -.2, .1, -.1, 1.72, .95); leg(b, -1, -.08, .1, -.1, 1.62, .95); }),
    sitUp: make(b => { set(b, 0, -.75, .1); hpos(b, .02, -.82, -.38); set(b, 1, .45); set(b, 2, .2, -.15); set(b, 4, .1, .1); arm(b, -1, .75, .35, -.3, -.12, -.6); arm(b, 1, -.75, .15, .3, -.6, 0); leg(b, 1, -1.5, .14, 0, 1.4, .1); leg(b, -1, -.8, .3, .7, .8, .1); }),
    pushUp: make(b => { set(b, 0, 1.12); hpos(b, 0, -.62, .3); set(b, 1, -.12); set(b, 2, .05); set(b, 3, -.25); set(b, 4, -.35); arm(b, 1, -1.35, .2, .3, -.35, -1.0); arm(b, -1, -1.35, .2, .3, -.3, -1.0); leg(b, 1, -1.05, .1, 0, 1.75, .3); leg(b, -1, -.35, .1, 0, 1.0, .8); }),
    kneel: make(b => { set(b, 0, .12); hpos(b, 0, -.46, 0); set(b, 1, .38); set(b, 2, .1); set(b, 4, -.2); leg(b, -1, .02, .1, 0, 1.6, .95); arm(b, 1, -.62, .1, .35, -.75, .1); arm(b, -1, -.15, .22, .2, -.35, .1); plant(b, 1, .15, .3); }),
    crouch: make(b => { set(b, 0, .12); hpos(b, 0, -.34, -.06); set(b, 1, .32); set(b, 2, .12); set(b, 4, -.32); arm(b, 1, -.1, .45, .1, -.55, 0); arm(b, -1, -.1, .45, .1, -.55, 0); plant(b, 1, .2, .14, .25); plant(b, -1, .2, -.1, .3); }),
  };
  const EASE = [k => k * k * (3 - 2 * k), k => k * k, k => k, k => 1 - (1 - k) * (1 - k), k => k * k * k, k => 1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * (k - 1) * (k - 1)];
  // keyed clip: keys[i] → keys[i+1] in dur[i] with ease[i]; keys[0] = null means "from the current pose"
  function clip(c, t, from, out) {
    let i = 0; const n = c.dur.length;
    while (i < n && t > c.dur[i]) { t -= c.dur[i]; i++; }
    if (i >= n) { out.set(c.keys[n]); return; }
    mix(out, c.keys[i] || from, c.keys[i + 1], EASE[c.ease[i]](t / c.dur[i]));
  }
  const len = c => { let s = 0; for (const d of c.dur) s += d; return s; };
  const wrapA = a => { a %= TAU; return a > PI ? a - TAU : a < -PI ? a + TAU : a; };

  A.anim = { JN, NJ, PX, NC, J, buf, make, set, arm, leg, hpos, mix, plant, legTo, legIK, gait, ik2, measure, lowest, newFeet, lockFeet, POSE, EASE, clip, len, worldQ, NOM };

  /* ============================================================================================
     WARRIORS
     ============================================================================================ */
  const { lieBack, lieFront, slump, sitUp, pushUp, kneel, crouch } = POSE;
  const both = (fn, b, ...a) => { fn(b, 1, ...a); fn(b, -1, ...a); };
  // standing guard, aiming stance (left side towards the target)
  const STAND = make(b => { hpos(b, .01, -.03, 0); set(b, 0, .01, -.12); set(b, 1, .04); set(b, 2, 0, .05); set(b, 4, 0, .05); both(arm, b, 0, .2, .2, -.45, 0); plant(b, 1, .17, .07, .3); plant(b, -1, .18, -.07, .35); });
  const SHOOT = make(b => { hpos(b, 0, -.11, .02); set(b, 0, .08, -.5); set(b, 1, .1, .08); set(b, 2, .04, .12); set(b, 3, 0, .1); set(b, 4, .02, .2); both(arm, b, -.5, .3, .3, -1.2, 0); plant(b, 1, .15, .27, .1); plant(b, -1, .17, -.27, .75); });
  const FLAIL = [
    make(b => { set(b, 1, -.25); set(b, 2, -.15); set(b, 4, -.2); arm(b, 1, -1.7, 1.0, .2, -.5, 0); arm(b, -1, -.6, 1.35, .2, -.8, 0); leg(b, 1, -.9, .25, 0, .9, .5); leg(b, -1, .35, .2, 0, .7, .6); }),
    make(b => { set(b, 1, .1, .2); set(b, 2, 0, .1); set(b, 4, .15); arm(b, 1, -.5, 1.4, .2, -.7, 0); arm(b, -1, -2.1, .9, .2, -.4, 0); leg(b, 1, .3, .2, 0, .8, .6); leg(b, -1, -.8, .3, 0, 1.1, .5); }),
  ];
  const KNOCK = make(b => { set(b, 0, -.5, .2); hpos(b, 0, -.12, -.25); set(b, 1, -.3); set(b, 2, -.2, .2); set(b, 4, -.35); arm(b, 1, -1.2, .95, .2, -.45, 0); arm(b, -1, -.95, 1.15, .2, -.6, 0); leg(b, 1, -.55, .15, 0, .5, .1); leg(b, -1, -.1, .15, 0, .55, .2); });
  const PITCHF = make(b => { set(b, 0, .85, -.1); hpos(b, 0, -.55, .3); set(b, 1, .15); set(b, 4, -.25, .2); arm(b, 1, -1.35, .35, .3, -.6, -.3); arm(b, -1, -.9, .4, .3, -.7, 0); leg(b, 1, -.35, .12, 0, 1.0, .8); leg(b, -1, -.15, .12, 0, 1.15, .9); });
  const AIRUP = make(b => { set(b, 0, -.95, .7); hpos(b, .05, .5, -.4); set(b, 1, -.35); set(b, 2, -.2, .3); set(b, 4, -.4); arm(b, 1, -1.9, .9, .2, -.4, 0); arm(b, -1, -1.2, 1.4, .2, -.3, 0); leg(b, 1, -.9, .3, 0, .6, .4); leg(b, -1, -.4, .35, 0, .9, .4); });
  const BACKB = make(b => { b.set(lieBack); set(b, 0, -1.35, .3); hpos(b, .05, -.7, -.65); leg(b, 1, -1.0, .2, -.2, 1.0, .3); leg(b, -1, -.7, .25, -.3, .5, .4); arm(b, 1, -.7, 1.2, .2, -.5, 0); arm(b, -1, -.5, .9, 0, -.5, 0); });
  const BLASTL = make(b => { b.set(lieBack); set(b, 0, -PI / 2, .5, .0); hpos(b, .05, -.88, -.75); arm(b, 1, -.1, 1.9, .2, -.3, 0); leg(b, -1, -.1, .45, -.3, .5, .4); leg(b, 1, -.05, .3, -.3, .15, .5); });
  const DIE = {
    front: { keys: [null, slump, slump, PITCHF, lieFront, lieFront], dur: [.38, .16, .26, .16, .3], ease: [1, 2, 1, 2, 0], tail: 1 },
    back: { keys: [null, KNOCK, BACKB, lieBack, lieBack], dur: [.17, .32, .17, .3], ease: [3, 1, 3, 0], tail: 1 },
    blast: { keys: [null, AIRUP, BACKB, BLASTL, BLASTL], dur: [.26, .34, .2, .35], ease: [3, 1, 3, 0], fly: .6, tail: 1 },
  };
  const FALLEN = { front: { keys: [null, lieFront, lieFront], dur: [.2, .3], ease: [3, 0] }, back: { keys: [null, lieBack, lieBack], dur: [.2, .3], ease: [3, 0] } };
  // rolling from sitting onto one knee: folded low, a hand on the ground
  const SQUAT = make(b => { set(b, 0, -.1, .15, .1); hpos(b, .03, -.72, -.15); set(b, 1, .5); set(b, 2, .15, -.1); set(b, 4, -.1, .05); arm(b, -1, .45, .5, -.2, -.15, -.5); arm(b, 1, -.75, .15, .3, -.8, 0); leg(b, 1, -1.75, .15, 0, 2.05, -.2); leg(b, -1, -.8, .3, 1.2, 2.1, .5); });
  const GETUP = {
    front: { keys: [null, lieFront, pushUp, kneel, STAND], dur: [.12, .34, .36, .42], ease: [0, 0, 0, 0] },
    back: { keys: [null, lieBack, sitUp, SQUAT, kneel, STAND], dur: [.12, .34, .24, .22, .4], ease: [0, 0, 0, 0, 0] },
  };
  A.anim.CLIPS = { DIE, GETUP, FALLEN };
  const TUCK = make(b => { hpos(b, 0, .02, 0); set(b, 0, .12); set(b, 1, .25); set(b, 4, -.2); both(arm, b, -.5, .8, .2, -.7, 0); leg(b, 1, -1.25, .15, 0, 1.45, .3); leg(b, -1, -.55, .15, 0, 1.25, .5); });
  const LEAP = make(b => { hpos(b, 0, .05, 0); set(b, 0, .2); set(b, 1, .1); set(b, 4, -.25); both(arm, b, -.6, .7, .2, -.6, 0); leg(b, 1, -.9, .12, 0, .8, .2); leg(b, -1, .5, .1, 0, .45, .8); });
  const REACHDN = make(b => { set(b, 1, .12); set(b, 4, -.25); both(arm, b, -.5, 1.0, .2, -.5, 0); leg(b, 1, -.35, .12, 0, .4, .1); leg(b, -1, -.1, .12, 0, .3, .3); });
  const DEPLOY = { keys: [null, crouch, LEAP, TUCK, REACHDN, crouch, STAND], dur: [.12, .12, .16, .16, .1, .34], ease: [0, 3, 0, 0, 2, 0] };
  const CHEER = [make(b => { hpos(b, 0, -.05, 0); set(b, 0, 0, -.1); set(b, 1, -.12); set(b, 2, -.1); set(b, 4, -.25); both(arm, b, -2.3, .4, .3, -.9, 0); plant(b, 1, .2, .06, .3); plant(b, -1, .2, -.06, .3); }), make(b => { hpos(b, 0, .02, 0); set(b, 1, -.18); set(b, 2, -.15); set(b, 4, -.35); both(arm, b, -2.85, .3, .3, -.3, 0); plant(b, 1, .2, .06, .3, .25, .03); plant(b, -1, .2, -.06, .3, .25, .03); })];
  // one-shots that move the whole body
  const MEL_W = make(b => { hpos(b, -.03, -.13, -.09); set(b, 0, .02, -.6); set(b, 1, -.02, -.25); set(b, 2, 0, -.4); set(b, 4, 0, .95); arm(b, -1, .35, .75, .2, -1.6, 0); arm(b, 1, -.9, .1, .4, -1.2, 0); plant(b, 1, .16, .26, .1); plant(b, -1, .18, -.28, .8); });
  const MEL_S = make(b => { hpos(b, .02, -.17, .2); set(b, 0, .14, .42); set(b, 1, .16, .2); set(b, 2, .06, .42); set(b, 4, -.08, -.8); arm(b, -1, -1.55, .05, .3, -.35, 0); arm(b, 1, .3, .5, .4, -1.3, 0); plant(b, 1, .17, .36, .1); plant(b, -1, .16, -.3, .3, .55, .08); });
  const MEL_F = make(b => { b.set(MEL_S); set(b, 0, .16, .6); set(b, 2, .08, .6); set(b, 4, -.06, -.95); arm(b, -1, -1.1, -.35, .3, -.7, 0); });
  const DASH_P = make(b => { hpos(b, 0, -.2, .1); set(b, 0, .42, -.12); set(b, 1, .22); set(b, 2, .1); set(b, 3, -.25); set(b, 4, -.3); arm(b, 1, -1.0, .35, .5, -1.5, 0); arm(b, -1, .5, .4, .2, -1.1, 0); leg(b, 1, -1.35, .06, 0, 1.25, .1); leg(b, -1, .35, .06, 0, .35, .9); });
  const THR_W = make(b => { hpos(b, -.02, -.08, -.08); set(b, 0, -.02, -.5); set(b, 1, -.12, -.2); set(b, 2, -.05, -.3); set(b, 4, 0, .8); arm(b, 1, -1.3, .15, .2, -.4, 0); arm(b, -1, -1.0, 1.35, .1, -1.75, 0); plant(b, 1, .15, .28, .1, -.25, .03); plant(b, -1, .17, -.24, .8); });
  const THR_S = make(b => { hpos(b, .02, -.12, .16); set(b, 0, .16, .35); set(b, 1, .26, .15); set(b, 2, .08, .3); set(b, 4, -.15, -.55); arm(b, 1, .45, .3, .3, -.9, 0); arm(b, -1, -1.35, -.1, .2, -.15, .4); plant(b, 1, .16, .3, .1); plant(b, -1, .15, -.3, .3, .6, .09); });
  const ONE = { // hold: how much the weapon grip stays in charge of the arms
    fire: { t: .16 }, hit: { t: .34 },
    melee: { keys: [null, MEL_W, MEL_S, MEL_F, null], dur: [.24, .11, .16, .26], ease: [0, 1, 3, 0], hit: .43, hold: 1 },
    dash: { keys: [null, DASH_P, DASH_P, null], dur: [.1, .3, .18], ease: [3, 2, 0], hold: .8 },
    throw: { keys: [null, THR_W, THR_S, null], dur: [.26, .13, .3], ease: [0, 1, 0], hit: .5, hold: 0 },
    reload: { t: 1.3 },
  };
  for (const n in ONE) if (ONE[n].keys) ONE[n].t = len(ONE[n]);

  /* ---- how each weapon is held. pos: grip from the shoulder line (unit body, +x left, +y up, +z ahead), yaw (+ left) and pitch (+ up) of the barrel, roll ---- */
  const H = (x, y, z, yaw, pitch, roll) => ({ v: [x, y, z, yaw || 0, pitch || 0, roll || 0] });
  const HOLD = {
    rifle: { ready: H(-.17, -.36, .2, .75, -.42, .15), port: H(-.2, -.34, .2, .85, .5, .2), aim: H(-.13, -.1, .27, 0, 0, 0), kick: 1 },
    cannon: { ready: H(-.25, -.44, .12, .45, -.3, 0), port: H(-.26, -.42, .12, .6, .25, 0), aim: H(-.27, -.34, .16, 0, 0, 0), kick: 2 },
    rocket: { ready: H(-.24, -.06, .16, .12, .28, 0), port: H(-.24, -.1, .14, .25, .45, 0), aim: H(-.22, -.02, .2, 0, 0, 0), kick: 2.2 },
    blaster: { ready: H(-.3, -.52, .16, .1, -.9, 0), port: H(-.3, -.36, .22, .3, .35, 0), aim: H(-.1, -.02, .5, 0, 0, 0), kick: 1.2 },
  };
  HOLD.missile = HOLD.rocket; HOLD.shield = HOLD.blaster;
  const MELH = [[-.4, -.06, .1, .45, .8, 0], [-.04, -.12, .46, 1.5, .1, .5], [.12, -.2, .36, 2.1, -.2, .6]];

  let seed = 0;
  ARMY.newAnim = () => {
    const r = ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    return {
      mode: 'idle', speed: 0, aimPitch: 0, aimYaw: 0, vel: new V3(), dieKind: 'front', hitAt: ONE.melee.hit,
      _: { F: buf(), X: buf(), SN: buf(), mode: '', t: 0, T: r * 40, sd: r, ph: r * TAU, xf: 1, xd: .2, gk: 0, run: 0, one: '', ot: 0, SO: buf(), ow: 0, h: new Float32Array(6), hw: 1, rec: 0, recv: 0, fp: 0, fpv: 0, fr: 0, frv: 0, ft: 0, side: 'back', spin: 0, spd: 0, acc: 0, n: 0, feet: newFeet(), rig: null, D: null, w: null, kind: 'blaster', g2: null, two: 0, l2: 0 },
    };
  };
  ARMY.play = (s, name) => {
    const o = ONE[name], p = s._; if (!o) return;
    if (p.mode === 'die') return;
    if (name === 'fire') { p.recv += 1; if (!p.one) { p.one = 'fire'; p.ot = 0; } return; }
    if (name === 'hit') { const a = Math.random() * TAU; p.fpv += -5 - Math.random() * 2; p.frv += cos(a) * 4; p.ft += .3 * sin(a); if (p.one && p.one !== 'fire' && p.one !== 'reload') return; }
    p.SO.set(p.F); p.one = name; p.ot = 0; s.hitAt = o.hit || ONE.melee.hit;
  };
  const SEQ = { getup: 1, die: 1, deploy: 1 };
  ARMY.animDone = s => { const p = s._; if (p.mode !== s.mode) return false; if (SEQ[p.mode]) return p.t >= p.len; return !p.one; };

  function bind(rig, s) {
    const p = s._; p.rig = rig; p.D = measure(rig, rig.height); p.feet.on = false;
    if (!rig.hips.userData.rest) rig.hips.userData.rest = rig.hips.position.clone();
    for (const n of ['shoulderL', 'shoulderR', 'hipL', 'hipR']) rig[n].rotation.order = 'XZY';
    
  }
  // which weapon is in the right hand, and does it have a second grip? (rig.weaponMount / rig.grip2 of army.js, or a loose weapon group)
  function weaponOf(rig, p) {
    const nm = typeof rig.weapon === 'string' ? rig.weapon : '', c = rig.handR.children;
    const w = rig.weaponMount ? (rig.weapon ? rig.weaponMount : null) : rig.weapon && rig.weapon.isObject3D ? rig.weapon : c[c.length - 1] || null;
    p.w = w; p.g2 = rig.grip2 || (w && w.userData.grip2) || null; p.two = p.g2 ? 1 : 0;
    p.kind = HOLD[nm] ? nm : p.two ? 'rifle' : 'blaster';
  }

  function enter(s, p) { // mode changed: remember the pose on screen and fade away from it
    const was = p.mode, F = p.F, first = was === '';
    p.SN.set(F); p.SN[0] = wrapA(F[0]); p.SN[1] = wrapA(F[1]); p.SN[2] = wrapA(F[2]);
    if ((s.mode === 'die') !== (was === 'die')) { if (p.rig.setField) p.rig.setField(s.mode !== 'die'); if (p.rig.setGlow) p.rig.setGlow(1); } // the energy shield goes out with its bearer
    p.mode = s.mode; p.t = 0; p.xf = first ? 1 : 0; p.xd = s.mode === 'fly' ? .1 : s.mode === 'aim' ? .16 : .22;
    if (s.mode === 'die' || s.mode === 'getup') {
      const down = was === 'fly' || Math.abs(p.SN[0]) > 1;
      if (down) p.side = p.SN[0] > 0 ? 'front' : 'back'; else if (s.mode === 'getup') p.side = 'back';
      p.clip = s.mode === 'getup' ? GETUP[p.side] : down ? FALLEN[p.side] : DIE[s.dieKind] || DIE.front;
      if (p.clip === GETUP[p.side] && first) p.SN.set(p.side === 'front' ? lieFront : lieBack);
      p.len = len(p.clip); p.one = '';
    } else if (s.mode === 'deploy') { p.clip = DEPLOY; p.len = len(DEPLOY); }
    else if (s.mode === 'fly') {
      p.spin = p.SN[0]; p.one = '';
      const y = Math.atan2(s.vel.x, s.vel.z) - Math.atan2(2 * (p.rig.root.quaternion.y * p.rig.root.quaternion.w), 1 - 2 * p.rig.root.quaternion.y ** 2);
      p.spinV = (cos(y) > 0 ? 1 : -1) * (3.2 + p.sd * 3 + Math.min(4, s.vel.length() * .06));
    }
  }

  const SHQ = new Qt().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V3(-.1, 0, 1).normalize(), new V3(1, -.25, .1).normalize(), new V3(.25, 1, 0).normalize()));
  const ARMS = ['shoulderL', 'elbowL', 'wristL', 'shoulderR', 'elbowR', 'wristR'];
  const _aim = new V3(), _wq = new Qt(), _hq = new Qt(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _o = new V3(), _t = new V3(), _rq = new Qt();
  ARMY.animate = (rig, s, dt) => {
    const p = s._;
    if (p.rig !== rig) bind(rig, s);
    if (p.mode !== s.mode) enter(s, p);
    // level of detail: far warriors are posed every 2nd / 4th frame
    const cp = SB.camera.position, rp = rig.root.position, d2 = (cp.x - rp.x) ** 2 + (cp.y - rp.y) ** 2 + (cp.z - rp.z) ** 2;
    p.acc += dt; p.n++;
    const skip = d2 > 48400 ? 4 : d2 > 8100 ? 2 : 1;
    if (skip > 1 && (p.n + (p.sd * 16 | 0)) % skip && p.xf >= 1) return;
    dt = Math.min(p.acc, .1); p.acc = 0;
    const F = p.F, X = p.X, D = p.D, T = p.T += dt, near = d2 < 3600;
    p.t += dt; weaponOf(rig, p);
    const ex = r => 1 - Math.exp(-r * dt), m = p.mode, sp = Math.abs(s.speed), shield = rig.weapon === 'shield' || (rig.kind === 'shield' && rig.weapon === undefined);

    /* ---- base pose ---- */
    const moving = (m === 'walk' || m === 'run' || m === 'aim') && sp > .25;
    p.gk += ((moving ? 1 : 0) - p.gk) * ex(12);
    p.run += (sstep(2.4, 6, sp / D.sc) - p.run) * ex(8);
    const u = sp / D.sc, L = Math.max(.6, lerp(.75 + u * .42, 1.5 + u * .31, p.run)); // stride grows with speed
    p.ph = (p.ph + Math.sign(s.speed || 1) * TAU * u / L * dt) % TAU; if (p.ph < 0) p.ph += TAU;
    let hold = 0, aim = 0, contact = false, plantW = 0, free = 0;
    if (m === 'die' || m === 'getup' || m === 'deploy') {
      clip(p.clip, p.t, p.SN, X); contact = m !== 'deploy' && !(p.clip.fly && p.t < p.clip.fly);
      if (m === 'getup' || m === 'deploy') hold = sstep(p.len - .5, p.len, p.t);
      if (m === 'deploy') { contact = p.t < .15 || p.t > .56; hold = .6 + .4 * hold; }
      if (m === 'die' && rig.setGlow) rig.setGlow(1 - sstep(p.len * .25, p.len * .95, p.t)); // eyes and gun lights go out
      if (m === 'die' && p.t < p.len) X[12] += sin(p.t * 20) * .05 * (1 - p.t / p.len);
      p.xf = 1; F.set(X);
    } else if (m === 'fly') {
      const a = .5 + .5 * sin(T * 9 + p.sd * 9), a2 = sin(T * 13 + p.sd * 5) * .3;
      mix(X, FLAIL[0], FLAIL[1], a); X[15] += a2; X[18] -= a2; X[33] += a2; X[36] -= a2;
      p.spin += p.spinV * dt * Math.exp(-p.t * .35); X[0] = p.spin; X[1] = sin(T * 2 + p.sd * 6) * .4; X[2] = sin(T * 1.6) * .3;
    } else {
      const br = sin(T * 1.7 + p.sd * 6), sway = sin(T * .55 + p.sd * 9);
      if (m === 'cheer') { const k = .5 + .5 * sin(T * 8.5 + p.sd * 5); mix(X, CHEER[0], CHEER[1], k * k); }
      else X.set(m === 'aim' ? SHOOT : STAND);
      X[3] += br * .012; X[6] += br * .018; X[51] += sway * .02;
      if (m === 'idle') { // look around now and then
        const lk = sstep(.55, .85, sin(T * .43 + p.sd * 20)) - sstep(.55, .85, sin(T * .37 + p.sd * 31 + 2));
        X[13] += lk * .75; X[10] += lk * .2; X[7] += lk * .15; X[12] += sstep(.8, .95, sin(T * .29 + p.sd * 12)) * .25;
      }
      plantW = 1 - p.gk;
      if (p.gk > .01) { gait(p.G || (p.G = buf()), p.ph, p.run, 0, L, D, .35, true); if (m === 'aim') { const G = p.G; G[1] = lerp(G[1], -.35, .8); for (const c of [11, 12]) G[c * 3 + 1] += .28; G[3] *= .6; G[4] *= .3; G[7] = .12 + G[7] * .3; G[12] = 0; G[13] = .2; } mix(X, X, p.G, p.gk); }
      hold = m === 'cheer' ? 0 : 1; aim = m === 'aim' ? 1 : 0; contact = true;
    }
    if (p.xf < 1) { p.xf = Math.min(1, p.xf + dt / p.xd); if (m === 'fly') { const k = p.xf, h0 = X[0]; mix(F, p.SN, X, k * k * (3 - 2 * k)); F[0] = h0; } else mix(F, p.SN, X, p.xf * p.xf * (3 - 2 * p.xf)); } else if (!SEQ[m]) F.set(X);

    /* ---- one-shots ---- */
    let mh = -1, rl = 0;
    if (p.one) {
      const o = ONE[p.one]; p.ot += dt;
      if (o.keys) {
        let t = p.ot, i = 0; while (i < o.dur.length && t > o.dur[i]) { t -= o.dur[i]; i++; }
        if (i < o.dur.length) {
          const a = o.keys[i] || p.SO, b = o.keys[i + 1] || F, e = EASE[o.ease[i]](t / o.dur[i]); X.set(F);
          mix(F, a, b, e);
          const out = i === o.dur.length - 1 ? 1 - e : 1; free = (1 - o.hold) * (i ? out : e);
          if (moving && p.one !== 'dash') for (let k = 33; k < 51; k++) F[k] = X[k]; // keep running underneath
          if (p.one === 'melee') mh = i + e;
          if (p.one === 'dash') { contact = false; plantW = 0; } else plantW *= 1;
        }
      } else if (p.one === 'reload') rl = p.ot / o.t;
      if (p.ot >= o.t) p.one = '';
    }

    // shield carriers keep the left forearm up in front of the body
    p.sh = (p.sh || 0) + ((shield && !SEQ[m] && m !== 'fly' && m !== 'cheer' && p.one !== 'melee' && p.one !== 'throw' ? 1 : 0) - (p.sh || 0)) * ex(10);
    if (p.sh > .01) { const k = p.sh, up = m === 'aim' ? .25 : 0; F[15] = lerp(F[15], -.62 - up, k); F[16] = lerp(F[16], -.5, k); F[17] = lerp(F[17], .22, k); F[21] = lerp(F[21], -1.4, k); }

    /* ---- springs: flinch and recoil ---- */
    p.fpv += (-150 * p.fp - 15 * p.fpv) * dt; p.fp += p.fpv * dt; p.frv += (-130 * p.fr - 14 * p.frv) * dt; p.fr += p.frv * dt; p.ft *= Math.exp(-7 * dt);
    if (p.recv > 0) { p.rec = Math.min(1.4, p.rec + p.recv); p.recv = 0; } p.rec *= Math.exp(-13 * dt);
    const fp = clamp(p.fp, -.6, .6), fr = clamp(p.fr, -.5, .5), kick = HOLD[p.kind].kick * p.rec;
    const S = p.O || (p.O = buf()); S.set(F);
    S[3] += fp * .55; S[6] += fp * .45; S[12] += fp * .7; S[5] += fr * .5; S[14] += fr * .6; S[4] += p.ft; S[53] += fp * .12; S[52] -= Math.abs(fp) * .1;
    S[3] -= kick * .035 * aim; S[4] -= kick * .06 * aim; S[53] -= kick * .02 * aim;
    // aim: the torso takes most of the turn, the head the rest
    p.ay = (p.ay || 0) + (clamp(s.aimYaw || 0, -1.3, 1.3) * aim - (p.ay || 0)) * ex(12); p.ap = (p.ap || 0) + (clamp(s.aimPitch || 0, -1.1, 1.1) * aim - (p.ap || 0)) * ex(12);
    S[4] += p.ay * .45; S[7] += p.ay * .4; S[13] += p.ay * .15; S[3] -= p.ap * .18; S[6] -= p.ap * .2; S[12] -= p.ap * .45;
    for (let j = 0; j < NJ; j++) rig[JN[j]].rotation.set(S[j * 3], S[j * 3 + 1], S[j * 3 + 2]);
    const hb = rig.hips.userData.rest, hp = rig.hips.position; hp.set(hb.x + S[PX] * D.sc, hb.y + S[PX + 1] * D.sc, hb.z + S[PX + 2] * D.sc);
    rig.root.updateMatrixWorld(true);

    /* ---- ground contact and planted feet ---- */
    if (contact) {
      const dy = rp.y + rig.footY - lowest(rig, D, SEQ[m] === 1);
      p.dy = SEQ[m] || p.gk < .5 ? dy : Math.max(0, dy); if (m === 'deploy') p.dy *= p.t < .15 ? 1 : sstep(.56, .62, p.t);
      if (Math.abs(p.dy) > 1e-4) { hp.y += p.dy; if (near || hold > .01) rig.root.updateMatrixWorld(true); }
    }
    if (near) lockFeet(rig, D, p.feet, contact && !SEQ[m] ? plantW * plantW : 0, dt, .13); else p.feet.on = false;

    /* ---- weapon in the hands ---- */
    p.hw += ((p.w ? hold * (1 - free) : 0) - p.hw) * ex(m === 'fly' || m === 'die' ? 14 : 8);
    if (p.w && p.hw > .02) {
      const K = HOLD[p.kind], h = p.h, tgt = m === 'aim' ? K.aim.v : m === 'run' || m === 'deploy' || (m === 'walk' && sp > 3) ? K.port.v : K.ready.v, k = p.hinit ? ex(13) : 1; p.hinit = 1;
      for (let i = 0; i < 6; i++) h[i] += (tgt[i] - h[i]) * k;
      let x = h[0], y = h[1], z = h[2], yw = h[3], pt = h[4], rol = h[5];
      if (p.gk > .1 && m !== 'aim') { const b = p.gk * (.4 + p.run * .6); x += sin(p.ph) * .03 * b; y += cos(p.ph * 2) * .025 * b; pt += cos(p.ph * 2) * .05 * b; yw += sin(p.ph) * .08 * b; }
      if (mh >= 0 && p.kind !== 'blaster') { const i = Math.min(2, Math.floor(mh)), f = mh - i, a = i ? MELH[i - 1] : null, b = MELH[Math.min(2, i)], q = mh >= 3 ? 1 - (mh - 3) : 1; const g = j => mh >= 3 ? lerp(h[j], MELH[2][j], q) : lerp(a ? a[j] : h[j], b[j], f); x = g(0); y = g(1); z = g(2); yw = g(3); pt = g(4); rol = g(5); }
      if (rl > 0) { const q = sin(Math.min(1, rl) * PI), e = Math.min(1, q * 1.6); y = lerp(y, -.28, e * .8); z = lerp(z, .24, e * .6); pt = lerp(pt, .5, e); yw = lerp(yw, .35, e); rol = lerp(rol, -.35, e); }
      z -= kick * .045; y += kick * .012; pt += kick * .07; yw += p.fr * .3; pt += fp * .5;
      yw += p.ay; pt += p.ap;
      // frame: shoulder line of the chest, turned with the body (not with the breathing spine)
      _aim.setFromMatrixPosition(rig.shoulderL.matrixWorld); _o.setFromMatrixPosition(rig.shoulderR.matrixWorld); _aim.add(_o).multiplyScalar(.5);
      _rq.copy(rig.root.quaternion);
      const am = m === 'aim' ? 1 : 0;
      _hq.setFromEuler(_e.set(-p.ap * am, p.ay * am + (mh >= 0 ? S[1] * .3 : 0), 0));
      _t.set(x * D.sc, y * D.sc, z * D.sc).applyQuaternion(_hq).applyQuaternion(_rq).add(_aim);          // grip in the world
      _wq.setFromEuler(_e.set(-pt, yw, rol)).premultiply(_rq);                                            // weapon orientation in the world
      _hq.copy(rig.handR.quaternion).multiply(p.w.quaternion).invert(); _wq.multiply(_hq);                 // → wrist orientation
      _o.copy(p.w.position).applyQuaternion(rig.handR.quaternion).add(rig.handR.position).applyQuaternion(_wq); _t.sub(_o);
      ik2(rig.shoulderR, rig.elbowR, rig.wristR, _t, 1, p.hw); rig.shoulderR.updateMatrixWorld(true);
      worldQ(rig.elbowR, _hq).invert(); _wq.premultiply(_hq); rig.wristR.quaternion.slerp(_wq, p.hw); rig.wristR.updateMatrixWorld(true);
      p.l2 += clamp((shield ? 0 : p.two || rl > 0 ? 1 : 0) * p.hw - p.l2, -dt * 7, dt * 7);
      if (p.l2 > .02) { // left hand: on the fore grip, or down to the belt and back while reloading
        const q = rl > 0 ? sstep(.06, .26, rl) * (1 - sstep(.7, .92, rl)) : 0, up = sstep(.4, .7, rl);
        if (p.two) _t.setFromMatrixPosition(p.g2.matrixWorld); else _t.setFromMatrixPosition(p.w.matrixWorld);
        if (q > 0) _t.lerp(_o.set(.2 * D.sc, (-.52 + .3 * up) * D.sc, (.1 + .2 * up) * D.sc).applyQuaternion(_rq).add(_aim), q);
        ik2(rig.shoulderL, rig.elbowL, rig.handL, _t, 1, p.l2);
      }
    }
    if (p.sh > .02) { // forearm across the body, its outer side (the shield) towards the enemy
      _wq.copy(rig.root.quaternion).multiply(_hq.setFromEuler(_e.set(-p.ap * .7, p.ay + .15, 0))).multiply(SHQ); worldQ(rig.shoulderL, _hq).invert();
      rig.elbowL.quaternion.slerp(_wq.premultiply(_hq), p.sh);
    }
    // on the ground the weapon lies flat beside the hand
    const flat = p.fl = (p.fl || 0) + clamp((p.w && (m === 'die' || m === 'getup') ? (1 - p.hw) : 0) - (p.fl || 0), -dt * 6, dt * 6);
    if (p.w && flat > .02) {
      _wq.setFromEuler(_e.set(0, S[0] > 0 ? .5 : -.7, PI / 2)).premultiply(rig.root.quaternion);
      _hq.copy(rig.handR.quaternion).multiply(p.w.quaternion).invert(); _wq.multiply(_hq);
      worldQ(rig.elbowR, _hq).invert(); rig.wristR.quaternion.slerp(_wq.premultiply(_hq), flat);
    }
    // arm speed limit: IK solutions that flip over turn into a quick movement instead of a jump
    const lim = dt * 26, Q = p.aq || (p.aq = ARMS.map(n => rig[n].quaternion.clone()));
    for (let i = 0; i < 6; i++) { const q = rig[ARMS[i]].quaternion; if (Q[i].angleTo(q) > lim) { Q[i].rotateTowards(q, lim); q.copy(Q[i]); } else Q[i].copy(q); }
  };
})();

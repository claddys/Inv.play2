/* Skybreaker — hero: flight physics & acceleration, ground running, combat moves (punch combos, lunge, throw, smash, slam, stomp, dodge),
   procedural blended animation (rig contract in ARCHITECTURE.md), cape/hair secondary motion, chase camera, input, hero switching.
   OWNER: animation & flight agent */
(() => {
  const SB = window.SB, C = SB.C, U = SB.U, W = SB.W, A = SB.A, FX = SB.FX, au = SB.audio;
  const { V3, Qt, rnd, clamp, lerp, sstep, UP } = U;
  const { HALF, CH } = C;
  const scene = SB.scene, camera = SB.camera, renderer = SB.renderer;
  const prof = SB.profile;
  const G = SB.G, st = G.st, hero = G.hero, live = G.live, race = G.race, K = G.K, T = G.T;
  const camF = G.camF, camR = G.camR, camFF = G.camFF;
  const PI = Math.PI, TAU = PI * 2;
  const _v = new V3(), _v2 = new V3(), _v3 = new V3(), _u = new V3(), _aim = new V3(), _hp = new V3(), _tg = new V3(), _wq = new THREE.Quaternion(), _wq2 = new THREE.Quaternion();
  const _qa = new Qt(), _qb = new Qt(), _qc = new Qt(), _m4 = new THREE.Matrix4();
  const _x = new V3(), _y = new V3(), _z = new V3();
  const ex = (r, dt) => 1 - Math.exp(-r * dt);
  const wrapA = a => { while (a > PI) a -= TAU; while (a < -PI) a += TAU; return a; };
  const looseArr = () => G.props || [];
  const AK = A.anim, { plant, lockFeet, ik2 } = AK;   // shared animation kit (foe-anim.js)
  const EMPTY = [], LISTS = [EMPTY, EMPTY, EMPTY, EMPTY];
  const lists = () => { LISTS[0] = A.cars || EMPTY; LISTS[1] = A.people || EMPTY; LISTS[2] = looseArr(); LISTS[3] = G.foes || EMPTY; return LISTS; };
  const hexOf = s => { const n = parseInt(String(s || '#ffffff').replace('#', ''), 16); return isNaN(n) ? 0xffffff : n; };
  let yaw = 0, pitch = -.08;

  // extra hero state (game.js owns the object; these fields are ours)
  Object.assign(hero, {
    mode: 'air', falling: false, P: null, boostK: 0, face: 0, bank: 0, turnRate: 0, lastHead: 0, brake: 0, hitStop: 0,
    landK: 0, hardT: 0, launchT: 0, launchW: 0, dodgeT: 0, dodgeDir: 0, dodgeCd: 0, combo: 0, comboT: 0, act: null, queue: 0,
    animT: 0, ph: 0, fl: 0, flv: 0, introT: 9, demoT: 3, accHex: 0xffffff, supH: 0, wasShow: true,
    ko: null, idleT: 0, gest: null, skidT: 0, stagT: 0, wallT: 0, wallAir: false, wallX: 0, wallZ: 0, smashT: 0, combos: 0, rp: 0, rpv: 0, rr: 0, rrv: 0, rt: 0, rtv: 0, feet: AK.newFeet(),
    lean: new V3(), acc: new V3(), lastVel: new V3(), lastPos: new V3(1e9, 0, 0),
  });

  /* =================== roster stats → physics =================== */
  function statsOf(D) {
    const s = D.stats;
    if (Array.isArray(s)) return { speed: s[0] / 10, strength: s[1] / 10, power: s[2] / 10, durability: s[1] / 10, intelligence: 7 };
    const g = k => (s && s[k] != null ? +s[k] : 7);
    return { strength: g('strength'), speed: g('speed'), durability: g('durability'), power: g('power'), intelligence: g('intelligence') };
  }
  function derive(D, md) {
    const S = statsOf(D), brute = D.size === 'brute';
    const h = (md && +md.height) || +D.height || (brute ? 2.6 : 2.05), sc = h / 2.05;
    const P = {
      cruise: D.cruise != null ? D.cruise : 48 + S.speed * 4 - (brute ? 6 : 0),
      boost: D.boost != null ? D.boost : 180 + S.speed * 18 - (brute ? 20 : 0),
      accel: 55 + S.speed * 9 + S.strength - (brute ? 18 : 0),
      turn: 2 + S.speed * .22 + S.intelligence * .03 - (brute ? .5 : 0),
      radius: D.radius != null ? D.radius : 2.3 + S.strength * .12 + (brute ? .5 : 0),
      throw: D.throw != null ? D.throw : 150 + S.strength * 9,
      slam: D.slam != null ? D.slam : 28 + S.power * 2.2 + S.strength * 1.8 + (brute ? 6 : 0),
      punch: S.strength, power: S.power, speed: S.speed, dur: S.durability,
      run: (8 + S.speed * .55) * Math.sqrt(sc), sprint: 22 + S.speed * 2.6 - (brute ? 6 : 0),
      brute, h, sc, rate: brute ? .85 : 1 + (S.speed - 7) * .03, stance: null,
    };
    P.stance = brute ? ST_BRUTE : (D.special === 'energy' || D.special === 'beam' || (S.power >= 9 && S.strength <= 7)) ? ST_FLOAT : S.speed >= 9.5 ? ST_READY : ST_HIPS;
    // other files read these straight from the roster entry (props.js: D.throw ...)
    for (const k of ['cruise', 'boost', 'radius', 'throw', 'slam']) if (D[k] == null) D[k] = P[k];
    if (!D.trail) { const c = new THREE.Color(D.accent || '#ffd070'); D.trail = [c.r, c.g, c.b]; }
    return P;
  }
  G.heroStats = i => derive(A.HEROES[i == null ? hero.idx : i], null);

  /* =================== rig binding (contract + graceful fallbacks) =================== */
  const JN = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR'];
  const ALIAS = { hips: ['body', 'pelvis'], shoulderL: ['armL', 'upperArmL'], shoulderR: ['armR', 'upperArmR'], hipL: ['legL', 'thighL'], hipR: ['legR', 'thighR'], ankleL: ['footL'], ankleR: ['footR'] };
  const NJ = JN.length, PX = NJ * 3, NC = PX + 3;
  const J = { hips: 0, spine: 1, chest: 2, neck: 3, head: 4 };
  const jo = new Array(NJ).fill(null);
  const R = { md: null, root: null, h: 2.05, sc: 1, footY: -1.05, headY: .72, hipsBase: new V3(), cape: null, capeBase: null, capeTop: 0, capeLen: 1.4, extras: [], ok: false };
  const capeY = new Float32Array(17), capeZ = new Float32Array(17), CAPE_K = 16;
  const cs = { th: 0, thv: 0, ph: 0, phv: 0 };

  function findPivot(md, root, n) {
    let o = md[n] || (md.joints && md.joints[n]) || (md.pivots && md.pivots[n]);
    if (!o) for (const a of ALIAS[n] || []) if (md[a]) { o = md[a]; break; }
    if (!o && root && root.getObjectByName) o = root.getObjectByName(n);
    return o && o.isObject3D && o !== root ? o : null;
  }
  function bindRig(md) {
    R.md = md; R.ok = false;
    if (!md) return;
    const root = R.root = md.root || (md.isObject3D ? md : null);
    if (!root) return;
    const D = hero.D || {};
    R.h = +md.height || +D.height || (D.size === 'brute' ? 2.6 : 2.05);
    R.sc = R.h / 2.05;
    R.footY = md.footY != null ? +md.footY : -1.05 * R.sc;
    R.headY = md.headY != null ? +md.headY : .72 * R.sc;
    for (let j = 0; j < NJ; j++) {
      const o = jo[j] = findPivot(md, root, JN[j]);
      if (o && (j === 5 || j === 6 || j === 11 || j === 12)) o.rotation.order = 'XZY'; // twist → abduct → flex
    }
    if (jo[0]) R.hipsBase.copy(jo[0].position);
    // cape: hanging cloth with rest positions
    R.cape = null;
    if (md.cape && md.cape.geometry && md.cape.geometry.attributes.position && md.capeBase) {
      const b = md.capeBase; let top = -1e9, bot = 1e9;
      for (let i = 1; i < b.length; i += 3) { if (b[i] > top) top = b[i]; if (b[i] < bot) bot = b[i]; }
      if (top - bot > .05) { R.cape = md.cape; R.capeBase = b; R.capeTop = top; R.capeLen = top - bot; }
    }
    // extras (ponytail, tail, hair strands...) as spring pivots
    R.extras.length = 0;
    const ex0 = md.extras;
    const list = !ex0 ? [] : Array.isArray(ex0) ? ex0 : ex0.isObject3D ? [ex0] : Object.values(ex0);
    for (const o of list) if (o && o.isObject3D) R.extras.push({ o, bx: o.rotation.x, bz: o.rotation.z, th: 0, thv: 0, ph: 0, phv: 0, k: 40 + rnd() * 20 });
    cs.th = cs.thv = cs.ph = cs.phv = 0;
    R.legs = !!(jo[13] && jo[14] && jo[15] && jo[16]); R.D = AK.measure(md, R.h); hero.feet.on = false;
    R.ok = true;
  }
  function writeRig(F) {
    for (let j = 0; j < NJ; j++) {
      const o = jo[j]; if (!o) continue;
      const k = j * 3; let x = F[k], y = F[k + 1], z = F[k + 2];
      if (j === 1 && !jo[2]) { x += F[6]; y += F[7]; z += F[8]; }          // chest folded into spine
      else if (j === 2 && !jo[1]) { x += F[3]; y += F[4]; z += F[5]; }     // spine folded into chest
      else if (j === 4 && !jo[3]) { x += F[9]; y += F[10]; z += F[11]; }   // neck folded into head
      o.rotation.set(x, y, z);
    }
    if (jo[0]) jo[0].position.set(R.hipsBase.x + F[PX] * R.sc, R.hipsBase.y + F[PX + 1] * R.sc, R.hipsBase.z + F[PX + 2] * R.sc);
  }

  /* =================== pose buffers =================== */
  const buf = () => new Float32Array(NC);
  const make = fn => { const b = buf(); fn(b); return b; };
  function set(b, j, x, y, z) { const k = j * 3; b[k] = x; b[k + 1] = y || 0; b[k + 2] = z || 0; }
  // s = +1 left, −1 right. arm: x flex (−fwd/up), z abduction (+out), tw internal twist, el elbow (−flex), wr wrist
  function arm(b, s, x, z, tw, el, wr) { const k = (s > 0 ? 5 : 6) * 3; b[k] = x; b[k + 1] = -s * tw; b[k + 2] = s * z; b[(s > 0 ? 7 : 8) * 3] = el; b[(s > 0 ? 9 : 10) * 3] = wr || 0; }
  // leg: x flex (−fwd), z abduction (+out), tw internal twist, kn knee (+flex), an ankle (+toes down)
  function leg(b, s, x, z, tw, kn, an) { const k = (s > 0 ? 11 : 12) * 3; b[k] = x; b[k + 1] = -s * tw; b[k + 2] = s * z; b[(s > 0 ? 13 : 14) * 3] = kn; b[(s > 0 ? 15 : 16) * 3] = an || 0; }
  function hpos(b, x, y, z) { b[PX] = x; b[PX + 1] = y; b[PX + 2] = z; }
  function both(fn, b, ...a) { fn(b, 1, ...a); fn(b, -1, ...a); }
  function mix(o, a, b, t) {
    if (t <= 0) { if (o !== a) o.set(a); return; }
    if (t >= 1) { o.set(b); return; }
    for (let i = 0; i < NC; i++) o[i] = a[i] + (b[i] - a[i]) * t;
  }
  function mixM(o, a, b, t, m) { for (let i = 0; i < NC; i++) { const w = t * m[i]; o[i] = a[i] + (b[i] - a[i]) * w; } }
  function addS(o, a, k) { if (k > .0005) for (let i = 0; i < NC; i++) o[i] += a[i] * k; }

  const M_UP = buf(); for (let j = 1; j <= 10; j++) M_UP.fill(1, j * 3, j * 3 + 3); M_UP[1] = .5; M_UP[PX + 1] = .6;
  const M_ALL = buf().fill(1);
  // upper body with weight wu, hips and legs with weight wl
  function mixW(o, a, b, wu, wl) { for (let i = 0; i < NC; i++) { const w = i < 3 || i >= 33 ? wl : wu; o[i] = a[i] + (b[i] - a[i]) * w; } }

  /* ---- static poses ---- */
  const guard = (b, s) => arm(b, s, s > 0 ? -.95 : -.62, .2, .28, s > 0 ? -1.75 : -2.15, .05);
  // turn the body: yaw of hips and chest (+ = to the left), the head keeps looking ahead
  function turn(b, h, c, px, look) { b[1] = h; b[J.chest * 3 + 1] = c; b[J.spine * 3] = px; b[J.head * 3] = -px * .5; b[J.neck * 3 + 1] = -(h + c) * .4; b[J.head * 3 + 1] = -(h + c) * .5 + (look || 0); }
  const GUARD = make(b => { hpos(b, 0, -.085, 0); turn(b, -.4, -.08, .1); guard(b, 1); guard(b, -1); plant(b, 1, .13, .25, .1); plant(b, -1, .16, -.25, .7); });
  // the same key for a fighter in the air: upper body kept, legs trail (wind-up) or whip through (strike)
  function airify(b, strike, kick) {
    const o = b.slice(); o[PX] = 0; o[PX + 1] = strike ? .04 : 0; o[PX + 2] = 0; o[1] *= .8;
    if (kick) return o;
    if (strike) { leg(o, 1, .3, .08, 0, .75, .5); leg(o, -1, -.25, .08, 0, .95, .5); } else { leg(o, 1, -.75, .08, 0, 1.15, .4); leg(o, -1, .35, .1, 0, .7, .5); }
    return o;
  }
  // [wind-up, strike, follow-through]; every blow is driven from the feet: the rear heel lifts, the hips lead, the fist arrives last
  const BLOWS = {
    jab: [b => { hpos(b, 0, -.1, -.04); turn(b, -.3, .12, .06); arm(b, 1, -.75, .2, .3, -2.1, .05); guard(b, -1); plant(b, 1, .13, .26, .1); plant(b, -1, .16, -.25, .7); },
      b => { hpos(b, 0, -.12, .1); turn(b, -.62, -.34, .14); arm(b, 1, -1.5, -.02, .2, -.05, 0); guard(b, -1); plant(b, 1, .13, .4, .1); plant(b, -1, .16, -.24, .6, .35, .04); }],
    cross: [b => { hpos(b, -.03, -.12, -.07); turn(b, -.62, -.28, .06); arm(b, -1, -.3, .3, .4, -2.25, .05); arm(b, 1, -1.05, .15, .3, -1.5, .05); plant(b, 1, .13, .3, .1); plant(b, -1, .16, -.27, .8); },
      b => { hpos(b, .04, -.15, .16); turn(b, .42, .5, .2); arm(b, -1, -1.5, -.08, .2, -.03, 0); arm(b, 1, -.75, .22, .3, -2.2, .05); plant(b, 1, .14, .34, .1); plant(b, -1, .14, -.24, .05, .6, .085); }],
    hook: [b => { hpos(b, .05, -.15, 0); turn(b, .35, .32, .14); arm(b, 1, -.75, .95, 1.1, -1.6, 0); guard(b, -1); plant(b, 1, .15, .28, .2); plant(b, -1, .16, -.24, .5); },
      b => { hpos(b, -.02, -.13, .1); turn(b, -.72, -.62, .16); arm(b, 1, -1.5, .42, 1.45, -1.45, 0); arm(b, -1, -.5, .2, .3, -2.2, .05); plant(b, 1, .14, .3, -.7, .55, .08); plant(b, -1, .17, -.22, .8); }],
    upper: [b => { hpos(b, -.05, -.34, -.03); turn(b, -.62, -.3, .42, .1); arm(b, -1, .3, .3, .2, -1.35, .1); guard(b, 1); plant(b, 1, .15, .28, .1); plant(b, -1, .18, -.25, .7); },
      b => { hpos(b, .03, .01, .16); turn(b, .5, .42, -.16); set(b, J.head, -.32, -.35); arm(b, -1, -2.55, .02, .25, -.95, 0); arm(b, 1, .1, .35, .3, -1.7, .05); plant(b, 1, .13, .26, .1, .3, .05); plant(b, -1, .14, -.16, .1, .75, .13); },
      b => { hpos(b, .04, .02, .18); turn(b, .62, .5, -.24); set(b, J.head, -.4, -.4); arm(b, -1, -2.95, .05, .25, -.45, 0); arm(b, 1, .3, .4, .3, -1.4, .05); plant(b, 1, .13, .26, .1, .3, .05); plant(b, -1, .14, -.14, .1, .8, .14); }],
    body: [b => { hpos(b, -.05, -.2, -.05); turn(b, -.7, -.35, .2); arm(b, -1, .1, .35, .3, -1.95, .05); arm(b, 1, -1.05, .15, .3, -1.6, .05); plant(b, 1, .15, .32, .1); plant(b, -1, .18, -.28, .8); },
      b => { hpos(b, .05, -.31, .2); turn(b, .5, .42, .42); arm(b, -1, -1.42, .02, .2, -.25, 0); guard(b, 1); plant(b, 1, .15, .4, .1); plant(b, -1, .15, -.3, .1, .65, .09); }],
    elbow: [b => { hpos(b, .04, -.13, -.02); turn(b, .3, .3, .1); arm(b, 1, -.9, .8, .9, -2.3, 0); guard(b, -1); plant(b, 1, .15, .28, .2); plant(b, -1, .16, -.24, .5); },
      b => { hpos(b, -.02, -.14, .18); turn(b, -.85, -.6, .18); arm(b, 1, -1.62, .55, 1.2, -2.45, 0); arm(b, -1, -.4, .25, .3, -2.1, .05); plant(b, 1, .13, .42, -.4, .3, .04); plant(b, -1, .17, -.2, .8); }],
    knee: [b => { hpos(b, 0, -.12, -.06); turn(b, -.35, -.1, .05); both(arm, b, -1.55, .3, .4, -.75, -.2); plant(b, 1, .12, .24, .1); plant(b, -1, .16, -.3, .5, .3, .04); },
      b => { hpos(b, .06, .0, .2); turn(b, .3, .1, .22); set(b, 0, -.16, .3); both(arm, b, -.75, .15, .5, -1.75, .1); leg(b, -1, -1.72, -.05, 0, 2.1, .55); plant(b, 1, .1, .16, .4, .4, .06); }],
    kick: [b => { hpos(b, .04, -.14, 0); turn(b, -.75, -.4, .1); arm(b, 1, -1.1, .35, .3, -1.2, .05); arm(b, -1, -.3, .6, .3, -1.6, .05); plant(b, 1, .1, .2, .5); plant(b, -1, .16, -.32, .7, .4, .05); },
      b => { hpos(b, .06, -.02, .1); set(b, 0, -.12, 1.15, -.5); set(b, J.spine, .05, 0, -.12); set(b, J.chest, 0, -.45, .1); set(b, J.head, 0, -.6, .3); arm(b, 1, -.9, .5, .4, -1.8, .05); arm(b, -1, .5, .65, .2, -.45, 0); leg(b, -1, -.22, 1.32, -.2, .06, .55); plant(b, 1, .06, .06, 1.7, .25, .03); },
      b => { hpos(b, .06, -.05, .06); set(b, 0, -.05, 1.75, -.4); set(b, J.spine, .1, .1, -.08); set(b, J.chest, 0, -.3); set(b, J.head, 0, -.9, .2); arm(b, 1, -.8, .5, .4, -1.8, .05); arm(b, -1, .3, .8, .2, -.8, 0); leg(b, -1, -.5, 1.0, -.2, .75, .5); plant(b, 1, .06, .06, 2.0, .2, .03); }],
    back: [b => { hpos(b, .04, -.12, -.02); turn(b, .55, .42, .1); arm(b, -1, -1.35, -.45, .5, -2.1, .05); guard(b, 1); plant(b, 1, .15, .26, .2); plant(b, -1, .16, -.24, .4); },
      b => { hpos(b, -.02, -.12, .12); turn(b, -.45, -.5, .12, .2); arm(b, -1, -1.4, .95, .1, -.12, 0); arm(b, 1, -.4, .3, .3, -1.9, .05); plant(b, 1, .14, .32, .1); plant(b, -1, .17, -.2, 1.0, .2, .03); }],
    hammer: [b => { hpos(b, 0, .02, -.05); turn(b, 0, 0, -.32); set(b, J.chest, -.2); set(b, J.head, .1); both(arm, b, -2.95, -.02, .55, -1.15, 0); plant(b, 1, .15, .2, .1, .3, .05); plant(b, -1, .16, -.18, .3, .55, .09); },
      b => { hpos(b, 0, -.36, .1); turn(b, 0, 0, .5); set(b, 0, .3); set(b, J.chest, .2); set(b, J.head, -.4); both(arm, b, -1.0, -.12, .5, -.18, 0); plant(b, 1, .17, .36, .15); plant(b, -1, .18, -.26, .4, .6, .09); }],
  };
  // timing by place in the combo: wind-up, strike, follow-through, recovery (the last blow is the finisher)
  const TM = [[.06, .06, .05, .16], [.08, .07, .05, .2], [.1, .08, .06, .24], [.13, .09, .1, .3]];
  function blow(kind, tm, x) {
    const K3 = BLOWS[kind].map(make); if (!K3[2]) K3[2] = make(b => { b.set(K3[1]); for (const i of [1, 7]) b[i] *= 1.25; b[3] *= 1.15; b[PX + 2] += .02; });
    const kk = kind === 'kick' || kind === 'knee';
    return Object.assign({ kind, tm, W: K3[0], S: K3[1], F: K3[2], Wa: airify(K3[0], false), Sa: airify(K3[1], true, kk), Fa: airify(K3[2], true, kk) }, x);
  }
  const combo = (a, b, c, d) => [blow(a, TM[0]), blow(b, TM[1]), blow(c, TM[2]), blow(d, TM[3], { fin: true, up: true })];
  const COMBOS = [combo('jab', 'cross', 'hook', 'upper'), combo('body', 'elbow', 'knee', 'kick'), combo('jab', 'back', 'cross', 'hammer')];
  const COMBOS_BRUTE = [combo('cross', 'hook', 'body', 'hammer'), combo('back', 'elbow', 'knee', 'upper'), combo('body', 'hook', 'cross', 'hammer')];
  const FLYP = (() => { // flying superman punch (flight frame: +Y is the direction of travel)
    const f = b => { set(b, J.neck, -.5); set(b, J.head, -.42); };
    const Wb = make(b => { f(b); leg(b, 1, -.35, .05, 0, .8, .7); leg(b, -1, .05, .03, 0, .15, .72); set(b, 1, 0, -.15); set(b, J.chest, 0, -.4); arm(b, -1, .55, .25, .3, -1.9, 0); arm(b, 1, -2.7, .12, .2, -.3, .1); });
    const Sb = make(b => { f(b); leg(b, 1, .05, .03, 0, .1, .75); leg(b, -1, -.05, .03, 0, .3, .72); set(b, 1, .02, .15); set(b, J.chest, 0, .42); arm(b, -1, -3.08, .0, .2, -.02, 0); arm(b, 1, .2, .15, .2, -.55, .1); });
    return { kind: 'flyp', tm: [.08, .07, .1, .2], fin: true, W: Wb, S: Sb, F: Sb };
  })();
  // weapon combo (great axe, both hands on the haft): cleave → backhand → rising cut → overhead chop
  const AXES = {
    cleave: [b => { hpos(b, -.05, -.14, -.05); turn(b, -.7, -.55, .06); arm(b, -1, -1.35, 1.2, .3, -.75, 0); arm(b, 1, -1.35, -.35, .4, -.8, 0); plant(b, 1, .18, .26, .2); plant(b, -1, .22, -.3, .8); },
      b => { hpos(b, .06, -.2, .14); turn(b, .4, .55, .24); arm(b, -1, -1.4, -.2, .2, -.15, 0); arm(b, 1, -1.0, .25, .5, -1.2, 0); plant(b, 1, .18, .42, .2); plant(b, -1, .2, -.28, .2, .5, .07); },
      b => { hpos(b, .07, -.19, .12); turn(b, .7, .75, .22); arm(b, -1, -1.25, -.45, .2, -.3, 0); arm(b, 1, -.6, .4, .5, -1.3, 0); plant(b, 1, .18, .42, .2); plant(b, -1, .2, -.26, .1, .6, .08); }],
    back: [b => { hpos(b, .06, -.16, 0); turn(b, .75, .72, .18); arm(b, -1, -1.25, -.5, .3, -.7, 0); arm(b, 1, -.6, .4, .5, -1.4, 0); plant(b, 1, .18, .34, .2); plant(b, -1, .2, -.26, .2, .4, .05); },
      b => { hpos(b, -.05, -.18, .1); turn(b, -.5, -.45, .16); arm(b, -1, -1.42, .75, .2, -.12, 0); arm(b, 1, -1.2, -.2, .4, -.9, 0); plant(b, 1, .18, .3, .1); plant(b, -1, .24, -.26, .9); },
      b => { hpos(b, -.06, -.17, .08); turn(b, -.75, -.65, .12); arm(b, -1, -1.35, 1.15, .2, -.3, 0); arm(b, 1, -1.2, -.3, .4, -1.0, 0); plant(b, 1, .18, .3, .1); plant(b, -1, .24, -.26, .9); }],
    rise: [b => { hpos(b, -.06, -.34, -.04); turn(b, -.75, -.5, .4); arm(b, -1, .15, .7, .2, -.35, 0); arm(b, 1, -.55, -.1, .4, -.6, 0); plant(b, 1, .18, .3, .2); plant(b, -1, .24, -.28, .9); },
      b => { hpos(b, .05, -.02, .1); turn(b, .35, .3, -.08); arm(b, -1, -2.3, .1, .3, -.25, 0); arm(b, 1, -2.0, .2, .4, -.8, 0); plant(b, 1, .17, .32, .2); plant(b, -1, .2, -.24, .3, .6, .08); },
      b => { hpos(b, .06, 0, .1); turn(b, .55, .4, -.2); arm(b, -1, -2.85, .1, .3, -.4, 0); arm(b, 1, -2.4, .2, .4, -.9, 0); plant(b, 1, .17, .32, .2); plant(b, -1, .2, -.24, .3, .6, .08); }],
    chop: [b => { hpos(b, 0, .02, -.06); set(b, J.spine, -.3); set(b, J.chest, -.2); set(b, J.head, .15); arm(b, -1, -2.95, .1, .4, -1.2, -.2); arm(b, 1, -2.8, .1, .5, -1.3, 0); plant(b, 1, .18, .22, .2, .3, .05); plant(b, -1, .2, -.2, .4, .55, .09); },
      b => { hpos(b, 0, -.42, .12); set(b, 0, .32); set(b, J.spine, .5); set(b, J.chest, .2); set(b, J.head, -.5); arm(b, -1, -1.05, -.05, .4, -.15, .1); arm(b, 1, -.95, .0, .5, -.35, 0); plant(b, 1, .2, .42, .2); plant(b, -1, .22, -.28, .4, .6, .09); }],
  };
  const axe = (kind, tm, fin) => { const K3 = AXES[kind].map(make); if (!K3[2]) K3[2] = K3[1]; return { kind, tm, fin, W: K3[0], S: K3[1], F: K3[2], Wa: airify(K3[0], false), Sa: airify(K3[1], true), Fa: airify(K3[2], true) }; };
  const AXE = [axe('cleave', [.12, .1, .05, .2]), axe('back', [.1, .1, .05, .2]), axe('rise', [.12, .1, .05, .22]), axe('chop', [.2, .1, .12, .3], true)];
  // casting poses: [wind-up, release], braced on the ground, trailing legs in the air
  const wide = (b, z, x) => { plant(b, 1, x || .2, z == null ? .12 : z, .3); plant(b, -1, x || .2, -(z == null ? .12 : z), .5); };
  const CAST = {
    thrust: [b => { hpos(b, -.03, -.14, -.08); turn(b, -.6, -.45, -.02); arm(b, -1, .45, .35, .6, -1.9, -.4); arm(b, 1, -1.15, .1, .4, -.6, -.5); wide(b, .26, .16); },
      b => { hpos(b, .03, -.2, .15); turn(b, .25, .42, .18); arm(b, -1, -1.5, .0, .2, -.05, -1.1); arm(b, 1, .35, .4, .4, -1.0, .1); plant(b, 1, .17, .42, .2); plant(b, -1, .18, -.34, .4, .4, .05); }],
    over: [b => { hpos(b, 0, -.02, -.06); set(b, J.spine, -.28); set(b, J.chest, -.16); set(b, J.head, .14); both(arm, b, -2.95, .2, 1.0, -.7, 0); wide(b, .18, .19); },
      b => { hpos(b, 0, -.3, .08); set(b, 0, .2); set(b, J.spine, .42); set(b, J.chest, .18); set(b, J.head, -.35); both(arm, b, -1.0, .15, 1.0, -.15, 0); plant(b, 1, .2, .34, .2); plant(b, -1, .2, -.24, .4, .5, .07); }],
    raise: [b => { hpos(b, 0, -.24, 0); set(b, 0, .1); set(b, J.spine, .28); set(b, J.head, .05); both(arm, b, -.3, .2, .6, -1.6, 0); wide(b, .06, .22); },
      b => { hpos(b, 0, .0, 0); set(b, J.spine, -.18); set(b, J.chest, -.08); set(b, J.head, -.32); both(arm, b, -2.7, .5, .2, -.25, -.3); wide(b, .08, .2); }],
    spread: [b => { hpos(b, 0, -.24, 0); set(b, 0, .12); set(b, J.spine, .4); set(b, J.head, .15); both(arm, b, -1.0, -.12, .9, -1.9, .3); wide(b, .06, .2); },
      b => { hpos(b, 0, -.08, 0); set(b, J.spine, -.22); set(b, J.chest, -.2); set(b, J.head, -.3); both(arm, b, -.35, 1.3, .1, -.35, -.2); wide(b, .1, .27); }],
    hurl: [b => { hpos(b, -.05, -.12, -.1); turn(b, -.6, -.6, -.05); arm(b, -1, -2.4, .7, .2, -1.4, 0); arm(b, 1, -1.25, .2, .3, -.3, 0); plant(b, 1, .16, .3, .1, -.2, .03); plant(b, -1, .18, -.3, .8); },
      b => { hpos(b, .04, -.22, .17); turn(b, .45, .5, .36); arm(b, -1, -1.35, -.12, .2, -.1, 0); arm(b, 1, .5, .4, .3, -.7, .1); plant(b, 1, .17, .42, .1); plant(b, -1, .16, -.32, .2, .65, .1); }],
    spin: [b => { hpos(b, 0, -.18, 0); set(b, 0, .08); set(b, J.spine, .14); set(b, J.head, -.1); arm(b, -1, -1.45, 1.1, .2, -.1, 0); arm(b, 1, -1.2, -.35, .4, -.7, 0); wide(b, .16, .24); }],
  };
  const CASTA = {};
  for (const k in CAST) { CAST[k] = CAST[k].map(make); if (!CAST[k][1]) CAST[k][1] = CAST[k][0]; CASTA[k] = [airify(CAST[k][0], false), airify(CAST[k][1], true)]; }
  // play a casting pose; fn runs at the release frame, the pose is then held for `hold` seconds
  function cast(kind, fn, o = {}) {
    const H = hero, k = 1 / H.P.rate, c = (H.mode === 'ground' ? CAST : CASTA)[kind];
    const a = newAct('cast', [snapF(), c[0], c[1], c[1], GUARD], [(o.wind || .14) * k, .08 * k, o.hold || .16, .22], [0, 1, 2, 0], M_UP, 2);
    a.yaw = o.free ? null : Math.atan2(camF.x, camF.z); a.track = !!o.track; a.onImpact = fn; H.act = a; H.queue = 0;
    return a;
  }

  /* ---- lifting, carrying, throwing ---- */
  const CARRY_B = make(b => { hpos(b, 0, -.05, 0); set(b, J.spine, -.05); set(b, J.chest, -.06); set(b, J.head, -.1); both(arm, b, -2.75, .4, 1.2, -.7, -.3); wide(b, .06, .2); });
  const CLEAN_B = make(b => { hpos(b, 0, -.3, -.02); set(b, 0, -.06); set(b, J.spine, -.08); set(b, J.chest, -.08); set(b, J.head, -.25); both(arm, b, -1.5, .4, .8, -1.95, -.6); wide(b, .1, .23); });
  const TW_B = make(b => { hpos(b, 0, -.14, -.12); set(b, 0, -.12); set(b, J.spine, -.3); set(b, J.chest, -.18); set(b, J.head, .2); both(arm, b, -3.0, .35, 1.2, -1.2, -.4); plant(b, 1, .18, .26, .2, -.15, .02); plant(b, -1, .2, -.3, .5); });
  const TR_B = make(b => { hpos(b, 0, -.24, .18); set(b, 0, .2); set(b, J.spine, .4); set(b, J.chest, .2); set(b, J.head, -.4); both(arm, b, -1.45, .22, .8, -.1, .1); plant(b, 1, .19, .44, .2); plant(b, -1, .19, -.32, .4, .65, .1); });
  const TF_B = make(b => { hpos(b, 0, -.22, .16); set(b, 0, .15); set(b, J.spine, .34); set(b, J.chest, .1); set(b, J.head, -.25); both(arm, b, -.7, .25, .6, -.3, .1); plant(b, 1, .19, .44, .2); plant(b, -1, .19, -.32, .4, .5, .07); });
  // people are carried in the right hand (props.js holds them at rig.handR); C = carrying side
  const PC = -1;
  const CARRY_P = make(b => { set(b, J.spine, .02); set(b, J.chest, 0, -PC * .08); arm(b, PC, -1.15, .3, .5, -1.1, .2); arm(b, -PC, .05, .16, .3, -.35, .1); wide(b, .06, .16); });
  const TW_P = make(b => { hpos(b, -.03, -.1, -.08); turn(b, -.45, -.45, -.04); arm(b, PC, .3, .8, .2, -.75, .3); arm(b, -PC, -1.0, .25, .5, -.7, .1); plant(b, 1, .15, .3, .1, -.2, .03); plant(b, -1, .17, -.28, .7); });
  const TR_P = make(b => { hpos(b, .03, -.16, .15); turn(b, .35, .4, .26); arm(b, PC, -1.65, -.05, .2, -.1, 0); arm(b, -PC, .35, .3, .3, -.6, .1); plant(b, 1, .16, .4, .1); plant(b, -1, .15, -.3, .2, .6, .09); });
  const TF_P = make(b => { hpos(b, .03, -.14, .14); turn(b, .45, .4, .22); arm(b, PC, -1.0, -.25, .3, -.3, .1); arm(b, -PC, .25, .25, .3, -.5, .1); plant(b, 1, .16, .4, .1); plant(b, -1, .15, -.3, .2, .5, .07); });
  const REACH_B = make(b => { hpos(b, 0, -.44, -.12); set(b, 0, .38); set(b, J.spine, .42); set(b, J.chest, .12); set(b, J.head, -.5); both(arm, b, -1.25, .28, .5, -.2, .1); wide(b, .1, .25); });
  const REACH_P = make(b => { hpos(b, 0, -.16, .06); set(b, 0, .12); set(b, J.spine, .24); set(b, J.head, -.2); arm(b, PC, -1.25, .12, .4, -.25, 0); arm(b, -PC, .2, .25, .3, -.5, .1); wide(b, .2, .16); });
  const STRAIN = make(b => { hpos(b, 0, -.1, 0); set(b, 0, -.02); set(b, J.spine, .1); set(b, J.chest, .08); set(b, J.neck, .1); set(b, J.head, .12); both(arm, b, .12, .12, .1, -.5, .1); both(leg, b, -.32, .03, 0, .6, -.28); });
  const GUARD_A = airify(GUARD, false);
  const THROWA = { TW_B: airify(TW_B, false), TR_B: airify(TR_B, true), TF_B: airify(TF_B, true), TW_P: airify(TW_P, false), TR_P: airify(TR_P, true), TF_P: airify(TF_P, true) };
  const STOMP_UP = make(b => { hpos(b, .07, -.02, -.02); set(b, 0, -.08, 0, -.06); set(b, J.spine, -.1); set(b, J.head, .1); both(arm, b, -.6, .85, .3, -.95, .1); plant(b, 1, .08, 0, .2); leg(b, -1, -1.65, .12, 0, 1.75, .15); });
  const STOMP_DN = make(b => { hpos(b, -.03, -.36, .04); set(b, 0, .2); set(b, J.spine, .36); set(b, J.chest, .1); set(b, J.head, -.35); both(arm, b, .25, .6, .3, -.45, .1); plant(b, 1, .22, -.1, .4); plant(b, -1, .2, .24, .3); });
  /* ---- whole-body states ---- */
  const FALLP = make(b => { set(b, 0, .06); set(b, J.spine, -.12); set(b, J.head, -.12); arm(b, 1, -1.0, 1.15, .3, -.7, 0); arm(b, -1, -1.35, .9, .3, -.6, 0); leg(b, 1, -.65, .12, 0, 1.05, .35); leg(b, -1, .1, .12, 0, .55, .4); });
  const BRAKE = make(b => { set(b, 0, -.12); set(b, J.spine, -.2); set(b, J.chest, -.1); set(b, J.head, .25); arm(b, 1, -1.05, .85, .2, -.4, -.9); arm(b, -1, -.8, 1.0, .2, -.35, -.9); leg(b, 1, -.95, .1, 0, .75, .1); leg(b, -1, -.45, .1, 0, .5, .2); });
  const LAUNCH = make(b => { set(b, J.spine, -.12); set(b, J.chest, 0, .2); set(b, J.head, -.4, -.1); arm(b, -1, -2.95, .05, .3, -.05, 0); arm(b, 1, .35, .25, .2, -.45, .2); leg(b, 1, -.45, .05, 0, .95, .6); leg(b, -1, .05, .03, 0, .05, .7); });
  const LEAPU = make(b => { set(b, 0, .12); set(b, J.spine, .05); set(b, J.head, -.35); arm(b, -1, .55, .55, .2, -.55, 0); arm(b, 1, -1.9, .45, .3, -.6, 0); leg(b, 1, -1.25, .12, 0, 1.5, .4); leg(b, -1, .25, .08, 0, .35, .75); });
  const LEAPD = make(b => { set(b, 0, .1); set(b, J.spine, -.28); set(b, J.chest, -.15); set(b, J.head, .1); arm(b, -1, -2.7, .2, .4, -1.0, -.2); arm(b, 1, -2.45, .1, .5, -1.1, 0); leg(b, 1, -.75, .18, 0, 1.0, .2); leg(b, -1, -.3, .18, 0, 1.15, .4); });
  const DASH = make(b => { set(b, J.spine, -.05); set(b, J.neck, -.5); set(b, J.head, -.45); arm(b, -1, -3.08, .05, .3, -.02, 0); arm(b, 1, -2.85, .12, .3, -.35, 0); leg(b, 1, 0, .02, 0, .15, .75); leg(b, -1, 0, .02, 0, .05, .75); });
  const SLAMP = make(b => { set(b, J.spine, -.2); set(b, J.chest, -.1); set(b, J.head, .25); both(arm, b, -2.95, .02, .7, -.75, .1); leg(b, 1, -1.35, .12, 0, 1.8, .45); leg(b, -1, -.75, .12, 0, 1.75, .6); });
  // three-point landing: knee, fist and foot on the ground
  const HERO = make(b => { hpos(b, 0, -.5, -.04); set(b, 0, .42, .12); set(b, J.spine, .5); set(b, J.chest, .22, .12); set(b, J.neck, -.3); set(b, J.head, -.55, -.1); arm(b, -1, -1.0, .1, .2, -.06, 0); arm(b, 1, .75, .75, .1, -.25, .2); plant(b, 1, .2, .34, .25); leg(b, -1, -.42, .16, -.1, 1.75, .9); });
  const CROUCH = make(b => { hpos(b, 0, -.24, -.03); set(b, 0, .1); both(leg, b, -.85, .04, 0, 1.45, -.7); set(b, J.spine, .26); set(b, J.head, -.28); arm(b, 1, -.2, .35, 0, -.35, 0); arm(b, -1, .1, .35, 0, -.35, 0); });
  /* ---- contact with the world ---- */
  const SKID = make(b => { hpos(b, -.04, -.3, -.12); set(b, 0, -.12, -.75); set(b, J.spine, .2, .1); set(b, J.chest, .05, .15); set(b, J.neck, 0, .2); set(b, J.head, -.05, .3); arm(b, 1, -1.0, .75, .2, -.5, -.2); arm(b, -1, .65, .85, .1, -.5, 0); plant(b, 1, .12, .46, .75, -.12, .01); plant(b, -1, .14, -.26, 1.2); });
  const STAGGER = make(b => { hpos(b, 0, -.2, .1); set(b, 0, .3, .2); set(b, J.spine, .3, 0, .1); set(b, J.head, -.4); arm(b, 1, -1.3, .9, .2, -.5, 0); arm(b, -1, .5, 1.2, .2, -.4, 0); plant(b, 1, .2, .38, .3); plant(b, -1, .2, -.24, .4, .45, .06); });
  const WALLP = make(b => { hpos(b, 0, -.16, .02); set(b, 0, .24); set(b, J.spine, .14); set(b, J.head, -.05); both(arm, b, -1.55, .12, .1, -.55, -.95); plant(b, 1, .15, .12, .1); plant(b, -1, .17, -.46, .2, .5, .08); });
  const WALLA = make(b => { set(b, 0, -.15); set(b, J.spine, .12); set(b, J.head, -.1); both(arm, b, -1.4, .25, .1, -.7, -.9); leg(b, 1, -1.5, .12, 0, 1.35, -.35); leg(b, -1, -.95, .12, 0, 1.25, -.1); });
  const BRACE = make(b => { set(b, J.spine, .12); set(b, J.chest, .1); set(b, J.neck, -.1); set(b, J.head, .15); arm(b, 1, -2.35, -.1, .7, -1.35, 0); arm(b, -1, -2.55, -.1, .7, -1.35, 0); leg(b, 1, -.55, .05, 0, 1.0, .7); leg(b, -1, -.15, .05, 0, .5, .7); });
  const TUCK = make(b => { set(b, J.spine, .1); set(b, J.neck, -.3); set(b, J.head, -.2); both(arm, b, -.75, -.05, .9, -1.9, 0); leg(b, 1, -.3, .02, 0, .6, .7); leg(b, -1, -.1, .02, 0, .35, .7); });
  const SIDEHOP = make(b => { hpos(b, 0, -.24, 0); set(b, 0, .15); set(b, J.spine, .2); set(b, J.head, -.25); both(arm, b, -.7, .3, .4, -1.7, .1); plant(b, 1, .3, .04, .3); plant(b, -1, .3, -.04, .3); });
  /* ---- reactions ---- */
  const HVB = make(b => { hpos(b, 0, -.14, -.16); set(b, 0, -.22, .2); set(b, J.spine, -.26, .1); set(b, J.chest, -.22, .15); set(b, J.head, -.3); arm(b, 1, -1.2, .7, .2, -.55, 0); arm(b, -1, -.95, .85, .2, -.7, 0); plant(b, 1, .16, .3, .1, -.3, .05); plant(b, -1, .19, -.38, .6); });
  const HVF = make(b => { hpos(b, 0, -.24, .16); set(b, 0, .35, -.1); set(b, J.spine, .42); set(b, J.chest, .15, -.12); set(b, J.head, .1); arm(b, 1, .45, .7, .2, -.5, 0); arm(b, -1, -.9, .55, .2, -.7, 0); plant(b, 1, .18, .42, .2); plant(b, -1, .18, -.28, .4, .6, .09); });
  const HVBA = airify(HVB, false), HVFA = airify(HVF, true); HVBA[0] = -.75; HVFA[0] = .8; leg(HVBA, 1, -.95, .15, 0, .6, .3); leg(HVBA, -1, -.6, .15, 0, .9, .3);
  const DAZE = make(b => { hpos(b, 0, -.16, 0); set(b, 0, .12, -.1); set(b, J.spine, .22); set(b, J.head, .15, .1, .1); arm(b, 1, -.3, .3, .3, -.7, 0); arm(b, -1, -1.0, .1, .7, -2.0, .2); wide(b, .16, .2); });
  const WIN1 = make(b => { hpos(b, 0, -.2, 0); turn(b, -.2, -.15, .22); arm(b, -1, -.5, .25, .3, -2.1, 0); arm(b, 1, .1, .4, .3, -1.2, .1); wide(b, .1, .2); });
  const WIN2 = make(b => { hpos(b, .03, -.01, 0); turn(b, .1, .12, -.14); set(b, J.head, -.3); arm(b, -1, -2.95, .1, .2, -.06, 0); arm(b, 1, .2, .6, 1.2, -1.95, .25); wide(b, .07, .2); });
  const WIN3 = make(b => { b.set(WIN2); arm(b, -1, -2.6, .2, .2, -.75, 0); });
  /* ---- things to do while waiting ---- */
  const LOOKL = make(b => { set(b, J.spine, .03, .08); set(b, J.chest, 0, .22); set(b, J.neck, -.05, .3); set(b, J.head, -.08, .55); both(arm, b, .03, .15, .3, -.3, .1); });
  const LOOKR = make(b => { set(b, J.spine, .03, -.08); set(b, J.chest, 0, -.25); set(b, J.neck, 0, -.32); set(b, J.head, .02, -.6); both(arm, b, .03, .15, .3, -.3, .1); });
  const LOOKU = make(b => { set(b, J.spine, -.06); set(b, J.chest, -.08); set(b, J.neck, -.2); set(b, J.head, -.35, .2); both(arm, b, .05, .15, .3, -.3, .1); });
  const KNUCK = make(b => { set(b, J.spine, .06); set(b, J.neck, .1); set(b, J.head, .12, .12); both(arm, b, -.62, .02, .72, -1.75, .1); });
  const KNUCK2 = make(b => { b.set(KNUCK); both(arm, b, -.72, .1, .85, -1.62, -.2); set(b, J.head, .02, -.1, -.12); });
  const ROLL1 = make(b => { set(b, J.neck, .05, 0, .22); set(b, J.head, .05, .1, .3); arm(b, 1, -.15, .35, .3, -.4, .1); arm(b, -1, .15, .2, .3, -.3, .1); });
  const ROLL2 = make(b => { set(b, J.neck, 0, 0, -.22); set(b, J.head, .1, -.1, -.3); arm(b, 1, .15, .2, .3, -.3, .1); arm(b, -1, -.15, .35, .3, -.4, .1); });
  const FISTS = make(b => { set(b, J.spine, -.05); set(b, J.chest, -.08); set(b, J.head, -.05); both(arm, b, .3, .72, 1.2, -1.75, .2); });
  const SHOULDER = make(b => { set(b, J.spine, -.03); set(b, J.chest, 0, .12); set(b, J.head, -.05, -.05); arm(b, -1, -.55, .25, .2, -2.3, .3); arm(b, 1, .2, .55, 1.1, -1.6, .2); });
  const GEST = [ // [poses, seconds each]
    [[LOOKL, LOOKL, LOOKR, LOOKR], .8], [[LOOKU, LOOKU], 1], [[KNUCK, KNUCK2, KNUCK, KNUCK2], .42], [[ROLL1, ROLL2, ROLL1], .6], [[FISTS, FISTS, FISTS], 1.1],
  ], GEST_AXE = [GEST[0], GEST[1], GEST[3], [[SHOULDER, SHOULDER, SHOULDER], 1.3]], GEST_AIR = [GEST[0], GEST[3], GEST[4]];
  // menu showcase stances
  const ST_HIPS = make(b => { set(b, J.spine, -.04); set(b, J.chest, -.06); set(b, J.head, -.06); both(arm, b, .22, .62, 1.25, -1.95, .25); leg(b, 1, -.04, .11, -.12, .04, .02); leg(b, -1, .03, .13, -.15, .03, 0); });
  const ST_BRUTE = make(b => { set(b, J.spine, .12); set(b, J.chest, .1); set(b, J.head, -.12); both(arm, b, -.08, .38, .5, -.55, .25); both(leg, b, -.05, .17, -.2, .12, -.05); hpos(b, 0, -.05, 0); });
  const ST_FLOAT = make(b => { set(b, J.spine, .02); set(b, J.head, -.03); arm(b, 1, -1.0, .35, -.4, -1.1, -.3); arm(b, -1, .1, .25, .3, -.35, .1); leg(b, 1, .12, .04, 0, .55, .5); leg(b, -1, -.04, .04, 0, .2, .45); hpos(b, 0, .32, 0); });
  const ST_READY = make(b => { set(b, J.hips, 0, .3); set(b, J.spine, .15); set(b, J.chest, 0, -.2); set(b, J.head, 0, -.2); guard(b, 1); guard(b, -1); leg(b, 1, -.35, .12, 0, .45, -.1); leg(b, -1, .25, .12, -.1, .3, .1); hpos(b, 0, -.1, 0); });

  /* ---- procedural poses (written into scratch buffers every frame) ---- */
  const HOV = buf(), FLY = buf(), IDL = buf(), GAIT = buf(), AIRB = buf(), GND = buf(), BASE = buf(), KOF = buf(), X = buf(), X2 = buf(), F = buf(), SN = [buf(), buf(), buf(), buf()], KOB = buf();
  let snI = 0;
  const snapF = () => { const b = SN[snI = (snI + 1) % 4]; b.set(F); return b; };   // the pose on screen, as the first key of an action
  function hoverPose(b, t, P, vy) {
    b.fill(0);
    const br = Math.sin(t * 1.7), s1 = Math.sin(t * 1.1), s2 = Math.sin(t * .73 + 1), s3 = Math.sin(t * .47), bru = P.brute ? 1 : 0;
    const dn = clamp(-vy / 24, 0, 1), upv = clamp(vy / 24, 0, 1);
    set(b, 0, .05 + s2 * .02 - dn * .1, s3 * .05, s1 * .03); hpos(b, s3 * .02, 0, 0);
    set(b, J.spine, .02 + br * .015 - upv * .1 + dn * .08, 0, -s1 * .03); set(b, J.chest, -.05 + br * .03 - upv * .06, s1 * .04); set(b, J.neck, -.03); set(b, J.head, dn * .2 - upv * .15, s3 * .06);
    const az = .3 + bru * .14 + dn * .5 + br * .03 - upv * .1;
    arm(b, 1, -.06 + s1 * .06 - dn * .35 + upv * .3, az + .04, .3, -.55 - s2 * .08 - dn * .15 + upv * .3, .1);
    arm(b, -1, .08 - s1 * .06 - dn * .25 + upv * .3, az, .3, -.42 + s2 * .08 - dn * .25 + upv * .2, .1);
    leg(b, 1, -.42 + s2 * .07 - upv * .3 + dn * .15, .06, .05, .85 + s2 * .09 + upv * .35 - dn * .35, .5 - dn * .35);
    leg(b, -1, -.02 - s2 * .05 + upv * .12 - dn * .15, .05, .05, .22 - s1 * .06 + upv * .1 + dn * .15, .42 - dn * .3);
  }
  function flightPose(b, t, bk, sp, P, bank) {
    b.fill(0);
    const j = sstep(150, 340, sp) * .035, n1 = Math.sin(t * 37) * j, n2 = Math.sin(t * 29 + 2) * j, sw = Math.sin(t * 1.3) * .03 * (1 - bk), two = bk * (P.brute ? 1 : 0);
    // looking ahead, back arched, the free leg slightly bent; banking opens the inner arm and bends the body into the turn
    const bl = Math.max(0, bank), br = Math.max(0, -bank), bend = clamp(bank, -1, 1) * .16;
    set(b, J.spine, -.1, 0, bend); set(b, J.chest, -.08, 0, bend); set(b, J.neck, -.5); set(b, J.head, -.42, 0, 0);
    arm(b, -1, lerp(.12, -3.04, bk) + n1, lerp(.2, .04, bk) + br * .55 * (1 - bk), .2, lerp(-.22, -.04, bk), lerp(.2, 0, bk));
    arm(b, 1, lerp(lerp(.12, .2, bk), -2.98, two) + n2, lerp(.2, .13, bk) + bl * .55 * (1 - two), .2, lerp(-.22, -.3 + two * .22, bk), .2);
    leg(b, 1, -.12 * (1 - bk) + sw + n2, .035 + bl * .12, 0, .5 - bk * .3 + sw, .7);
    leg(b, -1, .02 - sw + n1, .03 + br * .12, 0, .1 - sw, .72);
  }
  function idlePose(b, t, P) {
    b.fill(0);
    const br = Math.sin(t * 1.5), sh = Math.sin(t * .42), bru = P.brute ? 1 : 0;
    // weight shifts slowly from one leg to the other
    hpos(b, sh * .035, -.02 + br * .004 - bru * .05, 0);
    set(b, 0, .02, -.1, -sh * .035); set(b, J.spine, .02 + br * .012 + bru * .1, .03, sh * .03); set(b, J.chest, -.03 + br * .025 + bru * .05, .07); set(b, J.head, -.02 - bru * .12 + Math.sin(t * .7) * .015, Math.sin(t * .31) * .08);
    arm(b, 1, -.05 + br * .012, .14 + bru * .24, .3, -.34 - bru * .25, .1); arm(b, -1, .04 + br * .012, .14 + bru * .24, .3, -.28 - bru * .3, .1);
    plant(b, 1, .13 + bru * .07, .06, .25); plant(b, -1, .14 + bru * .07, -.05, .35);
  }
  const gaitPose = (b, ph, r, spk, P, L) => AK.gait(b, ph, r, spk, L, R.D, P.brute ? 1 : 0, true);

  /* =================== actions (punches, throws, grabs, stomp) =================== */
  const EASE = AK.EASE;
  function newAct(kind, keys, dur, ease, mask, impIdx) {
    let tot = 0, imp = 1e9;
    for (let i = 0; i < dur.length; i++) { if (i === impIdx) imp = tot; tot += dur[i]; }
    if (impIdx === dur.length) imp = tot;
    return { kind, t: 0, keys, dur, ease, mask, imp, total: tot, fired: false, strike: impIdx - 1, legs: true };
  }
  // the key before the impact is the strike: hips and legs go first, then the chest, the arms whip through last
  function evalAct(a, out) {
    let t = a.t, i = 0;
    while (i < a.dur.length && t > a.dur[i]) { t -= a.dur[i]; i++; }
    if (i >= a.dur.length) { out.set(a.keys[a.keys.length - 1]); return; }
    const k = clamp(t / a.dur[i], 0, 1), p = a.keys[i], q = a.keys[i + 1];
    if (i !== a.strike) { mix(out, p, q, EASE[a.ease[i]](k)); return; }
    const kl = EASE[3](Math.min(1, k * 1.2)), kc = EASE[0](Math.min(1, k * 1.1)), ka = k * (.4 + .6 * k);
    for (let c = 0; c < NC; c++) { const w = c < 6 || c >= 33 ? kl : c < 15 ? kc : ka; out[c] = p[c] + (q[c] - p[c]) * w; }
  }
  function tickAct(dt, play) {
    const H = hero, a = H.act; if (!a) return;
    a.t += dt;
    if (a.lunge && !a.fired) { // home in on the target during anticipation and strike
      H.vel.copy(_aim).multiplyScalar(a.lunge);
      if (H.mode === 'ground') H.vel.y = Math.min(H.vel.y, 0);
    }
    if (!a.fired && a.t >= a.imp) { a.fired = true; if (play && a.onImpact) a.onImpact(a); }
    if (a.kind === 'punch' && a.fired && H.queue > 0 && a.t >= a.imp + a.dur[2] * .6) { H.queue--; H.act = null; if (play) doPunch(); else demoPunch(true); return; }
    if (a.t >= a.total) H.act = null;
  }

  function findTarget(maxD) {
    const p = hero.pos; let best = null, bs = -1e9;
    const L3 = lists();
    for (let li = 0; li < 4; li++) for (const o of L3[li]) {
      if (o.state === 'held' || !o.pos) continue;
      const dx = o.pos.x - p.x, dy = o.pos.y - p.y, dz = o.pos.z - p.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      if (d > maxD + (o.r || 1)) continue;
      const dot = (dx * camF.x + dy * camF.y + dz * camF.z) / d;
      if (dot < .55) continue;
      const sc = dot * 2 - d / maxD + (o.type === 'car' ? .3 : 0);
      if (sc > bs) { bs = sc; best = o; }
    }
    if (best) { _tg.copy(best.pos); return best.r || 1; }
    _v.copy(p).addScaledVector(camF, 3.5);
    const c = W.nearestCell ? W.nearestCell(_v, 6) : -1;
    if (c >= 0) {
      _tg.set(W.wx(W.cX[c]), W.wy ? W.wy(W.cY[c]) : (W.cY[c] + .5) * CH, W.wx(W.cZ[c]));
      const dx = _tg.x - p.x, dy = _tg.y - p.y, dz = _tg.z - p.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      const under = hero.mode === 'ground' && _tg.y < hero.pos.y + R.footY; // never the roof we stand on
      if (!under && (dx * camF.x + dy * camF.y + dz * camF.z) / d > .3) return 2.5;
    }
    return -1;
  }

  function doPunch() {
    const H = hero, P = H.P;
    const flying = H.mode !== 'ground' && H.vel.length() > 40 && !H.held;
    H.combo = H.comboT > 0 && !flying ? (H.combo + 1) % 4 : 0;
    H.comboT = 1;
    const armed = H.D.weapon && H.armed !== false;
    if (H.combo === 0) H.combos++;
    const set4 = P.brute ? COMBOS_BRUTE : COMBOS, def = armed ? AXE[H.combo] : flying ? FLYP : set4[H.combos % set4.length][H.combo], k = 1 / P.rate;
    const tm = def.tm.map(x => x * k), g = H.mode === 'ground' || !def.Wa;
    const a = newAct('punch', [snapF(), g ? def.W : def.Wa, g ? def.S : def.Sa, g ? def.F : def.Fa, g ? GUARD : GUARD_A], tm, [3, 1, 3, 0], M_UP, 2);
    a.fin = !!def.fin; a.up = !!def.up; a.fly = flying && !armed; a.axe = armed; a.onImpact = punchImpact;
    a.leap = !g && H.mode !== 'ground';
    if (flying && !armed) { a.keys[4] = FLY; _aim.copy(H.vel).normalize(); H.vel.addScaledVector(_aim, 25); }
    else {
      const r = findTarget(H.mode === 'ground' ? 9 : 12);
      const reach = 1.2 * R.sc;
      if (r >= 0) {
        _aim.copy(_tg).sub(H.pos);
        if (H.mode === 'ground' && Math.abs(_aim.y) < 3) _aim.y = 0;
        const d = _aim.length(); _aim.multiplyScalar(1 / (d || 1));
        const gap = d - r - reach;
        if (gap > .4) a.lunge = Math.min(75, gap / (tm[0] + tm[1]));
      } else {
        _aim.copy(camF);
        if (H.mode === 'ground') { _aim.y = Math.max(_aim.y, -.2); _aim.normalize(); H.vel.addScaledVector(_aim, 3); }
      }
    }
    a.yaw = Math.atan2(_aim.x, _aim.z);
    H.act = a;
    if (H.combo === 2 || def.fin) au.whoosh();
  }
  function demoPunch(cont) { // menu shadow-boxing (no physics)
    const H = hero, P = H.P || { rate: 1 };
    H.combo = cont ? (H.combo + 1) % 4 : 0;
    if (!cont) H.combos++;
    const set4 = P.brute ? COMBOS_BRUTE : COMBOS, def = (H.D.weapon ? AXE : set4[H.combos % set4.length])[H.combo], k = 1.15 / P.rate, fl = P.stance === ST_FLOAT;
    const a = newAct('punch', [snapF(), fl ? def.Wa : def.W, fl ? def.Sa : def.S, fl ? def.Fa : def.F, fl ? GUARD_A : GUARD], def.tm.map(x => x * k), [3, 1, 3, 0], M_UP, 2);
    a.demo = true; H.act = a; H.queue = H.combo < 3 ? 1 : 0;
  }
  function punchImpact(a) {
    const H = hero, P = H.P, d = _aim, fin = a.fin, S = SB.settings;
    _hp.copy(H.pos).addScaledVector(d, (1.05 + (fin ? .35 : 0)) * R.sc); _hp.y += .25 * R.sc;
    const rage = (H.D.special === 'rage' ? 1 + Math.min(H.combo, 4) * .1 : 1) * (H.buff || 1) * (a.axe ? 1.3 : 1);
    if (a.axe) _hp.addScaledVector(d, .9 * R.sc);
    const rad = (.85 + P.punch * .11) * (fin ? 1.45 : 1) * (P.brute ? 1.15 : 1) * rage * (a.fly ? 1.4 : 1);
    if (H.mode === 'ground' && H.supH > .5) _hp.y = Math.max(_hp.y, H.supH + rad + .05); // keep the roof under our feet
    W.setCrunchBudget(0);
    const n = W.destroySphere(_hp, rad, d, 45 + P.punch * 7);
    let hit = n > 0;
    const vP = (22 + P.punch * 6) * (fin ? 1.6 : 1) * rage;
    const L3 = lists();
    for (let li = 0; li < 4; li++) for (const o of L3[li]) {
      if (o.state === 'held' || !o.pos) continue;
      if (o.pos.distanceTo(_hp) - (o.r || 1) > rad + .8) continue;
      hit = true;
      const m = clamp(2 / Math.sqrt(o.mass || 1), .35, 1.6), soft = o.type === 'person' ? .45 : 1;
      G.launch(o, d.x * vP * m * soft, d.y * vP * m * soft + (a.up ? vP * .7 * m * soft : 6 + vP * .15 * m), d.z * vP * m * soft);
      if (o.type === 'car' && ((fin && P.punch >= 7) || (P.punch >= 9.5 && rnd() < .3))) G.explodeCar(o, .12);
    }
    if (_hp.y < 12 && W.hitFurniture) W.hitFurniture(_hp, rad + .8, d.x * 30, d.z * 30);
    if (W.pushDebris) W.pushDebris(_hp, rad * 2, 25);
    const sp = H.D.special;
    if (fin && (sp === 'explode' || H.D.id === 'ember')) {
      FX.boom(_hp, 1.1); W.destroySphere(_hp, rad * 1.7, d, 80); G.impulse(_hp, 14, 26, true); au.boom(.8, _hp); hit = true;
    } else if (fin && (sp === 'energy' || sp === 'beam')) {
      _v.copy(_hp).addScaledVector(d, 4.5); W.destroySphere(_v, rad * .9, d, 70); G.impulse(_v, 8, 20, false);
      FX.ring(_v, d, .4, 7, .3, .85, H.accHex); hit = true;
    } else if (fin && sp === 'shockwave') {
      // finisher releases a short-range blast wave around the fist
      G.shockwave(_hp, 10 + rad * 2); FX.ring(_hp, d, .3, 12, .35, .8, H.accHex); hit = true;
    } else if (fin && sp === 'quake') {
      // finisher drives a tremor forward along the ground
      for (let k = 1; k <= 3; k++) {
        _v.copy(_hp).addScaledVector(d, k * 5); _v.y = Math.min(_v.y, groundH(_v.x, _v.z) + 1.5);
        W.destroySphere(_v, rad * (1 + k * .25), d, 60); G.impulse(_v, 7 + k * 2, 18, false);
        FX.puff(_v.x, _v.y, _v.z, 1.4);
      }
      if (W.crater && _hp.y - groundH(_hp.x, _hp.z) < 4) W.crater(_v.x, _v.z, 3.5, 1.2);
      au.rumble && au.rumble(.6, _hp); hit = true;
    }
    if (hit) {
      H.hitStop = fin ? .085 : .05;
      FX.shake = Math.max(FX.shake, (fin ? .55 : .25) * S.shake); camKick = fin ? 1 : .5;
      FX.ring(_hp, d, .2, 2 + rad * 1.5, .2, .75, fin ? H.accHex : 0xffffff);
      for (let i = 0; i < 4; i++) FX.puff(_hp.x + (rnd() - .5) * rad, _hp.y + (rnd() - .5) * rad, _hp.z + (rnd() - .5) * rad, .8);
      au.crunch(.45 + (fin ? .4 : 0), _hp); if (fin) au.boom(.45, _hp);
      if (fin) { FX.flash.position.copy(_hp); FX.flash.intensity = Math.max(FX.flash.intensity, 2.5); }
      G.comboAdd(1);
      H.vel.multiplyScalar(a.fly ? .7 : .15);
    } else if (a.lunge) H.vel.multiplyScalar(.3);
    if (a.lunge) a.slide = true;
    a.lunge = 0;
  }

  function startThrow() {
    const H = hero, p = H.held; if (!p || (H.act && H.act.kind === 'throw')) return;
    const big = isBig(), k = 1 / H.P.rate * (big && !H.P.brute ? 1.1 : 1);
    const a = big
      ? newAct('throw', H.mode === 'ground' ? [snapF(), TW_B, TR_B, TF_B] : [snapF(), THROWA.TW_B, THROWA.TR_B, THROWA.TF_B], [.2 * k, .08 * k, .3 * k], [0, 1, 3], M_UP, 2)
      : newAct('throw', H.mode === 'ground' ? [snapF(), TW_P, TR_P, TF_P] : [snapF(), THROWA.TW_P, THROWA.TR_P, THROWA.TF_P], [.16 * k, .07 * k, .25 * k], [0, 1, 3], M_UP, 2);
    a.yaw = Math.atan2(camFF.x, camFF.z);
    a.onImpact = () => {
      if (!hero.held) return;
      if (G.throwHeld) G.throwHeld(); else { hero.grabCd = 0; const f = G.onThrowStart; G.onThrowStart = null; G.grabOrThrow(); G.onThrowStart = f; }
      FX.shake = Math.max(FX.shake, (big ? .3 : .1) * SB.settings.shake);
      hero.flv -= big ? 3 : 1;
    };
    H.act = a;
  }
  const isBig = () => !!hero.held && (hero.twoHands != null ? !!hero.twoHands : hero.held.type !== 'person');
  function startGrab() {
    const H = hero, big = isBig();
    const lt = clamp(H.liftT || .3, .2, .95); // squat and reach, clean to the chest, press overhead
    H.act = big ? newAct('grab', [snapF(), REACH_B, CLEAN_B, CARRY_B], [.08, lt * .45, lt * .55], [3, 0, 0], M_UP, -1) : newAct('grab', [snapF(), REACH_P, CARRY_P], [.08, lt], [3, 0], M_UP, -1);
    H.grabbed = H.held;
    H.act.yaw = Math.atan2(camFF.x, camFF.z);
    if (big) H.landK = Math.max(H.landK, .5);
  }
  function startStomp() {
    const H = hero;
    const a = newAct('stomp', [snapF(), STOMP_UP, STOMP_DN, STOMP_DN], [.2 / H.P.rate, .07, .3], [0, 1, 2], M_ALL, 2);
    a.yaw = H.face;
    a.onImpact = () => {
      const P = hero.P, x = hero.pos.x, z = hero.pos.z, fy = hero.pos.y + R.footY;
      if (fy > 1.5) { // stomping on a roof punches through it
        _v.set(x, fy - 1, z); W.destroySphere(_v, 2.2 + P.power * .15, _v2.set(0, -1, 0), 60);
        FX.ring(_v.set(x, fy + .2, z), UP, 1, 10, .5, .8); au.boom(.7, _v);
      } else G.shockwave(_v.set(x, fy, z), P.slam * .55);
      FX.shake = Math.max(FX.shake, .8 * SB.settings.shake); hero.landK = Math.max(hero.landK, .3);
    };
    H.act = a; H.vel.x *= .2; H.vel.z *= .2;
  }

  /* =================== leaping (heroes who cannot fly) =================== */
  const leaper = () => hero.D.flight === false;
  G.leapHeight = k => { const v = 36 + 80 * k; return v * v / 64; };
  function leap(k, ux, uz, il) {
    const H = hero, fw = 20 + 58 * k;
    H.mode = 'air'; H.falling = true; H.leapK = 0; H.launchT = 0; H.launchW = .35 + .3 * k; H.airDash = false; H.act = null;
    H.vel.set(0, 36 + 80 * k, 0);
    if (il > .05) { H.vel.x = ux * fw; H.vel.z = uz * fw; } else { H.vel.x = camFF.x * fw * .55; H.vel.z = camFF.z * fw * .55; }
    H.airCap = fw + 8;
    const fy = H.pos.y + R.footY;
    for (let i = 0; i < 4 + 10 * k; i++) FX.puff(H.pos.x + (rnd() - .5) * 4, fy + .4, H.pos.z + (rnd() - .5) * 4, .8 + k);
    FX.ring(_v.set(H.pos.x, fy + .3, H.pos.z), UP, .5, 6 + 14 * k, .5, .8, H.accHex);
    if (k > .6) { if (fy < 2) FX.crater(H.pos.x, H.pos.z, 2 + 2 * k); G.impulse(_v, 6 + 8 * k, 14, false); FX.shake = Math.max(FX.shake, .7 * k * SB.settings.shake); au.boom(.5 * k, H.pos); }
    au.whoosh();
  }

  /* =================== powers & controls API =================== */
  const canAct = () => live() && !st.paused && race.state !== 'count' && !hero.ko;
  G.punch = () => {
    if (!canAct()) return;
    const H = hero;
    if (H.held) { G.interact(); return; }
    const a = H.act;
    if (a) {
      if (a.kind === 'punch' && !a.fly && a.t < a.imp + a.dur[2] + a.dur[3] * .5) { H.queue = Math.min(2, H.queue + 1); return; }
      if (a.kind !== 'punch') return;
    }
    if (H.slam || H.hardT > .3) return;
    doPunch();
  };
  G.interact = () => {
    if (!canAct()) return;
    const H = hero;
    if (H.act && (H.act.kind === 'throw' || H.act.kind === 'grab')) return;
    if (H.held) { startThrow(); return; }
    if (H.grabCd > 0) return;
    if (G.grab) G.grab(); else G.grabOrThrow();
    if (H.held) startGrab();
  };
  G.smash = () => {
    const H = hero, P = H.P;
    if (!P || H.ko || H.dashCd > 0 || H.slam || race.state === 'count') return;
    if (H.act && H.act.kind !== 'throw') H.act = null;
    H.mode = 'air'; H.falling = false; H.hardT = 0; H.launchT = 0;
    H.dashCd = .55; H.dash = .28;
    if (leaper()) { // a pounce, not flight: one per leap, and it cannot climb
      if (H.airDash) { H.dash = 0; H.dashCd = 0; return; }
      H.airDash = true; H.airCap = 70; H.falling = true;
      _v.copy(camF); _v.y = Math.min(_v.y, .25); H.vel.copy(_v.normalize()).multiplyScalar(125);
    } else H.vel.copy(camF).multiplyScalar(Math.max(P.boost * .8, H.vel.length()));
    au.whoosh();
    FX.ring(_v.copy(H.pos).addScaledVector(camF, 2), camF, .5, 6, .35, .6, H.accHex);
    if (H.D.special === 'explode' || H.D.id === 'ember') H.emberBoom = true;
  };
  G.slam = () => {
    const H = hero;
    if (!H.P || H.ko || H.slam || race.state === 'count') return;
    if (H.mode === 'ground') { if (!H.act || H.act.kind === 'punch') startStomp(); return; }
    if (H.act && H.act.kind !== 'throw') H.act = null;
    H.slam = true; H.dash = 0; H.falling = false; au.whoosh();
  };
  G.dodge = dir => {
    const H = hero, P = H.P;
    if (!P || !canAct() || H.dodgeCd > 0 || H.slam || H.dash > 0 || H.hardT > .3) return;
    H.dodgeT = .4; H.dodgeDir = dir; H.dodgeCd = .7;
    _v.copy(camR).multiplyScalar(dir);
    if (H.mode === 'ground') { H.vel.addScaledVector(_v, 14 + P.speed); }
    else H.vel.addScaledVector(_v, 30 + P.speed * 2.5);
    au.whoosh();
  };
  G.boosting = false;
  G.cast = cast; G.canAct = canAct;
  G.onThrowStart = () => { if (!canAct() || !hero.P) return false; startThrow(); return !!(hero.act && hero.act.kind === 'throw'); };

  /* =================== reactions (contract in ARCHITECTURE.md): pose and movement only =================== */
  // kind: 'hit' | 'heavy' | 'ko' | 'revive' | 'victory'. dir: the way the blow pushes the hero (world), null = from the front. k: strength 0..1+
  const ld = new V3();
  G.heroReact = (kind, dir, k) => {
    const H = hero, P = H.P; if (!P) return;
    k = k == null ? 1 : clamp(k, 0, 2);
    if (dir && dir.lengthSq && dir.lengthSq() > 1e-6) ld.copy(dir).normalize(); else ld.set(-Math.sin(H.face), 0, -Math.cos(H.face));
    _v3.copy(ld);                                                     // world
    ld.applyQuaternion(_qc.copy(H.q).invert());                      // body: +x left, +z forward
    if (kind === 'revive') { if (H.ko && H.ko.st !== 'up') { if (H.ko.st === 'fall' && H.mode !== 'ground') { H.ko = null; H.falling = leaper(); } else { H.ko.st = 'up'; H.ko.t = 0; KOB.set(F); } } return; }
    if (H.ko) return;
    if (kind === 'victory') {
      if (H.held || H.slam || H.act && H.act.kind !== 'punch') return;
      H.act = newAct('victory', H.mode === 'ground' ? [snapF(), WIN1, WIN2, WIN3, WIN2, WIN2] : [snapF(), airify(WIN1, false), airify(WIN2, true), airify(WIN3, true), airify(WIN2, true), airify(WIN2, true)], [.28, .16, .3, .22, 1.5], [0, 5, 0, 0, 2], M_ALL, -1);
      H.act.yaw = null; H.queue = 0; return;
    }
    // springs: the body is thrown in the direction of the blow and swings back
    const q = kind === 'hit' ? .6 + .5 * k : 1.3;
    H.rpv += ld.z * 6.5 * q; H.rrv -= ld.x * 6 * q; H.rtv += (Math.abs(ld.x) > .3 ? ld.x : rnd() - .5) * 5 * q;
    camKick = Math.max(camKick, .35 * q); H.hitStop = Math.max(H.hitStop, kind === 'hit' ? .025 : .06);
    if (kind === 'hit') { H.kbT = Math.max(H.kbT || 0, .18); if (H.mode === 'ground') { H.vel.x += _v3.x * 2.5 * k; H.vel.z += _v3.z * 2.5 * k; } else if (H.vel.lengthSq() < 900) H.vel.addScaledVector(_v3, 4 * k); return; }
    const back = ld.z <= .15;
    H.kbT = .5;
    if (kind === 'heavy') {
      if (H.mode === 'ground') { H.vel.x += _v3.x * 9 * k; H.vel.z += _v3.z * 9 * k; if (k > .6) for (let i = 0; i < 3; i++) FX.puff(H.pos.x, H.pos.y + R.footY + .2, H.pos.z, .5); }
      else H.vel.addScaledVector(_v3, 14 * k);
      if (H.slam || H.dash > 0 || H.held || H.act && H.act.kind === 'throw') return;
      const g = H.mode === 'ground', a = newAct('react', g ? [snapF(), back ? HVB : HVF, back ? HVB : HVF, DAZE, GUARD] : [snapF(), back ? HVBA : HVFA, back ? HVBA : HVFA, GUARD_A], g ? [.08, .1, .2, .22] : [.09, .12, .3], g ? [3, 2, 0, 0] : [3, 2, 0], M_ALL, -1);
      a.yaw = null; H.act = a; H.queue = 0; H.comboT = 0; return;
    }
    if (kind === 'ko') {
      const p = H.held; if (p && p.state === 'held') { p.state = 'fly'; p.t = 0; p.thrown = false; p.vel.copy(H.vel).multiplyScalar(.5); }
      H.act = null; H.queue = 0; H.slam = false; H.dash = 0; H.boostK = 0; H.hardT = 0; H.launchT = 0; H.leapK = 0; H.dodgeT = 0; H.spinT = 0; H.comboT = 0; H.gest = null;
      G.boosting = false; KOB.set(F);
      const g = H.mode === 'ground';
      if (!g) { H.falling = true; H.vel.multiplyScalar(.45).addScaledVector(_v3, 8 * k); H.vel.y = Math.min(H.vel.y, 6); } else { H.vel.x = _v3.x * 5 * k; H.vel.z = _v3.z * 5 * k; }
      H.ko = { st: g ? 'collapse' : 'fall', t: 0, side: back ? 'back' : 'front', mode: st.mode, spin: 0, clip: g ? AK.CLIPS.DIE[back ? 'back' : 'front'] : null };
    }
  };
  // runs from heroUpdate while the hero is knocked out
  function koUpdate(dt) {
    const H = hero, o = H.ko; o.t += dt;
    if (o.mode !== st.mode) { H.ko = null; return; }
    if (o.st === 'up') { if (o.t >= AK.len(AK.CLIPS.GETUP[o.side])) H.ko = null; return; }
    if (o.st === 'fall' && H.mode === 'ground') {
      const v = -(o.vy || 0); o.st = 'lie'; o.t = 0; o.clip = AK.CLIPS.FALLEN[o.side]; KOB.set(F); H.hardT = 0; H.landK = 0; o.bounce = clamp(v / 60, .1, .5);
      for (let i = 0; i < 8; i++) FX.puff(H.pos.x + (rnd() - .5) * 3, H.pos.y + R.footY + .3, H.pos.z + (rnd() - .5) * 3, .9);
      FX.shake = Math.max(FX.shake, clamp(v / 60, .2, .9) * SB.settings.shake); au.crunch(.6, H.pos); if (v > 40 && H.pos.y + R.footY < 2.5) FX.crater(H.pos.x, H.pos.z, 2.2);
    } else if (o.st !== 'fall' && H.mode !== 'ground' && H.vel.y < -6) { o.st = 'fall'; o.t = 0; KOB.set(F); }
    o.vy = H.vel.y;
  }

  /* =================== hero selection =================== */
  function disposeTree(o) {
    o.traverse(n => {
      if (n.geometry && n.geometry.dispose) n.geometry.dispose();
      const m = n.material; if (m) (Array.isArray(m) ? m : [m]).forEach(x => {
        if (!x) return;
        // each hero owns its canvas textures, so free them with the material
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'bumpMap']) if (x[k] && x[k].dispose) x[k].dispose();
        x.dispose && x.dispose();
      });
      if (n.isSkinnedMesh && n.skeleton && n.skeleton.dispose) n.skeleton.dispose();
    });
  }
  G.setHero = (i, preview) => {
    const N = A.HEROES.length; i = clamp(i | 0, 0, N - 1);
    const H = hero, old = H.model, D = A.HEROES[i];
    let md = null;
    try { md = A.buildHero(D); } catch (e) { console.error('[hero] buildHero failed', e); }
    if (md && md.isObject3D && !md.root) md.root = md;
    if (!md || !md.root) { if (old) return; throw new Error('buildHero returned no rig'); }
    H.idx = i; H.D = D;
    if (old && old.root && old.root !== md.root) { scene.remove(old.root); try { disposeTree(old.root); } catch (e) { } }
    H.model = md; scene.add(md.root);
    bindRig(md); H.P = derive(D, md); H.accHex = hexOf(D.accent);
    if (!preview) { prof.hero = i; SB.saveProfile(); }
    document.documentElement.style.setProperty('--acc', D.accent);
    const gl = A.platform && A.platform.userData.glow; if (gl) gl.material.color.copy(U.col(D.accent));
    H.act = null; H.queue = 0; H.comboT = 0; H.leapK = 0; H.airDash = false; H.airCap = 0; H.buff = 1; H.spinT = 0; H.armed = true;
    if (G.abilities) G.abilities.equip(md, D);
    if (st.mode === 'menu') { H.introT = 0; H.demoT = 2.5; }
    else if (live()) {
      FX.ring(H.pos, UP, .5, 7, .45, .85, H.accHex); FX.ring(H.pos, camF, .3, 4, .3, .6, H.accHex); au.whoosh(); H.flv += 2;
    }
    if (!preview && SB.UI && SB.UI.onHero) SB.UI.onHero(i);
  };
  G.getYaw = () => yaw;
  G.heroRig = () => R;   // {h, sc, footY, headY, md, ...}
  G.handPos = (side, out) => { const md = hero.model, o = md && (side > 0 ? md.handL : md.handR); return o && o.getWorldPosition ? o.getWorldPosition(out) : null; };

  /* =================== world queries =================== */
  let supWater = false;
  function groundH(x, z) {
    let g = W.groundHeightAt ? W.groundHeightAt(x, z) : 0;
    supWater = false;
    const m = W.map;
    if (W.waterAt && W.waterLevel) { if (W.waterAt(x, z)) { supWater = true; g = W.waterLevel(); } }
    else if (m && m.isWater && m.isWater(x, z)) { supWater = true; g = m.waterLevel != null ? m.waterLevel : g; }
    return g;
  }
  function supportAt(x, z, fy, depth) {
    const g = groundH(x, z);
    const ix = W.toI(x), iz = W.toI(z);
    if (ix >= 0 && iz >= 0 && ix < C.GX && iz < C.GZ) {
      let iy = Math.min(C.GY - 1, W.toY(fy + .5));
      for (let k = 0, n = depth || 4; k < n && iy >= 0; k++, iy--) if (W.grid[W.gi(ix, iy, iz)] > 0) { supWater = false; return Math.max(g, (iy + 1) * CH); }
    }
    return g;
  }
  const solidAt = (x, y, z) => { _v3.set(x, y, z); return W.cellAt(_v3) >= 0; };
  function bodyHits(x, y, z) { return solidAt(x, y + R.footY + .15, z) || solidAt(x, y, z) || solidAt(x, y + R.headY, z); }

  /* =================== hero update =================== */
  function resetMotion() {
    const H = hero;
    H.mode = 'air'; H.falling = false; H.act = null; H.queue = 0; H.boostK = 0; H.landK = 0; H.hardT = 0; H.launchT = 0; H.launchW = 0;
    H.dodgeT = 0; H.brake = 0; H.comboT = 0; H.hitStop = 0; H.bank = 0; H.turnRate = 0; H.lean.set(0, 0, 0); H.acc.set(0, 0, 0);
    H.skidT = H.stagT = H.wallT = H.smashT = 0; H.gest = null; H.idleT = 0; H.rp = H.rr = H.rt = H.rpv = H.rrv = H.rtv = 0; H.feet.on = false;
    H.lastVel.copy(H.vel); H.face = Math.atan2(camFF.x, camFF.z) || 0; camLag.set(0, 0, 0); camColl = 1e9;
  }
  function land(vyIn) {
    const H = hero, P = H.P, imp = -vyIn, S = SB.settings;
    H.mode = 'ground'; H.falling = false; H.vel.y = 0; H.launchW = 0; H.airDash = false; H.airCap = 0;
    const lp = leaper(), roof = H.pos.y + R.footY > 2.5;
    H.landK = Math.max(H.landK, clamp(imp / 40, .15, 1));
    if (H.ko) { /* koUpdate handles the impact */ }
    else if (H.slam) {
      H.slam = false; G.shockwave(H.pos, P.slam); H.hardT = .95; H.vel.set(0, 0, 0);
    } else if (imp > 55) {
      H.hardT = lp ? .32 : .8; H.vel.x *= .2; H.vel.z *= .2;
      if (roof) FX.ring(_v.set(H.pos.x, H.pos.y + R.footY + .2, H.pos.z), UP, 1, 9, .5, .7); else FX.crater(H.pos.x, H.pos.z, 2 + imp * .02); for (let i = 0; i < 10; i++) FX.puff(H.pos.x + (rnd() - .5) * 4, H.pos.y + R.footY + .5, H.pos.z + (rnd() - .5) * 4, 1);
      G.impulse(_v.set(H.pos.x, H.pos.y + R.footY, H.pos.z), 10, 12 + imp * .1, false);
      au.boom(.5, H.pos); FX.shake = Math.max(FX.shake, .6 * S.shake);
      if (imp > 95 && !(lp && roof)) G.shockwave(H.pos, P.slam * .5);
    } else if (imp > 10) {
      if (imp > 26 || Math.hypot(H.vel.x, H.vel.z) > P.run * 1.2) H.stagT = .38; // a heavy or fast touchdown takes a stumbling step to absorb
      for (let i = 0; i < 4; i++) FX.puff(H.pos.x + (rnd() - .5) * 2, H.pos.y + R.footY + .3, H.pos.z + (rnd() - .5) * 2, .6);
      au.crunch(.15, H.pos);
    }
    const hs = Math.hypot(H.vel.x, H.vel.z), cap = P.sprint;
    if (hs > cap) { H.vel.x *= cap / hs; H.vel.z *= cap / hs; }
  }

  function airUpdate(dt, ux, uy, uz, il, boost) {
    const H = hero, P = H.P, vel = H.vel;
    if (boost && il > .05 && !H.falling) H.boostK = Math.min(1, H.boostK + dt / (P.brute ? .75 : .55));
    else H.boostK = Math.max(0, H.boostK - dt * 1.4);
    H.brake = 0;
    if (H.dash > 0) return;
    if (H.slam) { vel.x *= Math.exp(-6 * dt); vel.z *= Math.exp(-6 * dt); vel.y = Math.min(vel.y - 700 * dt, -140); return; }
    if (H.act && H.act.lunge && !H.act.fired) return;
    if (H.falling) {
      const lp = leaper(), ctl = lp ? 48 : 22, cap = Math.max(P.run, lp ? H.airCap || 0 : 0);
      vel.y -= (lp && vel.y < 0 ? 46 : 32) * dt;
      vel.x += ux * ctl * dt; vel.z += uz * ctl * dt;
      const hs = Math.hypot(vel.x, vel.z); if (hs > cap) { const k = lerp(1, cap / hs, lp ? ex(5, dt) : 1); vel.x *= k; vel.z *= k; }
      return;
    }
    let s = vel.length();
    if (il > .05) {
      _u.set(ux, uy, uz).normalize();
      const maxS = lerp(P.cruise, P.boost, Math.pow(H.boostK, 1.6)) * Math.min(1, il) * (H.held ? (H.carryMul || 1) : 1);
      if (s < 1.5) _v.copy(_u); else _v.copy(vel).multiplyScalar(1 / s);
      const cosA = clamp(_v.dot(_u), -1, 1);
      if (cosA < -.35 && s > 25) { // air brake: input against the motion bleeds speed hard instead of turning
        H.brake = 1; s = Math.max(0, s - (140 + P.accel * .7) * dt);
      } else {
        const ang = Math.acos(cosA);
        const w = P.turn * (1 + 3.2 * (1 - sstep(0, P.cruise * 1.2, s))) * (H.boostK > .5 ? .6 : 1);
        const step = Math.min(ang, w * dt);
        if (ang > 1e-4) {
          _v2.copy(_u).addScaledVector(_v, -cosA);
          const pl = _v2.length();
          if (pl < 1e-4) _v2.copy(camR); else _v2.multiplyScalar(1 / pl);
          _v.multiplyScalar(Math.cos(step)).addScaledVector(_v2, Math.sin(step)).normalize();
          s *= 1 - step * (.18 + .3 * sstep(P.cruise, P.boost, s)); // sharp turns cost speed, more at high speed
        }
        if (s < maxS) {
          const a = P.accel * (1 + 2.4 * H.boostK) * (1 - .55 * (s / maxS) * (s / maxS));
          s = Math.min(maxS, s + a * dt);
        } else s = Math.max(maxS, s - (55 + (s - maxS) * 1.1) * dt); // momentum bleeds off gradually
      }
      vel.copy(_v).multiplyScalar(s);
    } else if (s > 0) { // hover stabilisation: coast, then settle
      const ns = Math.max(0, s * Math.exp(-1.1 * dt) - (10 + (s < 12 ? 14 : 0)) * dt);
      vel.multiplyScalar(ns / s);
    }
    if (il <= .05 && vel.lengthSq() < 9) { // idle just above a surface: settle onto it
      const fy = H.pos.y + R.footY, sup = supportAt(H.pos.x, H.pos.z, fy, 2);
      if (!supWater && fy - sup < 2.2) vel.y = lerp(vel.y, -3.5, ex(4, dt));
    }
    // landing assist: descending onto the street or a roof (not boosting) flares into a soft touchdown
    if (vel.y < -4 && H.boostK < .3 && Math.hypot(vel.x, vel.z) < 38) {
      const fy = H.pos.y + R.footY, sup = supportAt(H.pos.x, H.pos.z, fy, 18);
      if (!supWater) {
        const cap = Math.sqrt(2 * 75 * Math.max(0, fy - sup - .15)) + 3;
        if (-vel.y > cap) { vel.y = -cap; H.landFlare = 1; }
      }
    }
  }

  function groundUpdate(dt, ux, uz, il, boost, up) {
    const H = hero, P = H.P, vel = H.vel;
    if (leaper()) { // hold to charge, release to leap
      if (up && H.hardT < .35 && (!H.act || H.act.kind !== 'stomp') && !H.held) { H.leapK = Math.min(1, (H.leapK || 0) + dt / .75); H.landK = Math.max(H.landK, .35 + .6 * H.leapK); il *= .25; }
      else if (H.leapK > 0) { leap(H.leapK, ux, uz, il); return; }
      up = false;
    }
    if (H.launchT > 0) {
      H.launchT -= dt; H.landK = Math.max(H.landK, .75);
      if (H.launchT <= 0) {
        H.mode = 'air'; H.launchT = 0; H.launchW = .5; vel.y = 18 + P.power * 1.4;
        for (let i = 0; i < 6; i++) FX.puff(H.pos.x + (rnd() - .5) * 2, H.pos.y + R.footY + .3, H.pos.z + (rnd() - .5) * 2, .8);
        if (P.power >= 8) FX.ring(_v.set(H.pos.x, H.pos.y + R.footY + .2, H.pos.z), UP, .5, 5, .35, .6);
        au.whoosh();
        return;
      }
    } else if (up && H.hardT < .35 && (!H.act || H.act.kind !== 'stomp')) { H.launchT = .13; }
    if (H.hardT > .35) { il = 0; } // still getting up from a hard landing
    const walk = K.KeyX || (il > .05 && il < .55);
    if (boost && il > .1 && !walk) H.boostK = Math.min(1, H.boostK + dt / .8); else H.boostK = Math.max(0, H.boostK - dt * 2);
    const heavy = H.held ? (H.load != null ? H.load : (H.held.type !== 'person' && !P.brute ? .8 : 0)) : 0;
    let target = il > .05 ? (walk ? 2.6 * R.sc : lerp(P.run, P.sprint, H.boostK * (1 - heavy))) * (1 - heavy * .55) : 0;
    if (H.act && (H.act.kind === 'stomp' || (H.act.kind === 'punch' && !H.act.lunge))) target *= .25;
    if (H.act && H.act.lunge && !H.act.fired) return;
    const dx = ux * target - vel.x, dz = uz * target - vel.z, dl = Math.hypot(dx, dz);
    const hs = Math.hypot(vel.x, vel.z);
    const acc = target > hs ? 34 + 40 * H.boostK + P.speed * 2 : 46;
    if (dl > 1e-4) { const k = Math.min(dl, acc * dt) / dl; vel.x += dx * k; vel.z += dz * k; }
    vel.y -= 45 * dt;
  }

  function heroUpdate(dt) {
    const H = hero, D = H.D;
    if (!H.P) H.P = derive(D, H.model);
    const P = H.P, S = SB.settings;
    if (H.lastPos.distanceToSquared(H.pos) > 40 * 40 + H.vel.lengthSq() * dt * dt * 9) resetMotion();
    H.wasShow = false;
    if (H.hitStop > 0) { H.hitStop -= dt; dt *= .1; }
    const out = H.ko ? 0 : 1;   // knocked out: no input
    const mx = out * ((K.KeyD ? 1 : 0) - (K.KeyA ? 1 : 0) + T.mx), mz = out * ((K.KeyW ? 1 : 0) - (K.KeyS ? 1 : 0) + T.mz);
    const my = out * ((K.Space ? 1 : 0) - (K.KeyC ? 1 : 0) + (T.up ? 1 : 0) - (T.down ? 1 : 0));
    const boost = !!(K.ShiftLeft || K.ShiftRight || T.boost) && !H.ko;
    G.boosting = boost && H.mode !== 'ground' && H.D.flight !== false;
    H.dashCd -= dt; H.grabCd -= dt; H.dodgeCd -= dt;
    if (H.dash > 0) H.dash -= dt;
    if (H.comboT > 0 && !H.act) H.comboT -= dt;
    if (H.hardT > 0) H.hardT -= dt;
    if (H.launchW > 0) H.launchW -= dt;
    if (H.dodgeT > 0) H.dodgeT -= dt;
    if (H.landFlare > 0) H.landFlare = Math.max(0, H.landFlare - dt * 3);
    if (H.stagT > 0) H.stagT -= dt; if (H.wallT > 0) H.wallT -= dt; if (H.smashT > 0) H.smashT -= dt;
    if (H.act && H.act.kind === 'victory' && H.act.t > .4 && (mx || mz || my)) H.act = null;
    tickAct(dt, true);
    if (H.held && H.grabbed !== H.held && !H.act) startGrab();
    if (!H.held) H.grabbed = null;
    const lpr = leaper();
    if (!lpr && H.falling && (my > 0 || boost)) H.falling = false;
    if (lpr && H.mode !== 'ground') { H.falling = !H.slam && H.dash <= 0; H.boostK = 0; }
    if (H.spinT > 0) H.spinT -= dt;
    if (H.ko) { koUpdate(dt); if (H.ko && H.mode !== 'ground') H.falling = true; }

    const il0 = Math.min(1, Math.hypot(mx, mz));
    if (H.mode === 'ground') {
      let ux = camFF.x * mz + camR.x * mx, uz = camFF.z * mz + camR.z * mx;
      let il = Math.hypot(ux, uz); if (il > 1) { ux /= il; uz /= il; il = 1; }
      const hs0 = Math.hypot(H.vel.x, H.vel.z);
      groundUpdate(dt, ux, uz, il, boost, my > 0);
      // skidding to a stop
      if (hs0 > 9 && !H.act && !H.ko && H.dodgeT <= 0 && H.mode === 'ground' && (il < .05 || (ux * H.vel.x + uz * H.vel.z) < 0)) {
        H.skidT = .12; if (rnd() < dt * 40) FX.puff(H.pos.x + (rnd() - .5) * .6, H.pos.y + R.footY + .1, H.pos.z + (rnd() - .5) * .6, .3 + hs0 * .012);
      } else H.skidT = Math.max(0, H.skidT - dt);
    } else {
      let ux = camF.x * mz + camR.x * mx, uy = camF.y * mz + my, uz = camF.z * mz + camR.z * mx;
      let il = Math.hypot(ux, uy, uz); if (il > 1) { ux /= il; uy /= il; uz /= il; il = 1; }
      airUpdate(dt, ux, uy, uz, il, boost);
    }

    // ---- integrate with collisions
    const vel = H.vel, sp = vel.length(), ground = H.mode === 'ground';
    const steps = Math.min(14, 1 + Math.floor(sp * dt / 1.5)), h = dt / steps;
    const smash = !ground && ((sp > 26 && !lpr) || H.dash > 0 || H.slam);
    const Rr = P.radius * (H.dash > 0 ? 1.6 : 1) * (sp > P.boost * .6 ? 1.25 : 1);
    W.setCrunchBudget(2);
    for (let s = 0; s < steps; s++) {
      const ox = H.pos.x, oy = H.pos.y, oz = H.pos.z;
      H.pos.addScaledVector(vel, h);
      if (smash) {
        const n = W.destroySphere(H.pos, Rr, vel, sp);
        if (n) {
          vel.multiplyScalar(Math.pow(.997, n)); FX.shake = Math.max(FX.shake, Math.min(.45, n * .03) * S.shake);
          H.flv += Math.min(1.5, n * .05); if (!H.slam) H.smashT = .22;
          if (H.emberBoom && H.dash > 0) { H.emberBoom = false; FX.boom(H.pos, 1.6); W.destroySphere(H.pos, Rr * 2.2, vel, sp); G.impulse(H.pos, 20, 30, true); au.boom(1, H.pos); }
        }
      } else if (ground) {
        const hs = Math.hypot(vel.x, vel.z);
        if (hs > .1) {
          const fx = vel.x / hs, fz = vel.z / hs, px = H.pos.x + fx * .6 * R.sc, pz = H.pos.z + fz * .6 * R.sc;
          if (solidAt(px, H.pos.y + .35 * R.sc, pz) || solidAt(px, H.pos.y + R.footY + .5, pz)) {
            if (hs > 24 || (H.dodgeT > 0 && hs > 12)) { // super-sprint straight through walls
              _v.set(px + fx * .4, H.pos.y + .35 * R.sc, pz + fz * .4); const n = W.destroySphere(_v, 1.25, vel, hs);
              if (n) { vel.x *= .9; vel.z *= .9; FX.shake = Math.max(FX.shake, .25 * S.shake); }
            } else { if (il0 > .1) { H.wallT = .15; H.wallAir = false; H.wallX = fx; H.wallZ = fz; } H.pos.x = ox; H.pos.z = oz; if (solidAt(px, H.pos.y + .35 * R.sc, oz)) vel.x = 0; if (solidAt(ox, H.pos.y + .35 * R.sc, pz)) vel.z = 0; }
          }
        }
      } else if (W.resolveSphere) { // slow flight: collide and slide along buildings (physics API)
        const vx = vel.x, vz = vel.z;
        W.resolveSphere(H.pos, vel, Math.min(P.radius * .6, -R.footY * .95), 0, .1);
        const wx = vx - vel.x, wz = vz - vel.z, wl = Math.hypot(wx, wz);
        if (wl > 1.2) { H.wallT = .3; H.wallAir = true; H.wallX = wx / wl; H.wallZ = wz / wl; if (wl > 9) { H.rpv += 4; FX.puff(H.pos.x + H.wallX, H.pos.y, H.pos.z + H.wallZ, .5); } }
      } else if (bodyHits(H.pos.x, H.pos.y, H.pos.z)) { // fallback: buildings are solid, slide along them
        const nx = H.pos.x, ny = H.pos.y, nz = H.pos.z;
        H.pos.set(ox, oy, oz);
        if (!bodyHits(nx, oy, oz)) H.pos.x = nx; else vel.x = 0;
        if (!bodyHits(H.pos.x, ny, oz)) H.pos.y = ny; else vel.y = 0;
        if (!bodyHits(H.pos.x, H.pos.y, nz)) H.pos.z = nz; else vel.z = 0;
      }
      // floor
      const g = groundH(H.pos.x, H.pos.z), feet = H.pos.y + R.footY;
      if (!ground && feet < g) {
        H.pos.y = g - R.footY;
        if (H.slam && !supWater) { land(vel.y); break; }
        if (H.slam) { H.slam = false; G.shockwave(H.pos, P.slam * .7); vel.set(0, 12, 0); }
        else vel.y = Math.max(0, vel.y);
        if (lpr && supWater && my > 0) { vel.y = 58; vel.x = camFF.x * 45; vel.z = camFF.z * 45; H.airCap = 50; H.airDash = false; H.launchW = .4; if (W.splash) W.splash(H.pos.x, H.pos.z, 2); }
      }
    }

    // ---- ground support / landing
    if (H.mode === 'ground') {
      const sup = supportAt(H.pos.x, H.pos.z, H.pos.y + R.footY), feet = H.pos.y + R.footY;
      H.supH = sup;
      if (supWater) { H.mode = 'air'; vel.y = Math.max(vel.y, 4); }
      else if (feet - sup > 2.2) { H.mode = 'air'; H.falling = true; }
      else if (feet <= sup) { H.pos.y = sup - R.footY; vel.y = 0; }
    } else if (!H.slam && H.dash <= 0 && H.launchW <= 0) {
      const sup = supportAt(H.pos.x, H.pos.z, H.pos.y + R.footY), feet = H.pos.y + R.footY;
      if (!supWater && feet - sup < .35 && vel.y <= .5 && (lpr || (my <= 0 && Math.hypot(vel.x, vel.z) < 38))) {
        const vy = Math.min(vel.y, H.lastVel.y); H.pos.y = sup - R.footY; land(vy);
      }
    }

    // ---- bounds
    const lim = HALF + 250;
    if (Math.abs(H.pos.x) > lim) { H.pos.x = Math.sign(H.pos.x) * lim; vel.x = 0; }
    if (Math.abs(H.pos.z) > lim) { H.pos.z = Math.sign(H.pos.z) * lim; vel.z = 0; }
    if (H.pos.y > 1100) { H.pos.y = 1100; vel.y = Math.min(0, vel.y); }

    // ---- bump props at speed
    const sp2 = vel.length();
    if (sp2 > 18) {
      const r = 3.2 * R.sc + (H.held ? H.held.r : 0);
      const L3 = lists();
      for (let li = 0; li < 4; li++) for (let i = 0, arr = L3[li]; i < arr.length; i++) {
        const o = arr[i]; if (o.state === 'held') continue;
        const dx = o.pos.x - H.pos.x, dy = o.pos.y - H.pos.y, dz = o.pos.z - H.pos.z, rr = r + o.r;
        if (dx * dx + dy * dy + dz * dz < rr * rr) {
          G.launch(o, vel.x * .8 + dx, Math.abs(vel.y) * .5 + 10 + sp2 * .1, vel.z * .8 + dz);
          if (o.type === 'car' && sp2 > 50) G.explodeCar(o);
        }
      }
      if (H.pos.y < 10 && W.hitFurniture) W.hitFurniture(H.pos, 3, vel.x, vel.z);
    }
    // ---- sonic boom, records
    if (sp2 > P.boost * .78 && !H.boomed) {
      H.boomed = true; _v.copy(vel).normalize();
      FX.ring(H.pos, _v, 1, 45, 1.2, .9); FX.ring(_v2.copy(H.pos).addScaledVector(_v, -6), _v, 1, 28, .9, .6);
      au.sonic(); FX.shake = Math.max(FX.shake, .9 * S.shake); camKick = -1.6;
      G.addPts(25, 'Sound barrier!'); G.unlock('sonic');
    } else if (sp2 < P.boost * .55) H.boomed = false;
    if (sp2 > 343) G.unlock('mach');
    if (sp2 > st.session.topSpeed) st.session.topSpeed = sp2;
    if (sp2 * 3.6 > prof.stats.topSpeed) prof.stats.topSpeed = Math.round(sp2 * 3.6);
    // ---- trail & speed cone
    if (sp2 > 35) {
      const tc = D.trail || [1, .85, .5], n = sp2 > P.boost * .6 ? 4 : 2;
      for (let i = 0; i < n; i++) {
        const k = rnd() * dt;
        FX.fire.emit(H.pos.x - vel.x * k + (rnd() - .5) * .6, H.pos.y - vel.y * k + (rnd() - .5) * .6, H.pos.z - vel.z * k + (rnd() - .5) * .6, 0, 0, 0, tc[0], tc[1], tc[2], .3 + rnd() * .3, .3 + rnd() * .25, -.4, 0, 0, .55);
      }
    }
    if (H.slam) for (let i = 0; i < 3; i++) FX.fire.emit(H.pos.x, H.pos.y + 2, H.pos.z, (rnd() - .5) * 4, 20, (rnd() - .5) * 4, D.trail[0], D.trail[1], D.trail[2], 1.2, .4, -1, 0, 0, .8);
    const cone = FX.cone, ck = H.mode === 'ground' ? 0 : sstep(P.boost * .6, P.boost * .95, sp2);
    cone.material.opacity = ck * (.12 + rnd() * .06); cone.visible = ck > .01;
    if (cone.visible) { _v.copy(vel).normalize(); cone.position.copy(H.pos).addScaledVector(_v, 1.2); cone.quaternion.setFromUnitVectors(UP, _v); }

    // ---- skimming the sea: a hand trails through the water
    H.skim = 0;
    if (H.mode !== 'ground' && sp2 > 30 && H.pos.y < 6 && !H.ko) {
      const g = groundH(H.pos.x, H.pos.z), up = H.pos.y - g;
      if (supWater && up < 3.4 * R.sc) { H.skim = 1; H.skimT = (H.skimT || 0) - dt; if (H.skimT <= 0) { H.skimT = .16; if (W.splash) W.splash(H.pos.x - vel.x * dt * 2, H.pos.z - vel.z * dt * 2, .45); } }
    }
    // ---- banking from heading change, acceleration for leaning
    const hsp = Math.hypot(vel.x, vel.z);
    if (hsp > 5 && dt > 0) {
      const hd = Math.atan2(vel.x, vel.z), dh = wrapA(hd - H.lastHead) / dt;
      H.turnRate = lerp(H.turnRate, clamp(dh, -4, 4), ex(6, dt)); H.lastHead = hd;
    } else H.turnRate = lerp(H.turnRate, 0, ex(4, dt));
    if (dt > 0) { _v.copy(vel).sub(H.lastVel).multiplyScalar(1 / dt); H.acc.lerp(_v, ex(8, dt)); }
    H.lastVel.copy(vel); H.lastPos.copy(H.pos);
  }

  /* =================== posing =================== */
  const Wt = { gw: 0, f: 0, fall: 0, brake: 0, launch: 0, dash: 0, slam: 0, hard: 0, w: 0, l: 0, gk: 0, run: 0, spk: 0, skid: 0, stag: 0, wall: 0, walla: 0, smash: 0, tuck: 0, hop: 0, lup: 0, ldn: 0, load: 0, tread: 0, skim: 0, ko: 0, two: 0, axF: 0, axU: 0 };
  // move the hips so that the lowest part of the body rests on the ground; `down` = how far a hanging body may be pulled down
  function settleFeet(w, down, whole) {
    if (!R.legs) return;
    const r = hero.model.root; r.updateMatrixWorld(true);
    let dy = r.position.y + R.footY - AK.lowest(hero.model, R.D, whole); if (dy < 0) dy *= down;
    if (Math.abs(dy) > 1e-4) { jo[0].position.y += dy * w; jo[0].updateMatrixWorld(true); }
  }
  let capeFrame = 0, _snap = false, _adt = 0;
  function sm(k, v, rate) { Wt[k] = _snap ? v : lerp(Wt[k], v, ex(rate, _adt)); }
  function poseHero(dt, time, show) {
    const H = hero, md = H.model; if (!md) return;
    if (R.md !== md) bindRig(md);
    if (!R.ok) return;
    if (!H.P) H.P = derive(H.D, md);
    const P = H.P, snap = dt > .2;
    if (snap) dt = 1 / 60;
    let adt = st.paused && !show ? 0 : dt;
    if (H.hitStop > 0) adt *= .12;
    H.animT += adt;
    const t = H.animT, vel = H.vel, sp = vel.length(), hs = Math.hypot(vel.x, vel.z);
    const r = md.root;

    if (show) {
      // ---------- menu showcase on the platform
      if (!H.wasShow) { H.ko = null; H.gest = null; Wt.ko = 0; H.wasShow = true; H.act = null; H.mode = 'air'; H.slam = false; H.dash = 0; H.introT = 9; }
      if (snap) { H.introT = 9; H.act = null; }
      const top = A.platform ? A.platform.position.y : A.SHOW.y - 1.05;
      const it = H.introT; H.introT += adt;
      const drop = it < .38 ? 2.6 * (1 - (it / .38) * (it / .38)) : 0;
      if (it < .38 && H.introT >= .38) {
        H.landK = 1; _v.set(A.SHOW.x, top + .05, A.SHOW.z); FX.ring(_v, UP, .3, 2.4, .45, .7, H.accHex); FX.ring(_v, UP, .2, 1.4, .3, .5);
      }
      r.position.set(A.SHOW.x, top - R.footY + drop, A.SHOW.z);
      // demo moves in the character screen
      if (st.view === 'character' && !snap) {
        tickAct(adt, false);
        if (!H.act) { H.demoT -= adt; if (H.demoT <= 0) { H.demoT = 4 + rnd() * 3; demoPunch(false); } }
      } else if (H.act && H.act.demo) H.act = null;
      const face = st.view === 'character' && A.platform ? A.platform.rotation.y + .35
        : Math.atan2(camera.position.x - A.SHOW.x, camera.position.z - A.SHOW.z) + (st.view === 'play' ? .5 : .15);
      H.face = face;
      _qa.setFromAxisAngle(UP, face);
      if (snap) H.q.copy(_qa); else H.q.slerp(_qa, ex(8, dt));
      r.quaternion.copy(H.q);
      // pose
      const stance = P.stance || ST_HIPS;
      BASE.set(stance);
      if (stance === ST_FLOAT) { const b = Math.sin(t * 1.6); BASE[PX + 1] += b * .04; BASE[J.chest * 3] += b * .02; }
      else { const b = Math.sin(t * 1.5); BASE[J.chest * 3] += b * .02; BASE[J.spine * 3] += b * .01; }
      if (drop > 0) mix(BASE, BASE, SLAMP, .8);
      if (H.act) { evalAct(H.act, X); Wt.w = lerp(Wt.w, 1, snap ? 1 : ex(30, adt)); }
      else { Wt.w = lerp(Wt.w, 0, snap ? 1 : ex(6, adt)); }
      mixW(F, BASE, X, Wt.w, Wt.w);
      addS(F, CROUCH, H.landK); H.landK *= Math.exp(-4 * adt);
      if (snap) H.landK = 0;
      writeRig(F);
      if (drop <= 0 && stance !== ST_FLOAT) settleFeet(1, 1, false);
      // a breeze for the cape
      _v.set(Math.sin(t * .4) * 2.5, 0, -3.5 - Math.sin(t * .9) * 1.5).applyQuaternion(H.q);
      secondary(adt, t, _v, snap);
      return;
    }

    // ---------- in game
    H.wasShow = false;
    const air = H.mode !== 'ground', bigHeld = isBig(), ko = H.ko, act = H.act, lp = leaper();
    let fT = 0;
    if (air && !H.falling && !H.slam && !ko) {
      fT = H.dash > 0 ? 1 : sstep(14, 50, sp);
      if (bigHeld) fT = Math.min(fT, .3);
      if (H.brake) fT = 0;
      if (act && act.kind !== 'punch') fT = Math.min(fT, .35);
    }
    _snap = snap; _adt = adt;
    const leapV = air && H.falling && lp && !ko ? 1 : 0;
    sm('gw', air ? 0 : 1, 14);
    sm('f', fT, H.dash > 0 ? 12 : 5);
    sm('lup', leapV && vel.y > 6 ? 1 : 0, 9); sm('ldn', leapV && vel.y < -14 ? 1 : 0, 6);
    sm('fall', air && H.falling && !ko ? 1 : 0, 6);
    sm('brake', air ? Math.max(H.brake ? 1 : 0, (H.landFlare || 0) * .45) : 0, 8);
    sm('launch', H.launchW > 0 && !lp ? 1 : 0, 14);
    sm('dash', H.dash > 0 ? 1 : 0, 20);
    sm('slam', H.slam ? 1 : 0, 12);
    sm('hard', H.hardT > .15 ? 1 : 0, H.hardT > .15 ? 25 : 5);
    sm('run', sstep(2.5, P.run * .8, hs), 6);
    sm('spk', sstep(P.run * 1.1, P.sprint * .8, hs), 4);
    sm('gk', sstep(.3, 1.6, hs) * (H.skidT > 0 ? 0 : 1), H.skidT > 0 ? 16 : 10);
    sm('skid', !air && H.skidT > 0 && !act ? 1 : 0, H.skidT > 0 ? 14 : 7);
    sm('stag', !air && H.stagT > 0 && H.hardT <= 0 ? 1 : 0, H.stagT > .1 ? 18 : 6);
    sm('wall', !air && H.wallT > 0 && !H.wallAir && hs < 2 && !act ? 1 : 0, 9);
    sm('walla', air && H.wallT > 0 && H.wallAir && sp < 26 && !act ? 1 : 0, H.wallT > 0 ? 16 : 6);
    sm('smash', air && H.smashT > 0 && !act && !H.dash ? 1 : 0, H.smashT > 0 ? 24 : 5);
    sm('tuck', H.dodgeT > .08 && air ? 1 : 0, 16); sm('hop', H.dodgeT > .08 && !air ? 1 : 0, 16);
    sm('load', bigHeld ? sstep(.04, .75, H.load || 0) * sstep(.1, .4, H.holdT) : 0, 6);
    sm('skim', H.skim && !act ? 1 : 0, 6);
    let wet = 0; if (air && !ko && sp < 9 && H.pos.y < 8) { const g = groundH(H.pos.x, H.pos.z); if (supWater && H.pos.y + R.footY - g < .6) wet = 1; }
    sm('tread', wet, 5);
    // gait phase: one full cycle covers exactly the distance travelled
    const step = lerp(.8, 2.3, Wt.run) * R.sc * (1 + Wt.spk * 1.6);
    if (!air) H.ph = (H.ph + TAU * hs / (2 * step) * adt) % TAU;

    hoverPose(HOV, t, P, vel.y);
    if (Wt.tread > .01) { // treading water: legs paddle, arms scull
      const a = Math.sin(t * 5.5), k = Wt.tread; HOV[33] += k * (-.25 + a * .5); HOV[36] += k * (-.35 - a * .5); HOV[39] += k * (.35 - a * .3); HOV[42] += k * (.7 + a * .3);
      HOV[17] += k * (.45 + Math.sin(t * 2.7) * .25); HOV[20] -= k * (.45 + Math.sin(t * 2.7) * .25); HOV[15] -= k * .3; HOV[18] -= k * .3; HOV[PX + 1] -= k * .45;
    }
    flightPose(FLY, t, H.boostK, sp, P, H.bank * sstep(14, 40, sp));
    if (Wt.skim > .01) { const k = Wt.skim; FLY[18] = lerp(FLY[18], -1.45, k); FLY[20] = lerp(FLY[20], -.35, k); FLY[24] = lerp(FLY[24], -.12, k); FLY[14] -= .15 * k; }
    mix(AIRB, HOV, FLY, Wt.f);
    if (Wt.gw > .001) {
      idlePose(IDL, t, P); gaitPose(GAIT, H.ph, Wt.run, Wt.spk, P, 2 * step / R.sc);
      mix(GND, IDL, GAIT, Wt.gk);
      mix(GND, GND, SKID, Wt.skid); mix(GND, GND, STAGGER, Wt.stag * (1 - Wt.gk * .6));
      if (Wt.wall > .01) { mix(GND, GND, WALLP, Wt.wall); const e = Math.sin(t * 23) * .02 * Wt.wall; GND[15] += e; GND[18] -= e; GND[PX + 2] += Math.sin(t * 2.4) * .03 * Wt.wall; }
      mix(GND, GND, SIDEHOP, Wt.hop);
      mix(BASE, AIRB, GND, Wt.gw);
    } else BASE.set(AIRB);
    mix(BASE, BASE, FALLP, Wt.fall);
    if (Wt.fall > .01) { const k = Wt.fall * .3; BASE[15] += Math.sin(t * 9) * k; BASE[18] += Math.sin(t * 8 + 2) * k; BASE[33] += Math.sin(t * 6) * k * .5; BASE[36] -= Math.sin(t * 6) * k * .5; }
    mix(BASE, BASE, LEAPU, Wt.lup); mix(BASE, BASE, LEAPD, Wt.ldn);
    mix(BASE, BASE, BRAKE, Wt.brake);
    mix(BASE, BASE, LAUNCH, Wt.launch);
    mix(BASE, BASE, WALLA, Wt.walla);
    mix(BASE, BASE, DASH, Wt.dash);
    mix(BASE, BASE, BRACE, Wt.smash);
    mix(BASE, BASE, TUCK, Wt.tuck);
    mix(BASE, BASE, SLAMP, Wt.slam);
    mix(BASE, BASE, HERO, Wt.hard);

    // waiting: now and then look around, crack the knuckles, roll the shoulders...
    if (sp < 1.2 && !act && !H.held && !ko && H.comboT <= 0 && !H.slam && H.hardT <= 0 && !(air && H.falling) && !(H.leapK > 0) && Wt.wall < .1) {
      H.idleT += adt;
      if (!H.gest && H.idleT > (H.nextG || 4.5)) { const L = air ? GEST_AIR : H.D.weapon ? GEST_AXE : GEST, g = L[Math.floor(rnd() * L.length)]; H.gest = { k: g[0], d: g[1], t: 0, w: 0, T: g[0].length * g[1] }; }
    } else { H.idleT = 0; if (H.gest) H.gest.t = H.gest.T; }
    if (H.gest) {
      const g = H.gest; g.t += adt; const f = Math.max(0, g.t / g.d - .5), i = Math.min(g.k.length - 1, Math.floor(f)), n = Math.min(g.k.length - 1, i + 1);
      mix(X2, g.k[i], g.k[n], EASE[0](clamp((f - i) * 1.6, 0, 1)));
      g.w = lerp(g.w, g.t < g.T ? 1 : 0, ex(g.t < g.T ? 5 : 8, adt)); mixM(BASE, BASE, X2, g.w, M_UP);
      if (g.t >= g.T && g.w < .02) { H.gest = null; H.idleT = 0; H.nextG = 3 + rnd() * 5; }
    }

    // action layer: upper body and legs have their own weights, so the legs can keep running under a punch
    const still = 1 - sstep(1.5, 5, hs);
    let wT = 0, lT = 0;
    if (act) { evalAct(act, X); wT = 1; lT = act.mask === M_ALL ? 1 : air ? (act.kind === 'grab' ? 0 : 1) : act.slide || act.lunge ? 1 : still; }
    else if (H.held) { X.set(bigHeld ? CARRY_B : CARRY_P); wT = 1; lT = air ? 0 : still * (1 - Wt.gk); }
    else if (H.comboT > 0 && !H.dash && !H.slam && H.skidT <= 0) { X.set(air ? GUARD_A : GUARD); wT = 1; lT = air ? .6 : still * (1 - Wt.gk); if (Wt.f > .3 && air) { wT = 0; lT = 0; } }
    Wt.w = snap ? wT : lerp(Wt.w, wT, ex(wT > Wt.w ? 35 : 7, adt)); Wt.l = snap ? lT : lerp(Wt.l, lT, ex(lT > Wt.l ? (act ? 35 : 9) : 9, adt));
    mixW(F, BASE, X, Wt.w, Wt.l);
    if (Wt.load > .01) { // the heavier the load, the deeper the knees and the more the arms shake
      const k = Wt.load, w = act && act.kind === 'throw' ? .3 : 1; addS(F, STRAIN, k * w);
      F[21] += Math.sin(t * 31) * .035 * k; F[24] += Math.sin(t * 27 + 1) * .035 * k; F[J.spine * 3 + 2] += Math.sin(t * 1.9) * .05 * k;
    }

    // additive layers: landing crouch, flinch springs, head aim
    { const c = !air || H.launchT > 0 ? H.landK : 0; H.crK = snap ? c : lerp(H.crK || 0, c, ex(c > H.crK ? 32 : 16, adt)); } // the knees take a few frames to give and to stretch again
    addS(F, CROUCH, H.crK * (1 - Wt.hard) * (1 - Wt.stag * .6));
    H.landK *= Math.exp(-(H.launchT > 0 ? 0 : 5) * adt);
    H.flv += (-70 * H.fl - 9 * H.flv) * adt; H.fl += H.flv * adt;
    H.fl = clamp(H.fl, -.6, .6);
    F[J.spine * 3] -= H.fl * .4; F[J.head * 3] -= H.fl * .7; F[5 * 3] -= H.fl * .3; F[6 * 3] -= H.fl * .3;
    { const n = adt > .02 ? 2 : 1, h = adt / n; for (let i = 0; i < n; i++) { H.rpv += (-135 * H.rp - 13 * H.rpv) * h; H.rp += H.rpv * h; H.rrv += (-135 * H.rr - 13 * H.rrv) * h; H.rr += H.rrv * h; H.rtv += (-110 * H.rt - 12 * H.rtv) * h; H.rt += H.rtv * h; } }
    if (!ko) {
      const a = clamp(H.rp, -.7, .7), b = clamp(H.rr, -.7, .7), c = clamp(H.rt, -.7, .7);
      F[3] += a * .55; F[6] += a * .45; F[12] += a * .6; F[5] += b * .55; F[8] += b * .3; F[14] += b * .6; F[4] += c * .5; F[7] += c * .4; F[17] += Math.abs(a) * .35; F[20] -= Math.abs(a) * .35;
    }
    const up = 1 - Wt.f;
    F[J.head * 3] += -pitch * .35 * up * (1 - Wt.w * .5) * (ko ? 0 : 1);
    if (!air && !ko) {
      const rel = wrapA(Math.atan2(camFF.x, camFF.z) - H.face), k = Math.abs(rel) < 1.7 && !H.gest ? 1 : 0;
      H.lookK = lerp(H.lookK || 0, clamp(rel, -1, 1) * k, ex(8, adt));
      F[J.head * 3 + 1] += H.lookK * .55; F[J.neck * 3 + 1] += H.lookK * .25;
    }
    // knocked out: a clip takes over the whole body
    if (ko) {
      if (ko.st === 'fall') { // limp in the air, arms and legs dragged behind
        const s = ko.side === 'back' ? -1 : 1; X2.set(s < 0 ? HVBA : HVFA); X2[0] = s * lerp(.7, 1.4, sstep(0, .7, ko.t)); X2[2] = Math.sin(t * 2.1) * .12;
        const w1 = Math.sin(t * 7.3) * .16, w2 = Math.sin(t * 6.1 + 2) * .16; X2[15] += w1; X2[18] += w2; X2[21] = X2[24] = -.3; X2[33] += w2 * .8; X2[36] -= w1 * .8; X2[12] = s * .35;
        mix(KOF, KOB, X2, EASE[0](clamp(ko.t / .3, 0, 1)));
      } else AK.clip(ko.st === 'up' ? AK.CLIPS.GETUP[ko.side] : ko.clip, ko.t, KOB, KOF);
      Wt.ko = 1; F.set(KOF);
    } else if (Wt.ko > .001) { Wt.ko = snap ? 0 : Wt.ko * Math.exp(-7 * adt); mix(F, F, KOF, Wt.ko); }
    writeRig(F);

    // ---------- root orientation: upright (facing + lean) ↔ flight (along velocity, banked)
    const camYaw = Math.atan2(camFF.x, camFF.z);
    let faceT = H.face, fr = 10;
    if (ko) { if (ko.st === 'up') faceT = H.face; }
    else if (H.wallT > 0 && !H.act && (H.wallAir ? air && camFF.x * H.wallX + camFF.z * H.wallZ > .3 : !air && hs < 2)) { faceT = Math.atan2(H.wallX, H.wallZ); fr = 12; }
    else if (H.act && H.act.yaw != null) { faceT = H.act.yaw; fr = 24; }
    else if (H.held && air) faceT = camYaw;
    else if (!air) { if (hs > .8 && H.hardT <= .35 && !(H.kbT > 0)) faceT = Math.atan2(vel.x, vel.z); fr = 14; }
    else faceT = camYaw;
    if (H.kbT > 0) H.kbT -= adt;   // pushed by a blow: keep facing the same way
    H.face = wrapA(H.face + wrapA(faceT - H.face) * (snap ? 1 : ex(fr, adt)));
    // lean
    if (air) {
      _v.set(vel.x * .0065, 0, vel.z * .0065).addScaledVector(H.acc, .0016);
      if (H.brake) _v.set(-vel.x * .012, 0, -vel.z * .012);
    } else { _v.set(H.acc.x * .01 + vel.x * .004, 0, H.acc.z * .01 + vel.z * .004); }
    if (ko) _v.set(0, 0, 0);
    _v.y = 0; const ll = _v.length(); if (ll > .55) _v.multiplyScalar(.55 / ll);
    H.lean.lerp(_v, snap ? 1 : ex(6, adt));
    _y.set(H.lean.x, 1, H.lean.z).normalize();
    _z.set(Math.sin(H.face), 0, Math.cos(H.face));
    _x.crossVectors(_y, _z).normalize(); _z.crossVectors(_x, _y);
    _m4.makeBasis(_x, _y, _z); _qa.setFromRotationMatrix(_m4);
    const fo = Wt.f;
    if (fo > .001 && sp > 1) {
      _y.copy(vel).multiplyScalar(1 / sp);
      const vy = Math.abs(_y.y);
      _z.set(0, -1, 0).multiplyScalar(1 - vy).addScaledVector(camFF, vy);
      _z.addScaledVector(_y, -_z.dot(_y)).normalize();
      _x.crossVectors(_y, _z).normalize();
      _m4.makeBasis(_x, _y, _z); _qb.setFromRotationMatrix(_m4);
      const bankT = clamp(-H.turnRate * .5 * sstep(10, 60, hs), -1.25, 1.25);
      H.bank = lerp(H.bank, bankT, ex(5, adt));
      _qc.setFromAxisAngle(_y.set(0, 1, 0), H.bank); _qb.multiply(_qc);
      _qa.slerp(_qb, fo);
    } else H.bank = lerp(H.bank, 0, ex(5, adt));
    H.q.slerp(_qa, snap ? 1 : ex(H.act ? 14 : air ? 9 : 14, adt));
    r.quaternion.copy(H.q);
    if (H.dodgeT > 0) { // barrel roll / side hop
      const k = 1 - H.dodgeT / .4, e = k * k * (3 - 2 * k);
      if (air) { _qc.setFromAxisAngle(fo > .5 ? _y.set(0, 1, 0) : _y.set(0, 0, 1), H.dodgeDir * TAU * e); r.quaternion.multiply(_qc); }
      else { _qc.setFromAxisAngle(_y.set(0, 0, 1), H.dodgeDir * Math.sin(k * PI) * .35); r.quaternion.multiply(_qc); }
    }
    if (H.spinT > 0) { _qc.setFromAxisAngle(_y.set(0, 1, 0), t * 19); r.quaternion.multiply(_qc); }
    if (H.act && H.act.track) H.act.yaw = Math.atan2(camF.x, camF.z);
    r.position.copy(H.pos);
    if (air && !ko) r.position.y += Math.sin(time * 2.2) * .12 * R.sc * (1 - Wt.f) * (1 - Wt.fall) * (1 - Wt.slam);
    // ---------- contact: nothing sinks into or hangs above the ground, planted feet stay where they are
    if (ko && air) { // drifting on the water
      const g = groundH(H.pos.x, H.pos.z); if (supWater && H.pos.y + R.footY - g < .4) { settleFeet(1, 1, true); if (jo[0]) jo[0].position.y += Math.sin(t * 1.6) * .06 - .1 * R.sc; }
    } else if (Wt.gw > .02 || ko) {
      settleFeet(ko ? 1 : Wt.gw, ko ? 1 : 1 - Wt.gk, !!ko || Wt.hard > .3 || Wt.ko > .3);
      if (ko && ko.st === 'lie' && ko.t < .3 && jo[0]) jo[0].position.y += ko.bounce * Math.sin(PI * ko.t / .3);
      const loose = ko || air || Wt.ko > .1 || H.dodgeT > 0 || H.spinT > 0 || (act && (act.lunge || act.slide)) || H.skidT > 0;
      if (R.legs) { if (loose) H.feet.on = false; else lockFeet(md, R.D, H.feet, Wt.gw * (1 - Wt.gk) * (1 - Wt.gk), adt, .15); }
    } else H.feet.on = false;
    // the axe lies flat beside a fallen owner and points to the sky in triumph
    sm('axF', H.D.weapon && ko && ko.st !== 'fall' && (ko.st !== 'up' || ko.t < .3) ? 1 : 0, 9); sm('axU', H.D.weapon && act && act.kind === 'victory' && act.t > .2 ? 1 : 0, 9);
    if (Wt.axF + Wt.axU > .02 && md.handR && md.handR.children[0] && jo[10]) {
      const w = jo[10]; r.updateMatrixWorld(true); _v.setFromMatrixColumn(md.handR.children[0].matrixWorld, 1).normalize();
      if (Wt.axU > Wt.axF) _v2.set(0, 1, 0).addScaledVector(_v, .12).normalize();
      else { _v2.set(_v.x, 0, _v.z); if (_v2.lengthSq() < .04) _v2.set(-Math.cos(H.face), 0, Math.sin(H.face)); _v2.normalize(); }
      _wq.setFromUnitVectors(_v, _v2); w.getWorldQuaternion(_wq2).premultiply(_wq); w.parent.getWorldQuaternion(_wq).invert(); _wq.multiply(_wq2);
      w.quaternion.slerp(_wq, Math.max(Wt.axF, Wt.axU));
    }
    // both hands on the haft while the great axe swings
    const twoT = act && act.axe && H.armed && !H.held ? 1 : 0; sm('two', twoT, 14);
    if (Wt.two > .02 && md.handR && md.handL && jo[5] && jo[7]) {
      const ax = md.handR.children[0]; if (ax && ax.visible) { r.updateMatrixWorld(true); _hp.set(0, -.42, 0).applyMatrix4(ax.matrixWorld); ik2(jo[5], jo[7], md.handL, _hp, 1, Wt.two); }
    }
    // relative wind for cloth
    _v.copy(vel).negate();
    secondary(adt, t, _v, snap);
  }

  /* ---- cape & hair secondary motion ---- */
  function secondary(dt, t, windW, snap) {
    if (!R.cape && !R.extras.length) return;
    // wind & gravity in the cape's frame (falls back to the body frame)
    if (R.cape && R.cape.parent && !snap) R.cape.getWorldQuaternion(_qc).invert(); else _qc.copy(hero.q).invert();
    _v2.copy(windW).applyQuaternion(_qc);
    const w = _v2.length();
    _v3.set(0, -9.8, 0).applyQuaternion(_qc);
    _v3.addScaledVector(_v2, w * .08);
    const dl = _v3.length() || 1;
    if (_v3.z > -.06 * dl) _v3.z = -.06 * dl;   // stays behind the body
    const flat = hero.ko && hero.ko.side === 'back' && hero.ko.st !== 'fall';   // lying on the cape
    const thT = clamp(Math.atan2(-_v3.z, -_v3.y), 0, flat ? .1 : 2.7), phT = clamp(Math.atan2(_v3.x, Math.hypot(_v3.y, _v3.z)) * .8, -.8, .8);
    const flut = sstep(3, 40, w) * (.5 + .5 * sstep(40, 200, w));
    if (snap || dt > .1) { cs.th = thT; cs.ph = phT; cs.thv = cs.phv = 0; }
    else {
      const n = dt > .02 ? 2 : 1, h = dt / n;
      for (let i = 0; i < n; i++) {
        cs.thv += (55 * (thT - cs.th) - 7 * cs.thv) * h; cs.th += cs.thv * h;
        cs.phv += (40 * (phT - cs.ph) - 6 * cs.phv) * h; cs.ph += cs.phv * h;
      }
    }
    for (const e of R.extras) {
      if (snap || dt > .1) { e.th = thT; e.ph = phT; e.thv = e.phv = 0; }
      else {
        e.thv += (e.k * (thT * .7 - e.th) - 5 * e.thv) * dt; e.th += e.thv * dt;
        e.phv += (e.k * (phT * .7 - e.ph) - 5 * e.phv) * dt; e.ph += e.phv * dt;
      }
      e.o.rotation.x = e.bx + clamp(e.th, -.3, 2.4) + Math.sin(t * 14 + e.k) * .06 * flut;
      e.o.rotation.z = e.bz + e.ph * .8;
    }
    if (!R.cape) return;
    if (!snap && (capeFrame++ & 1) && dt > 0 && w < 2) return; // calm: update every other frame
    const L = R.capeLen, top = R.capeTop, b = R.capeBase, pa = R.cape.geometry.attributes.position, arr = pa.array;
    const th = clamp(cs.th, 0, 2.8), freq = 7 + flut * 14, amp = .12 + flut * .5;
    capeY[0] = 0; capeZ[0] = 0;
    for (let k = 0; k < CAPE_K; k++) {
      const s = k / CAPE_K, a = th * (.4 + .6 * s) + Math.sin(t * freq - s * 7) * amp * s * (.3 + flut);
      capeY[k + 1] = capeY[k] - Math.cos(a) * L / CAPE_K;
      capeZ[k + 1] = capeZ[k] - Math.sin(a) * L / CAPE_K;
    }
    const sx = Math.sin(cs.ph) * L;
    for (let i = 0, n = pa.count; i < n; i++) {
      const x0 = b[i * 3], y0 = b[i * 3 + 1], z0 = b[i * 3 + 2];
      const tt = clamp((top - y0) / L, 0, 1), f = tt * CAPE_K, k = Math.min(CAPE_K - 1, f | 0), fr = f - k;
      const cy = capeY[k] + (capeY[k + 1] - capeY[k]) * fr, cz = capeZ[k] + (capeZ[k + 1] - capeZ[k]) * fr;
      arr[i * 3] = x0 * (1 + tt * (.15 + flut * .25)) + sx * tt * tt + Math.sin(t * freq * 1.3 + tt * 5 + x0 * 4) * .05 * tt * flut;
      arr[i * 3 + 1] = top + cy;
      arr[i * 3 + 2] = z0 + cz;
    }
    pa.needsUpdate = true; R.cape.geometry.computeVertexNormals();
  }

  /* =================== camera =================== */
  let camDist = 8, fov = 72, camLift = 1.6, camColl = 1e9, camRoll = 0, camKick = 0, fovKick = 0;
  const camLag = new V3(), _cs = new V3(), _cd = new V3();
  function camBasis() {
    camF.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    camR.set(Math.cos(yaw), 0, -Math.sin(yaw));
    camFF.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  }
  function playCamera(dt) {
    camBasis();
    const S = SB.settings, H = hero, P = H.P || { boost: 300 }, sp = H.vel.length(), big = H.held && H.held.type !== 'person';
    const sc = R.sc, gnd = H.mode === 'ground';
    const want = ((5.6 + 1.9 * sc) * (gnd ? .82 : 1) + Math.min(sp, 350) * .022 + H.boostK * 1.5 + (big ? 4 + H.held.r : 0)) * S.camDist;
    camDist = lerp(camDist, want, ex(4, dt));
    camLift = lerp(camLift, big ? 2.2 + H.held.r * .9 : (gnd ? .55 + .6 * sc : 1.6 * Math.sqrt(sc)), ex(5, dt));
    // lag: the hero pulls ahead when accelerating, settles back at steady speed
    _v.copy(H.vel).multiplyScalar(.011); const ll = _v.length(); if (ll > 3.5) _v.multiplyScalar(3.5 / ll);
    camLag.lerp(_v, ex(2.5, dt));
    _cs.copy(H.pos).sub(camLag); _cs.y += camLift * .6;
    _cd.copy(_cs).addScaledVector(camF, -camDist); _cd.y += camLift * .4;
    // keep the camera out of buildings: march from the hero towards the wanted spot
    _v.copy(_cd).sub(_cs); const L = _v.length(); _v.multiplyScalar(1 / (L || 1));
    let allow = L;
    if (W.cellAt(_cs) < 0) for (let d = .8; d <= L + .4; d += .9) {
      _v2.copy(_cs).addScaledVector(_v, Math.min(d, L));
      if (W.cellAt(_v2) >= 0) { allow = Math.max(.9, d - .9); break; }
    }
    if (camColl > L) camColl = L;
    camColl = lerp(camColl, allow, ex(allow < camColl ? 30 : 3, dt));
    camera.position.copy(_cs).addScaledVector(_v, Math.min(camColl, L));
    const gy = groundH(camera.position.x, camera.position.z) + .7;
    if (camera.position.y < gy) camera.position.y = gy;
    FX.shake *= Math.exp(-4 * dt);
    if (FX.shake > .01 && S.shake > 0) camera.position.add(_v.set(rnd() - .5, rnd() - .5, rnd() - .5).multiplyScalar(FX.shake));
    camRoll = lerp(camRoll, -H.bank * .06 * Wt.f, ex(4, dt));
    camera.rotation.set(pitch, yaw, camRoll);
    fovKick = lerp(fovKick, camKick * 3, ex(30, dt)); camKick *= Math.exp(-10 * dt);
    fov = lerp(fov, S.fov + sstep(40, 350, sp) * 24 + H.boostK * 4 * (gnd ? 0 : 1) - fovKick, ex(5, dt));
    finishCamera();
    SB.updateSun(H.pos);
  }
  function showCamera(dt, time) {
    const v = st.view, wide = innerWidth > 900, k = Math.max(1, R.h / 2.05), lift = (R.h - 2.05) * .45;
    hero.pos.copy(A.SHOW); hero.vel.set(0, 0, 0);
    let ang, dist, side, h;
    if (v === 'character') { ang = .2 + Math.sin(time * .25) * .25; dist = 4.3 * k; side = wide ? .35 * k : 0; h = .05 + lift; }
    // narrow screens: the info panel covers the lower half, so pull back and sit the hero in the upper half
    let aimDrop = 0;
    if (v === 'character' && !wide) { dist *= 1.6; aimDrop = .19 * dist; }
    else if (v === 'play') { ang = .5 + Math.sin(time * .1) * .1; dist = 9 * k; side = wide ? -2.6 * k : 0; h = 1.6 + lift; }
    else { ang = .32 + Math.sin(time * .18) * .12; dist = 6 * k; side = wide ? -1.25 * k : 0; h = .4 + lift; }
    camera.position.set(A.SHOW.x + Math.sin(ang) * dist, A.SHOW.y + h + .35, A.SHOW.z + Math.cos(ang) * dist);
    _v.set(Math.cos(ang), 0, -Math.sin(ang));
    camera.lookAt(_v2.copy(A.SHOW).addScaledVector(_v, -side).add(_v3.set(0, h - .05 - aimDrop, 0)));
    fov = lerp(fov, wide ? 42 : 50, ex(4, dt));
    finishCamera();
    const pl = A.platform; pl.rotation.y += dt * (v === 'character' ? .35 : .08);
    pl.userData.glow.scale.setScalar(1 + Math.sin(time * 2) * .01);
    SB.updateSun(A.SHOW);
  }
  function finishCamera() {
    camera.fov = fov; camera.updateProjectionMatrix();
    SB.Sky.update(camera.position);
    const sc = renderer.domElement.height / (2 * Math.tan(fov * Math.PI / 360));
    FX.fire.mat.uniforms.uScale.value = FX.smoke.mat.uniforms.uScale.value = sc;
  }

  /* =================== input =================== */
  let locked = false, noLock = false, mouseNX = 0, mouseNY = 0, mouseIn = false;
  const lastTap = {};
  const isTouch = G.isTouch = () => SB.settings.touch === 'on' || (SB.settings.touch === 'auto' && matchMedia('(pointer: coarse)').matches);
  const canvas = renderer.domElement;
  addEventListener('keydown', e => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code) && live()) e.preventDefault();
    if (e.code === 'Escape') {
      if (!live()) { SB.UI.back(); return; }
      if (race.state === 'done') return;
      if (!st.paused) G.pause();
      else if (performance.now() - (st.pausedAt || 0) < 350) return;
      else if (SB.UI.isOverlay()) SB.UI.back();
      else G.resume();
      return;
    }
    if (e.repeat) return;
    K[e.code] = true;
    if (!live() || st.paused) return;
    if (e.code === 'KeyA' || e.code === 'KeyD') {
      const now = performance.now();
      if (now - (lastTap[e.code] || 0) < 260) { G.dodge(e.code === 'KeyD' ? 1 : -1); lastTap[e.code] = 0; } else lastTap[e.code] = now;
    }
    if (e.code === 'KeyE') G.interact();
    else if (e.code === 'KeyQ') G.smash();
    else if (e.code === 'KeyF') G.slam();
    else if (G.abilities && G.abilities.key(e.code)) { /* handled */ }
    else if (e.code === 'KeyR' && st.mode === 'sandbox') G.rebuild();
    else if (/^Digit[1-9]$/.test(e.code)) { const i = +e.code.slice(5) - 1; if (i < A.HEROES.length && i !== hero.idx) { if (st.mode === 'race' && A.HEROES[i].flight === false) SB.UI.toast(A.HEROES[i].name + ' cannot fly', 'Racing needs a flyer', 'gear'); else G.setHero(i); } }
  });
  addEventListener('keyup', e => { K[e.code] = false; });
  addEventListener('blur', () => { for (const k in K) K[k] = false; });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('mousedown', e => {
    if (!live() || st.paused || isTouch()) return;
    if (!locked && !noLock) G.tryLock();
    if (e.button === 0) G.punch(); else if (e.button === 2) G.smash();
  });
  addEventListener('mousemove', e => {
    mouseNX = e.clientX / innerWidth * 2 - 1; mouseNY = e.clientY / innerHeight * 2 - 1; mouseIn = true;
    if (locked && live() && !st.paused) {
      const s = .0023 * SB.settings.sens;
      yaw -= e.movementX * s; pitch = clamp(pitch - e.movementY * s * (SB.settings.invertY ? -1 : 1), -1.45, 1.45);
    }
  });
  document.addEventListener('mouseleave', () => { mouseIn = false; });
  G.tryLock = () => { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => { noLock = true; }); } catch (e) { noLock = true; } };
  G.release = () => { if (document.pointerLockElement) try { document.exitPointerLock(); } catch (e) { } };
  document.addEventListener('pointerlockchange', () => {
    const was = locked; locked = document.pointerLockElement === canvas;
    if (was && !locked && live() && !st.paused && race.state !== 'done') G.pause();
  });
  document.addEventListener('pointerlockerror', () => { noLock = true; });
  function steerFallback(dt) {
    if (locked || !mouseIn || isTouch()) return;
    const dz = v => Math.abs(v) < .12 ? 0 : (v - Math.sign(v) * .12) / .88, s = SB.settings.sens;
    yaw -= dz(mouseNX) * 2.4 * s * dt; pitch = clamp(pitch - dz(mouseNY) * 1.7 * s * dt * (SB.settings.invertY ? -1 : 1), -1.45, 1.45);
  }
  G.touchLook = (dx, dy) => { yaw -= dx * .005 * SB.settings.sens; pitch = clamp(pitch - dy * .005 * SB.settings.sens * (SB.settings.invertY ? -1 : 1), -1.45, 1.45); };
  G.look = (y, p) => { yaw = y; pitch = p; };
  // control list for the UI (label, keys)
  G.CONTROLS = [
    ['Fly / run', ['W', 'A', 'S', 'D']], ['Look / steer', ['Mouse']], ['Rise · take off / descend · land', ['Space', 'C']],
    ['Boost (air) / sprint (ground)', ['Shift']], ['Punch combo (throws if holding)', ['LMB']], ['Grab / throw', ['E']],
    ['Smash dash', ['Q', 'RMB']], ['Ground slam (air) / stomp (ground)', ['F']], ['Dodge roll', ['A A', 'D D']], ['Hero specials (differ per hero)', ['G', 'V', 'T']], ['Grimhorn: charge a leap (hold, release)', ['Space']], ['Walk', ['X']],
    ['Switch hero', ['1–' + A.HEROES.length]], ['Rebuild city', ['R']], ['Pause', ['Esc']],
  ];

  G.heroUpdate = heroUpdate; G.pose = poseHero; G.playCamera = playCamera; G.showCamera = showCamera;
  G.camBasis = camBasis; G.steer = steerFallback;
})();

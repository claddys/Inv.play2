/* Skybreaker — touch: on-screen controls, switching between touch and mouse, fullscreen, auto-pause, and how the 3D view is framed on phones */
(() => {
  const SB = window.SB, UI = SB.UI, G = SB.G, U = SB.U, S = SB.settings, DEV = SB.device, I = UI.icon;
  const { clamp } = U, T = G.T, hero = G.hero;
  const root = document.getElementById('touch'), body = document.body, cam = SB.camera;
  const $ = (s, r = document) => r.querySelector(s);
  const buzz = ms => { if (S.haptics && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { } };

  /* =================== markup =================== */
  // id: [icon, label, size in px at scale 1]
  const DEFS = {
    atk: ['fist', 'Attack', 80], smash: ['dash', 'Smash', 52], grab: ['hand', 'Grab', 52], slam: ['down', 'Slam', 52], down: ['dn', 'Down', 52], up: ['up', 'Up', 52],
    dodge: ['roll', 'Dodge', 52], s0: ['', '', 52], s1: ['', '', 52], s2: ['', '', 52], boost: ['bolt', 'Boost', 52],
  };
  root.innerHTML = `<div class="look" id="tLook"></div>
    <div class="szone" id="tZone"></div>
    <div class="stick" id="tStick"><div class="knob" id="tKnob"></div><span class="rim">BOOST</span></div>
    ${Object.entries(DEFS).map(([k, d]) => `<button class="tb tb-${k}" data-t="${k}" tabindex="-1" aria-label="${d[1]}"><i class="cd"></i>${k === 'up' ? '<svg class="ring" viewBox="0 0 60 60"><circle cx="30" cy="30" r="27" pathLength="100"/></svg>' : ''}<span class="ic">${I(d[0])}</span><span class="t">${d[1]}</span></button>`).join('')}
    <div class="coach c-move">Move<small>push past the ring to boost</small></div><div class="coach c-look">Drag anywhere here to look<small>also works while holding a button</small></div>
    <button class="rot hidden" id="tRot">${I('rotate')}<span>Turn your phone sideways for a better view</span>${I('close')}</button>`;
  const stick = $('#tStick'), knob = $('#tKnob'), rot = $('#tRot');
  const B = {};
  for (const k in DEFS) { const el = $(`[data-t="${k}"]`, root); B[k] = { k, el, ic: $('.ic', el), t: $('.t', el), ids: 0, on: false, shown: true, off: false, act: false, cd: -1, icon: DEFS[k][0], label: DEFS[k][1], seen: true, drop: false }; }

  /* =================== layout ===================
     Button centres in px at scale 1, measured from the bottom corner of the safe area on the thumb side.
     Everything sits on two arcs around the attack button; neighbours are at least 60 px apart (52 px buttons). */
  const WIDE = { atk: [60, 62], smash: [143, 40], grab: [138, 101], slam: [94, 143], down: [34, 143], up: [34, 204], dodge: [204, 36], s0: [202, 97], s1: [178, 154], s2: [131, 196] };
  const TALL = { atk: [60, 62], smash: [143, 40], grab: [138, 101], slam: [94, 143], down: [34, 143], up: [34, 204], s0: [154, 161], s1: [104, 205], s2: [166, 222], dodge: [84, 266] };
  let on = false, tall = false, scale = 1, R = 62, layoutKey = '';
  const px = v => v.toFixed(1) + 'px';
  // env() values only resolve inside real properties, so read them off a hidden element
  const pr = document.createElement('i'); pr.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;width:0;height:0;box-sizing:content-box;padding:var(--st) var(--sr) var(--sb) var(--sl)'; body.appendChild(pr);
  const safe = () => { const c = getComputedStyle(pr); return { l: parseFloat(c.paddingLeft) || 0, r: parseFloat(c.paddingRight) || 0, t: parseFloat(c.paddingTop) || 0, b: parseFloat(c.paddingBottom) || 0 }; };
  function layout() {
    const w = innerWidth, h = innerHeight, q = safe(), noSp = !(G.abilities && G.abilities.hud()[0]);
    const key = [w, h, q.l, q.r, q.t, q.b, S.touchSize, S.touchAlpha, S.lefty, noSp].join(); if (key === layoutKey) return; layoutKey = key;
    tall = h > w;
    const L = tall ? TALL : WIDE, W = w - q.l - q.r, Hh = h - q.t - q.b, far = tall ? 200 : 236, high = tall ? 294 : 232;
    // as big as asked for, while the stick, the minimap and the score still fit; 52 px * .847 = 44 px is the floor
    scale = clamp(Math.min(w, h) / 390, .9, 1.2) * S.touchSize;
    scale = Math.max(.847, Math.min(scale, tall ? (W - 150) / far : (Hh - 104) / high, tall ? (Hh - 210) / high : (W - 300) / far));
    R = 62 * clamp(scale, .85, 1.25);
    root.classList.toggle('lefty', !!S.lefty);
    const st = root.style;
    st.setProperty('--ts', scale.toFixed(3)); st.setProperty('--to', S.touchAlpha); st.setProperty('--R', px(R));
    for (const k in L) {
      const p = k === 'dodge' && noSp && tall ? L.s0 : L[k], d = DEFS[k][2] * scale, e = B[k].el.style;
      e.setProperty('--x', px(p[0] * scale - d / 2)); e.setProperty('--y', px(p[1] * scale - d / 2)); e.setProperty('--d', px(d));
    }
    // boost toggle: above the stick in portrait, beside it in landscape
    const bd = 52 * scale, be = B.boost.el.style, home = [R + 20, R + 22];
    be.setProperty('--d', px(bd)); be.setProperty('--x', px(tall ? 14 : home[0] + R + 14)); be.setProperty('--y', px(tall ? home[1] + R + 14 : 14));
    st.setProperty('--hx', px(home[0])); st.setProperty('--hy', px(home[1]));
    const cw = far * scale;
    st.setProperty('--zw', px(tall ? W - cw - 6 : Math.min(W * .45, W - cw - 20))); st.setProperty('--zh', px(tall ? Math.min(Hh * .5, high * scale + 30) : Hh * .66));
    // room the controls take, for the HUD (mobile.css, invasion.css)
    const rs = document.documentElement.style;
    rs.setProperty('--ctl-h', px(high * scale)); rs.setProperty('--ctl-w', px(cw)); rs.setProperty('--stk-w', px(tall ? home[0] + R : home[0] + R + 14 + bd));
    restStick();
  }
  function restStick() { stick.style.transform = ''; knob.style.transform = ''; stick.classList.remove('live', 'hot'); }

  /* =================== input: one place owns every finger =================== */
  const fingers = new Map(); // pointerId -> {kind: 'stick' | 'look' | 'btn', b, x, y, x0, y0, moved, t}
  let sx = 0, sy = 0, stickBoost = false, lockBoost = false, repeatT = 0;
  const setBoost = () => { T.boost = stickBoost || lockBoost; };
  function light(b, v) { if (b.on !== v) { b.on = v; b.el.classList.toggle('on', v); } }
  function press(b) {
    const k = b.k; b.ids++; light(b, true); buzz(k === 'atk' ? 10 : 14);
    if (k === 'atk') { b.threw = !!hero.held; G.punch(); repeatT = .38; }
    else if (k === 'up' || k === 'down') { T[k] = true; b.seen = b.drop = false; }
    else if (k === 'boost') { lockBoost = !lockBoost; setBoost(); }
    else if (k === 'grab') G.interact ? G.interact() : G.grabOrThrow();
    else if (k === 'smash') G.smash(); else if (k === 'slam') G.slam(); else if (k === 'dodge') G.dodge(T.mx < -.1 ? -1 : 1);
    else if (k[0] === 's') G.abilities.use(+k[1]);
  }
  function lift(b) {
    if (--b.ids > 0) return; b.ids = 0; light(b, false);
    // a tap shorter than one frame must still reach the game (it is what makes a small hop work)
    if (b.k === 'up' || b.k === 'down') { if (b.seen) T[b.k] = false; else b.drop = true; }
  }
  function moveStick(f) {
    const q = safe(), m = R + 6; let dx = f.x - sx, dy = f.y - sy, l = Math.hypot(dx, dy);
    if (l > R * 1.9) { const k = (l - R * 1.9) / l; sx = clamp(sx + dx * k, q.l + m, innerWidth - q.r - m); sy = clamp(sy + dy * k, q.t + m, innerHeight - q.b - m); dx = f.x - sx; dy = f.y - sy; l = Math.hypot(dx, dy); placeStick(); }
    const full = R * .74, dead = .1, a = clamp((l / full - dead) / (1 - dead), 0, 1), k = l > 1e-3 ? a / l : 0;
    T.mx = dx * k; T.mz = -dy * k;
    const hot = stickBoost ? l > R * 1.02 : l > R * 1.22; // a little slack so it does not flutter at the edge
    if (hot !== stickBoost) { stickBoost = hot; setBoost(); stick.classList.toggle('hot', hot); if (hot) buzz(18); }
    const s = l > R ? R / l : 1; knob.style.transform = `translate(${px(dx * s)},${px(dy * s)})`;
  }
  function placeStick() { const r = root.getBoundingClientRect(), o = stick.offsetParent ? [stick.offsetLeft + R, stick.offsetTop + R] : [0, 0]; stick.style.transform = `translate(${px(sx - r.left - o[0])},${px(sy - r.top - o[1])})`; }
  function endFinger(id) {
    const f = fingers.get(id); if (!f) return; fingers.delete(id);
    if (f.kind === 'btn') lift(f.b);
    else if (f.kind === 'stick') { T.mx = T.mz = 0; stickBoost = false; setBoost(); restStick(); }
  }
  const release = UI.releaseTouch = () => {
    fingers.clear(); T.mx = T.mz = 0; T.up = T.down = T.boost = false; stickBoost = lockBoost = false; repeatT = 0;
    for (const k in B) { const b = B[k]; b.ids = 0; b.seen = true; b.drop = false; light(b, false); }
    restStick();
  };
  root.addEventListener('pointerdown', e => {
    if (e.target.closest('.rot') || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault(); if (G.st.paused) return;
    const el = e.target.closest('.tb'), f = { kind: 'look', x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: true };
    fingers.delete(e.pointerId);
    if (el) { f.kind = 'btn'; f.b = B[el.dataset.t]; f.moved = false; }
    else if (e.target.closest('.szone') && ![...fingers.values()].some(o => o.kind === 'stick')) {
      const q = safe(), m = R + 6; f.kind = 'stick';
      sx = clamp(f.x, q.l + m, innerWidth - q.r - m); sy = clamp(f.y, q.t + m, innerHeight - q.b - m);
      stick.classList.add('live'); placeStick(); moveStick(f);
    }
    fingers.set(e.pointerId, f);
    // the root keeps the finger, so a button that hides or a finger that slides off can never lose its release
    try { root.setPointerCapture(e.pointerId); } catch (err) { }
    if (f.b) press(f.b);
  });
  root.addEventListener('pointermove', e => {
    const f = fingers.get(e.pointerId); if (!f) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    if (f.kind === 'stick') { f.x = e.clientX; f.y = e.clientY; moveStick(f); return; }
    if (!f.moved) { if (Math.hypot(dx, dy) < 9) return; f.moved = true; f.x = e.clientX; f.y = e.clientY; return; } // a button turns into a look drag
    f.x = e.clientX; f.y = e.clientY;
    const k = 1.35 * S.touchSens / (S.sens || 1); // touch has its own speed setting, apart from the mouse one
    G.touchLook(dx * k, dy * k);
  });
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => endFinger(e.pointerId), true);
  root.addEventListener('lostpointercapture', e => endFinger(e.pointerId));
  // belt and braces: with no finger on the glass nothing may stay pressed
  for (const t of ['touchend', 'touchcancel']) addEventListener(t, e => { if (e.touches.length === 0) for (const id of [...fingers.keys()]) endFinger(id); }, { passive: true, capture: true });
  for (const t of ['blur', 'pagehide', 'orientationchange']) addEventListener(t, release);
  root.addEventListener('contextmenu', e => e.preventDefault());
  // no page scrolling, pinch or double-tap zoom while playing (iOS ignores user-scalable=no); menus keep their own scrolling
  root.addEventListener('touchmove', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  root.addEventListener('touchstart', e => { if (e.cancelable && !e.target.closest('.rot')) e.preventDefault(); }, { passive: false });
  for (const t of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(t, e => e.preventDefault(), { passive: false });

  /* =================== per-frame button states =================== */
  function look(b, o) {
    if (b.shown !== o.show) { b.shown = o.show; b.el.classList.toggle('gone', !o.show); }
    if (!o.show) return;
    if (b.icon !== o.ic) { b.icon = o.ic; b.ic.innerHTML = I(o.ic); }
    if (b.label !== o.t) { b.label = o.t; b.t.textContent = o.t; b.el.setAttribute('aria-label', o.t); }
    const off = !!o.off, act = !!o.act, cd = Math.round(clamp(o.cd || 0, 0, 1) * 60) / 60;
    if (b.off !== off) { b.off = off; b.el.classList.toggle('off', off); }
    if (b.act !== act) { b.act = act; b.el.classList.toggle('act', act); }
    if (b.cd !== cd) { b.cd = cd; b.el.style.setProperty('--cd', cd); b.el.classList.toggle('cool', cd > 0); }
  }
  let full = false, lk0 = -1;
  UI.touchTick = dt => {
    for (const k of ['up', 'down']) { const b = B[k]; b.seen = true; if (b.drop) { b.drop = false; if (!b.ids) T[k] = false; } }
    if (!on) return;
    const ground = hero.mode === 'ground', leaps = hero.D.flight === false, held = !!hero.held, busy = held || hero.slam;
    if (B.atk.ids && !B.atk.threw && !held) { repeatT -= dt; if (repeatT <= 0) { repeatT = .24; G.punch(); } } // hold to keep punching
    look(B.atk, { show: true, ic: held ? 'toss' : hero.D.weapon === 'axe' ? 'axe' : 'fist', t: held ? 'Throw' : 'Attack', act: held });
    look(B.grab, { show: !held && !!UI.canGrab, ic: 'hand', t: 'Grab' });
    look(B.smash, { show: true, ic: 'dash', t: 'Smash', cd: hero.dashCd / .55, off: leaps && !ground && hero.airDash });
    look(B.slam, { show: true, ic: 'down', t: ground ? 'Stomp' : 'Slam', act: hero.slam });
    look(B.dodge, { show: true, ic: 'roll', t: 'Dodge', cd: (hero.dodgeCd || 0) / .7 });
    look(B.up, { show: true, ic: leaps ? 'leap' : 'up', t: leaps ? (hero.leapK > 0 ? 'Release' : 'Leap') : ground ? 'Fly' : 'Up', off: leaps && !ground });
    look(B.down, { show: !leaps && !ground, ic: 'dn', t: 'Down' });
    look(B.boost, { show: true, ic: 'bolt', t: ground || leaps ? 'Sprint' : 'Boost', act: T.boost });
    const lk = leaps ? hero.leapK || 0 : 0;
    if (lk !== lk0) { lk0 = lk; B.up.el.style.setProperty('--lk', (lk * 100).toFixed(1)); B.up.el.classList.toggle('charge', lk > 0); const f = lk >= 1; if (f !== full) { full = f; B.up.el.classList.toggle('full', f); if (f) buzz([20, 30, 20]); } }
    G.abilities.hud().forEach((a, i) => { const b = B['s' + i]; look(b, a ? { show: true, ic: a.icon, t: a.name, cd: a.cd, act: a.active, off: busy && a.name !== 'Reshape' } : { show: false }); });
    layout();
    if (coachT > 0) { coachT -= dt; if (coachT <= 0 || (coachT < 9 && (T.mx || T.mz))) { coachT = 0; root.classList.remove('coached'); hintRotate(); } }
    if (rotT > 0 && (rotT -= dt) <= 0) rot.classList.add('hidden');
  };

  /* =================== showing and hiding =================== */
  let coachT = 0, rotT = 0; const seen = U.store.load('skybreaker.touch', { coach: 0, rot: false });
  UI.applyTouch = () => {
    const t = SB.isTouch(), was = on; on = t && UI.inGame();
    body.classList.toggle('touch', t); body.classList.toggle('coarse', DEV.coarse); body.classList.toggle('playing', UI.inGame());
    root.classList.toggle('hidden', !on);
    if (on !== was) release();
    if (on) { layoutKey = ''; layout(); }
    if (on && !was) {
      if (seen.coach < 3) { seen.coach++; U.store.save('skybreaker.touch', seen); coachT = 12; root.classList.add('coached'); }
    }
    hintRotate(); stageDirty = true;
  };
  function hintRotate() {
    const show = on && coachT <= 0 && DEV.phone && !seen.rot && innerHeight > innerWidth;
    if (!show) { rot.classList.add('hidden'); rotT = 0; } else if (rot.classList.contains('hidden') && !rotT) { rot.classList.remove('hidden'); rotT = 14; }
  }
  rot.addEventListener('click', () => { seen.rot = true; U.store.save('skybreaker.touch', seen); rot.classList.add('hidden'); rotT = 0; });

  // the last input used decides what is on screen, so laptops with a touchscreen can use both
  let flipT = 0;
  function use(t) {
    if (DEV.touch === t || S.touch !== 'auto') { DEV.touch = t; return; }
    DEV.touch = t; clearTimeout(flipT);
    // in menus wait for the click to land first, so nothing moves under the finger
    const go = () => { UI.applyTouch(); if (UI.inGame() && !G.st.paused) return; UI.refresh(); };
    if (UI.inGame() && !G.st.paused) go(); else flipT = setTimeout(go, 350);
  }
  addEventListener('pointerdown', e => use(e.pointerType !== 'mouse'), true);
  addEventListener('pointermove', e => { if (DEV.touch && e.pointerType === 'mouse' && Math.abs(e.movementX) + Math.abs(e.movementY) > 6) use(false); }, true);
  addEventListener('keydown', e => { if (DEV.touch && !DEV.coarse && /^(Key|Digit|Space|Arrow|Shift)/.test(e.code)) use(false); }, true);

  /* =================== audio, auto-pause, rotation, fullscreen =================== */
  const wake = () => { const a = SB.audio; if (!a.ctx) a.init(); else if (a.ctx.state !== 'running' && a.ctx.state !== 'closed') { const r = a.ctx.resume(); if (r && r.catch) r.catch(() => { }); } };
  for (const t of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(t, wake, { capture: true, passive: true });
  const away = () => {
    release();
    if (G.live() && !G.st.paused && G.race.state !== 'done') G.pause();
    if (SB.audio.ctx && SB.audio.ctx.state === 'running') SB.audio.ctx.suspend();
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) away(); else { wake(); resized(); } });
  addEventListener('pagehide', away);

  function resized() { SB.resize(); stageDirty = true; if (on) { layoutKey = ''; layout(); } hintRotate(); }
  addEventListener('resize', () => { release(); resized(); });
  // iOS reports the old size for a moment after turning
  addEventListener('orientationchange', () => { for (const t of [60, 250, 600]) setTimeout(resized, t); });
  if (window.visualViewport) visualViewport.addEventListener('resize', resized);

  const de = document.documentElement, fsOn = () => document.fullscreenElement || document.webkitFullscreenElement;
  const fsReq = de.requestFullscreen || de.webkitRequestFullscreen;
  const app = () => matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone;
  const lock = () => { try { const o = screen.orientation; if (DEV.phone && S.autoFull && o && o.lock) o.lock('landscape').catch(() => { }); } catch (e) { } };
  // called from the Play tap (browsers only allow this inside a tap)
  UI.goFull = () => {
    if (!SB.isTouch() || !DEV.coarse || !S.autoFull) return;
    if (fsOn() || !fsReq || app()) { lock(); return; }
    try { const r = fsReq.call(de, { navigationUI: 'hide' }); if (r && r.then) r.then(lock, () => { }); else lock(); } catch (e) { }
  };
  UI.toggleFull = () => {
    const no = () => DEV.coarse && !fsReq ? UI.toast('Fullscreen', 'Use Share, then Add to Home Screen', 'full') : UI.toast('Fullscreen unavailable', 'This page is not allowed to go full screen here', 'full');
    if (!fsReq) return no();
    try {
      if (fsOn()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else { const r = fsReq.call(de); if (r && r.catch) r.catch(no); }
    } catch (e) { no(); }
  };

  /* =================== framing the 3D view ===================
     Menus on small screens have a free area (the .stage box); the hero is centred and sized inside it.
     In portrait play the view is a bit wider and sits higher, so the hero is not hidden behind the controls. */
  let stage = null, stageDirty = true; const p1 = new U.V3(), p2 = new U.V3();
  UI.onMount = () => {
    stageDirty = true;
  };
  function reveal(s) {
    const r = s && s.parentElement; if (r && r.scrollWidth > r.clientWidth && (s.offsetLeft < r.scrollLeft || s.offsetLeft + s.offsetWidth > r.scrollLeft + r.clientWidth)) r.scrollLeft = s.offsetLeft - r.offsetLeft - 60;
  }
  UI.viewTick = inGame => {
    if (stageDirty) {
      stageDirty = false; stage = null; if (!$('#menu').classList.contains('hidden')) for (const q of ['.roster .on', '.subtabs .on']) reveal($('#menu ' + q)); const e = !inGame && $('#menu .stage');
      if (e) { const r = e.getBoundingClientRect(), sc = $('#screen'); if (r.width > 40 && r.height > 40) stage = { x: r.left + r.width / 2, y: r.top + sc.scrollTop + r.height / 2, w: r.width, h: r.height }; }
    }
    const w = innerWidth, h = innerHeight;
    if (inGame) {
      if (on && h > w) { SB.frameView(.84, 0, Math.round(-h * .075)); de.style.setProperty('--aim', px(-h * .075)); } else { SB.frameView(); de.style.setProperty('--aim', '0px'); }
      return;
    }
    if (!stage || !hero.model) { SB.frameView(); return; }
    SB.frameView(); cam.updateMatrixWorld();
    const md = hero.model, home = G.st.view === 'home', o = hero.pos;
    p1.set(o.x, o.y + (md.headY || .7) + .2 * (md.height || 1.9) * (home ? 1.5 : 1), o.z).project(cam); p2.set(o.x, o.y + (md.footY || -1) - .12, o.z).project(cam);
    const y1 = (1 - p1.y) / 2 * h, y2 = (1 - p2.y) / 2 * h, cx = (p1.x + p2.x + 2) / 4 * w, z = clamp(Math.min(stage.h * .97 / (y2 - y1), stage.w / ((y2 - y1) * .5)), .45, 1.8);
    if (!isFinite(z)) return;
    SB.frameView(z, stage.x - w / 2 - (cx - w / 2) * z, stage.y - h / 2 - ((y1 + y2) / 2 - h / 2) * z);
  };

  /* =================== help =================== */
  UI.touchHelp = () => {
    const D = hero.D, leaps = D.flight === false, a = G.abilities.hud().filter(Boolean);
    const rows = [
      ['stick', 'Stick', 'Move. A small push walks, a full push runs or flies where you look.'],
      ['bolt', 'Boost', 'Push the stick past its ring, or tap Boost to keep it on.'],
      ['drag', 'Look', 'Drag anywhere else on the screen. You can start on a button, too.'],
      ['fist', 'Attack', 'Tap for a punch, hold for a combo. While you carry something it throws.'],
      ['hand', 'Grab', 'Appears next to cars, people, walls and the street.'],
      ['dash', 'Smash', 'Dash straight through what you are looking at.'],
      ['down', 'Slam / Stomp', 'Dive into the ground from the air, or stomp while standing.'],
      ['roll', 'Dodge', 'Rolls the way the stick points, left or right.'],
      ['up', 'Fly, Up and Down', 'Hold to take off, rise or descend.'],
      ['leap', 'Leap (Grimhorn)', 'Hold to charge until the ring is full, let go to jump. Point the stick to aim it.'],
      [a[0] ? a[0].icon : 'burst', 'Hero powers', a.length ? `${D.name}: ${a.map(x => x.name).join(', ')}. The shade shows the time left.` : 'Other heroes have three powers of their own.'],
      ['pause', 'Pause', 'Switch hero, rebuild the city or change settings.'],
    ];
    if (!leaps) rows.push(rows.splice(9, 1)[0]);
    return `<div class="thelp">${rows.map(([i, l, d]) => `<div class="r"><span class="ic">${I(i)}</span><div><div class="n">${l}</div><div class="d">${d}</div></div></div>`).join('')}</div>`;
  };
  UI.applyTouch();
})();

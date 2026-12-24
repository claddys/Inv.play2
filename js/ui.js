/* Skybreaker — interface: modular menu screens, HUD, toasts.  Touch controls and phone support: touch.js */
(() => {
  const SB = window.SB, U = SB.U, A = SB.A;
  const { clamp } = U;
  const UI = SB.UI = {};
  const prof = SB.profile;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = n => Math.round(n).toLocaleString('en-US');
  const fmtT = t => { const m = Math.floor(t / 60), s = t - m * 60; return (m ? m + ':' + (s < 10 ? '0' : '') : '') + s.toFixed(2); };
  const fmtDur = s => { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? `${h}h ${m}m` : `${m}m ${Math.floor(s % 60)}s`; };
  const FN = () => (SB.FACTION && SB.FACTION.name) || 'Flaxan'; // the invaders' name
  const pad = n => String(n).padStart(2, '0');
  // hero stats: {strength, speed, durability, power, intelligence} on 1-10 (older rosters used an array of three 0-100 values)
  const STAT_ORDER = ['strength', 'speed', 'durability', 'power', 'intelligence'];
  const statRows = D => Array.isArray(D.stats) ? D.stats.map((v, k) => [['Speed', 'Strength', 'Power'][k], v, 100])
    : STAT_ORDER.filter(k => D.stats && D.stats[k] != null).map(k => [k[0].toUpperCase() + k.slice(1), D.stats[k], 10]);
  const level = xp => Math.floor(Math.sqrt(xp / 500)) + 1;
  const lvlProg = xp => { const L = level(xp), a = 500 * (L - 1) ** 2, b = 500 * L * L; return (xp - a) / (b - a); };
  UI.thumbs = { portraits: [] };

  /* ---------- icons ---------- */
  const P = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
    play: '<path d="M7 4l13 8-13 8z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
    star: '<path d="M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z"/>',
    trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0z"/><path d="M17 5h3v2a4 4 0 01-4 4M7 5H4v2a4 4 0 004 4"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    news: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/>',
    keys: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    back: '<path d="M15 6l-6 6 6 6"/>',
    next: '<path d="M9 6l6 6-6 6"/>',
    axe: '<path d="M5 21L15 7M12 4c4-2 8 0 9 4-3 0-5 1-7 4-1-3-3-5-2-8z"/>',
    spin: '<path d="M20 12a8 8 0 11-3-6.2M20 3v5h-5"/>',
    burst: '<path d="M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3"/>',
    tower: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/>',
    crack: '<path d="M13 2l-3 7 4 3-5 4 2 6"/>',
    dome: '<path d="M3 19a9 9 0 0118 0zM12 10v9M7 12l3 7M17 12l-3 7"/>',
    well: '<circle cx="12" cy="12" r="2.5"/><path d="M12 4a8 8 0 018 8M12 20a8 8 0 01-8-8"/>',
    beam: '<path d="M3 21L14 10M14 10l1-6 5 5-6 1M8 21l4-4"/>',
    meteor: '<circle cx="8" cy="16" r="5"/><path d="M12 11l8-8M14 15l6-6M8 9l6-6"/>',
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    fist: '<path d="M7 11V7a2 2 0 014 0v3M11 10V6a2 2 0 014 0v4M15 10V8a2 2 0 014 0v6a7 7 0 01-7 7h-1a6 6 0 01-6-6v-2a2 2 0 014 0"/>',
    hand: '<path d="M18 11V6a2 2 0 00-4 0M14 10V4a2 2 0 00-4 0v2M10 10.5V6a2 2 0 00-4 0v8a8 8 0 0016 0v-2a2 2 0 00-4 0"/>',
    down: '<path d="M12 3v14M6 11l6 6 6-6M4 21h16"/>',
    wind: '<path d="M3 8h11a3 3 0 10-3-3M3 12h16a3 3 0 11-3 3M3 16h8"/>',
    flag: '<path d="M5 21V4M5 4h12l-2 4 2 4H5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    city: '<path d="M3 21V9l5-3v15M8 21V3h8v18M16 21V11l5 2v8M2 21h20"/>',
    car: '<path d="M5 16l1.5-5h11L19 16M3 16h18v3H3z"/><circle cx="7.5" cy="19" r="1.5"/><circle cx="16.5" cy="19" r="1.5"/>',
    ppl: '<circle cx="9" cy="7" r="3"/><path d="M3 21c0-4 3-6 6-6s6 2 6 6M16 4a3 3 0 010 6M21 21c0-3-1.5-5-4-6"/>',
    cube: '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 22V12M3 7l9 5 9-5"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
    check: '<path d="M4 12l5 5L20 6"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    redo: '<path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7"/>',
    exit: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
    speed: '<path d="M12 14l4-4M3.5 17a9 9 0 1117 0"/>',
    up: '<path d="M5 13l7-7 7 7M5 20l7-7 7 7"/>',
    dn: '<path d="M5 4l7 7 7-7M5 11l7 7 7-7"/>',
    leap: '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M4 21c3-4 13-4 16 0"/>',
    dash: '<path d="M4 5l7 7-7 7M12 5l7 7-7 7"/>',
    toss: '<circle cx="17" cy="7" r="4"/><path d="M3 20c1-5 4-9 8-11M3 13c1-2 2-3 4-5M9 21c0-3 2-6 4-8"/>',
    roll: '<path d="M5 12a7 7 0 1112 5M5 12l-3-3M5 12l3-3"/><circle cx="12" cy="12" r="1.5"/>',
    stick: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/>',
    drag: '<path d="M3 12h18M6 9l-3 3 3 3M18 9l3 3-3 3M12 5v2M12 17v2"/>',
    rotate: '<rect x="8" y="3" width="8" height="13" rx="1.5"/><path d="M4 15c0 4 4 6 9 6M10 18.5l3 2.5-3 2.5"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    arrow: '<path d="M12 2l8 18-8-5-8 5z" fill="currentColor"/>',
  };
  const I = (n, cls = 'i') => `<svg class="${cls}" viewBox="0 0 24 24">${P[n] || ''}</svg>`;
  UI.icon = I;
  const LOGO = `<div class="logo"><svg viewBox="0 0 40 40"><path d="M20 3l15 8-15 26L5 11z" fill="#f4b62e"/><path d="M20 10l8 4-8 14-8-14z" fill="#0b1530"/></svg><span>SKY<b>BREAKER</b></span></div>`;
  UI.LOGO = LOGO;

  /* ---------- small components ---------- */
  const C = UI.C = {
    tabs(items, active, attr = 'data-tab', cls = 'stab') {
      return items.map(([id, label, ic]) => `<button class="${cls}${id === active ? ' on' : ''}" ${attr}="${id}">${ic ? I(ic) : ''}<span>${label}</span></button>`).join('');
    },
    // settings field: {type:'seg'|'range'|'toggle', key, label, desc, opts:[[v,label]], min,max,step, fmt}
    field(f) {
      const v = SB.settings[f.key];
      let ctl = '';
      if (f.type === 'seg') ctl = `<div class="seg">${f.opts.map(([o, l]) => `<button data-set="${f.key}" data-val="${o}" class="${String(v) === String(o) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
      else if (f.type === 'toggle') ctl = `<button class="tgl${v ? ' on' : ''}" data-tgl="${f.key}" aria-label="${esc(f.label)}"></button>`;
      else ctl = `<div class="rng"><input type="range" data-rng="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}" value="${v}"><output>${f.fmt(v)}</output></div>`;
      return `<div class="field"><div><div class="fl">${f.label}</div>${f.desc ? `<div class="fd">${f.desc}</div>` : ''}</div>${ctl}</div>`;
    },
    keyrow(label, keys) { return `<div class="k"><span>${label}</span><span>${keys.map(k => `<kbd>${k}</kbd>`).join('')}</span></div>`; },
  };
  const pct = v => Math.round(v * 100) + '%';
  const skyOpts = (list, fallback) => (list && list.length ? list : fallback).map(v => [v, v[0].toUpperCase() + v.slice(1)]);
  const SETTINGS = {
    world: [
      { type: 'seg', key: 'weather', label: 'Weather', desc: 'Clouds, rain and storms over the city.', get opts() { return skyOpts(SB.Sky && SB.Sky.weathers, ['clear']); } },
      { type: 'seg', key: 'time', label: 'Time of day', desc: 'Sun position, light colour, street and window lights.', get opts() { return skyOpts(SB.Sky && SB.Sky.times, ['day']); } },
    ],
    graphics: [
      { type: 'seg', key: 'quality', label: 'Quality preset', desc: 'Resolution, shadow detail and view distance.', opts: [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']] },
      { type: 'toggle', key: 'shadows', label: 'Shadows', desc: 'Sun shadows from buildings, cars and heroes.' },
      { type: 'range', key: 'renderScale', label: 'Render scale', min: .5, max: 1.5, step: .05, fmt: pct },
      { type: 'range', key: 'drawDist', label: 'View distance', min: .6, max: 1.3, step: .05, fmt: pct },
      { type: 'range', key: 'particles', label: 'Particles', desc: 'Smoke, fire and dust amount.', min: .25, max: 1, step: .05, fmt: pct },
      { type: 'toggle', key: 'speedFx', label: 'Speed lines', desc: 'Streaks at the screen edge at high speed.' },
    ],
    audio: [
      { type: 'range', key: 'master', label: 'Master volume', min: 0, max: 1, step: .05, fmt: pct },
      { type: 'range', key: 'sfx', label: 'Effects', desc: 'Impacts, explosions, sonic booms.', min: 0, max: 1, step: .05, fmt: pct },
      { type: 'range', key: 'wind', label: 'Wind rush', desc: 'Air noise that rises with speed.', min: 0, max: 1, step: .05, fmt: pct },
    ],
    controls: [
      { type: 'range', key: 'sens', label: 'Look sensitivity', min: .3, max: 2.5, step: .05, fmt: v => v.toFixed(2) + 'x' },
      { type: 'toggle', key: 'invertY', label: 'Invert vertical look' },
      { type: 'seg', key: 'touch', label: 'Touch controls', desc: 'On-screen stick and buttons.', opts: [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']] },
    ],
    // shown inside the Controls tab on devices with a touchscreen
    touch: [
      { type: 'range', key: 'touchSens', label: 'Touch look speed', desc: 'How far the camera turns when you drag.', min: .4, max: 2.5, step: .05, fmt: v => v.toFixed(2) + 'x' },
      { type: 'range', key: 'touchSize', label: 'Button size', min: .85, max: 1.4, step: .05, fmt: pct },
      { type: 'range', key: 'touchAlpha', label: 'Button opacity', min: .3, max: 1, step: .05, fmt: pct },
      { type: 'toggle', key: 'lefty', label: 'Left-handed layout', desc: 'Stick on the right, buttons on the left.' },
      { type: 'toggle', key: 'haptics', label: 'Vibration', desc: 'A short buzz on button presses, where the device supports it.' },
      { type: 'toggle', key: 'autoFull', label: 'Fullscreen when playing', desc: 'Phones also turn to landscape, where the browser allows it.' },
    ],
    camera: [
      { type: 'range', key: 'fov', label: 'Field of view', min: 55, max: 95, step: 1, fmt: v => v + '°' },
      { type: 'range', key: 'camDist', label: 'Camera distance', min: .6, max: 1.8, step: .05, fmt: pct },
      { type: 'range', key: 'shake', label: 'Screen shake', min: 0, max: 1.5, step: .05, fmt: pct },
    ],
  };
  const KEYS = [['Fly', ['W', 'A', 'S', 'D']], ['Look / steer', ['Mouse']], ['Rise / descend', ['Space', 'C']], ['Boost', ['Shift']], ['Grab / throw', ['E', 'LMB']],
    ['Smash dash', ['Q', 'RMB']], ['Ground slam', ['F']], ['Switch hero', ['1', '2', '3', '4']], ['Rebuild city', ['R']], ['Pause', ['Esc']]];
  UI.KEYS = KEYS;
  // the hero controller publishes the live control list (it knows the roster size and its own moves)
  const keys = () => (SB.G && SB.G.CONTROLS) || KEYS;
  const UPDATES = [
    { v: '4.0', tag: (SB.FACTION ? SB.FACTION.name : 'Flaxan') + ' Invasion', date: 'Dec 2026', items: ['New mode, ' + (SB.FACTION ? SB.FACTION.name : 'Flaxan') + ' Invasion: destroy five landed ships, break the shield and bring down the mothership',
      'Special abilities: every hero except Vanguard has three of their own, and Grimhorn leaps over towers instead of flying',
      'Play on your phone: new touch controls and menus that fit any screen',
      'New animations for fighting, flying, landing, lifting, getting hit and getting back up', 'Heroes redrawn in an inked comic style'] },
    { v: '3.0', tag: 'Living city', date: 'Dec 2026', items: ['Six heroes with new detailed models: Vanguard, Warden, Prism, Torrak, Malgrim and Grimhorn, each with five stats and their own finisher',
      'A city 1.6 km across: downtown towers, a central park with a pond, a waterfront with a pier and beach, a port, parking lots, a stadium and an elevated metro',
      'Real destruction: towers lean and topple into their neighbours, holes stay in the ground where you tear it up, slams leave craters, and debris piles up',
      'Run on streets and rooftops, punch combos, dodge rolls, timed throws and weightier flight that differs per hero',
      'Walking crowds that react to you, more vehicle types, trains, boats, and traffic that stops at working traffic lights',
      'Weather (clear to storm) and time of day in the new World settings tab'] },
    { v: '2.0', tag: 'Big rebuild', date: 'Dec 2026', items: ['Brand new menus: Home, Play, Character, Settings and Extras', 'Racing mode: fly through 12 rings against the clock and earn medals',
      'New hero: Vanguard. Rebuilt models for every hero, with outlines and capes', 'Detailed buildings: glass towers, offices, brick storefronts, stone and modern blocks, with damage on the walls',
      'Sedans, SUVs, vans and buses; trees, lamps, traffic lights, benches and hydrants you can flatten', 'Fixed the flickering ground and shimmering shadows',
      'Achievements, statistics, combo multiplier, minimap and speedometer', 'Graphics, audio, control and camera settings'] },
    { v: '1.0', tag: 'Launch', date: 'Dec 2026', items: ['Fly, hover and smash through a fully destructible city', 'Pick up cars, people and chunks of the street', 'Buildings collapse when you knock out their supports'] },
  ];

  /* ---------- shell ---------- */
  const menu = $('#menu'), hud = $('#hud'), modal = $('#modal'), toasts = $('#toasts'), touch = $('#touch'); // #touch belongs to touch.js
  const NAV = [['home', 'Home', 'home'], ['play', 'Play', 'play'], ['character', 'Character', 'user'], ['settings', 'Settings', 'gear'], ['extras', 'Extras', 'star']];
  let cur = null, stack = [], inGame = false;
  UI.state = { charIdx: prof.hero, setTab: 'graphics', exTab: 'achievements' };

  function pcard() {
    const L = level(prof.xp), av = UI.thumbs.portraits[prof.hero];
    return `<div class="pcard"><div class="av" style="${av ? `background-image:url(${av})` : ''}"></div><div><div class="nm">${esc(prof.name)}</div><div class="lv">LEVEL ${L} · ${fmt(prof.xp)} XP</div><div class="xpbar"><i style="width:${(lvlProg(prof.xp) * 100).toFixed(1)}%"></i></div></div></div>`;
  }
  function shell(name, body) {
    const top = inGame ? `<div class="topbar">${LOGO}<div style="margin-left:auto"></div></div>` :
      `<div class="topbar">${LOGO}<nav class="tabs">${C.tabs(NAV, name, 'data-nav', 'tab')}</nav>${pcard()}</div>`;
    const foot = name === 'home' && !inGame ? `<div class="footer">${I('star')} <span>v4.0</span></div>` : `<div class="footer back"><button data-back><kbd>Esc</kbd>${I('back', 'i tc')} Back</button></div>`;
    return top + `<div id="screen">${body}</div>` + foot;
  }

  /* ---------- screens (each: view for the 3D backdrop, cls for the shade, render() → html, bind(el)) ---------- */
  const S = UI.screens = {};
  const hero = () => A.HEROES[prof.hero];

  S.home = {
    view: 'home',
    render() {
      const D = hero(), n = A.HEROES.length, T = UI.thumbs;
      const best = prof.best.race ? fmtT(prof.best.race) + 's' : '—';
      return `<div class="home"><div class="stage"></div>
        <div class="news panel"><div class="lbl" style="display:flex;gap:8px;align-items:center;color:var(--gold)">${I('news')} News &amp; updates</div>
          ${UPDATES[0].items.slice(0, 3).map(t => `<div class="it"><div class="dot"></div><div><div class="tt">${esc(t.split(':')[0])}</div>${t.includes(':') ? `<div class="ds">${esc(t.split(':')[1])}</div>` : ''}</div></div>`).join('')}
          <button class="btn ghost sm" data-go="extras" data-extab="updates" style="margin-top:6px">All updates</button></div>
        <div class="nameplate"><div><div class="ct"><b>${pad(prof.hero + 1)}</b> / ${pad(n)}</div><div class="nm">${esc(D.name)}</div><div class="rl">${esc(D.role)}</div></div>
          <div class="arrows"><button class="arw" data-hero="-1" aria-label="Previous hero">${I('back')}</button><button class="arw" data-hero="1" aria-label="Next hero">${I('next')}</button></div></div>
        <div class="modes three">
          <button class="mode inv" data-start="invasion"><div class="th" style="${T.invasion ? `background-image:url(${T.invasion})` : ''}"></div><span class="tag">DEFEND THE CITY</span>
            <div class="bd"><div><div class="t">${esc(FN())} invasion</div><div class="d">Destroy their rocket cores, then the mothership.</div>
            <div class="meta"><span>Best time <b>${prof.best.invasion ? fmtDur(prof.best.invasion) : '—'}</b></span></div></div><span class="btn">${I('play')} Play</span></div></button>
          <button class="mode" data-start="sandbox"><div class="th" style="${T.sandbox ? `background-image:url(${T.sandbox})` : ''}"></div><span class="tag">FREE ROAM</span>
            <div class="bd"><div><div class="t">Sandbox</div><div class="d">Fly, destroy and explore the city freely.</div>
            <div class="meta"><span>Best score <b>${fmt(prof.best.score)}</b></span></div></div><span class="btn">${I('play')} Play</span></div></button>
          <button class="mode" data-start="race"><div class="th" style="${T.race ? `background-image:url(${T.race})` : ''}"></div><span class="tag">TIME TRIAL</span>
            <div class="bd"><div><div class="t">Racing</div><div class="d">Blast through 12 sky rings as fast as you can.</div>
            <div class="meta"><span>Best time <b>${best}</b></span></div></div><span class="btn">${I('play')} Play</span></div></button>
        </div>
        <div class="tiles">
          ${[['character', 'user', 'Characters', 'Pick your hero'], ['settings', 'gear', 'Settings', 'Graphics, audio, camera'], ['controls', 'keys', 'Controls', 'Keys and powers'],
            ['achievements', 'trophy', 'Achievements', `${Object.keys(prof.ach).length} / ${SB.G.ACH.length} unlocked`], ['stats', 'chart', 'Statistics', 'Your career'], ['fullscreen', 'full', 'Fullscreen', 'Toggle full screen']]
          .map(([id, ic, t, d]) => `<button class="tile" data-tile="${id}"><span class="ic">${I(ic)}</span><span><div class="tt">${t}</div><div class="ds">${d}</div></span></button>`).join('')}
        </div></div>`;
    },
    bind(el) {
      el.addEventListener('click', e => {
        const h = e.target.closest('[data-hero]');
        if (h) { const n = A.HEROES.length; SB.G.setHero((prof.hero + +h.dataset.hero + n) % n); UI.refresh(); }
      });
    }
  };

  S.play = {
    view: 'play',
    render() {
      const T = UI.thumbs, m = SB.G.race.medals;
      const best = prof.best.race, medal = !best ? null : best <= m[0] ? 'gold' : best <= m[1] ? 'silver' : best <= m[2] ? 'bronze' : null;
      return `<div class="play three">
        <div class="pcardx panel inv"><div class="th" style="${T.invasion ? `background-image:url(${T.invasion})` : ''}"></div><div class="bd">
          <div><div class="lbl" style="color:var(--inv)">Defend the city</div><div class="t">${esc(FN())} invasion</div></div>
          <ul><li>${I('burst')} Five ships land around the city. Destroy the rocket core in each one</li><li>${I('dome')} That drops the shield around the mothership. Then take out its core</li>
          <li>${I('ppl')} Fight warriors, fighters and battleships. Cores left alone launch strikes on the city</li></ul>
          <div class="go"><div class="best">Best time<br><b>${prof.best.invasion ? fmtDur(prof.best.invasion) : '—'}</b></div><button class="btn" data-start="invasion">${I('play')} Defend</button></div></div></div>
        <div class="pcardx panel"><div class="th" style="${T.sandbox ? `background-image:url(${T.sandbox})` : ''}"></div><div class="bd">
          <div><div class="lbl" style="color:var(--gold)">Free roam</div><div class="t">Sandbox</div></div>
          <ul><li>${I('city')} A whole city to tear apart, block by block</li><li>${I('hand')} Lift cars, buses, people, building chunks and the street itself</li>
          <li>${I('bolt')} Break the sound barrier, chain explosions, build combos</li><li>${I('redo')} <span class="kb">Press R to rebuild the city any time</span><span class="tc">Rebuild the city any time from the pause menu</span></li></ul>
          <div class="go"><div class="best">Best score<br><b>${fmt(prof.best.score)}</b></div><button class="btn" data-start="sandbox">${I('play')} Start sandbox</button></div></div></div>
        <div class="pcardx panel"><div class="th" style="${T.race ? `background-image:url(${T.race})` : ''}"></div><div class="bd">
          <div><div class="lbl" style="color:var(--gold)">Time trial</div><div class="t">Racing</div></div>
          <ul><li>${I('flag')} Fly through 12 rings in order, between and over the towers</li><li>${I('speed')} Boost hard and cut corners. Every hero has their own pace</li></ul>
          <div class="medals">${['gold', 'silver', 'bronze'].map((k, i) => `<div class="medal"><div class="v"><span class="m ${k}"></span>${m[i]}s</div><div class="lbl">${k}</div></div>`).join('')}</div>
          <div class="go"><div class="best">Best time<br><b>${best ? fmtT(best) + 's' : '—'}</b> ${medal ? `<span class="m ${medal}" style="width:14px;height:14px;border-radius:50%;display:inline-block"></span>` : ''}</div>
          <button class="btn" data-start="race">${I('play')} Start race</button></div></div></div>
      </div>`;
    }
  };

  S.character = {
    view: 'character', cls: 'char',
    render() {
      const i = UI.state.charIdx, D = A.HEROES[i], n = A.HEROES.length, sel = i === prof.hero;
      const stats = statRows(D);
      return `<div class="charx"><div class="stage"></div>
        <div class="roster">${A.HEROES.map((h, k) => `<button class="rcard${k === i ? ' on' : ''}" data-pick="${k}">
          <div class="pt" style="${UI.thumbs.portraits[k] ? `background-image:url(${UI.thumbs.portraits[k]})` : `background:${h.suit}`}"></div>
          <div><div class="n">${esc(h.name)}</div><div class="r">${esc(h.role)}</div>${k === prof.hero ? '<div class="sel">● SELECTED</div>' : ''}</div><span class="num">${pad(k + 1)}</span></button>`).join('')}</div>
        <div class="cinfo panel">
          <div class="ct"><b>${pad(i + 1)}</b> / ${pad(n)}</div>
          <div><div class="nm">${esc(D.name)}</div><div class="rl">${esc(D.role)}</div></div>
          ${D.tagline ? `<div class="tag">“${esc(D.tagline)}”</div>` : ''}
          <p>${esc(D.blurb)}</p>
          ${stats.map(([l, v, m]) => `<div class="stat"><span>${l}</span><div class="bar"><i style="width:${(v / m * 100).toFixed(0)}%"></i></div><span>${v}${m === 10 ? '<small>/10</small>' : ''}</span></div>`).join('')}
          <div class="lbl" style="margin-top:4px">Signature powers</div>
          <ul class="abil">${D.abilities.map(a => `<li>${I('bolt')} ${esc(a)}</li>`).join('')}</ul>
          <div class="row"><button class="btn" data-select ${sel ? 'disabled' : ''}>${sel ? I('check') + ' Selected' : 'Select ' + esc(D.name)}</button>
          <button class="btn ghost" data-go="play">${I('play')} Play</button></div>
        </div></div>`;
    },
    enter() { UI.state.charIdx = prof.hero; },
    leave() { if (SB.G.hero.idx !== prof.hero) SB.G.setHero(prof.hero); },
    bind(el) {
      el.addEventListener('click', e => {
        const p = e.target.closest('[data-pick]');
        if (p) { UI.state.charIdx = +p.dataset.pick; SB.G.setHero(UI.state.charIdx, true); SB.audio.ui(); UI.refresh(); }
        if (e.target.closest('[data-select]')) { SB.G.setHero(UI.state.charIdx); SB.audio.ui(); UI.refresh(); }
      });
    }
  };

  S.settings = {
    view: 'home', cls: 'dim',
    render() {
      const t = UI.state.setTab;
      let body = SETTINGS[t].filter(f => f.key !== 'sens' || !SB.isTouch()).map(C.field).join('');
      if (t === 'controls') {
        const tch = SB.isTouch();
        if (tch || SB.device.hasTouch) body += `<div class="lbl" style="margin:18px 0 4px">Touch</div>${SETTINGS.touch.map(C.field).join('')}`;
        if (tch) body += `<div class="lbl" style="margin:18px 0 4px">On-screen controls</div>${UI.touchHelp()}`;
        else body += `<div class="lbl" style="margin:18px 0 4px">Keyboard &amp; mouse</div><div class="keys">${keys().map(([l, k]) => C.keyrow(l, k)).join('')}</div>`;
      }
      return `<div class="sheet panel"><div class="hd"><h2 class="h"><small>OPTIONS</small>Settings</h2></div>
        <div class="subtabs">${C.tabs([['graphics', 'Graphics', 'full'], ['world', 'World', 'city'], ['audio', 'Audio', 'wind'], ['controls', 'Controls', 'keys'], ['camera', 'Camera', 'user']], t)}</div>
        <div class="bd">${body}</div>
        <div class="ft"><button class="btn ghost sm" data-reset>Reset to defaults</button></div></div>`;
    },
    bind(el) {
      el.addEventListener('click', e => {
        const tb = e.target.closest('[data-tab]'); if (tb) { UI.state.setTab = tb.dataset.tab; UI.refresh(); return; }
        const sg = e.target.closest('[data-set]');
        if (sg) { const k = sg.dataset.set, d = SB.DEFAULTS[k]; set(k, typeof d === 'number' ? +sg.dataset.val : sg.dataset.val); UI.refresh(); return; }
        const tg = e.target.closest('[data-tgl]'); if (tg) { set(tg.dataset.tgl, !SB.settings[tg.dataset.tgl]); UI.refresh(); return; }
        if (e.target.closest('[data-reset]')) { Object.assign(SB.settings, SB.DEFAULTS); set(); UI.refresh(); }
      });
      el.addEventListener('input', e => {
        const r = e.target.closest('[data-rng]'); if (!r) return;
        const k = r.dataset.rng, f = Object.values(SETTINGS).flat().find(x => x.key === k);
        set(k, +r.value); r.nextElementSibling.textContent = f.fmt(+r.value); paintRange(r);
      });
      $$('input[type=range]', el).forEach(paintRange);
    }
  };
  function paintRange(r) { r.style.setProperty('--p', ((r.value - r.min) / (r.max - r.min) * 100) + '%'); }
  function set(k, v) {
    if (k) SB.settings[k] = v;
    SB.saveSettings(); SB.applySettings(); UI.applyTouch();
  }

  S.extras = {
    view: 'home', cls: 'dim',
    render() {
      const t = UI.state.exTab, ACH = SB.G.ACH, got = Object.keys(prof.ach).length, st = prof.stats;
      let body = '';
      if (t === 'achievements') body = `<div class="achs">${ACH.map(a => { const on = !!prof.ach[a.id]; return `<div class="ach${on ? ' on' : ''}"><div class="ic">${I(on ? 'trophy' : 'lock')}</div><div><div class="n">${esc(a.name)}</div><div class="d">${esc(a.desc)}</div></div></div>`; }).join('')}</div>`;
      else if (t === 'stats') {
        const box = (l, v, u = '') => `<div class="sbox"><div class="lbl">${l}</div><div class="v">${v}${u ? `<small>${u}</small>` : ''}</div></div>`;
        body = `<div class="stats">${box('Level', level(prof.xp))}${box('Total points', fmt(st.points))}${box('Buildings toppled', fmt(st.towers))}${box('Blocks smashed', fmt(st.blocks))}
          ${box('Cars wrecked', fmt(st.cars))}${box('People lifted', fmt(st.people))}${box('Things thrown', fmt(st.throws))}${box('Ground slams', fmt(st.slams))}
          ${box('Top speed', fmt(st.topSpeed), 'km/h')}${box('Time in the air', fmtDur(st.flight))}${box('Races finished', fmt(st.races))}${box('Best race', prof.best.race ? fmtT(prof.best.race) : '—', prof.best.race ? 's' : '')}
          ${box('Best sandbox score', fmt(prof.best.score))}${box('Invasions won', fmt(st.invWins || 0))}${box('Best invasion', prof.best.invasion ? fmtDur(prof.best.invasion) : '—')}${box('Best invasion score', fmt(prof.best.invasionScore || 0))}${box('Warriors defeated', fmt(st.warriors || 0))}${box('Achievements', got + ' / ' + ACH.length)}</div>`;
      } else body = UPDATES.map(u => `<div class="upd"><div class="vv"><b>Version ${u.v}</b><span>${esc(u.tag)}</span><em>${u.date}</em></div><ul>${u.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('');
      return `<div class="sheet panel"><div class="hd"><h2 class="h"><small>MORE</small>Extras</h2>
        <div class="prog">${got} / ${ACH.length}<div class="xpbar"><i style="width:${got / ACH.length * 100}%"></i></div></div></div>
        <div class="subtabs">${C.tabs([['achievements', 'Achievements', 'trophy'], ['stats', 'Statistics', 'chart'], ['updates', 'Updates', 'news']], t)}</div>
        <div class="bd">${body}</div></div>`;
    },
    bind(el) { el.addEventListener('click', e => { const tb = e.target.closest('[data-tab]'); if (tb) { UI.state.exTab = tb.dataset.tab; UI.refresh(); } }); }
  };

  /* ---------- navigation ---------- */
  function mount(name) {
    const s = S[name];
    menu.className = `${s.cls || ''} s-${name}${inGame ? ' ingame' : ''}`;
    menu.innerHTML = shell(name, s.render());
    if (s.bind) s.bind($('#screen', menu));
    SB.G.setView(s.view || 'home');
    if (UI.onMount) UI.onMount();
  }
  UI.show = (name, push = true) => {
    if (cur && cur !== name && S[cur].leave) S[cur].leave();
    if (push && cur && cur !== name) stack.push(cur);
    if (cur !== name && S[name].enter) S[name].enter();
    cur = name;
    menu.classList.remove('hidden');
    mount(name);
  };
  const SCROLL = ['#screen', '.sheet', '#screen .bd', '.subtabs', '.roster', '.cinfo'];
  UI.refresh = () => { if (cur && !menu.classList.contains('hidden')) {
    // keep every scrolling part where it was
    const at = SCROLL.map(q => { const e = $(q, menu); return e ? [e.scrollTop, e.scrollLeft] : [0, 0]; });
    mount(cur); SCROLL.forEach((q, i) => { const e = $(q, menu); if (e) { e.scrollTop = at[i][0]; e.scrollLeft = at[i][1]; } });
  } };
  UI.showMenu = (name = 'home') => {
    inGame = false; stack = []; cur = null;
    hud.classList.add('hidden'); touch.classList.add('hidden'); closeModal();
    UI.show(name, false);
  };
  UI.isOverlay = () => !menu.classList.contains('hidden') || modal.dataset.kind === 'controls';
  UI.back = () => {
    if (!modal.classList.contains('hidden') && modal.dataset.kind !== 'results') { if (modal.dataset.kind === 'controls' && inGame) { UI.showPause(); return; } if (!inGame) { closeModal(); return; } }
    if (inGame) { if (!menu.classList.contains('hidden')) { menu.classList.add('hidden'); if (S[cur] && S[cur].leave) S[cur].leave(); cur = null; UI.showPause(); } return; }
    if (stack.length) UI.show(stack.pop(), false);
    else if (cur !== 'home') UI.show('home', false);
  };
  menu.addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.nav) { SB.audio.ui(); stack = []; UI.show(t.dataset.nav, false); if (t.dataset.nav !== 'home') stack = ['home']; return; }
    if (t.dataset.start) { SB.audio.init(); SB.audio.ui(); UI.goFull(); t.dataset.start === 'race' ? SB.G.startRace() : t.dataset.start === 'invasion' ? SB.G.startInvasion() : SB.G.startSandbox(); return; }
    if (t.dataset.go) { SB.audio.ui(); if (t.dataset.extab) UI.state.exTab = t.dataset.extab; UI.show(t.dataset.go); return; }
    if (t.hasAttribute('data-back')) { SB.audio.ui(); UI.back(); return; }
    const tile = t.dataset.tile;
    if (tile) {
      SB.audio.ui();
      if (tile === 'character' || tile === 'settings') UI.show(tile);
      else if (tile === 'achievements' || tile === 'stats') { UI.state.exTab = tile; UI.show('extras'); }
      else if (tile === 'controls') UI.controls();
      else if (tile === 'fullscreen') UI.toggleFull();
    }
  });

  /* ---------- modal: pause, controls, results ---------- */
  function openModal(kind, html) { UI.releaseTouch(); modal.dataset.kind = kind; modal.innerHTML = html; modal.classList.remove('hidden'); }
  function closeModal() { modal.classList.add('hidden'); modal.innerHTML = ''; modal.dataset.kind = ''; }
  UI.openModal = openModal; UI.fmt = fmt; UI.fmtDur = fmtDur;
  UI.showPause = () => {
    menu.classList.add('hidden');
    const race = SB.G.st.mode === 'race', inv = SB.G.st.mode === 'invasion', tch = SB.isTouch();
    openModal('pause', `<div class="dlg panel"><h2 class="h"><small>${race ? 'RACING' : inv ? esc(FN().toUpperCase()) + ' INVASION' : 'SANDBOX'}</small>Paused</h2>
      <button class="btn" data-m="resume">${I('play')} Resume</button>
      ${tch ? `<div class="hswitch" aria-label="Switch hero">${A.HEROES.map((h, i) => `<button data-m="hero" data-i="${i}" class="${i === SB.G.hero.idx ? 'on' : ''}" ${race && h.flight === false ? 'disabled' : ''} aria-label="${esc(h.name)}"><span class="pt" style="${UI.thumbs.portraits[i] ? `background-image:url(${UI.thumbs.portraits[i]})` : ''}"></span><span class="n">${esc(h.name)}</span></button>`).join('')}</div>` : ''}
      ${tch && SB.G.st.mode === 'sandbox' ? `<button class="btn ghost" data-m="rebuild">${I('city')} Rebuild city</button>` : ''}
      <button class="btn ghost" data-m="restart">${I('redo')} ${race ? 'Restart race' : inv ? 'Restart invasion' : tch ? 'Restart' : 'Rebuild city &amp; restart'}</button>
      <button class="btn ghost" data-m="settings">${I('gear')} Settings</button>
      <button class="btn ghost" data-m="controls">${I('keys')} Controls</button>
      <button class="btn ghost" data-m="quit">${I('exit')} Quit to menu</button></div>`);
  };
  UI.hidePause = () => { closeModal(); menu.classList.add('hidden'); };
  UI.controls = () => {
    const tch = SB.isTouch();
    openModal('controls', `<div class="dlg wide panel"><h2 class="h"><small>HOW TO PLAY</small>Controls</h2>
      ${tch ? UI.touchHelp() : `<div class="keys">${keys().map(([l, k]) => C.keyrow(l, k)).join('')}</div>`}
      <p style="margin:6px 0 0;color:var(--dim);font-size:14px;line-height:1.5">Fly straight through buildings to punch holes in them. Knock out enough of a floor and everything above comes down.
      Grab near a car, a person, a wall, or low over the street to lift it, then throw it where you're looking. Dive from high up with ${tch ? 'Slam' : 'F'} for the biggest slam.</p>
      <button class="btn" data-m="close" style="margin-top:8px">Got it</button></div>`);
  };
  UI.results = r => {
    const m = r.medals;
    openModal('results', `<div class="dlg panel res"><h2 class="h"><small>RACE COMPLETE</small>Finish!</h2>
      ${r.medal ? `<div class="medalbig m ${r.medal}"></div><div class="lbl" style="color:#fff">${r.medal} medal</div>` : `<div class="lbl">No medal: beat ${m[2]}s for bronze</div>`}
      <div class="time">${fmtT(r.time)}<span style="font-size:.4em;color:var(--dim)">s</span></div>
      <div>${r.isBest ? '<span class="nb">NEW BEST</span>' : `<span class="best">Best <b>${fmtT(r.best)}s</b></span>`}</div>
      <div class="medals" style="margin:6px 0">${['gold', 'silver', 'bronze'].map((k, i) => `<div class="medal"><div class="v"><span class="m ${k}"></span>${m[i]}s</div></div>`).join('')}</div>
      <button class="btn" data-m="retry">${I('redo')} Race again</button><button class="btn ghost" data-m="quit">${I('exit')} Back to menu</button></div>`);
  };
  modal.addEventListener('click', e => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    SB.audio.ui();
    const m = b.dataset.m;
    if (m === 'resume') SB.G.resume();
    else if (m === 'restart' || m === 'retry') { closeModal(); UI.goFull(); SB.G.restart(); }
    else if (m === 'settings') { closeModal(); stack = []; cur = null; UI.show('settings', false); }
    else if (m === 'controls') UI.controls();
    else if (m === 'hero') { SB.G.setHero(+b.dataset.i); UI.showPause(); }
    else if (m === 'rebuild') { SB.G.rebuild(); SB.G.resume(); }
    else if (m === 'close') { if (inGame) UI.showPause(); else closeModal(); }
    else if (m === 'quit') { closeModal(); SB.G.quitToMenu(); }
  });

  /* ---------- toasts ---------- */
  // small screens show one toast at a time, the rest wait their turn
  const toastQ = [];
  const oneToast = () => document.body.classList.contains('touch') || innerWidth < 1000 || innerHeight < 560;
  UI.toast = (a, b, ic = 'trophy') => {
    if (toasts.children.length && oneToast()) { if (toastQ.length < 8) toastQ.push([a, b, ic]); return; }
    const t = document.createElement('div');
    t.className = 'toast'; t.innerHTML = `<div class="ic">${I(ic)}</div><div><div class="a">${esc(a)}</div><div class="b">${esc(b)}</div></div>`;
    toasts.appendChild(t);
    if (a.startsWith('Achievement')) SB.audio.ring();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => { t.remove(); if (toastQ.length) UI.toast(...toastQ.shift()); }, 300); }, toastQ.length ? 1900 : 3200);
  };

  /* =================== HUD =================== */
  function buildHUD() {
    hud.innerHTML = `
      <div class="hbadge"><div class="av" id="hAv"></div><div><div class="n" id="hName"></div><div class="r" id="hRole"></div></div></div>
      <div class="hscore" id="hScoreBox"><div class="v" id="hScore">0</div>
        <div class="combo" id="hCombo"><b id="hMult">x1</b><div class="cb"><i id="hComboBar"></i></div></div>
        <div class="hstats"><span>${I('city')}<em id="hTow">0</em></span><span>${I('car')}<em id="hCar">0</em></span><span>${I('ppl')}<em id="hPpl">0</em></span></div></div>
      <div class="race hidden" id="hRace"><div><div class="v" id="rTime">0.00</div><div class="lbl">Time</div></div><div><div class="v" id="rRing">0/12</div><div class="lbl">Rings</div></div><div><div class="v" id="rTarget">—</div><div class="lbl" id="rTargetL">Gold</div></div></div>
      <div class="count hidden" id="hCount"></div>
      <div class="rarrow hidden" id="hArrow"><svg viewBox="0 0 24 24"><path d="M12 2l8 18-8-5-8 5z" fill="#ffd56a" stroke="#1a1405" stroke-width="1.2"/></svg><span id="hArrowD"></span></div>
      <div class="mmap"><canvas id="mmap" width="352" height="352"></canvas><div class="n">▲</div></div>
      <button class="hpause" id="hPause" aria-label="Pause">${I('pause')}</button>
      <div class="xh"></div>
      <div class="pops" id="hPops"></div>
      <div class="hint" id="hHint" style="opacity:0"><kbd>E</kbd><span id="hHintT"></span></div>
      <div class="abil-bar">
        <div class="ab" id="abBoost"><kbd>Shift</kbd><span class="ic">${I('bolt')}</span><span class="t">Boost</span></div>
        <div class="ab" id="abGrab"><kbd>E</kbd><span class="ic">${I('hand')}</span><span class="t" id="abGrabT">Grab</span></div>
        <div class="ab" id="abSmash"><kbd>Q</kbd><span class="ic">${I('fist')}</span><span class="t">Smash</span><div class="cd" id="abSmashCd"></div></div>
        <div class="ab" id="abSlam"><kbd>F</kbd><span class="ic">${I('down')}</span><span class="t">Slam</span></div>
        ${['G', 'V', 'T'].map((k, i) => `<div class="ab sp hidden" id="abS${i}"><kbd>${k}</kbd><span class="ic"></span><span class="t"></span><div class="cd"></div></div>`).join('')}
      </div>
      <div class="leap hidden" id="hLeap"><i></i></div>
      <div class="speedo"><svg viewBox="0 0 200 150"><path d="M30 130 A80 80 0 1 1 170 130" fill="none" stroke="rgba(255,255,255,.14)" stroke-width="10" stroke-linecap="round"/>
        <path id="spArc" d="M30 130 A80 80 0 1 1 170 130" fill="none" stroke="url(#spg)" stroke-width="10" stroke-linecap="round" pathLength="100" stroke-dasharray="0 100"/>
        <defs><linearGradient id="spg" x1="0" x2="1"><stop offset="0" stop-color="#7fb3ff"/><stop offset=".6" stop-color="#ffd56a"/><stop offset="1" stop-color="#ff6a3d"/></linearGradient></defs></svg>
        <div class="v" id="spV">0</div><div class="u">KM/H</div><div class="mach" id="spM"></div></div>
      <div class="tips" id="hTips">
        <div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> fly · mouse to steer</div><div><kbd>Space</kbd>/<kbd>C</kbd> up / down · <kbd>Shift</kbd> boost</div>
        <div><kbd>LMB</kbd> punch · <kbd>E</kbd> grab / throw · <kbd>Q</kbd> smash · <kbd>F</kbd> slam</div><div><kbd>Esc</kbd> pause</div></div>`;
    $('#hPause').addEventListener('click', () => SB.G.pause());
  }
  buildHUD();
  const H = {}; ['hAv', 'hName', 'hRole', 'hScore', 'hCombo', 'hMult', 'hComboBar', 'hTow', 'hCar', 'hPpl', 'hRace', 'rTime', 'rRing', 'rTarget', 'rTargetL', 'hCount', 'hArrow', 'hArrowD',
    'mmap', 'hPops', 'hHint', 'hHintT', 'abBoost', 'abGrab', 'abGrabT', 'abSmash', 'abSmashCd', 'abSlam', 'spArc', 'spV', 'spM', 'hTips', 'hScoreBox'].forEach(id => H[id] = $('#' + id));
  const last = {};
  const setT = (k, v) => { if (last[k] !== v) { last[k] = v; H[k].textContent = v; } };
  UI.onHero = i => {
    const D = A.HEROES[i];
    H.hName.textContent = D.name; H.hRole.textContent = D.role;
    const p = UI.thumbs.portraits[i]; H.hAv.style.backgroundImage = p ? `url(${p})` : 'none';
  };
  UI.enterGame = mode => {
    inGame = true; cur = null; stack = [];
    menu.classList.add('hidden'); closeModal();
    hud.classList.remove('hidden');
    H.hRace.classList.toggle('hidden', mode !== 'race'); hud.classList.toggle('hrace-on', mode === 'race');
    H.hScoreBox.classList.toggle('hidden', mode !== 'sandbox');
    if (mode !== 'race') { H.hCount.classList.add('hidden'); H.hArrow.classList.add('hidden'); }
    H.hTips.style.opacity = 1; tipT = 14;
    UI.onHero(SB.G.hero.idx);
    UI.applyTouch();
    for (const k in last) delete last[k];
  };
  UI.pop = (label, pts) => {
    if (H.hPops.children.length > 4) H.hPops.firstChild.remove();
    const d = document.createElement('div'); d.className = 'pop'; d.innerHTML = `${esc(label)}<b>+${fmt(pts)}</b>`;
    H.hPops.appendChild(d); setTimeout(() => d.remove(), 1600);
  };

  const mctx = H.mmap.getContext('2d');
  let tipT = 0, mmT = 0, hintT = 0;
  const _p = new THREE.Vector3();
  function drawMinimap() {
    const G = SB.G, W = SB.W, h = G.hero.pos, yaw = G.getYaw(), S = 352, k = S / 420, MK = W.MAPK, HALF = SB.C.HALF;
    mctx.setTransform(1, 0, 0, 1, 0, 0); mctx.fillStyle = '#7f8a80'; mctx.fillRect(0, 0, S, S);
    mctx.translate(S / 2, S / 2); mctx.rotate(yaw); mctx.scale(k / MK, k / MK);
    mctx.drawImage(W.mapBase, -(h.x + HALF) * MK, -(h.z + HALF) * MK);
    mctx.setTransform(1, 0, 0, 1, 0, 0); mctx.translate(S / 2, S / 2); mctx.rotate(yaw);
    if (G.st.mode === 'race') {
      const R = G.race;
      for (let i = R.rings.length - 1; i >= R.idx; i--) {
        const c = R.rings[i].c, x = (c.x - h.x) * k, y = (c.z - h.z) * k;
        mctx.fillStyle = i === R.idx ? '#ffd56a' : 'rgba(143,208,255,.8)';
        mctx.beginPath(); mctx.arc(x, y, i === R.idx ? 12 : 7, 0, 7); mctx.fill();
        if (i === R.idx) { mctx.strokeStyle = '#1a1405'; mctx.lineWidth = 3; mctx.stroke(); }
      }
    } else if (G.st.mode === 'sandbox') {
      mctx.fillStyle = '#ff5d5d';
      for (const c of SB.A.cars) { if (c.burnt) continue; const x = (c.pos.x - h.x) * k, y = (c.pos.z - h.z) * k; if (x * x + y * y < 32000) mctx.fillRect(x - 2.5, y - 2.5, 5, 5); }
    }
    if (G.st.mode === 'invasion') G.invasion.drawMap(mctx, h, k, S / 2, yaw);
    mctx.setTransform(1, 0, 0, 1, 0, 0);
    mctx.translate(S / 2, S / 2);
    mctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--acc') || '#f2b52e';
    mctx.strokeStyle = '#0b1530'; mctx.lineWidth = 4;
    mctx.beginPath(); mctx.moveTo(0, -20); mctx.lineTo(14, 16); mctx.lineTo(0, 8); mctx.lineTo(-14, 16); mctx.closePath(); mctx.stroke(); mctx.fill();
    mctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  UI.tick = dt => {
    const G = SB.G;
    if (UI.viewTick) UI.viewTick(inGame);
    if (!inGame || !G || hud.classList.contains('hidden')) return;
    const st = G.st, hero = G.hero, sp = hero.vel.length(), kmh = sp * 3.6;
    setT('spV', fmt(kmh));
    const fr = clamp(kmh / 1400, 0, 1) * 100;
    if (Math.abs((last.arc || 0) - fr) > .3) { last.arc = fr; H.spArc.setAttribute('stroke-dasharray', `${fr.toFixed(1)} 100`); }
    setT('spM', sp > 200 ? `MACH ${(sp / 343).toFixed(2)}` : '');
    if (st.mode === 'sandbox') {
      setT('hScore', fmt(st.score)); setT('hMult', 'x' + st.mult);
      H.hCombo.style.opacity = st.combo > 0 ? 1 : .35;
      H.hComboBar.style.width = (clamp(st.comboT / 3, 0, 1) * 100).toFixed(0) + '%';
      setT('hTow', String(st.session.towers)); setT('hCar', String(st.session.cars)); setT('hPpl', String(st.session.people));
    } else if (st.mode === 'race') {
      const R = G.race;
      setT('rTime', fmtT(R.t)); setT('rRing', `${Math.min(R.idx, R.N)}/${R.N}`);
      const tgt = R.medals.findIndex(m => R.t <= m);
      setT('rTarget', tgt >= 0 ? R.medals[tgt] + 's' : '—'); setT('rTargetL', ['Gold', 'Silver', 'Bronze'][tgt] || 'No medal');
      if (R.state === 'count') { H.hCount.classList.remove('hidden'); const n = Math.ceil(R.cd); setT('hCount', n > 3 ? '' : n > 0 ? String(n) : 'GO!'); H.hCount.classList.toggle('go', n <= 0); }
      else if (R.state === 'run' && R.t < .8) { setT('hCount', 'GO!'); H.hCount.classList.add('go'); H.hCount.classList.remove('hidden'); }
      else H.hCount.classList.add('hidden');
      // arrow to the next ring
      const ring = R.rings[R.idx];
      if (ring && R.state !== 'done') {
        _p.copy(ring.c).project(SB.camera);
        const behind = _p.z > 1, on = !behind && Math.abs(_p.x) < .9 && Math.abs(_p.y) < .85;
        H.hArrow.classList.remove('hidden');
        let x = _p.x, y = _p.y;
        if (behind) { x = -x; y = -y; }
        if (!on) { const m = Math.max(Math.abs(x) / .88, Math.abs(y) / .8, 1e-3); x /= m; y /= m; }
        const px = (x + 1) / 2 * innerWidth, py = (1 - y) / 2 * innerHeight;
        const ang = on ? 180 : Math.atan2(x, y) * 180 / Math.PI;
        H.hArrow.style.transform = `translate(${px.toFixed(0)}px,${(on ? py - 34 : py).toFixed(0)}px)`;
        H.hArrow.firstElementChild.style.transform = `rotate(${ang.toFixed(0)}deg)`;
        setT('hArrowD', Math.round(hero.pos.distanceTo(ring.c)) + ' m');
      } else H.hArrow.classList.add('hidden');
    }
    // abilities
    H.abBoost.classList.toggle('act', !!G.boosting);
    H.abSlam.classList.toggle('act', !!hero.slam);
    H.abGrab.classList.toggle('act', !!hero.held);
    if (G.abilities) {
      G.abilities.hud().forEach((a, i) => {
        const el = specials[i]; if (el.on !== !!a) { el.on = !!a; el.root.classList.toggle('hidden', !a); } if (!a) return;
        if (el.name !== a.name) { el.name = a.name; el.root.children[1].innerHTML = I(a.icon); el.root.children[2].textContent = a.name; }
        el.root.classList.toggle('act', a.active); el.root.children[3].style.height = (a.cd * 100).toFixed(0) + '%';
      });
      const lk = hero.leapK || 0; leapEl.classList.toggle('hidden', !lk); if (lk) leapEl.firstElementChild.style.width = (lk * 100).toFixed(0) + '%';
    }
    H.abSmashCd.style.height = (clamp(hero.dashCd / .55, 0, 1) * 100).toFixed(0) + '%';
    hintT -= dt;
    if (hintT <= 0) {
      hintT = .15;
      const t = G.grabHint();
      setT('abGrabT', hero.held ? 'Throw' : 'Grab');
      UI.canGrab = !!t; setT('hHintT', t); H.hHint.style.opacity = t ? 1 : 0;
    }
    if (tipT > 0) { tipT -= dt; if (tipT <= 0) H.hTips.style.opacity = 0; }
    mmT -= dt; if (mmT <= 0) { mmT = SB.device.coarse ? 1 / 12 : 1 / 20; drawMinimap(); }
    UI.touchTick(dt);
  };

  const specials = [0, 1, 2].map(i => ({ root: $('#abS' + i), on: null, name: '' })), leapEl = $('#hLeap');
  UI.inGame = () => inGame;

  /* ---------- loading ---------- */
  UI.loading = (p, txt) => { $('#loadBar').style.width = (p * 100).toFixed(0) + '%'; if (txt) $('#loadTxt').textContent = txt; };
  UI.loaded = () => { const l = $('#loading'); l.classList.add('out'); setTimeout(() => l.remove(), 700); };
})();

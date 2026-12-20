/* Skybreaker — facades: building facade atlas, roof and concrete textures, cell material.  OWNER: map & buildings agent */
(() => {
  const SB = window.SB, C = SB.C, U = SB.U, FX = SB.FX;
  const { V3, Qt, rnd, clamp, col, M, merge, cnv, noise } = U;
  const W = SB.W = SB.W || {};
  const renderer = SB.renderer, scene = SB.scene;
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const texOf = W.texOf = (c, srgb = true, rep) => {
    const t = new THREE.CanvasTexture(c); t.anisotropy = aniso; if (srgb) t.encoding = THREE.sRGBEncoding;
    if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); }
    return t;
  };

  /* =================== facade atlas (colour + roughness/metalness) ===================
     Logical layout: 1024 x 1024 units, tiles of 128 units (one tile = one 5 m x 4 m cell face).
     The canvases are drawn at 2x (2048 px) for crisper facades; every drawing call below works in logical units.
     Rows = style % 8, columns = (style >> 3) * 4 + variant, so the atlas holds 16 styles.
     Variants: 0 wall, 1 ground floor, 2 damaged, 3 alternative wall.                                          */
  const ATL = 1024, TS = 128, PAD = 6, INNER = (TS - 2 * PAD) / ATL, RES = 2;
  const [atlC, ag] = cnv(ATL * RES, ATL * RES), [ormC, og] = cnv(ATL * RES, ATL * RES);
  og.fillStyle = 'rgb(0,235,0)'; og.fillRect(0, 0, ATL * RES, ATL * RES);
  let OX = 0, OY = 0;
  const ORM = (r, m) => `rgb(0,${Math.round(r * 255)},${Math.round(m * 255)})`;
  const both = (c, r, m) => [[ag, c], [og, ORM(r, m)]];
  function R(x, y, w, h, c, r = .9, m = 0) { ag.fillStyle = typeof c === 'function' ? c() : c; ag.fillRect(OX + x, OY + y, w, h); og.fillStyle = ORM(r, m); og.fillRect(OX + x, OY + y, w, h); }
  function A(x, y, w, h, c) { ag.fillStyle = c; ag.fillRect(OX + x, OY + y, w, h); }
  const GR = (y0, y1, ...st) => () => { const g = ag.createLinearGradient(0, OY + y0, 0, OY + y1); st.forEach((s, i) => g.addColorStop(i / (st.length - 1), s)); return g; };
  const NZ = (x, y, w, h, n, a) => noise(ag, OX + x, OY + y, w, h, n, a);
  function PL(pts, c, r = 1, m = 0) {
    for (const [g, f] of both(c, r, m)) { g.fillStyle = f; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(OX + x, OY + y) : g.moveTo(OX + x, OY + y)); g.closePath(); g.fill(); }
  }
  function LN(pts, c, w, r = .7, m = .4) {
    for (const [g, f] of both(c, r, m)) { g.strokeStyle = f; g.lineWidth = w; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(OX + x, OY + y) : g.moveTo(OX + x, OY + y)); g.stroke(); }
  }
  function glass(x, y, w, h, c0, c1, ref = .14) {
    R(x, y, w, h, GR(y, y + h, c0, c1), .05, .65);
    ag.fillStyle = `rgba(255,255,255,${ref})`; ag.beginPath(); ag.moveTo(OX + x, OY + y); ag.lineTo(OX + x + w * .45, OY + y); ag.lineTo(OX + x, OY + y + h * .65); ag.fill();
  }
  function win(x, y, w, h, frame, fw, c0, c1) { R(x, y, w, h, frame, .45, .5); glass(x + fw, y + fw, w - 2 * fw, h - 2 * fw, c0, c1); }
  function bricks(mortar = 'rgba(205,190,170,.55)', var1 = '60,20,10', var2 = '200,120,90') {
    for (let y = 0; y < 128; y += 4) {
      A(0, y, 128, .8, mortar);
      for (let x = (y / 4) % 2 ? 0 : 5; x < 128; x += 10) A(x, y, .8, 4, mortar);
    }
    for (let i = 0; i < 90; i++) A(Math.floor(rnd() * 13) * 10 + ((rnd() * 2) | 0) * 5, Math.floor(rnd() * 32) * 4 + .8, 9.2, 3.2, `rgba(${rnd() < .5 ? var1 : var2},${(rnd() * .2).toFixed(2)})`);
  }
  const blinds = (x, y, w, h, a = .55) => { for (let k = y; k < y + h; k += 4) A(x, k, w, 2, `rgba(236,230,214,${a})`); };
  const lit = (x, y, w, h) => { R(x, y, w, h, GR(y, y + h, '#f6dfa8', '#c99a56'), .3, 0); };
  const curtain = (x, y, w, h, c) => { A(x, y, w * .3, h, c); A(x + w * .7, y, w * .3, h, c); };
  function sill(x, y, w, c = '#e9e4da') { R(x - 2, y, w + 4, 3, c, .8, 0); A(x - 2, y + 3, w + 4, 1.5, 'rgba(0,0,0,.22)'); }
  function streaks(n, c = 'rgba(60,45,30,.08)') { for (let i = 0; i < n; i++) A(rnd() * 126, rnd() * 60, 1 + rnd() * 2, 30 + rnd() * 60, c); }
  // horizontal lap siding
  function siding(base, step = 7) {
    R(0, 0, 128, 128, base, .85, 0);
    for (let y = 0; y < 128; y += step) { A(0, y, 128, 1.1, 'rgba(0,0,0,.16)'); A(0, y + 1.1, 128, 1.4, 'rgba(255,255,255,.18)'); }
    NZ(0, 0, 128, 128, 140, .05);
  }
  function corrugated(base, step = 6, r = .55, m = .55) {
    R(0, 0, 128, 128, base, r, m);
    for (let x = 0; x < 128; x += step) { A(x, 0, step * .35, 128, 'rgba(255,255,255,.16)'); A(x + step * .55, 0, step * .3, 128, 'rgba(0,0,0,.14)'); }
  }
  function shutters(x, y, w, h, c) { for (const sx of [x - w * .42, x + w]) { R(sx, y, w * .42, h, c, .7, 0); for (let k = y + 3; k < y + h - 2; k += 4) A(sx + 1, k, w * .42 - 2, 1, 'rgba(0,0,0,.25)'); } }
  function panes(x, y, w, h, nx, ny, frame, c0, c1, fw = 1.6) {
    R(x, y, w, h, frame, .5, .4);
    const pw = (w - fw) / nx, ph = (h - fw) / ny;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) glass(x + fw + i * pw, y + fw + j * ph, pw - fw, ph - fw, c0, c1, .08);
  }
  function car(x, y, w, c) { // a parked car seen from the side, in a garage opening
    ag.fillStyle = c; ag.beginPath(); ag.moveTo(OX + x, OY + y); ag.lineTo(OX + x + w, OY + y); ag.lineTo(OX + x + w, OY + y - 6); ag.lineTo(OX + x + w * .78, OY + y - 7);
    ag.lineTo(OX + x + w * .62, OY + y - 13); ag.lineTo(OX + x + w * .25, OY + y - 13); ag.lineTo(OX + x + w * .12, OY + y - 7); ag.lineTo(OX + x, OY + y - 6); ag.closePath(); ag.fill();
    ag.fillStyle = 'rgba(30,40,50,.8)'; ag.fillRect(OX + x + w * .28, OY + y - 12, w * .32, 4.5);
    ag.fillStyle = '#111'; ag.beginPath(); ag.arc(OX + x + w * .2, OY + y, 3.2, 0, 7); ag.arc(OX + x + w * .8, OY + y, 3.2, 0, 7); ag.fill();
  }

  const STYLES = [
    /* 0 */ { name: 'glass', mini: '#5f86a6', debris: '#8d9aa3', glass: true, kind: 'tower',
      wall() { glass(0, 0, 128, 128, '#b9d6e8', '#3d6c8e'); for (const x of [0, 42, 84, 125]) R(x, 0, 3, 128, '#d7dfe5', .3, .9); R(0, 104, 128, 22, '#28405a', .3, .6); R(0, 102, 128, 3, '#e2e8ec', .3, .9); R(0, 126, 128, 2, '#e2e8ec', .3, .9); },
      ground() { R(0, 0, 128, 128, '#353b42', .4, .7); glass(6, 14, 116, 108, '#93b6cc', '#2b465a'); R(62, 14, 4, 108, '#353b42', .4, .7); R(36, 44, 56, 78, '#353b42', .4, .7); glass(40, 48, 22, 74, '#aac5d5', '#2e4a5e'); glass(66, 48, 22, 74, '#aac5d5', '#2e4a5e'); R(0, 122, 128, 6, '#24272b'); },
      alt() { glass(0, 0, 128, 128, '#c8e0ea', '#527c93'); blinds(4, 6, 120, 40); for (const x of [0, 42, 84, 125]) R(x, 0, 3, 128, '#d7dfe5', .3, .9); R(0, 104, 128, 22, '#28405a', .3, .6); R(0, 102, 128, 3, '#e2e8ec', .3, .9); } },
    /* 1 */ { name: 'office', mini: '#a9a59d', debris: '#bdb8af', kind: 'mid',
      wall() { R(0, 0, 128, 128, '#d4d0c8', .92, 0); NZ(0, 0, 128, 128, 260, .07); win(16, 12, 96, 78, '#8a9197', 4, '#7f99ae', '#2c3a47'); R(62, 16, 4, 70, '#8a9197', .45, .5); R(12, 90, 104, 5, '#ebe7df'); A(12, 95, 104, 3, 'rgba(0,0,0,.18)'); A(0, 0, 6, 128, 'rgba(0,0,0,.06)'); A(122, 0, 6, 128, 'rgba(0,0,0,.06)'); },
      ground() { R(0, 0, 128, 128, '#d4d0c8', .92, 0); NZ(0, 0, 128, 128, 200, .06); R(0, 8, 128, 18, '#2c3846', .6, .2); win(8, 32, 112, 90, '#59616a', 4, '#a1bbcd', '#2d4051'); R(48, 40, 32, 82, '#59616a', .45, .5); glass(52, 44, 24, 78, '#b8cdd9', '#33485a'); R(0, 122, 128, 6, '#8d8982'); },
      alt() { R(0, 0, 128, 128, '#d4d0c8', .92, 0); NZ(0, 0, 128, 128, 260, .07); win(16, 12, 96, 78, '#8a9197', 4, '#7f99ae', '#2c3a47'); blinds(20, 16, 88, 44); R(62, 16, 4, 70, '#8a9197', .45, .5); R(12, 90, 104, 5, '#ebe7df'); A(12, 95, 104, 3, 'rgba(0,0,0,.18)'); } },
    /* 2 */ { name: 'brick', mini: '#8c4a38', debris: '#9a5644', kind: 'mid',
      wall() { R(0, 0, 128, 128, '#9b4c36', .95, 0); bricks(); for (const x of [14, 74]) { R(x - 4, 12, 48, 6, '#ddd5c6'); win(x - 2, 18, 44, 74, '#efeae0', 4, '#7f95a7', '#283642'); R(x + 18, 22, 4, 66, '#efeae0'); R(x - 5, 92, 50, 6, '#ddd5c6'); A(x - 5, 98, 50, 3, 'rgba(0,0,0,.22)'); } },
      ground() { R(0, 0, 128, 128, '#9b4c36', .95, 0); bricks(); win(10, 46, 108, 76, '#2b2d31', 4, '#97b0c2', '#263644'); R(0, 14, 128, 6, '#5a2a1f', .8, 0); for (let k = 0; k < 8; k++) PL([[k * 16, 20], [k * 16 + 16, 20], [k * 16 + 18, 44], [k * 16 + 2, 44]], k % 2 ? '#f3efe6' : '#c9342b', .8, 0); },
      alt() { R(0, 0, 128, 128, '#9b4c36', .95, 0); bricks(); for (const x of [14, 74]) { R(x - 4, 12, 48, 6, '#ddd5c6'); R(x - 2, 18, 44, 74, '#efeae0', .5, 0); lit(x + 2, 22, 36, 66); curtain(x + 2, 22, 36, 66, 'rgba(150,60,50,.5)'); R(x - 5, 92, 50, 6, '#ddd5c6'); } } },
    /* 3 */ { name: 'stone', mini: '#bfae8c', debris: '#cdbb98', kind: 'mid',
      wall() { R(0, 0, 128, 128, '#dccaa7', .9, 0); for (let y = 0; y < 128; y += 21) A(0, y, 128, 1.6, 'rgba(120,95,60,.28)'); NZ(0, 0, 128, 128, 220, .06); win(12, 16, 104, 74, '#4b4036', 5, '#819aad', '#2a3845'); R(46, 21, 4, 64, '#4b4036', .4, .6); R(78, 21, 4, 64, '#4b4036', .4, .6); R(8, 90, 112, 6, '#ebdec4'); A(8, 96, 112, 3, 'rgba(0,0,0,.18)'); },
      ground() { R(0, 0, 128, 128, '#dccaa7', .9, 0); R(0, 0, 14, 128, '#cbb893'); R(114, 0, 14, 128, '#cbb893'); R(0, 8, 128, 6, '#bda882'); win(18, 18, 92, 104, '#3b342c', 5, '#a4bccb', '#293946'); },
      alt() { R(0, 0, 128, 128, '#dccaa7', .9, 0); for (let y = 0; y < 128; y += 21) A(0, y, 128, 1.6, 'rgba(120,95,60,.28)'); win(12, 16, 104, 74, '#4b4036', 5, '#819aad', '#2a3845'); blinds(17, 21, 94, 30); R(46, 21, 4, 64, '#4b4036', .4, .6); R(78, 21, 4, 64, '#4b4036', .4, .6); R(8, 90, 112, 6, '#ebdec4'); } },
    /* 4 */ { name: 'modern', mini: '#4b5059', debris: '#5b6068', glass: true, kind: 'tower',
      wall() { R(0, 0, 128, 128, '#464b53', .55, .35); glass(0, 22, 128, 62, '#a0b8ca', '#283644'); for (const x of [0, 32, 64, 96]) R(x, 0, 4, 128, '#2a2d32', .45, .6); R(0, 84, 128, 3, '#60666e', .4, .6); },
      ground() { R(0, 0, 128, 128, '#2a2d32', .5, .5); glass(4, 12, 120, 110, '#8ea8ba', '#22303c'); for (const x of [0, 42, 84, 124]) R(x, 12, 4, 110, '#2a2d32', .5, .6); },
      alt() { R(0, 0, 128, 128, '#464b53', .55, .35); glass(0, 22, 128, 62, '#a0b8ca', '#283644'); lit(36, 26, 28, 54); for (const x of [0, 32, 64, 96]) R(x, 0, 4, 128, '#2a2d32', .45, .6); R(0, 84, 128, 3, '#60666e', .4, .6); } },
    /* 5 */ { name: 'teal', mini: '#3f6f72', debris: '#6f8f8f', glass: true, kind: 'tower',
      wall() { glass(0, 0, 128, 128, '#8fbab5', '#1d3c42', .1); R(0, 98, 128, 30, GR(98, 128, '#24464b', '#173236'), .15, .7); for (const x of [0, 42, 85]) R(x, 0, 2.5, 128, '#a9bcbc', .25, .9); R(0, 97, 128, 2, '#b8c9c9', .25, .9); },
      ground() { R(0, 0, 128, 128, '#1e2427', .35, .7); R(0, 0, 128, 10, '#8b9899', .3, .9); glass(4, 14, 120, 112, '#a3c7c3', '#22403f', .1); for (const x of [4, 44, 84, 122]) R(x, 14, 2.5, 114, '#1e2427', .35, .7); R(46, 60, 36, 68, '#1e2427', .35, .7); glass(49, 63, 15, 65, '#c3dbd8', '#2c4c4c'); glass(65, 63, 15, 65, '#c3dbd8', '#2c4c4c'); },
      alt() { glass(0, 0, 128, 128, '#9cc6c0', '#24474c', .1); blinds(2, 4, 82, 54, .4); lit(88, 8, 36, 86); R(0, 98, 128, 30, GR(98, 128, '#24464b', '#173236'), .15, .7); for (const x of [0, 42, 85]) R(x, 0, 2.5, 128, '#a9bcbc', .25, .9); } },
    /* 6 */ { name: 'deco', mini: '#c9b68e', debris: '#d8c8a6', kind: 'tower',
      wall() {
        R(0, 0, 128, 128, '#e2d5b6', .85, 0); NZ(0, 0, 128, 128, 240, .06);
        for (const x of [0, 64]) { R(x, 0, 13, 128, '#ebe0c5', .8, 0); A(x + 5, 0, 1.5, 128, 'rgba(110,90,60,.25)'); A(x + 12, 0, 1.5, 128, 'rgba(0,0,0,.12)'); }
        for (const x of [16, 80]) { win(x, 10, 44, 74, '#5b4a33', 2.5, '#8ba3b0', '#2a3a44'); R(x + 21, 12, 2, 70, '#5b4a33', .4, .7); R(x, 86, 44, 28, '#7a6243', .5, .6); for (let k = 0; k < 5; k++) LN([[x + 4 + k * 8, 112], [x + 8 + k * 8, 90], [x + 12 + k * 8, 112]], '#b89b62', 1.5, .4, .8); }
      },
      ground() {
        R(0, 0, 128, 128, '#d6c7a4', .85, 0); R(0, 0, 128, 8, '#c4b38c');
        R(14, 20, 100, 108, '#5b4a33', .4, .7); glass(19, 25, 90, 103, '#9db6c2', '#223440');
        PL([[14, 20], [64, 2], [114, 20]], '#e2d5b6', .85, 0); PL([[30, 20], [64, 8], [98, 20]], '#b89b62', .4, .8);
        R(60, 25, 8, 103, '#5b4a33', .4, .7);
      },
      alt() {
        R(0, 0, 128, 128, '#e2d5b6', .85, 0); NZ(0, 0, 128, 128, 240, .06);
        for (const x of [0, 64]) { R(x, 0, 13, 128, '#ebe0c5', .8, 0); A(x + 5, 0, 1.5, 128, 'rgba(110,90,60,.25)'); }
        for (const x of [16, 80]) { R(x, 10, 44, 74, '#5b4a33', .4, .7); lit(x + 3, 13, 38, 68); R(x + 21, 12, 2, 70, '#5b4a33', .4, .7); R(x, 86, 44, 28, '#7a6243', .5, .6); }
      } },
    /* 7 */ { name: 'apartment', mini: '#c9bba6', debris: '#ddd2c0', kind: 'res',
      wall() {
        R(0, 0, 128, 128, '#ebe2d2', .9, 0); NZ(0, 0, 128, 128, 260, .05);
        win(10, 22, 40, 58, '#f4f1ea', 3, '#86a0b3', '#2c3a47'); sill(10, 80, 40);
        win(64, 12, 52, 88, '#f4f1ea', 3, '#7f99ae', '#2a3845'); R(89, 14, 2, 84, '#f4f1ea', .5, .2);
        R(58, 100, 66, 6, '#bdb6aa', .8, 0); A(58, 106, 66, 3, 'rgba(0,0,0,.25)');
        for (let x = 60; x < 124; x += 4) R(x, 76, 1.4, 24, '#3a3d42', .5, .7); R(58, 74, 66, 2.5, '#3a3d42', .5, .7);
      },
      ground() {
        R(0, 0, 128, 128, '#d9cfbe', .9, 0); NZ(0, 0, 128, 128, 200, .05); R(0, 118, 128, 10, '#a49d92');
        R(12, 30, 46, 98, '#4a4038', .5, .3); glass(16, 34, 38, 94, '#a9bfcc', '#2a3a46'); R(8, 22, 54, 8, '#6e6458', .6, .3);
        win(72, 36, 46, 56, '#f4f1ea', 3, '#86a0b3', '#2c3a47'); sill(72, 92, 46);
      },
      alt() {
        R(0, 0, 128, 128, '#ebe2d2', .9, 0); NZ(0, 0, 128, 128, 260, .05);
        win(10, 22, 40, 58, '#f4f1ea', 3, '#86a0b3', '#2c3a47'); lit(13, 25, 34, 52); curtain(13, 25, 34, 52, 'rgba(210,190,150,.6)'); sill(10, 80, 40);
        win(64, 12, 52, 88, '#f4f1ea', 3, '#7f99ae', '#2a3845');
        R(58, 100, 66, 6, '#bdb6aa', .8, 0);
        for (let k = 0; k < 4; k++) { ag.fillStyle = ['#4f8a3c', '#6aa04a', '#c94f6d', '#3e7a34'][k]; ag.beginPath(); ag.arc(OX + 66 + k * 15, OY + 94, 6, 0, 7); ag.fill(); }
        for (let x = 60; x < 124; x += 4) R(x, 76, 1.4, 24, '#3a3d42', .5, .7); R(58, 74, 66, 2.5, '#3a3d42', .5, .7);
      } },
    /* 8 */ { name: 'house', mini: '#d8d2c4', debris: '#cfc6b4', kind: 'house', tintable: true,
      wall() { siding('#f2efe8'); R(0, 0, 128, 4, '#ffffff', .8, 0); shutters(42, 26, 44, 56, '#46505c'); win(42, 26, 44, 56, '#ffffff', 4, '#9ab2c2', '#34465a'); R(63, 28, 2, 52, '#ffffff'); R(44, 52, 40, 2, '#ffffff'); sill(42, 82, 44, '#ffffff'); },
      ground() {
        siding('#f2efe8'); R(0, 116, 128, 12, '#8f8a82', .95, 0);
        R(12, 34, 34, 82, '#ffffff', .7, 0); R(16, 38, 26, 78, '#6f2f2b', .6, 0); A(20, 44, 18, 22, 'rgba(255,255,255,.12)'); A(20, 72, 18, 34, 'rgba(0,0,0,.1)'); R(35, 76, 3, 3, '#d8b45a', .3, .9);
        win(64, 36, 48, 50, '#ffffff', 4, '#9ab2c2', '#34465a'); R(87, 38, 2, 46, '#ffffff'); sill(64, 86, 48, '#ffffff'); R(52, 40, 5, 7, '#2a2a2a', .5, .5);
      },
      alt() { siding('#f2efe8'); R(0, 0, 128, 4, '#ffffff', .8, 0); for (const x of [16, 76]) { win(x, 30, 36, 46, '#ffffff', 4, '#9ab2c2', '#34465a'); R(x + 17, 32, 2, 42, '#ffffff'); sill(x, 76, 36, '#ffffff'); } } },
    /* 9 */ { name: 'brickhouse', mini: '#a0614c', debris: '#9a5c48', kind: 'house', tintable: true,
      wall() { R(0, 0, 128, 128, '#a86450', .95, 0); bricks('rgba(220,210,195,.5)'); for (const x of [16, 76]) { R(x - 3, 22, 42, 5, '#e9e4da'); win(x, 27, 36, 52, '#f4f1ea', 4, '#8ea7b8', '#2d3d4c'); R(x + 16, 29, 4, 48, '#f4f1ea'); sill(x, 79, 36); } },
      ground() {
        R(0, 0, 128, 128, '#a86450', .95, 0); bricks('rgba(220,210,195,.5)'); R(0, 118, 128, 10, '#7d7468');
        R(14, 26, 36, 92, '#e9e4da', .8, 0); R(18, 32, 28, 86, '#233a52', .6, 0); A(22, 38, 20, 24, 'rgba(255,255,255,.1)'); R(40, 76, 3, 3, '#d8b45a', .3, .9); PL([[12, 26], [32, 14], [52, 26]], '#e9e4da', .8, 0);
        R(63, 30, 50, 6, '#e9e4da'); win(66, 36, 44, 52, '#f4f1ea', 4, '#8ea7b8', '#2d3d4c'); R(86, 38, 4, 48, '#f4f1ea'); sill(66, 88, 44);
      },
      alt() { R(0, 0, 128, 128, '#a86450', .95, 0); bricks('rgba(220,210,195,.5)'); for (const x of [16, 76]) { R(x - 3, 22, 42, 5, '#e9e4da'); R(x, 27, 36, 52, '#f4f1ea', .5, 0); lit(x + 4, 31, 28, 44); curtain(x + 4, 31, 28, 44, 'rgba(240,235,220,.7)'); sill(x, 79, 36); } } },
    /* 10 */ { name: 'warehouse', mini: '#8d989e', debris: '#9aa3a8', kind: 'ind',
      wall() { corrugated('#a9b3b8'); R(0, 0, 128, 5, '#7f898e', .5, .6); for (let x = 4; x < 128; x += 31) panes(x, 12, 26, 14, 3, 1, '#59626a', '#9fb2bd', '#4c5d68'); streaks(6, 'rgba(120,70,30,.10)'); },
      ground() {
        corrugated('#a9b3b8'); R(0, 120, 128, 8, '#6f716f', .9, 0);
        R(14, 24, 100, 104, '#e2b23a', .7, .2); R(18, 28, 92, 100, '#8f989d', .6, .5); for (let y = 30; y < 128; y += 5) A(18, y, 92, 1.2, 'rgba(0,0,0,.18)');
        for (let k = 0; k < 6; k++) PL([[k * 4 + 2, 128], [k * 4 + 4, 128], [k * 4 + 4, 100], [k * 4 + 2, 100]], k % 2 ? '#1d1d1d' : '#e2b23a', .7, 0);
      },
      alt() { corrugated('#a9b3b8'); R(0, 0, 128, 5, '#7f898e', .5, .6); R(48, 30, 32, 22, '#6d767b', .5, .6); for (let y = 32; y < 52; y += 3) A(50, y, 28, 1.2, 'rgba(0,0,0,.35)'); streaks(8, 'rgba(120,70,30,.12)'); } },
    /* 11 */ { name: 'factory', mini: '#7a5446', debris: '#83584a', kind: 'ind',
      wall() { R(0, 0, 128, 128, '#7c4c3c', .95, 0); bricks('rgba(190,170,150,.45)'); R(8, 10, 112, 4, '#5f6062'); panes(10, 14, 108, 82, 6, 4, '#3b3f42', '#9fb4ad', '#3d4f4a'); sill(10, 96, 108, '#b7aea0'); streaks(5); },
      ground() { R(0, 0, 128, 128, '#7c4c3c', .95, 0); bricks('rgba(190,170,150,.45)'); R(0, 112, 128, 16, '#6c6a66', .9, 0); R(20, 28, 88, 100, '#3a3c3e', .6, .4); for (let y = 30; y < 128; y += 6) A(22, y, 84, 1.4, 'rgba(255,255,255,.08)'); R(14, 20, 100, 8, '#5f6062'); },
      alt() { R(0, 0, 128, 128, '#7c4c3c', .95, 0); bricks('rgba(190,170,150,.45)'); panes(10, 14, 108, 82, 6, 4, '#3b3f42', '#9fb4ad', '#3d4f4a'); for (let k = 0; k < 5; k++) A(12 + Math.floor(rnd() * 6) * 18, 16 + Math.floor(rnd() * 4) * 20, 16, 18, 'rgba(15,15,15,.75)'); sill(10, 96, 108, '#b7aea0'); } },
    /* 12 */ { name: 'rowshop', mini: '#8a6a58', debris: '#80604e', kind: 'mid', tintGround: true,
      wall() { R(0, 0, 128, 128, '#7a5442', .92, 0); NZ(0, 0, 128, 128, 300, .07); R(0, 0, 128, 7, '#5e3f31'); A(0, 7, 128, 2, 'rgba(0,0,0,.25)'); for (const x of [14, 76]) { R(x - 3, 14, 44, 6, '#c9b79c'); win(x, 20, 38, 70, '#efe9dd', 3, '#7c95a6', '#26333e'); R(x + 17, 22, 4, 66, '#efe9dd'); sill(x, 90, 38, '#c9b79c'); } },
      ground() {
        R(0, 0, 128, 128, '#7a5442', .92, 0); R(0, 0, 128, 30, '#f1efe8', .7, 0); A(0, 0, 128, 2, 'rgba(0,0,0,.3)');
        for (let k = 0; k < 6; k++) A(18 + k * 16, 10, 10, 10, 'rgba(40,40,40,.55)');
        R(4, 34, 120, 94, '#efede6', .6, .1); glass(9, 39, 70, 76, '#c3d3dc', '#4a5a66'); R(84, 39, 34, 89, '#5d4434', .6, 0); glass(88, 43, 26, 52, '#b6c8d2', '#34444f'); R(4, 115, 80, 13, '#efede6');
        for (let k = 0; k < 5; k++) A(14 + k * 13, 96, 8, 16, `rgba(${['200,80,60', '80,140,200', '230,190,60', '90,160,90', '180,120,200'][k]},.55)`);
      },
      alt() { R(0, 0, 128, 128, '#7a5442', .92, 0); NZ(0, 0, 128, 128, 300, .07); for (const x of [14, 76]) { R(x - 3, 14, 44, 6, '#c9b79c'); R(x, 20, 38, 70, '#efe9dd', .5, 0); lit(x + 3, 23, 32, 64); R(x + 17, 22, 4, 66, '#efe9dd'); sill(x, 90, 38, '#c9b79c'); } } },
    /* 13 */ { name: 'garage', mini: '#9e9a92', debris: '#b2aea6', kind: 'mid',
      wall() {
        R(0, 0, 128, 128, '#29292b', .9, 0); A(0, 26, 128, 3, 'rgba(255,255,230,.35)');
        const cc = ['#b23a33', '#d9d9d4', '#2c4f8a', '#1d1d20', '#8c9196', '#c79b2a'];
        car(6, 126, 34, cc[(rnd() * 6) | 0]); car(48, 126, 34, cc[(rnd() * 6) | 0]); if (rnd() < .6) car(90, 126, 34, cc[(rnd() * 6) | 0]);
        R(0, 0, 128, 24, '#c4c0b7', .9, 0); NZ(0, 0, 128, 24, 80, .08); R(0, 0, 8, 128, '#bcb8af', .9, 0); R(120, 0, 8, 128, '#bcb8af', .9, 0); for (let x = 12; x < 118; x += 9) R(x, 24, 2, 8, '#8d8a84', .6, .6);
      },
      ground() {
        R(0, 0, 128, 128, '#c4c0b7', .9, 0); NZ(0, 0, 128, 128, 120, .07); R(14, 36, 100, 92, '#1e1e20', .9, 0); A(14, 40, 100, 3, 'rgba(255,255,230,.3)');
        for (let k = 0; k < 10; k++) R(18 + k * 9, 80, 9, 4, k % 2 ? '#e8c22c' : '#1b1b1b', .6, 0); R(16, 80, 3, 48, '#cfcfcf', .6, .5);
        R(46, 8, 36, 24, '#2357b5', .5, .2); for (const [g, f] of both('#ffffff', .5, 0)) { g.fillStyle = f; g.font = `bold 22px sans-serif`; g.textAlign = 'center'; g.fillText('P', OX + 64, OY + 28); }
      },
      alt() { R(0, 0, 128, 128, '#29292b', .9, 0); A(0, 26, 128, 3, 'rgba(255,255,230,.35)'); car(30, 126, 34, '#d9d9d4'); R(0, 0, 128, 24, '#c4c0b7', .9, 0); R(0, 0, 8, 128, '#bcb8af', .9, 0); R(120, 0, 8, 128, '#bcb8af', .9, 0); } },
    /* 14 */ { name: 'container', mini: '#a86a4a', debris: '#9b6a52', kind: 'ind', tintable: true,
      wall() { corrugated('#e6e3de', 7, .6, .35); R(0, 0, 128, 6, '#55595d', .5, .6); R(0, 122, 128, 6, '#55595d', .5, .6); streaks(10, 'rgba(110,60,30,.12)'); },
      ground() { corrugated('#e6e3de', 7, .6, .35); R(0, 0, 128, 6, '#55595d', .5, .6); R(0, 122, 128, 6, '#55595d', .5, .6); R(63, 6, 2, 116, '#55595d'); for (const x of [20, 40, 86, 106]) { R(x, 8, 3, 114, '#6c7074', .4, .8); R(x - 3, 60, 9, 4, '#6c7074', .4, .8); } streaks(8, 'rgba(110,60,30,.12)'); },
      alt() { corrugated('#e6e3de', 7, .6, .35); R(0, 0, 128, 6, '#55595d', .5, .6); R(0, 122, 128, 6, '#55595d', .5, .6); R(10, 16, 40, 18, '#f4f4f0', .7, 0); A(14, 20, 30, 4, 'rgba(0,0,0,.6)'); A(14, 27, 20, 3, 'rgba(0,0,0,.5)'); streaks(10, 'rgba(110,60,30,.12)'); } },
    /* 15 */ { name: 'concrete', mini: '#a8a49b', debris: '#b9b5ac', kind: 'mid',
      wall() { R(0, 0, 128, 128, '#b7b3aa', .95, 0); for (let y = 6; y < 128; y += 10) A(0, y, 128, 1, 'rgba(0,0,0,.07)'); NZ(0, 0, 128, 128, 360, .09); R(0, 40, 128, 50, '#2f3236', .6, .3); glass(4, 46, 120, 44, '#8c9ea9', '#26313a', .08); A(0, 40, 128, 7, 'rgba(0,0,0,.45)'); for (const x of [0, 42, 84, 125]) R(x, 40, 3, 50, '#7d7a74', .8, .1); streaks(5, 'rgba(40,40,40,.08)'); },
      ground() { R(0, 0, 128, 128, '#b7b3aa', .95, 0); NZ(0, 0, 128, 128, 300, .09); R(0, 0, 128, 18, '#a9a59c'); R(0, 18, 128, 110, '#26282b', .7, .2); glass(18, 34, 92, 94, '#97aab5', '#27333c'); for (const x of [0, 60, 120]) R(x, 18, 8, 110, '#b7b3aa', .95, 0); },
      alt() { R(0, 0, 128, 128, '#b7b3aa', .95, 0); NZ(0, 0, 128, 128, 360, .09); R(0, 40, 128, 50, '#2f3236', .6, .3); glass(4, 46, 120, 44, '#8c9ea9', '#26313a', .08); lit(46, 50, 38, 38); A(0, 40, 128, 7, 'rgba(0,0,0,.45)'); for (const x of [0, 42, 84, 125]) R(x, 40, 3, 50, '#7d7a74', .8, .1); } },
  ];
  function damaged(s) {
    s.wall();
    const cx = 44 + rnd() * 40, cy = 40 + rnd() * 34, pts = [];
    for (let k = 0; k < 14; k++) { const a = k / 14 * 6.283, r = 30 + rnd() * 30; pts.push([cx + Math.cos(a) * r * 1.15, cy + Math.sin(a) * r]); }
    PL(pts, '#1b1917', 1, 0);
    PL(pts.map(([x, y]) => [cx + (x - cx) * .7, cy + (y - cy) * .7]), '#2b2723', 1, 0);
    R(cx - 60, cy + 18, 120, 8, '#86827b', .95, 0);
    for (let k = 0; k < 7; k++) { const a = rnd() * 6.28, r0 = 20 + rnd() * 20; LN([[cx + Math.cos(a) * r0, cy + Math.sin(a) * r0], [cx + Math.cos(a) * (r0 + 22), cy + Math.sin(a) * (r0 + 18)]], '#6e4128', 2, .6, .7); }
    for (let k = 0; k < 4; k++) { let x = rnd() * 128, y = rnd() * 128; const p = [[x, y]]; for (let j = 0; j < 5; j++) { x += (rnd() - .5) * 30; y += (rnd() - .5) * 30; p.push([x, y]); } LN(p, '#2a2622', 1.2, 1, 0); }
    NZ(0, 0, 128, 128, 400, .12);
  }
  STYLES.forEach((s, si) => {
    const tiles = [s.wall, s.ground, () => damaged(s), s.alt];
    tiles.forEach((fn, c) => {
      OX = ((si >> 3) * 4 + c) * TS; OY = (si & 7) * TS;
      for (const g of [ag, og]) { g.save(); g.setTransform(RES, 0, 0, RES, 0, 0); g.beginPath(); g.rect(OX, OY, TS, TS); g.clip(); }
      fn();
      for (const g of [ag, og]) g.restore();
    });
  });
  // style index → atlas tile uv origin (variant c: 0 wall, 1 ground, 2 damaged, 3 alt)
  const TUV = (s, c) => [(((s >> 3) * 4 + c) * TS + PAD) / ATL, 1 - ((s & 7) * TS + TS - PAD) / ATL];
  W.STYLES = STYLES;
  W.STYLE = {}; STYLES.forEach((s, i) => { W.STYLE[s.name] = i; });
  const atlasMap = texOf(atlC), atlasORM = texOf(ormC, false);
  W.atlasMap = atlasMap;

  function roofTex() {
    const S = 256, [c, g] = cnv(S, S);
    g.fillStyle = '#9d9a94'; g.fillRect(0, 0, S, S); noise(g, 0, 0, S, S, 5000, .14);
    // membrane seams
    g.fillStyle = 'rgba(0,0,0,.10)'; for (let y = 0; y < S; y += 64) g.fillRect(0, y, S, 2);
    g.fillStyle = 'rgba(255,255,255,.07)'; for (let y = 2; y < S; y += 64) g.fillRect(0, y, S, 1);
    // stains and patches
    for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(${rnd() < .5 ? '40,40,40' : '170,165,155'},${(.05 + rnd() * .08).toFixed(2)})`; g.beginPath(); g.ellipse(rnd() * S, rnd() * S, 10 + rnd() * 30, 6 + rnd() * 18, rnd() * 3, 0, 7); g.fill(); }
    // parapet edge
    g.fillStyle = '#b9b5ad'; g.fillRect(0, 0, S, 6); g.fillRect(0, 0, 6, S); g.fillRect(0, S - 6, S, 6); g.fillRect(S - 6, 0, 6, S);
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(6, 6, S - 12, 3); g.fillRect(6, 6, 3, S - 12);
    return texOf(c);
  }
  function concreteTex() {
    const [c, g] = cnv(64, 64);
    g.fillStyle = '#d2cec7'; g.fillRect(0, 0, 64, 64); noise(g, 0, 0, 64, 64, 600, .22);
    g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(0, 0, 64, 2); g.fillRect(0, 0, 2, 64);
    return texOf(c);
  }
  const TEX_ROOF = roofTex(), TEX_CON = concreteTex();
  W.TEX_CON = TEX_CON;

  function cellMaterial() {
    const m = new THREE.MeshStandardMaterial({ map: atlasMap, roughnessMap: atlasORM, metalnessMap: atlasORM, roughness: 1, metalness: 1, envMapIntensity: .85 });
    m.onBeforeCompile = sh => {
      sh.vertexShader = 'attribute vec2 aTile;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvUv = aTile + uv * ' + INNER.toFixed(6) + ';');
    };
    return m;
  }
  const matSide = cellMaterial();
  const matRoof = new THREE.MeshStandardMaterial({ map: TEX_ROOF, roughness: .95, metalness: 0, envMapIntensity: .4 });
  W.matRoof = matRoof;

  Object.assign(W, { TUV, INNER, atlasORM, matSide, cellMaterial, TEX_ROOF });
})();

/* Skybreaker — npc: civilians, vehicles (cars, buses, trucks, trains, boats), traffic & signals, street lights.  OWNER: npc, traffic & environment agent */
(() => {
  const SB = window.SB, C = SB.C, U = SB.U, W = SB.W;
  const { V3, Qt, rnd, col, M, lathe, capsule, clamp, lerp } = U;
  const { HALF, WORLD } = C;
  const A = SB.A = SB.A || {};
  const scene = SB.scene;
  const _m = new THREE.Matrix4(), _v = new V3(), _v2 = new V3(), _q = new Qt(), _s = new V3(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
  const UP = U.UP, TAU = Math.PI * 2;
  const SKY = (SB.Sky && SB.Sky.U) || { lamp: { value: 0 }, time: { value: 0 }, night: { value: 0 }, wet: { value: 0 } };
  const pick = a => a[Math.floor(rnd() * a.length)];
  const MAP = () => W.map || {};

  /* merge parts [geo, hex, matrix, k1, k2] into one vertex-coloured geometry with an extra vec2 attribute 'ka' (kind / slot, part) */
  function mergeK(parts) {
    let n = 0;
    const gs = parts.map(([g0, , m]) => { const g = g0.index ? g0.toNonIndexed() : g0.clone(); if (m) g.applyMatrix4(m); n += g.attributes.position.count; return g; });
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), cl = new Float32Array(n * 3), ka = new Float32Array(n * 2);
    let o = 0;
    gs.forEach((g, i) => {
      const [, hex, , k1 = 0, k2 = 0] = parts[i], c = col(hex), cnt = g.attributes.position.count;
      pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
      for (let j = 0; j < cnt; j++) { cl[(o + j) * 3] = c.r; cl[(o + j) * 3 + 1] = c.g; cl[(o + j) * 3 + 2] = c.b; ka[(o + j) * 2] = k1; ka[(o + j) * 2 + 1] = k2; }
      o += cnt; g.dispose();
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(cl, 3)); geo.setAttribute('ka', new THREE.BufferAttribute(ka, 2));
    geo.computeBoundingSphere();
    return geo;
  }
  const BOX = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const CYL = (r1, r2, h, s = 10) => new THREE.CylinderGeometry(r1, r2, h, s);
  const SPH = (r, a = 10, b = 8, ...rest) => new THREE.SphereGeometry(r, a, b, ...rest);
  function instMesh(geo, mat, n, shadow, extra) {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceMatrix.array.fill(0);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
    if (extra) for (const [name, size] of extra) { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); }
    m.frustumCulled = false; m.castShadow = !!shadow; m.receiveShadow = true; m.count = n;
    scene.add(m); return m;
  }

  /* ============================================================================================
     CIVILIANS: 5 body types, per-instance skin / clothing / hair colours, vertex-shader walk cycle
     ============================================================================================ */
  // slots: 0 fixed colour, 1 skin, 2 top, 3 bottom, 4 hair/hat.  parts: 0 torso, 1/2 thigh L/R, 3/4 shin L/R, 5/6 upper arm L/R, 7/8 forearm L/R, 9 head
  const SK = 1, TP = 2, BT = 3, HR = 4;
  const Y = h => h - .95;
  // light tapered limb hanging down from the origin (fewer triangles than U.capsule)
  const limb = (r1, r2, len, seg = 6) => lathe([[1e-4, -len - r2 * .85], [r2 * .72, -len - r2 * .55], [r2, -len], [r1, 0], [r1 * .72, r1 * .55], [1e-4, r1 * .85]], Math.min(seg, 7));
  function personGeo(v) {
    const P = [];
    const add = (g, hex, m, slot, part) => P.push([g, hex, m, slot, part]);
    const fem = v === 2 || v === 3;
    const ax = fem ? .178 : .19;
    // legs
    for (const s of [1, -1]) {
      const pt = s > 0 ? 1 : 2, ps = s > 0 ? 3 : 4;
      const thighSlot = v === 2 ? SK : BT, shinSlot = v === 2 ? SK : BT;
      add(limb(fem ? .074 : .08, .062, .41, 8), '#ffffff', M(s * .095, Y(.92), 0), thighSlot, pt);
      add(limb(.061, .046, .41, 8), '#ffffff', M(s * .095, Y(.5), 0), shinSlot, ps);
      const shoe = v === 1 ? '#141414' : v === 2 ? '#3a1d1d' : v === 4 ? '#3b2a1e' : '#e9e9e6';
      add(SPH(.062, 6, 4), shoe, M(s * .095, Y(.055), .045, 0, 0, 0, 1, .7, 1.85), 0, ps);
      if (v === 0 || v === 3) add(BOX(.11, .025, .24), '#5a5a5a', M(s * .095, Y(.012), .045), 0, ps);
    }
    // pelvis / torso
    if (v === 2) {
      add(lathe([[.001, 1.0], [.14, 1.0], [.125, 1.08], [.14, 1.2], [.165, 1.32], [.155, 1.42], [.085, 1.48], [.001, 1.49]], 9), '#ffffff', M(0, -.95, 0, 0, 0, 0, 1, 1, .7), TP, 0);
      add(lathe([[.135, 1.02], [.165, .92], [.2, .66], [.215, .6], [.2, .595]], 10), '#ffffff', M(0, -.95, 0, 0, 0, 0, 1, 1, .8), TP, 0);
    } else {
      add(lathe([[.001, .8], [.13, .8], [.168, .88], [.162, .99], [.001, 1.01]], 9), '#ffffff', M(0, -.95, 0, 0, 0, 0, 1, 1, .74), BT, 0);
      const prof = fem ? [[.001, .96], [.14, .97], [.13, 1.07], [.145, 1.2], [.168, 1.33], [.158, 1.43], [.085, 1.49], [.001, 1.5]]
        : v === 4 ? [[.001, .95], [.17, .96], [.175, 1.08], [.18, 1.22], [.195, 1.36], [.18, 1.45], [.09, 1.5], [.001, 1.51]]
          : [[.001, .95], [.158, .96], [.16, 1.06], [.165, 1.2], [.188, 1.35], [.176, 1.45], [.09, 1.5], [.001, 1.51]];
      add(lathe(prof, 9), '#ffffff', M(0, -.95, 0, 0, 0, 0, 1, 1, .68), TP, 0);
      if (v === 0 || v === 1) add(CYL(.163, .163, .045, 12), v === 1 ? '#1a1a1a' : '#4a3222', M(0, Y(.985), 0, 0, 0, 0, 1, 1, .72), 0, 0);
      if (v === 4) add(lathe([[.172, 1.0], [.19, .86], [.215, .56], [.205, .54]], 10), '#ffffff', M(0, -.95, 0, 0, 0, 0, 1, 1, .78), TP, 0);
      if (v === 1) {
        add(lathe([[.165, .87], [.17, .99]], 9), '#ffffff', M(0, -.95, 0, 0, 0, 0, 1, 1, .7), TP, 0);
        add(BOX(.1, .16, .02), '#f2f2ef', M(0, Y(1.39), .108, -.18, 0, 0), 0, 0);
        add(BOX(.038, .24, .018), pick(['#7a1f2a', '#1f3a6a', '#2a2a2a', '#5a3a6a']), M(0, Y(1.3), .118, -.12, 0, 0), 0, 0);
        for (const s of [1, -1]) add(BOX(.05, .2, .015), '#ffffff', M(s * .055, Y(1.38), .11, -.15, 0, s * .3), TP, 0);
      }
      if (v === 3) add(BOX(.26, .32, .12), pick(['#384a5e', '#5a2e2e', '#2e4a36', '#3a3a3a']), M(0, Y(1.24), -.16), 0, 0);
      if (v === 0) add(CYL(.06, .075, .03, 10), '#ffffff', M(0, Y(1.49), 0), TP, 0);
      if (v === 4) add(CYL(.085, .1, .08, 12), '#8a2a2a', M(0, Y(1.5), 0), 0, 0);
    }
    add(CYL(.045, .05, .12, 8), '#ffffff', M(0, Y(1.53), 0), SK, 0);
    // arms
    for (const s of [1, -1]) {
      const pu = s > 0 ? 5 : 6, pf = s > 0 ? 7 : 8;
      const upSlot = v === 2 ? SK : TP, foSlot = v === 0 || v === 2 ? SK : TP;
      add(SPH(.062, 6, 4), '#ffffff', M(s * (ax - .01), Y(1.42), 0), v === 2 ? SK : TP, pu);
      add(limb(.056, .047, .28, 8), '#ffffff', M(s * ax, Y(1.43), 0, 0, 0, s * .05), upSlot, pu);
      if (v === 0) add(limb(.062, .058, .12, 8), '#ffffff', M(s * ax, Y(1.43), 0, 0, 0, s * .05), TP, pu);
      add(limb(.047, .038, .26, 8), '#ffffff', M(s * (ax + .015), Y(1.15), 0), foSlot, pf);
      add(SPH(.046, 6, 4), '#ffffff', M(s * (ax + .02), Y(.865), .005, 0, 0, 0, .75, 1.15, .55), SK, pf);
    }
    if (v === 1) { add(BOX(.07, .26, .34), '#3a2a1e', M(-(ax + .02), Y(.72), 0), 0, 8); add(BOX(.02, .05, .1), '#1a1a1a', M(-(ax + .02), Y(.865), 0), 0, 8); }
    if (v === 2) add(BOX(.05, .16, .2), pick(['#6a2a2a', '#2a2a2a', '#c9a35a']), M(ax + .07, Y(1.2), 0, 0, 0, .1), 0, 0);
    // head
    add(SPH(.105, 10, 7), '#ffffff', M(0, Y(1.66), 0, 0, 0, 0, .9, 1.08, .98), SK, 9);
    add(BOX(.028, .05, .04), '#ffffff', M(0, Y(1.645), .1, .15, 0, 0), SK, 9);
    for (const s of [1, -1]) {
      add(SPH(.026, 4, 3), '#ffffff', M(s * .094, Y(1.655), -.005, 0, 0, 0, .5, 1, .8), SK, 9);
      add(SPH(.016, 4, 3), '#17120f', M(s * .035, Y(1.682), .09), 0, 9);
      add(BOX(.04, .011, .012), '#ffffff', M(s * .035, Y(1.708), .094), HR, 9);
    }
    add(BOX(.04, .008, .01), '#9a5a50', M(0, Y(1.61), .097), 0, 9);
    // hair / hats
    if (v === 0 || v === 1) {
      add(SPH(.113, 10, 5, 0, TAU, 0, Math.PI * .52), '#ffffff', M(0, Y(1.673), -.01, -.12, 0, 0, .94, .95, 1.02), HR, 9);
    } else if (v === 2) {
      add(SPH(.116, 10, 5, 0, TAU, 0, Math.PI * .56), '#ffffff', M(0, Y(1.668), -.008, -.1, 0, 0, .96, 1, 1.04), HR, 9);
      add(limb(.1, .08, .3, 10), '#ffffff', M(0, Y(1.69), -.045, .08, 0, 0, 1, 1, .55), HR, 9);
    } else if (v === 3) {
      add(SPH(.114, 10, 5, 0, TAU, 0, Math.PI * .55), '#ffffff', M(0, Y(1.67), -.008, -.1, 0, 0, .95, .98, 1.03), HR, 9);
      add(limb(.036, .022, .22, 8), '#ffffff', M(0, Y(1.71), -.11, .55, 0, 0), HR, 9);
    } else {
      add(SPH(.11, 10, 5, 0, TAU, 0, Math.PI * .5), '#9a9a9a', M(0, Y(1.665), -.01, -.1, 0, 0, .94, .9, 1.02), 0, 9);
      add(CYL(.165, .165, .014, 16), '#ffffff', M(0, Y(1.725), 0), HR, 9);
      add(CYL(.1, .108, .11, 14), '#ffffff', M(0, Y(1.78), 0), HR, 9);
      add(CYL(.109, .109, .022, 14), '#2a2a2a', M(0, Y(1.745), 0), 0, 9);
    }
    return mergeK(P);
  }

  const PPL_VS_HEAD = `attribute vec2 ka;attribute vec3 aSkin,aTop,aBot,aHair;attribute vec4 aAnim;attribute vec3 aLook;
mat3 rX(float a){float c=cos(a),s=sin(a);return mat3(1.,0.,0.,0.,c,s,0.,-s,c);}
mat3 rZ(float a){float c=cos(a),s=sin(a);return mat3(c,s,0.,-s,c,0.,0.,0.,1.);}
mat3 rY(float a){float c=cos(a),s=sin(a);return mat3(c,0.,-s,0.,1.,0.,s,0.,c);}
// poses: 0 walk/run, 1 point, 2 cover the head, 3 phone, 4 flail in the air, 5 wave, 6 arms folded, 7 panic run with the arms up,
// 8 struggling in a grip, 9 lying hurt, 10 hands up, 11 falling over, 12 pushing up from the ground
// L = hip pitch, hip spread, knee; R = shoulder pitch, spread, elbow; B = lean, twist, head pitch
void npcPose(float pose,float side,float ph,float sw,float cr,out vec3 L,out vec3 R,out vec3 B){
  bool right=side<0.;
  float lp=ph+(right?3.14159:0.),ap=ph+(right?0.:3.14159),run=max(0.,sw-.65)*2.8;
  L=vec3(-sin(lp)*(.5+run*.22)*sw-cr*1.35,0.,max(0.,sin(lp-1.3))*(1.05+run*.4)*sw+.08*sw+cr*2.15);
  R=vec3(-sin(ap)*(.42+run*.3)*sw,.05+run*.08,-(.18+.4*sw*max(0.,-sin(ap)))-sw*.25-run*.75);
  B=vec3(run*.13+cr*.55,sin(ph)*.12*sw,0.);
  if(pose<.5){B.y+=sin(ph*.31)*.05*(1.-sw);R.y+=sin(ph*.5)*.02;}
  else if(pose<1.5){if(right)R=vec3(-2.45+sin(ph*1.1)*.08,.08,-.1);else R=vec3(-.25,.1,-.6);B.y+=.18;}
  else if(pose<2.5){R=vec3(-2.6+sin(ph*9.)*.03,.35,-1.95);B.x+=.12;B.z=-.35;}
  else if(pose<3.5){if(right)R=vec3(-.4,.38,-2.35);B.z=-.08;}
  else if(pose<4.5){
    L=vec3(-.6+sin(ph*1.1+side)*.75,.12+sin(ph*.7+side)*.12,.75+cos(ph*1.1+side)*.55);
    R=vec3(-1.4+sin(ph*1.3+side*2.)*1.1,1.2+sin(ph*.9+side)*.4,-.6+sin(ph*1.6+side)*.35);
    B=vec3(sin(ph*.8)*.3,sin(ph*.55)*.35,sin(ph*.9)*.25);
  }
  else if(pose<5.5){if(right)R=vec3(-.2,2.5+sin(ph*2.6)*.35,-.5);}
  else if(pose<6.5){R=vec3(-.55,.25,-1.35);}
  else if(pose<7.5){R=vec3(-2.75+sin(ph*1.+side*1.6)*.35,.32+sin(ph*.8+side)*.2,-.45-sin(ph*1.+side)*.35);B.z=.1;}
  else if(pose<8.5){
    L=vec3(-.55+sin(ph*.95+(right?3.14:0.))*.7,.08,.75+cos(ph*.95+(right?3.14:0.))*.6);
    if(right)R=vec3(-2.3+sin(ph*1.7)*.12,-.12,-1.55);else R=vec3(-1.5+sin(ph*1.15)*.75,.45+sin(ph*.8)*.3,-1.1+sin(ph*1.5)*.5);
    B=vec3(.12+sin(ph*.6)*.14,sin(ph*.95)*.3,.2);
  }
  else if(pose<9.5){
    if(right){L=vec3(-.62+sin(ph*.35)*.05,.1,1.1);R=vec3(-.35,-.05,-1.5+sin(ph*.8)*.04);}
    else{L=vec3(-.03,.14,.06);R=vec3(.05,1.05,-.45);}
    B=vec3(.06+sin(ph*.8)*.03,0.,sin(ph*.4)*.12);
  }
  else if(pose<10.5){R=vec3(-.25,1.25+sin(ph*7.)*.02,0.);B.z=.05;}
  else if(pose<11.5){
    L=vec3(right?-.75:.35,.06,right?.95:.5);R=vec3(-1.9+side*.25,.35,-.5);B=vec3(.2,0.,.45);
  }
  else{L=vec3(right?-1.5:-.5,.08,right?1.75:1.35);R=vec3(right?-1.1:-.8,.2,-.35);B=vec3(.55,right?.0:.0,.25);}
}
void npcAnim(inout vec3 p,inout vec3 n){
  float part=ka.y,ph=aAnim.x,sw=aAnim.y,cr=aAnim.w;
  float side=mod(part,2.)>.5?1.:-1.;
  float was=floor(aAnim.z/16.),pose=aAnim.z-was*16.;
  vec3 L,R,B;npcPose(pose,side,ph,sw,cr,L,R,B);
  if(aLook.z<.999){vec3 l,r,b;npcPose(was,side,ph,sw,cr,l,r,b);L=mix(l,L,aLook.z);R=mix(r,R,aLook.z);B=mix(b,B,aLook.z);}
  if(part>.5&&part<4.5){
    vec3 HIP=vec3(side*.095,-.03,0.),KNEE=vec3(side*.095,-.45,0.);
    if(part>2.5){mat3 r=rX(L.z);p=r*(p-KNEE)+KNEE;n=r*n;}
    mat3 r=rX(L.x)*rZ(side*L.y);p=r*(p-HIP)+HIP;n=r*n;
  }else if(part>4.5&&part<8.5){
    vec3 SH=vec3(side*.19,.48,0.),EL=vec3(side*.205,.2,0.);
    // hands up: the forearms point to the sky, the upper arms out to the sides
    float up=(pose>9.5&&pose<10.5?aLook.z:0.)+(was>9.5&&was<10.5?1.-aLook.z:0.);
    if(part>6.5){mat3 r=rZ(side*up*1.75)*rX(R.z);p=r*(p-EL)+EL;n=r*n;}
    mat3 r=rX(R.x)*rZ(side*R.y);p=r*(p-SH)+SH;n=r*n;
  }else if(part>8.5){
    mat3 r=rY(aLook.y)*rX(-aLook.x-B.z);vec3 NK=vec3(0.,.57,0.);p=r*(p-NK)+NK;n=r*n;
  }
  if(part<.5||part>4.5){
    mat3 r=rX(B.x)*rY(B.y);vec3 PV=vec3(0.,-.05,0.);p=r*(p-PV)+PV;n=r*n;
  }
  p.y+=cos(ph*2.)*.022*sw-cr*.4;
}
`;
  const pplMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .82, metalness: 0, envMapIntensity: .45 });
  pplMat.onBeforeCompile = sh => {
    sh.vertexShader = PPL_VS_HEAD + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(normal);vec3 npcP=position;npcAnim(npcP,objectNormal);')
      .replace('#include <begin_vertex>', 'vec3 transformed=npcP;')
      .replace('#include <color_vertex>', 'vColor=color;{float sl=ka.x;if(sl>.5){vColor*=sl<1.5?aSkin:sl<2.5?aTop:sl<3.5?aBot:aHair;}}');
  };
  pplMat.customProgramCacheKey = () => 'npcPeople';

  const PAL = {
    skin: ['#f3d2b8', '#eac0a0', '#e0b08a', '#d9a47c', '#c68a62', '#b07850', '#a8714c', '#8a5a3a', '#6e452c', '#55341f', '#f0c6a6', '#c99572'],
    casual: ['#d9473b', '#2f6fb0', '#f0c43c', '#f4f4f0', '#2d9a64', '#e07aa8', '#7d5bc4', '#e8893a', '#2b2b2e', '#3fb3c4', '#8f9499', '#5a7a3a', '#c9b28a', '#1f3a5a', '#b23a5a'],
    suit: ['#1f2430', '#2b2f38', '#3a3f4a', '#4a4038', '#1c2a3e', '#5a5e66', '#23262b'],
    dress: ['#c8324a', '#2c5fa8', '#e8b830', '#2f8a5c', '#d86ca0', '#f2efe6', '#1e1e22', '#7a4ab0', '#e07a38', '#3a9ab0'],
    bot: ['#2b3a55', '#3b4b6e', '#1f1f22', '#5a4a38', '#8a7a5a', '#4a4f57', '#6b6f75', '#2c4a3a', '#c9bfa8', '#33415c'],
    coat: ['#5a4636', '#2e3440', '#6b5a48', '#3c3c3c', '#7a2e2e', '#1f2a3a', '#8c7a5c', '#4a5a3a'],
    hair: ['#141110', '#1c1410', '#2a1a10', '#4a2e18', '#6b4a2a', '#a87a40', '#d8b870', '#8a3a1a', '#9a9a9a', '#1a1a1a', '#3a2414'],
    grey: ['#9a9a9a', '#c8c6c0', '#e0ddd5', '#7a7672'],
    hat: ['#2a2a2a', '#5a4636', '#3a3f4a', '#7a2e2e', '#c9b28a', '#2e3a2e'],
  };
  const PCAP = [160, 115, 110, 125, 90];                    // instances per body type
  const PTYPES = PCAP.map((n, v) => {
    const geo = personGeo(v);
    const mesh = instMesh(geo, pplMat, n, false, [['aSkin', 3], ['aTop', 3], ['aBot', 3], ['aHair', 3], ['aAnim', 4], ['aLook', 3]]);
    const at = geo.attributes;
    return { v, n, mesh, used: 0, vis: 0, A: at.aAnim, L: at.aLook, CA: [at.aSkin, at.aTop, at.aBot, at.aHair] };
  });
  function dressPerson(p) {
    const pc = p.col = new Float32Array(12);
    const set = (k, hex) => { const c = col(hex); pc[k * 3] = c.r; pc[k * 3 + 1] = c.g; pc[k * 3 + 2] = c.b; };
    const old = p.vt === 4 || rnd() < .08;
    set(0, pick(PAL.skin));
    set(1, pick(p.vt === 1 ? PAL.suit : p.vt === 2 ? PAL.dress : p.vt === 4 ? PAL.coat : PAL.casual));
    set(2, pick(p.vt === 1 ? PAL.suit.concat(['#2a2a2a']) : PAL.bot));
    set(3, p.vt === 4 ? pick(PAL.hat) : old && rnd() < .5 ? pick(PAL.grey) : pick(PAL.hair));
  }

  /* ============================================================================================
     VEHICLES: instanced per body type; paint via instance colour, lights/sirens/glass via per-vertex kind
     kinds: 0 fixed, 1 paint, 2 headlight, 3 tail light, 4 siren red, 5 siren blue, 6 glass, 7 lit glass/sign, 8 chrome, 9 rubber/plastic
     ============================================================================================ */
  const vMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .4, metalness: .3, clearcoat: 1, clearcoatRoughness: .07, envMapIntensity: 1.1 });
  vMat.onBeforeCompile = sh => {
    sh.uniforms.uLamp = SKY.lamp; sh.uniforms.uTime = SKY.time;
    sh.vertexShader = 'attribute vec2 ka;attribute vec4 aSt;uniform float uLamp,uTime;varying vec3 vEm;varying vec3 vRMC;\n' + sh.vertexShader.replace('#include <color_vertex>', `
vColor=color;float vk=ka.x;
#ifdef USE_INSTANCING_COLOR
if(vk>.5&&vk<1.5)vColor*=instanceColor;
#endif
vRMC=vk<.5?vec3(.6,.1,0.):vk<1.5?vec3(.36,.45,1.):vk<5.5?vec3(.2,0.,.6):vk<6.5?vec3(.03,.5,.6):vk<7.5?vec3(.1,.1,.4):vk<8.5?vec3(.16,1.,.3):vec3(.88,0.,0.);
vEm=vec3(0.);
if(vk>1.5&&vk<2.5)vEm=vec3(1.,.95,.82)*(.12+uLamp*2.4);
else if(vk>2.5&&vk<3.5)vEm=vec3(1.,.04,.02)*(.18+uLamp*.9+aSt.y*2.4);
else if(vk>3.5&&vk<5.5){float on=aSt.z*step(.5,fract(uTime*2.6+(vk>4.5?.5:0.)));vEm=(vk<4.5?vec3(1.,.04,.03):vec3(.06,.2,1.))*(on*3.2+.05);}
else if(vk>6.5&&vk<7.5)vEm=vec3(1.,.88,.62)*(uLamp*.9+.04)*aSt.w;
vColor=mix(vColor,vec3(.028,.026,.024),aSt.x);vEm*=1.-aSt.x;vRMC=mix(vRMC,vec3(.95,0.,0.),aSt.x);`);
    sh.fragmentShader = 'varying vec3 vEm;varying vec3 vRMC;\n' + sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=vRMC.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=vRMC.y;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef CLEARCOAT\nmaterial.clearcoat*=vRMC.z;\n#endif')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vEm;');
  };
  vMat.customProgramCacheKey = () => 'npcVehicle';

  // side profile (x = forward, y = up) extruded across the width, so +x of the profile becomes +Z (forward) of the car
  function ext(pts, depth, bevel = .05) {
    // bevel inside the outline so the outer size stays as given (lights and bumpers sit on the surface)
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))), { depth: Math.max(.01, depth - 2 * bevel), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, steps: 1, curveSegments: 6 });
    g.translate(0, 0, -(depth - 2 * bevel) / 2); g.rotateY(-Math.PI / 2); return g;
  }
  // top-view outline (x = right, y = forward) extruded downward: hulls
  function hull(pts, depth, top, bevel = .2) {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))), { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, steps: 1, curveSegments: 10 });
    g.rotateX(Math.PI / 2); g.translate(0, top, 0); return g;
  }
  const PAINT = '#ffffff', GLASS = '#1d2a36', RUB = '#151617', PLAS = '#232527', CHROME = '#cfd4d9';
  function wheels(r, w, x, zs) {
    const out = [];
    for (const z of zs) for (const s of [-1, 1]) {
      out.push([CYL(r, r, w, 16), RUB, M(s * x, r, z, 0, 0, Math.PI / 2), 9]);
      out.push([CYL(r * .62, r * .62, w + .02, 12), CHROME, M(s * x, r, z, 0, 0, Math.PI / 2), 8]);
      out.push([CYL(r * .2, r * .2, w + .04, 8), '#3a3d40', M(s * x, r, z, 0, 0, Math.PI / 2), 0]);
    }
    return out;
  }
  const headL = (z, y, x, w = .36, h = .13) => [-1, 1].map(s => [BOX(w, h, .06), '#f4f1e6', M(s * x, y, z), 2]);
  const tailL = (z, y, x, w = .34, h = .13) => [-1, 1].map(s => [BOX(w, h, .06), '#a8141a', M(s * x, y, z), 3]);
  const mirrors = (z, y, x) => [-1, 1].flatMap(s => [[BOX(.05, .05, .18), PLAS, M(s * (x - .04), y, z + .05), 9], [BOX(.2, .12, .08), PAINT, M(s * (x + .06), y + .02, z), 1]]);
  const plate = (z, y) => [BOX(.5, .12, .02), '#e8e6dc', M(0, y, z), 0];
  function vgeo(parts, hy) { const g = mergeK(parts); g.translate(0, -hy, 0); return g; }

  function sedanParts(o = {}) {
    const W_ = 1.76;
    return [
      [ext([[-2.32, .3], [2.3, .3], [2.4, .48], [2.34, .74], [1.05, .93], [-1.5, .96], [-2.27, .9], [-2.38, .64]], W_, .07), PAINT, null, 1],
      [ext([[1.02, .92], [.25, 1.37], [-.95, 1.39], [-1.54, .95]], W_ - .14, .03), GLASS, null, 6],
      [ext([[.23, 1.36], [-.93, 1.38], [-.95, 1.44], [.2, 1.42]], W_ - .1, .03), PAINT, null, 1],
      [BOX(W_ - .06, .36, .08), PAINT, M(0, 1.14, -.33, .0, 0, 0), 1],
      [BOX(W_ + .04, .2, .14), PLAS, M(0, .42, 2.36), 9], [BOX(W_ + .04, .2, .14), PLAS, M(0, .42, -2.34), 9],
      [BOX(.8, .16, .04), '#0f1012', M(0, .62, 2.42), 9],
      ...headL(2.4, .68, .6), ...tailL(-2.4, .72, .62), plate(2.45, .42), plate(-2.42, .5),
      ...mirrors(.95, .98, .9),
      [BOX(W_ - .1, .25, 4.2), '#111214', M(0, .32, 0), 9],
      ...wheels(.34, .24, .82, [1.42, -1.4]),
      ...(o.extra || []),
    ];
  }
  const VDEF = [
    { name: 'sedan', label: 'a car', n: 170, r: 2.4, hy: .75, mass: 3, len: 4.7, w: 1.8, drive: 1, park: 1,
      cols: ['#b8202a', '#f2f2ef', '#18191d', '#2c63c4', '#d9a521', '#9aa3ab', '#24704f', '#575f6b', '#6e1824', '#c4c9ce', '#2b3a55'], build: () => sedanParts() },
    { name: 'hatch', label: 'a car', n: 110, r: 2.1, hy: .74, mass: 2.6, len: 4.0, w: 1.74, drive: .7, park: 1,
      cols: ['#e04a2e', '#f4f4f1', '#3a7ad0', '#f2c230', '#2b2c31', '#7fb33a', '#a7aeb5', '#d6336c', '#38b0b8'],
      build: () => [
        [ext([[-1.96, .3], [1.96, .3], [2.04, .5], [1.98, .72], [.92, .91], [-1.86, .97], [-2.02, .74]], 1.72, .08), PAINT, null, 1],
        [ext([[.9, .9], [.12, 1.37], [-1.68, 1.39], [-1.9, .96]], 1.58, .03), GLASS, null, 6],
        [ext([[.1, 1.36], [-1.66, 1.38], [-1.7, 1.45], [.07, 1.43]], 1.62, .03), PAINT, null, 1],
        [BOX(1.7, .36, .08), PAINT, M(0, 1.14, -.5), 1],
        [BOX(1.78, .2, .14), PLAS, M(0, .42, 2.0), 9], [BOX(1.78, .2, .14), PLAS, M(0, .42, -2.0), 9], [BOX(.7, .14, .04), '#0f1012', M(0, .6, 2.06), 9],
        ...headL(2.03, .68, .58, .32), ...tailL(-2.03, .86, .66, .14, .3), plate(2.08, .42), plate(-2.06, .5), ...mirrors(.85, .97, .87),
        [BOX(1.62, .25, 3.5), '#111214', M(0, .32, 0), 9], ...wheels(.33, .23, .8, [1.25, -1.25])] },
    { name: 'suv', label: 'an SUV', n: 100, r: 2.6, hy: .92, mass: 3.6, len: 4.9, w: 1.92, drive: .8, park: 1,
      cols: ['#1b1d22', '#f2f2ef', '#575f6b', '#6e1824', '#1f3658', '#8c8f93', '#3a4a3a', '#7a6a58'],
      build: () => [
        [ext([[-2.4, .44], [2.38, .44], [2.48, .64], [2.42, 1.0], [1.3, 1.13], [-2.38, 1.15], [-2.48, .9]], 1.86, .08), PAINT, null, 1],
        [ext([[1.28, 1.13], [.7, 1.71], [-2.24, 1.73], [-2.36, 1.15]], 1.74, .03), GLASS, null, 6],
        [ext([[.66, 1.7], [-2.22, 1.72], [-2.24, 1.8], [.6, 1.78]], 1.78, .03), PAINT, null, 1],
        [BOX(1.84, .55, .1), PAINT, M(0, 1.43, -.4), 1],
        [BOX(.06, .06, 2.6), '#202224', M(-.72, 1.84, -.8), 8], [BOX(.06, .06, 2.6), '#202224', M(.72, 1.84, -.8), 8],
        [BOX(1.96, .3, .16), PLAS, M(0, .6, 2.44), 9], [BOX(1.96, .3, .16), PLAS, M(0, .6, -2.44), 9], [BOX(1.1, .3, .05), '#0e0f10', M(0, .86, 2.5), 9],
        ...headL(2.47, .95, .7, .38, .14), ...tailL(-2.5, 1.0, .8, .16, .34), plate(2.53, .6), plate(-2.52, .78), ...mirrors(1.2, 1.18, .97),
        [BOX(.4, .1, 3.2), PLAS, M(-.97, .55, 0), 9], [BOX(.4, .1, 3.2), PLAS, M(.97, .55, 0), 9],
        [BOX(1.7, .4, 4.4), '#111214', M(0, .45, 0), 9], ...wheels(.42, .3, .9, [1.52, -1.52]),
        [CYL(.38, .38, .22, 14), RUB, M(0, 1.05, -2.55, Math.PI / 2, 0, 0), 9]] },
    { name: 'pickup', label: 'a pickup truck', n: 55, r: 2.8, hy: .95, mass: 3.8, len: 5.4, w: 1.94, drive: .45, park: .6,
      cols: ['#b8202a', '#1f3658', '#f2f2ef', '#2b2c31', '#7a6a58', '#3a5a3a', '#9aa3ab', '#c26a2a'],
      build: () => [
        [ext([[-2.62, .46], [2.62, .46], [2.7, .66], [2.64, 1.04], [1.5, 1.15], [-.38, 1.15], [-.38, .86], [-2.64, .86], [-2.7, .62]], 1.9, .07), PAINT, null, 1],
        [ext([[1.48, 1.15], [.95, 1.76], [-.3, 1.78], [-.36, 1.15]], 1.76, .03), GLASS, null, 6],
        [ext([[.92, 1.75], [-.28, 1.77], [-.3, 1.84], [.88, 1.82]], 1.8, .03), PAINT, null, 1],
        ...[-1, 1].map(s => [BOX(.08, .36, 2.28), PAINT, M(s * .91, 1.03, -1.5), 1]), [BOX(1.9, .36, .08), PAINT, M(0, 1.03, -2.63), 1],
        [BOX(1.74, .04, 2.2), '#2a2b2d', M(0, .88, -1.5), 9],
        [BOX(2.0, .28, .16), CHROME, M(0, .62, 2.66), 8], [BOX(2.0, .22, .14), PLAS, M(0, .58, -2.68), 9], [BOX(1.2, .34, .05), '#0e0f10', M(0, .88, 2.7), 9],
        ...headL(2.68, .94, .72, .34, .16), ...tailL(-2.69, 1.0, .88, .12, .3), plate(2.75, .62), plate(-2.76, .6), ...mirrors(1.35, 1.2, .98),
        [BOX(1.7, .4, 5.0), '#111214', M(0, .46, 0), 9], ...wheels(.42, .3, .9, [1.7, -1.62])] },
    { name: 'taxi', label: 'a taxi', n: 55, r: 2.4, hy: .75, mass: 3, len: 4.7, w: 1.8, drive: .5, park: .25, sign: 1,
      cols: ['#f2b705', '#f4c20d', '#eab308'],
      build: () => sedanParts({ extra: [[BOX(.78, .24, .32), '#f6f2e2', M(0, 1.58, -.35), 7], [BOX(.82, .05, .36), '#202020', M(0, 1.45, -.35), 9],
        ...[-1, 1].map(s => [BOX(.02, .1, 3.0), '#151515', M(s * .9, .78, 0), 0])] }) },
    { name: 'police', label: 'a police car', n: 18, r: 2.4, hy: .75, mass: 3.2, len: 4.7, w: 1.8, drive: .14, park: .08, siren: 1,
      cols: ['#11161f', '#141414'],
      build: () => sedanParts({ extra: [
        ...[-1, 1].map(s => [BOX(.02, .4, 2.0), '#f4f4f1', M(s * .9, .66, .2), 0]),
        [BOX(1.15, .1, .34), '#1a1a1a', M(0, 1.47, -.35), 9], [BOX(.5, .14, .28), '#d81e1e', M(-.3, 1.57, -.35), 4], [BOX(.5, .14, .28), '#1e4ad8', M(.3, 1.57, -.35), 5],
        [BOX(1.9, .26, .2), '#151515', M(0, .55, 2.48), 9]] }) },
    { name: 'van', label: 'a van', n: 50, r: 2.9, hy: 1.15, mass: 4.5, len: 5.5, w: 1.98, drive: .45, park: .4,
      cols: ['#f4f4f1', '#e8e6df', '#d7dde2', '#f4f4f1', '#2d4f8a', '#b8202a'],
      build: () => [
        [ext([[-2.72, .4], [2.72, .4], [2.8, .66], [2.66, 1.06], [1.88, 1.3], [1.42, 2.24], [-2.72, 2.28]], 1.96, .08), PAINT, null, 1],
        [ext([[1.86, 1.31], [1.44, 2.13], [.95, 2.13], [.95, 1.31]], 2.0, .02), GLASS, null, 6],
        [BOX(.02, .7, .9), GLASS, M(-.99, 1.75, .3), 6], [BOX(.02, .7, .9), GLASS, M(.99, 1.75, .3), 6],
        [BOX(1.96, .03, 4.9), '#d0d3d6', M(0, 2.29, -.3), 0],
        [BOX(2.06, .24, .16), PLAS, M(0, .52, 2.8), 9], [BOX(2.06, .24, .16), PLAS, M(0, .52, -2.78), 9], [BOX(1.2, .3, .05), '#0e0f10', M(0, .85, 2.83), 9],
        [BOX(.02, 1.5, .03), '#3a3a3a', M(0, 1.4, -2.79), 9],
        ...headL(2.78, .95, .74, .36, .16), ...tailL(-2.79, 1.2, .92, .14, .5), plate(2.86, .52), plate(-2.86, .62), ...mirrors(1.6, 1.4, 1.02),
        [BOX(1.8, .3, 5.0), '#111214', M(0, .4, 0), 9], ...wheels(.38, .28, .92, [1.8, -1.8])] },
    { name: 'bus', label: 'the bus', n: 26, r: 6.2, hy: 1.62, mass: 10, len: 12.3, w: 2.55, drive: .22, park: 0, sign: 1,
      cols: ['#f4f4f1', '#e9ecef', '#f2d23a'],
      build: () => [
        [ext([[-6, .45], [6, .45], [6.1, .9], [6.07, 3.0], [5.82, 3.26], [-5.92, 3.26], [-6.06, 3.0]], 2.5, .08), PAINT, null, 1],
        [ext([[-5.6, 1.72], [5.5, 1.72], [5.52, 2.9], [-5.6, 2.9]], 2.54, .02), '#26333f', null, 7],
        [ext([[-6.04, .72], [6.09, .72], [6.1, 1.4], [-6.04, 1.4]], 2.54, .02), '#2d62c4', null, 0],
        [ext([[5.95, 1.15], [6.12, 1.15], [6.12, 2.92], [5.95, 2.92]], 2.34, .02), GLASS, null, 6],
        [BOX(1.6, .32, .04), '#141414', M(0, 3.08, 6.1), 9], [BOX(1.4, .2, .05), '#ffb020', M(0, 3.08, 6.13), 7],
        ...[0, 1, 2, 3].map(k => [BOX(.02, 1.2, .06), '#3a3d40', M(-1.27, 2.3, -4.3 + k * 2.7), 0]),
        ...[0, 1, 2, 3].map(k => [BOX(.02, 1.2, .06), '#3a3d40', M(1.27, 2.3, -4.3 + k * 2.7), 0]),
        [BOX(.04, 2.3, 1.1), GLASS, M(-1.27, 1.6, 4.6), 6], [BOX(.04, 2.3, 1.1), GLASS, M(-1.27, 1.6, -.2), 6],
        [BOX(2.2, .5, 2.6), '#d8dde2', M(0, 3.5, -1.2), 0],
        [BOX(2.6, .3, .16), PLAS, M(0, .55, 6.12), 9], [BOX(2.6, .3, .16), PLAS, M(0, .55, -6.1), 9],
        ...headL(6.12, 1.0, .95, .34, .16), ...tailL(-6.1, 1.1, 1.0, .2, .4),
        [BOX(.06, .5, .22), PLAS, M(-1.35, 2.6, 5.7), 9], [BOX(.06, .5, .22), PLAS, M(1.35, 2.6, 5.7), 9],
        [BOX(2.3, .3, 11.5), '#111214', M(0, .45, 0), 9], ...wheels(.5, .34, 1.1, [4.0, -3.4])] },
    { name: 'truck', label: 'a delivery truck', n: 32, r: 4.0, hy: 1.6, mass: 7, len: 7.6, w: 2.4, drive: .25, park: .15, sign: 0,
      cols: ['#d0262e', '#1f5aa8', '#2a8a4a', '#f2a51a', '#4a4f57', '#ffffff'],
      build: () => [
        [ext([[1.4, .55], [3.72, .55], [3.8, .85], [3.74, 1.5], [3.4, 1.62], [3.1, 2.9], [1.4, 2.95]], 2.3, .08), PAINT, null, 1],
        [ext([[3.38, 1.64], [3.1, 2.75], [2.55, 2.75], [2.55, 1.64]], 2.34, .02), GLASS, null, 6],
        [BOX(2.42, 3.0, 5.2), '#f2f2ee', M(0, 2.15, -1.35), 0],
        [BOX(2.44, .35, 5.22), PAINT, M(0, 3.05, -1.35), 1], [BOX(2.44, .12, 5.22), PAINT, M(0, 1.25, -1.35), 1],
        [BOX(2.3, .08, .05), '#8a8d90', M(0, 1.6, -3.96), 8], [BOX(.04, 2.6, .05), '#8a8d90', M(0, 2.0, -3.96), 8],
        [BOX(2.5, .28, .18), PLAS, M(0, .65, 3.8), 9], [BOX(2.44, .2, .18), '#2a2a2a', M(0, .62, -3.96), 9],
        ...headL(3.8, 1.05, .9, .36, .18), ...tailL(-3.97, .9, 1.0, .2, .3), ...mirrors(3.1, 2.1, 1.25), plate(3.9, .66),
        [BOX(2.0, .4, 7.4), '#111214', M(0, .6, 0), 9], ...wheels(.5, .34, 1.02, [2.6, -1.9, -3.0])] },
    // trains
    { name: 'loco', label: 'a train car', n: 8, r: 8, hy: 2.1, mass: 14, len: 16, w: 3, rail: 1, sign: 1,
      cols: ['#c8202a', '#1f4f9a', '#2a7a4a', '#e0a020'],
      build: () => [
        [ext([[-8, .9], [6.6, .9], [8, 1.6], [8, 2.4], [7.0, 3.6], [-8, 3.9]], 2.9, .12), '#cfd3d7', null, 8],
        [ext([[-8.02, 1.4], [7.4, 1.4], [7.9, 1.9], [-8.02, 1.9]], 2.94, .02), PAINT, null, 1],
        [ext([[8.0, 2.42], [7.1, 3.5], [6.4, 3.5], [6.4, 2.42]], 2.7, .02), GLASS, null, 6],
        [ext([[-7.5, 2.4], [5.8, 2.4], [5.8, 3.2], [-7.5, 3.2]], 2.94, .01), '#22303c', null, 7],
        [BOX(2.6, .3, 15), '#9aa0a6', M(0, 4.0, -.4), 0],
        [BOX(.1, 1.3, .1), '#2a2a2a', M(0, 4.7, -2, 0, 0, .5), 0], [BOX(.1, 1.3, .1), '#2a2a2a', M(0, 4.7, -2, 0, 0, -.5), 0], [BOX(1.4, .06, .3), '#2a2a2a', M(0, 5.3, -2), 0],
        ...headL(8.02, 1.8, .9, .4, .2), [BOX(.6, .14, .05), '#f4f1e6', M(0, 3.75, 7.1), 2],
        ...[-5.4, 5.4].flatMap(z => [[BOX(2.4, .6, 3.2), '#2a2c2e', M(0, .62, z), 9], ...wheels(.45, .16, .74, [z - .9, z + .9])])] },
    { name: 'coach', label: 'a train car', n: 30, r: 8, hy: 2.1, mass: 12, len: 16, w: 3, rail: 1, sign: 1,
      cols: ['#c8202a', '#1f4f9a', '#2a7a4a', '#e0a020'],
      build: () => [
        [ext([[-8, .9], [8, .9], [8, 3.6], [7.6, 3.9], [-7.6, 3.9], [-8, 3.6]], 2.9, .12), '#cfd3d7', null, 8],
        [ext([[-8.02, 1.3], [8.02, 1.3], [8.02, 1.75], [-8.02, 1.75]], 2.94, .02), PAINT, null, 1],
        [ext([[-7.2, 2.15], [7.2, 2.15], [7.2, 3.2], [-7.2, 3.2]], 2.94, .01), '#22303c', null, 7],
        ...[-1, 1].flatMap(s => [-3.6, 3.6].map(z => [BOX(.04, 2.5, 1.3), '#7a8088', M(s * 1.465, 2.2, z), 8])),
        [BOX(2.2, .25, 14), '#9aa0a6', M(0, 4.0, 0), 0],
        ...[-5.6, 5.6].flatMap(z => [[BOX(2.4, .6, 3.2), '#2a2c2e', M(0, .62, z), 9], ...wheels(.45, .16, .74, [z - .9, z + .9])])] },
    // boats (y = 0 is the waterline)
    { name: 'ferry', label: 'the ferry', n: 6, r: 13, hy: 2.5, mass: 16, len: 28, w: 9, boat: 1, float: .2, sign: 1,
      cols: ['#1f4f9a', '#c8202a', '#2a7a4a'],
      build: () => [
        [hull([[0, 14], [3.2, 10], [4.5, 4], [4.5, -11], [3.8, -13.6], [-3.8, -13.6], [-4.5, -11], [-4.5, 4], [-3.2, 10]], 2.6, 1.8, .35), '#f4f4f1', null, 0],
        [hull([[0, 14.1], [3.25, 10.1], [4.58, 4], [4.58, -11], [3.88, -13.7], [-3.88, -13.7], [-4.58, -11], [-4.58, 4], [-3.25, 10.1]], .7, -.3, .3), PAINT, null, 1],
        [BOX(7.6, 2.4, 17), '#f2f2ee', M(0, 3.0, -2.5), 0], [BOX(7.7, 1.0, 17.1), '#22303c', M(0, 3.1, -2.5), 7],
        [BOX(6.2, 2.0, 10), '#f2f2ee', M(0, 5.2, -3.5), 0], [BOX(6.3, .8, 10.1), '#22303c', M(0, 5.3, -3.5), 7],
        [BOX(4.4, 1.6, 3.2), '#f2f2ee', M(0, 6.9, 1.2), 0], [BOX(4.5, .7, 3.3), GLASS, M(0, 7.1, 1.2), 6],
        [CYL(.7, .8, 3.2, 12), PAINT, M(0, 8.2, -5.5), 1], [CYL(.72, .72, .4, 12), '#151515', M(0, 9.8, -5.5), 9],
        [BOX(8.4, .12, 20), '#8a6a4a', M(0, 1.85, -2.5), 0], [BOX(5.2, .12, 3.4), '#8a6a4a', M(0, 1.85, 8.8), 0]] },
    { name: 'speedboat', label: 'a speedboat', n: 14, r: 4, hy: .8, mass: 2.4, len: 7.5, w: 2.4, boat: 1, float: .1,
      cols: ['#f4f4f1', '#c8202a', '#1f4f9a', '#18191d', '#f2b705'],
      build: () => [
        [hull([[0, 3.8], [.9, 2.6], [1.2, 1], [1.15, -3.4], [-1.15, -3.4], [-1.2, 1], [-.9, 2.6]], .9, .5, .15), PAINT, null, 1],
        [hull([[0, 3.6], [.85, 2.5], [1.12, 1], [1.08, -3.3], [-1.08, -3.3], [-1.12, 1], [-.85, 2.5]], .06, .58, .02), '#e8e2d2', null, 0],
        [ext([[.7, .6], [.2, 1.15], [-.1, 1.15], [.1, .6]], 1.9, .02), GLASS, M(0, 0, .3), 6],
        [BOX(1.6, .4, .7), '#e8e2d2', M(0, .8, -.9), 0], [BOX(1.6, .5, .25), '#d8d2c2', M(0, 1.0, -1.2), 0],
        [BOX(.5, .7, .5), '#151515', M(0, .7, -3.45), 9], ...tailL(-3.42, .55, .9, .1, .1)] },
    { name: 'sailboat', label: 'a sailboat', n: 14, r: 5, hy: 1, mass: 2.8, len: 9, w: 3, boat: 1, float: .1,
      cols: ['#f4f4f1', '#1f3658', '#6e1824', '#24704f'],
      build: () => [
        [hull([[0, 4.6], [1.1, 3.2], [1.5, 1], [1.4, -3.6], [.9, -4.4], [-.9, -4.4], [-1.4, -3.6], [-1.5, 1], [-1.1, 3.2]], 1.2, .55, .2), PAINT, null, 1],
        [hull([[0, 4.4], [1.05, 3.1], [1.42, 1], [1.33, -3.5], [.85, -4.3], [-.85, -4.3], [-1.33, -3.5], [-1.42, 1], [-1.05, 3.1]], .06, .62, .02), '#a8845a', null, 0],
        [BOX(1.6, .6, 2.4), '#f2f2ee', M(0, .95, -.6), 0], [BOX(1.62, .2, 1.6), GLASS, M(0, 1.05, -.4), 6],
        [CYL(.07, .09, 11, 8), '#d8dce0', M(0, 6.1, .8), 8], [CYL(.05, .05, 4.2, 6), '#d8dce0', M(0, 1.9, -1.2, Math.PI / 2, 0, 0), 8],
        [ext([[.8, 1.7], [-3.2, 1.75], [.75, 10.8]], .03, 0), '#f6f6f2', null, 0],
        [ext([[1.1, 1.6], [4.1, .9], [1.0, 10.2]], .03, 0), '#eef0f2', null, 0]] },
  ];
  A.VTYPES = VDEF.map((d, vt) => {
    const geo = vgeo(d.build(), d.boat ? 0 : d.hy);
    const mesh = instMesh(geo, vMat, d.n, true, [['aSt', 4]]);
    mesh.count = 0;
    return Object.assign({}, d, { vt, geo, mesh, used: 0, St: geo.attributes.aSt });
  });
  const VT = {}; A.VTYPES.forEach(t => { VT[t.name] = t; });

  /* ============================================================================================
     STREET LIGHTS & TRAFFIC SIGNALS (furniture: destructible through W.hitFurniture)
     glow kinds (ka.x): 1 red lens, 2 amber lens, 3 green lens, 4 lamp bulb.  Signal instance colour = (red, amber, green) on/off
     ============================================================================================ */
  const fMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .45, envMapIntensity: .8 });
  fMat.onBeforeCompile = sh => {
    sh.uniforms.uLamp = SKY.lamp;
    sh.vertexShader = 'attribute vec2 ka;uniform float uLamp;varying vec3 vEm;\n' + sh.vertexShader.replace('#include <color_vertex>', `
vColor=color;vec3 st=vec3(1.);
#ifdef USE_INSTANCING_COLOR
st=instanceColor;
#endif
float g=ka.x;vEm=vec3(0.);
if(g>.5&&g<1.5){vEm=vec3(1.,.05,.02)*st.r*3.;vColor*=mix(.25,1.,st.r);}
else if(g>1.5&&g<2.5){vEm=vec3(1.,.5,.02)*st.g*3.;vColor*=mix(.25,1.,st.g);}
else if(g>2.5&&g<3.5){vEm=vec3(.05,1.,.4)*st.b*2.6;vColor*=mix(.25,1.,st.b);}
else if(g>3.5)vEm=vec3(1.,.84,.58)*(.04+uLamp*3.2);`);
    sh.fragmentShader = 'varying vec3 vEm;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vEm;');
  };
  fMat.customProgramCacheKey = () => 'npcFurn';
  const POLE = '#3b4046', DARKP = '#25292e';
  const CYLO = (r1, r2, h, seg) => new THREE.CylinderGeometry(r1, r2, h, seg, 1, true);
  const LENS = ['', '#ff3b2f', '#ffb020', '#2ee07a'];
  const lampGeo = mergeK([
    [CYL(.22, .28, .5, 6), DARKP, M(0, .25, 0)], [CYLO(.09, .14, 7.6, 6), POLE, M(0, 4.0, 0)],
    [CYLO(.06, .06, 1.9, 5), POLE, M(0, 7.85, .9, Math.PI / 2 - .12, 0, 0)],
    [lathe([[.001, .18], [.3, .1], [.36, 0], [.001, -.02]], 6), DARKP, M(0, 7.9, 1.8, 0, 0, 0, 1, 1, 1.5)],
    [CYL(.25, .25, .06, 8), '#fff4d6', M(0, 7.88, 1.8, 0, 0, 0, 1, 1, 1.5), 4]]);
  const sigGeo = mergeK([
    [CYL(.2, .26, .5, 6), DARKP, M(0, .25, 0)], [CYLO(.12, .14, 6.4, 6), POLE, M(0, 3.2, 0)],
    [CYLO(.08, .1, 6.2, 5), POLE, M(0, 6.1, 3.0, Math.PI / 2, 0, 0)], [BOX(.06, .9, .06), POLE, M(0, 5.7, .6, -.7, 0, 0)],
    [BOX(.5, 1.45, .45), '#1c2024', M(-.05, 5.35, 5.6)], [BOX(.04, 1.6, .7), '#121416', M(-.32, 5.35, 5.6)],
    ...[[1, 5.8], [2, 5.35], [3, 4.9]].flatMap(([k, y]) => [[BOX(.06, .26, .26), LENS[k], M(.24, y, 5.6), k], [BOX(.12, .04, .34), '#121416', M(.3, y + .16, 5.6), 0]]),
    [BOX(.04, .5, 1.6), '#1f7a4d', M(0, 6.55, 2.2)], [BOX(.045, .4, 1.5), '#f2f2ef', M(0, 6.55, 2.2, 0, 0, 0, .9, .7, .9)]]);
  const FN = A.FURN = {
    lamp: W.registerFurn({ name: 'lamp', h: 8.5, geo: lampGeo, mat: fMat, max: 3200, beam: true, debris: [.2, .22, .25], size: 1 }),
    signal: W.registerFurn({ name: 'signal', h: 7, geo: sigGeo, mat: fMat, max: 1800, beam: true, debris: [.18, .2, .22], size: 1 }),
  };
  // thin poles: no shadow pass (thousands of instances)
  W.FTYPES[FN.lamp].mesh.castShadow = false; W.FTYPES[FN.signal].mesh.castShadow = false;

  // light pools under lamps (additive ground decals) and glow halos at the bulbs
  const LMAX = 3200;
  const poolMat = new THREE.ShaderMaterial({
    uniforms: { uLamp: SKY.lamp, uWet: SKY.wet }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    vertexShader: 'varying vec2 vU;varying float vD;void main(){vU=uv-.5;vec4 w=modelMatrix*instanceMatrix*vec4(position,1.);vec4 mv=viewMatrix*w;vD=-mv.z;gl_Position=projectionMatrix*mv;}',
    fragmentShader: 'uniform float uLamp,uWet;varying vec2 vU;varying float vD;void main(){float r=length(vU)*2.;float a=pow(max(0.,1.-r),1.8)*uLamp*(.32+uWet*.35)*(1.-smoothstep(500.,1100.,vD));if(a<.003)discard;gl_FragColor=linearToOutputTexel(vec4(vec3(1.,.72,.4)*a,1.));}' });
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(16, 16).rotateX(-Math.PI / 2), poolMat, LMAX);
  pools.instanceMatrix.setUsage(THREE.DynamicDrawUsage); pools.instanceMatrix.array.fill(0); pools.frustumCulled = false; pools.count = 0; pools.renderOrder = 1; scene.add(pools);
  const haloPos = new Float32Array(LMAX * 3), haloOn = new Float32Array(LMAX);
  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPos, 3)); haloGeo.setAttribute('aOn', new THREE.BufferAttribute(haloOn, 1));
  const haloMat = new THREE.ShaderMaterial({
    uniforms: { uLamp: SKY.lamp, uScale: { value: 600 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: 'attribute float aOn;uniform float uLamp,uScale;varying float vA;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;vA=aOn*uLamp*(1.-smoothstep(700.,1300.,-mv.z));gl_PointSize=vA>.01?3.2*uScale/max(-mv.z,1.):0.;}',
    fragmentShader: 'varying float vA;void main(){vec2 d=gl_PointCoord-.5;float r=length(d)*2.;float a=(pow(max(0.,1.-r),2.5)*.8+pow(max(0.,1.-r),12.)*1.5)*vA;if(a<.004)discard;gl_FragColor=linearToOutputTexel(vec4(vec3(1.,.8,.55)*a,1.));}' });
  const halos = new THREE.Points(haloGeo, haloMat); halos.frustumCulled = false; halos.renderOrder = 4; scene.add(halos);

  /* ============================================================================================
     WORLD ANALYSIS (surfaces, lanes, intersections, crossings) — all defensive against map changes
     ============================================================================================ */
  const SURF = { void: 0, road: 1, sidewalk: 2, grass: 3, plaza: 4, lot: 5, water: 6, sand: 7, pier: 8, park: 3 };
  const SG_CELL = 3, SG_N = Math.ceil(WORLD / SG_CELL);
  const SG = new Uint8Array(SG_N * SG_N);
  const sgAt = (x, z) => { const i = Math.floor((x + HALF) / SG_CELL), j = Math.floor((z + HALF) / SG_CELL); return i < 0 || j < 0 || i >= SG_N || j >= SG_N ? 0 : SG[j * SG_N + i]; };
  const WALKABLE = [0, 0, 1, 1, 1, 1, 0, 1, 1];
  const building = (x, z) => {
    if (!W.grid || !W.gi) return false;
    const i = Math.floor((x + HALF) / C.CW), k = Math.floor((z + HALF) / C.CW);
    if (i < 0 || k < 0 || i >= C.GX || k >= C.GZ) return true;
    return W.grid[W.gi(i, 0, k)] > 0;
  };
  const wet = (x, z) => !!(W.waterAt && W.waterAt(x, z));
  const freeSpot = (x, z) => WALKABLE[sgAt(x, z)] && !building(x, z) && !wet(x, z);
  // floor height from the physics module: negative in holes / craters, positive on rubble piles
  const GH = (x, z) => { if (!W.groundHeightAt) return 0; if (wet(x, z)) return 0; const h = W.groundHeightAt(x, z); return h > -50 && h < 50 ? h : 0; };
  let lanes = [], inters = [], walkways = [], openSpots = [];
  function analyse() {
    const map = MAP();
    const surf = typeof map.surfaceAt === 'function' ? map.surfaceAt : null;
    const L0 = map.lanes || [];
    for (let j = 0; j < SG_N; j++) for (let i = 0; i < SG_N; i++) {
      const x = -HALF + (i + .5) * SG_CELL, z = -HALF + (j + .5) * SG_CELL;
      let s = 2;
      if (surf) { const n = surf(x, z); s = SURF[n] == null ? 2 : SURF[n]; }
      else { for (const L of L0) { const o = L.ax === 'x' ? z : x, a = L.ax === 'x' ? x : z; if (Math.abs(o - L.o) < 3.9 && a >= Math.min(L.from, L.to) && a <= Math.max(L.from, L.to)) { s = 1; break; } } }
      SG[j * SG_N + i] = s;
    }
    // intersections: signalised when lanes of both axes pass through
    inters = (map.intersections || []).map(I => {
      let hx = 0, hz = 0;
      for (const L of L0) {
        const other = L.ax === 'x' ? I.z : I.x, along = L.ax === 'x' ? I.x : I.z;
        if (Math.abs(L.o - other) < 12 && along >= Math.min(L.from, L.to) - 1 && along <= Math.max(L.from, L.to) + 1) { if (L.ax === 'x') hz = Math.max(hz, Math.abs(L.o - other)); else hx = Math.max(hx, Math.abs(L.o - other)); }
      }
      const hw = Math.max(hx, hz, 3.5) + 4;
      return { x: I.x, z: I.z, hw, sig: hx > 0 && hz > 0, off: rnd() * 34, st: [0, 2], rem: [10, 0], poles: [], last: -1 };
    });
    lanes = L0.map(L => {
      const lo = Math.min(L.from, L.to), hi = Math.max(L.from, L.to);
      const list = [];
      inters.forEach((I, ii) => {
        const other = L.ax === 'x' ? I.z : I.x, a = L.ax === 'x' ? I.x : I.z;
        if (Math.abs(L.o - other) < I.hw && a > lo && a < hi) list.push({ a, ii });
      });
      list.sort((p, q) => p.a - q.a);
      return { ax: L.ax, oa: L.ax === 'x' ? 'z' : 'x', o: L.o, dir: L.dir >= 0 ? 1 : -1, from: lo, to: hi, span: hi - lo, inter: list, cars: [], src: L, sp: 11 };
    });
    walkways = (map.walkways || []).map(wk => {
      const lo = Math.min(wk.from, wk.to), hi = Math.max(wk.from, wk.to), xs = [];
      inters.forEach((I, ii) => {
        const other = wk.ax === 'x' ? I.z : I.x, a = wk.ax === 'x' ? I.x : I.z;
        if (Math.abs(wk.o - other) < I.hw + 7 && a > lo && a < hi) xs.push({ a, ii, hw: I.hw });
      });
      xs.sort((p, q) => p.a - q.a);
      return { ax: wk.ax, o: wk.o, from: lo, to: hi, span: hi - lo, xs };
    });
    // open spots for parks / plazas / piers (crowds, wanderers)
    openSpots = [];
    const pref = [3, 4, 8, 7];
    for (let k = 0; k < 9000 && openSpots.length < 900; k++) {
      const x = (rnd() - .5) * (WORLD - 20), z = (rnd() - .5) * (WORLD - 20), s = sgAt(x, z);
      if (!WALKABLE[s] || building(x, z)) continue;
      if (surf ? pref.includes(s) || (s === 2 && rnd() < .08) : nearRoad(x, z) > 9) openSpots.push({ x, z, s });
    }
  }
  function nearRoad(x, z) {
    let d = 1e9;
    for (const L of lanes) { const o = L.ax === 'x' ? z : x; d = Math.min(d, Math.abs(o - L.o)); }
    return d;
  }

  /* ============================================================================================
     SIGNALS
     ============================================================================================ */
  const CYC = 34, GRN = 13, YEL = 3, ALLR = 1;
  let simT = 0;
  function signalUpdate() {
    const T = W.FTYPES[FN.signal], ic = T.mesh.instanceColor ? T.mesh.instanceColor.array : null;
    let dirty = false;
    for (const I of inters) {
      if (!I.sig) continue;
      const t = (simT + I.off) % CYC;
      let sx, sz;
      if (t < GRN) { sx = 0; sz = 2; I.rem[0] = GRN - t; I.rem[1] = 0; }
      else if (t < GRN + YEL) { sx = 1; sz = 2; I.rem[0] = 0; I.rem[1] = 0; }
      else if (t < GRN + YEL + ALLR) { sx = 2; sz = 2; I.rem[0] = I.rem[1] = 0; }
      else if (t < 2 * GRN + YEL + ALLR) { sx = 2; sz = 0; I.rem[0] = 0; I.rem[1] = 2 * GRN + YEL + ALLR - t; }
      else if (t < 2 * GRN + 2 * YEL + ALLR) { sx = 2; sz = 1; I.rem[0] = I.rem[1] = 0; }
      else { sx = 2; sz = 2; I.rem[0] = I.rem[1] = 0; }
      I.st[0] = sx; I.st[1] = sz;
      const key = sx * 3 + sz;
      if (key !== I.last && ic) {
        I.last = key; dirty = true;
        for (const [idx, axi, f] of I.poles) { const s = axi ? sz : sx, on = !f || (f.alive && f.st === 0) ? 1 : 0; ic[idx * 3] = s === 2 ? on : 0; ic[idx * 3 + 1] = s === 1 ? on : 0; ic[idx * 3 + 2] = s === 0 ? on : 0; }
      }
    }
    if (dirty) T.mesh.instanceColor.needsUpdate = true;
  }
  // 0 green, 1 amber, 2 red  (axi 0 = traffic moving along x)
  A.signal = (ii, axi) => { const I = inters[ii]; return I && I.sig ? I.st[axi] : 0; };

  /* ============================================================================================
     STREET FURNITURE PLACEMENT
     ============================================================================================ */
  let lamps = [];
  A.placeStreet = () => {
    const map = MAP(); lamps = [];
    const LT = W.FTYPES[FN.lamp], ST = W.FTYPES[FN.signal];
    const addLamp = (x, z, ry) => {
      if (building(x, z) || sgAt(x, z) === 1 || sgAt(x, z) === 6) return;
      if (LT.n >= LT.max) return;
      const f = W.addFurn(FN.lamp, x, z, ry);
      const i = LT.n - 1, hx = x + Math.sin(ry) * 1.8, hz = z + Math.cos(ry) * 1.8;
      lamps.push({ i, x, z, hx, hz, on: 1, f: f && f.type === FN.lamp ? f : null });
    };
    for (const bk of map.blocks || []) {
      const { x0, z0, x1, z1 } = bk;
      const edges = [[x0, z0, 1, 0, x1 - x0], [x0, z1, 1, 0, x1 - x0], [x0, z0, 0, 1, z1 - z0], [x1, z0, 0, 1, z1 - z0]];
      for (const [ex, ez, ax, az, len] of edges) {
        if (len < 14) continue;
        const inX = ax ? 0 : (ex === x0 ? 1 : -1), inZ = az ? 0 : (ez === z0 ? 1 : -1);
        // lamps every ~44 m on each side, staggered between opposite sides of a street
        const far = ex === x1 && ax === 0 || ez === z1 && az === 0;
        for (let t = far ? 30 : 8; t < len - 6; t += 44) {
          addLamp(ex + ax * t + inX * .7, ez + az * t + inZ * .7, Math.atan2(-inX, -inZ));
        }
      }
    }
    // extra lamps along paths (parks, pier) if the map offers them
    for (const P of map.paths || []) {
      const pts = P.points || P; if (!pts || pts.length < 2) continue;
      let acc = 0;
      for (let k = 1; k < pts.length; k++) {
        const a = pts[k - 1], b = pts[k], d = Math.hypot(b.x - a.x, b.z - a.z); acc += d;
        if (acc > 26) { acc = 0; const nx = -(b.z - a.z) / d, nz = (b.x - a.x) / d; addLamp(b.x + nx * 2.2, b.z + nz * 2.2, Math.atan2(-nx, -nz)); }
      }
    }
    // traffic signals: one pole per approach at the far-right corner, arm over the approaching lane
    inters.forEach(I => {
      I.poles = [];
      if (!I.sig) return;
      const c = I.hw + 2;
      for (const [fx, fz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const rx = -fz, rz = fx;
        const px = I.x + fx * c + rx * c, pz = I.z + fz * c + rz * c;
        if (building(px, pz) || ST.n >= ST.max) continue;
        const armLen = c - 3.5;
        const ry = Math.atan2(-rx, -rz);
        const f = W.addFurn(FN.signal, px, pz, ry, 1);
        // rescale the arm so the head sits over the lane: use a non-uniform matrix (x/y = 1, z stretch)
        const i = ST.n - 1;
        _m.compose(_v.set(px, 0, pz), _q.setFromAxisAngle(UP, ry), _s.set(1, 1, armLen / 5.6));
        _m.toArray(ST.mesh.instanceMatrix.array, i * 16);
        I.poles.push([i, fx !== 0 ? 0 : 1, f && f.type === FN.signal ? f : null]);
      }
      I.last = -1;
    });
    LT.mesh.instanceMatrix.needsUpdate = true; ST.mesh.instanceMatrix.needsUpdate = true;
    // draw only the placed instances (the registry allocates the maximum)
    LT.mesh.count = Math.max(1, LT.n); ST.mesh.count = Math.max(1, ST.n);
    // pools + halos
    pools.count = lamps.length;
    lamps.forEach((L, k) => {
      _m.compose(_v.set(L.hx, .06, L.hz), _q.identity(), U.ONE); _m.toArray(pools.instanceMatrix.array, k * 16);
      haloPos[k * 3] = L.hx; haloPos[k * 3 + 1] = 7.75; haloPos[k * 3 + 2] = L.hz; haloOn[k] = 1;
    });
    haloGeo.setDrawRange(0, lamps.length);
    pools.instanceMatrix.needsUpdate = true; haloGeo.attributes.position.needsUpdate = true; haloGeo.attributes.aOn.needsUpdate = true;
  };
  let lampCheckT = 0;
  function lampCheck(dt) {
    lampCheckT -= dt; if (lampCheckT > 0) return; lampCheckT = .5;
    for (const I of inters) for (const P of I.poles) if (P[2] && (!P[2].alive || P[2].st !== 0) && !P[3]) { P[3] = 1; I.last = -1; }
    const arr = W.FTYPES[FN.lamp].mesh.instanceMatrix.array;
    let ch = false;
    lamps.forEach((L, k) => {
      if (!L.on) return;
      if (L.f ? (!L.f.alive || L.f.st !== 0) : arr[L.i * 16 + 15] === 0) { L.on = 0; haloOn[k] = 0; pools.instanceMatrix.array.fill(0, k * 16, k * 16 + 16); ch = true; }
    });
    if (ch) { pools.instanceMatrix.needsUpdate = true; haloGeo.attributes.aOn.needsUpdate = true; }
  }

  /* ============================================================================================
     RAIL (track drawn here unless the map flags rail as drawn) and BOATS
     ============================================================================================ */
  const railGroup = new THREE.Group(); scene.add(railGroup);
  const railMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7, metalness: .35, envMapIntensity: .6 });
  function polyline(pts, closed) {
    const P = pts.map(p => new V3(p.x, p.y || 0, p.z));
    if (closed && P[0].distanceTo(P[P.length - 1]) > .5) P.push(P[0].clone());
    const S = [0]; for (let i = 1; i < P.length; i++) S.push(S[i - 1] + P[i].distanceTo(P[i - 1]));
    return { P, S, len: S[S.length - 1], closed };
  }
  function samplePL(pl, s, out) {
    if (pl.closed) s = ((s % pl.len) + pl.len) % pl.len; else s = clamp(s, 0, pl.len);
    let lo = 0, hi = pl.S.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pl.S[mid] <= s) lo = mid; else hi = mid; }
    const a = pl.P[lo], b = pl.P[hi], seg = pl.S[hi] - pl.S[lo] || 1;
    return out.copy(a).lerp(b, (s - pl.S[lo]) / seg);
  }
  function buildTrack(pl, elevated) {
    const parts = [];
    const n = pl.P.length;
    for (let i = 1; i < n; i++) {
      const a = pl.P[i - 1], b = pl.P[i], d = a.distanceTo(b); if (d < .1) continue;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, mz = (a.z + b.z) / 2, ry = Math.atan2(b.x - a.x, b.z - a.z), rx = -Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z));
      const seg = (geo, hex, ox, oy) => parts.push([geo, hex, new THREE.Matrix4().compose(_v.set(mx, my, mz), _q.setFromEuler(_e.set(rx, ry, 0, 'YXZ')), U.ONE).multiply(new THREE.Matrix4().makeTranslation(ox, oy, 0))]);
      seg(BOX(3.6, .35, d + .2), '#77726a', 0, .12);
      for (const s of [-.75, .75]) seg(BOX(.12, .16, d + .05), '#8a8e94', s, .45);
      for (let t = .4; t < d; t += .75) {
        const p = _v2.copy(a).lerp(b, t / d);
        parts.push([BOX(2.6, .14, .25), '#4a3a2e', new THREE.Matrix4().compose(_s.set(p.x, p.y + .33, p.z), _q.setFromEuler(_e.set(rx, ry, 0, 'YXZ')), U.ONE)]);
      }
      if (elevated || my > 2) {
        seg(BOX(5.2, .9, d + .1), '#b8b4ac', 0, -.4);
        for (let t = 0; t < d; t += 24) { const p = _v2.copy(a).lerp(b, t / d); if (p.y > 2) parts.push([BOX(1.6, p.y - .8, 1.6), '#a8a49c', M(p.x, (p.y - .8) / 2, p.z)]); }
      }
      for (let t = 10; t < d; t += 45) {
        const p = _v2.copy(a).lerp(b, t / d), sx = Math.cos(ry) * 2.4, sz = -Math.sin(ry) * 2.4;
        parts.push([CYL(.12, .14, 6.6, 8), '#5a5f66', M(p.x + sx, p.y + 3.3, p.z + sz)]);
        parts.push([BOX(.08, .08, 2.6), '#5a5f66', new THREE.Matrix4().compose(_s.set(p.x + sx * .5, p.y + 6.4, p.z + sz * .5), _q.setFromAxisAngle(UP, ry + Math.PI / 2), U.ONE)]);
      }
      seg(BOX(.04, .04, d), '#2a2a2a', 0, 5.9);
    }
    // chunk the geometry (merging is O(n))
    for (let k = 0; k < parts.length; k += 3000) {
      const sub = parts.slice(k, k + 3000).map(p => [p[0], p[1], p[2]]);
      const geo = U.merge(sub);
      const m = new THREE.Mesh(geo, railMat); m.castShadow = m.receiveShadow = true; railGroup.add(m);
    }
  }

  /* ============================================================================================
     TRAFFIC STATE
     ============================================================================================ */
  const mkProp = A.mkProp = SB.mkProp;
  A.cars = []; A.people = [];
  let trains = [], boats = [], parked = [], driving = [];
  const yawQ = (q, yaw) => q.setFromAxisAngle(UP, yaw);
  function allocCar(T) { if (T.used >= T.n) return -1; return T.used++; }
  function newCar(T, state, extra) {
    const i = allocCar(T); if (i < 0) return null;
    const c = mkProp('car', Object.assign({ vt: T.vt, i, T, r: T.r, hy: T.hy, burnt: false, boomT: 0, fireT: 0, state, mass: T.mass, v: 0, v0: 10, lat: 0, latT: 0, panic: 0, honkT: 0, brake: 0, siren: 0 }, extra || {}));
    const cc = col(pick(T.cols));
    T.mesh.instanceColor.array.set([cc.r, cc.g, cc.b], i * 3);
    T.St.array.set([0, 0, 0, T.sign ? (T.name === 'truck' ? 0 : 1) : 0], i * 4);
    A.cars.push(c);
    return c;
  }
  function pickType(kind) {
    const list = A.VTYPES.filter(t => !t.rail && !t.boat && (kind === 'park' ? t.park : t.drive) && t.used < t.n);
    let tot = 0; for (const t of list) tot += kind === 'park' ? t.park : t.drive;
    let r = rnd() * tot;
    for (const t of list) { r -= kind === 'park' ? t.park : t.drive; if (r <= 0) return t; }
    return list[0];
  }
  function laneYaw(L) { return L.ax === 'x' ? (L.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (L.dir > 0 ? 0 : Math.PI); }

  A.initTraffic = () => {
    analyse();
    A.placeStreet();
    A.cars = []; A.people = []; trains = []; boats = []; parked = []; driving = [];
    A.VTYPES.forEach(t => { t.used = 0; t.mesh.instanceMatrix.array.fill(0); t.St.array.fill(0); });
    PTYPES.forEach(t => { t.used = 0; t.mesh.instanceMatrix.array.fill(0); });
    const map = MAP();
    // driving cars
    const totalLen = lanes.reduce((s, L) => s + L.span, 0);
    const want = Math.min(440, Math.floor(totalLen / 30));
    for (let k = 0; k < want; k++) {
      const T = pickType('drive'); if (!T) break;
      const L = lanes[Math.floor(rnd() * lanes.length)]; if (!L) break;
      const along = L.from + rnd() * L.span;
      const c = newCar(T, 'drive', { lane: L, v0: (T.name === 'bus' || T.name === 'truck' ? 9 : 11) + rnd() * 5 });
      if (!c) break;
      c.v = c.v0 * .6; c.stay = rnd() < .22;
      c.pos[L.ax] = along; c.pos[L.oa] = L.o; c.pos.y = T.hy;
      yawQ(c.q, laneYaw(L));
      driving.push(c);
    }
    // spread out overlapping cars in each lane
    for (const L of lanes) {
      const cs = driving.filter(c => c.lane === L).sort((a, b) => a.pos[L.ax] - b.pos[L.ax]);
      for (let k = 1; k < cs.length; k++) { const a = cs[k - 1], b = cs[k], min = a.T.len / 2 + b.T.len / 2 + 4; if (b.pos[L.ax] - a.pos[L.ax] < min) b.pos[L.ax] = Math.min(L.to - 1, a.pos[L.ax] + min); }
    }
    // parked cars
    for (const sp of (map.parking || []).slice().sort(() => rnd() - .5)) {
      if (rnd() < .12) continue;
      const T = pickType('park'); if (!T) break;
      const c = newCar(T, 'parked'); if (!c) break;
      c.pos.set(sp.x, T.hy, sp.z); yawQ(c.q, sp.ry || 0);
      parked.push(c);
    }
    // trains
    while (railGroup.children.length) { const o = railGroup.children.pop(); o.geometry.dispose(); }
    for (const line of map.rail || []) {
      const pts = line.points || line; if (!pts || pts.length < 2) continue;
      const closed = !!line.loop || (pts.length > 2 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].z - pts[pts.length - 1].z) < 3);
      const pl = polyline(pts, closed);
      if (!(map.railDrawn || line.drawn)) buildTrack(pl, line.elevated);
      const nT = pl.len > 1500 ? 2 : 1;
      for (let t = 0; t < nT; t++) {
        const ncars = 4 + Math.floor(rnd() * 2), tr = { pl, s: pl.len * t / nT + 60, v: 0, vmax: 17 + rnd() * 5, dir: 1, cars: [], stopT: 0, col: null, line };
        const livery = col(pick(VT.coach.cols));
        for (let k = 0; k < ncars; k++) {
          const T = k === 0 || (!closed && k === ncars - 1) ? VT.loco : VT.coach;
          const c = newCar(T, 'rail', { train: tr, k, flip: !closed && k === ncars - 1 && k > 0 });
          if (!c) break;
          T.mesh.instanceColor.array.set([livery.r, livery.g, livery.b], c.i * 3);
          tr.cars.push(c);
        }
        if (tr.cars.length) trains.push(tr);
      }
    }
    // boats
    const wl = map.waterLevel || 0;
    (map.boatRoutes || []).forEach((route, ri) => {
      const pts = route.points || route; if (!pts || pts.length < 3) return;
      const pl = polyline(pts, true);
      const kinds = pl.len > 1400 ? ['ferry', 'speedboat', 'sailboat'] : pl.len > 600 ? (ri % 2 ? ['sailboat', 'speedboat'] : ['ferry', 'sailboat']) : ['sailboat', 'speedboat'];
      kinds.forEach((kname, k) => {
        const T = VT[kname];
        const c = newCar(T, 'sail', { route: pl, s: pl.len * k / kinds.length + rnd() * 40, bspeed: kname === 'ferry' ? 6 : kname === 'speedboat' ? 15 + rnd() * 5 : 4 + rnd() * 2, yaw: 0, ph: rnd() * 6, wl, wakeT: 0 });
        if (!c) return;
        samplePL(pl, c.s, c.pos); c.pos.y = wl + T.float;
        samplePL(pl, c.s + 3, _v); c.yaw = Math.atan2(_v.x - c.pos.x, _v.z - c.pos.z); yawQ(c.q, c.yaw);
        boats.push(c);
      });
    });
    A.VTYPES.forEach(t => { t.mesh.count = t.used; t.mesh.instanceColor.needsUpdate = true; t.St.needsUpdate = true; });
    spawnPeople();
    simT = rnd() * 100;
    signalUpdate();
  };

  /* ============================================================================================
     PEOPLE SPAWNING
     ============================================================================================ */
  const NPPL = PCAP.reduce((a, b) => a + b, 0);
  function allocPerson() {
    const free = PTYPES.filter(t => t.used < t.n); if (!free.length) return null;
    let tot = 0; for (const t of free) tot += t.n - t.used;
    let r = rnd() * tot;
    for (const t of free) { r -= t.n - t.used; if (r <= 0) return t; }
    return free[0];
  }
  function newPerson(state, extra) {
    const T = allocPerson(); if (!T) return null;
    const ii = T.used++;
    const kid = (T.v === 0 || T.v === 3) && rnd() < .14;
    const p = mkProp('person', Object.assign({ vt: T.v, ii, i: A.people.length, r: .6, hy: .95, state, mass: .3, sp: 1.15 + rnd() * .5, ph: rnd() * 6, sw: 0, pose: 0, cr: 0, lp: 0, ly: 0,
      sc: kid ? .64 + rnd() * .1 : .93 + rnd() * .14, yaw: 0, t: 0, lat: (rnd() - .5) * 2.2, resume: null, home: null, gx: 0, gz: 0, fx: 0, fz: 0, look: 0, sp0: 0, pp: 0, pb: 1, stT: 0, dn: 0, gu: 0, wk: null, dir: 1, ax: 'x', o: 0 }, extra || {}));
    if (kid) p.sp *= .85;
    dressPerson(p);
    A.people.push(p);
    return p;
  }
  function setYaw(p, yaw) { p.yaw = yaw; p.q.setFromAxisAngle(UP, yaw); }
  function startWalk(p, wk, along, dir) {
    p.state = 'walk'; p.wk = wk; p.ax = wk.ax; p.o = wk.o; p.dir = dir;
    p.pos[wk.ax] = along; p.pos[wk.ax === 'x' ? 'z' : 'x'] = wk.o + p.lat; p.pos.y = p.hy + GH(p.pos.x, p.pos.z);
    setYaw(p, wk.ax === 'x' ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (dir > 0 ? 0 : Math.PI));
  }
  function spawnPeople() {
    const nOpen = openSpots.length ? Math.floor(NPPL * .42) : 0;
    // groups and wanderers in open areas
    let made = 0;
    while (made < nOpen) {
      const sp = pick(openSpots);
      if (rnd() < .45) {
        const n = 2 + Math.floor(rnd() * 3), r = .7 + n * .15, a0 = rnd() * TAU;
        for (let k = 0; k < n && made < nOpen; k++) {
          const a = a0 + k / n * TAU + (rnd() - .5) * .4, x = sp.x + Math.cos(a) * r, z = sp.z + Math.sin(a) * r;
          if (!freeSpot(x, z)) continue;
          const p = newPerson('idle', { home: sp, t: 20 + rnd() * 60, gx: sp.x, gz: sp.z }); if (!p) { made = nOpen; break; }
          p.pos.set(x, p.hy, z); setYaw(p, Math.atan2(sp.x - x, sp.z - z)); p.idleK = 1; made++;
          if (rnd() < .25) p.pose = rnd() < .5 ? 3 : 6;
        }
      } else {
        const p = newPerson('idle', { home: sp, t: rnd() * 6 }); if (!p) break;
        p.pos.set(sp.x, p.hy, sp.z); setYaw(p, rnd() * TAU); made++;
      }
    }
    // sidewalk walkers
    while (A.people.length < NPPL && walkways.length) {
      const wk = pick(walkways);
      const p = newPerson('walk'); if (!p) break;
      let along = wk.from + rnd() * wk.span;
      for (let k = 0; k < 6 && building(wk.ax === 'x' ? along : wk.o, wk.ax === 'x' ? wk.o : along); k++) along = wk.from + rnd() * wk.span;
      startWalk(p, wk, along, rnd() < .5 ? 1 : -1);
    }
    // nothing to walk on: stand around the spawn
    while (A.people.length < 40 && !walkways.length) {
      const p = newPerson('idle', { t: 999 }); if (!p) break;
      p.pos.set((rnd() - .5) * 200, p.hy, (rnd() - .5) * 200);
    }
  }

  /* ============================================================================================
     ALARMS (explosions, impacts, hero): people flee / cower, drivers honk and swerve
     ============================================================================================ */
  let honkCd = 0;
  function honk(p, big) {
    const au = SB.audio, AC = au && au.ctx; if (!AC || honkCd > 0) return;
    const cam = SB.camera.position, d = cam.distanceTo(p), s = SB.settings;
    const v = clamp(1 - d / 220, 0, 1) * .16 * (s.master == null ? 1 : s.master) * (s.sfx == null ? 1 : s.sfx);
    if (v < .008) return;
    honkCd = .12;
    const t = AC.currentTime, dur = .18 + rnd() * .35, f = big ? 180 + rnd() * 30 : 330 + rnd() * 90;
    const g = AC.createGain(), lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1700;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .02); g.gain.setValueAtTime(v, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + .06);
    lp.connect(g); g.connect(AC.destination);
    for (const k of [1, 1.26]) { const o = AC.createOscillator(); o.type = 'square'; o.frequency.value = f * k; o.connect(lp); o.start(t); o.stop(t + dur + .08); }
  }
  A.alarm = (p, R = 40, kind) => {
    const R2 = R * R;
    for (const q of A.people) {
      if (q.state === 'fly' || q.state === 'held' || q.state === 'down' || q.state === 'rest') continue;
      const dx = q.pos.x - p.x, dz = q.pos.z - p.z, d2 = dx * dx + dz * dz;
      if (d2 > R2 * 1.6) continue;
      if (d2 < R2 * .25 && rnd() < .45) { q.state = 'cower'; q.t = 1.5 + rnd() * 2.5; q.fx = p.x; q.fz = p.z; }
      else if (d2 < R2) { q.state = 'flee'; q.t = 4 + rnd() * 5; q.fx = p.x; q.fz = p.z; }
      else if (q.state !== 'flee' && q.state !== 'cower') { q.state = 'watch'; q.t = 2 + rnd() * 3; q.fx = p.x; q.fz = p.z; q.wy = p.y || 10; }
    }
    let honks = 0;
    for (const c of A.cars) {
      if (c.state !== 'drive' || c.burnt) continue;
      const dx = c.pos.x - p.x, dz = c.pos.z - p.z, d2 = dx * dx + dz * dz;
      if (d2 > R2 * 2) continue;
      c.panic = 3 + rnd() * 3;
      if (d2 < R2 && c.lane) c.latT = (rnd() < .5 ? -1 : 1) * (1 + rnd() * 1.2);
      if (c.T.siren) c.siren = 12;
      if (honks < 3 && rnd() < .7) { honks++; c.honkT = rnd() * .4 + .01; }
    }
  };

  /* ============================================================================================
     UPDATE
     ============================================================================================ */
  const obst = [];
  let lastFlash = 0, lastDecal = null, alarmCd = 0;
  function pollEvents(dt) {
    const FX = SB.FX;
    alarmCd -= dt;
    if (FX && FX.flash) {
      const f = FX.flash.intensity;
      if (f > lastFlash * 1.25 + .6 && alarmCd <= 0) { A.alarm(FX.flash.position, 30 + f * 9, 'boom'); alarmCd = .25; }
      lastFlash = f;
    }
    if (FX && FX.decals) {
      const ch = FX.decals.children, d = ch[ch.length - 1] || null;
      if (d && d !== lastDecal) A.alarm(d.position, 34, 'impact');
      lastDecal = d;
    }
  }

  function laneOf(ii, ax, dir) {
    // lanes through intersection ii along axis ax with direction dir
    const I = inters[ii];
    let best = null, bd = 1e9;
    for (const L of lanes) {
      if (L.ax !== ax || L.dir !== dir) continue;
      const other = ax === 'x' ? I.z : I.x, along = ax === 'x' ? I.x : I.z;
      const d = Math.abs(L.o - other);
      if (d < I.hw && along > L.from && along < L.to && d < bd) { bd = d; best = L; }
    }
    return best;
  }
  function beginTurn(c, L, I, right) {
    const ax2 = L.ax === 'x' ? 'z' : 'x';
    const f = L.ax === 'x' ? [L.dir, 0] : [0, L.dir];
    const r = [-f[1], f[0]];
    const d2 = right ? (ax2 === 'x' ? r[0] : r[1]) : -(ax2 === 'x' ? r[0] : r[1]);
    const L2 = laneOf(inters.indexOf(I), ax2, d2 > 0 ? 1 : -1);
    if (!L2) return false;
    const along2 = ax2 === 'x' ? I.x : I.z;
    const X = L.ax === 'x' ? [L2.o, L.o] : [L.o, L2.o];
    c.tp0x = c.pos.x; c.tp0z = c.pos.z;
    c.tcx = X[0]; c.tcz = X[1];
    const e2 = along2 + L2.dir * I.hw;
    if (ax2 === 'x') { c.tp1x = e2; c.tp1z = L2.o; } else { c.tp1x = L2.o; c.tp1z = e2; }
    c.turn = 0; c.turnLen = Math.hypot(c.tcx - c.tp0x, c.tcz - c.tp0z) + Math.hypot(c.tp1x - c.tcx, c.tp1z - c.tcz);
    c.turnTo = L2; c.lat = 0; c.latT = 0;
    return true;
  }

  // keep traffic dense around the player: most driving cars that end up far from the camera re-enter on a lane 250-430 m away
  let carRecI = 0;
  function recycleCars(cam) {
    const n = driving.length; if (!n || !lanes.length) return;
    for (let k = 0; k < 6; k++) {
      carRecI = (carRecI + 1) % n;
      const c = driving[carRecI];
      if (c.state !== 'drive' || c.burnt || c.turnTo || c.stay) continue;
      const dx = c.pos.x - cam.x, dz = c.pos.z - cam.z;
      if (dx * dx + dz * dz < 460 * 460) continue;
      for (let t = 0; t < 6; t++) {
        const L = lanes[Math.floor(rnd() * lanes.length)], oc = L.ax === 'x' ? cam.z : cam.x, ac = L.ax === 'x' ? cam.x : cam.z;
        if (Math.abs(L.o - oc) > 420) continue;
        const along = ac + (rnd() - .5) * 860;
        if (along < L.from + 5 || along > L.to - 5) continue;
        const x = L.ax === 'x' ? along : L.o, z = L.ax === 'x' ? L.o : along, d2 = (x - cam.x) ** 2 + (z - cam.z) ** 2;
        if (d2 < 250 * 250 || d2 > 430 * 430) continue;
        let clear = true;
        for (const o of L.cars) if (Math.abs(o.pos[L.ax] - along) < 14) { clear = false; break; }
        if (!clear) continue;
        c.lane = L; c.pos[L.ax] = along; c.pos[L.oa] = L.o; c.lat = c.latT = 0; c.noTurn = -1; c.v = c.v0 * .7; c.blocked = 0;
        yawQ(c.q, laneYaw(L));
        break;
      }
    }
  }
  function updateCars(dt) {
    recycleCars(SB.camera.position);
    // obstacles: wrecks, thrown props at rest, loose chunks, people lying on the road
    obst.length = 0;
    for (const c of A.cars) if (c.state === 'rest' || (c.state === 'fly' && c.pos.y < 4) || ((c.state === 'drive' || c.state === 'parked') && c.burnt)) obst.push(c);
    const G = SB.G;
    if (G && G.props) for (const o of G.props) if (o.state === 'rest' || o.state === 'fly') obst.push(o);
    for (const p of A.people) if ((p.state === 'down' || p.state === 'flee' || p.state === 'cower') && sgAt(p.pos.x, p.pos.z) === 1) obst.push(p);
    // sort each lane's cars along travel direction
    for (const L of lanes) L.cars.length = 0;
    for (const c of driving) if (c.state === 'drive' && c.lane) c.lane.cars.push(c);
    for (const L of lanes) {
      const a = L.cars, ax = L.ax, d = L.dir;
      for (let i = 1; i < a.length; i++) { const x = a[i]; const sx = x.pos[ax] * d; let j = i - 1; while (j >= 0 && a[j].pos[ax] * d > sx) { a[j + 1] = a[j]; j--; } a[j + 1] = x; }
    }
    for (const L of lanes) {
      const a = L.cars, ax = L.ax, oa = L.oa, dir = L.dir, n = a.length;
      for (let k = 0; k < n; k++) {
        const c = a[k], T = c.T;
        c.panic = Math.max(0, c.panic - dt); c.siren = Math.max(0, c.siren - dt);
        const s = c.pos[ax] * dir;
        let gap = 1e9;
        if (n > 1) {
          const ld = a[(k + 1) % n];
          let ls = ld.pos[ax] * dir; if (k === n - 1) ls += L.span;
          gap = ls - s - (ld.T.len + T.len) / 2;
          if (ld.turnTo) gap = Math.max(gap, 0);
        }
        // signals
        let stopGap = 1e9;
        if (!c.turnTo && !c.burnt) for (const X of L.inter) {
          const I = inters[X.ii];
          const dI = (X.a - c.pos[ax]) * dir;
          if (dI < I.hw - 1 || dI > 90) continue;
          const st = I.sig ? I.st[ax === 'x' ? 0 : 1] : 0;
          const dStop = dI - I.hw - 3.6 - T.len / 2;
          if (st !== 0 && dStop > -1) {
            if (!(st === 1 && dStop < c.v * c.v / 12 - 1)) stopGap = Math.min(stopGap, dStop + 2.5);
          }
          // decide to turn when reaching the box on green
          if (dI < I.hw + .5 && dI > I.hw - 1.5 && st === 0 && !c.turnTo && c.noTurn !== X.ii) {
            c.noTurn = X.ii;
            if (I.sig && rnd() < .28 && T.len < 9) beginTurn(c, L, I, rnd() < .6);
          }
          break;
        }
        // obstacles in the lane ahead
        for (const o of obst) {
          if (o === c) continue;
          const along = (o.pos[ax] - c.pos[ax]) * dir, lat = Math.abs(o.pos[oa] - (L.o + c.lat));
          if (along > 0 && along < 45 && lat < o.r * .8 + 1.3) { const g = along - o.r * .7 - T.len / 2; if (g < gap) { gap = g; c.blocked = (c.blocked || 0) + dt; } }
        }
        gap = Math.min(gap, stopGap);
        let vmax = c.burnt ? 0 : c.v0 * (c.panic > 0 ? 1.35 : 1);
        if (c.turnTo) vmax = Math.min(vmax, 6.5);
        const vg = gap < 2.2 ? 0 : Math.sqrt(2 * 5 * (gap - 2.2));
        const vt = Math.min(vmax, vg);
        const pv = c.v;
        if (vt > c.v) c.v = Math.min(vt, c.v + (c.panic > 0 ? 5 : 2.8) * dt); else c.v = Math.max(vt, c.v - 11 * dt);
        c.brake = c.v < pv - .02 || c.v < .2 ? 1 : 0;
        if (gap < 6 && c.v < .3 && c.blocked > 2.5 && rnd() < dt * .4) c.honkT = .01;
        if (gap > 30) c.blocked = 0;
        // move
        if (c.turnTo) {
          c.turn += c.v * dt / Math.max(1, c.turnLen);
          const t = Math.min(1, c.turn), u = 1 - t;
          c.pos.x = u * u * c.tp0x + 2 * u * t * c.tcx + t * t * c.tp1x;
          c.pos.z = u * u * c.tp0z + 2 * u * t * c.tcz + t * t * c.tp1z;
          const tx = 2 * u * (c.tcx - c.tp0x) + 2 * t * (c.tp1x - c.tcx), tz = 2 * u * (c.tcz - c.tp0z) + 2 * t * (c.tp1z - c.tcz);
          yawQ(c.q, Math.atan2(tx, tz));
          if (t >= 1) { c.lane = c.turnTo; c.turnTo = null; c.noTurn = -1; const L2 = c.lane; c.pos[L2.oa] = L2.o; yawQ(c.q, laneYaw(L2)); }
        } else {
          c.pos[ax] += dir * c.v * dt;
          if (c.pos[ax] > L.to) c.pos[ax] -= L.span; else if (c.pos[ax] < L.from) c.pos[ax] += L.span;
          c.latT *= Math.exp(-dt * 1.2);
          const pl = c.lat; c.lat += (c.latT - c.lat) * (1 - Math.exp(-dt * 4));
          c.pos[oa] = L.o + c.lat;
          if (Math.abs(c.lat - pl) > .001 || Math.abs(c.lat) > .02) yawQ(c.q, laneYaw(L) + clamp((c.lat - pl) / Math.max(.05, c.v * dt), -.5, .5) * dir * (ax === 'x' ? -1 : 1));
          else if (c.lat !== 0 && Math.abs(c.lat) < .02) { c.lat = 0; yawQ(c.q, laneYaw(L)); }
        }
        c.pos.y = T.hy + GH(c.pos.x, c.pos.z);
        if (c.honkT > 0) { c.honkT -= dt; if (c.honkT <= 0) { c.honkT = 0; honk(c.pos, T.len > 6); } }
      }
    }
    // trains
    for (const tr of trains) {
      const ok = tr.cars.every(c => c.state === 'rail');
      const vt = ok ? (tr.stopT > 0 ? 0 : tr.vmax) : 0;
      if (tr.stopT > 0) tr.stopT -= dt;
      tr.v += clamp(vt - tr.v, -6 * dt, 1.6 * dt);
      tr.s += tr.v * dt * tr.dir;
      const pl = tr.pl, gapL = VT.coach.len + 1, total = gapL * (tr.cars.length - 1);
      if (!pl.closed) {
        if (tr.dir > 0 && tr.s > pl.len - 9) { tr.s = pl.len - 9; tr.dir = -1; tr.v = 0; tr.stopT = 8; }
        else if (tr.dir < 0 && tr.s - total < 9) { tr.s = total + 9; tr.dir = 1; tr.v = 0; tr.stopT = 8; }
      } else if (rnd() < dt / 90 && tr.v > 10) tr.stopT = 0;
      for (const c of tr.cars) {
        if (c.state !== 'rail') continue;
        const sc = tr.s - c.k * gapL;
        samplePL(pl, sc + 5, _v); samplePL(pl, sc - 5, _v2);
        c.pos.copy(_v).add(_v2).multiplyScalar(.5); c.pos.y += c.T.hy + .45;
        let yaw = Math.atan2(_v.x - _v2.x, _v.z - _v2.z);
        const pitch = -Math.atan2(_v.y - _v2.y, Math.hypot(_v.x - _v2.x, _v.z - _v2.z));
        if (c.flip) yaw += Math.PI;
        c.q.setFromEuler(_e.set(c.flip ? -pitch : pitch, yaw, 0, 'YXZ'));
        c.brake = tr.v < 3 ? 1 : 0;
      }
    }
    // boats
    for (const c of boats) {
      if (c.state !== 'sail') continue;
      c.s += c.bspeed * dt * (c.panic > 0 ? 1.5 : 1);
      c.panic = Math.max(0, c.panic - dt);
      samplePL(c.route, c.s, _v); samplePL(c.route, c.s + 8, _v2);
      const ty = Math.atan2(_v2.x - _v.x, _v2.z - _v.z);
      let dy = ty - c.yaw; dy -= Math.round(dy / TAU) * TAU;
      c.yaw += dy * (1 - Math.exp(-dt * 1.5));
      c.ph += dt;
      const sp = c.bspeed;
      c.pos.set(_v.x, c.wl + c.T.float + Math.sin(c.ph * 1.3) * .12, _v.z);
      c.q.setFromEuler(_e.set(-.02 * sp / 6 + Math.sin(c.ph * 1.1) * .025, c.yaw, clamp(-dy * 1.5, -.25, .25) + Math.sin(c.ph * .9) * .03, 'YXZ'));
      c.wakeT -= dt;
      if (c.wakeT <= 0 && SB.FX && SB.camera.position.distanceTo(c.pos) < 450) {
        c.wakeT = c.T.name === 'speedboat' ? .05 : .12;
        const bx = c.pos.x - Math.sin(c.yaw) * c.T.len * .48, bz = c.pos.z - Math.cos(c.yaw) * c.T.len * .48;
        SB.FX.smoke.emit(bx + (rnd() - .5) * c.T.w * .6, c.wl + .25, bz + (rnd() - .5) * c.T.w * .6, (rnd() - .5) * 2, .3, (rnd() - .5) * 2, .92, .95, .97, c.T.name === 'ferry' ? 3 : 1.6, 2.2, 1.4, 1.2, 0, .55);
      }
    }
  }

  /* ---- people ---- */
  const WALK_RATE = TAU / 1.5;
  function nearestWalkway(x, z) {
    let best = null, bd = 60, along = 0;
    for (const wk of walkways) {
      const o = wk.ax === 'x' ? z : x, a = wk.ax === 'x' ? x : z;
      const d = Math.abs(o - wk.o);
      if (d < bd && a > wk.from && a < wk.to) { bd = d; best = wk; along = a; }
    }
    return best ? { wk: best, along } : null;
  }
  function recover(p) {
    if (p.home) { p.state = 'wander'; p.gx = p.home.x + (rnd() - .5) * 16; p.gz = p.home.z + (rnd() - .5) * 16; return; }
    const n = nearestWalkway(p.pos.x, p.pos.z);
    if (n) { p.state = 'wander'; p.toWalk = n; p.gx = n.wk.ax === 'x' ? p.pos.x : n.wk.o + p.lat; p.gz = n.wk.ax === 'x' ? n.wk.o + p.lat : p.pos.z; return; }
    p.state = 'idle'; p.t = 4 + rnd() * 8;
  }
  function moveToward(p, tx, tz, speed, dt) {
    const dx = tx - p.pos.x, dz = tz - p.pos.z, d = Math.hypot(dx, dz);
    if (d < .25) return true;
    const st = Math.min(d, speed * dt), nx = p.pos.x + dx / d * st, nz = p.pos.z + dz / d * st;
    if (!building(nx, nz)) { p.pos.x = nx; p.pos.z = nz; } else return true;
    turnTo(p, Math.atan2(dx, dz), dt, 8);
    return d < .25 + st;
  }
  function turnTo(p, yaw, dt, rate) {
    let d = yaw - p.yaw; d -= Math.round(d / TAU) * TAU;
    setYaw(p, p.yaw + d * (1 - Math.exp(-dt * rate)));
  }
  let recycleI = 0;
  function recycle(cam) {
    // keep the streets around the player busy: walkers far from the camera reappear on a sidewalk 150-400 m away
    const n = A.people.length; if (!n || !walkways.length) return;
    for (let k = 0; k < 12; k++) {
      recycleI = (recycleI + 1) % n;
      const p = A.people[recycleI];
      if (p.state !== 'walk') continue;
      const dx = p.pos.x - cam.x, dz = p.pos.z - cam.z;
      if (dx * dx + dz * dz < 225 * 225) continue;
      for (let t = 0; t < 6; t++) {
        const wk = pick(walkways), oc = wk.ax === 'x' ? cam.z : cam.x, ac = wk.ax === 'x' ? cam.x : cam.z;
        const off = wk.o - oc; if (Math.abs(off) > 210) continue;
        const along = ac + (rnd() - .5) * 420;
        if (along < wk.from || along > wk.to) continue;
        const x = wk.ax === 'x' ? along : wk.o, z = wk.ax === 'x' ? wk.o : along, d2 = (x - cam.x) ** 2 + (z - cam.z) ** 2;
        if (d2 < 110 * 110 || d2 > 210 * 210 || building(x, z)) continue;
        startWalk(p, wk, along, rnd() < .5 ? 1 : -1); p.waiting = false; p.pose = 0;
        break;
      }
    }
  }
  const STUM = 1.9, GETUP = 1.35, _eu = new THREE.Euler();   // seconds a trip takes; seconds to get up from the back
  // someone landed on their back (props.js set state and orientation): remember the pose, get up facing the same way
  function downStart(p) {
    p.dn = 1; p.dt = 0; p.gu = 0; p.sw = 0; p.cr = 0; p.dy = p.pos.y; p.t = Math.max(p.t, GETUP + .6);
    (p.dq || (p.dq = new THREE.Quaternion())).copy(p.q);
    _v2.set(0, 1, 0).applyQuaternion(p.q); p.yaw = Math.atan2(-_v2.x, -_v2.z);
    if (p.fq) p.q.copy(p.fq);
  }
  function updatePeople(dt) {
    const G = SB.G, hp = G && G.hero ? G.hero.pos : _v.set(0, -999, 0), playing = G && G.live && G.live();
    const hs = G && G.hero ? G.hero.vel.length() : 0;
    const cam = SB.camera.position, dmg = W.groundDamaged && W.groundDamaged();
    recycle(cam);
    for (const p of A.people) {
      const st = p.state;
      if (p.pb < 1) p.pb = Math.min(1, p.pb + dt * 5);
      if (st !== 'down') p.dn = 0;
      if (st === 'fly' || st === 'held' || st === 'rest') { p.ph += dt * 9; p.pose = st === 'held' ? 8 : st === 'fly' ? 4 : 9; p.sw = 0; p.cr = 0; p.lp = 0; p.ly = 0; p.stT = 0; if (st === 'fly') (p.fq || (p.fq = new THREE.Quaternion())).copy(p.q); continue; }
      const far = (p.pos.x - cam.x) ** 2 + (p.pos.z - cam.z) ** 2 > PVIS * PVIS;
      let spd = 0, swT = 0, lyT = 0, pose = p.idleK && st === 'idle' ? p.pose : 0, crT = 0, lpT = 0;
      // react to the hero
      if (playing && st !== 'down' && st !== 'flee' && st !== 'cower') {
        const dx = p.pos.x - hp.x, dz = p.pos.z - hp.z, d2 = dx * dx + dz * dz;
        if (d2 < 22 * 22 && hp.y < 14 && rnd() < dt * 2.5) { p.state = 'flee'; p.t = 3 + rnd() * 4; p.fx = hp.x; p.fz = hp.z; }
        else if (hs > 140 && d2 < 40 * 40 && hp.y < 30 && rnd() < dt * 4) { p.state = rnd() < .3 ? 'cower' : 'flee'; p.t = 2 + rnd() * 3; p.fx = hp.x; p.fz = hp.z; }
        else if (st !== 'watch' && d2 < 75 * 75 && hp.y < 110 && hs < 40 && rnd() < dt * .35) { p.resume = st === 'watch' ? p.resume : st; p.state = 'watch'; p.t = 3 + rnd() * 4; p.fx = hp.x; p.fz = hp.z; p.wy = hp.y; p.follow = 1; }
      }
      switch (p.state) {
        case 'walk': {
          const wk = p.wk; if (!wk) { recover(p); break; }
          const ax = wk.ax;
          // waiting at crossings
          let wait = false;
          for (const X of wk.xs) {
            const dI = (X.a - p.pos[ax]) * p.dir - X.hw;
            if (dI > 2.2) break;
            if (dI < -X.hw * 2) continue;
            if (dI > -.2) {
              const I = inters[X.ii];
              if (I && I.sig) { const axi = ax === 'x' ? 0 : 1; if (!(I.st[axi] === 0 && I.rem[axi] > 4 + dI)) wait = dI < .4 + Math.abs(p.lat) * .35; }
              break;
            }
          }
          if (p.dir < 0) { /* crossings are sorted ascending; for walkers heading -dir scan from the far end */
            wait = false;
            for (let k = wk.xs.length - 1; k >= 0; k--) {
              const X = wk.xs[k], dI = (X.a - p.pos[ax]) * p.dir - X.hw;
              if (dI > 2.2) break;
              if (dI < -X.hw * 2) continue;
              if (dI > -.2) { const I = inters[X.ii]; if (I && I.sig) { const axi = ax === 'x' ? 0 : 1; if (!(I.st[axi] === 0 && I.rem[axi] > 4 + dI)) wait = dI < .4 + Math.abs(p.lat) * .35; } break; }
            }
          }
          if (wait) { p.waiting = true; if (rnd() < dt * .05) p.pose = 3; break; }
          if (p.waiting) { p.waiting = false; p.pose = 0; }
          p.pos[ax] += p.dir * p.sp * dt; spd = p.sp; swT = .62;
          if (p.pos[ax] > wk.to) p.pos[ax] -= wk.span; else if (p.pos[ax] < wk.from) p.pos[ax] += wk.span;
          const oa = ax === 'x' ? 'z' : 'x';
          p.pos[oa] += (wk.o + p.lat - p.pos[oa]) * (1 - Math.exp(-dt * 3));
          if (rnd() < dt * .01) { p.dir = -p.dir; setYaw(p, p.yaw + Math.PI); }
          if (building(p.pos.x + (ax === 'x' ? p.dir : 0), p.pos.z + (ax === 'z' ? p.dir : 0))) { p.dir = -p.dir; setYaw(p, p.yaw + Math.PI); }
          break;
        }
        case 'wander': {
          spd = p.sp * .9; swT = .55;
          if (moveToward(p, p.gx, p.gz, spd, dt)) {
            if (p.toWalk) { const n = p.toWalk; p.toWalk = null; startWalk(p, n.wk, p.pos[n.wk.ax], rnd() < .5 ? 1 : -1); }
            else { p.state = 'idle'; p.t = 3 + rnd() * 10; p.idleK = 0; }
          }
          break;
        }
        case 'idle': {
          p.t -= dt;
          if (p.idleK) { if (rnd() < dt * .05) p.pose = [0, 0, 3, 5, 6][Math.floor(rnd() * 5)]; pose = p.pose; }
          else if (rnd() < dt * .2) turnTo(p, p.yaw + (rnd() - .5) * 2, 1, 2);
          if (p.t <= 0 && p.home) {
            for (let k = 0; k < 6; k++) {
              const x = p.home.x + (rnd() - .5) * 40, z = p.home.z + (rnd() - .5) * 40;
              if (freeSpot(x, z) && freeSpot((x + p.pos.x) / 2, (z + p.pos.z) / 2) && sgAt(x, z) === sgAt(p.pos.x, p.pos.z)) { p.state = 'wander'; p.gx = x; p.gz = z; p.pose = 0; p.idleK = 0; break; }
            }
            p.t = 2 + rnd() * 5;
          }
          break;
        }
        case 'watch': {
          p.t -= dt;
          if (p.follow && G && G.hero) { p.fx = hp.x; p.fz = hp.z; p.wy = hp.y; }
          const dx = p.fx - p.pos.x, dz = p.fz - p.pos.z, d = Math.hypot(dx, dz) || 1;
          turnTo(p, Math.atan2(dx, dz), dt, 5);
          lpT = clamp(Math.atan2((p.wy || 10) - 1.6, d), 0, 1.1);
          pose = p.ii % 3 === 0 ? 0 : p.ii % 3 === 1 ? 1 : 5;
          if (pose === 0 && p.ii % 2) pose = 3;
          if (p.t <= 0) { p.follow = 0; const r = p.resume; p.resume = null; if (r === 'idle') { p.state = 'idle'; p.t = 2 + rnd() * 6; } else if (r === 'walk' && p.wk) { p.state = 'walk'; setYaw(p, p.wk.ax === 'x' ? (p.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (p.dir > 0 ? 0 : Math.PI)); } else recover(p); }
          break;
        }
        case 'flee': {
          p.t -= dt;
          let dx = p.pos.x - p.fx, dz = p.pos.z - p.fz; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
          spd = 5.2 + (p.ii % 5) * .25; swT = 1;
          if (p.ii % 3 === 0) pose = 7; else lyT = Math.max(0, Math.sin(simT * 1.3 + p.ii)) > .8 ? (p.ii & 1 ? 1.15 : -1.15) : 0;   // arms in the air, or a glance over the shoulder
          // now and then someone trips, falls flat and scrambles up again
          if (p.stT > 0) { p.stT -= dt; p.t = Math.max(p.t, .5); const u = STUM - p.stT; spd *= u < .4 ? 1 - u * 1.6 : u < 1.15 ? .06 : .35; swT = u < .25 ? .8 : 0; pose = u < .45 ? 11 : 12; lyT = 0; if (p.stT <= 0) { p.stT = 0; setYaw(p, p.yaw); } }
          else if (!far && rnd() < dt * .07) p.stT = STUM;
          let nx = p.pos.x + dx * spd * dt, nz = p.pos.z + dz * spd * dt;
          if (building(nx + dx * 1.2, nz + dz * 1.2) || sgAt(nx, nz) === 6 || wet(nx, nz)) {
            // slide along the wall / shore
            const ax = Math.abs(dx) > Math.abs(dz);
            const sx = ax ? 0 : Math.sign(dx) || 1, sz = ax ? Math.sign(dz) || 1 : 0;
            nx = p.pos.x + sx * spd * dt; nz = p.pos.z + sz * spd * dt;
            if (building(nx + sx, nz + sz)) { nx = p.pos.x - sx * spd * dt; nz = p.pos.z - sz * spd * dt; }
            if (!building(nx, nz)) { p.pos.x = nx; p.pos.z = nz; turnTo(p, Math.atan2(sx, sz), dt, 10); }
          } else { p.pos.x = nx; p.pos.z = nz; turnTo(p, Math.atan2(dx, dz), dt, 10); }
          if (p.pos.x > HALF) p.pos.x -= WORLD; else if (p.pos.x < -HALF) p.pos.x += WORLD;
          if (p.pos.z > HALF) p.pos.z -= WORLD; else if (p.pos.z < -HALF) p.pos.z += WORLD;
          if (p.t <= 0) recover(p);
          break;
        }
        case 'cower': {
          p.t -= dt; crT = 1; pose = p.ii % 4 === 1 ? 10 : 2;
          turnTo(p, Math.atan2(p.pos.x - p.fx, p.pos.z - p.fz), dt, 6);
          if (p.t <= 0) { p.state = 'flee'; p.t = 3 + rnd() * 3; }
          break;
        }
        case 'down': {
          if (!p.dn) downStart(p);
          p.t -= dt; p.dt += dt; pose = 9; swT = 0;
          const k0 = Math.min(1, p.dt / .16);
          if (p.t > GETUP || p.dt < .3) { p.gu = 0; if (k0 < 1 && p.fq) p.q.copy(p.fq).slerp(p.dq, k0); else p.q.copy(p.dq); p.pos.y = p.dy + (p.dt < .34 ? Math.sin(Math.PI * p.dt / .34) * .12 : 0); }
          else { // sit up, get the feet under the body, stand
            const u = clamp(1 - p.t / GETUP, 0, 1), a = clamp(u / .55, 0, 1), b = clamp((u - .5) / .5, 0, 1), ea = a * a * (3 - 2 * a), eb = b * b * (3 - 2 * b);
            p.q.setFromEuler(_eu.set(-Math.PI / 2 * (1 - ea) + Math.sin(Math.PI * eb) * .22, p.yaw, 0, 'YXZ'));
            p.gu = ea; p.pos.y = p.dy + (p.hy + GH(p.pos.x, p.pos.z) - p.dy) * ea; p.cr = Math.sin(Math.PI / 2 * Math.min(1, a * 1.3)) * (1 - eb) * .95; crT = p.cr; pose = u < .3 ? 9 : u < .75 ? 12 : 0;
          }
          if (p.t <= 0) { p.dn = 0; p.gu = 0; p.state = 'flee'; p.t = 4; p.pos.y = p.hy + GH(p.pos.x, p.pos.z); setYaw(p, p.yaw); if (!p.fx && !p.fz) { p.fx = p.pos.x + 1; p.fz = p.pos.z; } }
          break;
        }
        default: if (p.state !== 'idle') { recover(p); }
      }
      if (p.state !== 'down') p.pos.y = p.hy + GH(p.pos.x, p.pos.z);
      if (p.stT > 0 && p.state === 'flee') {
        const u = STUM - p.stT, d = u < .45 ? (u / .45) ** 2 : u < .8 ? 1 : Math.max(0, 1 - (u - .8) / (STUM - .8)), e = d * d * (3 - 2 * d);
        p.q.setFromEuler(_eu.set(e * 1.45, p.yaw, 0, 'YXZ')); p.pos.y -= e * .66 * p.sc;
      } else if (p.stT > 0) { p.stT = 0; setYaw(p, p.yaw); }
      // a hole opened under someone who isn't walking (physics only checks walk/flee): let them fall in
      if (dmg && p.state !== 'walk' && p.state !== 'flee' && G.drop && W.groundHeightAt(p.pos.x, p.pos.z) < -.9 && !wet(p.pos.x, p.pos.z)) { G.drop(p, 0, 0, 0); continue; }
      if (far) continue;
      p.ph += dt * (spd > 0 ? spd * WALK_RATE / (p.sc * (swT > .9 ? 1.7 : 1)) : p.state === 'idle' || p.state === 'walk' || p.state === 'watch' ? 2.5 : 4);
      const k = 1 - Math.exp(-dt * 6);
      p.sw += (swT - p.sw) * k; p.cr += (crT - p.cr) * k; p.lp += (lpT - p.lp) * k;
      if (p.state === 'idle' || p.state === 'walk') lyT = Math.sin(simT * .37 + p.ii * 2.1) * Math.sin(simT * .23 + p.ii) * .8;
      p.ly += (lyT - p.ly) * k;
      if (p.state !== 'idle' || !p.idleK) p.pose = pose;
    }
  }

  A.updateNPC = (dt, time) => {
    simT += dt;
    honkCd -= dt;
    signalUpdate();
    pollEvents(dt);
    updateCars(dt);
    updatePeople(dt);
    lampCheck(dt);
    // brake / siren flags
    for (const c of A.cars) {
      const a = c.T.St.array, o = c.i * 4;
      a[o] = c.burnt ? 1 : 0; a[o + 1] = c.state === 'drive' || c.state === 'rail' ? c.brake : 0;
      a[o + 2] = c.T.siren && (c.siren > 0 || c.sirenAlways) && !c.burnt ? 1 : 0;
    }
    for (const t of A.VTYPES) if (t.used) t.St.needsUpdate = true;
    pools.visible = halos.visible = SKY.lamp.value > .01;
    haloMat.uniforms.uScale.value = SB.renderer.domElement.height / (2 * Math.tan((SB.camera.fov || 70) * Math.PI / 360));
    void time;
  };

  A.burnCar = c => {
    const a = c.T.St.array; a[c.i * 4] = 1; a[c.i * 4 + 3] = 0; c.T.St.needsUpdate = true;
    if (A.alarm) A.alarm(c.pos, 45, 'boom');
  };

  const PVIS = 245;
  A.writeInstances = () => {
    for (const c of A.cars) { _m.compose(c.pos, c.q, U.ONE); _m.toArray(c.T.mesh.instanceMatrix.array, c.i * 16); }
    for (const t of A.VTYPES) if (t.used) t.mesh.instanceMatrix.needsUpdate = true;
    const cam = SB.camera.position;
    for (const t of PTYPES) t.vis = 0;
    for (const p of A.people) {
      const dx = p.pos.x - cam.x, dz = p.pos.z - cam.z, held = p.state === 'held' || p.state === 'fly';
      if (dx * dx + dz * dz > PVIS * PVIS && !held) continue;
      const T = PTYPES[p.vt], i = T.vis++;
      if (p.state === 'down' && !p.dn) { downStart(p); p.pose = 9; }
      const sc = p.sc, up = held ? 0 : p.state === 'down' ? p.gu : 1;
      if (p.pb >= 1 && p.pose !== p.sp0) { p.pp = p.sp0; p.sp0 = p.pose; p.pb = 0; }
      _s.set(sc, sc, sc);
      _v.copy(p.pos); _v.y += (sc - 1) * .95 * up;
      _m.compose(_v, p.q, _s); _m.toArray(T.mesh.instanceMatrix.array, i * 16);
      const A4 = T.A.array, L2 = T.L.array, pc = p.col;
      A4[i * 4] = p.ph; A4[i * 4 + 1] = p.sw; A4[i * 4 + 2] = p.sp0 + 16 * p.pp; A4[i * 4 + 3] = p.cr;
      L2[i * 3] = p.lp; L2[i * 3 + 1] = p.ly; L2[i * 3 + 2] = p.pb;
      for (let k = 0; k < 4; k++) { const a = T.CA[k].array; a[i * 3] = pc[k * 3]; a[i * 3 + 1] = pc[k * 3 + 1]; a[i * 3 + 2] = pc[k * 3 + 2]; }
    }
    for (const t of PTYPES) {
      t.mesh.count = t.vis;
      t.mesh.instanceMatrix.needsUpdate = true; t.A.needsUpdate = true; t.L.needsUpdate = true;
      for (const a of t.CA) a.needsUpdate = true;
    }
  };

  // debug / tuning helpers
  A.npcInfo = () => ({ cars: A.cars.length, driving: driving.length, parked: parked.length, trains: trains.length, boats: boats.length, people: A.people.length,
    lamps: lamps.length, signals: inters.filter(I => I.sig).length, open: openSpots.length,
    states: A.people.reduce((o, p) => (o[p.state] = (o[p.state] || 0) + 1, o), {}) });
  A.setWalkYaw = p => { if (p.wk) setYaw(p, p.wk.ax === 'x' ? (p.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (p.dir > 0 ? 0 : Math.PI)); };
})();

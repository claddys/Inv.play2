/* Skybreaker — boot: build the world in steps behind the loading screen, then open the menu */
(() => {
  const SB = window.SB, UI = SB.UI, G = SB.G, A = SB.A, W = SB.W, V3 = THREE.Vector3;
  const hot = window.claude && window.claude.hot;
  // yield so the loading bar can paint; hidden tabs throttle timers, so don't wait there
  const wait = () => document.hidden ? Promise.resolve() : new Promise(r => setTimeout(r, 30));

  async function start(data) {
    if (data && data.profile) Object.assign(SB.profile, data.profile);
    if (data && data.settings) Object.assign(SB.settings, data.settings);
    if (hot && hot.snapshot) hot.snapshot(() => ({ profile: SB.profile, settings: SB.settings }));
    try {
      SB.applySettings();
      UI.loading(.12, 'Raising the city'); await wait();
      W.generate();
      UI.loading(.42, 'Filling the streets'); await wait();
      A.initTraffic(); A.writeInstances(); W.flush(); G.buildRace();
      UI.loading(.6, 'Suiting up heroes'); await wait();
      UI.thumbs.portraits = A.HEROES.map((_, i) => G.portrait(i));
      G.setHero(SB.profile.hero);
      UI.loading(.8, 'Scouting locations'); await wait();
      const sv = (W.map.views && W.map.views.sandbox) || [new V3(150, 150, 330), new V3(-10, 40, 40)];
    UI.thumbs.sandbox = G.capture(sv[0], sv[1], 55, 720, 380, true);
      UI.thumbs.race = G.raceShot();
      try { G.invasionWarm(); UI.thumbs.invasion = G.invasionShot(); } catch (e) { console.warn('invasion thumbnail', e); }
      UI.loading(1, 'Ready'); await wait();
      UI.showMenu('home');
      requestAnimationFrame(G.frame);
      UI.loaded();
    } catch (e) {
      console.error(e);
      document.getElementById('loadTxt').textContent = 'Something went wrong';
      document.getElementById('loadErr').textContent = 'The game could not start in this browser (' + (e && e.message || e) + '). A recent Chrome, Edge, Firefox or Safari with WebGL turned on should work.';
    }
  }
  if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
})();

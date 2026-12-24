// Rebuilds the exported data in unity/Skybreaker/Assets/Skybreaker/Resources from the browser game.
// usage: node unity/tools/export.js [world|0..5]   (needs playwright and THREE_JS=path/to/three.min.js r128 if the CDN is not reachable)
const { chromium } = require('playwright'), fs = require('fs'), http = require('http'), path = require('path'), zlib = require('zlib');
const root = path.resolve(__dirname, '../..'), res = path.join(root, 'unity/Skybreaker/Assets/Skybreaker/Resources'), what = process.argv[2];
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html' }); r.end(d); }); }).listen(0);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const p = await b.newPage({ viewport: { width: 480, height: 270 } }); p.on('pageerror', e => console.log('PAGEERR', e.message));
    if (process.env.THREE_JS) await p.route('**/three.min.js', r => r.fulfill({ path: process.env.THREE_JS, contentType: 'text/javascript' }));
    await p.route(/fonts\.g/, r => r.abort());
    await p.goto('http://localhost:' + srv.address().port + '/', { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => { const l = document.getElementById('loading'); return !l || l.classList.contains('out'); }, null, { timeout: 200000 });
    await p.evaluate(() => { window.requestAnimationFrame = () => 0; const SB = window.SB; SB.settings.quality = 'low'; SB.applySettings(); SB.G.tryLock = () => { }; SB.renderer.render = () => { }; window.now = performance.now() + 1000; window.step = (n, s, ms = 33) => { for (let i = 0; i < n; i++) { now += ms; SB.G.frame(now); } }; });
    await p.addScriptTag({ path: path.join(__dirname, 'page.js') });
    const save = (n, b64) => { const d = zlib.gzipSync(Buffer.from(b64, 'base64'), { level: 9 }); fs.writeFileSync(path.join(res, 'Data', n + '.bytes'), d); console.log(n, (d.length / 1024 | 0) + ' KB'); };
    if (!what || what === 'world') { await p.evaluate(() => EX.shared()); save('city', await p.evaluate(() => EX.city())); const s = await p.evaluate(() => EX.scenery()); save('scenery', s.b); console.log(s.info.join(' '), 'cars', s.cars); }
    if (what !== 'world') {
      await p.evaluate(() => { SB.G.startSandbox(); }); console.log('spot', JSON.stringify(await p.evaluate(() => EX.findSpot())));
      for (const i of what ? what.split(',').map(Number) : [0, 1, 2, 3, 4, 5]) { const h = await p.evaluate(i => ({ id: SB.A.HEROES[i].id, ...EX.hero(i) }), i); save('hero_' + h.id, h.b); console.log(h.parts.join(' '), '|', h.clips); }
    }
    for (const n of await p.evaluate(() => Object.keys(EX.tex))) fs.writeFileSync(path.join(res, 'Textures', n + '.png'), Buffer.from(await p.evaluate(n => EX.tex[n], n), 'base64'));
  } catch (e) { console.log('FAIL', e.message.slice(0, 1200)); process.exitCode = 1; }
  await b.close(); srv.close();
})();

// 画面確認用スクリーンショット: node scripts/shot.cjs <name> [w h] [action]
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'docs');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };
const srv = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(q.url.split('?')[0]) === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0]));
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
}).listen(0);
(async () => {
  const [name, w = 1280, h = 720, action = 'title'] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console:', m.text()); });
  p.on('pageerror', (e) => console.log('pageerror:', e.message));
  await p.goto(`http://localhost:${srv.address().port}/`);
  await p.waitForFunction(() => window.__shogi, null, { timeout: 60000 });
  await p.waitForTimeout(1500);
  const script = fs.existsSync(action) ? fs.readFileSync(action, 'utf8') : null;
  if (script) await p.evaluate(script);
  else if (action === 'game') {
    await p.evaluate(() => { const s = window.__shogi; s.startGame(s.newGameObject({ ...s.settings, level: 0, handicap: 'none', playerSide: 'sente' })); });
  }
  await p.waitForTimeout(+process.env.WAIT || 2500);
  await p.screenshot({ path: `/tmp/claude-0/s/560593211687/scratchpad/${name}.png` });
  await b.close(); srv.close();
})();

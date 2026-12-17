// クリック操作で対局を進める動作確認
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'docs');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  const f = path.join(root, u === '/' ? 'index.html' : u);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
}).listen(0);
const OUT = '/tmp/claude-0/s/560593211687/scratchpad/';
(async () => {
  const w = +(process.env.W || 1280), h = +(process.env.H || 720);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: !!process.env.TOUCH });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('pageerror:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text()); });
  await p.goto(`http://localhost:${srv.address().port}/`);
  await p.waitForFunction(() => window.__shogi, null, { timeout: 60000 });
  await p.waitForTimeout(1000);
  const tap = async (x, y) => { if (process.env.TOUCH) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y); };
  await tap(...await p.evaluate(() => { const r = document.querySelector('#btnStart').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }));
  await p.waitForTimeout(400);
  await p.click('[data-seg="level"] button[data-v="0"]');
  await p.click('[data-r="go"]');
  await p.waitForTimeout(800);
  const sq = async (f, r) => p.evaluate(([f, r]) => { const s = window.__shogi.scene.screenOf((r - 1) * 9 + (9 - f)); return [s.x, s.y]; }, [f, r]);
  const clickSq = async (f, r) => { const [x, y] = await sq(f, r); await tap(x, y); await p.waitForTimeout(250); };
  let expect = 0;
  const waitIdle = async () => { expect += 2; await p.waitForFunction((n) => { const s = window.__shogi; return s.game.moves.length >= n && !s.busy && (s.pos.side === s.game.playerSide || s.game.result); }, expect, { timeout: 60000 }); await p.waitForTimeout(600); };
  // ▲7六歩
  await clickSq(7, 7);
  await p.screenshot({ path: OUT + 'play1.png' });
  await clickSq(7, 6);
  await waitIdle();
  // ▲2六歩 ▲2五歩 ▲2四歩 ...
  for (const [a, b2] of [[[2, 7], [2, 6]], [[2, 6], [2, 5]], [[2, 5], [2, 4]], [[2, 4], [2, 3]]]) {
    const pos = await p.evaluate(() => window.__shogi.pos.toSFEN());
    await clickSq(...a); await clickSq(...b2);
    await p.waitForTimeout(300);
    if (!(await p.$eval('#promote', (e) => e.hidden))) {
      await p.screenshot({ path: OUT + 'promote.png' });
      await p.click('#promYes');
    }
    try { await waitIdle(); } catch (e) { console.log('stuck', await p.evaluate(() => JSON.stringify({ m: window.__shogi.game.moves.map((x) => x.jp), busy: window.__shogi.busy, side: window.__shogi.pos.side }))); await p.screenshot({ path: OUT + 'stuck.png' }); break; }
  }
  console.log(await p.evaluate(() => window.__shogi.game.moves.map((m) => m.jp).join(' ')));
  await p.screenshot({ path: OUT + 'play2.png' });
  await b.close(); srv.close();
})();

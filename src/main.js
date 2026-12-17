// shogi-3d メイン：画面遷移・対局進行・UI
import { Scene3D } from './scene3d.js';
import { Audio } from './audio.js';
import {
  Position, SENTE, GOTE, OU, HANDICAPS, PROMOTABLE, mFrom, mTo, mProm, isDrop, dropType, mkMove,
  toUSI, fromUSI, repetitionResult, impasseResult, unpromote, deadSquare,
} from './shogi.js';
import { moveToJP, exportKIF, importKIF, PIECE_NAME } from './kifu.js';
import { LEVELS, handleRequest } from './ai.js';
import { PROBLEMS, bestDefense, mateLength } from './tsume.js';

const $ = (s) => document.querySelector(s);
const native = window.shogiNative || null; // Electron 版のみ
const LS = {
  get(k, d) { try { const v = localStorage.getItem('shogi3d.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('shogi3d.' + k, JSON.stringify(v)); } catch (e) { /* 容量不足など */ } },
  del(k) { try { localStorage.removeItem('shogi3d.' + k); } catch (e) { /* */ } },
};

const DEFAULTS = {
  playerSide: 'sente', handicap: 'none', timeMode: 'none', kireMin: 10, level: 0,
  bgmOn: true, bgmVol: 0.45, seOn: true, seVol: 0.85,
};
const settings = { ...DEFAULTS, ...LS.get('settings', {}) };
const saveSettings = () => LS.set('settings', settings);

const audio = new Audio();
audio.setSettings(settings);
const scene = new Scene3D($('#gl'));

// ---- CPU（Worker が使えない環境ではメインスレッドで計算） ----
class AIClient {
  constructor() {
    this.seq = 0;
    this.pending = new Map();
    try {
      this.worker = new Worker('ai-worker.js');
      this.worker.onmessage = (e) => this.resolve(e.data);
      this.worker.onerror = () => { this.worker = null; this.flushFallback(); };
    } catch (e) { this.worker = null; }
  }
  resolve(res) {
    const p = this.pending.get(res.id);
    if (p) { this.pending.delete(res.id); p.resolve(res); }
  }
  flushFallback() {
    for (const [, p] of this.pending) setTimeout(() => this.resolve(handleRequest(p.req)), 30);
  }
  request(req) {
    req.id = ++this.seq;
    return new Promise((resolve) => {
      this.pending.set(req.id, { resolve, req });
      if (this.worker) this.worker.postMessage(req);
      else setTimeout(() => this.resolve(handleRequest(req)), 60);
    });
  }
}
const ai = new AIClient();

// ---- 対局状態 ----
let game = null;   // 保存対象
let pos = null;    // 表示中の局面
let view = 0;      // 表示中の手数
let mode = 'title'; // title | play | review | tsume
let busy = false;
let sel = null;    // 選択中 {sq} or {hand,type,side}
let targets = [];  // 選択中の駒の合法手
let thinkGen = 0;
let clockTimer = null;
let turnStart = 0;
let pausedAt = 0;

const sideName = (s) => (s === SENTE ? '先手' : '後手');
const fmt = (sec) => {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return [h, m, s].map((x) => String(x).padStart(2, '0')).join(':');
};

function newGameObject(opts) {
  const hc = HANDICAPS.find((h) => h.id === opts.handicap) || HANDICAPS[0];
  // 駒落ちは上手（後手）が CPU、下手（先手）があなた
  const playerSide = hc.id !== 'none' ? SENTE : opts.playerSide === 'gote' ? GOTE : SENTE;
  const cpuName = 'CPU（' + LEVELS[opts.level].name + '）';
  return {
    v: 1,
    kind: 'play',
    startSFEN: hc.sfen,
    handicap: hc.id,
    playerSide,
    level: opts.level,
    timeMode: opts.timeMode,
    kireMin: opts.kireMin,
    moves: [],
    used: [0, 0],
    result: null,
    startDate: Date.now(),
    senteName: playerSide === SENTE ? 'あなた' : cpuName,
    goteName: playerSide === GOTE ? 'あなた' : cpuName,
  };
}

// 開始局面から n 手目までの局面と履歴
function replay(n = game.moves.length) {
  const p = Position.fromSFEN(game.startSFEN);
  const hist = [{ key: p.key(), side: p.side, check: p.inCheck() }];
  for (let i = 0; i < n; i++) {
    p.doMove(fromUSI(game.moves[i].usi));
    hist.push({ key: p.key(), side: p.side, check: p.inCheck() });
  }
  p.stack = [];
  return { p, hist };
}

const playerSide = () => (game ? game.playerSide : SENTE);
const cpuSide = () => playerSide() ^ 1;
const atLatest = () => view === game.moves.length;

// ---- 画面 ----
function showTitle() {
  mode = 'title';
  stopClock();
  thinkGen++;
  scene.setMode('title');
  $('#title').hidden = false;
  $('#hud').hidden = true;
  $('#btnContinue').hidden = !hasAutosave();
  if (game === null) {
    const p = Position.fromSFEN(HANDICAPS[0].sfen);
    scene.setFlip(false);
    scene.setPosition(p);
    scene.setMarks({});
  }
}

function showHUD() {
  $('#title').hidden = true;
  $('#hud').hidden = false;
  scene.setMode('game');
  applyLayout();
}

function applyLayout() {
  const barH = $('#barTop').getBoundingClientRect().height || 40;
  const menuEl = $('#menu');
  const menuW = menuEl.classList.contains('closed') ? 6 : menuEl.getBoundingClientRect().width;
  const compact = window.innerHeight <= 520;
  scene.setInsets(compact ? { top: 4, bottom: 4, right: menuW + 4, left: 0 } : { top: barH + 8, bottom: barH + 8, right: menuW + 4, left: 0 });
}
window.addEventListener('resize', () => { if (mode !== 'title') setTimeout(applyLayout, 50); });

// ---- 対局開始 ----
function startGame(g) {
  thinkGen++;
  $('#thinking').hidden = true;
  game = g;
  mode = g.kind === 'tsume' ? 'tsume' : g.result ? 'review' : 'play';
  view = game.moves.length;
  showHUD();
  scene.setFlip(game.playerSide === GOTE);
  refresh(true);
  renderKifu();
  updateNames();
  updateModeBanner();
  updateMenu();
  if (mode === 'play') {
    startClock();
    maybeCPU();
  }
  autosave();
}

function updateNames() {
  const ps = playerSide();
  const handi = game.handicap !== 'none';
  const mk = (s) => (s === SENTE ? '☗' : '☖');
  $('#markBottom').textContent = mk(ps);
  $('#markTop').textContent = mk(ps ^ 1);
  const nm = (s) => (s === SENTE ? game.senteName : game.goteName) + (handi ? (s === SENTE ? '（下手）' : '（上手）') : '');
  $('#nameBottom').textContent = nm(ps);
  $('#nameTop').textContent = nm(ps ^ 1);
  updateClockDisplay();
}

// 表示の更新（局面・マーク）
function refresh(full) {
  const r = replay(view);
  pos = r.p;
  if (full) scene.setPosition(pos);
  updateMarks();
  updateTurn();
}

function lastMoveTo() {
  if (view === 0) return -1;
  return mTo(fromUSI(game.moves[view - 1].usi));
}

function updateMarks(extra = {}) {
  const marks = {};
  const lt = lastMoveTo();
  if (lt >= 0) marks[lt] = 'last';
  if (pos.inCheck()) marks[pos.king[pos.side]] = 'check';
  if (sel && sel.sq !== undefined) marks[sel.sq] = 'select';
  for (const m of targets) marks[mTo(m)] = 'move';
  Object.assign(marks, extra);
  scene.setMarks(marks);
}

function updateTurn() {
  const bottomActive = pos.side === playerSide();
  $('#barBottom').classList.toggle('active', bottomActive);
  $('#barTop').classList.toggle('active', !bottomActive);
}

// ---- 棋譜リスト ----
function renderKifu() {
  const ol = $('#kifuList');
  ol.innerHTML = '';
  const li0 = document.createElement('li');
  li0.innerHTML = `<span class="no">0</span><span>${game.kind === 'tsume' ? '問題' : '開始局面'}</span>`;
  li0.dataset.i = 0;
  ol.appendChild(li0);
  game.moves.forEach((mv, i) => {
    const li = document.createElement('li');
    li.dataset.i = i + 1;
    li.innerHTML = `<span class="no">${i + 1}</span><span>${mv.jp}</span>`;
    ol.appendChild(li);
  });
  if (game.result && game.result.kif) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="no">${game.moves.length + 1}</span><span>${game.result.kif}</span>`;
    ol.appendChild(li);
  }
  markKifu();
}
function markKifu() {
  const ol = $('#kifuList');
  [...ol.children].forEach((li) => {
    const i = +li.dataset.i;
    li.classList.toggle('cur', i === view);
    li.classList.toggle('future', li.dataset.i !== undefined && i > view);
  });
  const cur = ol.querySelector('.cur');
  if (cur) cur.scrollIntoView({ block: 'nearest' });
}
$('#kifuList').addEventListener('click', (e) => {
  const li = e.target.closest('li');
  if (!li || li.dataset.i === undefined) return;
  goto(+li.dataset.i);
});
document.querySelectorAll('.kifu-nav button').forEach((b) => b.addEventListener('click', () => {
  if (!game) return;
  const n = game.moves.length;
  const k = b.dataset.nav;
  goto(k === 'first' ? 0 : k === 'prev' ? view - 1 : k === 'next' ? view + 1 : n);
}));
$('#kifuToggle').addEventListener('click', () => { $('#kifu').classList.toggle('closed'); });
$('#menuToggle').addEventListener('click', () => { $('#menu').classList.toggle('closed'); setTimeout(applyLayout, 260); });

function goto(i) {
  if (!game || busy) return;
  i = Math.max(0, Math.min(game.moves.length, i));
  if (i === view) return;
  clearSel();
  const step = i === view + 1;
  if (step) {
    // 1手進めるときはアニメーション
    const m = fromUSI(game.moves[view].usi);
    const before = pos.clone();
    busy = true;
    view = i;
    scene.animateMove(before, m, { place: () => audio.pachi(), capture: () => audio.komadai() }).then(() => {
      busy = false;
      refresh(false);
      markKifu();
      updateModeBanner();
      updateMenu();
    });
    return;
  }
  view = i;
  refresh(true);
  markKifu();
  updateModeBanner();
  updateMenu();
}

// ---- 入力 ----
function canMove() {
  if (busy || !game) return false;
  if (mode === 'play') return !game.result && atLatest() && pos.side === playerSide();
  if (mode === 'review') return true;
  if (mode === 'tsume') return !game.result && atLatest() && pos.side === SENTE;
  return false;
}

function clearSel() {
  sel = null;
  targets = [];
  scene.setSelected(null);
  if (pos) updateMarks();
}

scene.on('square', (sq) => {
  if (!canMove()) {
    if (mode === 'play' && !atLatest()) toast('過去の局面を表示中です（⏭で最新へ）');
    return;
  }
  if (sel) {
    const ms = targets.filter((m) => mTo(m) === sq);
    if (ms.length) { chooseAndPlay(ms); return; }
  }
  const p = pos.board[sq];
  const own = p && (p > 0 ? SENTE : GOTE) === pos.side;
  if (own) {
    if (sel && sel.sq === sq) { clearSel(); return; }
    sel = { sq };
    targets = pos.legalMoves().filter((m) => !isDrop(m) && mFrom(m) === sq);
    scene.setSelected(sel);
    audio.tick();
    updateMarks();
  } else clearSel();
});

scene.on('hand', (owner, type) => {
  if (!canMove()) return;
  if (owner !== pos.side) { clearSel(); return; }
  if (sel && sel.hand && sel.type === type) { clearSel(); return; }
  sel = { hand: true, type, side: owner };
  targets = pos.legalMoves().filter((m) => isDrop(m) && dropType(m) === type);
  scene.setSelected(sel);
  audio.tick();
  updateMarks();
  if (!targets.length) toast('その駒を打てる場所がありません');
});
scene.on('none', () => clearSel());

// 成り・不成の選択
function choosePromotion(m) {
  return new Promise((resolve) => {
    const box = $('#promote');
    const from = mFrom(m);
    const t = Math.abs(pos.board[from]);
    const prom = { 1: 'と', 2: '成香', 3: '成桂', 4: '成銀', 6: '龍馬', 7: '龍王' }[t];
    const norm = { 1: '歩兵', 2: '香車', 3: '桂馬', 4: '銀将', 6: '角行', 7: '飛車' }[t];
    $('#promYesPc').textContent = prom;
    $('#promYesPc').className = 'pc back';
    $('#promNoPc').textContent = norm;
    $('#promNoPc').className = 'pc';
    const sp = scene.screenOf(mTo(m));
    const W = window.innerWidth;
    box.style.left = Math.min(Math.max(sp.x, 110), W - 200) + 'px';
    const below = sp.y < window.innerHeight * 0.45;
    box.style.top = (below ? sp.y + 40 : sp.y - 30) + 'px';
    box.style.transform = below ? 'translate(-50%, 0)' : 'translate(-50%, -100%)';
    box.hidden = false;
    const done = (v) => {
      box.hidden = true;
      $('#promYes').onclick = $('#promNo').onclick = null;
      resolve(v);
    };
    $('#promYes').onclick = () => done(true);
    $('#promNo').onclick = () => done(false);
  });
}

async function chooseAndPlay(ms) {
  let m = ms[0];
  if (ms.length === 2) {
    busy = true;
    const yes = await choosePromotion(ms[0]);
    busy = false;
    m = ms.find((x) => !!mProm(x) === yes);
  }
  playMove(m, true);
}

// ---- 指し手の実行 ----
async function playMove(m, byHuman) {
  clearSel();
  const before = pos.clone();
  const jp = moveToJP(before, m, lastMoveTo());
  // 感想戦・指し直し：表示中の局面以降は捨てる
  if (!atLatest()) {
    if (mode === 'review' && !game.mainline) game.mainline = game.moves.slice();
    game.moves = game.moves.slice(0, view);
  }
  const now = performance.now();
  const spent = mode === 'play' ? (now - turnStart) / 1000 : 0;
  if (mode === 'play') game.used[before.side] += spent;
  game.moves.push({ usi: toUSI(m), jp, time: Math.round(spent) });
  view = game.moves.length;
  busy = true;
  renderKifu();
  await scene.animateMove(before, m, { place: () => audio.pachi(), capture: () => audio.komadai() });
  busy = false;
  refresh(false);
  turnStart = performance.now();
  if (pos.inCheck() && pos.legalMoves().length) showBanner('王手');
  if (mode === 'play') {
    const end = checkEnd();
    autosave();
    if (end) { finish(end); return; }
    maybeCPU();
  } else if (mode === 'tsume') {
    await tsumeAfter(m, byHuman);
  }
  updateMenu();
}

function checkEnd() {
  const r = replay();
  const p = r.p;
  if (!p.legalMoves().length) {
    const last = game.moves[game.moves.length - 1];
    return { winner: p.side ^ 1, reason: '詰み', kif: '詰み', last };
  }
  const rep = repetitionResult(r.hist);
  if (rep) {
    if (rep.type === 'perpetual') return { winner: rep.loser ^ 1, reason: '連続王手の千日手（反則）', kif: '反則負け' };
    return { winner: -1, reason: '千日手', kif: '千日手' };
  }
  const imp = impasseResult(p);
  if (imp) {
    if (imp.type === 'jishogi') return { winner: -1, reason: `持将棋（${imp.pts[0]}点 対 ${imp.pts[1]}点）`, kif: '持将棋' };
    return { winner: imp.loser ^ 1, reason: `入玉（点数不足 ${imp.pts[0]}点 対 ${imp.pts[1]}点）`, kif: '入玉勝ち' };
  }
  return null;
}

// ---- CPU ----
async function maybeCPU() {
  if (mode !== 'play' || game.result || !atLatest() || pos.side !== cpuSide()) return;
  const gen = ++thinkGen;
  $('#thinking').hidden = false;
  const t0 = performance.now();
  const res = await ai.request({ type: 'think', sfen: pos.toSFEN(), level: game.level });
  const minDelay = 500 + Math.random() * 500;
  const dt = performance.now() - t0;
  if (dt < minDelay) await new Promise((r) => setTimeout(r, minDelay - dt));
  if (gen !== thinkGen || mode !== 'play' || game.result) return;
  $('#thinking').hidden = true;
  if (!res.move) return;
  if (!atLatest()) {
    // 棋譜を見返している間に CPU が指したら最新の局面に戻す
    view = game.moves.length;
    refresh(true);
    markKifu();
    updateModeBanner();
  }
  // 上級以上は詰みを読み切ったら投了する
  if (game.level >= 3 && res.score <= -1e8 / 2 && game.moves.length > 20) {
    finish({ winner: playerSide(), reason: 'CPUが投了しました', kif: '投了' });
    return;
  }
  await playMove(fromUSI(res.move), false);
}

// ---- 持ち時間 ----
function startClock() {
  stopClock();
  turnStart = performance.now();
  clockTimer = setInterval(tickClock, 250);
  updateClockDisplay();
}
function stopClock() { if (clockTimer) clearInterval(clockTimer); clockTimer = null; }
function pauseClock() { if (clockTimer && !pausedAt) pausedAt = performance.now(); }
function resumeClock() { if (pausedAt) { turnStart += performance.now() - pausedAt; pausedAt = 0; } }

function tickClock() {
  if (!game || mode !== 'play' || game.result || pausedAt || busy || !atLatest()) { updateClockDisplay(); return; }
  updateClockDisplay();
  const side = pos.side;
  const cur = (performance.now() - turnStart) / 1000;
  if (game.timeMode === 'kire' && game.used[side] + cur >= game.kireMin * 60) {
    finish({ winner: side ^ 1, reason: '時間切れ', kif: '切れ負け' });
  } else if (game.timeMode === 'byoyomi' && cur >= 30) {
    finish({ winner: side ^ 1, reason: '秒読みの時間切れ', kif: '切れ負け' });
  }
}

function updateClockDisplay() {
  if (!game) return;
  const ps = playerSide();
  const live = mode === 'play' && !game.result && atLatest() && !busy;
  const cur = live ? ((pausedAt || performance.now()) - turnStart) / 1000 : 0;
  const show = (s, el, bar) => {
    const running = live && pos && pos.side === s;
    const used = game.used[s] + (running ? cur : 0);
    let txt, danger = false;
    if (game.timeMode === 'kire') { const rest = game.kireMin * 60 - used; txt = fmt(rest); danger = rest < 60; }
    else if (game.timeMode === 'byoyomi') { const rest = running ? 30 - cur : 30; txt = '秒読み ' + Math.max(0, Math.ceil(rest)) + '秒'; danger = running && rest < 10; }
    else txt = fmt(used);
    el.textContent = txt;
    bar.classList.toggle('danger', danger);
  };
  show(ps, $('#timeBottom'), $('#barBottom'));
  show(ps ^ 1, $('#timeTop'), $('#barTop'));
  $('#barTop .lbl').textContent = game.timeMode === 'kire' ? '残り' : game.timeMode === 'byoyomi' ? '' : '時間';
  $('#barBottom .lbl').textContent = $('#barTop .lbl').textContent;
}

// ---- 終局 ----
function finish(r) {
  thinkGen++;
  $('#thinking').hidden = true;
  stopClock();
  const ps = playerSide();
  const res = r.winner === -1 ? 'draw' : r.winner === ps ? 'win' : 'lose';
  const summary = r.winner === -1 ? r.reason : `${r.winner === SENTE ? (game.handicap !== 'none' ? '下手' : '先手') : (game.handicap !== 'none' ? '上手' : '後手')}の勝ち`;
  game.result = { winner: r.winner, reason: r.reason, kif: r.kif, res, summary };
  renderKifu();
  clearAutosave();
  audio.hyoshigi(res === 'win' ? 3 : 2);
  if (r.reason === '詰み') showBanner('詰み');
  setTimeout(() => showResult(), r.reason === '詰み' ? 1300 : 300);
  updateMenu();
}

function showResult() {
  const r = game.result;
  const big = r.res === 'win' ? '勝ち' : r.res === 'lose' ? '負け' : '引分';
  openDialog(`
    <p class="result-big ${r.res}">${big}</p>
    <p class="result-sub">${r.reason}　／　${game.moves.length}手</p>
    <p class="note" style="text-align:center">${r.res === 'win' ? 'お見事です。' : r.res === 'lose' ? 'もう一局いかがですか。' : ''}</p>
    <div class="actions" style="justify-content:center">
      <button class="btn" data-r="review">感想戦</button>
      <button class="btn" data-r="save">棋譜を保存</button>
      <button class="btn primary" data-r="new">新規対局</button>
      <button class="btn" data-r="title">タイトルへ</button>
    </div>`, {
    review: () => { closeDialog(); enterReview(); },
    save: () => { closeDialog(); openSaveLoad(); },
    new: () => { closeDialog(); openGameSetup(); },
    title: () => { closeDialog(); showTitle(); },
  });
}

function enterReview() {
  mode = 'review';
  stopClock();
  updateModeBanner();
  updateMenu();
  toast('感想戦：棋譜を戻して別の手を試せます');
}

function updateModeBanner() {
  const b = $('#modeBanner');
  if (!game) { b.hidden = true; return; }
  if (mode === 'review') {
    b.hidden = false;
    b.innerHTML = `<span>感想戦（両方の駒を動かせます）</span>${game.mainline ? '<button id="mbMain">本譜に戻る</button>' : ''}<button id="mbEnd">終了</button>`;
    const mb = $('#mbMain');
    if (mb) mb.onclick = () => { game.moves = game.mainline; game.mainline = null; renderKifu(); goto(game.moves.length); updateModeBanner(); };
    $('#mbEnd').onclick = () => { if (game.result) showResult(); else { mode = 'play'; game.mainline = null; startClock(); updateModeBanner(); maybeCPU(); } };
  } else if (mode === 'tsume') {
    const pr = PROBLEMS.find((x) => x.id === game.tsumeId);
    b.hidden = false;
    b.innerHTML = `<span>詰将棋　${pr.title}（${pr.n}手詰）</span><button id="mbRetry">やり直す</button><button id="mbList">問題一覧</button>`;
    $('#mbRetry').onclick = () => startTsume(pr.id);
    $('#mbList').onclick = () => openTsumeList();
  } else if (mode === 'play' && !atLatest()) {
    b.hidden = false;
    b.innerHTML = `<span>${view}手目を表示中</span><button id="mbLatest">最新に戻る</button>`;
    $('#mbLatest').onclick = () => goto(game.moves.length);
  } else b.hidden = true;
}

function updateMenu() {
  const q = (a) => document.querySelector(`#menu [data-act="${a}"]`);
  const playing = mode === 'play' && !game.result;
  q('undo').disabled = !(mode === 'play' && !game.result && game.moves.length > 0) && !(mode === 'tsume' && game.moves.length > 0);
  q('resign').disabled = !playing;
  q('hint').disabled = !(canMove() || (mode === 'review'));
  q('resume').disabled = !((mode === 'play' && !atLatest()) || (game.result && mode !== 'review'));
}

// ---- メニュー ----
document.querySelectorAll('#menu [data-act]').forEach((b) => b.addEventListener('click', () => {
  if (b.disabled) return;
  audio.tick();
  const act = b.dataset.act;
  ({ new: menuNew, save: openSaveLoad, undo: menuUndo, resume: menuResume, hint: menuHint, judge: menuJudge, resign: menuResign, settings: () => openSettings(false), exit: menuExit })[act]();
}));

function menuNew() {
  if (mode === 'play' && !game.result && game.moves.length) {
    confirmDialog('新規対局', '対局中です。新しい対局を始めますか？', 'はじめる', () => openGameSetup());
  } else openGameSetup();
}

function menuUndo() {
  if (busy) return;
  thinkGen++;
  $('#thinking').hidden = true;
  if (!atLatest()) { view = game.moves.length; }
  let n = 0;
  if (mode === 'tsume') {
    n = pos.side === SENTE ? 2 : 1;
  } else {
    // あなたの手番に戻るまで戻す
    const ms = game.moves.length;
    const ps = playerSide();
    const r = replay(ms);
    n = r.p.side === ps ? 2 : 1;
    if (ms - n < 0) n = ms;
    // 戻した結果が CPU の手番（後手で初手など）になる場合
    const rr = replay(ms - n);
    if (rr.p.side !== ps && ms - n > 0) n += 1;
  }
  n = Math.min(n, game.moves.length);
  if (!n) return;
  game.moves = game.moves.slice(0, game.moves.length - n);
  view = game.moves.length;
  busy = false;
  refresh(true);
  renderKifu();
  updateMenu();
  updateModeBanner();
  turnStart = performance.now();
  toast('待った：' + n + '手戻しました');
  autosave();
  maybeCPU();
}

function menuResume() {
  if (mode === 'play' && !atLatest()) {
    confirmDialog('再開', `${view}手目の局面から対局を指し直しますか？<br><span class="note">これより後の手は消えます。</span>`, 'この局面から再開', () => {
      game.moves = game.moves.slice(0, view);
      refresh(false);
      renderKifu();
      updateModeBanner();
      updateMenu();
      turnStart = performance.now();
      autosave();
      maybeCPU();
    }, '最新の局面に戻る', () => goto(game.moves.length));
  } else if (game.result) enterReview();
}

async function menuHint() {
  if (busy) return;
  toast('考えています…', 4000);
  const res = await ai.request({ type: 'think', sfen: pos.toSFEN(), level: 3, opts: { time: 1500, noise: 0, depth: 4 } });
  if (!res.move) return;
  const m = fromUSI(res.move);
  const extra = {};
  if (!isDrop(m)) extra[mFrom(m)] = 'hint2';
  extra[mTo(m)] = 'hint';
  clearSel();
  updateMarks(extra);
  toast('ヒント：' + moveToJP(pos, m, lastMoveTo()), 3500);
  if (isDrop(m)) scene.setSelected({ hand: true, type: dropType(m), side: pos.side });
  setTimeout(() => { if (!sel) { scene.setSelected(null); updateMarks(); } }, 3500);
}

async function menuJudge() {
  pauseClock();
  openDialog('<h2>形勢</h2><p>判断しています…</p>');
  const res = await ai.request({ type: 'judge', sfen: pos.toSFEN() });
  const ps = playerSide();
  let v = ps === SENTE ? res.score : -res.score;
  const mate = Math.abs(v) > 1e7;
  const pct = mate ? (v > 0 ? 100 : 0) : Math.round(100 / (1 + Math.exp(-v / 600)));
  const a = Math.abs(v);
  const who = v > 0 ? 'あなた' : '相手';
  const word = mate ? `${who}の勝ち筋（詰みがあります）` : a < 200 ? '互角' : a < 700 ? `${who}がやや有利` : a < 1800 ? `${who}が有利` : `${who}が優勢`;
  openDialog(`<h2>形勢</h2>
    <p style="font-size:1.3em;text-align:center">${word}</p>
    <div class="gauge"><div class="fill" style="width:${pct}%"></div><div class="mid"></div></div>
    <div class="gauge-l"><span>あなた ${pct}%</span><span>評価値 ${mate ? '詰み' : (v > 0 ? '+' : '') + Math.round(v)}</span><span>相手 ${100 - pct}%</span></div>
    <div class="actions"><button class="btn primary" data-r="ok">閉じる</button></div>`, { ok: closeDialog });
}

function menuResign() {
  confirmDialog('投了', '投了しますか？', '投了する', () => {
    finish({ winner: cpuSide(), reason: 'あなたが投了しました', kif: '投了' });
  });
}

function menuExit() {
  const btns = native
    ? { label: 'タイトルへ', fn: showTitle, label2: 'アプリを終了', fn2: () => native.quit() }
    : { label: 'タイトルへ', fn: showTitle };
  confirmDialog('終了', mode === 'play' && !game.result ? '対局は自動で保存されます。次回「続きから」で再開できます。' : 'タイトル画面に戻ります。', btns.label, btns.fn, btns.label2, btns.fn2);
}

// ---- ダイアログ ----
function openDialog(html, handlers = {}) {
  pauseClock();
  $('#dialog').innerHTML = html;
  $('#modal').hidden = false;
  $('#dialog').querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => { audio.tick(); handlers[b.dataset.r] && handlers[b.dataset.r](b); }));
}
function closeDialog() {
  $('#modal').hidden = true;
  $('#dialog').innerHTML = '';
  resumeClock();
}
function confirmDialog(title, msg, okLabel, ok, altLabel, alt) {
  openDialog(`<h2>${title}</h2><p>${msg}</p><div class="actions">
    <button class="btn" data-r="cancel">キャンセル</button>
    ${altLabel ? `<button class="btn" data-r="alt">${altLabel}</button>` : ''}
    <button class="btn primary" data-r="ok">${okLabel}</button></div>`, {
    cancel: closeDialog, ok: () => { closeDialog(); ok(); }, alt: () => { closeDialog(); alt && alt(); },
  });
}

let toastTimer = null;
function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
function showBanner(txt) {
  const b = $('#banner');
  b.textContent = txt;
  b.classList.remove('show');
  void b.offsetWidth;
  b.classList.add('show');
  if (txt === '王手') audio.hyoshigi(1);
}

// ---- 設定 ----
function seg(name, options, cur, disabled = false) {
  return `<span class="seg" data-seg="${name}">${options.map(([v, l]) => `<button type="button" data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}" ${disabled ? 'disabled' : ''}>${l}</button>`).join('')}</span>`;
}
function bindSegs(root, onChange) {
  root.querySelectorAll('.seg').forEach((s) => s.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    s.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    audio.tick();
    onChange(s.dataset.seg, b.dataset.v);
  })));
}

function gameSettingsHTML() {
  const handi = settings.handicap !== 'none';
  return `
    <div class="row"><label>手番</label>${seg('playerSide', [['sente', '先手 ☗'], ['gote', '後手 ☖']], settings.playerSide, handi)}</div>
    <div class="row"><label>駒落ち</label><select id="selHandicap">${HANDICAPS.map((h) => `<option value="${h.id}" ${h.id === settings.handicap ? 'selected' : ''}>${h.id === 'none' ? 'なし（平手）' : h.name}</option>`).join('')}</select></div>
    <p class="note" id="handiNote" ${handi ? '' : 'hidden'}>駒落ちでは CPU（上手）が駒を落とし、上手から指します。あなたは下手（先手側）です。</p>
    <div class="row"><label>持ち時間</label>${seg('timeMode', [['none', 'なし'], ['kire', '切れ負け'], ['byoyomi', '一手30秒']], settings.timeMode)}
      <select id="selKire" ${settings.timeMode === 'kire' ? '' : 'hidden'}>${[5, 10, 20, 30].map((m) => `<option value="${m}" ${m === settings.kireMin ? 'selected' : ''}>${m}分</option>`).join('')}</select></div>
    <div class="row"><label>CPUの強さ</label>${seg('level', LEVELS.map((l, i) => [i, l.name]), settings.level)}</div>`;
}
function soundSettingsHTML() {
  return `
    <div class="row"><label>BGM・環境音</label>${seg('bgmOn', [['true', 'オン'], ['false', 'オフ']], settings.bgmOn)}<input type="range" id="rngBgm" min="0" max="1" step="0.05" value="${settings.bgmVol}"></div>
    <div class="row"><label>効果音</label>${seg('seOn', [['true', 'オン'], ['false', 'オフ']], settings.seOn)}<input type="range" id="rngSe" min="0" max="1" step="0.05" value="${settings.seVol}"></div>`;
}
function bindSettings(root) {
  bindSegs(root, (k, v) => {
    if (k === 'bgmOn' || k === 'seOn') settings[k] = v === 'true';
    else if (k === 'level') settings.level = +v;
    else settings[k] = v;
    if (k === 'timeMode') { const s = root.querySelector('#selKire'); if (s) s.hidden = v !== 'kire'; }
    saveSettings();
    audio.setSettings(settings);
  });
  const sh = root.querySelector('#selHandicap');
  if (sh) sh.addEventListener('change', () => {
    settings.handicap = sh.value; saveSettings();
    const handi = sh.value !== 'none';
    root.querySelector('#handiNote').hidden = !handi;
    root.querySelectorAll('[data-seg="playerSide"] button').forEach((b) => { b.disabled = handi; });
  });
  const sk = root.querySelector('#selKire');
  if (sk) sk.addEventListener('change', () => { settings.kireMin = +sk.value; saveSettings(); });
  const rb = root.querySelector('#rngBgm');
  if (rb) rb.addEventListener('input', () => { settings.bgmVol = +rb.value; saveSettings(); audio.setSettings(settings); });
  const rs = root.querySelector('#rngSe');
  if (rs) {
    rs.addEventListener('input', () => { settings.seVol = +rs.value; saveSettings(); audio.setSettings(settings); });
    rs.addEventListener('change', () => audio.pachi());
  }
}

function openSettings(fromTitle) {
  const inGame = !fromTitle && mode === 'play' && !game.result;
  openDialog(`<h2>設定</h2>
    ${gameSettingsHTML()}
    ${inGame ? '<p class="note">対局の設定は次の対局から反映されます。</p>' : ''}
    <hr style="border:none;border-top:1px solid #3e3426;margin:12px 0">
    ${soundSettingsHTML()}
    <div class="actions"><button class="btn primary" data-r="ok">閉じる</button></div>`, { ok: closeDialog });
  bindSettings($('#dialog'));
}

function openGameSetup() {
  openDialog(`<h2>対局の設定</h2>
    ${gameSettingsHTML()}
    <div class="actions"><button class="btn" data-r="cancel">戻る</button><button class="btn primary" data-r="go">対局開始</button></div>`, {
    cancel: () => { closeDialog(); if (mode === 'title') $('#title').hidden = false; },
    go: () => {
      closeDialog();
      audio.ensure();
      audio.apply();
      startGame(newGameObject(settings));
      toast(game.playerSide === SENTE ? (game.handicap !== 'none' ? '上手（CPU）から指します。よろしくお願いします。' : 'あなたの先手です。よろしくお願いします。') : 'あなたは後手です。よろしくお願いします。', 2600);
    },
  });
  bindSettings($('#dialog'));
}

// ---- 自動保存 ----
function autosave() {
  if (!game || game.kind !== 'play' || game.result) return;
  LS.set('autosave', { game, savedAt: Date.now() });
}
function clearAutosave() { LS.del('autosave'); }
function hasAutosave() { const a = LS.get('autosave', null); return !!(a && a.game && !a.game.result); }
window.addEventListener('beforeunload', () => {
  if (game && mode === 'play' && !game.result) {
    // 指している途中の消費時間も保存
    autosave();
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) autosave(); });

function continueAutosave() {
  const a = LS.get('autosave', null);
  if (!a) return;
  audio.ensure(); audio.apply();
  startGame(a.game);
  toast('前回の続きから再開します');
}

// ---- 保存・読込 ----
function slotInfo(i) {
  const s = LS.get('slot' + i, null);
  if (!s) return '（空き）';
  const d = new Date(s.savedAt);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}　${s.game.moves.length}手　${s.game.result ? '終局' : '対局中'}`;
}
function openSaveLoad() {
  const canSave = game && mode !== 'title';
  openDialog(`<h2>保存・読込</h2>
    <div class="slots">${[1, 2, 3].map((i) => `<div class="slot"><b>記録${i}</b><span class="info">${slotInfo(i)}</span>
      <button class="btn" data-r="save${i}" ${canSave ? '' : 'disabled'}>保存</button><button class="btn" data-r="load${i}" ${LS.get('slot' + i, null) ? '' : 'disabled'}>読込</button></div>`).join('')}</div>
    <p class="note">棋譜ファイル（KIF形式）として書き出し・読み込みもできます。</p>
    <div class="actions" style="justify-content:space-between">
      <span><button class="btn" data-r="export" ${canSave ? '' : 'disabled'}>棋譜ファイルを書き出す</button>
      <button class="btn" data-r="import">棋譜ファイルを読み込む</button></span>
      <button class="btn primary" data-r="ok">閉じる</button></div>`, {
    ok: closeDialog,
    save1: () => saveSlot(1), save2: () => saveSlot(2), save3: () => saveSlot(3),
    load1: () => loadSlot(1), load2: () => loadSlot(2), load3: () => loadSlot(3),
    export: exportFile, import: importFile,
  });
}
function saveSlot(i) {
  LS.set('slot' + i, { game, savedAt: Date.now() });
  toast(`記録${i}に保存しました`);
  openSaveLoad();
}
function loadSlot(i) {
  const s = LS.get('slot' + i, null);
  if (!s) return;
  closeDialog();
  audio.ensure(); audio.apply();
  startGame(JSON.parse(JSON.stringify(s.game)));
  toast(`記録${i}を読み込みました`);
}

function kifText() {
  return exportKIF({
    ...game,
    meta: { kind: game.kind, playerSide: game.playerSide, level: game.level, timeMode: game.timeMode, kireMin: game.kireMin, used: game.used, tsumeId: game.tsumeId },
  });
}
async function exportFile() {
  const d = new Date();
  const name = `shogi3d_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}.kifu`;
  const text = kifText();
  if (native) {
    const ok = await native.saveFile(name, text);
    if (ok) toast('棋譜を書き出しました');
    return;
  }
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast('棋譜を書き出しました');
}
async function importFile() {
  let text = null;
  if (native) text = await native.openFile();
  else {
    text = await new Promise((resolve) => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.kif,.kifu,.txt';
      inp.onchange = async () => {
        const f = inp.files[0];
        if (!f) return resolve(null);
        const buf = await f.arrayBuffer();
        let t = new TextDecoder('utf-8').decode(buf);
        if (t.includes('\ufffd')) { try { t = new TextDecoder('shift_jis').decode(buf); } catch (e) { /* */ } }
        resolve(t);
      };
      inp.click();
    });
  }
  if (!text) return;
  try {
    const k = importKIF(text);
    const meta = k.meta || {};
    const g = {
      v: 1, kind: meta.kind === 'tsume' ? 'tsume' : 'play', startSFEN: k.startSFEN, handicap: k.handicap,
      playerSide: meta.playerSide ?? SENTE, level: meta.level ?? settings.level, timeMode: meta.timeMode || 'none', kireMin: meta.kireMin || 10,
      used: meta.used || [0, 0], moves: [], result: null, startDate: Date.now(), senteName: k.senteName, goteName: k.goteName, tsumeId: meta.tsumeId,
    };
    const p = Position.fromSFEN(k.startSFEN);
    let prev = -1;
    for (const mv of k.moves) {
      const m = fromUSI(mv.usi);
      g.moves.push({ usi: mv.usi, jp: moveToJP(p, m, prev), time: mv.time || 0 });
      p.doMove(m);
      prev = mTo(m);
    }
    closeDialog();
    if (k.result || !k.meta) {
      // 終局済み・他のソフトの棋譜は感想戦（検討）で開く
      g.result = k.result ? { winner: -1, reason: k.result, kif: k.result, res: 'draw', summary: k.result } : { winner: -1, reason: '棋譜を読み込みました', kif: '', res: 'draw', summary: '' };
      startGame(g);
      enterReview();
      goto(0);
    } else {
      startGame(g);
    }
    toast('棋譜を読み込みました（' + g.moves.length + '手）');
  } catch (e) {
    toast('読み込みに失敗しました：' + e.message, 4000);
  }
}

// ---- 詰将棋 ----
function openTsumeList() {
  const solved = LS.get('tsumeSolved', {});
  openDialog(`<h2>詰将棋</h2><p class="note">あなたが攻方（先手）です。王手の連続で玉を詰ませてください。玉方は残りの駒をすべて持っています。</p>
    <div class="problems">${PROBLEMS.map((p) => `<button class="btn" data-r="p${p.id}">${p.title}${solved[p.id] ? '<span class="done">✔</span>' : ''}</button>`).join('')}</div>
    <div class="actions"><button class="btn" data-r="close">閉じる</button></div>`,
  Object.fromEntries([['close', () => { closeDialog(); if (mode === 'title') $('#title').hidden = false; }], ...PROBLEMS.map((p) => ['p' + p.id, () => { closeDialog(); startTsume(p.id); }])]));
}
function startTsume(id) {
  const pr = PROBLEMS.find((p) => p.id === id);
  audio.ensure(); audio.apply();
  startGame({
    v: 1, kind: 'tsume', tsumeId: id, startSFEN: pr.sfen, handicap: 'none', playerSide: SENTE, level: 0, timeMode: 'none', kireMin: 10,
    used: [0, 0], moves: [], result: null, startDate: Date.now(), senteName: 'あなた（攻方）', goteName: '玉方',
  });
  toast(`${pr.title}：${pr.n}手で詰ませてください`);
}
async function tsumeAfter(m, byHuman) {
  const pr = PROBLEMS.find((p) => p.id === game.tsumeId);
  if (byHuman) {
    if (!pos.inCheck()) {
      toast('王手ではありません。詰将棋は王手の連続で詰ませます', 2600);
      busy = true;
      await new Promise((r) => setTimeout(r, 900));
      busy = false;
      game.moves.pop();
      view = game.moves.length;
      refresh(true);
      renderKifu();
      return;
    }
    if (!pos.legalMoves().length) {
      const n = game.moves.length;
      game.result = { winner: SENTE, reason: '詰み', kif: '詰み', res: 'win', summary: '' };
      renderKifu();
      const solved = LS.get('tsumeSolved', {});
      solved[pr.id] = true;
      LS.set('tsumeSolved', solved);
      showBanner('詰み');
      audio.hyoshigi(3);
      const next = PROBLEMS.find((p) => p.id === pr.id + 1);
      setTimeout(() => openDialog(`<p class="result-big win">正解</p><p class="result-sub">${pr.title}　${n}手で詰みました${n > pr.n ? `（最短は${pr.n}手）` : ''}</p>
        <div class="actions" style="justify-content:center"><button class="btn" data-r="retry">もう一度</button><button class="btn" data-r="list">問題一覧</button>${next ? '<button class="btn primary" data-r="next">次の問題</button>' : ''}</div>`, {
        retry: () => { closeDialog(); startTsume(pr.id); }, list: () => { closeDialog(); openTsumeList(); }, next: () => { closeDialog(); startTsume(next.id); },
      }), 1200);
      return;
    }
    // 玉方の応手
    busy = true;
    $('#thinking').hidden = false;
    await new Promise((r) => setTimeout(r, 450));
    const d = bestDefense(pos.clone(), 7);
    $('#thinking').hidden = true;
    busy = false;
    if (d && d.move) await playMove(d.move, false);
    if (game.moves.length >= pr.n * 2 + 5 && !game.result) toast('手数が長くなっています。「やり直す」で最初からどうぞ', 3000);
  }
}

// ---- タイトル画面のボタン ----
$('#btnStart').addEventListener('click', () => {
  audio.ensure(); audio.apply(); audio.tick();
  if (hasAutosave()) {
    openDialog(`<h2>続きから？</h2><p>前回の対局が保存されています。</p><div class="actions">
      <button class="btn" data-r="new">新しく始める</button><button class="btn primary" data-r="cont">続きから再開</button></div>`, {
      new: () => { clearAutosave(); openGameSetup(); },
      cont: () => { closeDialog(); continueAutosave(); },
    });
  } else openGameSetup();
});
$('#btnContinue').addEventListener('click', () => { audio.ensure(); continueAutosave(); });
$('#btnSettings').addEventListener('click', () => { audio.ensure(); audio.apply(); openSettings(true); });
$('#btnTsume').addEventListener('click', () => { audio.ensure(); audio.apply(); openTsumeList(); });
$('#btnQuit').addEventListener('click', () => native && native.quit());
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal' && !$('#dialog').querySelector('.result-big')) closeDialog(); });

// Electron 版ではダウンロードボタンを出さない
if (native) {
  $('#btnDownload').hidden = true;
  $('#btnQuit').hidden = false;
}
if (window.innerHeight < 520) $('#kifu').classList.add('closed');

// ---- 起動 ----
(async () => {
  await scene.init();
  showTitle();
  $('#loading').classList.add('done');
  setTimeout(() => $('#loading').remove(), 800);
  // テスト・デバッグ用のフック
  window.__shogi = { audio, get busy() { return busy; }, get mode() { return mode; }, canMove, get view() { return view; }, scene, get game() { return game; }, get pos() { return pos; }, playMove: (u) => playMove(fromUSI(u), true), startGame, newGameObject, settings, goto, startTsume, openTsumeList, menuJudge };
})();

export { mkMove, OU, PROMOTABLE, deadSquare, unpromote, PIECE_NAME, sideName, mateLength };

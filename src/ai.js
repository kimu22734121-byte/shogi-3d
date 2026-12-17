// CPU 思考ルーチン：αβ探索 + 静止探索 + 置換表
import {
  Position, SENTE, FU, KY, KE, GI, KI, KA, HI, OU, VALUE,
  mFrom, mTo, mProm, isDrop, dropType, unpromote, toUSI, fromUSI,
} from './shogi.js';

const HAND_VALUE = [0, 105, 330, 420, 520, 580, 900, 1050, 0];
const INF = 1e9, MATE = 1e8;

export const LEVELS = [
  { name: '入門', depth: 1, noise: 320, time: 300, quiesce: false, blunder: 0.25 },
  { name: '初級', depth: 2, noise: 90, time: 800, quiesce: true, blunder: 0 },
  { name: '中級', depth: 3, noise: 25, time: 1500, quiesce: true, blunder: 0 },
  { name: '上級', depth: 5, noise: 0, time: 3000, quiesce: true, blunder: 0 },
  { name: '達人', depth: 9, noise: 0, time: 6000, quiesce: true, blunder: 0 },
];

// 手番側から見た評価値
export function evaluate(pos) {
  const b = pos.board;
  let s = 0;
  const kS = pos.king[0], kG = pos.king[1];
  const krS = (kS / 9) | 0, kcS = kS % 9, krG = (kG / 9) | 0, kcG = kG % 9;
  for (let i = 0; i < 81; i++) {
    const p = b[i];
    if (!p) continue;
    const t = p > 0 ? p : -p;
    const r = (i / 9) | 0, c = i % 9;
    let v = VALUE[t];
    if (t === OU) v = 0;
    // 自玉の近くの金銀は守りとして加点、敵玉の近くの駒は攻めとして加点
    if (p > 0) {
      const dOwn = Math.max(Math.abs(r - krS), Math.abs(c - kcS));
      const dEnemy = Math.max(Math.abs(r - krG), Math.abs(c - kcG));
      if ((t === KI || t === GI) && dOwn <= 2) v += 40;
      if (t !== OU && dEnemy <= 2) v += 30;
      if (t === FU || t === GI || t === KE) v += (6 - r) * 4;
      s += v;
    } else {
      const dOwn = Math.max(Math.abs(r - krG), Math.abs(c - kcG));
      const dEnemy = Math.max(Math.abs(r - krS), Math.abs(c - kcS));
      if ((t === KI || t === GI) && dOwn <= 2) v += 40;
      if (t !== OU && dEnemy <= 2) v += 30;
      if (t === FU || t === GI || t === KE) v += (r - 2) * 4;
      s -= v;
    }
  }
  const hs = pos.hands[0], hg = pos.hands[1];
  for (let t = 1; t < 8; t++) s += (hs[t] - hg[t]) * HAND_VALUE[t];
  // 玉の居場所：中央・前に出すぎると減点
  s -= Math.max(0, 6 - krS) * 12 - Math.max(0, krG - 2) * 12;
  return pos.side === SENTE ? s : -s;
}

class Abort extends Error {}

export class Searcher {
  constructor() {
    this.tt = new Map();
    this.killers = [];
    this.nodes = 0;
  }

  orderMoves(pos, moves, ttMove, ply) {
    const b = pos.board;
    const k = this.killers[ply] || [];
    const scored = moves.map((m) => {
      let sc = 0;
      if (m === ttMove) sc = 1e7;
      else if (!isDrop(m)) {
        const cap = b[mTo(m)];
        if (cap) sc = 1e5 + VALUE[Math.abs(cap)] * 10 - VALUE[Math.abs(b[mFrom(m)])] / 10;
        if (mProm(m)) sc += 5e4;
        if (m === k[0] || m === k[1]) sc += 3e4;
      } else if (m === k[0] || m === k[1]) sc += 3e4;
      return [sc, m];
    });
    scored.sort((a, b2) => b2[0] - a[0]);
    return scored.map((x) => x[1]);
  }

  tick() {
    if ((++this.nodes & 1023) === 0 && Date.now() > this.deadline) throw new Abort();
  }

  quiesce(pos, alpha, beta, qd) {
    this.tick();
    const stand = evaluate(pos);
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (qd > 6) return stand;
    const side = pos.side;
    const ms = this.orderMoves(pos, pos.pseudoMoves([], true), 0, 0);
    for (const m of ms) {
      if (!pos.board[mTo(m)] && !mProm(m)) continue;
      pos.doMove(m);
      if (pos.inCheck(side)) { pos.undoMove(m); continue; }
      const v = -this.quiesce(pos, -beta, -alpha, qd + 1);
      pos.undoMove(m);
      if (v >= beta) return v;
      if (v > alpha) alpha = v;
    }
    return alpha;
  }

  search(pos, depth, alpha, beta, ply) {
    this.tick();
    if (depth <= 0) return this.quiesceOn ? this.quiesce(pos, alpha, beta, 0) : evaluate(pos);
    const key = pos.key();
    const e = this.tt.get(key);
    let ttMove = 0;
    if (e) {
      ttMove = e.move;
      if (e.depth >= depth && ply > 0) {
        if (e.flag === 0) return e.score;
        if (e.flag === 1 && e.score >= beta) return e.score;
        if (e.flag === 2 && e.score <= alpha) return e.score;
      }
    }
    const side = pos.side;
    const inCheck = pos.inCheck(side);
    const ms = this.orderMoves(pos, pos.pseudoMoves([]), ttMove, ply);
    let best = -INF, bestMove = 0, legalCount = 0;
    const a0 = alpha;
    for (const m of ms) {
      pos.doMove(m);
      if (pos.inCheck(side)) { pos.undoMove(m); continue; }
      if (isDrop(m) && dropType(m) === FU && pos.inCheck(pos.side)) {
        // 打ち歩詰めの確認
        const mate = !pos.hasLegalMove();
        if (mate) { pos.undoMove(m); continue; }
      }
      legalCount++;
      const ext = inCheck && ply < 12 ? 1 : 0;
      const v = -this.search(pos, depth - 1 + ext, -beta, -alpha, ply + 1);
      pos.undoMove(m);
      if (v > best) { best = v; bestMove = m; }
      if (v > alpha) alpha = v;
      if (alpha >= beta) {
        if (!pos.board[mTo(m)]) {
          const k = this.killers[ply] || (this.killers[ply] = [0, 0]);
          if (k[0] !== m) { k[1] = k[0]; k[0] = m; }
        }
        break;
      }
    }
    if (!legalCount) return -MATE + ply; // 詰み（打つ手なしも負け）
    if (this.tt.size > 400000) this.tt.clear();
    this.tt.set(key, { depth, score: best, flag: best <= a0 ? 2 : best >= beta ? 1 : 0, move: bestMove });
    return best;
  }

  // ルート：各手の評価値を返す
  rootScores(pos, depth, legal) {
    const res = [];
    let alpha = -INF;
    const ordered = this.orderMoves(pos, legal, this.bestRoot || 0, 0);
    for (const m of ordered) {
      pos.doMove(m);
      const v = -this.search(pos, depth - 1, -INF, this.noise ? INF : -alpha, 1);
      pos.undoMove(m);
      res.push({ m, v });
      if (v > alpha) alpha = v;
    }
    return res;
  }

  think(pos, levelIdx, opts = {}) {
    const L = { ...LEVELS[levelIdx], ...opts };
    const legal = pos.legalMoves();
    if (!legal.length) return { move: null, score: -MATE };
    if (legal.length === 1) return { move: legal[0], score: 0 };
    this.deadline = Date.now() + L.time;
    this.quiesceOn = L.quiesce;
    this.noise = L.noise;
    this.nodes = 0;
    this.bestRoot = 0;
    let best = null;
    // 入門：ときどき適当な手を指す
    if (L.blunder && Math.random() < L.blunder) {
      const caps = legal.filter((m) => !isDrop(m) && pos.board[mTo(m)]);
      const pool = caps.length && Math.random() < 0.6 ? caps : legal;
      const m = pool[(Math.random() * pool.length) | 0];
      return { move: m, score: 0 };
    }
    for (let d = 1; d <= L.depth; d++) {
      try {
        const scores = this.rootScores(pos.clone(), d, legal);
        for (const s of scores) s.n = s.v + (L.noise ? (Math.random() * 2 - 1) * L.noise : 0);
        scores.sort((a, b) => b.n - a.n);
        best = scores[0];
        this.bestRoot = best.m;
        if (Math.abs(best.v) > MATE / 2) break;
      } catch (e) {
        if (!(e instanceof Abort)) throw e;
        break;
      }
    }
    if (!best) best = { m: legal[0], v: 0 };
    return { move: best.m, score: best.v, nodes: this.nodes };
  }
}

// 形勢判断：先手から見た評価値
export function judge(pos) {
  const s = new Searcher();
  const r = s.think(pos.clone(), 2, { noise: 0, time: 1200, depth: 3 });
  let v = r.score;
  if (pos.side !== SENTE) v = -v;
  return v;
}

// メッセージ処理（Worker でもメインスレッドでも使える）
const searcher = new Searcher();
export function handleRequest(req) {
  const pos = Position.fromSFEN(req.sfen);
  if (req.type === 'judge') return { id: req.id, score: judge(pos) };
  const r = searcher.think(pos, req.level, req.opts || {});
  return { id: req.id, move: r.move ? toUSI(r.move) : null, score: r.score };
}

export { fromUSI };

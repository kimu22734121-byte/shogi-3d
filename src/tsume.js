// 詰将棋：問題集と詰み探索
import { Position, SENTE, GOTE, mTo, isDrop, dropType, toUSI, fromUSI, unpromote } from './shogi.js';

// 攻方（先手）が王手を続けて n 手以内に詰むか
function attack(pos, n, tt) {
  const key = pos.key() + ':' + n;
  if (tt.has(key)) return tt.get(key);
  let res = false;
  for (const m of pos.legalMoves()) {
    pos.doMove(m);
    if (pos.inCheck()) {
      if (defend(pos, n - 1, tt)) { pos.undoMove(m); res = true; break; }
    }
    pos.undoMove(m);
  }
  tt.set(key, res);
  return res;
}
function defend(pos, n, tt) {
  const ms = pos.legalMoves();
  if (!ms.length) return true;
  if (n <= 0) return false;
  for (const m of ms) {
    pos.doMove(m);
    const ok = attack(pos, n - 1, tt);
    pos.undoMove(m);
    if (!ok) return false;
  }
  return true;
}

// 詰みまでの最短手数（見つからなければ 0）
export function mateLength(pos, maxN = 7) {
  for (let n = 1; n <= maxN; n += 2) if (attack(pos.clone(), n, new Map())) return n;
  return 0;
}

// 初手で詰む手（maxN 手以内）
export function mateMoves(pos, n) {
  const p = pos.clone();
  const res = [];
  for (const m of p.legalMoves()) {
    p.doMove(m);
    if (p.inCheck() && defend(p, n - 1, new Map())) res.push(m);
    p.undoMove(m);
  }
  return res;
}

// 玉方の応手：最も長く逃れる手を選ぶ（同じなら駒を取る手・玉が動く手を優先、無駄合いはなるべく避ける）
export function bestDefense(pos, maxN = 9) {
  const ms = pos.legalMoves();
  if (!ms.length) return null;
  let best = null, bestLen = -1, bestScore = -1e9;
  for (const m of ms) {
    const p = pos.clone();
    p.doMove(m);
    let len = 99;
    for (let n = 1; n <= maxN; n += 2) if (attack(p.clone(), n, new Map())) { len = n; break; }
    let score = len * 100;
    if (!isDrop(m) && pos.board[mTo(m)]) score += 20;
    if (isDrop(m)) score -= 30;
    if (score > bestScore) { bestScore = score; best = m; bestLen = len; }
  }
  return { move: best, len: bestLen };
}

// 問題（先手が攻方。玉方の持駒は残り全部）
const RAW = [
  { title: '1手詰 第1問', n: 1, sfen: '5k3/3R5/9/4B4/9/9/9/9/9 b BS' },
  { title: '1手詰 第2問', n: 1, sfen: '4S1k2/9/7B1/9/9/9/9/9/9 b GS' },
  { title: '1手詰 第3問', n: 1, sfen: '6B1k/8l/9/9/9/9/9/9/9 b G' },
  { title: '3手詰 第1問', n: 3, sfen: '9/8k/9/9/7L1/9/9/9/9 b BS' },
  { title: '3手詰 第2問', n: 3, sfen: '9/7k1/6R2/8s/9/9/9/9/9 b RG' },
  { title: '3手詰 第3問', n: 3, sfen: '9/8k/7n1/7sN/6N2/9/9/9/9 b RN' },
  { title: '3手詰 第4問', n: 3, sfen: '6k2/9/4P2+R1/9/9/9/9/9/9 b RL' },
  { title: '3手詰 第5問', n: 3, sfen: '9/7k1/9/6G2/9/9/9/9/9 b GS' },
  { title: '5手詰 第1問', n: 5, sfen: '6ks1/9/5+Rg2/9/9/9/9/9/9 b N' },
  { title: '5手詰 第2問', n: 5, sfen: '8k/9/8P/9/9/9/9/9/9 b RB' },
  { title: '5手詰 第3問', n: 5, sfen: '6pk1/6l2/8R/9/9/9/9/9/9 b 2B' },
];

function fillDefenderHand(sfen) {
  const pos = Position.fromSFEN(sfen + ' 1');
  const total = [0, 18, 4, 4, 4, 4, 2, 2];
  for (let i = 0; i < 81; i++) {
    const p = pos.board[i];
    if (!p) continue;
    const t = unpromote(Math.abs(p));
    if (t < 8) total[t]--;
  }
  for (let t = 1; t < 8; t++) total[t] -= pos.hands[0][t];
  for (let t = 1; t < 8; t++) pos.hands[1][t] = Math.max(0, total[t]);
  pos.side = SENTE;
  pos.rehash();
  return pos.toSFEN(1);
}

export const PROBLEMS = RAW.map((p, i) => ({ ...p, id: i + 1, sfen: fillDefenderHand(p.sfen) }));

export { toUSI, fromUSI, GOTE };

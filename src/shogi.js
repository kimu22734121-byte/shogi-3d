// 将棋のルールエンジン（盤面表現・合法手生成・反則判定・SFEN）
// 盤面: Int8Array(81)  idx = r*9 + c   r=0..8 が一段目..九段目, c=0..8 が 9筋..1筋
// 駒: 正 = 先手, 負 = 後手
export const FU = 1, KY = 2, KE = 3, GI = 4, KI = 5, KA = 6, HI = 7, OU = 8;
export const TO = 9, NY = 10, NK = 11, NG = 12, UM = 14, RY = 15;
export const SENTE = 0, GOTE = 1;

export const PROMOTABLE = [false, true, true, true, true, false, true, true, false];
export const promote = (t) => t | 8;
export const unpromote = (t) => (t > 8 ? t & 7 : t);
export const isPromoted = (t) => t > 8;

export const fileOf = (idx) => 9 - (idx % 9);
export const rankOf = (idx) => ((idx / 9) | 0) + 1;
export const sqOf = (file, rank) => (rank - 1) * 9 + (9 - file);

const GOLD = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, 0]];
const KING8 = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];
// 先手から見た移動（dr<0 が前）
export const STEPS = [];
export const SLIDES = [];
STEPS[FU] = [[-1, 0]]; SLIDES[FU] = [];
STEPS[KY] = []; SLIDES[KY] = [[-1, 0]];
STEPS[KE] = [[-2, -1], [-2, 1]]; SLIDES[KE] = [];
STEPS[GI] = [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 1]]; SLIDES[GI] = [];
STEPS[KI] = GOLD; SLIDES[KI] = [];
STEPS[KA] = []; SLIDES[KA] = DIAG;
STEPS[HI] = []; SLIDES[HI] = ORTH;
STEPS[OU] = KING8; SLIDES[OU] = [];
for (const t of [TO, NY, NK, NG]) { STEPS[t] = GOLD; SLIDES[t] = []; }
STEPS[UM] = ORTH; SLIDES[UM] = DIAG;
STEPS[RY] = DIAG; SLIDES[RY] = ORTH;

// 駒の価値（評価関数でも使用）
export const VALUE = [0, 90, 315, 405, 495, 540, 855, 990, 15000, 540, 540, 540, 540, 0, 945, 1395];

// ---- 手の表現 (整数) ----
// from: 0..80 盤上, 81+type 打ち ; to: 0..80 ; promote: bit 14
export const mkMove = (from, to, prom) => from | (to << 7) | (prom ? 1 << 14 : 0);
export const mFrom = (m) => m & 127;
export const mTo = (m) => (m >> 7) & 127;
export const mProm = (m) => (m >> 14) & 1;
export const isDrop = (m) => (m & 127) >= 81;
export const dropType = (m) => (m & 127) - 81;

// ---- Zobrist ----
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s;
  };
}
const R = rng(0x9e3779b9);
const ZB = []; // [pieceCode+16][sq]
for (let p = 0; p < 32; p++) {
  ZB.push(new Uint32Array(81 * 2));
  for (let i = 0; i < 162; i++) ZB[p][i] = R();
}
const ZH = []; // [side][type][count] simple: xor per count
for (let s = 0; s < 2; s++) {
  ZH.push([]);
  for (let t = 0; t < 8; t++) {
    const a = new Uint32Array(40);
    for (let i = 0; i < 40; i++) a[i] = R();
    ZH[s].push(a);
  }
}
const ZSIDE1 = R(), ZSIDE2 = R();

const inZone = (side, r) => (side === SENTE ? r <= 2 : r >= 6);
// 行き所のない駒になる段か
export function deadSquare(side, type, r) {
  const rr = side === SENTE ? r : 8 - r; // 先手基準の段(0=一段目)
  if (type === FU || type === KY) return rr === 0;
  if (type === KE) return rr <= 1;
  return false;
}

export class Position {
  constructor() {
    this.board = new Int8Array(81);
    this.hands = [new Int8Array(8), new Int8Array(8)];
    this.side = SENTE;
    this.king = [-1, -1];
    this.h1 = 0; this.h2 = 0;
    this.stack = [];
  }

  clone() {
    const p = new Position();
    p.board.set(this.board);
    p.hands[0].set(this.hands[0]);
    p.hands[1].set(this.hands[1]);
    p.side = this.side;
    p.king = this.king.slice();
    p.h1 = this.h1; p.h2 = this.h2;
    return p;
  }

  rehash() {
    let h1 = 0, h2 = 0;
    for (let i = 0; i < 81; i++) {
      const p = this.board[i];
      if (p) { h1 ^= ZB[p + 16][i]; h2 ^= ZB[p + 16][i + 81]; }
      if (p === OU) this.king[0] = i;
      if (p === -OU) this.king[1] = i;
    }
    for (let s = 0; s < 2; s++)
      for (let t = 1; t < 8; t++) {
        const n = this.hands[s][t];
        h1 ^= ZH[s][t][n]; h2 ^= ZH[s][t][n + 20];
      }
    if (this.side) { h1 ^= ZSIDE1; h2 ^= ZSIDE2; }
    this.h1 = h1 >>> 0; this.h2 = h2 >>> 0;
  }

  key() { return this.h1 * 4294967296 + this.h2; }

  // ---- 利きの判定 ----
  // side の駒が sq に利いているか
  attacked(sq, side) {
    const b = this.board;
    const sign = side === SENTE ? 1 : -1;
    const r0 = (sq / 9) | 0, c0 = sq % 9;
    // 近接8方向 + 桂馬
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const r = r0 + dr, c = c0 + dc;
        if (r < 0 || r > 8 || c < 0 || c > 8) continue;
        const p = b[r * 9 + c] * sign;
        if (p <= 0) continue;
        // 攻め駒から見た移動ベクトル = (-dr,-dc)  先手基準に変換
        const mr = -dr * sign, mc = -dc * sign;
        const st = STEPS[p];
        for (let k = 0; k < st.length; k++) if (st[k][0] === mr && st[k][1] === mc) return true;
        const sl = SLIDES[p];
        for (let k = 0; k < sl.length; k++) if (sl[k][0] === mr && sl[k][1] === mc) return true;
      }
    // 桂馬
    const kr = r0 + 2 * sign;
    if (kr >= 0 && kr <= 8) {
      if (c0 - 1 >= 0 && b[kr * 9 + c0 - 1] * sign === KE) return true;
      if (c0 + 1 <= 8 && b[kr * 9 + c0 + 1] * sign === KE) return true;
    }
    // 飛び駒（距離2以上）
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        let r = r0 + dr, c = c0 + dc;
        if (r < 0 || r > 8 || c < 0 || c > 8) continue;
        if (b[r * 9 + c]) continue; // 隣は上で調べた
        r += dr; c += dc;
        while (r >= 0 && r <= 8 && c >= 0 && c <= 8) {
          const q = b[r * 9 + c];
          if (q) {
            const p = q * sign;
            if (p > 0) {
              const mr = -dr * sign, mc = -dc * sign;
              const sl = SLIDES[p];
              for (let k = 0; k < sl.length; k++) if (sl[k][0] === mr && sl[k][1] === mc) return true;
            }
            break;
          }
          r += dr; c += dc;
        }
      }
    return false;
  }

  inCheck(side = this.side) {
    const k = this.king[side];
    return k >= 0 && this.attacked(k, side ^ 1);
  }

  // ---- 指し手の実行 / 取り消し ----
  doMove(m) {
    const b = this.board, side = this.side, sign = side === SENTE ? 1 : -1;
    const to = mTo(m);
    let cap = 0;
    let h1 = this.h1, h2 = this.h2;
    if (isDrop(m)) {
      const t = dropType(m);
      const hand = this.hands[side];
      h1 ^= ZH[side][t][hand[t]]; h2 ^= ZH[side][t][hand[t] + 20];
      hand[t]--;
      h1 ^= ZH[side][t][hand[t]]; h2 ^= ZH[side][t][hand[t] + 20];
      b[to] = t * sign;
      h1 ^= ZB[t * sign + 16][to]; h2 ^= ZB[t * sign + 16][to + 81];
    } else {
      const from = mFrom(m);
      const p = b[from];
      cap = b[to];
      h1 ^= ZB[p + 16][from]; h2 ^= ZB[p + 16][from + 81];
      if (cap) {
        h1 ^= ZB[cap + 16][to]; h2 ^= ZB[cap + 16][to + 81];
        const ct = unpromote(Math.abs(cap));
        const hand = this.hands[side];
        h1 ^= ZH[side][ct][hand[ct]]; h2 ^= ZH[side][ct][hand[ct] + 20];
        hand[ct]++;
        h1 ^= ZH[side][ct][hand[ct]]; h2 ^= ZH[side][ct][hand[ct] + 20];
      }
      const np = mProm(m) ? promote(p * sign) * sign : p;
      b[from] = 0;
      b[to] = np;
      h1 ^= ZB[np + 16][to]; h2 ^= ZB[np + 16][to + 81];
      if (p * sign === OU) this.king[side] = to;
    }
    this.stack.push(cap);
    this.side ^= 1;
    h1 ^= ZSIDE1; h2 ^= ZSIDE2;
    this.h1 = h1 >>> 0; this.h2 = h2 >>> 0;
  }

  undoMove(m) {
    const cap = this.stack.pop();
    this.side ^= 1;
    const b = this.board, side = this.side, sign = side === SENTE ? 1 : -1;
    const to = mTo(m);
    let h1 = this.h1 ^ ZSIDE1, h2 = this.h2 ^ ZSIDE2;
    if (isDrop(m)) {
      const t = dropType(m);
      const hand = this.hands[side];
      h1 ^= ZB[t * sign + 16][to]; h2 ^= ZB[t * sign + 16][to + 81];
      b[to] = 0;
      h1 ^= ZH[side][t][hand[t]]; h2 ^= ZH[side][t][hand[t] + 20];
      hand[t]++;
      h1 ^= ZH[side][t][hand[t]]; h2 ^= ZH[side][t][hand[t] + 20];
    } else {
      const from = mFrom(m);
      const np = b[to];
      const p = mProm(m) ? unpromote(np * sign) * sign : np;
      h1 ^= ZB[np + 16][to]; h2 ^= ZB[np + 16][to + 81];
      b[to] = cap;
      b[from] = p;
      h1 ^= ZB[p + 16][from]; h2 ^= ZB[p + 16][from + 81];
      if (cap) {
        h1 ^= ZB[cap + 16][to]; h2 ^= ZB[cap + 16][to + 81];
        const ct = unpromote(Math.abs(cap));
        const hand = this.hands[side];
        h1 ^= ZH[side][ct][hand[ct]]; h2 ^= ZH[side][ct][hand[ct] + 20];
        hand[ct]--;
        h1 ^= ZH[side][ct][hand[ct]]; h2 ^= ZH[side][ct][hand[ct] + 20];
      }
      if (p * sign === OU) this.king[side] = from;
    }
    this.h1 = h1 >>> 0; this.h2 = h2 >>> 0;
  }

  // ---- 疑似合法手（王手放置・打ち歩詰め未チェック、二歩・行き所なしはチェック済み）----
  pseudoMoves(out = [], capturesOnly = false) {
    const b = this.board, side = this.side, sign = side === SENTE ? 1 : -1;
    for (let from = 0; from < 81; from++) {
      const p = b[from] * sign;
      if (p <= 0) continue;
      const r0 = (from / 9) | 0, c0 = from % 9;
      const canProm = PROMOTABLE[p];
      const add = (to, r) => {
        const cap = b[to];
        if (capturesOnly && !cap) {
          // 成りは静止探索でも扱う
          if (!(canProm && (inZone(side, r0) || inZone(side, r)))) return;
        }
        if (canProm && (inZone(side, r0) || inZone(side, r))) {
          out.push(mkMove(from, to, 1));
          if (!deadSquare(side, p, r) && !(capturesOnly && !cap)) out.push(mkMove(from, to, 0));
        } else out.push(mkMove(from, to, 0));
      };
      const st = STEPS[p];
      for (let k = 0; k < st.length; k++) {
        const r = r0 + st[k][0] * sign, c = c0 + st[k][1] * sign;
        if (r < 0 || r > 8 || c < 0 || c > 8) continue;
        const to = r * 9 + c;
        if (b[to] * sign > 0) continue;
        add(to, r);
      }
      const sl = SLIDES[p];
      for (let k = 0; k < sl.length; k++) {
        const dr = sl[k][0] * sign, dc = sl[k][1] * sign;
        let r = r0 + dr, c = c0 + dc;
        while (r >= 0 && r <= 8 && c >= 0 && c <= 8) {
          const to = r * 9 + c;
          const q = b[to] * sign;
          if (q > 0) break;
          add(to, r);
          if (q < 0) break;
          r += dr; c += dc;
        }
      }
    }
    if (capturesOnly) return out;
    const hand = this.hands[side];
    let pawnFiles = 0;
    if (hand[FU]) {
      for (let i = 0; i < 81; i++) if (b[i] * sign === FU) pawnFiles |= 1 << (i % 9);
    }
    for (let t = 1; t < 8; t++) {
      if (!hand[t]) continue;
      for (let to = 0; to < 81; to++) {
        if (b[to]) continue;
        const r = (to / 9) | 0;
        if (deadSquare(side, t, r)) continue;
        if (t === FU && pawnFiles & (1 << (to % 9))) continue; // 二歩
        out.push(mkMove(81 + t, to, 0));
      }
    }
    return out;
  }

  // 打ち歩詰めか（m は既に doMove 済みの状態で呼ぶ）
  _isUchifuzumeAfter(m) {
    if (!isDrop(m) || dropType(m) !== FU) return false;
    const opp = this.side; // 打たれた側
    const k = this.king[opp];
    if (!this.attacked(k, opp ^ 1)) return false;
    return !this.hasLegalMove();
  }

  legal(m) {
    const side = this.side;
    this.doMove(m);
    let ok = !this.inCheck(side);
    if (ok && isDrop(m) && dropType(m) === FU) ok = !this._isUchifuzumeAfter(m);
    this.undoMove(m);
    return ok;
  }

  legalMoves() {
    const ps = this.pseudoMoves([]);
    const res = [];
    for (const m of ps) if (this.legal(m)) res.push(m);
    return res;
  }

  hasLegalMove() {
    const ps = this.pseudoMoves([]);
    const side = this.side;
    for (const m of ps) {
      this.doMove(m);
      const ok = !this.inCheck(side);
      this.undoMove(m);
      if (ok) {
        if (isDrop(m) && dropType(m) === FU) { if (this.legal(m)) return true; } else return true;
      }
    }
    return false;
  }

  // ---- SFEN ----
  toSFEN(moveNum = 1) {
    const ch = { 1: 'p', 2: 'l', 3: 'n', 4: 's', 5: 'g', 6: 'b', 7: 'r', 8: 'k' };
    let s = '';
    for (let r = 0; r < 9; r++) {
      let empty = 0;
      for (let c = 0; c < 9; c++) {
        const p = this.board[r * 9 + c];
        if (!p) { empty++; continue; }
        if (empty) { s += empty; empty = 0; }
        const t = Math.abs(p);
        let x = (t > 8 ? '+' : '') + ch[unpromote(t)];
        if (p > 0) x = x.toUpperCase();
        s += x;
      }
      if (empty) s += empty;
      if (r < 8) s += '/';
    }
    s += this.side === SENTE ? ' b ' : ' w ';
    let h = '';
    const order = [HI, KA, KI, GI, KE, KY, FU];
    for (let side = 0; side < 2; side++)
      for (const t of order) {
        const n = this.hands[side][t];
        if (!n) continue;
        if (n > 1) h += n;
        h += side === SENTE ? ch[t].toUpperCase() : ch[t];
      }
    s += (h || '-') + ' ' + moveNum;
    return s;
  }

  static fromSFEN(sfen) {
    const map = { p: FU, l: KY, n: KE, s: GI, g: KI, b: KA, r: HI, k: OU };
    const parts = sfen.trim().split(/\s+/);
    const pos = new Position();
    const rows = parts[0].split('/');
    for (let r = 0; r < 9; r++) {
      let c = 0, prom = false;
      for (const ch of rows[r]) {
        if (ch === '+') { prom = true; continue; }
        if (/\d/.test(ch)) { c += +ch; continue; }
        let t = map[ch.toLowerCase()];
        if (prom) t = promote(t);
        pos.board[r * 9 + c] = ch === ch.toUpperCase() ? t : -t;
        c++; prom = false;
      }
    }
    pos.side = parts[1] === 'w' ? GOTE : SENTE;
    if (parts[2] && parts[2] !== '-') {
      let n = 0;
      for (const ch of parts[2]) {
        if (/\d/.test(ch)) { n = n * 10 + +ch; continue; }
        const t = map[ch.toLowerCase()];
        pos.hands[ch === ch.toUpperCase() ? 0 : 1][t] += n || 1;
        n = 0;
      }
    }
    pos.rehash();
    return pos;
  }
}

export const HIRATE = 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1';

// 駒落ち（上手=後手 の駒を落とし、上手から指す）
export const HANDICAPS = [
  { id: 'none', name: '平手', sfen: HIRATE },
  { id: 'kyo', name: '香落ち', sfen: 'lnsgkgsn1/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1' },
  { id: 'migikyo', name: '右香落ち', sfen: '1nsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1' },
  { id: 'kaku', name: '角落ち', sfen: 'lnsgkgsnl/1r7/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1' },
  { id: 'hisha', name: '飛車落ち', sfen: 'lnsgkgsnl/7b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1' },
  { id: 'hikyo', name: '飛香落ち', sfen: 'lnsgkgsn1/7b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1' },
  { id: 'nimai', name: '二枚落ち', sfen: 'lnsgkgsnl/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1' },
  { id: 'yonmai', name: '四枚落ち', sfen: '1nsgkgsn1/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1' },
  { id: 'rokumai', name: '六枚落ち', sfen: '2sgkgs2/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1' },
];

// ---- USI 形式 ----
const USI_P = { 1: 'P', 2: 'L', 3: 'N', 4: 'S', 5: 'G', 6: 'B', 7: 'R' };
const USI_R = { P: 1, L: 2, N: 3, S: 4, G: 5, B: 6, R: 7 };
const sqUSI = (sq) => fileOf(sq) + 'abcdefghi'[rankOf(sq) - 1];
const usiSq = (s) => sqOf(+s[0], 'abcdefghi'.indexOf(s[1]) + 1);
export function toUSI(m) {
  if (isDrop(m)) return USI_P[dropType(m)] + '*' + sqUSI(mTo(m));
  return sqUSI(mFrom(m)) + sqUSI(mTo(m)) + (mProm(m) ? '+' : '');
}
export function fromUSI(s) {
  if (s[1] === '*') return mkMove(81 + USI_R[s[0]], usiSq(s.slice(2, 4)), 0);
  return mkMove(usiSq(s.slice(0, 2)), usiSq(s.slice(2, 4)), s[4] === '+');
}

// ---- 終局判定などのゲーム状態 ----
// history: 各局面の {key, check} （check = その局面で手番側が王手されているか）
export function repetitionResult(history) {
  const last = history[history.length - 1];
  let count = 0;
  for (const h of history) if (h.key === last.key) count++;
  if (count < 4) return null;
  // 千日手成立。直近の同一局面サイクルが連続王手か調べる
  let first = -1;
  for (let i = history.length - 2; i >= 0; i--) if (history[i].key === last.key) { first = i; break; }
  // サイクル first..last の間、各局面で王手されていた側
  let checkSente = true, checkGote = true; // その側が王手し続けたか
  for (let i = first + 1; i < history.length; i++) {
    const h = history[i]; // h.side = 手番, h.check = 手番側が王手されている
    if (h.side === GOTE && !h.check) checkSente = false; // 先手の指した直後の局面
    if (h.side === SENTE && !h.check) checkGote = false;
  }
  if (checkSente) return { type: 'perpetual', loser: SENTE };
  if (checkGote) return { type: 'perpetual', loser: GOTE };
  return { type: 'sennichite' };
}

// 持将棋（双方の玉が敵陣に入った場合、24点法で判定）
export function impasseResult(pos) {
  const ks = pos.king[0], kg = pos.king[1];
  if (ks < 0 || kg < 0) return null;
  if (rankOf(ks) > 3 || rankOf(kg) < 7) return null;
  const pts = [0, 0];
  for (let i = 0; i < 81; i++) {
    const p = pos.board[i];
    if (!p) continue;
    const t = unpromote(Math.abs(p));
    if (t === OU) continue;
    pts[p > 0 ? 0 : 1] += t === HI || t === KA ? 5 : 1;
  }
  for (let s = 0; s < 2; s++)
    for (let t = 1; t < 8; t++) pts[s] += pos.hands[s][t] * (t === HI || t === KA ? 5 : 1);
  // 入玉した玉がそれ以上安全か（簡易）: 双方入玉した時点で判定
  if (pts[0] >= 24 && pts[1] >= 24) return { type: 'jishogi', pts };
  return { type: 'jishogi-lose', loser: pts[0] < 24 ? SENTE : GOTE, pts };
}

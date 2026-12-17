import { Position, toUSI, sqOf } from '../src/shogi.js';
import { mateLength, mateMoves } from '../src/tsume.js';
let seed = +process.argv[2] || 1;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (a) => a[(rnd() * a.length) | 0];
const want = { 1: 3, 3: 5, 5: 3 };
const found = { 1: [], 3: [], 5: [] };
const CH = { 1: 'p', 2: 'l', 3: 'n', 4: 's', 5: 'g', 6: 'b', 7: 'r' };
function fill(pos) {
  const total = [0, 18, 4, 4, 4, 4, 2, 2];
  for (let i = 0; i < 81; i++) { const p = pos.board[i]; if (!p) continue; const t = Math.abs(p) > 8 ? Math.abs(p) & 7 : Math.abs(p); if (t < 8) total[t]--; }
  for (let t = 1; t < 8; t++) total[t] -= pos.hands[0][t];
  for (let t = 1; t < 8; t++) { if (total[t] < 0) return false; pos.hands[1][t] = total[t]; }
  return true;
}
let tries = 0;
const start = Date.now();
while ((found[1].length < want[1] || found[3].length < want[3] || found[5].length < want[5]) && Date.now() - start < 240000) {
  tries++;
  const pos = new Position();
  const kf = 1 + ((rnd() * 4) | 0), kr = 1 + ((rnd() * 2) | 0);
  pos.board[sqOf(kf, kr)] = -8;
  pos.board[sqOf(9, 9)] = 8; // 攻方玉（盤外の代わりに遠くへ）
  const near = (d) => { const f = Math.min(9, Math.max(1, kf + ((rnd() * (2 * d + 1)) | 0) - d)); const r = Math.min(9, Math.max(1, kr + ((rnd() * (2 * d + 1)) | 0) - d + 1)); return sqOf(f, r); };
  const nd = (rnd() * 3) | 0;
  for (let i = 0; i < nd; i++) { const s = near(1); if (!pos.board[s]) pos.board[s] = -pick([1, 4, 5, 5, 3, 2]); }
  const na = 1 + ((rnd() * 2) | 0);
  for (let i = 0; i < na; i++) { const s = near(2); if (!pos.board[s]) pos.board[s] = pick([1, 1, 4, 5, 3, 2, 6, 7, 15, 14]); }
  const nh = 1 + ((rnd() * 2) | 0);
  for (let i = 0; i < nh; i++) pos.hands[0][pick([5, 5, 4, 4, 3, 7, 6, 2])]++;
  // 行き所のない駒・二歩は除外
  let bad = false;
  for (let i = 0; i < 81; i++) { const p = pos.board[i]; if (!p) continue; const r = ((i / 9) | 0); const t = Math.abs(p); const rr = p > 0 ? r : 8 - r; if ((t === 1 || t === 2) && rr === 0) bad = true; if (t === 3 && rr <= 1) bad = true; }
  if (bad || !fill(pos)) continue;
  pos.side = 1; pos.rehash();
  if (pos.inCheck(1) === false && false) {}
  pos.side = 0; pos.rehash();
  if (pos.inCheck(1) || pos.inCheck(0)) continue;
  const len = mateLength(pos, 5);
  if (!len || found[len].length >= want[len]) continue;
  const fm = mateMoves(pos, len);
  if (fm.length !== 1) continue;
  // 盤上の攻め駒がすべて必要か簡易チェックはしない
  const sf = pos.toSFEN(1);
  // 攻方玉を除いた表示用
  found[len].push(sf.replace(/K(\/|\s)/, '1$1').replace(/(\d)1(\s)/, (m, a, b) => String(+a + 1) + b));
  console.error(len, sf, toUSI(fm[0]));
}
console.log(JSON.stringify(found, null, 1), tries);

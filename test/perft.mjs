import { Position, HIRATE, toUSI, fromUSI, repetitionResult, impasseResult } from '../src/shogi.js';
function perft(p, d) {
  if (d === 0) return 1;
  const ms = p.legalMoves(); if (d === 1) return ms.length;
  let n = 0; for (const m of ms) { p.doMove(m); n += perft(p, d - 1); p.undoMove(m); } return n;
}
const p = Position.fromSFEN(HIRATE);
const exp = [30, 900, 25470, 719731];
let ok = true;
for (let d = 1; d <= 4; d++) { const t = Date.now(); const n = perft(p, d); console.log('perft', d, n, n === exp[d-1] ? 'OK' : 'NG expected ' + exp[d-1], Date.now() - t + 'ms'); ok &&= n === exp[d-1]; }
const k = p.key(); p.rehash(); if (k !== p.key()) { console.log('hash mismatch'); ok = false; }
// 打ち歩詰め: 後手玉1一, 先手 金2三... test
let q = Position.fromSFEN('kn7/9/1G7/9/9/9/9/9/8K b P 1'); // 9一玉 8一桂, 金8三, 歩打ち9二は詰み→反則
const drop = q.legalMoves().map(toUSI).filter(s => s.startsWith('P*'));
console.log('uchifuzume 9b excluded:', !drop.includes('P*9b'));
ok &&= !drop.includes('P*9b');
// 二歩
q = Position.fromSFEN('4k4/9/9/9/9/9/4P4/9/4K4 b P 1');
const d2 = q.legalMoves().map(toUSI).filter(s => s.startsWith('P*5'));
console.log('nifu excluded:', d2.length === 0); ok &&= d2.length === 0;
// 千日手
{
  const p = Position.fromSFEN(HIRATE);
  const hist = [{ key: p.key(), side: p.side, check: p.inCheck() }];
  let res = null;
  for (let i = 0; i < 12; i++) {
    p.doMove(fromUSI(['5i5h', '5a5b', '5h5i', '5b5a'][i % 4]));
    hist.push({ key: p.key(), side: p.side, check: p.inCheck() });
    res = repetitionResult(hist);
    if (res && i < 11) break;
  }
  console.log('sennichite:', res && res.type);
  ok &&= !!res && res.type === 'sennichite';
}
// 持将棋（双方入玉）
{
  const p = Position.fromSFEN('4K4/9/9/9/9/9/9/9/4k4 b RB2G2S2N2L9Prb2g2s2n2l9p 1');
  const r = impasseResult(p);
  console.log('jishogi:', r && r.type);
  ok &&= !!r && r.type === 'jishogi';
}
process.exit(ok ? 0 : 1);

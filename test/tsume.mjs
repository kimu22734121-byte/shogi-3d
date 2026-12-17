import { Position, toUSI } from '../src/shogi.js';
import { PROBLEMS, mateLength, mateMoves } from '../src/tsume.js';
let ok = true;
for (const p of PROBLEMS) {
  const pos = Position.fromSFEN(p.sfen);
  const t = Date.now();
  const len = mateLength(pos, 7);
  const first = len ? mateMoves(pos, len).map(toUSI) : [];
  const good = len === p.n && first.length === 1;
  if (!good) ok = false;
  console.log(good ? 'OK' : 'NG', p.title, 'expect', p.n, 'got', len, first.join(','), Date.now() - t + 'ms');
}
process.exit(ok ? 0 : 1);

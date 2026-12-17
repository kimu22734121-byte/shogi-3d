import { Position, HIRATE, toUSI } from '../src/shogi.js';
import { Searcher } from '../src/ai.js';
import { moveToJP } from '../src/kifu.js';
const pos = Position.fromSFEN(HIRATE);
const s = new Searcher();
let line = [];
let prev = -1;
for (let i = 0; i < 30; i++) {
  const lv = i % 2 ? 4 : 2;
  const t = Date.now();
  const r = s.think(pos, lv);
  if (!r.move) { line.push('詰み'); break; }
  line.push(moveToJP(pos, r.move, prev) + `(${Date.now()-t}ms ${r.nodes})`);
  prev = (r.move >> 7) & 127;
  pos.doMove(r.move);
}
console.log(line.join(' '));

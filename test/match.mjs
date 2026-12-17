// CPU 同士の対局（強さの確認用）: node test/match.mjs <先手レベル> <後手レベル> [局数]
import { Position, HIRATE, mTo } from '../src/shogi.js';
import { Searcher, LEVELS } from '../src/ai.js';
import { moveToJP } from '../src/kifu.js';
const [a, b, n = 2] = process.argv.slice(2).map(Number);
const score = { [a]: 0, [b]: 0, draw: 0 };
for (let g = 0; g < n; g++) {
  const lv = g % 2 ? [b, a] : [a, b];
  const pos = Position.fromSFEN(HIRATE);
  const s = [new Searcher(), new Searcher()];
  let ply = 0, res = 'draw';
  for (; ply < 300; ply++) {
    const r = s[pos.side].think(pos, lv[pos.side], { time: Math.min(LEVELS[lv[pos.side]].time, 1500) });
    if (!r.move) { res = lv[pos.side ^ 1]; break; }
    pos.doMove(r.move);
  }
  if (res === 'draw') score.draw++; else score[res]++;
  console.log(`game ${g + 1}: 先手=${LEVELS[lv[0]].name} 後手=${LEVELS[lv[1]].name} 勝ち=${res === 'draw' ? '引分' : LEVELS[res].name} ${ply}手`);
}
console.log(score);

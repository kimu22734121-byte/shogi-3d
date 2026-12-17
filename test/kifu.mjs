import { Position, HIRATE, fromUSI, toUSI, mTo, HANDICAPS } from '../src/shogi.js';
import { moveToJP, exportKIF, importKIF } from '../src/kifu.js';
let ok = true;
const check = (name, a, b) => { const r = a === b; ok &&= r; console.log(r ? 'OK' : 'NG', name, a, r ? '' : '(expected ' + b + ')'); };
// 棋譜表記
const seq = ['7g7f', '3c3d', '8h2b+', '3a2b', 'B*4e', '4a3b', '6i5h', '6a5b', '4i4h'];
const pos = Position.fromSFEN(HIRATE);
const jp = []; let prev = -1;
for (const u of seq) { const m = fromUSI(u); jp.push(moveToJP(pos, m, prev)); pos.doMove(m); prev = mTo(m); }
check('notation', jp.join(' '), '▲7六歩 △3四歩 ▲2二角成 △同銀 ▲4五角 △3二金 ▲5八金左 △5二金 ▲4八金上');
// 直・左右
const p2 = Position.fromSFEN('4k4/9/9/9/9/9/9/3GG4/4K4 b - 1');
check('左', moveToJP(p2, fromUSI('6h5g'), -1), '▲5七金左');
check('直', moveToJP(p2, fromUSI('5h5g'), -1), '▲5七金直');
// KIF 往復
const game = { startSFEN: HIRATE, handicap: 'none', senteName: 'あなた', goteName: 'CPU', moves: seq.map((u) => ({ usi: u, time: 3 })), meta: { level: 2 } };
const kif = exportKIF(game);
const back = importKIF(kif);
check('kif roundtrip', back.moves.map((m) => m.usi).join(','), seq.join(','));
check('kif meta', back.meta.level, 2);
// 駒落ち
const g2 = { startSFEN: HANDICAPS[3].sfen, handicap: 'kaku', senteName: 'あなた', goteName: 'CPU', moves: [{ usi: '3c3d' }, { usi: '7g7f' }] };
const k2 = exportKIF(g2);
check('handicap header', /手合割：角落ち/.test(k2), true);
check('handicap import', importKIF(k2).startSFEN, HANDICAPS[3].sfen);
process.exit(ok ? 0 : 1);

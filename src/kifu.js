// 棋譜表記（▲7六歩 形式）と KIF ファイルの書き出し・読み込み
import {
  Position, SENTE, GOTE, OU, KI, GI, TO, NY, NK, NG, UM, RY,
  mFrom, mTo, mProm, isDrop, dropType, fileOf, rankOf, unpromote, PROMOTABLE,
  deadSquare, mkMove, sqOf, toUSI, fromUSI, HANDICAPS,
} from './shogi.js';

export const KANJI_NUM = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
export const ZEN_NUM = ['', '１', '２', '３', '４', '５', '６', '７', '８', '９'];
export const PIECE_NAME = ['', '歩', '香', '桂', '銀', '金', '角', '飛', '玉', 'と', '成香', '成桂', '成銀', '', '馬', '龍'];
const KIF_NAME = ['', '歩', '香', '桂', '銀', '金', '角', '飛', '玉', 'と', '成香', '成桂', '成銀', '', '馬', '龍'];

const GOLDLIKE = new Set([KI, GI, TO, NY, NK, NG]);

// 移動元・先から 上/引/寄/左/右/直 を決める
function relative(pos, m, legal) {
  const side = pos.side, sign = side === SENTE ? 1 : -1;
  const from = mFrom(m), to = mTo(m);
  const t = Math.abs(pos.board[from]);
  const others = [];
  for (const x of legal) {
    if (isDrop(x) || mTo(x) !== to) continue;
    const f = mFrom(x);
    if (f === from) continue;
    if (Math.abs(pos.board[f]) !== t) continue;
    if (!others.includes(f)) others.push(f);
  }
  if (!others.length) return '';
  // 前方向への移動量（手番側から見て +が前）
  const fwd = (f) => (rankOf(f) - rankOf(to)) * sign;
  const vword = (f) => (fwd(f) > 0 ? '上' : fwd(f) < 0 ? '引' : '寄');
  // 左右座標（手番側から見て左が小さい）
  const lx = (f) => (side === SENTE ? -fileOf(f) : fileOf(f));
  const myV = vword(from);
  const sameV = others.filter((f) => vword(f) === myV);
  if (!sameV.length) return myV;
  if (GOLDLIKE.has(t) && fileOf(from) === fileOf(to) && fwd(from) > 0) return '直';
  const lat = (group) => {
    const xs = group.map(lx);
    const x = lx(from);
    if (xs.every((v) => v > x)) return '左';
    if (xs.every((v) => v < x)) return '右';
    return '';
  };
  const l1 = lat(others);
  if (l1) return l1;
  const l2 = lat(sameV);
  if (l2) return l2 + myV;
  return myV;
}

// 表示用の棋譜 (例: ▲7六歩, △同歩, ▲2二角成, ▲5五角打)
export function moveToJP(pos, m, prevTo = -1, mark = true) {
  const side = pos.side;
  const head = mark ? (side === SENTE ? '▲' : '△') : '';
  const to = mTo(m);
  const dst = to === prevTo ? '同' : fileOf(to) + KANJI_NUM[rankOf(to)];
  if (isDrop(m)) {
    const t = dropType(m);
    // 盤上の同じ駒も行ける場合のみ「打」
    const legal = pos.legalMoves();
    const ambiguous = legal.some((x) => !isDrop(x) && mTo(x) === to && Math.abs(pos.board[mFrom(x)]) === t);
    return head + dst + PIECE_NAME[t] + (ambiguous ? '打' : '');
  }
  const from = mFrom(m);
  const t = Math.abs(pos.board[from]);
  const rel = relative(pos, m, pos.legalMoves());
  let suf = '';
  if (mProm(m)) suf = '成';
  else if (PROMOTABLE[t]) {
    const r0 = rankOf(from), r1 = rankOf(to);
    const zone = (r) => (side === SENTE ? r <= 3 : r >= 7);
    if (zone(r0) || zone(r1)) suf = '不成';
  }
  return head + dst + PIECE_NAME[t] + rel + suf;
}

// ---- KIF 書き出し ----
function kifMove(pos, m, prevTo) {
  const to = mTo(m);
  const dst = to === prevTo ? '同　' : ZEN_NUM[fileOf(to)] + KANJI_NUM[rankOf(to)];
  if (isDrop(m)) return dst + KIF_NAME[dropType(m)] + '打';
  const from = mFrom(m);
  const t = Math.abs(pos.board[from]);
  let suf = mProm(m) ? '成' : '';
  if (!mProm(m) && PROMOTABLE[t]) {
    const zone = (r) => (pos.side === SENTE ? r <= 3 : r >= 7);
    if (zone(rankOf(from)) || zone(rankOf(to))) suf = '不成';
  }
  return dst + KIF_NAME[t] + suf + '(' + fileOf(from) + rankOf(from) + ')';
}

const pad = (n, w) => String(n).padStart(w, ' ');
const fmtTime = (s) => {
  s = Math.max(0, Math.round(s));
  const mm = Math.floor(s / 60), ss = s % 60;
  return String(mm).padStart(2, ' ') + ':' + String(ss).padStart(2, '0');
};
const fmtTotal = (s) => {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return [h, mm, ss].map((x) => String(x).padStart(2, '0')).join(':');
};

// game: { startSFEN, handicap, senteName, goteName, moves:[{usi, time}], result:{text}, startDate }
export function exportKIF(game) {
  const lines = [];
  lines.push('# ---- shogi-3d 棋譜ファイル ----');
  const d = new Date(game.startDate || Date.now());
  const ds = `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  lines.push('開始日時：' + ds);
  const hc = HANDICAPS.find((h) => h.id === game.handicap) || HANDICAPS[0];
  lines.push('手合割：' + hc.name);
  const handi = hc.id !== 'none';
  lines.push((handi ? '下手：' : '先手：') + game.senteName);
  lines.push((handi ? '上手：' : '後手：') + game.goteName);
  if (game.meta) lines.push('#shogi3d:' + JSON.stringify(game.meta));
  if (game.startSFEN !== hc.sfen) lines.push('#sfen:' + game.startSFEN);
  lines.push('手数----指手---------消費時間--');
  const pos = Position.fromSFEN(game.startSFEN);
  let prevTo = -1;
  const total = [0, 0];
  game.moves.forEach((mv, i) => {
    const m = fromUSI(mv.usi);
    const side = pos.side;
    const txt = kifMove(pos, m, prevTo);
    total[side] += mv.time || 0;
    const w = [...txt].reduce((a, ch) => a + (ch.charCodeAt(0) > 255 ? 2 : 1), 0);
    lines.push(`${pad(i + 1, 4)} ${txt}${' '.repeat(Math.max(1, 14 - w))}(${fmtTime(mv.time || 0)}/${fmtTotal(total[side])})`);
    pos.doMove(m);
    prevTo = mTo(m);
  });
  if (game.result && game.result.kif) lines.push(`${pad(game.moves.length + 1, 4)} ${game.result.kif}`);
  if (game.result && game.result.summary) lines.push('まで' + game.moves.length + '手で' + game.result.summary);
  return lines.join('\r\n') + '\r\n';
}

// ---- KIF 読み込み ----
const ZEN2 = { '１': 1, '２': 2, '３': 3, '４': 4, '５': 5, '６': 6, '７': 7, '８': 8, '９': 9 };
const KAN2 = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const NAME2TYPE = { 歩: 1, 香: 2, 桂: 3, 銀: 4, 金: 5, 角: 6, 飛: 7, 玉: 8, 王: 8, と: 9, 成香: 10, 杏: 10, 成桂: 11, 圭: 11, 成銀: 12, 全: 12, 馬: 14, 龍: 15, 竜: 15 };

export function importKIF(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  let handicap = 'none', sente = '先手', gote = '後手', sfen = null, meta = null;
  const moves = [];
  let pos = null, prevTo = -1;
  let result = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#shogi3d:')) { try { meta = JSON.parse(line.slice(9)); } catch (e) { /* ignore */ } continue; }
    if (line.startsWith('#sfen:')) { sfen = line.slice(6); continue; }
    if (line.startsWith('#') || line.startsWith('*')) continue;
    let mm;
    if ((mm = line.match(/^手合割[：:](.+)$/))) {
      const h = HANDICAPS.find((x) => mm[1].trim().startsWith(x.name));
      if (h) handicap = h.id;
      continue;
    }
    if ((mm = line.match(/^(先手|下手)[：:](.*)$/))) { sente = mm[2].trim(); continue; }
    if ((mm = line.match(/^(後手|上手)[：:](.*)$/))) { gote = mm[2].trim(); continue; }
    if ((mm = line.match(/^(\d+)\s+(同[　\s]*\S+|\S+)/))) {
      if (!pos) {
        const h = HANDICAPS.find((x) => x.id === handicap);
        sfen = sfen || h.sfen;
        pos = Position.fromSFEN(sfen);
      }
      const body = mm[2];
      if (/^(投了|中断|詰み|千日手|持将棋|切れ負け|反則負け|入玉勝ち|時間切れ)/.test(body)) { result = body; break; }
      let rest = body;
      let to;
      if (rest.startsWith('同')) {
        to = prevTo;
        rest = rest.slice(1).replace(/^[　\s]+/, '');
      } else {
        const f = ZEN2[rest[0]] || +rest[0];
        const r = KAN2[rest[1]];
        if (!f || !r) throw new Error('棋譜を読めませんでした: ' + line);
        to = sqOf(f, r);
        rest = rest.slice(2);
      }
      let name = rest.match(/^(成香|成桂|成銀|[歩香桂銀金角飛玉王と杏圭全馬龍竜])/);
      if (!name) throw new Error('駒名を読めませんでした: ' + line);
      const t = NAME2TYPE[name[1]];
      rest = rest.slice(name[1].length);
      let m;
      const fromM = rest.match(/\((\d)(\d)\)/);
      if (rest.startsWith('打')) m = mkMove(81 + t, to, 0);
      else if (fromM) {
        const prom = /^成/.test(rest);
        m = mkMove(sqOf(+fromM[1], +fromM[2]), to, prom);
      } else throw new Error('移動元がありません: ' + line);
      const legal = pos.legalMoves();
      if (!legal.includes(m)) throw new Error(`${mm[1]}手目が反則です: ${body}`);
      moves.push({ usi: toUSI(m), time: 0 });
      const tm = line.match(/\(\s*(\d+):(\d+)\//);
      if (tm) moves[moves.length - 1].time = +tm[1] * 60 + +tm[2];
      pos.doMove(m);
      prevTo = to;
    }
  }
  if (!sfen) sfen = HANDICAPS.find((x) => x.id === handicap).sfen;
  return { handicap, startSFEN: sfen, senteName: sente, goteName: gote, moves, meta, result };
}

export { fmtTotal };

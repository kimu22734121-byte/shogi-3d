// 手続き的に生成するテクスチャ（木目・畳・駒の文字）
import * as THREE from 'three';

// ---- ノイズ ----
function hash(n) {
  n = (n << 13) ^ n;
  return 1.0 - ((n * (n * n * 15731 + 789221) + 1376312589) & 0x7fffffff) / 1073741824.0;
}
function noise1(x) {
  const i = Math.floor(x), f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash(i) * (1 - u) + hash(i + 1) * u;
}
function noise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const h = (a, b) => hash(a * 57 + b * 131 + 7);
  const a = h(ix, iy), b = h(ix + 1, iy), c = h(ix, iy + 1), d = h(ix + 1, iy + 1);
  return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
}
function fbm1(x, oct = 4) {
  let v = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { v += noise1(x * f + i * 17.3) * a; a *= 0.5; f *= 2.03; }
  return v;
}

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// 柾目（まっすぐな木目）。lines は縦方向
export function makeGrain(w, h, opt = {}) {
  const {
    base = [222, 184, 128], dark = [176, 122, 66], light = [240, 210, 160],
    freq = 0.06, contrast = 1.0, seed = 1, warp = 6, fiber = 0.08,
  } = opt;
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const s = seed * 101.7;
  // 列ごとの基本値を前計算
  const colTone = new Float32Array(w);
  for (let x = 0; x < w; x++) colTone[x] = fbm1(x * 0.004 + s, 3);
  for (let y = 0; y < h; y++) {
    const wy = fbm1(y * 0.003 + s * 2.1, 3) * warp + noise1(y * 0.02 + s) * warp * 0.15;
    for (let x = 0; x < w; x++) {
      const xx = x + wy * 10;
      // 年輪の線
      const t = xx * freq + fbm1(xx * 0.01 + s, 4) * 6;
      const ring = Math.pow(Math.abs(Math.sin(t * Math.PI)), 6);
      const t2 = xx * freq * 3.7 + fbm1(xx * 0.03 + s * 3, 3) * 4;
      const ring2 = Math.pow(Math.abs(Math.sin(t2 * Math.PI)), 10) * 0.45;
      // 繊維
      const fib = (noise2(x * 0.9, y * 0.012 + s) - 0) * fiber;
      let k = (ring * 0.7 + ring2) * contrast;
      const tone = colTone[x] * 0.35 + fbm1(y * 0.002 + x * 0.0005 + s, 2) * 0.15;
      k = Math.min(1, Math.max(0, k + tone * 0.6 + fib));
      const lt = Math.max(0, -tone) * 0.6;
      const i = (y * w + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        let v = base[ch] * (1 - k) + dark[ch] * k;
        v = v * (1 - lt) + light[ch] * lt;
        d[i + ch] = v;
      }
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

export function tex(c, opt = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opt.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = opt.aniso || 8;
  if (opt.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(opt.repeat[0], opt.repeat[1]); }
  t.needsUpdate = true;
  return t;
}

// ---- 駒の形（正面図） ----
export const PIECE_SHAPE = { w: 1.0, h: 1.12, shoulderY: 0.86, shoulderX: 0.41 };

// ---- 駒の文字テクスチャ ----
const FRONT_FONT = '"Yuji Syuku", "Yu Mincho", "Hiragino Mincho ProN", serif';
const BACK_FONT = '"Yuji Mai", "Yuji Syuku", "Yu Mincho", serif';

let grainSheet = null;
function sheet() {
  if (!grainSheet) grainSheet = makeGrain(1024, 1024, {
    base: [222, 176, 114], dark: [178, 116, 60], light: [240, 206, 150], freq: 0.05, seed: 3, warp: 0.7, contrast: 0.85,
  });
  return grainSheet;
}

// 文字の配置: chars は ['王','将'] など
function drawChars(ctx, chars, W, H, back) {
  const n = chars.length;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (n === 1) {
    const size = W * 0.7;
    ctx.font = `${size}px ${back ? BACK_FONT : FRONT_FONT}`;
    ctx.save();
    ctx.translate(W / 2, H * 0.57);
    if (back) ctx.transform(1, 0, -0.12, 1, 0, 0);
    ctx.fillText(chars[0], 0, 0);
    ctx.restore();
  } else {
    const size = W * (back ? 0.5 : 0.48);
    ctx.font = `${size}px ${back ? BACK_FONT : FRONT_FONT}`;
    const ys = back ? [0.385, 0.745] : [0.375, 0.745];
    for (let i = 0; i < 2; i++) {
      ctx.save();
      ctx.translate(W / 2 + (back ? (i ? -W * 0.02 : W * 0.03) : 0), H * ys[i]);
      if (back) ctx.transform(0.95, 0, -0.16, 0.84, 0, 0); // 草書風に崩す
      else ctx.scale(1, 0.84);
      ctx.fillText(chars[i], 0, 0);
      ctx.restore();
    }
  }
}

function shapePath(ctx, W, H) {
  const S = PIECE_SHAPE;
  const px = (x) => (x / S.w + 0.5) * W;
  const py = (y) => H - (y / S.h) * H;
  ctx.beginPath();
  ctx.moveTo(px(-0.5), py(0));
  ctx.lineTo(px(0.5), py(0));
  ctx.lineTo(px(S.shoulderX), py(S.shoulderY));
  ctx.lineTo(px(0), py(S.h));
  ctx.lineTo(px(-S.shoulderX), py(S.shoulderY));
  ctx.closePath();
}

// 1面分のカラー＋バンプ
export function makeFaceTextures(chars, back, seed) {
  const W = 512, H = Math.round(512 * PIECE_SHAPE.h);
  const c = canvas(W, H);
  const ctx = c.getContext('2d');
  // 木目（シートからランダムに切り出し）
  const g = sheet();
  const sx = (seed * 137) % (1024 - W), sy = (seed * 71) % (1024 - H);
  ctx.drawImage(g, sx, sy, W, H, 0, 0, W, H);
  // ほんのり縁を明るく（面取りの光）
  // 文字マスク
  const m = canvas(W, H);
  const mc = m.getContext('2d');
  mc.fillStyle = '#000';
  drawChars(mc, chars, W, H, back);
  // 溝の陰影：左上の縁は暗く、右下の縁は明るく
  const tint = (col, dx, dy, alpha, blur = 0) => {
    const t = canvas(W, H);
    const tc = t.getContext('2d');
    tc.drawImage(m, 0, 0);
    tc.globalCompositeOperation = 'source-in';
    tc.fillStyle = col;
    tc.fillRect(0, 0, W, H);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (blur) ctx.filter = `blur(${blur}px)`;
    ctx.drawImage(t, dx, dy);
    ctx.restore();
  };
  tint('#fff1d6', 3, 3, 0.55, 1);
  tint('#5a3a1a', -2.5, -2.5, 0.6, 1);
  // 墨（漆）
  const ink = canvas(W, H);
  const ic = ink.getContext('2d');
  ic.drawImage(m, 0, 0);
  ic.globalCompositeOperation = 'source-in';
  const grd = ic.createLinearGradient(0, 0, W, H);
  grd.addColorStop(0, '#1d1611');
  grd.addColorStop(1, '#120d0a');
  ic.fillStyle = grd;
  ic.fillRect(0, 0, W, H);
  // 墨のムラ
  ic.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 120; i++) {
    ic.fillStyle = `rgba(80,60,40,${Math.random() * 0.12})`;
    ic.beginPath();
    ic.arc(Math.random() * W, Math.random() * H, 4 + Math.random() * 20, 0, Math.PI * 2);
    ic.fill();
  }
  ctx.drawImage(ink, 0, 0);
  // 面取り付近をやや明るく
  ctx.save();
  shapePath(ctx, W, H);
  ctx.lineWidth = 18;
  ctx.strokeStyle = 'rgba(255,236,200,0.18)';
  ctx.stroke();
  ctx.restore();

  // バンプ（白=高い、黒=溝）
  const b = canvas(W, H);
  const bc = b.getContext('2d');
  bc.fillStyle = '#fff';
  bc.fillRect(0, 0, W, H);
  bc.filter = 'blur(2px)';
  bc.globalAlpha = 0.85;
  bc.drawImage(m, 0, 0);
  return { map: tex(c), bump: tex(b, { srgb: false }) };
}

// 駒の側面（白っぽい木口）
export function makeSideTexture() {
  const c = makeGrain(256, 256, {
    base: [234, 214, 176], dark: [205, 172, 122], light: [246, 234, 208], freq: 0.08, seed: 9, contrast: 0.6,
  });
  return tex(c);
}

// ---- 盤面 ----
// SW: マスの幅, SD: マスの奥行き, M: 余白
export function makeBoardTop(geo, flip) {
  const { SW, SD, MX, MZ } = geo;
  const BW = SW * 9 + MX * 2, BD = SD * 9 + MZ * 2;
  const PX = 2048 / BW;
  const W = 2048, H = Math.round(BD * PX);
  const c = makeGrain(W, H, {
    base: [236, 196, 120], dark: [210, 158, 84], light: [248, 220, 158], freq: 0.03, seed: 5, warp: 1.2, contrast: 0.5, fiber: 0.05,
  });
  const ctx = c.getContext('2d');
  // 盤面の微妙な陰影
  const vg = ctx.createRadialGradient(W / 2, H / 2, W * 0.2, W / 2, H / 2, W * 0.75);
  vg.addColorStop(0, 'rgba(255,240,200,0.10)');
  vg.addColorStop(1, 'rgba(120,70,20,0.12)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
  const x0 = MX * PX, z0 = MZ * PX, sw = SW * PX, sd = SD * PX;
  // 線（漆の黒）
  ctx.strokeStyle = 'rgba(20,14,8,0.92)';
  ctx.lineCap = 'square';
  for (let i = 0; i <= 9; i++) {
    ctx.lineWidth = i === 0 || i === 9 ? 5 : 3.2;
    ctx.beginPath(); ctx.moveTo(x0 + i * sw, z0); ctx.lineTo(x0 + i * sw, z0 + 9 * sd); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x0, z0 + i * sd); ctx.lineTo(x0 + 9 * sw, z0 + i * sd); ctx.stroke();
  }
  // 星
  ctx.fillStyle = 'rgba(20,14,8,0.95)';
  for (const [i, j] of [[3, 3], [6, 3], [3, 6], [6, 6]]) {
    ctx.beginPath(); ctx.arc(x0 + i * sw, z0 + j * sd, 10, 0, Math.PI * 2); ctx.fill();
  }
  // 座標（盤の縁）
  const kan = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  ctx.fillStyle = 'rgba(40,26,12,0.85)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fs = Math.min(MZ, MX) * PX * 0.62;
  ctx.font = `600 ${fs}px "Shippori Mincho", "Yu Mincho", serif`;
  for (let i = 0; i < 9; i++) {
    // 筋：手前から見て左から 9..1（後手視点なら 1..9）
    const file = flip ? i + 1 : 9 - i;
    const rank = flip ? 9 - i : i + 1;
    const draw = (txt, x, y) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.fillText(txt, 0, 0);
      ctx.restore();
    };
    draw(String(file), x0 + (i + 0.5) * sw, z0 * 0.5);
    draw(kan[rank - 1], x0 + 9 * sw + MX * PX * 0.5, z0 + (i + 0.5) * sd);
  }
  return tex(c, { aniso: 16 });
}

export function makeWoodTexture(opt, w = 512, h = 512) {
  return tex(makeGrain(w, h, opt));
}

// ---- 畳 ----
export function makeTatami(size = 2048, units = 72, mat = { w: 18, l: 36 }) {
  const c = canvas(size, size);
  const ctx = c.getContext('2d');
  const px = size / units;
  const heri = 0.9 * px;
  // 4.5畳風の配置（単純な敷き方を繰り返し）
  const mats = [];
  const W = mat.w, L = mat.l;
  for (let gy = -1; gy < units / L + 1; gy++) {
    for (let gx = -1; gx < units / W + 2; gx++) {
      const offset = (gy % 2) * (W / 2);
      mats.push({ x: gx * W + offset - 9, y: gy * L - 4, w: W, h: L, rot: false });
    }
  }
  for (const m of mats) {
    const x = m.x * px, y = m.y * px, w = m.w * px, h = m.h * px;
    // い草
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#cfc285');
    g.addColorStop(1, '#c4b678');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    // 織り目（短辺方向の細い線）
    for (let yy = y; yy < y + h; yy += px * 0.22) {
      const v = Math.random();
      ctx.fillStyle = `rgba(${v < 0.5 ? '120,110,60' : '240,230,170'},${0.10 + Math.random() * 0.12})`;
      ctx.fillRect(x, yy, w, Math.max(1, px * 0.06));
    }
    for (let i = 0; i < 400; i++) {
      ctx.fillStyle = `rgba(150,135,70,${Math.random() * 0.12})`;
      ctx.fillRect(x + Math.random() * w, y + Math.random() * h, 1 + Math.random() * 3, px * (0.5 + Math.random() * 3));
    }
    // 縦糸の筋
    for (let xx = x; xx < x + w; xx += px * 1.6) {
      ctx.fillStyle = 'rgba(110,100,50,0.12)';
      ctx.fillRect(xx, y, 1.5, h);
    }
    // 畳縁（長辺）
    ctx.fillStyle = '#2f3a4e';
    ctx.fillRect(x, y, heri, h);
    ctx.fillRect(x + w - heri, y, heri, h);
    ctx.fillStyle = 'rgba(200,200,220,0.12)';
    for (let yy = y; yy < y + h; yy += px * 0.5) {
      ctx.fillRect(x + heri * 0.2, yy, heri * 0.6, 1);
      ctx.fillRect(x + w - heri * 0.8, yy, heri * 0.6, 1);
    }
    // 継ぎ目
    ctx.fillStyle = 'rgba(60,50,25,0.45)';
    ctx.fillRect(x, y, w, 2);
  }
  const t = tex(c, { aniso: 16 });
  return t;
}

// 柔らかい丸影
export function makeBlobShadow() {
  const c = canvas(128, 128);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.28)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return tex(c);
}

// 数字バッジ（持ち駒の枚数）
export function makeNumberTexture(n) {
  const c = canvas(128, 128);
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(20,14,10,0.82)';
  ctx.beginPath(); ctx.arc(64, 64, 56, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(230,200,140,0.9)';
  ctx.lineWidth = 6; ctx.stroke();
  ctx.fillStyle = '#f6e8c8';
  ctx.font = '700 72px "Shippori Mincho", serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(n), 64, 70);
  return tex(c);
}

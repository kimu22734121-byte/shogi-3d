// 3D シーン：部屋・盤・駒台・駒・カメラ・選択・アニメーション
import * as THREE from 'three';
import {
  makeFaceTextures, makeSideTexture, makeBoardTop, makeWoodTexture, makeTatami,
  makeBlobShadow, makeNumberTexture, PIECE_SHAPE, canvas, tex, makeGrain,
} from './textures.js';
import { OU, HI, KA, KI, GI, KE, KY, FU, unpromote, isPromoted, mFrom, mTo, mProm, isDrop, dropType } from './shogi.js';

// 盤の寸法
const SW = 1.0, SD = 1.1, MX = 0.55, MZ = 0.55;
const BW = SW * 9 + MX * 2, BD = SD * 9 + MZ * 2;
const BOARD_H = 3.4, LEG_H = 1.15;
const TOP = BOARD_H + LEG_H; // 盤面の高さ
const KOMADAI = { w: 3.7, d: 4.3, h: 2.2 };

const PIECE_SCALE = [0, 0.84, 0.87, 0.9, 0.93, 0.93, 0.96, 0.96, 1.0];
const BASE_W = 0.9, BASE_D = 0.245, TAPER = 0.55;
const CHARS = {
  1: ['歩兵', 'と'], 2: ['香車', '成香'], 3: ['桂馬', '成桂'], 4: ['銀将', '成銀'],
  5: ['金将', null], 6: ['角行', '龍馬'], 7: ['飛車', '龍王'],
};

const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeIn = (t) => t * t;
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

// ---- 駒のジオメトリ ----
function buildPieceGeometry() {
  const S = PIECE_SHAPE;
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, 0);
  shape.lineTo(0.5, 0);
  shape.lineTo(S.shoulderX, S.shoulderY);
  shape.lineTo(0, S.h);
  shape.lineTo(-S.shoulderX, S.shoulderY);
  shape.closePath();
  const bev = 0.035;
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: 1 - bev * 2, bevelEnabled: true, bevelThickness: bev, bevelSize: bev * 0.9, bevelSegments: 3, curveSegments: 1,
  });
  const src = g.index ? g.toNonIndexed() : g;
  const P = src.attributes.position;
  const groups = [[], [], []]; // front, back, side
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (let i = 0; i < P.count; i += 3) {
    a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, i + 1); c.fromBufferAttribute(P, i + 2);
    e1.subVectors(b, a); e2.subVectors(c, a); n.crossVectors(e1, e2).normalize();
    const gi = n.z > 0.9 ? 0 : n.z < -0.9 ? 1 : 2;
    groups[gi].push(i);
  }
  const pos = [], uv = [];
  const geo = new THREE.BufferGeometry();
  let start = 0;
  const zmin = -bev, zmax = 1 - bev; // 押し出しの範囲 (0..depth) に bevel 分
  groups.forEach((list, gi) => {
    for (const i of list) {
      for (let k = 0; k < 3; k++) {
        const x = P.getX(i + k), y = P.getY(i + k), z = P.getZ(i + k);
        // z を -0.5..0.5 に正規化し、先端ほど薄くする
        const zn = (z - (zmin + zmax) / 2) / (zmax - zmin + 2 * bev) * (1 + 2 * bev);
        const s = 1 - (1 - TAPER) * Math.min(1, Math.max(0, y / S.h));
        pos.push(x, y - S.h / 2, zn * s);
        if (gi === 0) uv.push(x / S.w + 0.5, y / S.h);
        else if (gi === 1) uv.push(0.5 - x / S.w, y / S.h);
        else uv.push((x + y) * 0.7, zn + 0.5);
      }
    }
    geo.addGroup(start, list.length * 3, gi);
    start += list.length * 3;
  });
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

export class Scene3D {
  constructor(canvasEl) {
    this.canvas = canvasEl;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true, preserveDrawingBuffer: false }));
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.VSMShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x2a2418);
    this.scene.fog = new THREE.Fog(0x2a2418, 55, 110);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.5, 300);
    this.flip = false;
    this.tweens = [];
    this.boardObjs = new Array(81).fill(null);
    this.handObjs = [{}, {}];
    this.badges = [];
    this.insets = { top: 0, right: 0, bottom: 0, left: 0 };
    this.mode = 'title';
    this.clock = 0;
    this.selected = null;
    this.raycaster = new THREE.Raycaster();
    this.listeners = {};
  }

  async init() {
    try {
      await Promise.all([
        document.fonts.load('64px "Yuji Syuku"', '王将飛車角行金銀桂馬香歩兵'),
        document.fonts.load('64px "Yuji Mai"', 'と成香桂銀龍王馬'),
        document.fonts.load('600 64px "Shippori Mincho"', '一二三四五六七八九123'),
      ]);
    } catch (e) { /* フォントが無くても続行 */ }
    this.buildLights();
    this.buildRoom();
    this.buildBoard();
    this.buildKomadai();
    this.buildPieceAssets();
    this.buildHighlights();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.bindInput();
    const loop = (t) => {
      this.update(t);
      this.renderer.render(this.scene, this.camera);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  on(ev, cb) { this.listeners[ev] = cb; }
  emit(ev, ...a) { if (this.listeners[ev]) this.listeners[ev](...a); }

  // ---- ライト ----
  buildLights() {
    const hemi = new THREE.HemisphereLight(0xfff2dc, 0x6b5a3a, 1.25);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff0d8, 2.4);
    key.position.set(-9, 30, 12);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera;
    sc.left = -18; sc.right = 18; sc.top = 18; sc.bottom = -18; sc.near = 5; sc.far = 70;
    key.shadow.radius = 10;
    key.shadow.blurSamples = 16;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xdfe6ff, 0.45);
    fill.position.set(12, 14, -10);
    this.scene.add(fill);
  }

  // ---- 部屋（畳と小物） ----
  buildRoom() {
    const floorT = makeTatami(2048, 80, { w: 18, l: 36 });
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      new THREE.MeshStandardMaterial({ map: floorT, roughness: 0.95 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // 座布団（相手側）
    const cushionShape = new THREE.Shape();
    const cw = 11, cr = 1.6;
    cushionShape.moveTo(-cw / 2 + cr, -cw / 2);
    cushionShape.lineTo(cw / 2 - cr, -cw / 2); cushionShape.quadraticCurveTo(cw / 2, -cw / 2, cw / 2, -cw / 2 + cr);
    cushionShape.lineTo(cw / 2, cw / 2 - cr); cushionShape.quadraticCurveTo(cw / 2, cw / 2, cw / 2 - cr, cw / 2);
    cushionShape.lineTo(-cw / 2 + cr, cw / 2); cushionShape.quadraticCurveTo(-cw / 2, cw / 2, -cw / 2, cw / 2 - cr);
    cushionShape.lineTo(-cw / 2, -cw / 2 + cr); cushionShape.quadraticCurveTo(-cw / 2, -cw / 2, -cw / 2 + cr, -cw / 2);
    const cg = new THREE.ExtrudeGeometry(cushionShape, { depth: 0.6, bevelEnabled: true, bevelThickness: 0.5, bevelSize: 0.8, bevelSegments: 6 });
    const fabric = canvas(256, 256);
    {
      const ctx = fabric.getContext('2d');
      ctx.fillStyle = '#2b3550'; ctx.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 4000; i++) {
        ctx.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.06})`;
        ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
      }
    }
    const cmat = new THREE.MeshStandardMaterial({ map: tex(fabric, { repeat: [4, 4] }), roughness: 1 });
    const cushion = new THREE.Mesh(cg, cmat);
    cushion.rotation.x = -Math.PI / 2;
    cushion.position.set(0, 0.5, -BD / 2 - 9.5);
    cushion.castShadow = cushion.receiveShadow = true;
    this.scene.add(cushion);
    const cushion2 = cushion.clone();
    cushion2.position.set(0, 0.5, BD / 2 + 9.5);
    this.scene.add(cushion2);

    // 脇息風の小机（右奥）
    const darkWood = new THREE.MeshStandardMaterial({
      map: makeWoodTexture({ base: [110, 62, 34], dark: [70, 36, 18], light: [140, 86, 50], freq: 0.05, seed: 7 }),
      roughness: 0.55,
    });
    const table = new THREE.Group();
    const tt = new THREE.Mesh(new THREE.BoxGeometry(8, 0.5, 4.5), darkWood);
    tt.position.y = 4.2; tt.castShadow = tt.receiveShadow = true;
    table.add(tt);
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.6, 4, 3.4), darkWood);
      leg.position.set(sx * 3.3, 2, 0); leg.castShadow = true;
      table.add(leg);
    }
    table.position.set(15, 0, -14);
    table.rotation.y = -0.35;
    this.scene.add(table);

    // 湯呑みと茶托
    const cup = new THREE.Group();
    const saucer = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.0, 0.18, 32), darkWood);
    saucer.position.y = 0.09; saucer.castShadow = saucer.receiveShadow = true;
    cup.add(saucer);
    const prof = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      prof.push(new THREE.Vector2(0.45 + 0.25 * Math.sin(t * 1.4) + (i === 0 ? -0.05 : 0), t * 1.4));
    }
    prof.push(new THREE.Vector2(0.62, 1.4));
    const glaze = canvas(256, 64);
    {
      const ctx = glaze.getContext('2d');
      const gr = ctx.createLinearGradient(0, 0, 0, 64);
      gr.addColorStop(0, '#6f8a76'); gr.addColorStop(0.7, '#4c6656'); gr.addColorStop(1, '#8a6a46');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, 256, 64);
      for (let i = 0; i < 300; i++) { ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.08})`; ctx.fillRect(Math.random() * 256, Math.random() * 64, 3, 1); }
    }
    const yunomi = new THREE.Mesh(new THREE.LatheGeometry(prof, 32), new THREE.MeshStandardMaterial({ map: tex(glaze), roughness: 0.3, side: THREE.DoubleSide }));
    yunomi.position.y = 0.18; yunomi.castShadow = true;
    cup.add(yunomi);
    const tea = new THREE.Mesh(new THREE.CircleGeometry(0.58, 32), new THREE.MeshStandardMaterial({ color: 0x8a9a3a, roughness: 0.1 }));
    tea.rotation.x = -Math.PI / 2; tea.position.y = 1.35;
    cup.add(tea);
    cup.position.set(15, 4.45, -13.5);
    this.scene.add(cup);

    // 扇子（左手前）
    const fanShape = new THREE.Shape();
    fanShape.moveTo(0, 0);
    fanShape.absarc(0, 0, 3.2, Math.PI * 0.2, Math.PI * 0.8, false);
    fanShape.lineTo(0, 0);
    const fanC = canvas(256, 256);
    {
      const ctx = fanC.getContext('2d');
      ctx.fillStyle = '#efe4cc'; ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = 'rgba(120,90,60,0.35)';
      for (let i = 0; i < 18; i++) { ctx.beginPath(); ctx.moveTo(128, 256); ctx.lineTo(i * 15, 0); ctx.stroke(); }
      ctx.fillStyle = 'rgba(160,40,30,0.75)';
      ctx.beginPath(); ctx.arc(128, 70, 26, 0, Math.PI * 2); ctx.fill();
    }
    const fanT = tex(fanC);
    const fan = new THREE.Mesh(new THREE.ShapeGeometry(fanShape), new THREE.MeshStandardMaterial({ map: fanT, roughness: 0.9, side: THREE.DoubleSide }));
    fan.geometry.computeBoundingBox();
    const uvA = fan.geometry.attributes.uv, pA = fan.geometry.attributes.position;
    for (let i = 0; i < uvA.count; i++) uvA.setXY(i, pA.getX(i) / 6.4 + 0.5, pA.getY(i) / 3.2);
    fan.rotation.x = -Math.PI / 2; fan.rotation.z = 0.5;
    fan.position.set(-13.5, 0.03, 9);
    fan.receiveShadow = true;
    this.scene.add(fan);
  }

  // ---- 盤 ----
  buildBoard() {
    const g = new THREE.Group();
    this.boardGroup = g;
    const sideWood = { base: [230, 192, 126], dark: [200, 150, 84], light: [244, 214, 160], freq: 0.03, seed: 11, contrast: 0.6 };
    // 側面：下に行くほど少し暗く（床からの陰）
    const shaded = (opt) => {
      const c = makeGrain(1024, 512, opt);
      const ctx = c.getContext('2d');
      const g = ctx.createLinearGradient(0, 0, 0, 512);
      g.addColorStop(0, 'rgba(255,240,210,0.10)');
      g.addColorStop(0.08, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(60,30,10,0.32)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 1024, 512);
      return tex(c);
    };
    const sideT = shaded(sideWood);
    const endT = shaded({ ...sideWood, seed: 12, base: [226, 186, 120] });
    this.topTex = makeBoardTop({ SW, SD, MX, MZ }, false);
    const mTop = new THREE.MeshStandardMaterial({ map: this.topTex, roughness: 0.62 });
    const mSide = new THREE.MeshStandardMaterial({ map: sideT, roughness: 0.7 });
    const mEnd = new THREE.MeshStandardMaterial({ map: endT, roughness: 0.7 });
    this.boardTopMat = mTop;
    // [+x, -x, +y, -y, +z, -z]
    const box = new THREE.Mesh(new THREE.BoxGeometry(BW, BOARD_H, BD), [mEnd, mEnd, mTop, mSide, mSide, mSide]);
    box.position.y = LEG_H + BOARD_H / 2;
    box.castShadow = box.receiveShadow = true;
    g.add(box);
    // 角を少し丸く見せる細い面取り帯
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0xf2d8a4, roughness: 0.6 });
    const e1 = new THREE.Mesh(new THREE.BoxGeometry(BW + 0.02, 0.05, BD + 0.02), edgeMat);
    e1.position.y = TOP - 0.03;
    g.add(e1);
    // 脚（くちなし形）
    const prof = [];
    const N = 24;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const r = 0.55 + 0.35 * Math.sin(t * Math.PI) - 0.12 * Math.sin(t * Math.PI * 3) * (1 - t);
      prof.push(new THREE.Vector2(Math.max(0.2, r), t * LEG_H));
    }
    const legGeo = new THREE.LatheGeometry(prof, 32);
    const legMat = new THREE.MeshStandardMaterial({ map: makeWoodTexture({ base: [214, 170, 104], dark: [180, 130, 70], light: [236, 200, 140], seed: 21 }), roughness: 0.6 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, legMat);
      leg.position.set(sx * (BW / 2 - 1.3), 0, sz * (BD / 2 - 1.3));
      leg.castShadow = true;
      g.add(leg);
    }
    // 盤の下の接地影
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(BW * 1.35, BD * 1.35), new THREE.MeshBasicMaterial({ map: makeBlobShadow(), transparent: true, depthWrite: false, opacity: 0.8 }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.02;
    g.add(sh);
    this.scene.add(g);
  }

  setFlip(flip) {
    if (this.flip === flip && this.topTexFlip === flip) return;
    this.flip = flip;
    this.topTexFlip = flip;
    const t = makeBoardTop({ SW, SD, MX, MZ }, flip);
    this.boardTopMat.map.dispose();
    this.boardTopMat.map = t;
    this.boardTopMat.needsUpdate = true;
  }

  // ---- 駒台 ----
  buildKomadai() {
    const wood = new THREE.MeshStandardMaterial({
      map: makeWoodTexture({ base: [226, 186, 120], dark: [196, 146, 82], light: [242, 212, 156], freq: 0.04, seed: 31, contrast: 0.6 }),
      roughness: 0.65,
    });
    const make = () => {
      const g = new THREE.Group();
      const { w, d, h } = KOMADAI;
      const top = new THREE.Mesh(new THREE.BoxGeometry(w, 0.35, d), wood);
      top.position.y = h - 0.175; top.castShadow = top.receiveShadow = true;
      g.add(top);
      // 縁
      const rimH = 0.18;
      for (const [x, z, ww, dd] of [[0, d / 2 - 0.08, w, 0.16], [0, -d / 2 + 0.08, w, 0.16], [w / 2 - 0.08, 0, 0.16, d], [-w / 2 + 0.08, 0, 0.16, d]]) {
        const r = new THREE.Mesh(new THREE.BoxGeometry(ww, rimH, dd), wood);
        r.position.set(x, h + rimH / 2, z); r.castShadow = true;
        g.add(r);
      }
      // 脚（4本）
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const l = new THREE.Mesh(new THREE.BoxGeometry(0.35, h - 0.35, 0.35), wood);
        l.position.set(sx * (w / 2 - 0.5), (h - 0.35) / 2, sz * (d / 2 - 0.5)); l.castShadow = true;
        g.add(l);
      }
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.5, d * 1.5), new THREE.MeshBasicMaterial({ map: makeBlobShadow(), transparent: true, depthWrite: false, opacity: 0.6 }));
      sh.rotation.x = -Math.PI / 2; sh.position.y = 0.02;
      g.add(sh);
      this.scene.add(g);
      return g;
    };
    // [自分側, 相手側]
    this.komadai = [make(), make()];
    const gx = BW / 2 + KOMADAI.w / 2 + 0.6;
    this.komadai[0].position.set(gx, 0, BD / 2 - KOMADAI.d / 2 + 0.2);
    this.komadai[1].position.set(-gx, 0, -BD / 2 + KOMADAI.d / 2 - 0.2);
    this.komadai[1].rotation.y = Math.PI;
  }

  // ---- 駒の素材 ----
  buildPieceAssets() {
    this.pieceGeo = buildPieceGeometry();
    const side = makeSideTexture();
    this.sideMat = new THREE.MeshStandardMaterial({ map: side, roughness: 0.8 });
    this.faceMats = {};
    let seed = 1;
    const faceMat = (chars, back) => {
      const t = makeFaceTextures(chars ? [...(chars.length === 1 ? chars : chars)] : [], back, seed++);
      return new THREE.MeshStandardMaterial({ map: t.map, bumpMap: t.bump, bumpScale: 2.2, roughness: 0.8, metalness: 0 });
    };
    const blank = () => faceMat('', true);
    for (let t = 1; t <= 7; t++) {
      const [f, b] = CHARS[t];
      this.faceMats[t] = [faceMat(f, false), b ? faceMat(b, true) : blank()];
    }
    this.faceMats['OU0'] = [faceMat('玉将', false), blank()];
    this.faceMats['OU1'] = [faceMat('王将', false), blank()];
    this.blobTex = makeBlobShadow();
    this.blobMat = new THREE.MeshBasicMaterial({ map: this.blobTex, transparent: true, depthWrite: false, opacity: 0.75 });
    this.blobGeo = new THREE.PlaneGeometry(1.25, 1.35);
    this.numTex = {};
  }

  // owner: 0=先手 1=後手
  makePiece(type, owner) {
    const base = unpromote(type);
    const sc = PIECE_SCALE[base] * BASE_W;
    const mats = base === OU ? this.faceMats['OU' + owner] : this.faceMats[base];
    const mesh = new THREE.Mesh(this.pieceGeo, [mats[0], mats[1], this.sideMat]);
    mesh.scale.set(sc, sc, BASE_D * PIECE_SCALE[base] / 1);
    mesh.rotation.x = -Math.PI / 2;
    mesh.castShadow = true;
    const flip = new THREE.Group();
    flip.add(mesh);
    const tilt = new THREE.Group();
    const h = PIECE_SHAPE.h * sc;
    const d = BASE_D * PIECE_SCALE[base];
    tilt.rotation.x = -Math.atan((d / 2) * (1 - TAPER) / h);
    tilt.position.y = (d / 2) * (1 + TAPER) / 2 + 0.01;
    tilt.add(flip);
    const root = new THREE.Group();
    root.add(tilt);
    const blob = new THREE.Mesh(this.blobGeo, this.blobMat);
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.006;
    blob.scale.setScalar(sc / BASE_W);
    root.add(blob);
    const obj = { root, tilt, flip, mesh, blob, base, owner, promoted: isPromoted(type), lift: 0 };
    flip.rotation.z = obj.promoted ? Math.PI : 0;
    this.scene.add(root);
    return obj;
  }

  disposePiece(o) { this.scene.remove(o.root); }

  // 盤上の座標
  sqWorld(sq) {
    let r = (sq / 9) | 0, c = sq % 9;
    if (this.flip) { r = 8 - r; c = 8 - c; }
    return new THREE.Vector3((c - 4) * SW, TOP, (r - 4) * SD);
  }
  // 手前側の持ち主(=プレイヤー) から見た向き
  yawFor(owner) {
    const player = this.flip ? 1 : 0;
    return owner === player ? 0 : Math.PI;
  }
  komadaiIndex(owner) { return owner === (this.flip ? 1 : 0) ? 0 : 1; }

  placeOnBoard(o, sq) {
    const p = this.sqWorld(sq);
    o.root.position.copy(p);
    o.root.rotation.y = this.yawFor(o.owner);
    o.blob.visible = true;
  }

  // 駒台上の配置
  handSlots(owner, counts) {
    const kd = this.komadai[this.komadaiIndex(owner)];
    const rows = [[HI, KA], [KI, GI], [KE, KY], [FU]];
    const res = {};
    const d = KOMADAI.d, w = KOMADAI.w;
    rows.forEach((row, ri) => {
      const z = -d / 2 + 0.62 + ri * 1.0;
      row.forEach((t, ci) => {
        const n = counts[t] || 0;
        const list = [];
        const cellW = row.length === 1 ? w - 0.6 : (w - 0.6) / 2;
        const x0 = -w / 2 + 0.3 + ci * cellW + 0.42;
        const maxShow = row.length === 1 ? 7 : 4;
        const step = n > 1 ? Math.min(0.3, (cellW - 0.85) / Math.min(n - 1, maxShow - 1)) : 0;
        for (let i = 0; i < n; i++) {
          const k = Math.min(i, maxShow - 1);
          const local = new THREE.Vector3(x0 + k * step, KOMADAI.h + 0.02 + (i >= maxShow ? 0.05 * (i - maxShow + 1) : 0), z);
          list.push(kd.localToWorld(local));
        }
        res[t] = { list, badge: n > 1 ? kd.localToWorld(new THREE.Vector3(x0 + Math.min(n - 1, maxShow - 1) * step + 0.42, KOMADAI.h + 0.5, z + 0.35)) : null, n };
      });
    });
    return res;
  }

  layoutHands(animate) {
    for (const b of this.badges) this.scene.remove(b);
    this.badges = [];
    const promises = [];
    for (let owner = 0; owner < 2; owner++) {
      const counts = {};
      for (const t in this.handObjs[owner]) counts[t] = this.handObjs[owner][t].length;
      const slots = this.handSlots(owner, counts);
      for (const t in this.handObjs[owner]) {
        const objs = this.handObjs[owner][t];
        objs.forEach((o, i) => {
          const target = slots[t].list[i];
          const yaw = this.yawFor(owner);
          if (animate && o.root.position.distanceTo(target) > 0.01) {
            const from = o.root.position.clone();
            promises.push(this.tween(250, (k) => {
              o.root.position.lerpVectors(from, target, easeInOut(k));
            }));
          } else o.root.position.copy(target);
          o.root.rotation.y = yaw;
          o.flip.rotation.z = 0;
          o.blob.visible = true;
        });
        const s = slots[t];
        if (s && s.badge) {
          if (!this.numTex[s.n]) this.numTex[s.n] = makeNumberTexture(s.n);
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.numTex[s.n], depthTest: false }));
          sp.scale.set(0.55, 0.55, 1);
          sp.position.copy(s.badge);
          sp.renderOrder = 10;
          this.scene.add(sp);
          this.badges.push(sp);
        }
      }
    }
    return Promise.all(promises);
  }

  // 局面全体を即座に反映
  setPosition(pos) {
    this.tweens.forEach((t) => t.finish && t.finish());
    this.tweens = [];
    for (const o of this.boardObjs) if (o) this.disposePiece(o);
    for (let s = 0; s < 2; s++) for (const t in this.handObjs[s]) this.handObjs[s][t].forEach((o) => this.disposePiece(o));
    this.boardObjs = new Array(81).fill(null);
    this.handObjs = [{}, {}];
    for (let i = 0; i < 81; i++) {
      const p = pos.board[i];
      if (!p) continue;
      const o = this.makePiece(Math.abs(p), p > 0 ? 0 : 1);
      this.placeOnBoard(o, i);
      this.boardObjs[i] = o;
    }
    for (let s = 0; s < 2; s++) for (let t = 1; t < 8; t++) {
      const n = pos.hands[s][t];
      if (!n) continue;
      this.handObjs[s][t] = [];
      for (let k = 0; k < n; k++) this.handObjs[s][t].push(this.makePiece(t, s));
    }
    this.selected = null;
    this.layoutHands(false);
  }

  // ---- トゥイーン ----
  tween(dur, fn) {
    return new Promise((resolve) => {
      const t = { start: performance.now(), dur, fn, resolve };
      t.finish = () => { fn(1); resolve(); };
      this.tweens.push(t);
    });
  }
  wait(ms) { return this.tween(ms, () => {}); }

  // 指し手のアニメーション（pos は指す前の局面）
  async animateMove(pos, m, sounds = {}) {
    const side = pos.side;
    const to = mTo(m);
    let o;
    let capObj = null;
    if (isDrop(m)) {
      const t = dropType(m);
      o = this.handObjs[side][t].pop();
      if (!this.handObjs[side][t].length) delete this.handObjs[side][t];
    } else {
      o = this.boardObjs[mFrom(m)];
      this.boardObjs[mFrom(m)] = null;
      capObj = this.boardObjs[to];
    }
    this.boardObjs[to] = o;
    this.clearSelectionLift();
    const start = o.root.position.clone();
    const end = this.sqWorld(to);
    const liftH = 0.9;
    // 持ち上げ
    o.blob.visible = true;
    await this.tween(170, (k) => {
      o.root.position.y = start.y + liftH * easeOut(k);
      o.blob.position.y = 0.006 - liftH * easeOut(k) + 0.0;
      o.blob.material.opacity = 0.75;
    });
    // 取られる駒は先に駒台へ
    let capP = null;
    if (capObj) {
      capP = this.flyToHand(capObj, side, sounds);
    }
    const mid = new THREE.Vector3().copy(o.root.position);
    const dist = Math.hypot(end.x - mid.x, end.z - mid.z);
    const dur = 260 + Math.min(dist, 14) * 22;
    const yaw0 = o.root.rotation.y, yaw1 = this.yawFor(side);
    const promoting = !!mProm(m);
    await this.tween(dur, (k) => {
      const e = easeInOut(k);
      o.root.position.x = mid.x + (end.x - mid.x) * e;
      o.root.position.z = mid.z + (end.z - mid.z) * e;
      o.root.position.y = mid.y + (end.y + liftH - mid.y) * e + Math.sin(Math.PI * k) * Math.min(1.2, dist * 0.08);
      o.blob.position.y = end.y - o.root.position.y + 0.006;
      o.root.rotation.y = yaw0 + (yaw1 - yaw0) * e;
      if (promoting) o.flip.rotation.z = Math.PI * e;
    });
    // パチッと置く
    await this.tween(85, (k) => {
      o.root.position.y = end.y + liftH * (1 - easeIn(k));
      o.blob.position.y = end.y - o.root.position.y + 0.006;
    });
    o.root.position.copy(end);
    o.blob.position.y = 0.006;
    if (promoting) { o.promoted = true; o.flip.rotation.z = Math.PI; }
    if (sounds.place) sounds.place();
    // 置いた衝撃の小さな揺れ
    this.tween(120, (k) => { o.tilt.rotation.z = Math.sin(k * Math.PI * 3) * 0.02 * (1 - k); });
    if (capP) await capP;
    await this.layoutHands(true);
  }

  async flyToHand(capObj, side, sounds) {
    const t = capObj.base;
    capObj.owner = side;
    const list = this.handObjs[side][t] || (this.handObjs[side][t] = []);
    list.push(capObj);
    const counts = {};
    for (const k in this.handObjs[side]) counts[k] = this.handObjs[side][k].length;
    const slots = this.handSlots(side, counts);
    const target = slots[t].list[list.length - 1];
    const s = capObj.root.position.clone();
    const yaw0 = capObj.root.rotation.y, yaw1 = this.yawFor(side);
    const fl0 = capObj.flip.rotation.z;
    capObj.promoted = false;
    await this.tween(520, (k) => {
      const e = easeInOut(k);
      capObj.root.position.lerpVectors(s, target, e);
      capObj.root.position.y += Math.sin(Math.PI * k) * 2.2;
      capObj.root.rotation.y = yaw0 + (yaw1 - yaw0) * e;
      capObj.flip.rotation.z = fl0 * (1 - e);
      capObj.blob.visible = k > 0.9;
    });
    capObj.blob.visible = true;
    if (sounds.capture) sounds.capture();
  }

  // ---- ハイライト ----
  buildHighlights() {
    const c = canvas(128, 128);
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 10, 64, 64, 70);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const glow = tex(c);
    const sq = canvas(128, 128);
    const sctx = sq.getContext('2d');
    sctx.fillStyle = 'rgba(255,255,255,0.5)';
    sctx.fillRect(6, 6, 116, 116);
    sctx.strokeStyle = 'rgba(255,255,255,1)';
    sctx.lineWidth = 8;
    sctx.strokeRect(8, 8, 112, 112);
    this.squareTex = tex(sq);
    this.glowTex = glow;
    this.hl = [];
    const geo = new THREE.PlaneGeometry(SW * 0.96, SD * 0.96);
    for (let i = 0; i < 81; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: glow, transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending }));
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      m.renderOrder = 2;
      this.scene.add(m);
      this.hl.push(m);
    }
    this.hlState = new Array(81).fill(null);
  }

  // marks: {sq: kind} kind = move | select | last | check | hint
  setMarks(marks) {
    this.marks = marks;
    const colors = {
      move: [0xffe9a0, 0.55, this.glowTex, true],
      select: [0x9fe0ff, 0.6, this.squareTex, true],
      last: [0xe0701a, 0.5, this.squareTex, false],
      check: [0xff2a10, 0.95, this.glowTex, true],
      hint: [0x1fa866, 0.75, this.squareTex, true],
      hint2: [0x1fa866, 0.5, this.squareTex, true],
    };
    for (let i = 0; i < 81; i++) {
      const k = marks[i];
      const m = this.hl[i];
      if (!k) { m.visible = false; continue; }
      const [col, op, map, pulse] = colors[k];
      m.material.color.setHex(col);
      m.material.map = map;
      m.material.blending = k === 'last' || k === 'hint' || k === 'hint2' ? THREE.NormalBlending : THREE.AdditiveBlending;
      m.material.needsUpdate = true;
      m.userData = { op, pulse };
      const p = this.sqWorld(i);
      m.position.set(p.x, TOP + 0.004, p.z);
      m.visible = true;
    }
  }

  setSelected(sel) {
    this.clearSelectionLift();
    this.selected = sel;
    let o = null;
    if (sel && sel.sq !== undefined) o = this.boardObjs[sel.sq];
    else if (sel && sel.hand) {
      const l = this.handObjs[sel.side][sel.type];
      o = l && l[l.length - 1];
    }
    if (o) { o.lift = 1; this.liftObj = o; }
  }
  clearSelectionLift() {
    if (this.liftObj) { this.liftObj.lift = 0; this.liftObj.tilt.position.y = this.liftObj.tilt.userData.baseY ?? this.liftObj.tilt.position.y; }
    this.liftObj = null;
  }

  // ---- 入力 ----
  bindInput() {
    const el = this.canvas;
    let down = null;
    el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    el.addEventListener('pointerup', (e) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 16) return;
      this.pick(e.clientX, e.clientY);
    });
  }

  pick(cx, cy) {
    if (this.mode !== 'game') return;
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    // 持ち駒（駒台）を先に判定：駒台の上面との交点から一番近い駒
    for (let k = 0; k < 2; k++) {
      const kd = this.komadai[k];
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(KOMADAI.h + 0.15));
      const hit = new THREE.Vector3();
      if (!this.raycaster.ray.intersectPlane(plane, hit)) continue;
      const local = kd.worldToLocal(hit.clone());
      if (Math.abs(local.x) > KOMADAI.w / 2 + 0.3 || Math.abs(local.z) > KOMADAI.d / 2 + 0.3) continue;
      const owner = k === 0 ? (this.flip ? 1 : 0) : (this.flip ? 0 : 1);
      let best = null, bd = 1.0;
      for (const t in this.handObjs[owner]) {
        for (const o of this.handObjs[owner][t]) {
          const d = Math.hypot(o.root.position.x - hit.x, o.root.position.z - hit.z);
          if (d < bd) { bd = d; best = +t; }
        }
      }
      if (best) { this.emit('hand', owner, best); return; }
      this.emit('none');
      return;
    }
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(TOP + 0.15));
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(plane, hit)) return;
    let c = Math.round(hit.x / SW + 4), r = Math.round(hit.z / SD + 4);
    if (c < 0 || c > 8 || r < 0 || r > 8) { this.emit('none'); return; }
    if (this.flip) { r = 8 - r; c = 8 - c; }
    this.emit('square', r * 9 + c);
  }

  // ---- カメラ ----
  setInsets(i) { this.insets = i; this.fitCamera(); }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fitCamera();
  }

  fitCamera() {
    if (this.mode === 'title') return;
    const cam = this.camera;
    const W = this.canvas.clientWidth || window.innerWidth, H = this.canvas.clientHeight || window.innerHeight;
    const ins = this.insets;
    const availW = W - ins.left - ins.right, availH = H - ins.top - ins.bottom;
    cam.clearViewOffset();
    const compact = H <= 520;
    const elev = THREE.MathUtils.degToRad(compact ? 64 : 57);
    const target = new THREE.Vector3(0, TOP - 1.0, 0.6);
    const dir = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev));
    const kx = BW / 2 + KOMADAI.w + 1.2;
    const pts = [
      [-BW / 2, TOP, -BD / 2], [BW / 2, TOP, -BD / 2], [-BW / 2, TOP, BD / 2], [BW / 2, TOP, BD / 2],
      [-BW / 2, LEG_H * 0.6, BD / 2], [BW / 2, LEG_H * 0.6, BD / 2],
      [kx, KOMADAI.h + 0.6, BD / 2 + 0.2], [kx, KOMADAI.h, BD / 2 - KOMADAI.d],
      [-kx, KOMADAI.h + 0.6, -BD / 2 - 0.2], [-kx, KOMADAI.h + 0.6, -BD / 2 + KOMADAI.d],
    ].map((p) => new THREE.Vector3(...p));
    const bbox = (d) => {
      cam.position.copy(target).addScaledVector(dir, d);
      cam.lookAt(target);
      cam.updateMatrixWorld();
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const p of pts) {
        const v = p.clone().project(cam);
        const sx = (v.x + 1) / 2 * W, sy = (1 - v.y) / 2 * H;
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      }
      return { x0, x1, y0, y1 };
    };
    let lo = 10, hi = 200;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const b = bbox(mid);
      if (b.x1 - b.x0 <= availW * 0.97 && b.y1 - b.y0 <= availH * 0.97) hi = mid; else lo = mid;
    }
    const b = bbox(hi);
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    const ax = ins.left + availW / 2, ay = ins.top + availH / 2;
    cam.setViewOffset(W, H, cx - ax, cy - ay, W, H);
    cam.updateProjectionMatrix();
  }

  setMode(mode) {
    this.mode = mode;
    if (mode === 'game') this.fitCamera();
    else { this.camera.clearViewOffset(); this.camera.updateProjectionMatrix(); }
  }

  update(now) {
    // トゥイーン
    const done = [];
    for (const t of this.tweens) {
      const k = Math.min(1, (now - t.start) / t.dur);
      t.fn(k);
      if (k >= 1) done.push(t);
    }
    if (done.length) {
      this.tweens = this.tweens.filter((t) => !done.includes(t));
      done.forEach((t) => t.resolve());
    }
    const s = now / 1000;
    // ハイライトの明滅
    for (const m of this.hl) {
      if (!m.visible) continue;
      const u = m.userData;
      m.material.opacity = u.pulse ? u.op * (0.75 + 0.25 * Math.sin(s * 4)) : u.op;
    }
    // 選択駒の浮き上がり
    if (this.liftObj) {
      const o = this.liftObj;
      if (o.tilt.userData.baseY === undefined) o.tilt.userData.baseY = o.tilt.position.y;
      o.tilt.position.y = o.tilt.userData.baseY + 0.22 + Math.sin(s * 5) * 0.03;
    }
    if (this.mode === 'title') {
      const a = s * 0.06;
      const R = 30;
      this.camera.position.set(Math.sin(a) * R, 15 + Math.sin(s * 0.2) * 1.5, Math.cos(a) * R);
      this.camera.lookAt(0, TOP - 1, 0);
    }
  }

  // スクリーン座標（UI 配置用）
  screenOf(sq) {
    const v = this.sqWorld(sq).project(this.camera);
    const W = this.canvas.clientWidth, H = this.canvas.clientHeight;
    return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H };
  }
}

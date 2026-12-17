// 効果音・BGM・環境音（すべて Web Audio API でその場で合成する自作音源）
export class Audio {
  constructor() {
    this.ctx = null;
    this.settings = { bgmOn: true, bgmVol: 0.5, seOn: true, seVol: 0.8 };
    this.bgmTimer = null;
    this.ambTimer = null;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    this.seBus = ctx.createGain();
    this.bgmBus = ctx.createGain();
    this.seBus.connect(this.master);
    this.bgmBus.connect(this.master);
    // リバーブ（合成インパルス応答）
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(3.2, 2.6);
    this.revGain = ctx.createGain();
    this.revGain.gain.value = 0.55;
    this.reverb.connect(this.revGain);
    this.revGain.connect(this.bgmBus);
    this.roomRev = ctx.createConvolver();
    this.roomRev.buffer = this.impulse(0.6, 4);
    const rg = ctx.createGain();
    rg.gain.value = 0.25;
    this.roomRev.connect(rg);
    rg.connect(this.seBus);
    this.noiseBuf = this.makeNoise(1.0);
    this.apply();
  }

  impulse(sec, decay) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  makeNoise(sec) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  setSettings(s) {
    Object.assign(this.settings, s);
    this.apply();
  }

  apply() {
    if (!this.ctx) return;
    const s = this.settings;
    const t = this.ctx.currentTime;
    this.seBus.gain.setTargetAtTime(s.seOn ? s.seVol : 0, t, 0.05);
    this.bgmBus.gain.setTargetAtTime(s.bgmOn ? s.bgmVol * 0.7 : 0, t, 0.3);
    if (s.bgmOn) this.startBGM(); else this.stopBGM();
  }

  // ---- 効果音 ----
  // 駒を置く「パチッ」
  pachi(strength = 1) {
    this.ensure();
    if (!this.ctx || !this.settings.seOn) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.005;
    // 高い打撃音（ノイズ）
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 2600 + Math.random() * 400; bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1.1 * strength, t + 0.001);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    src.connect(bp); bp.connect(g); g.connect(this.seBus); g.connect(this.roomRev);
    src.start(t, Math.random() * 0.5, 0.08);
    // 盤の胴鳴り（木の共鳴）
    for (const [f, a, d] of [[190, 0.55, 0.09], [420, 0.3, 0.06], [980, 0.18, 0.035]]) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f * (1 + Math.random() * 0.04), t);
      o.frequency.exponentialRampToValueAtTime(f * 0.8, t + d);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0, t);
      og.gain.linearRampToValueAtTime(a * strength, t + 0.002);
      og.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(og); og.connect(this.seBus); og.connect(this.roomRev);
      o.start(t); o.stop(t + d + 0.02);
    }
  }

  // 駒台に置く小さな音
  komadai() { this.pachi(0.35); }

  // 選択音
  tick() {
    this.ensure();
    if (!this.ctx || !this.settings.seOn) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'triangle'; o.frequency.value = 1500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    o.connect(g); g.connect(this.seBus);
    o.start(t); o.stop(t + 0.06);
  }

  // 王手・終局などの合図（拍子木風）
  hyoshigi(times = 2) {
    this.ensure();
    if (!this.ctx || !this.settings.seOn) return;
    for (let i = 0; i < times; i++) this.woodBlock(this.ctx.currentTime + i * 0.22, 1150, 0.5, this.seBus);
  }

  woodBlock(t, f, amp, bus) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 0.92, t + 0.15);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(g); g.connect(bus); g.connect(this.roomRev);
    o.start(t); o.stop(t + 0.3);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = f * 1.6; bp.Q.value = 8;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(amp * 0.8, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    src.connect(bp); bp.connect(ng); ng.connect(bus);
    src.start(t, Math.random() * 0.5, 0.05);
  }

  // ---- BGM：琴風の撥弦音を陰旋法でゆっくり奏でる ----
  pluck(t, freq, amp, dest) {
    const ctx = this.ctx;
    // Karplus-Strong 風に合成したバッファ
    const sr = ctx.sampleRate;
    const dur = 3.2;
    const len = Math.floor(sr * dur);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const period = Math.max(2, Math.round(sr / freq));
    const ring = new Float32Array(period);
    for (let i = 0; i < period; i++) ring[i] = (Math.random() * 2 - 1) * 0.8;
    let idx = 0, prev = 0;
    const decay = 0.996 - Math.min(0.01, freq / 120000);
    for (let i = 0; i < len; i++) {
      const cur = ring[idx];
      const nxt = (cur + prev) * 0.5 * decay;
      prev = cur;
      ring[idx] = nxt;
      d[i] = cur;
      idx = (idx + 1) % period;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 2400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    src.connect(lp); lp.connect(g); g.connect(dest); g.connect(this.reverb);
    src.start(t);
  }

  startBGM() {
    if (!this.ctx || this.bgmTimer || this.bgmOff) return;
    // 陰旋法（都節）: D Eb G A Bb
    const base = 146.83;
    const scale = [0, 1, 5, 7, 8, 12, 13, 17, 19, 20, 24];
    const fr = (n) => base * Math.pow(2, n / 12);
    let next = this.ctx.currentTime + 0.5;
    let degree = 5;
    const schedule = () => {
      const ctx = this.ctx;
      if (!ctx) return;
      while (next < ctx.currentTime + 2.5) {
        // 小さなフレーズ: 3〜6音、間をたっぷり取る
        const notes = 3 + ((Math.random() * 4) | 0);
        let t = next;
        for (let i = 0; i < notes; i++) {
          degree = Math.max(2, Math.min(scale.length - 1, degree + [-2, -1, -1, 1, 1, 2][(Math.random() * 6) | 0]));
          const amp = 0.22 + Math.random() * 0.1;
          this.pluck(t, fr(scale[degree]), amp, this.bgmBus);
          if (Math.random() < 0.25) this.pluck(t + 0.09, fr(scale[degree] + 12), amp * 0.35, this.bgmBus); // 後押し
          t += [0.45, 0.6, 0.9, 1.2][(Math.random() * 4) | 0];
        }
        // 低音の合いの手
        if (Math.random() < 0.6) this.pluck(next, fr(scale[(Math.random() * 3) | 0] - 12), 0.2, this.bgmBus);
        next = t + 2.5 + Math.random() * 3.5;
      }
    };
    schedule();
    this.bgmTimer = setInterval(schedule, 800);
    this.startAmbience();
  }

  stopBGM() {
    if (this.bgmTimer) clearInterval(this.bgmTimer);
    this.bgmTimer = null;
    if (this.ambTimer) clearTimeout(this.ambTimer);
    this.ambTimer = null;
  }

  // ---- 環境音：遠くの鹿威し ----
  shishiodoshi() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.05;
    const dist = ctx.createGain();
    dist.gain.value = 0.55;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1800;
    dist.connect(lp); lp.connect(this.bgmBus);
    const wet = ctx.createGain();
    wet.gain.value = 1.2;
    dist.connect(wet); wet.connect(this.reverb);
    // 竹が石を打つ「カコーン」：高めの打撃 + 中空の共鳴
    const knock = (tt, f, amp) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f * 1.04, tt);
      o.frequency.exponentialRampToValueAtTime(f, tt + 0.05);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, tt);
      g.gain.linearRampToValueAtTime(amp, tt + 0.003);
      g.gain.exponentialRampToValueAtTime(0.001, tt + 0.7);
      o.connect(g); g.connect(dist);
      o.start(tt); o.stop(tt + 0.8);
      const o2 = ctx.createOscillator();
      o2.type = 'sine';
      o2.frequency.value = f * 2.76;
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(amp * 0.35, tt);
      g2.gain.exponentialRampToValueAtTime(0.001, tt + 0.25);
      o2.connect(g2); g2.connect(dist);
      o2.start(tt); o2.stop(tt + 0.3);
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = f * 3; bp.Q.value = 3;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(amp * 0.6, tt);
      ng.gain.exponentialRampToValueAtTime(0.001, tt + 0.03);
      src.connect(bp); bp.connect(ng); ng.connect(dist);
      src.start(tt, Math.random() * 0.5, 0.04);
    };
    knock(t, 620, 0.45);   // カ
    knock(t + 0.13, 560, 0.3); // コーン（跳ね返り）
    // 水の滴り
    for (let i = 0; i < 5; i++) {
      const tt = t + 0.6 + Math.random() * 1.2;
      const o = ctx.createOscillator();
      o.type = 'sine';
      const f = 1400 + Math.random() * 900;
      o.frequency.setValueAtTime(f, tt);
      o.frequency.exponentialRampToValueAtTime(f * 1.6, tt + 0.04);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.03, tt);
      g.gain.exponentialRampToValueAtTime(0.0005, tt + 0.06);
      o.connect(g); g.connect(dist);
      o.start(tt); o.stop(tt + 0.08);
    }
  }

  startAmbience() {
    if (this.ambTimer) return;
    const loop = () => {
      this.ambTimer = setTimeout(() => {
        if (this.settings.bgmOn) this.shishiodoshi();
        this.ambTimer = null;
        loop();
      }, 25000 + Math.random() * 35000);
    };
    // 最初は少し早めに一度鳴らす
    this.ambTimer = setTimeout(() => { this.shishiodoshi(); this.ambTimer = null; loop(); }, 9000);
  }
}

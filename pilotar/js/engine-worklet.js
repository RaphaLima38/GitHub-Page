// Síntese física de um motor boxer de 6 cilindros, aspirado (estilo 911 GT3 RS).
// - Cada cilindro solta um pulso de pressão no escape na ordem 1-6-2-4-3-5, alternando bancadas.
//   Cada combustão varia um pouco (como num motor real), o que tira o som "perfeito demais".
// - Tubos de escape são guias de onda com reflexão; coletor com cruzamento; abafador com ressonâncias.
// - Admissão: ruído pulsado pelas aspirações passando por um ressonador afinado pelo giro
//   (o "uivo" de admissão que cresce acima de ~5.000 rpm).
// - Carga alta = som cheio e rasgado; sem carga = oco, com estalos, pipocos e estouros graves.
// - Mensagens: { shift } corta a ignição na troca; { blip } dá a acelerada do PDK na redução;
//   { pop } dispara estalos no escape.

class Biquad {
  constructor() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.x1 = 0; this.x2 = 0; this.y1 = 0; this.y2 = 0; }
  set(type, f, q, fs) {
    const w = 2 * Math.PI * Math.min(f, fs * 0.45) / fs, c = Math.cos(w), s = Math.sin(w), a = s / (2 * q);
    let b0, b1, b2; const a0 = 1 + a;
    if (type === 'bp') { b0 = a; b1 = 0; b2 = -a; }
    else if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; }
    else { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = -2 * c / a0; this.a2 = (1 - a) / a0;
    return this;
  }
  run(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y;
  }
}
class Pipe {           // tubo: linha de atraso com reflexão amortecida na ponta aberta
  constructor(len) { this.buf = new Float32Array(len + 2); this.n = len; this.i = 0; this.lp = 0; }
  run(x, refl, damp) {
    const out = this.buf[this.i];
    this.lp += (out - this.lp) * damp;
    this.buf[this.i] = x + this.lp * refl; this.i = (this.i + 1) % this.n;
    return out;
  }
}
class Resonator {      // ressonador de atraso fracionário (afinação contínua)
  constructor(max) { this.buf = new Float32Array(max); this.n = max; this.w = 0; }
  run(x, delay, fb) {
    let r = this.w - delay; while (r < 0) r += this.n;
    const i = Math.floor(r), f = r - i, a = this.buf[i % this.n], b = this.buf[(i + 1) % this.n];
    const y = a + (b - a) * f;
    this.buf[this.w] = x + y * fb; this.w = (this.w + 1) % this.n;
    return y;
  }
}

class EngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 900, minValue: 0, maxValue: 11000, automationRate: 'k-rate' },
      { name: 'load', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'volume', defaultValue: 0.8, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
    ];
  }
  constructor(opts) {
    super();
    const fs = this.fs = sampleRate, seed = (opts && opts.processorOptions && opts.processorOptions.seed) || 1;
    let s = seed * 9301 + 49297; this.rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
    this.phase = 0;
    this.cyl = [0, 1, 2, 3, 4, 5].map(k => ({ off: k / 6, bank: k % 2, amp: 0.97 + this.rand() * 0.06, jit: (this.rand() - 0.5) * 0.002, v: 1, jn: 0, cut: false }));
    const c = 343;
    this.pipes = [new Pipe(Math.round(0.97 / c * fs)), new Pipe(Math.round(1.0 / c * fs))];
    this.cross = new Pipe(Math.round(0.35 / c * fs));
    this.muf = [new Biquad().set('bp', 125, 1.1, fs), new Biquad().set('bp', 310, 1.4, fs), new Biquad().set('bp', 760, 1.8, fs), new Biquad().set('bp', 2300, 2.2, fs)];
    this.mufW = [0.32, 0.3, 0.22, 0.1];
    this.body = new Biquad().set('lp', 4200, 0.7, fs);
    this.out = new Biquad().set('lp', 6000, 0.6, fs);
    this.hp = new Biquad().set('hp', 28, 0.7, fs);
    this.intakeHP = new Biquad().set('hp', 300, 0.7, fs);
    this.intakeLP = new Biquad().set('lp', 3800, 0.7, fs);
    this.plenum = new Resonator(4096);
    this.mech = new Biquad().set('bp', 5200, 2.5, fs);
    this.boom = new Biquad().set('bp', 72, 3.5, fs);
    this.boomHi = new Biquad().set('bp', 210, 2, fs);
    this.pops = []; this.loadS = 0; this.rpmS = 900; this.cutT = 0; this.blipT = 0; this.brightF = 0;
    this.port.onmessage = e => {
      const d = e.data;
      if (d.pop) for (let i = 0; i < 2 + Math.floor(this.rand() * 4 * d.pop); i++) this.pops.push({ t: this.rand() * 0.2 * fs, a: (0.6 + this.rand() * 0.9) * d.pop, bank: this.rand() < 0.5 ? 0 : 1, big: this.rand() < 0.35 * d.pop });
      if (d.shift) this.cutT = Math.round(0.05 * fs);
      if (d.blip) this.blipT = Math.round(0.13 * fs);
    };
  }
  process(_, outputs, P) {
    const out = outputs[0][0]; if (!out) return true;
    const fs = this.fs, N = out.length, vol = P.volume[0], rpmT = P.rpm[0], loadT = P.load[0];
    for (let n = 0; n < N; n++) {
      this.rpmS += (rpmT - this.rpmS) * 0.0025;
      this.loadS += (loadT - this.loadS) * 0.0015;
      let load = this.loadS;
      if (this.blipT > 0) { this.blipT--; load = Math.max(load, 0.85); }
      if (this.cutT > 0) { this.cutT--; load = 0.02; }
      const rpm = this.rpmS, prev = this.phase;
      this.phase += rpm / 120 / fs; if (this.phase >= 1) this.phase -= 1;
      const limiter = rpm > 8850 && load > 0.4;
      let inL = 0, inR = 0, boomIn = 0;
      for (const c of this.cyl) {
        let local = this.phase - c.off - c.jit - c.jn; local -= Math.floor(local);
        let lp = prev - c.off - c.jit - c.jn; lp -= Math.floor(lp);
        if (local < lp) {                       // começo de um novo ciclo deste cilindro
          c.cut = limiter && this.rand() < 0.55;
          c.v = 0.88 + this.rand() * 0.24;     // cada combustão um pouco diferente
          c.jn = (this.rand() - 0.5) * 0.0025 * (1.2 - load);
        }
        if (local < 0.3) {
          const x = local / 0.3;
          const blow = Math.exp(-x * 9) * (1 - Math.exp(-x * 160));
          const tail = Math.sin(Math.PI * x) * 0.18;
          const comb = c.cut ? 0.12 : 0.28 + load * 1.05;
          const noise = (this.rand() - 0.5) * (0.25 + load * 0.35) * blow;
          const p = (blow * 1.3 + tail + noise) * comb * c.amp * c.v;
          if (c.bank) inR += p; else inL += p;
        }
      }
      // estalos, pipocos e estouros no escape
      for (let i = this.pops.length - 1; i >= 0; i--) {
        const p = this.pops[i]; p.t--;
        const len = (p.big ? 0.012 : 0.006) * fs;
        if (p.t < 0 && p.t > -len) {
          const env = Math.exp(p.t / ((p.big ? 0.004 : 0.0016) * fs));
          const v = (this.rand() - 0.5) * 2.4 * p.a * env;
          if (p.bank) inR += v; else inL += v;
          if (p.big) boomIn += v * 3;
        } else if (p.t <= -len) this.pops.splice(i, 1);
      }
      const refl = -0.42, damp = 0.3 + load * 0.25;
      const eL = this.pipes[0].run(inL, refl, damp), eR = this.pipes[1].run(inR, refl, damp);
      const x = this.cross.run((eL + eR) * 0.5, -0.4, 0.5);
      const col = eL + eR + x * 0.25;
      let m = 0; for (let k = 0; k < 4; k++) m += this.muf[k].run(col) * this.mufW[k];
      const ex = this.body.run(col) * 1.15 + m * 0.9;
      // admissão: pulsos de aspiração num ressonador afinado em 2× a frequência de ignição
      const fire = Math.max(30, rpm / 20);
      const asp = Math.max(0, Math.sin(this.phase * 6 * 2 * Math.PI + 1.3));
      const iN = (this.rand() - 0.5) * (0.35 + asp * 0.9);
      const pl = this.plenum.run(this.intakeHP.run(iN) * 0.06, fs / (fire * 2), 0.82 + load * 0.1);
      const howl = Math.min(1, Math.max(0, (rpm - 3800) / 4500));
      const intake = this.intakeLP.run(pl) * (0.15 + load * 0.85) * (0.25 + howl * 0.9);
      const mech = this.mech.run((this.rand() - 0.5) * Math.max(0, Math.sin(this.phase * 24 * Math.PI))) * 0.05 * (rpm / 9000);
      const drive = 1.1 + load * 2.6 + rpm / 9000;
      let y = Math.tanh((ex + intake) * drive) / Math.tanh(drive) + mech;
      const bright = 1800 + load * 4200 + rpm * 0.45;
      if (Math.abs(bright - this.brightF) > 120) { this.out.set('lp', bright, 0.65, fs); this.brightF = bright; }
      y = this.hp.run(this.out.run(y));
      // estouro grave (vem depois da distorção para manter o peso)
      const b = this.boom.run(boomIn) * 2.2 + this.boomHi.run(boomIn) * 0.8;
      out[n] = (y * 0.55 + Math.tanh(b) * 0.5) * vol;
    }
    for (let ch = 1; ch < outputs[0].length; ch++) outputs[0][ch].set(out);
    return true;
  }
}
registerProcessor('boxer-six', EngineProcessor);

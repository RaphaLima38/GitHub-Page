// Síntese física de um motor boxer de 6 cilindros, aspirado (estilo 911 GT3 RS).
// Cada cilindro solta um pulso de pressão no escapamento na ordem de ignição 1-6-2-4-3-5,
// alternando entre as duas bancadas. Cada bancada tem um tubo (guia de onda com reflexão),
// os tubos se juntam no coletor, passam pelo abafador (ressonâncias) e saem pela ponteira.
// A admissão é ruído modulado pelos ciclos de aspiração. Carga alta = som cheio e rasgado;
// sem carga = som oco, com estalos e pipocos.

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

// tubo do escapamento: linha de atraso com reflexão amortecida na ponta aberta
class Pipe {
  constructor(len) { this.buf = new Float32Array(len + 2); this.n = len; this.i = 0; this.lp = 0; }
  run(x, refl, damp) {
    const out = this.buf[this.i];
    this.lp += (out - this.lp) * damp;
    const y = x + this.lp * refl;
    this.buf[this.i] = y; this.i = (this.i + 1) % this.n;
    return out;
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
    this.phase = 0;                                  // 0..1 = um ciclo de 720° do virabrequim
    // ordem de ignição boxer 6: 1(E) 6(D) 2(E) 4(D) 3(E) 5(D) → bancadas alternadas, a cada 120°
    this.cyl = [0, 1, 2, 3, 4, 5].map(k => ({ off: k / 6, bank: k % 2, amp: 0.97 + this.rand() * 0.06, jit: (this.rand() - 0.5) * 0.002, fired: false, cut: false }));
    // tubos de escape (comprimentos diferentes por bancada = caráter)
    const c = 343;
    this.pipes = [new Pipe(Math.round(0.97 / c * fs)), new Pipe(Math.round(1.0 / c * fs))];
    this.cross = new Pipe(Math.round(0.35 / c * fs));
    // abafador e ponteira: ressonâncias
    this.muf = [new Biquad().set('bp', 125, 1.1, fs), new Biquad().set('bp', 310, 1.4, fs), new Biquad().set('bp', 760, 1.8, fs), new Biquad().set('bp', 2300, 2.2, fs)];
    this.mufW = [0.32, 0.3, 0.22, 0.1];
    this.body = new Biquad().set('lp', 4200, 0.7, fs);
    this.out = new Biquad().set('lp', 6000, 0.6, fs);
    this.hp = new Biquad().set('hp', 28, 0.7, fs);
    this.intakeBP = new Biquad().set('bp', 1350, 1.3, fs);
    this.intakeBP2 = new Biquad().set('bp', 520, 1.1, fs);
    this.mech = new Biquad().set('bp', 5200, 2.5, fs);
    this.env = new Float32Array(2);                  // pressão atual de cada bancada
    this.pops = []; this.lastLoad = 0; this.loadS = 0; this.rpmS = 900; this.cutT = 0; this.brightF = 0;
    this.port.onmessage = e => {
      const d = e.data;
      if (d.pop) for (let i = 0; i < 2 + Math.floor(this.rand() * 4 * d.pop); i++) this.pops.push({ t: this.rand() * 0.18 * fs, a: (0.6 + this.rand() * 0.9) * d.pop, bank: this.rand() < 0.5 ? 0 : 1 });
      if (d.shift) this.cutT = Math.round(0.055 * fs);
    };
  }
  process(_, outputs, P) {
    const out = outputs[0][0]; if (!out) return true;
    const fs = this.fs, N = out.length, vol = P.volume[0];
    const rpmT = P.rpm[0], loadT = P.load[0];
    for (let n = 0; n < N; n++) {
      this.rpmS += (rpmT - this.rpmS) * 0.0025;
      this.loadS += (loadT - this.loadS) * 0.0015;
      const rpm = this.rpmS, load = this.cutT > 0 ? 0.02 : this.loadS;
      if (this.cutT > 0) this.cutT--;
      const prev = this.phase;
      this.phase += rpm / 120 / fs; if (this.phase >= 1) this.phase -= 1;
      // corte do limitador: perto de 9.000 rpm pula ignições
      const limiter = rpm > 8850 && load > 0.4;
      let inL = 0, inR = 0;
      for (const c of this.cyl) {
        let local = this.phase - c.off - c.jit; local -= Math.floor(local);
        let lp = prev - c.off - c.jit; lp -= Math.floor(lp);
        if (local < lp) { c.cut = limiter && this.rand() < 0.55; }       // novo ciclo deste cilindro
        // abertura da válvula de escape: ~0..0,3 do ciclo; pulso de descarga com ataque rápido
        if (local < 0.3) {
          const x = local / 0.3;
          const blow = Math.exp(-x * 9) * (1 - Math.exp(-x * 160));
          const tail = Math.sin(Math.PI * x) * 0.18;
          const comb = c.cut ? 0.12 : 0.28 + load * 1.05;
          const noise = (this.rand() - 0.5) * (0.25 + load * 0.35) * blow;
          const p = (blow * 1.3 + tail + noise) * comb * c.amp;
          if (c.bank) inR += p; else inL += p;
        }
      }
      // estalos e pipocos no escape (sem carga)
      for (let i = this.pops.length - 1; i >= 0; i--) {
        const p = this.pops[i]; p.t--;
        if (p.t < 0 && p.t > -0.006 * fs) { const v = (this.rand() - 0.5) * 2.4 * p.a * Math.exp(p.t / (0.0016 * fs)); if (p.bank) inR += v; else inL += v; }
        else if (p.t <= -0.006 * fs) this.pops.splice(i, 1);
      }
      // tubos e coletor (cruzamento entre bancadas)
      const refl = -0.42, damp = 0.3 + load * 0.25;
      const eL = this.pipes[0].run(inL, refl, damp), eR = this.pipes[1].run(inR, refl, damp);
      const x = this.cross.run((eL + eR) * 0.5, -0.4, 0.5);
      let col = eL + eR + x * 0.25;
      // abafador
      let m = 0; for (let k = 0; k < 4; k++) m += this.muf[k].run(col) * this.mufW[k];
      let ex = this.body.run(col) * 1.15 + m * 0.9;
      // admissão: ruído modulado pelas aspirações (meio ciclo deslocado), mais forte acelerando
      const ip = Math.sin(this.phase * 6 * 2 * Math.PI + 1.3);
      const intakeN = (this.rand() - 0.5) * (0.4 + 0.6 * Math.max(0, ip));
      const intake = (this.intakeBP.run(intakeN) * 0.9 + this.intakeBP2.run(intakeN) * 0.5) * (0.05 + load * 0.55) * Math.min(1, rpm / 4000);
      // ruído mecânico (comando de válvulas)
      const mech = this.mech.run((this.rand() - 0.5) * Math.max(0, Math.sin(this.phase * 24 * Math.PI))) * 0.05 * (rpm / 9000);
      // distorção/"rasgado" com carga e brilho que abre com giro e acelerador
      const drive = 1.1 + load * 2.6 + rpm / 9000;
      let y = Math.tanh((ex + intake) * drive) / Math.tanh(drive) + mech;
      const bright = 1800 + load * 4200 + rpm * 0.45;
      if (Math.abs(bright - this.brightF) > 120) { this.out.set('lp', bright, 0.65, fs); this.brightF = bright; }
      y = this.hp.run(this.out.run(y));
      out[n] = y * vol * 0.55;
    }
    for (let ch = 1; ch < outputs[0].length; ch++) outputs[0][ch].set(out);
    return true;
  }
}
registerProcessor('boxer-six', EngineProcessor);

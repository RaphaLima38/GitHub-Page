// Som do motor e dos pneus, gerado em tempo real (AudioWorklet).
//
// MOTOR — boxer 6 cilindros aspirado (estilo 911 GT3 RS), por síntese de ordens:
// o som de um motor é formado por "ordens", frequências múltiplas de meia rotação do virabrequim.
// Num 6 cilindros a ordem dominante é a 3ª (frequência de ignição = rpm/20) e suas harmônicas
// (6ª, 9ª...); as meias-ordens (1,5ª; 4,5ª...) dão o "borbulhar" do boxer. Cada ordem é um seno
// cuja amplitude depende do giro, da carga e de um envelope espectral fixo (ressonâncias do
// escapamento, abafador e ponteira). As ordens passam pelas ressonâncias conforme o giro sobe,
// como num carro real. Por cima: textura de combustão (cada explosão um pouco diferente),
// uivo de admissão, ruído mecânico, estalos e estouros. Sem distorção pesada.
//
// PNEUS — modelo "gruda-solta" (stick-slip): a borracha gruda e escorrega centenas de vezes por
// segundo; cada escorregão excita os modos de vibração do pneu (guincho), mais um ronco grave
// de borracha raspando no asfalto.

const TAU = Math.PI * 2;
const SINE = new Float32Array(4097); for (let i = 0; i <= 4096; i++) SINE[i] = Math.sin(i / 4096 * TAU);
const sin1 = p => { const x = (p - Math.floor(p)) * 4096, i = x | 0; return SINE[i] + (SINE[i + 1] - SINE[i]) * (x - i); }; // p em ciclos

class Biquad {
  constructor() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.x1 = 0; this.x2 = 0; this.y1 = 0; this.y2 = 0; }
  set(type, f, q, fs) {
    const w = TAU * Math.min(f, fs * 0.45) / fs, c = Math.cos(w), s = Math.sin(w), a = s / (2 * q);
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

// envelope espectral do sistema de escape (ganho em função da frequência, Hz)
const peak = (f, fc, w) => { const d = Math.log2(f / fc) / w; return Math.exp(-d * d); };
function exhaustGain(f, load, rpm) {
  const res = 0.5 + 0.8 * peak(f, 58, 0.7) + 1.25 * peak(f, 135, 0.55) + 0.9 * peak(f, 330, 0.5) + 0.7 * peak(f, 820, 0.45) + 0.45 * peak(f, 1900, 0.5) + 0.25 * peak(f, 3600, 0.5);
  const lpF = 1500 + 3800 * load + rpm * 0.25;                    // brilho abre com carga e giro
  const lp = 1 / (1 + Math.pow(f / lpF, 2.6));
  const hp = f < 32 ? Math.pow(f / 32, 2) : 1;
  return res * lp * hp;
}

const ORDERS = []; for (let k = 1; k <= 54; k++) ORDERS.push(k * 0.5);   // 0,5ª até 27ª ordem
function baseOrder(o) {
  if (Math.abs(o / 3 - Math.round(o / 3)) < 1e-6) return 1 / (1 + (o / 3 - 1) * 0.42);       // ignição e harmônicas
  if (Math.abs(o / 1.5 - Math.round(o / 1.5)) < 1e-6) return 0.16 / (1 + o / 8);              // meias-ordens do boxer
  return 0.05 / (1 + o / 5);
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
    this.n = ORDERS.length;
    this.ph = new Float64Array(this.n);                          // fase de cada ordem (ciclos)
    this.amp = new Float32Array(this.n); this.ampT = new Float32Array(this.n);
    this.jit = new Float32Array(this.n).fill(1); this.jitT = new Float32Array(this.n).fill(1);
    this.base = Float32Array.from(ORDERS, baseOrder);
    this.cycle = 0; this.crank = 0; this.ctr = 0;
    this.rpmS = 900; this.loadS = 0; this.cutT = 0; this.blipT = 0; this.limGate = 1;
    // textura de combustão: ruído modulado pelos disparos, nas ressonâncias do escape
    this.cn = [new Biquad().set('bp', 330, 1.2, fs), new Biquad().set('bp', 820, 1.4, fs), new Biquad().set('bp', 1900, 1.6, fs)];
    this.cnV = new Float32Array(6).fill(1);
    // admissão
    this.ib = [new Biquad().set('bp', 1250, 2.2, fs), new Biquad().set('bp', 2400, 2.5, fs)];
    this.mech = new Biquad().set('bp', 5200, 3, fs);
    this.boom = new Biquad().set('bp', 70, 3.5, fs); this.boom2 = new Biquad().set('bp', 190, 2.2, fs); this.crack = new Biquad().set('bp', 2600, 1.2, fs);
    this.dc = new Biquad().set('hp', 22, 0.7, fs);
    this.pops = [];
    this.port.onmessage = e => {
      const d = e.data;
      if (d.pop) for (let i = 0; i < 2 + Math.floor(this.rand() * 4 * d.pop); i++) this.pops.push({ t: this.rand() * 0.22 * fs, a: (0.5 + this.rand() * 0.8) * d.pop, big: this.rand() < 0.35 * d.pop });
      if (d.shift) this.cutT = Math.round(0.055 * fs);
      if (d.blip) this.blipT = Math.round(0.14 * fs);
    };
  }
  retarget(rpm, load) {
    // recalcula as amplitudes-alvo das ordens (a cada 64 amostras)
    const f1 = rpm / 60, onLoad = 0.3 + 0.7 * load, bright = 0.45 + 0.55 * load;   // ordem 1 = uma volta do virabrequim
    for (let k = 0; k < this.n; k++) {
      const o = ORDERS[k], f = o * f1;
      if (f > this.fs * 0.45) { this.ampT[k] = 0; continue; }
      const fire = Math.abs(o / 3 - Math.round(o / 3)) < 1e-6;
      let a = this.base[k] * exhaustGain(f, load, rpm);
      a *= fire ? (o <= 6 ? onLoad : onLoad * (0.6 + 0.4 * bright)) : (0.6 + 0.6 * (1 - load));   // sem carga: mais "oco"
      this.ampT[k] = a;
    }
  }
  process(_, outputs, P) {
    const out = outputs[0][0]; if (!out) return true;
    const fs = this.fs, N = out.length, vol = P.volume[0], rpmT = P.rpm[0], loadT = P.load[0];
    for (let i = 0; i < N; i++) {
      this.rpmS += (rpmT - this.rpmS) * 0.003;
      this.loadS += (loadT - this.loadS) * 0.002;
      let load = this.loadS;
      if (this.blipT > 0) { this.blipT--; load = Math.max(load, 0.9); }
      if (this.cutT > 0) { this.cutT--; load = 0.03; }
      const rpm = this.rpmS, f1 = rpm / 60;
      if ((this.ctr++ & 63) === 0) this.retarget(rpm, load);
      // ciclo do motor (720°): sorteia a variação de cada combustão e o corte do limitador
      const prevCrank = this.crank; this.crank += rpm / 120 / fs;          // ciclo completo do motor = 720°
      if (Math.floor(this.crank * 6) !== Math.floor(prevCrank * 6)) {
        const cyl = Math.floor(this.crank * 6) % 6;
        this.cnV[cyl] = 0.8 + this.rand() * 0.4;
        const lim = rpm > 8850 && load > 0.4 && this.rand() < 0.5;
        this.limTarget = lim ? 0.25 : 1;
        for (let k = 0; k < this.n; k++) this.jitT[k] = 1 + (this.rand() - 0.5) * (Math.abs(ORDERS[k] / 3 - Math.round(ORDERS[k] / 3)) < 1e-6 ? 0.08 : 0.35);
      }
      this.limGate += ((this.limTarget ?? 1) - this.limGate) * 0.004;
      // ordens
      let tone = 0;
      for (let k = 0; k < this.n; k++) {
        this.amp[k] += (this.ampT[k] - this.amp[k]) * 0.002;
        this.jit[k] += (this.jitT[k] - this.jit[k]) * 0.0015;
        const a = this.amp[k] * this.jit[k]; if (a < 1e-5) continue;
        this.ph[k] += ORDERS[k] * f1 / fs;
        tone += a * sin1(this.ph[k]);
      }
      tone *= 0.16;
      // textura de combustão: pulsos de ruído em cada disparo (a cada 120° = 1/6 do ciclo)
      const pos = this.crank * 6, frac = pos - Math.floor(pos), cyl = Math.floor(pos) % 6;
      const pulse = Math.exp(-frac * 7) * this.cnV[cyl];
      const nz = (this.rand() - 0.5) * pulse;
      const tex = (this.cn[0].run(nz) * 0.9 + this.cn[1].run(nz) * 0.7 + this.cn[2].run(nz) * 0.45) * (0.05 + 0.2 * load) * Math.min(1, 0.4 + rpm / 6000);
      // admissão: chiado aspirado que cresce em giro alto com carga
      const howl = Math.max(0, Math.min(1, (rpm - 4200) / 4300)) * load;
      const inz = (this.rand() - 0.5) * (0.6 + 0.4 * Math.sin(this.crank * 6 * TAU));
      const intake = (this.ib[0].run(inz) * 0.6 + this.ib[1].run(inz) * 0.35) * (0.02 + howl * 0.22);
      const mech = this.mech.run((this.rand() - 0.5) * (Math.sin(this.crank * 12 * TAU) > 0.6 ? 1 : 0.15)) * 0.025 * (rpm / 9000);
      // estalos e estouros (sem carga)
      let pop = 0, boomIn = 0;
      for (let j = this.pops.length - 1; j >= 0; j--) {
        const p = this.pops[j]; p.t--;
        const len = (p.big ? 0.02 : 0.008) * fs;
        if (p.t < 0 && p.t > -len) { const env = Math.exp(p.t / ((p.big ? 0.005 : 0.0018) * fs)); const v = (this.rand() - 0.5) * p.a * env; pop += v; if (p.big) boomIn += v; }
        else if (p.t <= -len) this.pops.splice(j, 1);
      }
      const pops = this.crack.run(pop) * 1.6 + this.boom.run(boomIn) * 4 + this.boom2.run(boomIn) * 1.5;
      let y = (tone + tex) * this.limGate + intake + mech + pops;
      y = this.dc.run(y);
      y = Math.tanh(y * 1.1) * 0.95;                      // só uma proteção suave, sem distorcer
      out[i] = y * vol * 1.15;
    }
    for (let ch = 1; ch < outputs[0].length; ch++) outputs[0][ch].set(out);
    return true;
  }
}
registerProcessor('boxer-six', EngineProcessor);

// ---------------------------------------------------------------- pneus (stick-slip)
class TireProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'slip', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },      // quanto o pneu escorrega
      { name: 'speed', defaultValue: 0, minValue: 0, maxValue: 100, automationRate: 'k-rate' },   // m/s
      { name: 'lock', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },      // roda travada (freio de mão)
      { name: 'surface', defaultValue: 1, minValue: 0.5, maxValue: 1.5, automationRate: 'k-rate' },
    ];
  }
  constructor(opts) {
    super();
    const fs = this.fs = sampleRate, seed = (opts && opts.processorOptions && opts.processorOptions.seed) || 7;
    let s = seed * 7919 + 104729; this.rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
    this.modes = [new Biquad(), new Biquad(), new Biquad()]; this.modeF = [0, 0, 0];
    this.tex = new Biquad().set('bp', 1700, 0.9, fs);
    this.rum = new Biquad().set('lp', 380, 0.8, fs); this.rum2 = new Biquad().set('bp', 160, 1.2, fs);
    this.out = new Biquad().set('lp', 5200, 0.7, fs);
    this.next = 0; this.slipS = 0; this.lockS = 0; this.wob = 0; this.wobT = 0; this.ctr = 0;
  }
  process(_, outputs, P) {
    const out = outputs[0][0]; if (!out) return true;
    const fs = this.fs, N = out.length, slipT = P.slip[0], spd = P.speed[0], lockT = P.lock[0], surf = P.surface[0];
    for (let i = 0; i < N; i++) {
      this.slipS += (slipT - this.slipS) * 0.003; this.lockS += (lockT - this.lockS) * 0.003;
      const slip = this.slipS;
      if ((this.ctr++ & 127) === 0) {
        // frequências dos modos do pneu oscilam devagar (o guincho "canta" e varia)
        this.wobT += (this.rand() - 0.5) * 0.08; this.wobT *= 0.98;
        const base = (640 + slip * 260 - this.lockS * 120) * surf * (1 + this.wobT);
        const fr = [base, base * 1.72, base * 2.61];
        for (let k = 0; k < 3; k++) if (Math.abs(fr[k] - this.modeF[k]) > 4) { this.modes[k].set('bp', fr[k], 6 + k * 2, fs); this.modeF[k] = fr[k]; }
      }
      // escorregões: taxa cresce com o deslizamento (centenas por segundo)
      let exc = 0;
      if (slip > 0.02) {
        this.next--;
        if (this.next <= 0) {
          const rate = 180 + slip * 650;
          this.next = fs / rate * (0.6 + this.rand() * 0.8);
          exc = (0.6 + this.rand() * 0.8) * (this.rand() < 0.5 ? -1 : 1);
        }
      }
      const nz = this.rand() - 0.5;
      const squeal = this.modes[0].run(exc + nz * 0.08) * 1.0 + this.modes[1].run(exc + nz * 0.05) * 0.55 + this.modes[2].run(exc) * 0.3;
      const hiss = this.tex.run(nz) * 0.1;
      const rumble = (this.rum.run(nz) * 0.9 + this.rum2.run(nz) * 0.6) * (0.5 + this.lockS * 0.6);
      const sp = Math.min(1, spd / 12);
      let y = (squeal * (1 - this.lockS * 0.35) * 1.3 + hiss) * slip * sp + rumble * slip * Math.min(1, spd / 6) * 0.9;
      y = this.out.run(y);
      out[i] = Math.tanh(y * 3.2) * 0.55;
    }
    for (let ch = 1; ch < outputs[0].length; ch++) outputs[0][ch].set(out);
    return true;
  }
}
registerProcessor('tire-screech', TireProcessor);

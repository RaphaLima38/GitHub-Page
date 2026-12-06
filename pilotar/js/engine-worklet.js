// Som do motor e dos pneus, gerado em tempo real (AudioWorklet).
//
// MOTOR — boxer 6 cilindros aspirado (estilo 911 GT3 RS), por modelo físico simplificado
// (na linha de Baldan et al., "Physically informed car engine sound synthesis", e do engine-sim):
// em vez de somar senos, cada cilindro solta um PULSO DE PRESSÃO no escape quando a válvula abre
// (blowdown: subida rápida e queda), seguido do empurrão do pistão e de ruído turbulento.
// Esses pulsos passam por "tubos" (guias de onda: atraso + reflexão com perda) que imitam
// os coletores de cada cilindro, as duas bancadas do boxer, o abafador com válvula e a ponteira.
// A ordem de ignição 1-6-2-4-3-5 alterna as bancadas; a pequena diferença entre elas dá o
// "borbulhar" típico do boxer. A admissão (borboletas individuais) suga em pulsos e ressoa
// nas cornetas e na caixa de ar — o grito acima de ~6.000 rpm. Cada combustão varia um pouco.
//
// PNEUS — modelo "gruda-solta" (stick-slip): a borracha gruda e escorrega centenas de vezes por
// segundo; cada escorregão excita os modos de vibração do pneu (guincho), mais um ronco grave
// de borracha raspando no asfalto.

const TAU = Math.PI * 2;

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

// linha de atraso com leitura fracionária
class Delay {
  constructor(n) { let m = 16; while (m < n) m <<= 1; this.m = m - 1; this.b = new Float32Array(m); this.w = 0; }
  push(x) { this.b[this.w] = x; this.w = (this.w + 1) & this.m; }
  tap(d) { const p = this.w - d + this.m + 1, i = Math.floor(p), f = p - i; const a = this.b[i & this.m], b = this.b[(i + 1) & this.m]; return a + (b - a) * f; }
}

// tubo = guia de onda: a onda vai, reflete na ponta (com perda de agudos) e volta
class Pipe {
  constructor(meters, c, gain, lpHz, fs) { this.D = Math.max(2, 2 * meters / c * fs); this.d = new Delay(Math.ceil(this.D) + 4); this.g = gain; this.a = Math.exp(-TAU * lpHz / fs); this.z = 0; }
  run(x) { const r = this.d.tap(this.D); this.z = r + (this.z - r) * this.a; const y = x + this.g * this.z; this.d.push(y); return y; }
}

const LIMIT = 8960;                                           // corte de giro (rpm)
const FIRE_BANK = [0, 1, 0, 1, 0, 1];                         // ordem 1-6-2-4-3-5: bancadas alternam a cada 120°
const PRIMARY_M = [0.55, 0.64, 0.6, 0.57, 0.52, 0.67];        // coletores de comprimentos levemente diferentes
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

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
    let s = (seed * 9301 + 49297) | 0 || 1; this.rand = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
    this.gauss = () => (this.rand() + this.rand() + this.rand() - 1.5) * 1.41;
    const C_HOT = 530, C_AIR = 350;                              // velocidade do som no gás quente / no ar
    this.primary = PRIMARY_M.map((m, k) => new Pipe(m, C_HOT, -0.36, 3200 - k * 120, fs));
    this.bank = [new Pipe(0.8, C_HOT, -0.34, 2300, fs), new Pipe(0.92, C_HOT, -0.34, 2200, fs)];
    this.bankDelay = new Delay(256); this.bankD = 0.0004 * fs;   // bancada direita chega um pouco depois
    this.chamber = new Pipe(0.3, 480, 0.45, 1500, fs);           // câmara do abafador
    this.muff = new Biquad(); this.muffF = 0;
    this.byp = new Biquad().set('hp', 160, 0.7, fs);              // válvula do escape aberta = caminho direto
    this.tail = new Pipe(0.48, 420, -0.4, 2300, fs);             // ponteira
    this.runner = [new Pipe(0.3, C_AIR, 0.55, 3000, fs), new Pipe(0.32, C_AIR, 0.55, 2900, fs)];
    this.box = [new Biquad().set('bp', 620, 1.1, fs), new Biquad().set('bp', 1750, 1.8, fs)];
    this.inLp = new Biquad().set('lp', 4200, 0.7, fs);
    this.valve = new Biquad().set('bp', 4600, 2, fs); this.block = new Biquad().set('bp', 1150, 4, fs);
    this.outLp = new Biquad().set('lp', 7500, 0.7, fs); this.dc = new Biquad().set('hp', 24, 0.7, fs);
    this.lim = false; this.limCut = false; this.rL = 0; this.limH = 300;
    // estado por cilindro (posição na ordem de ignição)
    this.A = new Float32Array(6); this.B = new Float32Array(6); this.Cin = new Float32Array(6);
    this.eA = new Float32Array(6); this.eD = new Float32Array(6); this.eT = new Float32Array(6);
    this.jit = new Float32Array(6); this.phE = new Float32Array(6).fill(719); this.phI = new Float32Array(6).fill(719);
    this.crank = 0; this.rpmS = 900; this.loadS = 0; this.flap = 0; this.tPrev = 0;
    this.shiftT = 0; this.shiftN = 1; this.blipT = 0; this.pops = [];
    this.port.onmessage = e => {
      const d = e.data;
      if (d.pop) this.popBurst(d.pop);
      if (d.shift) { this.shiftN = this.shiftT = Math.round(0.05 * fs); this.addPop(0.008 + this.rand() * 0.01, 0.45 + this.rand() * 0.2, 'crack'); }
      if (d.blip) this.blipT = Math.round(0.14 * fs);
    };
  }
  // Estouro no escape: frente de choque (forma de Friedlander: sobe na hora e cai), estalo de ruído
  // largo e, nos grandes, um baque grave. Cada estouro sorteia a própria duração, o próprio "corte"
  // de agudos e graves e o tamanho da cauda — assim nenhum soa igual ao outro nem tem nota fixa.
  addPop(delay, a, kind) {
    const fs = this.fs, R = this.rand, lr = (lo, hi) => lo * Math.pow(hi / lo, R());   // sorteio logarítmico
    const bang = kind === 'bang', T = (bang ? lr(0.002, 0.005) : lr(0.0006, 0.0022)) * fs;
    const b = 2.2 + R() * 2.3, tn = (bang ? lr(0.01, 0.035) : lr(0.003, 0.016)) * fs;
    const thump = bang ? 0.9 + R() * 0.6 : (R() < 0.6 ? 0.3 + R() * 0.4 : 0), tb = lr(0.01, 0.035) * fs;
    const hpF = lr(110, 550), lpF = lr(60, 200), crF = lr(1400, 4000);
    this.pops.push({ t: Math.round(delay * fs), a, T, sK: Math.exp(-b / T), sE: 1, nK: Math.exp(-1 / tn), nE: 1, cN: 0.6 + R() * 0.7,
      th: thump, bK: Math.exp(-1 / tb), bE: 1, hpA: 1 / (1 + TAU * hpF / fs), lpA: 1 - Math.exp(-TAU * lpF / fs), crA: 1 - Math.exp(-TAU * crF / fs), hx: 0, hy: 0, cl: 0, l1: 0, l2: 0,
      send: R() * 0.15, life: Math.max(8 * T, 6 * tn, thump ? 6 * tb : 0), age: 0 });
  }
  // sequência de estouros ao tirar o pé / reduzir: grupos irregulares separados por silêncios,
  // misturando estalos secos, estalos duplos, "metralhadas" curtas e estouros graves
  popBurst(k) {
    const R = this.rand; let t = R() * 0.03; const n = 1 + Math.floor(R() * (2 + 4 * k));
    for (let i = 0; i < n; i++) {
      const a = k * (0.35 + R() * 0.85), r = R();
      if (r < 0.18) { let u = t; const m = 3 + Math.floor(R() * 4); for (let j = 0; j < m; j++) { this.addPop(u, a * (0.35 + R() * 0.5), 'crack'); u += 0.006 + R() * 0.014; } t = u; }
      else if (r < 0.18 + 0.3 * k) this.addPop(t, a, 'bang');
      else { this.addPop(t, a * 0.85, 'crack'); if (R() < 0.3) this.addPop(t + 0.002 + R() * 0.007, a * (0.4 + R() * 0.4), 'crack'); }
      t += R() < 0.2 ? 0.12 + R() * 0.13 : 0.015 + -Math.log(1 - R() * 0.99) * 0.05;
    }
  }
  process(_, outputs, P) {
    const out = outputs[0][0]; if (!out) return true;
    const fs = this.fs, N = out.length, vol = P.volume[0], rpmT = P.rpm[0], loadT = P.load[0];
    for (let i = 0; i < N; i++) {
      this.rpmS += (rpmT - this.rpmS) * 0.003;
      this.loadS += (loadT - this.loadS) * 0.002;
      let load = this.loadS, shiftG = 1;
      if (this.blipT > 0) { this.blipT--; load = Math.max(load, 0.9); }
      if (this.shiftT > 0) { this.shiftT--; shiftG = 1 - 0.42 * Math.sin(Math.PI * (1 - this.shiftT / this.shiftN)); }   // "brap" do PDK
      // LIMITADOR (como no carro): em ~9.000 rpm a injeção corta; sem combustão o motor perde
      // 200–400 rpm, a injeção volta, ele sobe de novo e corta — "bate" ~10–15 vezes por segundo
      let rpm = Math.max(300, this.rpmS);
      if (!this.lim && this.rpmS >= LIMIT - 20 && load > 0.5) { this.lim = true; this.rL = this.rpmS; this.limCut = true; this.limH = 200 + this.rand() * 200; }
      if (this.lim) {
        if (this.rpmS < LIMIT - 450 || load < 0.35) this.lim = false;           // trocou de marcha ou tirou o pé
        else {
          if (this.limCut) { this.rL -= 5500 / fs; if (this.rL <= LIMIT - this.limH) this.limCut = false; }
          else { this.rL += (8000 + 3000 * this.rand()) / fs; if (this.rL >= LIMIT + 30) { this.limCut = true; this.limH = 200 + this.rand() * 200; } }
          rpm = this.rL;
        }
      }
      const fuelCut = this.lim && this.limCut;
      this.crank = (this.crank + rpm / 120 / fs * 720) % 720;     // graus no ciclo de 720°
      const degPerSec = rpm * 6;
      const pr = 8 + 0.0003 * degPerSec;                           // tempo de subida do pulso (graus)
      const dphi = degPerSec / fs, kA = Math.exp(-dphi / (0.3 * pr)), kD = Math.exp(-dphi / (2.2 * pr)), kT = Math.exp(-dphi / (3.2 * pr));
      let b0 = 0, b1 = 0, in0 = 0, in1 = 0, blockIn = 0, valveIn = 0;
      for (let k = 0; k < 6; k++) {
        const th = k * 120 + this.jit[k];
        // escape: a válvula abre ~140° depois da combustão
        let ph = this.crank - th - 140; ph -= 720 * Math.floor(ph / 720);
        if (ph < this.phE[k]) {                                    // nova combustão neste cilindro
          const lumpy = 0.05 + 0.13 * (1 - smooth(900, 3200, rpm)) + 0.14 * (1 - smooth(0.05, 0.25, load)) * smooth(2000, 4000, rpm);   // lenta irregular e "borbulho" ao tirar o pé
          let a = (0.3 + 0.7 * Math.pow(load, 1.2)) * (0.75 + 0.25 * rpm / 9000) * Math.max(0.3, 1 + this.gauss() * lumpy) * (1 + 1.1 * (1 - smooth(900, 3200, rpm)));
          if (fuelCut) a *= 0.05;                                   // limitador: sem combustão, só o pistão bombeando
          // pós-combustão no escape ao tirar o pé: estalos aleatórios junto com a abertura da válvula
          if (load < 0.12 && this.blipT <= 0 && this.rand() < 0.028 * smooth(2600, 6500, rpm)) this.addPop(this.rand() * 0.004, 0.12 + this.rand() * 0.35, this.rand() < 0.12 ? 'bang' : 'crack');
          this.A[k] = a; this.B[k] = (0.08 + 0.3 * load) * (fuelCut ? 0.4 : 1);
          this.jit[k] = this.gauss() * (0.6 + 2.2 * (1 - smooth(900, 3000, rpm)));
          blockIn += a; this.eA[k] = 1; this.eD[k] = 1; this.eT[k] = 1;
        }
        this.phE[k] = ph;
        let x = 0;
        if (ph < 260) {
          const A = this.A[k], nz = this.rand() - 0.5;
          const eA = this.eA[k] *= kA, eD = this.eD[k] *= kD, eT = this.eT[k] *= kT;
          const u = ph / 260, sn = 4 * u * (1 - u);                 // meia-senoide aproximada
          x = (A * (1 - eA) * eD + this.B[k] * sn + nz * (A * 0.55 * eT + this.B[k] * 0.12)) * shiftG;
        }
        const y = this.primary[k].run(x);
        if (FIRE_BANK[k]) b1 += y; else b0 += y;
        // admissão: a válvula de admissão abre perto do PMS da troca (~360° depois da combustão)
        let pi = this.crank - th - 345; pi -= 720 * Math.floor(pi / 720);
        if (pi < this.phI[k]) { this.Cin[k] = (0.15 + 0.85 * load) * Math.pow(rpm / 9000, 1.3); valveIn += 1; }
        this.phI[k] = pi;
        if (pi < 240) { const u = pi / 240, sv = 4 * u * (1 - u), c = this.Cin[k]; const v = -c * sv + (this.rand() - 0.5) * c * 0.5 * sv; if (FIRE_BANK[k]) in1 += v; else in0 += v; }
      }
      // bancadas -> cruzamento -> abafador -> ponteira
      const B0 = this.bank[0].run(b0), B1r = this.bank[1].run(b1);
      this.bankDelay.push(B1r); const B1 = this.bankDelay.tap(this.bankD);
      const sum = (B0 + B1) * 0.5;
      const flapT = smooth(0.35, 0.7, Math.max(load, this.loadS)) * smooth(2500, 4200, rpm);
      this.flap += (flapT - this.flap) * 0.0004;
      const fc = 600 + 2200 * this.flap + rpm * 0.09;
      if (Math.abs(fc - this.muffF) > 15) { this.muff.set('lp', fc, 0.62, fs); this.muffF = fc; }
      const ch = this.chamber.run(sum);
      let exh = this.muff.run(ch) + this.byp.run(sum) * this.flap * 0.65;
      // estouros: a maior parte sai direto da ponteira (seco), um pouco passa pelo tubo
      let popOut = 0, popSend = 0;
      for (let j = this.pops.length - 1; j >= 0; j--) {
        const p = this.pops[j];
        if (p.t > 0) { p.t--; continue; }
        const g = p.age++;
        let v = g < 8 * p.T ? p.a * (1 - g / p.T) * p.sE * 0.9 : 0; p.sE *= p.sK;
        const nz = this.rand() - 0.5, cr = nz * p.a * p.cN * p.nE; p.nE *= p.nK;
        p.hy = p.hpA * (p.hy + cr - p.hx); p.hx = cr; p.cl += (p.hy - p.cl) * p.crA; v += p.cl * 1.3;   // estalo: ruído sem o grave mais baixo e sem o chiado fino
        if (p.th) { p.l1 += (nz * p.a * p.th * p.bE - p.l1) * p.lpA; p.l2 += (p.l1 - p.l2) * p.lpA; p.bE *= p.bK; v += p.l2 * 6.5; }   // baque grave
        popOut += v; popSend += v * p.send;
        if (g > p.life) this.pops.splice(j, 1);
      }
      exh += popSend;
      const t = this.tail.run(exh);
      const rad = t + 1.8 * (t - this.tPrev); this.tPrev = t;     // irradiação na boca do tubo (realça agudos)
      // admissão: cornetas de cada bancada + caixa de ar; cresce com giro e carga
      const r0 = this.runner[0].run(in0), r1 = this.runner[1].run(in1);
      const ib = r0 + r1;
      const intake = this.inLp.run(this.box[0].run(ib) * 0.9 + this.box[1].run(ib) * 0.6 + ib * 0.15) * (0.25 + 0.75 * smooth(3500, 8500, rpm)) * (0.3 + 0.7 * load) * (fuelCut ? 0.55 : 1);
      // mecânico: tuchos/válvulas e bloco
      const mech = this.valve.run((this.rand() - 0.5) * valveIn * 2 + (this.rand() - 0.5) * 0.02) * 0.05 * (0.3 + rpm / 9000)
        + this.block.run(blockIn) * 0.12;
      let y = rad * 1.0 + intake * 0.9 + mech + popOut * 1.0;
      y = this.dc.run(this.outLp.run(y));
      y = Math.tanh(y * 0.9);                                      // só uma proteção suave, sem distorcer
      out[i] = y * vol;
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

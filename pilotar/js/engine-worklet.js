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
  set(type, f, q, fs, g) {
    const w = TAU * Math.min(f, fs * 0.45) / fs, c = Math.cos(w), s = Math.sin(w), a = s / (2 * q);
    if (type === 'pk' || type === 'ls' || type === 'hs') {   // equalizador (RBJ): pico e prateleiras, ganho em dB
      const A = Math.pow(10, (g || 0) / 40); let b0, b1, b2, a0, a1, a2;
      if (type === 'pk') { b0 = 1 + a * A; b1 = -2 * c; b2 = 1 - a * A; a0 = 1 + a / A; a1 = -2 * c; a2 = 1 - a / A; }
      else { const r = 2 * Math.sqrt(A) * a, sg = type === 'ls' ? 1 : -1;
        b0 = A * ((A + 1) - sg * (A - 1) * c + r); b1 = 2 * sg * A * ((A - 1) - sg * (A + 1) * c); b2 = A * ((A + 1) - sg * (A - 1) * c - r);
        a0 = (A + 1) + sg * (A - 1) * c + r; a1 = -2 * sg * ((A - 1) + sg * (A + 1) * c); a2 = (A + 1) + sg * (A - 1) * c - r; }
      this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0; return this;
    }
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
  constructor(meters, c, gain, lpHz, fs) { this.D = this.D0 = Math.max(2, 2 * meters / c * fs); this.d = new Delay(Math.ceil(this.D) + 4); this.g = gain; this.a = Math.exp(-TAU * lpHz / fs); this.z = 0; }
  heat(k) { this.D = this.D0 / k; }   // gás mais quente: o som anda mais rápido no tubo e as ressonâncias sobem
  run(x) { const r = this.d.tap(this.D); this.z = r + (this.z - r) * this.a; const y = x + this.g * this.z; this.d.push(y); return y; }
}

// PERFIS DE MOTOR — cada carro é só uma tabela de medidas (tubos, giros, câmbio...)
const PROFILES = {
  // Porsche 911 GT3 RS: boxer 6 aspirado, ordem 1-6-2-4-3-5 (bancadas alternam a cada 120°), câmbio PDK
  gt3rs: {
    cyl: 6, bank: [0, 1, 0, 1, 0, 1], primary: [0.55, 0.64, 0.6, 0.57, 0.52, 0.67], primG: -0.36, primLp: [3200, 120],
    banks: [[0.8, -0.34, 2300], [0.92, -0.34, 2200]], bankD: 0.0004, main: null,
    chamber: [0.3, 480, 0.45, 1500], bypHp: 160, tail: [0.48, 420, -0.4, 2300],
    runner: [[0.3, 0.55, 3000], [0.32, 0.55, 2900]], box: [[620, 1.1], [1750, 1.8]], inLp: 4200,
    limit: 8960, limDrop: 5500, limRise: [8000, 3000], limH: [200, 200],
    rpmRef: 9000, idle: [900, 3200], lumpyIdle: 0.13, idleBoost: 1.1,
    flapLoad: [0.35, 0.7], flapRpm: [2500, 4200], muff: [600, 2200, 0.09], bypMix: 0.65,
    inRpm: [3500, 8500], inGain: 0.9, afterfire: 0.028, popScale: 1,
    shift: { dur: 0.05, depth: 0.42, manual: false, pop: true }, vtec: null, gain: 1, prBase: 8, prTime: 0.0003, turb: 0.55, rad: 1.8,
  },
  // Honda Civic 1.6 VTEC (estilo B16): 4 em linha, ordem 1-3-4-2 (uma combustão a cada 180°),
  // coletor 4-2-1 (pares 1+4 e 2+3), tubo longo até a traseira, abafador reto e admissão aberta.
  // Acima de ~5.600 rpm o VTEC troca para o comando bravo: mais ar, pulso mais seco e admissão gritando.
  civic: {
    cyl: 4, bank: [0, 1, 0, 1], primary: [0.42, 0.47, 0.44, 0.49], primG: -0.38, primLp: [3600, 150],
    banks: [[0.5, -0.3, 2600], [0.56, -0.3, 2500]], bankD: 0.00015, main: [2.4, 450, -0.28, 2600],
    chamber: [0.22, 450, 0.35, 2200], bypHp: 200, tail: [0.3, 400, -0.45, 3000],
    runner: [[0.33, 0.5, 3200], [0.35, 0.5, 3100]], box: [[700, 1.4], [1900, 2.4]], inLp: 6000,
    limit: 8200, limDrop: 7500, limRise: [11000, 3000], limH: [150, 170],
    rpmRef: 8200, idle: [750, 2500], lumpyIdle: 0.06, idleBoost: 0.6,
    flapLoad: [0.15, 0.9], flapRpm: [0, 1], muff: [1400, 2600, 0.15], bypMix: 0.6,
    inRpm: [3000, 8000], inGain: 1.6, afterfire: 0.008, popScale: 0.55,
    shift: { dur: 0.32, depth: 0.9, manual: true, pop: false }, vtec: { rpm: 5600, amp: 0.45, sharp: 0.35, intake: 2.8, bright: 1500, turb: 0.35 }, gain: 1,
    prBase: 6, prTime: 0.00022, turb: 0.8, rad: 3.0,
  },
  // Honda Civic Type R 2023 (FL5): K20C1 2.0 turbo, 4 em linha 1-3-4-2, coletor integrado ao cabeçote
  // (tubos curtíssimos até a turbina), turbina que "come" parte dos pulsos (som mais redondo), tubo
  // longo, ressonador + abafador e 3 saídas. Corte a 7.000 rpm, manual de 6 marchas com punta-taco.
  typer: {
    cyl: 4, bank: [0, 1, 0, 1], primary: [0.18, 0.2, 0.19, 0.21], primG: -0.3, primLp: [3000, 100],
    banks: [[0.35, -0.15, 2400], [0.38, -0.15, 2300]], bankD: 0.0001, main: [2.7, 450, -0.3, 1800],
    chamber: [0.45, 450, 0.3, 1200], bypHp: 180, tail: [0.35, 400, -0.35, 2500],
    runner: [[0.25, 0.35, 2500], [0.27, 0.35, 2400]], box: [[450, 1.2], [1100, 1.6]], inLp: 3000,
    limit: 7000, limDrop: 6500, limRise: [9000, 3000], limH: [180, 180],
    rpmRef: 7000, idle: [800, 2200], lumpyIdle: 0.05, idleBoost: 1.4,
    flapLoad: [0.3, 0.8], flapRpm: [2000, 4000], muff: [450, 900, 0.08], bypMix: 0.3,
    inRpm: [2500, 7000], inGain: 0.5, afterfire: 0.006, popScale: 0.4,
    shift: { dur: 0.3, depth: 0.9, manual: true, pop: false }, vtec: null, gain: 1.6,
    prBase: 13, prTime: 0.00034, turb: 0.5, rad: 1.6,
    // desequilíbrio entre cilindros (medido numa gravação de Civic Si turbo: ordens 0,5–1,5 e ímpares fortes)
    imb: { amp: [1, 0.8, 1.14, 0.88], deg: [0, 1.5, -1, 2] },
    // turbo: enche entre 1.700 e 3.300 rpm com o pé embaixo (atraso ~0,45 s), assobio do compressor
    // de 2,2 a 7,2 kHz conforme o eixo gira (com volume e afinação oscilando como num rotor de verdade), "whoosh" do ar
    // e alívio ("pssh") ao tirar o pé, tudo discreto perto do motor
    turbo: { rpm: [1700, 3300], spool: 0.45, fall: 0.15, coast: 0.9, whistle: [2200, 7200], wLevel: 0.012, whNat: { am: 0.5, fm: 0.008, h2: 0.08 }, whoosh: 0.05, bov: 0.07, torque: 0.6, lp: 1100 },
  },
  // Nissan GT-R (R35): VR38DETT 3.8 V6 biturbo a 60°, ordem 1-2-3-4-5-6 (as bancadas alternam a cada 120°),
  // um turbo por bancada, tubos juntando num Y e escape direto de titânio (estilo Tomei Ti), 4 ponteiras.
  // Medido numa gravação de GT-R com esse escape: domina a 3ª ordem do giro (350 Hz a 7.000 rpm) e as
  // múltiplas dela (6ª, 9ª, 12ª...); as outras ficam 20-40 dB abaixo (V6 regular, turbinas alisando os pulsos).
  // Em giro baixo as turbinas "comem" os harmônicos (ronco grosso e redondo); em cima, com pressão, o escape
  // aberto rasga: harmônicos fortes até ~1,5 kHz e ressonância do titânio em ~1 kHz.
  gtr: {
    cyl: 6, bank: [0, 1, 0, 1, 0, 1], primary: [0.32, 0.32, 0.33, 0.33, 0.31, 0.31], primG: -0.3, primLp: [3000, 0],
    // as duas bancadas iguais e sem atraso entre elas: ronco de V6 (com bancadas desiguais soava como boxer)
    banks: [[0.72, -0.25, 2550], [0.72, -0.25, 2550]], bankD: 0, main: [2.2, 450, -0.25, 3000],
    chamber: [0.35, 450, 0.15, 2600], bypHp: 150, tail: [0.25, 420, -0.1, 3500],
    runner: [[0.35, 0.4, 2600], [0.37, 0.4, 2500]], box: [[500, 1.2], [1300, 1.6]], inLp: 3500,
    limit: 7100, limDrop: 5000, limRise: [8500, 3000], limH: [180, 180],
    nLim: 4200, nCut: { limDrop: 4500, limRise: [6000, 2000], limH: [70, 110], pop: 0.35, amp: 0.4 },   // controle de largada (ignição atrasada)
    rpmRef: 7100, idle: [900, 2600], lumpyIdle: 0.06, idleBoost: 0,
    flapLoad: [0, 0.01], flapRpm: [0, 1], muff: [400, 400, 0.3], bypMix: 0.5,
    inRpm: [2500, 7000], inGain: 0.5, afterfire: 0.006, popScale: 1,
    shift: { dur: 0.08, depth: 0.5, manual: false, pop: true }, vtec: null, gain: 0.86,
    prBase: 5.5, prTime: 0.0003, turb: 0.4, rad: 2, outLp: 5000, aRpm: -0.3, cov: 0.14, jitHi: 0.3,
    eq: [[1000, 2.2, 2]],
    peq: [[1800, 0.7, -4, 'hs'], [150, 0.7, 4, 'ls'], [2000, 1.4, 3, 'pk'], [5000, 0.7, -4, 'hs']],
    imb: { amp: [1, 1.27, 1.3, 1.022, 0.7, 1.093], deg: [0, 1.27, 1.18, -0.77, 1.8, -4] },
    // frente de onda de cada pulso (escape direto): agudos limpos que crescem com carga e giro
    edge: { g: 0.45, tr: 0.000015, td: 0.0004, hp: 1300, lp: 6000, p: 2, q: 1.5 },
    drive: 0.5, lim: { thr: 0.6625, rel: 0.12, la: 0.003 },   // limitador que olha 3 ms à frente (sem cortes bruscos)
    // estouros com mais "pow": baque grave forte, estalo menos agudo e corpo em ~600 Hz
    popX: { T: 2.5, cr: 0.25, lp: 0.8, tb: 1.6, send: 0.2, th: [0.6, 0.4], bang: 1.3, crack: 1.8, thG: 11 }, popPost: 1.4, popBody: [620, 1.3, 2.5],
    // turbo com física (eixo enche com a energia do escape), assobio natural e flutter ("tchu tchu tchu") ao tirar o pé:
    // quanto mais pressão havia, mais longo, forte e agudo o flutter, e o assobio do eixo desce devagar depois
    turbo: { rpm: [2000, 3400], spool: 0.5, fall: 0.15, coast: 0.8, whistle: [2500, 7000], wLevel: 0.0056, whoosh: 0.056, bov: 0.03, torque: 0.6, lp: 3000, lpPow: 0.9, phys: true,
      whNat: { am: 0.5, fm: 0.008, h2: 0.08 },
      flutter: { rate: [10.6, 13], bleed: 0.6, pFull: 0.9, pPow: 0.8, fJit: 0.1, jit: 0.15, first: 0.3, len: 2.2, rise: 0.4, tau: 0.42, dur: 0.07, att: 0.4,
        glide: 0.3, f0: 640, fTau: 1.5, h2: 0.1, h3: 0.06, tone: 1, fm: 0.05, lead: 0.005, noise: 1.05, nz: [700, 3200], air: [0.85, 9000], nEnv: [0.01, 0.035],
        bed: 0.6, airTau: 0.64, airRise: 0.02, spin: [1.0, 1.1, 0.42, 0.016, 1.6], whump: [250, 0.6], level: 0.4 } },
  },

  // Ferrari 812 Superfast: F140GA 6.5 V12 aspirado a 65°, ordem 1-7-5-11-3-9-6-12-2-8-4-10 (as bancadas alternam:
  // uma combustão a cada 60°, cada bancada a cada 120°, como dois 6 em linha). Coletores longos 6-em-1 de mesmo
  // comprimento, escape quádruplo com válvulas que abrem com giro e carga. Pulsos curtos e iguais: o som é liso
  // e agudo, sem borbulho; perto do corte (8.900 rpm, nota de ~890 Hz) vira o grito metálico típico do V12.
  f812: {
    cyl: 12, bank: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1],
    primary: [0.58, 0.62, 0.6, 0.64, 0.57, 0.63, 0.59, 0.61, 0.6, 0.65, 0.58, 0.62], primG: -0.34, primLp: [4200, 60],
    banks: [[0.88, -0.3, 3200], [0.9, -0.3, 3100]], bankD: 0.00015, main: null,
    chamber: [0.26, 480, 0.35, 2200], bypHp: 200, tail: [0.38, 420, -0.3, 3400],
    runner: [[0.26, 0.5, 3800], [0.27, 0.5, 3700]], box: [[780, 1.1], [2300, 1.8]], inLp: 5200,
    limit: 8900, limDrop: 6000, limRise: [8200, 3000], limH: [200, 200],
    nLim: 4000, nCut: { limDrop: 4200, limRise: [6000, 2000], limH: [70, 110], pop: 0.25, amp: 0.4 },
    rpmRef: 8900, idle: [900, 3000], lumpyIdle: 0.07, idleBoost: 1,
    flapLoad: [0.3, 0.7], flapRpm: [2800, 4500], muff: [650, 2600, 0.09], bypMix: 0.7,
    inRpm: [3500, 8500], inGain: 1.1, afterfire: 0.02, popScale: 0.85,
    shift: { dur: 0.045, depth: 0.4, manual: false, pop: true }, vtec: null, gain: 0.95, prBase: 6.5, prTime: 0.00024, turb: 0.42, rad: 1.8,
    outLp: 8500, aRpm: 0.35, cov: 0.03, jitHi: 0.35,
    edge: { g: 0.26, tr: 0.00001, td: 0.0003, hp: 1600, lp: 8000, p: 1.5, q: 2 },
    peq: [[160, 0.7, -2, 'ls'], [1700, 1.2, 3, 'pk'], [3400, 1.4, 2.5, 'pk']],

    // som próprio (assets/f812-som.json): modelo de ciclo medido em gravações do 812 (forma média de um ciclo de
    // 720°, variação de cada explosão e ruído por trecho do ciclo), gerado aqui — nenhum trecho de gravação toca
    ocm: { g: 1.25, phys: 0, ld: [0.12, 0.55], sig: 0.3, nz: 1, peq: [[5200, 0.7, -4.5, 'hs'], [48, 0.8, -8, 'ls']], outLp: 16000 },
  },

  // Mercedes C63 AMG (W204): M156 6.2 V8 aspirado, virabrequim cruzado, ordem 1-5-4-2-6-3-7-8
  // (cilindros 1-4 na bancada direita, 5-8 na esquerda). Uma combustão a cada 90°, mas cada bancada
  // recebe pulsos desiguais (180-90-180-270°): é isso que faz o "borbulho" do V8. Escape duplo, uma
  // linha por bancada até as 4 saídas, sem juntar; escape aberto com muito estalo ao tirar o pé.

};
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
    const pf = this.pf = PROFILES[(opts && opts.processorOptions && opts.processorOptions.profile) || 'gt3rs'] || PROFILES.gt3rs;
    this.n = pf.cyl; this.spacing = 720 / pf.cyl; this.fb = pf.bank;
    this.primary = pf.primary.map((m, k) => new Pipe(m, C_HOT, pf.primG, pf.primLp[0] - k * pf.primLp[1], fs));   // coletores
    this.bank = pf.banks.map(b => new Pipe(b[0], C_HOT, b[1], b[2], fs));                                   // bancadas / pares
    this.bankDelay = new Delay(256); this.bankD = Math.max(1, pf.bankD * fs);  // um lado chega um pouco depois
    this.main = pf.main && new Pipe(pf.main[0], pf.main[1], pf.main[2], pf.main[3], fs);                   // tubo até a traseira
    this.chamber = new Pipe(pf.chamber[0], pf.chamber[1], pf.chamber[2], pf.chamber[3], fs);                // câmara do abafador
    this.muff = new Biquad(); this.muffF = 0;
    this.byp = new Biquad().set('hp', pf.bypHp, 0.7, fs);         // válvula do escape aberta = caminho direto
    this.tail = new Pipe(pf.tail[0], pf.tail[1], pf.tail[2], pf.tail[3], fs);                               // ponteira
    this.runner = pf.runner.map(r => new Pipe(r[0], C_AIR, r[1], r[2], fs));
    this.box = pf.box.map(b => new Biquad().set('bp', b[0], b[1], fs));
    this.inLp = new Biquad().set('lp', pf.inLp, 0.7, fs);
    this.vt = 0; this.vtOn = false;
    if (pf.turbo) {
      const T = pf.turbo; this.boost = 0; this.shaft = 0; this.wPh = 0; this.wWob = 0; this.bovArmed = false; this.bov = 0;
      if (T.whNat) { this.amN = 0; this.fmN2 = 0; this.amT = 1; this.fmT = 0; this.amV = 1; this.fmV = 0; this.amK = 1 - Math.exp(-1 / (0.008 * fs)); this.fmK = 1 - Math.exp(-1 / (0.04 * fs)); }
      this.kUp = 1 - Math.exp(-1 / (T.spool * fs)); this.kFall = 1 - Math.exp(-1 / (T.fall * fs)); this.kCoast = 1 - Math.exp(-1 / (T.coast * fs));
      this.turbLp = new Biquad().set('lp', T.lp, 0.6, fs); this.tlpF = T.lp;     // a turbina arredonda os pulsos
      if (T.flutter) {   // flutter (surge do compressor): estado das rajadas
        const F = T.flutter; this.flu = 0; this.fluT = 0; this.fluPh = 0; this.fluJ = 1; this.cT = -1; this.cA = 0; this.cF = 500; this.cDur = 0.045; this.tPh = 0; this.fluW = 0; this.fmN = 0; this.spinA = 0; this.spinT = 0; this.spinF0 = 6000; this.sPh = 0;
        this.fluHp = new Biquad().set('hp', F.nz[0], 0.7, fs); this.fluLp = new Biquad().set('lp', F.nz[1], 0.7, fs); this.fluHh = new Biquad().set('hp', F.nz[1], 0.7, fs); this.fluHl = new Biquad().set('lp', F.air[1], 0.7, fs);
        this.nE = 0; this.nA = 0; this.nAtt = 1 - Math.exp(-1 / (F.nEnv[0] * fs)); this.nDec = Math.exp(-1 / (F.nEnv[1] * fs)); this.fluLo = new Biquad().set('bp', F.whump[0], 1.2, fs);
      }
      this.whooshF = new Biquad().set('bp', 1800, 0.8, fs); this.bovF = new Biquad().set('bp', 2600, 0.7, fs); this.bovH = new Biquad().set('hp', 700, 0.7, fs);
    }
    this.eq = pf.eq && pf.eq.map(e => new Biquad().set('bp', e[0], e[1], fs));
    if (pf.roar) { this.roarF = pf.roar.bands.map(b => new Biquad().set('bp', b[0], b[1], fs)); this.roarE = 0; }
    this.peq = pf.peq && pf.peq.map(e => new Biquad().set(e[3] || 'pk', e[0], e[1], fs, e[2]));
    if (pf.knock) { const K = pf.knock; this.knF = K.f.map(f => new Biquad().set('bp', f[0], f[1], fs)); this.knE = 0; this.knK = Math.exp(-1 / (K.dec * fs)); }   // batida do diesel
    if (pf.rasp) { this.raspF = new Biquad().set('bp', pf.rasp.f[0], pf.rasp.f[1], fs); this.raspH = new Biquad().set('hp', pf.rasp.hp, 0.7, fs); this.raspE = 0; }
    this.valve = new Biquad().set('bp', pf.valveF || 4600, 2, fs); this.block = new Biquad().set('bp', pf.blockF || 1150, 4, fs);   // tucho e bloco (timbre de cada motor)
    this.whPh = 0; this.gas = 0; this.gasN = 0;
    this.hot = pf.gasT ? [...this.primary, ...this.bank, this.main, this.chamber, this.tail].filter(Boolean) : null;
    this.outLp = new Biquad().set('lp', pf.outLp || 7500, 0.7, fs);
    this.popBody = pf.popBody && new Biquad().set('bp', pf.popBody[0], pf.popBody[1], fs);
    if (pf.lim) {
      this.limG = 1; this.limRel = 1 - Math.exp(-1 / (pf.lim.rel * fs));
      if (pf.lim.la) {   // olha alguns ms à frente: o volume desce em rampa antes do pico chegar, sem cortes
        const L = this.laL = Math.max(2, Math.round(pf.lim.la * fs));
        this.laR = new Float32Array(L + 1).fill(1); this.laW = 0; this.laH = 1; this.laHn = 0;
        this.laS = new Float32Array(L).fill(1); this.laSum = L; this.laBi = 0; this.laD = new Float32Array(L); this.laDi = 0;
      }
    } this.dc = new Biquad().set('hp', 24, 0.7, fs);
    this.lim = false; this.limCut = false; this.rL = 0; this.limH = 300;
    // estado por cilindro (posição na ordem de ignição)
    const nc = Math.max(6, pf.cyl);
    this.A = new Float32Array(nc); this.B = new Float32Array(nc); this.Cin = new Float32Array(nc);
    this.eA = new Float32Array(nc); this.eD = new Float32Array(nc); this.eT = new Float32Array(nc);
    if (pf.edge) {   // frente de onda de cada pulso: a subida rápida da pressão que dá os agudos "limpos" (harmônicos) do escape
      const E = pf.edge; this.eEr = new Float32Array(nc); this.eEd = new Float32Array(nc); this.eEA = new Float32Array(nc);
      this.kEr = Math.exp(-1 / (E.tr * fs)); this.kEd = Math.exp(-1 / (E.td * fs));
      this.edgeHp = [new Biquad().set('hp', E.hp, 0.7, fs), new Biquad().set('hp', E.hp, 0.7, fs)]; this.edgeLp = new Biquad().set('lp', E.lp, 0.7, fs);
    }
    this.jit = new Float32Array(nc); this.phE = new Float32Array(nc).fill(719); this.phI = new Float32Array(nc).fill(719);
    this.crank = 0; this.rpmS = 900; this.loadS = 0; this.flap = 0; this.tPrev = 0;
    this.shiftT = 0; this.shiftN = 1; this.blipT = 0; this.pops = [];
    this.port.onmessage = e => {
      if (e.data.stop) { this.dead = true; return; }
      const d = e.data;
      if (d.pop) this.popBurst(d.pop * pf.popScale);
      if (d.shift) { this.shiftN = this.shiftT = Math.round(pf.shift.dur * fs); if (pf.shift.pop) this.addPop(0.008 + this.rand() * 0.01, 0.45 + this.rand() * 0.2, 'crack'); }
      if (d.blip) this.blipT = Math.round(0.14 * fs);
      if ('neutral' in d) this.neutral = !!d.neutral;                     // parado na largada (controle de largada)
      if (d.ocm) this.setOcm(d.ocm);
    };
  }
  // MODELO DE CICLO (som próprio, sem áudio gravado): por faixa de giro/carga, um oscilador com a forma média
  // de um ciclo de 720° (medida), cada explosão com força aleatória, e ruído em 17 bandas de meia oitava cuja força muda ao longo
  // do ciclo (24 trechos de 30°) — o "chiado" que sai junto com cada explosão
  setOcm(o) {
    const fs = this.fs, C = [[], []], nb = o.bands.length;
    for (const b of o.bins) C[b.c].push({ lr: Math.log(b.r), w: b.w, L: b.w.length, sig: b.sig, P: b.P });
    for (const L of C) L.sort((a, c) => a.lr - c.lr);
    this.oc = { C, nb, seg: o.seg, f: o.bands.map(f0 => new Biquad().set('bp', f0, o.q || 1.41, fs)), ng: new Float32Array(nb), sel: [[null, 0, null, 0], [null, 0, null, 0]], on: 0 };
    this.ocTh = 0; this.ocEv = -1; this.ocG0 = 1; this.ocG1 = 1; this.ocK = 0;
    const S = this.pf.ocm; this.peq = S.peq.map(e => new Biquad().set(e[3] || 'pk', e[0], e[1], fs, e[2])); this.outLp = new Biquad().set('lp', S.outLp, 0.7, fs);   // saída própria do modelo
  }
  ocSel(L, lr, s) { let i = 0; while (i < L.length - 1 && L[i + 1].lr <= lr) i++; const A = L[i], B = L[Math.min(i + 1, L.length - 1)], w = A === B || lr <= A.lr ? 0 : Math.min(1, (lr - A.lr) / (B.lr - A.lr)); s[0] = A; s[1] = 1 - w; s[2] = B; s[3] = w; }
  ocStep(rpm, load, cut) {
    const O = this.oc, S = this.pf.ocm, nb = O.nb, SEG = O.seg;
    this.ocTh += rpm / 120 / this.fs; if (this.ocTh > 1e6) this.ocTh -= 1e6;
    const th = this.ocTh - Math.floor(this.ocTh);
    if ((this.ocK++ & 15) === 0) {
      const lr = Math.log(rpm), on = O.on = cut ? 0 : Math.min(1, Math.max(0, (load - S.ld[0]) / (S.ld[1] - S.ld[0])));
      this.ocSel(O.C[0], lr, O.sel[0]); this.ocSel(O.C[1], lr, O.sel[1]);
      const sp = th * SEG, s0 = Math.floor(sp) % SEG, fr = sp - Math.floor(sp), s1 = (s0 + 1) % SEG;
      for (let j = 0; j < nb; j++) {
        let p = 0;
        for (let c = 0; c < 2; c++) { const wc = c ? 1 - on : on, s = O.sel[c]; if (wc <= 0) continue;
          for (let k = 0; k < 4; k += 2) { const B = s[k], wb = s[k + 1] * wc; if (wb > 0) p += wb * (B.P[s0][j] * (1 - fr) + B.P[s1][j] * fr); } }
        O.ng[j] = Math.sqrt(p) * S.nz;
      }
    }
    const ev = Math.floor(this.ocTh * 12);
    if (ev !== this.ocEv) { this.ocEv = ev; this.ocG0 = this.ocG1; const s = O.sel[O.on > 0.5 ? 0 : 1]; this.ocG1 = Math.exp(this.gauss() * s[0].sig * S.sig); }
    const fe = this.ocTh * 12 - ev, ge = this.ocG0 + (this.ocG1 - this.ocG0) * (fe < 0.5 ? 0.5 - 0.5 * Math.cos(2 * Math.PI * fe) : 1);
    let det = 0;
    for (let c = 0; c < 2; c++) { const wc = c ? 1 - O.on : O.on, s = O.sel[c]; if (wc <= 0) continue;
      for (let k = 0; k < 4; k += 2) { const B = s[k], wb = s[k + 1] * wc; if (wb <= 0) continue; const p = th * B.L, i = p | 0, f = p - i, w = B.w; det += wb * (w[i] + (w[i + 1 < B.L ? i + 1 : 0] - w[i]) * f); } }
    let nz = 0; for (let j = 0; j < nb; j++) if (O.ng[j] > 0) nz += O.f[j].run(this.rand() * 2 - 1) * O.ng[j];
    return (det * ge + nz * Math.sqrt(ge)) * S.g;
  }
  // Estouro no escape: frente de choque (forma de Friedlander: sobe na hora e cai), estalo de ruído
  // largo e, nos grandes, um baque grave. Cada estouro sorteia a própria duração, o próprio "corte"
  // de agudos e graves e o tamanho da cauda — assim nenhum soa igual ao outro nem tem nota fixa.
  addPop(delay, a, kind) {
    const fs = this.fs, R = this.rand, lr = (lo, hi) => lo * Math.pow(hi / lo, R());   // sorteio logarítmico
    const bang = kind === 'bang'; let T = (bang ? lr(0.002, 0.005) : lr(0.0006, 0.0022)) * fs;
    const b = 2.2 + R() * 2.3, tn = (bang ? lr(0.01, 0.035) : lr(0.003, 0.016)) * fs;
    let thump = bang ? 0.9 + R() * 0.6 : (R() < 0.6 ? 0.3 + R() * 0.4 : 0), tb = lr(0.01, 0.035) * fs;
    let hpF = lr(110, 550), lpF = lr(60, 200), crF = lr(1400, 4000);
    const X = this.pf && this.pf.popX;
    if (X) {   // estouro "grosso": onda de pressão mais longa, baque mais forte e estalo sem o agudo fino
      T *= X.T; hpF *= X.cr; crF *= X.cr; lpF *= X.lp; tb *= X.tb;
      thump = Math.max(thump, X.th[0] + R() * X.th[1]); if (bang) thump *= X.bang;
    }
    this.pops.push({ t: Math.round(delay * fs), a, T, sK: Math.exp(-b / T), sE: 1, nK: Math.exp(-1 / tn), nE: 1, cN: 0.6 + R() * 0.7,
      th: thump, bK: Math.exp(-1 / tb), bE: 1, hpA: 1 / (1 + TAU * hpF / fs), lpA: 1 - Math.exp(-TAU * lpF / fs), crA: 1 - Math.exp(-TAU * crF / fs), hx: 0, hy: 0, cl: 0, l1: 0, l2: 0,
      cr: X ? X.crack : 1, thG: X ? X.thG : 6.5, send: R() * 0.15 * (X ? X.send : 1), life: Math.max(8 * T, 6 * tn, thump ? 6 * tb : 0), age: 0 });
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
  // um passo de áudio de todos os estouros ativos: devolve o som seco e guarda em popSend o que entra no tubo
  // assobio do compressor com o jeito de um rotor de verdade: o volume oscila sem parar (turbulência na
  // entrada) e a afinação balança de leve; um pouco do 2º harmônico. Devolve uma amostra de amplitude ~1.
  whisStep(f) {
    const N = this.pf.turbo.whNat, R = this.rand, fs = this.fs;
    if (--this.amN <= 0) { this.amN = (0.015 + R() * 0.035) * fs; this.amT = 1 + (R() * 2 - 1) * N.am; }
    if (--this.fmN2 <= 0) { this.fmN2 = (0.05 + R() * 0.1) * fs; this.fmT = (R() * 2 - 1) * N.fm; }
    this.amV += (this.amT - this.amV) * this.amK; this.fmV += (this.fmT - this.fmV) * this.fmK;
    this.wPh += f * (1 + this.fmV) / fs; this.wPh -= Math.floor(this.wPh);
    return this.amV * (Math.sin(this.wPh * TAU) + N.h2 * Math.sin(2 * this.wPh * TAU + 1));
  }
  popStep() {
    let popOut = 0, popSend = 0;
    for (let j = this.pops.length - 1; j >= 0; j--) {
      const p = this.pops[j];
      if (p.t > 0) { p.t--; continue; }
      const g = p.age++;
      let v = g < 8 * p.T ? p.a * (1 - g / p.T) * p.sE * 0.9 : 0; p.sE *= p.sK;
      const nz = this.rand() - 0.5, cr = nz * p.a * p.cN * p.nE; p.nE *= p.nK;
      p.hy = p.hpA * (p.hy + cr - p.hx); p.hx = cr; p.cl += (p.hy - p.cl) * p.crA; v += p.cl * 1.3 * p.cr;   // estalo: ruído sem o grave mais baixo e sem o chiado fino
      if (p.th) { p.l1 += (nz * p.a * p.th * p.bE - p.l1) * p.lpA; p.l2 += (p.l1 - p.l2) * p.lpA; p.bE *= p.bK; v += p.l2 * p.thG; }   // baque grave
      popOut += v; popSend += v * p.send;
      if (g > p.life) this.pops.splice(j, 1);
    }
    this.popSend = popSend; return popOut;
  }
  process(_, outputs, P) {
    if (this.dead) return false;
    const out = outputs[0][0]; if (!out) return true;
    const fs = this.fs, N = out.length, vol = P.volume[0], rpmT = P.rpm[0], loadT = P.load[0], pf = this.pf, LIMIT = pf.limit;
    for (let i = 0; i < N; i++) {
      this.rpmS += (rpmT - this.rpmS) * 0.003;
      this.loadS += (loadT - this.loadS) * 0.002;
      let load = this.loadS, shiftG = 1;
      if (this.blipT > 0) { this.blipT--; load = Math.max(load, 0.9); }
      if (this.shiftT > 0) { this.shiftT--; shiftG = 1 - pf.shift.depth * Math.sin(Math.PI * (1 - this.shiftT / this.shiftN)); if (pf.shift.manual) load *= shiftG; }   // PDK: "brap" curto · manual: pé fora durante a embreagem
      // LIMITADOR (como no carro): em ~9.000 rpm a injeção corta; sem combustão o motor perde
      // 200–400 rpm, a injeção volta, ele sobe de novo e corta — "bate" ~10–15 vezes por segundo
      // controle de largada (se o perfil tiver): parado, o giro fica preso mais baixo, com cortes curtos e estalos
      const nt = this.neutral && !!pf.nLim, LIM = nt ? pf.nLim : LIMIT, L = nt ? pf.nCut : pf;
      let rpm = Math.max(300, this.rpmS);
      if (!this.lim && this.rpmS >= LIM - 20 && load > 0.5) { this.lim = true; this.rL = this.rpmS; this.limCut = true; this.limH = L.limH[0] + this.rand() * L.limH[1]; }
      if (this.lim) {
        if (this.rpmS < LIM - 450 || load < 0.35) this.lim = false;           // trocou de marcha ou tirou o pé
        else {
          if (this.limCut) { this.rL -= L.limDrop / fs; if (this.rL <= LIM - this.limH) this.limCut = false; }
          else { this.rL += (L.limRise[0] + L.limRise[1] * this.rand()) / fs; if (this.rL >= LIM + 30) { this.limCut = true; this.limH = L.limH[0] + this.rand() * L.limH[1]; if (nt && this.rand() < pf.nCut.pop) this.addPop(0.004 + this.rand() * 0.01, 0.12 + this.rand() * 0.22, 'crack'); } }
          rpm = this.rL;
        }
      }
      const fuelCut = this.lim && this.limCut;
      // TURBO: pressão sobe com atraso, cai rápido; o eixo continua girando um tempo depois de tirar o pé
      let boost = 0;
      if (pf.turbo) {
        const T = pf.turbo, tgt = load > 0.3 ? smooth(0.3, 0.9, load) * smooth(T.rpm[0], T.rpm[1], rpm) : 0;
        if (T.phys) {   // o rotor acelera com a energia do escape; a pressão vem da rotação (~rotação²)
          const shT = Math.max(tgt, 0.12 * rpm / pf.rpmRef);
          this.shaft += (shT - this.shaft) * (shT > this.shaft ? this.kUp : this.kCoast);
          const bt = load > 0.3 ? Math.min(1, this.shaft * this.shaft * 1.08) : 0;
          this.boost += (bt - this.boost) * (bt > this.boost ? 0.02 : this.kFall);
        } else {
          this.boost += (tgt - this.boost) * (tgt > this.boost ? this.kUp : this.kFall);
          const shT = Math.max(this.boost, 0.12 * rpm / pf.rpmRef);
          this.shaft += (shT - this.shaft) * (shT > this.shaft ? this.kUp * 1.3 : this.kCoast);
        }
        if (this.boost > (T.flutter ? 0.1 : 0.35) && load > (T.flutter ? 0.35 : 0.5)) this.bovArmed = true;
        if (this.bovArmed && load < 0.2) {   // tirou o pé com pressão: válvula de alívio / flutter
          this.bovArmed = false; this.bov = Math.min(1, this.boost * 1.4);
          if (T.flutter) {   // tudo no flutter depende de quanta pressão havia e de quão rápido o rotor girava
            const F = T.flutter, R = this.rand, p = Math.min(1, this.boost / F.pFull);
            this.fP = p; this.flu = Math.pow(p, F.pPow); this.fluT = 0; this.fluPh = 1 - F.first; this.fluW = this.flu;
            this.fLen = F.len * (0.1 + 0.9 * Math.pow(p, 1.5)) * (0.9 + 0.2 * R()); this.fTau = F.tau * (0.25 + 0.75 * p); this.fRise = F.rise * p + 0.02;
            this.fAirTau = F.airTau * (0.35 + 0.65 * p); this.fF0 = F.f0 * (0.55 + 0.45 * this.shaft) * (0.95 + 0.1 * R()); this.fRate = 0.93 + 0.14 * R();
            this.spinA = this.shaft * this.shaft; this.spinT = 0; this.spinF0 = T.whistle[0] + (T.whistle[1] - T.whistle[0]) * this.shaft;
          }
        }
        boost = this.boost;
      }
      if (this.hot && --this.gasN <= 0) {   // temperatura do gás no escape: sobe com carga e giro (em ~1 s), desce devagar
        this.gasN = 32; const g = Math.min(1, 0.45 * load + 0.55 * rpm / pf.rpmRef);
        this.gas += (g - this.gas) * (g > this.gas ? 0.03 : 0.008); const k = Math.sqrt(1 + pf.gasT * this.gas);
        for (const p of this.hot) p.heat(k);
      }
      this.crank = (this.crank + rpm / 120 / fs * 720) % 720;     // graus no ciclo de 720°
      const degPerSec = rpm * 6;
      // VTEC: acima do giro de troca e com o pé embaixo, o comando "bravo" entra em ~20 ms
      let vt = 0;
      if (pf.vtec) { this.vtOn = rpm > pf.vtec.rpm - (this.vtOn ? 150 : 0) && load > 0.55; this.vt += ((this.vtOn ? 1 : 0) - this.vt) * 0.0012; vt = this.vt; }
      const pr = (pf.prBase + pf.prTime * degPerSec) * (vt ? 1 - pf.vtec.sharp * vt : 1);   // tempo de subida do pulso (graus)
      const dphi = degPerSec / fs, kA = Math.exp(-dphi / (0.3 * pr)), kD = Math.exp(-dphi / (2.2 * pr)), kT = Math.exp(-dphi / (3.2 * pr));
      const turb = vt ? pf.turb + pf.vtec.turb * vt : pf.turb;          // VTEC: pulso mais áspero
      let b0 = 0, b1 = 0, in0 = 0, in1 = 0, blockIn = 0, valveIn = 0, edg = 0;
      for (let k = 0; k < this.n; k++) {
        const th = k * this.spacing + this.jit[k] + (pf.imb ? pf.imb.deg[k] : 0);
        // escape: a válvula abre ~140° depois da combustão
        let ph = this.crank - th - 140; ph -= 720 * Math.floor(ph / 720);
        if (ph < this.phE[k]) {                                    // nova combustão neste cilindro
          const lumpy = (pf.cov ?? 0.05) + pf.lumpyIdle * (1 - smooth(pf.idle[0], pf.idle[1], rpm)) + 0.14 * (1 - smooth(0.05, 0.25, load)) * smooth(2000, 4000, rpm);   // lenta irregular e "borbulho" ao tirar o pé
          const a0 = pf.aBase ?? 0.3;   // diesel: sem borboleta, o pulso quase não depende do pé
          let a = (a0 + (1 - a0) * Math.pow(load, 1.2)) * (1 - (pf.aRpm ?? 0.25) + (pf.aRpm ?? 0.25) * rpm / pf.rpmRef) * Math.max(0.3, 1 + this.gauss() * lumpy) * (1 + pf.idleBoost * (1 - smooth(pf.idle[0], pf.idle[1], rpm)));
          if (vt) a *= 1 + pf.vtec.amp * vt;
          if (pf.turbo) a *= 0.7 + pf.turbo.torque * boost;           // com pressão, cada combustão é mais forte
          if (pf.imb) a *= pf.imb.amp[k];                             // cada cilindro queima um pouco diferente (ronco mais grosso)
          if (fuelCut) a *= nt ? pf.nCut.amp : 0.05;                // limitador: sem combustão (na largada, só atrasa a ignição)
          // pós-combustão no escape ao tirar o pé: estalos aleatórios junto com a abertura da válvula
          if (load < 0.12 && this.blipT <= 0 && this.rand() < pf.afterfire * smooth(2600, 6500, rpm)) this.addPop(this.rand() * 0.004, 0.12 + this.rand() * 0.35, this.rand() < 0.12 ? 'bang' : 'crack');
          this.A[k] = a; this.B[k] = (0.08 + 0.3 * load) * (fuelCut ? 0.4 : 1);
          if (pf.edge) { this.eEr[k] = 1; this.eEd[k] = 1; this.eEA[k] = Math.pow(a, pf.edge.p ?? 1) * Math.pow(rpm / pf.rpmRef, pf.edge.q ?? 0); }   // frente mais íngreme com mais pressão e giro
          this.jit[k] = this.gauss() * ((pf.jitHi ?? 0.6) + 2.2 * (1 - smooth(900, 3000, rpm)));
          if (pf.knock) this.knE = Math.max(this.knE, (pf.knock.base + (1 - pf.knock.base) * (1 - load)) * (0.75 + 0.5 * this.rand()));
          blockIn += a; this.eA[k] = 1; this.eD[k] = 1; this.eT[k] = 1;
        }
        this.phE[k] = ph;
        if (pf.edge && this.eEd[k] > 1e-4) { const r = this.eEr[k] *= this.kEr, d = this.eEd[k] *= this.kEd; edg += this.eEA[k] * (1 - r) * d; }
        let x = 0;
        if (ph < 260) {
          const A = this.A[k], nz = this.rand() - 0.5;
          const eA = this.eA[k] *= kA, eD = this.eD[k] *= kD, eT = this.eT[k] *= kT;
          const u = ph / 260, sn = 4 * u * (1 - u);                 // meia-senoide aproximada
          x = (A * (1 - eA) * eD + this.B[k] * sn + nz * (A * turb * eT + this.B[k] * 0.12)) * (pf.shift.manual ? 1 : shiftG);   // manual: só o pé sai (o motor continua soando)
        }
        const y = this.primary[k].run(x);
        if (this.fb[k]) b1 += y; else b0 += y;
        // admissão: a válvula de admissão abre perto do PMS da troca (~360° depois da combustão)
        let pi = this.crank - th - 345; pi -= 720 * Math.floor(pi / 720);
        if (pi < this.phI[k]) { this.Cin[k] = (0.15 + 0.85 * load) * Math.pow(rpm / pf.rpmRef, 1.3); valveIn += 1; }
        this.phI[k] = pi;
        if (pi < 240) { const u = pi / 240, sv = 4 * u * (1 - u), c = this.Cin[k]; const v = -c * sv + (this.rand() - 0.5) * c * 0.5 * sv; if (this.fb[k]) in1 += v; else in0 += v; }
      }
      // bancadas -> cruzamento -> abafador -> ponteira
      const B0 = this.bank[0].run(b0), B1r = this.bank[1].run(b1);
      this.bankDelay.push(B1r); const B1 = this.bankDelay.tap(this.bankD);
      let sum = (B0 + B1) * 0.5;
      if (pf.turbo) {
        if (pf.turbo.lpPow) { const fc = Math.max(150, pf.turbo.lp * Math.pow(rpm / pf.rpmRef, pf.turbo.lpPow)); if (Math.abs(fc - this.tlpF) > 20) { this.turbLp.set('lp', fc, 0.6, fs); this.tlpF = fc; } }
        sum = this.turbLp.run(sum);
      }
      if (this.main) sum = this.main.run(sum);
      const flapT = smooth(pf.flapLoad[0], pf.flapLoad[1], Math.max(load, this.loadS)) * smooth(pf.flapRpm[0], pf.flapRpm[1], rpm);
      this.flap += (flapT - this.flap) * 0.0004;
      const fc = pf.muff[0] + pf.muff[1] * this.flap + rpm * pf.muff[2] + (vt ? pf.vtec.bright * vt : 0);
      if (Math.abs(fc - this.muffF) > 15) { this.muff.set('lp', fc, 0.62, fs); this.muffF = fc; }
      const ch = this.chamber.run(sum);
      let exh = this.muff.run(ch) + this.byp.run(sum) * this.flap * pf.bypMix;
      if (pf.rasp) {   // escape direto (titânio, sem câmaras): o gás passa rasgando junto com cada pulso
        const R = pf.rasp, fl = Math.abs(b0 + b1); this.raspE += (fl - this.raspE) * (fl > this.raspE ? R.att : R.rel);
        exh += this.raspF.run(this.raspH.run(this.rand() - 0.5)) * this.raspE * R.g * (R.base + (1 - R.base) * load) * smooth(R.rpm[0], R.rpm[1], rpm);
      }
      if (pf.roar) {   // rugido: gás turbulento passando em cada pulso, em várias faixas
        const R = pf.roar, fl = Math.abs(b0 + b1); this.roarE += (fl - this.roarE) * (fl > this.roarE ? R.att : R.rel);
        const nz = this.rand() - 0.5; let rr = 0; for (let j = 0; j < this.roarF.length; j++) rr += this.roarF[j].run(nz) * R.bands[j][2];
        exh += rr * this.roarE * R.g * (R.base + (1 - R.base) * load) * smooth(R.rpm[0], R.rpm[1], rpm);
      }
      // estouros: a maior parte sai direto da ponteira (seco), um pouco passa pelo tubo
      const popOut = this.popStep(), popSend = this.popSend;
      exh += popSend;
      const t = this.tail.run(exh);
      const rad = t + pf.rad * (t - this.tPrev); this.tPrev = t;     // irradiação na boca do tubo (realça agudos)
      // admissão: cornetas de cada bancada + caixa de ar; cresce com giro e carga
      const r0 = this.runner[0].run(in0), r1 = this.runner[1].run(in1);
      const ib = r0 + r1;
      const intake = this.inLp.run(this.box[0].run(ib) * 0.9 + this.box[1].run(ib) * 0.6 + ib * 0.15) * (0.25 + 0.75 * smooth(pf.inRpm[0], pf.inRpm[1], rpm)) * (0.3 + 0.7 * load) * (fuelCut ? 0.55 : 1) * (vt ? 1 + pf.vtec.intake * vt : 1);
      // mecânico: tuchos/válvulas e bloco
      const mech = this.valve.run((this.rand() - 0.5) * valveIn * 2 + (this.rand() - 0.5) * 0.02) * 0.05 * (0.3 + rpm / pf.rpmRef) * (1 + vt) * (pf.mech ? pf.mech[0] : 1)
        + this.block.run(blockIn) * 0.12 * (pf.mech ? pf.mech[1] : 1);   // tuchos/válvulas e bloco (mech: mais barulho mecânico)
      let y = rad * 1.0 + intake * pf.inGain + mech + (pf.popPost ? 0 : popOut);
      if (this.oc) y = (rad + intake * pf.inGain + mech) * (pf.ocm.phys || 0) + this.ocStep(rpm, load, fuelCut) * (pf.shift.manual ? 1 : shiftG) + (pf.popPost ? 0 : popOut);
      if (pf.whine) { const W = pf.whine; this.whPh += rpm / 60 * W.ord / fs; this.whPh -= Math.floor(this.whPh); y += Math.sin(TAU * this.whPh) * W.g * (0.4 + 0.6 * load) * (0.5 + rpm / pf.rpmRef); }   // zumbido de correia/câmbio
      if (pf.knock) {   // diesel: cada combustão dá um estalo metálico seco no bloco ("tec-tec"), mais forte em lenta e pé leve
        const K = pf.knock, z = this.rand() - 0.5; let kn = 0; for (let j = 0; j < this.knF.length; j++) kn += this.knF[j].run(z) * K.f[j][2];
        y += kn * this.knE * K.g * (0.5 + 0.5 * rpm / pf.rpmRef); this.knE *= this.knK;
      }
      if (pf.turbo) {
        const T = pf.turbo, sh = this.shaft;
        // assobio do compressor: tom que sobe com a rotação do eixo, com uma leve oscilação
        let wv = 0;
        if (T.whNat) { if (!(this.spinA > 0)) wv = this.whisStep(T.whistle[0] + (T.whistle[1] - T.whistle[0]) * sh); }
        else {
          this.wWob += ((this.rand() - 0.5) * 0.02 - this.wWob) * 0.001;
          this.wPh += (T.whistle[0] + (T.whistle[1] - T.whistle[0]) * sh) * (1 + this.wWob) / fs; this.wPh -= Math.floor(this.wPh); wv = Math.sin(this.wPh * TAU);
        }
        const wl = this.spinA > 0 ? 0 : T.wLevel * sh * sh * (0.35 + 0.65 * Math.max(load, this.bov));   // no flutter o assobio vira o da desaceleração
        const nz = this.rand() - 0.5;
        y += wv * wl + this.whooshF.run(nz) * T.whoosh * (boost * (0.3 + 0.7 * load) + 0.1 * sh);
        if (this.bov > 0.001) { y += this.bovF.run(this.bovH.run(nz)) * T.bov * this.bov; this.bov *= 0.99985; }
      }
      let fl = 0;
      if (this.flu > 0) {
        // FLUTTER (surge do compressor): com a borboleta fechada o ar pressurizado volta pelo compressor, que
        // ainda gira; o fluxo vai e volta em ciclos regulares (~11 por segundo, ditados pelo volume da tubulação).
        // Em cada ciclo o rotor "engasga" e solta uma nota curta (~45 ms) que escorrega para baixo (~15%) — o "tiu".
        // A nota acompanha a rotação do turbo, que vai caindo; a força sobe nos primeiros ciclos e depois some.
        const F = pf.turbo.flutter, t = this.fluT, R = this.rand; this.fluT += 1 / fs;
        if (load > 0.4) this.flu *= 0.999;                       // pisou de novo: acaba
        const pr = this.fP * Math.exp(-t / F.bleed);                 // pressão que ainda resta: com mais pressão o ciclo é mais lento
        this.fluPh += (F.rate[0] + (F.rate[1] - F.rate[0]) * (1 - pr)) * this.fRate * this.fluJ / fs;
        if (this.fluPh >= 1 && t < this.fLen) {
          this.fluPh -= 1; this.fluJ = 1 + (R() - 0.5) * 2 * F.jit;
          this.cA = this.flu * smooth(-0.02, this.fRise, t) * Math.exp(-t / this.fTau) * (0.8 + 0.4 * R());
          this.cT = -F.lead; this.cDur = F.dur * (0.85 + 0.3 * R()); this.nA = 1; this.cF = this.fF0 * Math.exp(-t / F.fTau) * (1 + (R() - 0.5) * F.fJit);
        }
        if (this.cT < 0 && this.cT > -1) this.cT += 1 / fs;
        else if (this.cT >= 0) {
          const u = this.cT / this.cDur, w = u < F.att ? 0.5 - 0.5 * Math.cos(Math.PI * u / F.att) : 0.5 + 0.5 * Math.cos(Math.PI * (u - F.att) / (1 - F.att));
          this.fmN += ((R() - 0.5) - this.fmN) * 0.02;              // a nota treme um pouco (fluxo turbulento)
          this.tPh += this.cF * (1 + F.glide * (0.5 - u) + F.fm * this.fmN * 4) / fs; this.tPh -= Math.floor(this.tPh);
          const tone = Math.sin(TAU * this.tPh) + F.h2 * Math.sin(2 * TAU * this.tPh) + F.h3 * Math.sin(3 * TAU * this.tPh);
          fl = tone * F.tone * w * this.cA * F.level;
          this.cT += 1 / fs; if (this.cT >= this.cDur) this.cT = -1;
        }
        // sopro de ar: contínuo enquanto dura o flutter, pulsando a cada ciclo (chega antes da nota: o "t" do "tchu")
        this.nE += (this.nA - this.nE) * this.nAtt; this.nA *= this.nDec;
        const tr = this.flu * smooth(-0.005, F.airRise, t) * Math.exp(-t / this.fAirTau) * (1 - smooth(this.fLen - 0.3, this.fLen, t)), z = R() - 0.5;
        fl += (this.fluLp.run(this.fluHp.run(z)) * F.noise + this.fluHl.run(this.fluHh.run(z)) * F.air[0]) * tr * (F.bed + this.nE) * F.level;
        if (this.fluW > 0.001) { fl += this.fluLo.run(R() - 0.5) * this.fluW * F.whump[1] * F.level; this.fluW *= this.fluWk || (this.fluWk = Math.exp(-1 / (0.03 * fs))); }
        if ((t >= this.fLen && this.cT === -1) || this.flu < 0.005) this.flu = 0;
      }
      if (this.spinA > 0) {   // o rotor do turbo perdendo rotação: o assobio segura um instante e desce
        const F = pf.turbo.flutter, st = this.spinT, k = Math.exp(-Math.max(0, st - F.spin[0]) / F.spin[1]); this.spinT += 1 / fs;
        let sv;
        if (pf.turbo.whNat) sv = this.whisStep(this.spinF0 * (F.spin[2] + (1 - F.spin[2]) * k));
        else { this.sPh += this.spinF0 * (F.spin[2] + (1 - F.spin[2]) * k) / fs; this.sPh -= Math.floor(this.sPh); sv = Math.sin(TAU * this.sPh); }
        fl += sv * F.spin[3] * this.spinA * Math.exp(-st / F.spin[4]) * smooth(0, 0.03, st) * F.level;
        if (st > 4 || load > 0.4) this.spinA = 0;
      }
      if (this.eq) { let yq = y; for (let j = 0; j < this.eq.length; j++) yq += this.eq[j].run(y) * pf.eq[j][2]; y = yq; }   // ressonâncias do abafador/ponteiras
      if (this.peq) for (let j = 0; j < this.peq.length; j++) y = this.peq[j].run(y);
      if (pf.edge && !this.oc) fl += this.edgeLp.run(this.edgeHp[1].run(this.edgeHp[0].run(edg))) * pf.edge.g * (pf.shift.manual ? 1 : shiftG);
      if (pf.popPost) y += (popOut + (this.popBody ? this.popBody.run(popOut) * pf.popBody[2] : 0)) * pf.popPost;   // corpo do estouro (~600 Hz)
      y = this.dc.run(this.outLp.run(y)) + fl;
      if (pf.lim) {   // limitador: nos picos abaixa o volume por um instante (sem deformar a onda)
        const T = pf.lim.thr / pf.gain, ay = Math.abs(y), gt = ay > T ? T / ay : 1;
        if (this.laL) {
          const L = this.laL; this.laR[this.laW] = gt; this.laW = this.laW === L ? 0 : this.laW + 1;
          if (gt <= this.laH) { this.laH = gt; this.laHn = L + 1; }               // menor ganho pedido na janela
          else if (--this.laHn <= 0) { let m = 1; for (let j = 0; j <= L; j++) if (this.laR[j] < m) m = this.laR[j]; this.laH = m; this.laHn = L + 1; }
          const h = this.laH; this.limG = h < this.limG ? h : this.limG + (h - this.limG) * this.limRel;
          this.laSum += this.limG - this.laS[this.laBi]; this.laS[this.laBi] = this.limG; this.laBi = this.laBi + 1 === L ? 0 : this.laBi + 1;
          const d = this.laD[this.laDi]; this.laD[this.laDi] = y; this.laDi = this.laDi + 1 === L ? 0 : this.laDi + 1;
          y = d * Math.min(1, this.laSum / L);
        } else {
          if (gt < this.limG) this.limG = gt; else this.limG += (1 - this.limG) * this.limRel;
          y *= this.limG;
        }
      }
      const D = pf.drive || 1; y = Math.tanh(y * 0.9 * D) / D;     // só uma proteção suave, sem distorcer
      out[i] = y * vol * pf.gain;
    }
    for (let ch = 1; ch < outputs[0].length; ch++) outputs[0][ch].set(out);
    return true;
  }
}
// carros comuns do trânsito: um motor para cada modelo, todos aspirados. Cada um tem uma "assinatura" exagerada de
// propósito, para dar para reconhecer de longe no meio da rua: o volume (picape V8, cupê e esportivo bem mais altos que
// o hatch e a minivan), o ritmo (três cilindros tremido, V8 borbulhando, diesel batendo) e as ressonâncias do escape.
// Nenhum copia um carro de jogador.
{
  const AUTO = { dur: 0.42, depth: 0.32, manual: false, pop: false }, MAN = { dur: 0.45, depth: 0.85, manual: true, pop: false };
  const T = {   // o que é igual em todos: sem VTEC, sem turbo, válvula do abafador fechada em baixa
    vtec: null, afterfire: 0, popScale: 0, shift: MAN, flapLoad: [0.1, 0.9], flapRpm: [0, 1], bypHp: 200, bypMix: 0.4,
    primG: -0.36, primLp: [3400, 120], banks: [[0.5, -0.3, 2500], [0.5, -0.3, 2500]], bankD: 0, limRise: [11000, 3000], limH: [150, 170],
    runner: [[0.33, 0.5, 3200], [0.35, 0.5, 3100]], box: [[700, 1.4], [1900, 2.4]], inLp: 4000, inRpm: [2500, 6500], idleBoost: 0.6,
    mech: [0.4, 0.4], gasT: 0.6,   // gás do escape esquenta com carga e giro: as ressonâncias sobem (até ~14%)
  };
  const P = (o) => ({ ...T, ...o, limDrop: o.limit - 300, rpmRef: o.limit });
  Object.assign(PROFILES, {
    // Compacto 1.0 de 3 cilindros: o "tremido" de três cilindros (uma combustão a cada 240°, puxando de um lado e
    // do outro), lenta que sacode, escape fininho de lata: som pequeno e anasalado, baixinho
    trf_compacto: P({ cyl: 3, bank: [0, 0, 0], primary: [0.4, 0.42, 0.41], banks: [[0.4, -0.25, 2800], [0.4, -0.25, 2800]],
      main: [2.0, 450, -0.3, 2400], chamber: [0.2, 450, 0.3, 2000], tail: [0.2, 400, -0.4, 3200], muff: [700, 1600, 0.12],
      box: [[900, 1.6], [2400, 2.4]], inGain: 0.6, limit: 6500, idle: [850, 2000], lumpyIdle: 0.2, cov: 0.06,
      imb: { amp: [1, 0.78, 1.18], deg: [0, 4, -3] }, prBase: 8, prTime: 0.00025, turb: 0.35, rad: 2.4,
      peq: [[150, 0.7, -6, 'ls'], [550, 1.4, 8, 'pk'], [1700, 1.8, 6, 'pk'], [4500, 0.7, -6, 'hs']], valveF: 6000, gain: 0.446 }),
    // Hatch 1.6 moderno: quase não se ouve; um zumbido liso e redondo ("ummm") que sobe com a admissão
    trf_hatch: P({ cyl: 4, bank: [0, 1, 0, 1], primary: [0.5, 0.53, 0.51, 0.54], main: [2.8, 450, -0.28, 1800],
      chamber: [0.4, 450, 0.45, 1200], tail: [0.25, 400, -0.4, 2200], muff: [400, 850, 0.07],
      box: [[480, 1.2], [1300, 1.8]], inLp: 2600, inGain: 1.4, limit: 6500, idle: [750, 1900], lumpyIdle: 0.02, cov: 0.02,
      prBase: 11, prTime: 0.0003, turb: 0.2, rad: 1.4, peq: [[220, 1.2, 6, 'pk'], [1000, 0.7, -10, 'hs']], mech: [0.15, 0.2], gain: 0.277 }),
    // Cupê 2.0 dos anos 90 com escape esportivo reto: alto, áspero e metálico ("aaah"), coletor 4-1 e estalos ao tirar o pé
    trf_cupe: P({ cyl: 4, bank: [0, 0, 0, 0], primary: [0.62, 0.64, 0.63, 0.65], banks: [[0.55, -0.2, 3000], [0.55, -0.2, 3000]],
      main: [2.2, 450, -0.22, 3000], chamber: [0.15, 450, 0.2, 2600], tail: [0.32, 400, -0.35, 3400], muff: [1400, 3200, 0.22], bypMix: 0.9,
      box: [[650, 1.3], [1800, 2.2]], inLp: 5000, inGain: 0.5, inRpm: [3000, 7000], limit: 7000, idle: [800, 2200], lumpyIdle: 0.06,
      imb: { amp: [1, 0.95, 1.05, 0.97], deg: [0, 1, -1, 0.5] }, prBase: 5.5, prTime: 0.0002, turb: 0.7, rad: 3.2,
      rasp: { f: [1800, 1.1], hp: 900, att: 0.05, rel: 0.002, g: 1.3, base: 0.25, rpm: [3000, 7000] },
      peq: [[200, 0.7, -4, 'ls'], [900, 1.4, 6, 'pk'], [2300, 1.6, 8, 'pk']], afterfire: 0.01, popScale: 0.45, valveF: 5200, gain: 0.846 }),
    // Sedã 4.1 de 6 em linha, antigo: ordem 1-5-3-6-2-4, escape único comprido, carburador: um "vrooom" grave,
    // macio e redondo, girando baixo, com a lenta um pouco ondulada
    trf_seda: P({ cyl: 6, bank: [0, 1, 0, 1, 0, 1], primary: [0.62, 0.7, 0.66, 0.74, 0.6, 0.68], primG: -0.4, primLp: [2400, 80],
      banks: [[0.8, -0.3, 1900], [0.86, -0.3, 1800]], bankD: 0.0002, main: [3.6, 450, -0.34, 1400], chamber: [0.45, 450, 0.45, 1100],
      tail: [0.35, 400, -0.4, 1800], muff: [360, 900, 0.07], box: [[300, 1], [800, 1.4]], inLp: 2000, inGain: 0.7, inRpm: [2000, 4800],
      limit: 4800, idle: [650, 1600], lumpyIdle: 0.12, cov: 0.05, imb: { amp: [1, 0.96, 1.04, 0.97, 1.03, 0.98], deg: [0, 2, -1, 1, -2, 1] },
      prBase: 12, prTime: 0.0004, turb: 0.25, rad: 1.2, peq: [[190, 1.4, 5, 'pk'], [520, 1.3, 7, 'pk'], [2000, 0.7, -7, 'hs']],
      mech: [0.5, 0.6], blockF: 800, gain: 0.537 }),
    // Perua 1.8 8V cansada: tucho batendo alto ("tic-tic-tic"), ronco oco de carroceria grande, escape vazando (chiado
    // a cada pulso) e funcionamento meio irregular
    trf_perua: P({ cyl: 4, bank: [0, 1, 1, 0], primary: [0.46, 0.5, 0.48, 0.52], main: [2.8, 450, -0.3, 1900],
      chamber: [0.3, 450, 0.4, 1600], tail: [0.26, 400, -0.4, 2400], muff: [600, 1300, 0.1],
      box: [[560, 1.2], [1600, 2]], inLp: 3500, inGain: 0.5, limit: 6200, idle: [750, 1900], lumpyIdle: 0.14, cov: 0.1,
      imb: { amp: [1, 0.86, 1.12, 0.92], deg: [0, 3, -2, 2] }, prBase: 9, prTime: 0.00032, turb: 0.6, rad: 2,
      rasp: { f: [3000, 1.5], hp: 1800, att: 0.1, rel: 0.004, g: 0.6, base: 0.6, rpm: [600, 3000] },
      peq: [[180, 2, 9, 'pk'], [700, 1.5, 6, 'pk'], [2500, 0.7, -4, 'hs']], mech: [3.2, 1.2], valveF: 3800, gain: 0.5 }),
    // Minivan 2.4 automática: motor quase mudo ("mmm") e o zumbido fino da correia e do câmbio automático
    trf_minivan: P({ cyl: 4, bank: [0, 1, 0, 1], primary: [0.52, 0.56, 0.54, 0.58], main: [3.4, 450, -0.3, 1400],
      chamber: [0.5, 450, 0.5, 900], tail: [0.22, 400, -0.4, 1800], muff: [300, 600, 0.05],
      box: [[380, 1], [1000, 1.4]], inLp: 2000, inGain: 0.5, limit: 6200, idle: [700, 1800], lumpyIdle: 0.02, cov: 0.02,
      prBase: 14, prTime: 0.0004, turb: 0.1, rad: 1.0, peq: [[110, 1, 6, 'pk'], [600, 0.7, -12, 'hs']], mech: [0.1, 0.15],
      whine: { ord: 11, g: 0.006 }, shift: AUTO, gain: 0.338 }),
    // Jipe 2.8 diesel aspirado: sem borboleta (sopra forte mesmo em lenta), o estalo metálico do diesel em cada
    // combustão ("tec-tec-tec"), giro baixo, escape curto na lateral
    trf_jipe: P({ cyl: 4, bank: [0, 1, 1, 0], primary: [0.55, 0.6, 0.57, 0.62], banks: [[0.5, -0.3, 1600], [0.54, -0.3, 1500]], bankD: 0.0002,
      main: [1.8, 450, -0.3, 1300], chamber: [0.3, 450, 0.35, 1000], tail: [0.15, 400, -0.3, 1800], muff: [300, 700, 0.06],
      box: [[220, 1], [600, 1.3]], inLp: 1500, inGain: 0.6, inRpm: [1500, 4200], limit: 4200, idle: [750, 1500], lumpyIdle: 0.05, cov: 0.05,
      aBase: 0.75, imb: { amp: [1, 0.9, 1.1, 0.95], deg: [0, 2, -2, 1] }, prBase: 14, prTime: 0.0004, turb: 0.35, rad: 1.2,
      knock: { f: [[1300, 1.3, 1], [2800, 2, 0.4], [4800, 3, 0.12]], dec: 0.0025, base: 0.45, g: 1.6 }, mech: [1.2, 3], blockF: 700, idleBoost: 0.2,
      peq: [[90, 0.7, 4, 'ls'], [300, 1.2, 5, 'pk']], gain: 0.702 }),
    // Picape grande 5.0 V8 com comando bravo: virabrequim em cruz (ordem 1-8-4-3-6-5-7-2), pulsos desiguais em cada
    // bancada e lados com caminhos diferentes: o "borbulho" grave e marcado de V8, com a lenta galopando
    trf_picape: P({ cyl: 8, bank: [0, 1, 1, 0, 1, 0, 0, 1], primary: [0.72, 0.8, 0.76, 0.7, 0.84, 0.74, 0.78, 0.82], primG: -0.38, primLp: [2600, 60],
      banks: [[0.95, -0.32, 1700], [1.2, -0.32, 1600]], bankD: 0.0012, main: [3.0, 450, -0.3, 1500], chamber: [0.4, 450, 0.4, 1200],
      tail: [0.32, 400, -0.4, 1900], muff: [380, 1000, 0.08], box: [[240, 1], [650, 1.3]], inLp: 1500, inGain: 0.5, inRpm: [2500, 5600],
      limit: 5600, idle: [600, 1600], lumpyIdle: 0.22, cov: 0.08, imb: { amp: [1, 1.16, 0.84, 1.1, 0.9, 1.18, 0.82, 1.04], deg: [0, 3, -3, 2, -2, 3, -3, 0] },
      prBase: 11, prTime: 0.00035, turb: 0.3, rad: 1.1, peq: [[100, 1, 8, 'pk'], [330, 1.3, 5, 'pk'], [1300, 0.7, -9, 'hs']],
      mech: [0.3, 0.8], blockF: 650, shift: AUTO, gain: 0.62 }),
    // SUV 3.5 V6 24V: seis cilindros lisos e encorpados; em giro alto aparece o ronco da admissão do V6
    trf_suv: P({ cyl: 6, bank: [0, 1, 0, 1, 0, 1], primary: [0.45, 0.47, 0.46, 0.48, 0.45, 0.47], primLp: [3000, 60],
      banks: [[0.7, -0.25, 2400], [0.7, -0.25, 2400]], main: [3.6, 450, -0.3, 1500], chamber: [0.5, 450, 0.5, 1100],
      tail: [0.2, 400, -0.4, 2200], muff: [480, 1400, 0.1], box: [[400, 1.1], [1100, 1.5]], inLp: 3000, inGain: 1.3, inRpm: [3500, 6300],
      limit: 6300, idle: [650, 1800], lumpyIdle: 0.03, cov: 0.04, prBase: 10, prTime: 0.0003, turb: 0.4, rad: 1.4,
      peq: [[100, 0.7, 3, 'ls'], [2500, 0.7, -5, 'hs']], mech: [1, 1], shift: AUTO, gain: 0.793 }),
    // Esportivo 1.3 de dois rotores (motor rotativo, Wankel): sem válvulas; as janelas de escape abrem de uma vez e
    // cada pulso sai seco e áspero (o "brap"), lenta engasgada, zumbido agudo em cima e estalos ao tirar o pé
    trf_esportivo: P({ cyl: 4, bank: [0, 1, 0, 1], primary: [0.3, 0.3, 0.31, 0.31], primG: -0.3, primLp: [3800, 60],
      banks: [[0.5, -0.2, 3500], [0.5, -0.2, 3500]], main: [2.4, 450, -0.25, 3000], chamber: [0.2, 450, 0.2, 2600],
      tail: [0.3, 420, -0.3, 3600], muff: [1100, 2800, 0.18], bypMix: 0.75, runner: [[0.2, 0.5, 4000], [0.21, 0.5, 3900]],
      box: [[800, 1.4], [2000, 2.2]], inLp: 6000, inGain: 1.0, inRpm: [3500, 8800], limit: 8800, idle: [900, 2400],
      lumpyIdle: 0.3, cov: 0.12, idleBoost: 1.2, imb: { amp: [1, 0.92, 1, 0.92], deg: [0, 1, 0, 1] },
      prBase: 3, prTime: 0.00012, turb: 1.2, rad: 3.4, mech: [0, 0.3],
      rasp: { f: [2200, 0.9], hp: 1200, att: 0.08, rel: 0.003, g: 0.7, base: 0.3, rpm: [2500, 8000] },
      peq: [[1300, 1.4, 6, 'pk'], [3000, 1.6, 5, 'pk']],
      shift: { dur: 0.22, depth: 0.9, manual: true, pop: false }, afterfire: 0.012, popScale: 0.35, gain: 0.91 }),
    // Uno Mille Fire 1.0 8V: quatro cilindros pequeno de coletor de ferro 4-2-1 e um abafador só. Zumbido nasal e meio
    // rouco ("nhééém") que sobe fino, com o chiado da caixa do filtro de ar no pé embaixo e o tec-tec do comando
    trf_uno: P({ cyl: 4, bank: [0, 1, 0, 1], primary: [0.42, 0.44, 0.43, 0.45], primLp: [3000, 120],
      banks: [[0.45, -0.3, 2600], [0.47, -0.3, 2600]], bankD: 0.0004, main: [2.4, 450, -0.3, 2200], chamber: [0.3, 450, 0.4, 1600],
      tail: [0.22, 400, -0.4, 2800], muff: [600, 1300, 0.1], box: [[560, 1.3], [1500, 2.0]], inLp: 3400, inGain: 1.2, inRpm: [2500, 6500],
      limit: 6500, idle: [850, 2000], lumpyIdle: 0.125, cov: 0.1, imb: { amp: [1, 0.93, 1.05, 0.96], deg: [0, 2, -1, 1] }, outLp: 5510,
      prBase: 9, prTime: 0.00028, turb: 0.426, rad: 2.0, mech: [0.6, 0.45], valveF: 5200, blockF: 1300,
      rasp: { f: [1600, 0.7], hp: 400, att: 0.05, rel: 0.003, g: 0.555, base: 0.5, rpm: [1500, 6500] },
      peq: [[160, 0.8, 2, 'pk'], [420, 1.0, -5, 'pk'], [880, 1.3, 5, 'pk'], [1300, 1.5, 4, 'pk'], [4200, 0.7, -4, 'hs'], [1200, 0.7, 5.6, 'hs']], gain: 0.571 }),
  });
  // Ajuste fino contra gravações reais (Freesound: V8 de picape, seis em linha, diesel, V6, 4 cilindros e rotativo):
  // em cada motor, só 5 botões foram mexidos para chegar perto do som de verdade sem perder o timbre próprio:
  // agudos acima de 1,2 kHz (dB), ruído do gás passando no escape, variação entre combustões, aspereza do pulso e corte final
  const AJ = {compacto:  [-3.98,  0.71,  2.18,  0.7,  5900],  hatch:  [2.89,  1.07,  2.34,  2.29,  4515],  cupe:  [-3.46,  0.27,  1.84,  0.5,  5411],  seda:  [-3.59,  0.63,  2.35,  1.06,  6524],  perua:  [-1.42,  0.7,  2.27,  2.42,  4266],  minivan:  [4.08,  1.82,  2.5,  2.94,  4417],  jipe:  [-2.88,  0.3,  1.8,  0.68,  5983],  picape:  [-8.35,  2.0,  2.35,  3,  6609],  suv:  [-6.53,  0.94,  2.5,  0.5,  5014],  esportivo:  [-3.46,  0.27,  1.84,  0.5,  5411]};
  for (const [k, [hs, flow, cv, tb, lp]] of Object.entries(AJ)) {
    const b = PROFILES['trf_' + k];
    PROFILES['trf_' + k] = { ...b, peq: [...(b.peq || []), [1200, 0.7, hs, 'hs']], cov: (b.cov ?? 0.05) * cv, lumpyIdle: b.lumpyIdle * cv, turb: b.turb * tb, outLp: lp,
      rasp: b.rasp ? { ...b.rasp, g: b.rasp.g * flow + 0.001 } : { f: [1500, 0.6], hp: 300, att: 0.05, rel: 0.003, g: flow, base: 0.5, rpm: [0, 1] } };
  }
  // Uno de jogador (mais perto da câmera: +4 dB) e o Uno com escada: escape furado (mais alto e rasgado), estalos ao
  // tirar o pé e um assobio que ninguém sabe de onde vem (o segredo da aceleração dele)
  const U = PROFILES.trf_uno;
  PROFILES.uno = { ...U, gain: +(U.gain * 1.6).toFixed(3) };
  PROFILES.uno_esc = { ...U, gain: +(U.gain * 1.6).toFixed(3), rasp: { ...U.rasp, g: U.rasp.g * 1.9, base: 0.7 }, muff: [900, 2100, 0.16], bypMix: 0.75,
    afterfire: 0.02, popScale: 0.7, whine: { ord: 4.3, g: 0.022 }, cov: U.cov * 1.3, lumpyIdle: U.lumpyIdle * 1.6 };
  PROFILES.trf_unoesc = { ...PROFILES.uno_esc, gain: +(U.gain * 1.0).toFixed(3) };
}
registerProcessor('boxer-six', EngineProcessor);

// ---------------------------------------------------------------- V8 de virabrequim cruzado
// Mercedes-AMG M156 6.2 (C63 AMG W204). No ciclo todo as 8 combustões são regulares (a cada 90°),
// mas, com o virabrequim cruzado, em CADA bancada elas chegam desiguais (180°, 270°, 180°, 90°).
// Cada bancada tem o próprio escape, e os dois lados têm comprimentos diferentes até a traseira:
// o microfone atrás do carro ouve essas batidas desiguais. Por isso o que domina são as
// meias-ordens (1,5ª e 2,5ª ordem do giro), e não a frequência de explosão (4ª ordem): o V8 soa
// grave, "lento" e pesado, com o borbulho típico. Medido na gravação do escape da C63:
// a 3.600 rpm as linhas mais fortes estão em 90, 120 e 150 Hz (1,5ª, 2ª e 2,5ª ordem), e a 4ª
// ordem (240 Hz) fica uns 15 dB abaixo.
// Camadas: pulso de cada cilindro (abertura da válvula + empurrão do pistão, com variação de
// combustão a combustão) → coletor de cada cilindro → tubo da bancada → caminho até a traseira →
// ressonador grave + abafador → ponteiras (esquerda e direita separadas) → microfone; mais o
// ronco turbulento do gás em cada saída, o grave dos tubos largos, a admissão, o mecânico,
// os estalos do escape, o corte do câmbio e o limitador.
const V8_PROFILES = {
  c63: {
    bank: [1, 0, 1, 0, 0, 1, 0, 1],                          // ordem 1-5-4-8-6-3-7-2 (1 a 4 de um lado, 5 a 8 do outro)
    header: [0.5, 0.46, 0.55, 0.49, 0.52, 0.57, 0.45, 0.53],  // coletores (m)
    runner: [0.35, 0.92, 0.58, 0.74, 0.44, 0.86, 0.62, 0.4],   // distância de cada cilindro até a junção (coletor de fábrica, desigual)
    gapAmp: [0.72, 1, 1.22],                                 // força do pulso se o vizinho de bancada descarregou 90°, 180° ou 270° antes (contrapressão)
    imb: { amp: [1, 0.86, 1.12, 0.94, 1.08, 0.84, 1.15, 0.96], deg: [0, 2.5, -1.5, 1, -2.5, 1.5, -1, 3] },
    pipe: [1.12, 1.25], pipeG: -0.4, pipeLp: 700,            // tubo de cada bancada: ressoa em ~80-90 Hz
    trans: [0.6, 1.9],                                       // caminho extra até a traseira (um lado dá a volta mais longa)
    helm: [[118, 0.8], [104, 0.8]], helmG: 1.1,                // ressonador grave de cada lado
    muff: [700, 3000, 0.18],                                 // abafador: corte (Hz) base, + pé no fundo, + por rpm
    tail: [0.3, 0.34], tailG: -0.12, rad: 3, mic: [1, 0.5, 0.0006], prBase: 7, prTime: 0.00028, turb: 1,     // ponteiras; microfone: ganho dos lados e atraso do lado de lá
    overrun: 0.3, noise: [1.2, [460, 1, 0.8], [1250, 0.9, 1], [2600, 1.1, 0.5]], rumble: 5, intake: 0.22,   // ronco turbulento: faixas (Hz, Q, peso)
    rpmRef: 7200, idle: [680, 2300], limit: 7200, limDrop: 4200, limRise: [6500, 2000], limH: [260, 220],
    nLim: 3900, nCut: { limDrop: 2200, limRise: [4200, 1500], limH: [220, 200] },   // corte de ponto morto (~4.000 rpm, como no vídeo)
    eq: [[1250, 1.2, 1.2]],
    afterfire: 0.01, popScale: 1.2, pre: 0.2, gain: 0.38,
    // troca (7G SPEEDSHIFT): a ignição atrasa (ronco cai e fica áspero, "brap"), a marcha entra e o giro desce,
    // a força volta aos poucos. Tempos em segundos: queda, segura, volta
    shift: { cut: 0.03, hold: 0.13, ret: 0.1, depth: 0.6, rasp: 1.8, brap: [2, 3] },
  },  // Dodge Challenger SRT Demon: HEMI 6.2 (ordem 1-8-4-3-6-5-7-2) com escape em X (as bancadas se misturam e a 4ª ordem
  // domina, como nas gravações) e o assobio do compressor de parafuso duplo, 11,5× o giro do virabrequim (medido)
  demon: {bank: [0, 1, 1, 0, 1, 0, 0, 1], header: [0.48, 0.5, 0.46, 0.52, 0.49, 0.47, 0.51, 0.5], runner: [0.42, 0.56, 0.5, 0.62, 0.46, 0.58, 0.52, 0.44], gapAmp: [0.8, 1, 1.2], imb: {amp: [1, 0.97, 1.03, 0.98, 1.02, 0.97, 1.03, 0.99], deg: [0, 1, -1, 0.5, -1, 1, -0.5, 1]}, pipe: [1.4, 1.46], pipeG: -0.4, pipeLp: 650, xpipe: 0, trans: [1, 1.15], helm: [[96, 0.8], [92, 0.8]], helmG: 0.4, muff: [900, 3000, 0.2], tail: [0.3, 0.32], tailG: -0.12, rad: 3, mic: [1, 0.85, 0.0004], prBase: 7, prTime: 0.00028, turb: 1.2, overrun: 0.6, noise: [1.2, [500, 1, 0.8], [1400, 0.9, 1.1], [3000, 1.1, 0.6]], rumble: 2, intake: 0.3, rpmRef: 6500, idle: [750, 2200], limit: 6500, limDrop: 4000, limRise: [6000, 2000], limH: [220, 200], nLim: 4000, nCut: {limDrop: 2200, limRise: [4200, 1500], limH: [220, 200]}, eq: [[1100, 1.2, 1]], afterfire: 0.045, popScale: 1.6, pre: 0.2, gain: 0.43, shift: {cut: 0.025, hold: 0.09, ret: 0.12, depth: 0.5, rasp: 1.3, brap: [1, 2]}, sc: {ord: 11.5, h: [1, 0.25, 0.16, 0.1, 0.07, 0.05], lvl: 0.7, rexp: 1.6, load: [0.08, 0.92], fm: 0.01, hiss: 0.5, hzk: 2, lp: 7000, jit: 0.005, jitF: 0.0043, wander: 0.25, am: 0.1, form: [[1150, 1.4, 3], [2600, 2, 3], [3900, 2, 3]], air: [2600, 0.8], airL: 0.25, refl: [0.0023, 0.45, 0.0061, 0.25]}, lo: 0.65, lim2: {g: {mode: "seq", drop: 3000, rise: [2600, 400], h: [40, 90], k: 0.004, cutAmp: 0.12, cutN: 0.7, pop: 0.03}, n: {mode: "seq", drop: 5000, rise: [4500, 600], h: [60, 160], k: 0.004, cutAmp: 0.12, cutN: 0.7, pop: 0.03}}},
};

class V8Processor extends AudioWorkletProcessor {
  static get parameterDescriptors() { return EngineProcessor.parameterDescriptors; }
  constructor(opts) {
    super();
    const fs = this.fs = sampleRate, po = (opts && opts.processorOptions) || {}, C_HOT = 530;
    let s = ((po.seed || 1) * 9301 + 49297) | 0 || 1; this.rand = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
    this.gauss = () => (this.rand() + this.rand() + this.rand() - 1.5) * 1.41;
    const pf = this.pf = V8_PROFILES[po.profile] || V8_PROFILES.c63;
    this.hdr = pf.header.map((m, k) => new Pipe(m, C_HOT, -0.28, 2600 - k * 60, fs));
    this.run = pf.runner.map(m => ({ d: new Delay(Math.ceil(m / C_HOT * fs) + 8), t: Math.max(2, m / C_HOT * fs) }));   // cada pulso chega à junção num tempo diferente
    this.side = [0, 1].map(b => {
      const tD = Math.max(2, pf.trans[b] / C_HOT * fs);
      return { pipe: new Pipe(pf.pipe[b], C_HOT, pf.pipeG, pf.pipeLp, fs), d: new Delay(Math.ceil(tD) + 8), e: new Delay(Math.ceil(tD) + 8), tD,
        helm: new Biquad().set('bp', pf.helm[b][0], pf.helm[b][1], fs), m1: new Biquad(), m2: new Biquad(), mF: 0,
        tail: new Pipe(pf.tail[b], 420, pf.tailG, 2400, fs), prev: 0, env: 0,
        nz: pf.noise.slice(1).map(n => new Biquad().set('bp', n[0], n[1], fs)) };
    });
    this.micD = new Delay(Math.ceil(pf.mic[2] * fs) + 8); this.micT = Math.max(2, pf.mic[2] * fs);
    this.rumB = new Biquad().set('bp', 95, 0.7, fs); this.rumL = new Biquad().set('lp', 160, 0.7, fs);
    this.inBox = [new Biquad().set('bp', 320, 1.2, fs), new Biquad().set('bp', 760, 1.6, fs)]; this.inLp = new Biquad().set('lp', 2200, 0.7, fs);
    this.valve = new Biquad().set('bp', 4300, 2, fs); this.block = new Biquad().set('bp', 1050, 4, fs);
    this.outLp = new Biquad().set('lp', 9000, 0.7, fs); this.dc = new Biquad().set('hp', 36, 0.7, fs);
    this.eq = pf.eq.map(e => new Biquad().set('bp', e[0], e[1], fs));
    // compressor (Demon): assobio dos rotores preso ao giro (ordem `ord` do virabrequim) e o chiado do ar passando por eles
    if (pf.sc) {
      const C = pf.sc, nh = C.h.length;
      this.sc = { cnt: 0, inM: 0, ph: 0, w: 0, jt: 0, jt2: 0, inR: 1e-6, amS: 1, hs: new Float32Array(nh), hg: new Float32Array(nh).fill(1), hp: Float32Array.from(C.h, (_, k) => k * 2.1),
        lp: new Biquad().set('lp', C.lp, 0.7, fs), form: (C.form || []).map(r => new Biquad().set('pk', r[0], r[1], fs, r[2])),
        air: new Biquad().set('bp', (C.air || [2600])[0], (C.air || [0, 0.8])[1], fs), refl: new Delay(Math.ceil(0.012 * fs) + 8) };
    } else this.sc = null;
    // intervalo até a combustão anterior da mesma bancada (90°, 180° ou 270° no V8 cruzado)
    this.gapK = pf.bank.map((b, k) => { let j = 1; while (pf.bank[(k - j + 8) % 8] !== b) j++; return pf.gapAmp[Math.min(2, j - 1)]; });
    this.A = new Float32Array(8); this.B = new Float32Array(8); this.Cin = new Float32Array(8); this.jit = new Float32Array(8);
    this.phE = new Float32Array(8).fill(719); this.phI = new Float32Array(8).fill(719);
    this.eA = new Float32Array(8); this.eD = new Float32Array(8); this.eT = new Float32Array(8);
    this.crank = 0; this.rpmS = 700; this.loadS = 0; this.lim = false; this.limCut = false; this.rL = 0; this.limH = 300; this.flowS = 0; this.q = 0; this.qAcc = 0; this.cg = 0; this.cgT = 0;
    this.shiftT = 0; this.shiftN = 1; this.blipT = 0; this.pops = []; this.popSend = 0; this.neutral = false;
    this.port.onmessage = e => {
      if (e.data.stop) { this.dead = true; return; }
      const d = e.data;
      if ('neutral' in d) this.neutral = !!d.neutral;
      if (d.pop) this.popBurst(d.pop * pf.popScale);
      if (d.shift) {
        const S = pf.shift; this.shiftN = this.shiftT = Math.round((S.cut + S.hold + S.ret) * fs);
        // "brap": a ignição atrasada queima parte da mistura no escape — alguns estalos curtos e grossos
        let t = 0.012 + this.rand() * 0.01; const n = S.brap[0] + Math.floor(this.rand() * (S.brap[1] + 1));
        for (let j = 0; j < n; j++) { this.addPop(t, 0.12 + this.rand() * 0.2, this.rand() < 0.2 ? 'bang' : 'crack'); t += 0.014 + this.rand() * 0.022; }
      }
      if (d.blip) this.blipT = Math.round(0.16 * fs);
    };
  }
  process(_, outputs, P) {
    if (this.dead) return false;
    const out = outputs[0][0]; if (!out) return true;
    const fs = this.fs, N = out.length, vol = P.volume[0], rpmT = P.rpm[0], loadT = P.load[0], pf = this.pf, LIMIT = pf.limit, S = this.side;
    for (let i = 0; i < N; i++) {
      this.rpmS += (rpmT - this.rpmS) * 0.003;
      this.loadS += (loadT - this.loadS) * 0.002;
      let load = this.loadS, shiftG = 1;
      if (this.blipT > 0) { this.blipT--; load = Math.max(load, 0.85); }
      let rasp = 1;
      if (this.shiftT > 0) {   // troca: cai em ~30 ms, segura enquanto o giro desce, volta suave
        const S = pf.shift, e = (this.shiftN - this.shiftT--) / fs;
        const cut = e < S.cut ? smooth(0, S.cut, e) : e < S.cut + S.hold ? 1 : 1 - smooth(0, S.ret, e - S.cut - S.hold);
        shiftG = 1 - S.depth * cut; rasp = 1 + S.rasp * cut;
      }
      // limitador: a injeção corta, o motor (pesado) cai algumas centenas de rpm, volta e corta de novo
      // limitador: a injeção corta, o giro cai um pouco, a injeção volta, ele sobe e corta de novo.
      // Engatado corta em 7.200; parado em ponto morto o M156 corta em ~4.000 (como no vídeo), mais devagar e mais fundo
      const nt = this.neutral, LIM = nt ? pf.nLim : LIMIT, L = nt ? pf.nCut : pf, LM = pf.lim2 ? (nt ? pf.lim2.n : pf.lim2.g) : null;
      let rpm = Math.max(300, this.rpmS);
      if (LM) rpm = this.limit2(LM, LIM, load, nt);
      else {
      if (!this.lim && this.rpmS >= LIM - 20 && load > 0.5) { this.lim = true; this.rL = this.rpmS; this.limCut = true; this.limH = L.limH[0] + this.rand() * L.limH[1]; }
      if (this.lim) {
        if (this.rpmS < LIM - 500 || load < 0.35) this.lim = false;
        else {
          if (this.limCut) { this.rL -= L.limDrop / fs; if (this.rL <= LIM - this.limH) this.limCut = false; }
          else { this.rL += (L.limRise[0] + L.limRise[1] * this.rand()) / fs; if (this.rL >= LIM + 20) { this.limCut = true; this.limH = L.limH[0] + this.rand() * L.limH[1]; if (this.rand() < 0.15) this.addPop(0.01 + this.rand() * 0.02, 0.15 + this.rand() * 0.25, 'crack'); } }
          rpm = this.rL;
        }
      }
      }
      const fuelCut = !LM && this.lim && this.limCut;
      if (this.lim && nt && !LM) load *= 0.55;                            // em ponto morto a borboleta também fecha
      if (LM && this.lim && LM.thr) load *= 1 - LM.thr * this.q;          // limitador suave: a borboleta eletrônica fecha
      this.crank = (this.crank + rpm / 120 / fs * 720) % 720;
      const idleK = 1 - smooth(pf.idle[0], pf.idle[1], rpm);
      // frente do pulso em TEMPO (a válvula abre e o gás sai em fração de milissegundo, em qualquer giro)
      const dps = rpm * 6, pr = pf.prBase + pf.prTime * dps, dphi = dps / fs;
      const kA = Math.exp(-dphi / (0.3 * pr)), kD = Math.exp(-dphi / (2.2 * pr)), kT = Math.exp(-dphi / (3.2 * pr));
      let b0 = 0, b1 = 0, f0 = 0, f1 = 0, inS = 0, valveIn = 0, blockIn = 0;
      for (let k = 0; k < 8; k++) {
        const th = k * 90 + this.jit[k] + pf.imb.deg[k];
        let ph = this.crank - th - 140; ph -= 720 * Math.floor(ph / 720);   // válvula de escape abre ~140° depois da combustão
        if (ph < this.phE[k]) {
          const vary = 0.05 + 0.22 * idleK + 0.12 * (1 - smooth(0.05, 0.3, load)) * smooth(1800, 4000, rpm);
          const lo = pf.lo ?? 0.2;   // pé fora: os cilindros continuam bombeando ar (sem combustão), o pulso cai menos num motor grande
          let a = (lo + (1 - lo) * Math.pow(load, 1.3)) * (0.45 + 0.55 * rpm / pf.rpmRef) * Math.max(0.25, 1 + this.gauss() * vary) * pf.imb.amp[k] * this.gapK[k];
          if (fuelCut) a *= 0.04;
          let cutK = false;
          if (LM && this.lim) {   // limitador novo: decide cilindro a cilindro
            if (LM.mode === 'seq' || LM.mode === 'soft') { this.qAcc += this.q; if (this.qAcc >= 1) { this.qAcc -= 1; cutK = true; } } else cutK = this.limCut;
            this.cgT = cutK ? 1 : 0;
            if (cutK) {
              a *= LM.cutAmp;   // sem combustão o cilindro ainda bombeia ar: o pulso fica fraco e oco, não some
              if (LM.mode === 'spark' && this.rand() < LM.bang) this.addPop(0.003 + this.rand() * 0.006, 0.2 + this.rand() * 0.5, this.rand() < 0.45 ? 'bang' : 'crack');   // a mistura queima no escape
              else if (this.rand() < (LM.pop || 0)) this.addPop(0.004 + this.rand() * 0.006, 0.1 + this.rand() * 0.2, 'crack');
            }
          }
          if (load < 0.12 && this.blipT <= 0 && this.rand() < pf.afterfire * smooth(2600, 6000, rpm)) this.addPop(this.rand() * 0.004, 0.12 + this.rand() * 0.35, this.rand() < 0.15 ? 'bang' : 'crack');
          this.A[k] = a; this.B[k] = (0.1 + 0.2 * load) * (fuelCut || cutK ? 0.5 : 1) * this.gapK[k];
          this.jit[k] = this.gauss() * (0.5 + 2.5 * idleK);
          blockIn += a; this.eA[k] = 1; this.eD[k] = 1; this.eT[k] = 1;
        }
        this.phE[k] = ph;
        let x = 0;
        if (ph < 240) {
          const u = ph / 240, A = this.A[k], nzc = this.rand() - 0.5;
          const eA = this.eA[k] *= kA, eD = this.eD[k] *= kD, eT = this.eT[k] *= kT;
          // estouro da abertura (sobe na hora, cai em ~1-2 ms) + empurrão do pistão + turbulência dentro do próprio pulso
          x = (A * (1 - eA) * eD + this.B[k] * 4 * u * (1 - u) + nzc * (A * pf.turb * rasp * eT + this.B[k] * 0.12)) * shiftG;
        }
        const R = this.run[k]; R.d.push(this.hdr[k].run(x)); const y = R.d.tap(R.t);
        if (pf.bank[k]) { b1 += y; f1 += x; } else { b0 += y; f0 += x; }
        let pi = this.crank - th - 345; pi -= 720 * Math.floor(pi / 720);    // admissão
        if (pi < this.phI[k]) { this.Cin[k] = (0.15 + 0.85 * load) * Math.pow(rpm / pf.rpmRef, 1.2); valveIn += 1; }
        this.phI[k] = pi;
        if (pi < 240) { const u = pi / 240; inS -= this.Cin[k] * 4 * u * (1 - u); }
      }
      const popOut = this.popStep(), send = this.popSend;
      // escape esquerdo e direito, cada um até a sua ponteira
      // ronco do gás: forte com o pé no fundo em giro alto; ao tirar o pé, o borbulho do ar passando pelo escape quente
      const nAmt = 0.003 + 0.9 * Math.pow(load, 1.8) * (0.35 + 0.65 * rpm / pf.rpmRef) + pf.overrun * (1 - smooth(0.05, 0.2, load)) * smooth(1800, 4500, rpm);
      this.cg += ((LM && this.lim ? this.cgT : 0) - this.cg) * 0.015;   // cilindro sem combustão: quase não sai gás, o ronco some junto
      const cgk = 1 - (LM ? (LM.cutN || 0) * this.cg : 0);
      let mic = 0;
      if (pf.xpipe) { const xm = pf.xpipe, a0 = b0; b0 = b0 * (1 - xm) + b1 * xm; b1 = b1 * (1 - xm) + a0 * xm; }   // tubo em X: as bancadas se misturam
      for (let sd = 0; sd < 2; sd++) {
        const C = S[sd], p0 = C.pipe.run((sd ? b1 : b0) + send * 0.5), p = p0;
        C.d.push(p); C.e.push(sd ? f1 : f0);
        const q = C.d.tap(C.tD), fq = Math.abs(C.e.tap(C.tD));
        const fc = pf.muff[0] + pf.muff[1] * load * load + rpm * pf.muff[2];   // o abafador só "abre" com muito gás passando
        if (Math.abs(fc - C.mF) > 12) { C.m1.set('lp', fc, 0.7, fs); C.mF = fc; }
        const t = C.tail.run(C.m1.run(q) + C.helm.run(q) * pf.helmG);
        const r = t + pf.rad * (t - C.prev); C.prev = t;
        C.env += (fq - C.env) * (fq > C.env ? 0.05 : 0.004);              // gás saindo: ronco turbulento junto com cada pulso
        const nz = this.rand() - 0.5;
        let nb = 0; for (let j = 0; j < C.nz.length; j++) nb += C.nz[j].run(nz) * pf.noise[j + 1][2];
        const o = r + nb * C.env * pf.noise[0] * nAmt * cgk;
        if (sd === 0) mic += o * pf.mic[0]; else { this.micD.push(o); mic += this.micD.tap(this.micT) * pf.mic[1]; }
      }
      this.flowS += (Math.abs(f0) + Math.abs(f1) - this.flowS) * 0.002;
      const rum = this.rumL.run(this.rumB.run(this.rand() - 0.5)) * pf.rumble * this.flowS * (0.3 + 0.7 * load) * cgk;   // grave turbulento dos tubos largos
      const intake = this.inLp.run(this.inBox[0].run(inS) + this.inBox[1].run(inS) * 0.6) * pf.intake * (0.2 + 0.8 * smooth(3000, 7000, rpm)) * (0.3 + 0.7 * load);
      const mech = this.valve.run((this.rand() - 0.5) * valveIn * 2) * 0.03 * (0.3 + rpm / pf.rpmRef) + this.block.run(blockIn) * 0.08;
      let y = mic + rum + intake + mech + popOut;
      let yq = y; for (let j = 0; j < this.eq.length; j++) yq += this.eq[j].run(y) * pf.eq[j][2];   // ressonâncias da carcaça do abafador e das ponteiras
      y = this.dc.run(this.outLp.run(yq));
      if (this.sc) y += this.scStep(rpm, load, inS);   // compressor: assobio dos rotores
      out[i] = Math.tanh(y * pf.pre) / pf.pre * vol * pf.gain;   // nível interno com folga: a proteção só age nos estouros
    }
    for (let ch = 1; ch < outputs[0].length; ch++) outputs[0][ch].set(out);
    return true;
  }
}
// Compressor de parafuso duplo: os lóbulos dos rotores passam pela saída 11,5 vezes por volta do virabrequim (medido
// nas gravações) e cada passagem solta um pulso de ar: um tom com harmônicos que sobe e desce junto com o giro.
// O que faz ele soar de verdade (e não um "bip" de sintetizador):
// - a rotação do rotor não é perfeita: a correia e a torção do virabrequim fazem a afinação oscilar um pouco (jit);
// - cada harmônico respira sozinho, devagar (wander), e o ar das admissões modula o volume a cada combustão (am);
// - o som sai pela carcaça e pelo cofre do motor: ressonâncias fixas (form) que mudam o timbre quando a afinação passa
//   por elas, e o reflexo no chão e na carroceria (refl) que cria o "phaser" natural de quando o giro varia;
// - o chiado do ar passando pelos rotores (air) numa faixa fixa, que cresce com a pressão.
V8Processor.prototype.scStep = function (rpm, load, inS) {
  const C = this.pf.sc, Q = this.sc, fs = this.fs, H = C.h;
  Q.jt += ((this.rand() - 0.5) - Q.jt) * C.jitF; Q.jt2 += (Q.jt - Q.jt2) * C.jitF;   // ruído de ~30 Hz (duas passagens)
  const fq = C.ord * rpm / 60 * (1 + C.jit * Q.jt2 * 105);   // jit = desvio relativo da afinação
  Q.ph = (Q.ph + fq / fs) % 1;
  if ((++Q.cnt & 63) === 0) for (let k = 0; k < H.length; k++) {   // cada harmônico com seu próprio "respirar" (~0,5-2 Hz)
    Q.hs[k] += ((this.rand() - 0.5) * 2 - Q.hs[k]) * 0.02 * (1 + k * 0.3); Q.hg[k] = 1 + C.wander * Q.hs[k];
  }
  let w = 0; for (let k = 0; k < H.length; k++) { const fk = fq * (k + 1); if (fk < fs * 0.45) w += Math.sin(6.2832 * (k + 1) * Q.ph + Q.hp[k]) * H[k] * Q.hg[k]; }
  Q.inM += (inS - Q.inM) * 0.002; const di = inS - Q.inM; Q.inR += (di * di - Q.inR) * 0.002;   // pulsos da admissão (normalizados)
  const am = 1 + C.am * Math.max(-1, Math.min(1, di / Math.sqrt(Q.inR + 1e-12) * 0.5));
  Q.w += (C.lvl * Math.pow(rpm / this.pf.rpmRef, C.rexp) * (C.load[0] + C.load[1] * load) - Q.w) * 0.0008;
  let z = w * am + Q.air.run(this.rand() - 0.5) * C.airL * (0.3 + 0.7 * load);
  for (let j = 0; j < Q.form.length; j++) z = Q.form[j].run(z);
  Q.refl.push(z); z += Q.refl.tap(C.refl[0] * fs) * C.refl[1] + Q.refl.tap(C.refl[2] * fs) * C.refl[3];
  return Q.lp.run(z) * Q.w;
};
// Limitador (Demon): no carro de verdade a injeção corta em 6.500 rpm (o câmbio troca em 6.300) e, parado em ponto
// morto, a ECU segura o motor em ~4.000. Engatado, o carro inteiro segura o giro: cada corte dura pouco e o giro mal
// cai (o som "pica": bap-bap-bap); em ponto morto o motor está solto e o giro quica bem mais.
// Modos: 'fuel' corta todos os cilindros e volta (liga/desliga); 'seq' corta só alguns cilindros, cada vez outros, na
// medida do excesso (o giro fica parado no limite e o som fica rasgado); 'soft' é o 'seq' com a borboleta fechando;
// 'spark' corta a ignição: a mistura não queimada explode no escape (estouros a cada corte, carro preparado).
V8Processor.prototype.limit2 = function (M, LIM, load, nt) {
  const fs = this.fs;
  if (!this.lim && this.rpmS >= LIM - 20 && load > 0.5) { this.lim = true; this.rL = Math.min(this.rpmS, LIM + 10); this.limCut = true; this.limH = M.h[0] + this.rand() * M.h[1]; this.q = 0; this.qAcc = 0; }
  if (!this.lim) return Math.max(300, this.rpmS);
  if (this.rpmS < LIM - 500 || load < 0.35) { this.lim = false; this.q = 0; return Math.max(300, this.rpmS); }
  if (M.mode === 'seq' || M.mode === 'soft') {
    const tg = Math.max(0, Math.min(1, (this.rL - (LIM - M.h[1])) / (M.h[0] + M.h[1])));
    this.q += (tg - this.q) * M.k;
    this.rL += (M.rise[0] * (1 - this.q) - M.drop * this.q + (this.rand() - 0.5) * M.rise[1]) / fs;
  } else if (this.limCut) { this.rL -= M.drop / fs; if (this.rL <= LIM - this.limH) this.limCut = false; }
  else { this.rL += (M.rise[0] + M.rise[1] * this.rand()) / fs; if (this.rL >= LIM + 15) { this.limCut = true; this.limH = M.h[0] + this.rand() * M.h[1]; } }
  return this.rL;
};
V8Processor.prototype.addPop = EngineProcessor.prototype.addPop;
V8Processor.prototype.popBurst = EngineProcessor.prototype.popBurst;
V8Processor.prototype.popStep = EngineProcessor.prototype.popStep;
registerProcessor('v8-cross', V8Processor);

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

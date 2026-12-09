// PILOTAR — frota (dados, sem desenho): os 10 carros comuns da cidade e da estrada (pacote "Generic passenger car pack" de Comrade1280,
// CC BY 4.0, separado em carros, com o tamanho de verdade, texturas num atlas e a pintura recolorível).
// Cada um tem física própria (motor, câmbio, suspensão, pneus), som, tipo de farol e cores. O trânsito inteiro é
// desenhado em poucas chamadas à placa de vídeo (um "lote" para as carrocerias, um para as rodas e um para as lentes).
import { withCompound } from './physics.js?v=5.1';

// ---------------------------------------------------------------- ficha de cada carro
// tq: torque máximo (N·m) e giro; cv: potência e giro; hi: corte. Curva de 4 cilindros aspirado.
const curve = (T, rT, cv, rP, hi) => {
  const Tp = cv * 735.5 / (rP * Math.PI / 30), pts = [[1000, T * 0.66], [2000, T * 0.8], [Math.min(3000, rT - 200), T * 0.91], [rT, T], [rP, Tp], [hi, Tp * 0.9]];
  return pts.filter((p, i) => !i || p[0] > pts[i - 1][0]);
};
const PRATA = ['Prata', '#b8bcc0'], BRANCO = ['Branco', '#e9e9e6'], PRETO = ['Preto', '#141518'], CINZA = ['Cinza', '#5c6066'],
  VERM = ['Vermelho', '#9c1a1a'], AZUL = ['Azul', '#1d3a6e'], VERDE = ['Verde', '#24452f'], BEGE = ['Bege', '#b9a77f'], VINHO = ['Vinho', '#4d1420'],
  CHUMBO = ['Chumbo', '#3a3d42'], AZULC = ['Azul claro', '#5d86b3'], AMAR = ['Amarelo', '#d8b21c'], LARANJA = ['Laranja', '#c75a1a'], MARROM = ['Marrom', '#4a3424'],
  GRAF = ['Grafite', '#2b2e33'], MARINHO = ['Azul marinho', '#14213d'], CHAMP = ['Champanhe', '#b8a48a'], AGUA = ['Verde-água', '#4f9a92'], CEREJA = ['Vermelho cereja', '#6e0f1c'],
  CLARO = ['Cinza claro', '#9aa0a6'], PEROLA = ['Branco pérola', '#f2efe6'], ROYAL = ['Azul royal', '#2552a8'], OLIVA = ['Verde oliva', '#55583a'], AREIA = ['Areia', '#c9b48e'],
  ROXO = ['Roxo', '#4b2c66'], LIMA = ['Verde limão', '#8fb52a'], BRONZE = ['Bronze', '#6e4a2c'], CORAL = ['Coral', '#d4634f'];
export const FROTA = [
  { id: 'compacto', L: 3.67, name: 'Compacto 1.0', tag: 'O popular de todo dia', m: 920, fw: 0.62, h: 0.53, tq: [93, 3200], cv: [70, 6000], hi: 6500, idle: 850,
    box: { type: 'mt', r: [4.27, 2.24, 1.44, 1.03, 0.82], fd: 4.07, rev: 3.91, t: 0.45 }, drive: 'fwd', cda: 0.64, susp: [1.5, 0.42, 3.8, 2.6], hl: 'halogen', snd: 'trf_compacto',
    paints: [PRATA, BRANCO, VERM, PRETO, AZULC, AMAR, CINZA, GRAF, CORAL, LIMA, AGUA], sheet: ['1.0 12V, 3 cilindros', 'manual de 5 marchas'] },
  { id: 'cupe', L: 4.77, name: 'Cupê 2.0 16V', tag: 'Esportivo dos anos 90', m: 1230, fw: 0.62, h: 0.48, tq: [186, 4600], cv: [150, 6500], hi: 7000, idle: 800,
    box: { type: 'mt', r: [3.23, 1.9, 1.36, 1.03, 0.79], fd: 4.2, rev: 3.15, t: 0.38 }, drive: 'fwd', cda: 0.6, susp: [1.8, 0.5, 2.6, 1.9], hl: 'halogen', snd: 'trf_cupe',
    paints: [AZUL, PRETO, VERM, PRATA, BRANCO, VERDE, MARINHO, CEREJA, ROYAL, GRAF], sheet: ['2.0 16V, 4 cilindros', 'manual de 5 marchas'] },
  { id: 'hatch', L: 4.45, name: 'Hatch 1.6', tag: 'Compacto moderno', m: 1150, fw: 0.61, h: 0.53, tq: [155, 4000], cv: [110, 5750], hi: 6500, idle: 750,
    box: { type: 'mt', r: [3.45, 1.95, 1.28, 0.97, 0.76], fd: 4.06, rev: 3.38, t: 0.4 }, drive: 'fwd', cda: 0.66, susp: [1.6, 0.45, 3.3, 2.3], hl: 'led', snd: 'trf_hatch',
    paints: [PRATA, BRANCO, PRETO, AMAR, VERM, CINZA, AZUL, GRAF, CLARO, ROYAL, CORAL, AGUA], sheet: ['1.6 16V, 4 cilindros', 'manual de 5 marchas'] },
  { id: 'minivan', L: 5.19, name: 'Minivan 2.4', tag: 'Leva a família toda', m: 1680, fw: 0.58, h: 0.64, tq: [216, 4000], cv: [150, 5500], hi: 6200, idle: 700,
    box: { type: 'mct', r: [2.84, 1.55, 1.0, 0.7], fd: 3.6, rev: 2.33, t: 0.35, fill: 0.5 }, drive: 'fwd', cda: 0.92, susp: [1.3, 0.36, 4.6, 3.1], hl: 'halogen', snd: 'trf_minivan',
    paints: [VINHO, PRATA, BRANCO, CHUMBO, AZUL, BEGE, CHAMP, CLARO, MARINHO, BRONZE], sheet: ['2.4 16V, 4 cilindros', 'automático de 4 marchas'] },
  { id: 'jipe', L: 4.43, name: 'Jipe 4x4 2.8 diesel', tag: 'Encara qualquer rua', m: 1650, fw: 0.56, h: 0.72, tq: [280, 2200], cv: [115, 3600], hi: 4200, idle: 750,
    box: { type: 'mt', r: [3.97, 2.14, 1.36, 1.0, 0.86], fd: 4.3, rev: 3.62, t: 0.5 }, drive: 'awd', cda: 1.12, susp: [1.25, 0.33, 5.0, 3.3], hl: 'halogen', snd: 'trf_jipe', mu: 0.94,
    paints: [VERDE, PRETO, BEGE, BRANCO, MARROM, CINZA, OLIVA, AREIA, LARANJA, MARINHO], sheet: ['2.8 diesel, 4 cilindros', 'manual de 5 marchas · 4x4'] },
  { id: 'picape', L: 5.83, name: 'Picape V8 cabine dupla', tag: 'Grande, pesada e V8', m: 2250, fw: 0.57, h: 0.76, tq: [460, 3800], cv: [300, 5200], hi: 5600, idle: 600,
    box: { type: 'mct', r: [3.52, 2.04, 1.4, 1.0, 0.71], fd: 3.73, rev: 3.16, t: 0.4, fill: 0.5 }, drive: 'rwd', cda: 1.28, susp: [1.35, 0.34, 4.4, 3.0], hl: 'halogen', snd: 'trf_picape',
    paints: [VERDE, PRATA, BRANCO, PRETO, CHUMBO, VERM, GRAF, CLARO, BRONZE, MARINHO, AREIA], sheet: ['5.0 V8', 'automático de 5 marchas'] },
  { id: 'seda', L: 4.9, name: 'Sedã 4.1 seis cilindros', tag: 'Clássico de tração traseira', m: 1420, fw: 0.55, h: 0.52, tq: [285, 2400], cv: [140, 4000], hi: 4800, idle: 650,
    box: { type: 'mt', r: [3.82, 2.2, 1.4, 1.0, 0.81], fd: 3.46, rev: 3.71, t: 0.45 }, drive: 'rwd', cda: 0.62, susp: [1.4, 0.4, 3.6, 2.5], hl: 'halogen', snd: 'trf_seda',
    paints: [BEGE, PRATA, PRETO, AZUL, VINHO, BRANCO, VERDE, CHAMP, MARINHO, CEREJA, GRAF], sheet: ['4.1, 6 cilindros em linha', 'manual de 5 marchas'] },
  { id: 'esportivo', L: 4.4, name: 'Esportivo 1.3 rotativo', tag: 'Gira até 8.800 rpm', m: 1260, fw: 0.5, h: 0.45, tq: [216, 7500], cv: [240, 8300], hi: 8800, idle: 900,
    box: { type: 'mt', r: [3.13, 2.05, 1.48, 1.16, 0.97, 0.81], fd: 4.1, rev: 2.8, t: 0.3 }, drive: 'rwd', cda: 0.6, susp: [2.1, 0.6, 1.6, 1.2], hl: 'xenon', snd: 'trf_esportivo', tire: 'esportivo',
    paints: [VERM, AMAR, PRETO, BRANCO, PRATA, LARANJA, ROYAL, LIMA, ROXO, PEROLA, GRAF], sheet: ['1.3 de 2 rotores (Wankel)', 'manual de 6 marchas'] },
  { id: 'suv', L: 5.19, name: 'SUV grande 3.5', tag: 'Luxo e tamanho', m: 2280, fw: 0.55, h: 0.74, tq: [333, 4000], cv: [230, 5800], hi: 6300, idle: 650,
    box: { type: 'mct', r: [4.17, 2.34, 1.52, 1.14, 0.87, 0.69], fd: 3.42, rev: 3.4, t: 0.3, fill: 0.55 }, drive: 'awd', cda: 1.2, susp: [1.3, 0.35, 4.2, 2.9], hl: 'led', snd: 'trf_suv',
    paints: [PRETO, PRATA, BRANCO, CHUMBO, AZUL, VINHO, PEROLA, GRAF, MARINHO, CHAMP, BRONZE], sheet: ['3.5 V6 24V', 'automático de 6 marchas · integral'] },
  { id: 'perua', L: 4.93, name: 'Perua 1.8', tag: 'Cabe a mudança', m: 1330, fw: 0.53, h: 0.55, tq: [157, 3200], cv: [105, 5400], hi: 6200, idle: 750,
    box: { type: 'mt', r: [3.71, 2.16, 1.37, 1.0, 0.83], fd: 3.91, rev: 3.68, t: 0.45 }, drive: 'rwd', cda: 0.7, susp: [1.4, 0.4, 3.7, 2.5], hl: 'halogen', snd: 'trf_perua',
    paints: [AZULC, BEGE, PRATA, VINHO, BRANCO, VERDE, CHAMP, MARINHO, OLIVA, CLARO, AREIA], sheet: ['1.8 8V, 4 cilindros', 'manual de 5 marchas'] },
  // Fiat Uno Mille Fire 1.0 8V (modelo "PSX Fiat Uno 5-door" de Elite engineer, CC BY 4.0): 65 cv, 9,1 kgfm, 820 kg
  { id: 'uno', L: 3.69, name: 'Uno Mille', tag: 'O popular mais valente do Brasil', m: 820, fw: 0.62, h: 0.52, tq: [93, 2500], cv: [66, 6000], hi: 6500, idle: 850,
    box: { type: 'mt', r: [3.909, 2.158, 1.48, 1.121, 0.902], fd: 4.4, rev: 3.818, t: 0.45 }, drive: 'fwd', cda: 0.63, susp: [1.4, 0.38, 4.4, 2.9], hl: 'halogen', snd: 'trf_uno', exX: 0.48,
    paints: [BRANCO, VERM, PRATA, PRETO, AZUL, VERDE, BEGE, VINHO, CINZA, AZULC, AMAR, GRAF], sheet: ['1.0 8V Fire, 4 cilindros', 'manual de 5 marchas'], hide: true },
  // o Uno com escada no teto: sinistramente quebrado. Direção perfeita, aceleração demoníaca, 1ª marcha até 200 km/h
  { id: 'unoesc', L: 4.05, name: 'Uno com escada', tag: 'Ninguém alcança', m: 820, fw: 0.55, h: 0.5, tq: [89, 2500], cv: [65, 6000], hi: 6500, idle: 850,
    box: { type: 'mt', r: [3.455, 1.516, 0.665, 0.2917, 0.128], fd: 1, rev: 3.4, t: 0.04 }, drive: 'awd', cda: 0.08, susp: [2.2, 0.7, 1.2, 0.9], hl: 'halogen', snd: 'trf_unoesc', exX: 0.48,
    paints: [BRANCO, PRATA, VERM, BEGE, CINZA], sheet: ['1.0 8V Fire, 4 cilindros (dizem)', 'manual de 5 marchas'], hide: true,
    esp: { mu: 4, muRear: 1.2, bF: 11, bR: 11, c: 1.2, cR: 1.2, dfF: 0.65, dfR: 0.65, dfV: 150, dfSteer: 1, axCap: 20, dnRpm: 2000, jet: 110000, aBrk: 0.35, lsd: 0.6, brk: 8, bb: 0.6, bFade: 5000, bCap: 60000, steerMax: 0.6, steerRate: 9, steerBack: 12,
      awd: [0.5, 0.5, 0, 0, 12, 0, 0], tCold: 1, tOpt: 30, tHot: 400, surfK: 0, wearK: 0, kPk: 0.1,
      eng: { tq: [[0, 2600], [6500, 2600]], I: 0.05, fric: [6, 2], eff: 0.95, launch: 5200 }, drift: { muRear: 1.2, lsd: 0.6, steerMax: 0.6, bR: 11, cR: 1.2 } } },
];
export const FIDX = Object.fromEntries(FROTA.map((f, i) => [f.id, i]));
export const UNO = FIDX.uno, UNOESC = FIDX.unoesc;
export const CREDIT = 'Carros do trânsito: "Generic passenger car pack" de Comrade1280 (CC BY 4.0), separado em carros e simplificado para a web.';
export const CREDIT_UNO = 'Modelo 3D "PSX Fiat Uno 5-door" de Elite engineer (CC BY 4.0), com a escada, o rack e as cintas feitos para o jogo.';

// física: base de pneu esportivo convertida para o pneu de cada um (de rua, quase todos)
export function makeSpec(f, M) {
  const L = M.wb, a = L * (1 - f.fw), b = L * f.fw, r = Math.max(...M.wheels.map(w => w.r)), mu = f.mu || 1;
  const base = {
    m: f.m, iz: 0.93 * f.m * a * b, a, b, h: f.h, mu: 1.18 * mu, muRear: f.drive === 'rwd' ? 1.03 : 1.06, bF: 9, bR: 10, c: 1.55, cR: 1.45,
    eng: { tq: curve(f.tq[0], f.tq[1], f.cv[0], f.cv[1], f.hi), I: 0.1 + f.m / 12000, fric: [14, 7], eff: 0.88, launch: 2200 },
    box: f.box, R: r, drag: 0.6 * f.cda, roll: 3.4, dfF: 0, dfR: f.id === 'esportivo' ? 0.08 : 0, susp: f.susp,
    tw: M.track, ltdF: 0.5, ls: 0.12, lsd: f.id === 'esportivo' ? 0.4 : f.drive === 'awd' ? 0.25 : 0.05,
    brk: 1.0, bb: 0.72, bFade: 520, bCap: 3200,
    ...(f.drive === 'awd' ? { awd: f.id === 'jipe' ? [0.5, 0.5, 0, 0, 12, 0, 0] : [0.1, 0.5, 2, 0.6, 10, 0.8, 0.15] } : {}),
    ...(f.esp || {}),   // jipe: 4x4 fixo; SUV: integral sob demanda
    steerMax: 0.6, steerRate: 4.6, steerBack: 7,
    hl: M.size[2] / 2 - 0.04, hw: (M.size[0] - 0.22) / 2, hh: M.size[1],
    drive: f.drive, rpmHi: f.hi, idle: f.idle, wheelR: r, tire: 'esportivo', kPk: 0.11,
  };
  return f.esp ? base : withCompound(base, base, f.tire || 'rua');
}
// definição no formato dos carros da garagem (para o menu de administrador liberar)
export function fleetDefs(meta) {
  return FROTA.map((f, i) => {
    const M = meta[i], spec = makeSpec(f, M), cv = f.cv[0], kg = f.m, a = spec.a, b = spec.b;
    return {
      id: 'f_' + f.id, fid: f.id, fleet: true, hide: !!f.hide, name: f.name, brand: 'Trânsito', short: f.name.split(' ')[0], year: 2010, tag: f.tag,
      model: null, sound: f.snd, spec, whine: 0.3,
      sheet: [['Motor', f.sheet[0]], ['Potência', `${cv} cv a ${f.cv[1].toLocaleString('pt-BR')} rpm`], ['Torque', `${f.tq[0]} N·m a ${f.tq[1].toLocaleString('pt-BR')} rpm`], ['Câmbio', f.sheet[1]], ['Tração', { fwd: 'dianteira', rwd: 'traseira', awd: 'integral' }[f.drive]], ['Farol', { led: 'LED', xenon: 'xenônio', halogen: 'halógeno' }[f.hl]], ['Peso', `${kg.toLocaleString('pt-BR')} kg`]],
      bars: { Potência: Math.min(1, cv / 300), Aderência: f.tire ? 0.6 : 0.4, Drift: f.drive === 'rwd' ? 0.6 : 0.2, Estabilidade: f.drive === 'awd' ? 0.8 : 0.6 },
      look: {
        paint: /^trf_pint$/, glass: () => false, brake: /^trf_lanterna$/, brakeSoft: true, head: /^trf_farol$/, headSoft: true,
        wheel: o => /^wheel_[FR][LR]$/.test(o.name), tire: null, fixed: null,
        exhaust: [f.exX ?? -0.45, 0.25, Math.max(0, -M.min[2] - b - 0.05)], lights: Math.max(0.3, M.max[2] - a - 0.15), hl: { type: f.hl },
      },
      paints: [['Original', M.cor], ...f.paints.filter(p => p[1] !== M.cor)].map(([n, c]) => [n, parseInt(c.slice(1), 16), c]),
      credit: f.id.startsWith('uno') ? CREDIT_UNO : CREDIT,
    };
  });
}

// sorteio do modelo e da cor de um carro do trânsito (fixo pelo número dele)
const W8 = [1.6, 0.6, 1.5, 0.8, 0.7, 0.8, 1.0, 0.35, 0.8, 0.8, 1.7, 0];   // os populares aparecem mais (o Uno com escada não é sorteado)
const W8S = W8.reduce((a, b) => a + b, 0);
export function pickModel(r1, r2) {
  let x = r1 * W8S, m = 0; for (; m < W8.length - 1; m++) { x -= W8[m]; if (x <= 0) break; }
  const P = FROTA[m].paints, k = Math.min(P.length - 1, Math.floor(Math.pow(r2, 1.4) * P.length));   // as primeiras cores são as mais comuns
  // cada carro com a sua cor: a tinta de fábrica varia um pouco (lote, desbotado, sujeira), em brilho e matiz
  const h = (r1 * 7919 + r2 * 104729) % 1, j = (h * 37) % 1, q = (h * 59) % 1;
  return { m, k, hex: shade(P[k][1], 0.86 + 0.24 * h, (j - 0.5) * 0.06, 0.85 + 0.3 * q) };
}
// ajusta brilho (multiplica), matiz (gira, em voltas) e saturação (multiplica) de uma cor '#rrggbb'
function shade(hex, L, dh, S) {
  let r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let hh = 0, ss = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  if (d) hh = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hh = (hh / 6 + dh + 1) % 1; ss = Math.min(1, ss * S); const ll = Math.min(0.97, l * L);
  const c = (1 - Math.abs(2 * ll - 1)) * ss, x = c * (1 - Math.abs((hh * 6) % 2 - 1)), m0 = ll - c / 2, i = Math.floor(hh * 6) % 6;
  [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][i];
  return '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(1, v + m0)) * 255).toString(16).padStart(2, '0')).join('');
}

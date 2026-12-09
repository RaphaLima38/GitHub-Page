// Física do carro (vista de cima, plano x/y em metros).
// Modelo bicicleta com pneus de curva com pico e queda (o pneu perde aderência depois do limite,
// e é isso que sustenta o drift), círculo de atrito na traseira (acelerar tira aderência lateral:
// a traseira sai no acelerador), patinação das rodas, transferência de carga e freio de mão.
// Pneus com temperatura (superfície e miolo) e desgaste opcional: frio escorrega, na janela ideal agarra,
// superaquecido perde aderência e solta fumaça. Assistências: controle de tração, ESP e ABS por modo.

import { tumbleStep, tumbleStart } from './capota.js?v=5.2';
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const G = 9.81, AMB = 28, KT = 260000;                              // gravidade, temperatura do ar/asfalto (°C)
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const PA = 1.013, PSI = 14.504, RPM = 60 / (2 * Math.PI);   // pressão atmosférica (bar), psi por bar, rad/s -> rpm
// tabela [x, y] com interpolação linear (curva de torque)
const tab = (t, x) => { if (x <= t[0][0]) return t[0][1]; for (let i = 1; i < t.length; i++) if (x <= t[i][0]) { const a = t[i - 1], b = t[i]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); } return t[t.length - 1][1]; };

// Modos de assistência (como o seletor de modos de um carro de verdade):
// tc = patinação permitida (null = controle de tração desligado), tcLat = quanto ele protege a aderência lateral,
// esp = força do controle de estabilidade, espBeta = ângulo de deriva tolerado, abs = freio sem travar as rodas
export const AIDS = {
  conforto: { id: 'conforto', name: 'Conforto', tc: 0.12, tcLat: 1, esp: 1, espBeta: 0.15, abs: true },
  esporte: { id: 'esporte', name: 'Esporte', tc: 0.3, tcLat: 0.8, esp: 0.5, espBeta: 0.24, abs: true },
  drift: { id: 'drift', name: 'Drift', tc: null, tcLat: 0, esp: 0, espBeta: 9, abs: true },
  off: { id: 'off', name: 'Desligado', tc: null, tcLat: 0, esp: 0, espBeta: 9, abs: false },
};
export const AID_ORDER = ['conforto', 'esporte', 'drift', 'off'];
// aderência de um pneu: frio escorrega, janela ideal 85-110 °C (miolo), superaquecido perde; superfície derretida
// escorrega um pouco; gasto perde aderência (e muito no fim)
// (pneu de drift: feito para trabalhar quente, só superaquece bem mais tarde)
export const tireGrip = (w, S = {}) => {
  const T = w.tc, th = S.tHot || 110, ck = S.tCold || 0.84, cold = ck + (1 - ck) * sm(AMB, S.tOpt || 85, T), hot = 1 - 0.2 * sm(th, th + 55, T);
  const surf = 1 - (S.surfK ?? 0.08) * sm(230, 350, w.ts), wear = 1 - 0.25 * Math.pow(w.wear, 1.6) - 0.35 * sm(0.85, 1, w.wear);
  return cold * hot * surf * wear;
};
// quanto a superfície do pneu está fumegando (0 = nada; começa ~140 °C, forte acima de ~260 °C)
export const tireSmoke = w => sm(140, 270, w.ts);

// Tipos de pneu (comparados ao esportivo): aderência, rigidez (pico com menos ângulo), queda depois do pico (dc),
// escorregamento longitudinal do pico, janela de temperatura (fator frio, ideal, superaquece) e desgaste.
// Rua: macio, avisa antes e escorrega cedo. Semi-slick: muito mais aderência, quer calor. Slick: o máximo, mas frio
// escorrega muito e gasta rápido. Drift: pouca aderência de pico, quase não perde força deslizando (segura o ângulo).
export const TIRES = {
  rua: { name: 'Rua', txt: 'pneu de passeio: pouca aderência, escorrega cedo e devagar', mu: 0.84, b: 0.82, dc: -0.12, kPk: 0.13, cold: 0.93, opt: 60, hot: 100, wear: 0.6, surfK: 0.1 },
  esportivo: { name: 'Esportivo', txt: 'esportivo de rua (tipo Pilot Sport 4S): bom em tudo', mu: 1, b: 1, dc: 0, kPk: 0.11, cold: 0.86, opt: 80, hot: 110, wear: 1, surfK: 0.08 },
  semi: { name: 'Semi-slick', txt: 'semi-slick (tipo Cup 2 R): muito mais aderência quente, frio escorrega', mu: 1.13, b: 1.12, dc: 0.05, kPk: 0.095, cold: 0.78, opt: 90, hot: 115, wear: 1.6, surfK: 0.08 },
  slick: { name: 'Slick', txt: 'slick de corrida: o máximo de aderência, precisa de calor e gasta rápido', mu: 1.3, b: 1.25, dc: 0.08, kPk: 0.085, cold: 0.66, opt: 95, hot: 125, wear: 2.4, surfK: 0.06 },
  drift: { name: 'Drift', txt: 'pneu de drift: menos pico, mas quase não perde força de lado (segura o ângulo)', mu: 0.9, b: 0.95, dc: -0.3, kPk: 0.15, cold: 0.9, opt: 100, hot: 150, wear: 2.2, surfK: 0.03 },
};
export const TIRE_ORDER = ['orig', 'rua', 'esportivo', 'semi', 'slick', 'drift'];
// troca o pneu de um carro (nos quatro): a aderência muda na proporção do pneu original dele
export const withCompound = (spec, base, id) => {
  const T = TIRES[id], O = TIRES[base.tire || 'esportivo'];
  if (!T || !id || id === 'orig') return spec;
  const r = T.mu / O.mu, rb = T.b / O.b, dc = T.dc - O.dc;
  return { ...spec, tire: id, mu: base.mu * r, muRear: base.muRear, bF: base.bF * rb, bR: base.bR * rb, c: Math.max(1.12, base.c + dc), cR: Math.max(1.1, (base.cR || base.c) + dc),
    kPk: T.kPk, tCold: T.cold, tOpt: T.opt, tHot: T.hot, wearK: T.wear, surfK: T.surfK };
};

// Porsche 911 GT3 RS (992): motor traseiro (~60% do peso atrás), pneus semi-slick, asa enorme (muita
// pressão aerodinâmica), CG baixo e diferencial eletrônico: é de longe o melhor em curva e na saída dela
export const SPEC = {
  m: 1450, iz: 2250, a: 1.46, b: 1.0, h: 0.45,        // massa, inércia, CG→eixos, altura do CG
  mu: 1.58, muRear: 1.04,                             // aderência (semi-slick; traseira larga)
  bF: 9, bR: 10.5, c: 1.62, cR: 1.45,                  // curva do pneu: pico ~9-10°, cai para ~70% em 45° (traseira ~85%)
  // 4.0 boxer aspirado: 525 cv a 8.500 rpm, 465 Nm a 6.300 rpm (curva a plena carga no virabrequim)
  eng: { tq: [[1000, 270], [2000, 330], [3000, 365], [4000, 395], [5000, 425], [6300, 465], [7000, 462], [8000, 445], [8500, 434], [9000, 405]], I: 0.16, fric: [20, 9], eff: 0.9, launch: 4500 },
  // PDK de 7 marchas com as relações de fábrica, diferencial 4,19; pneu traseiro 335/30 R21 (raio 0,367 m)
  box: { type: 'dct', r: [3.75, 2.38, 1.72, 1.34, 1.11, 0.96, 0.84], fd: 4.19, rev: 3.42, t: 0.08, fill: 0.85 }, R: 0.367,
  drag: 0.58, roll: 3,                               // ½·ρ·Cd·A (asa enorme, Cd·A ≈ 0,97 m²): máxima ~296 km/h
  dfF: 0.5, dfR: 0.85,                                // pressão aerodinâmica (N por (m/s)²): ~860 kg a 285 km/h
  susp: [2.3, 0.65, 0.9, 0.7],                        // suspensão: frequência (Hz), amortecimento, rolagem e arfagem (°/g)
  tw: 1.6, ltdF: 0.47, ls: 0.12, lsd: 0.8,            // bitola, parte da transferência lateral na frente, sensib. à carga, bloqueio do diferencial
  brk: 1.6, bb: 0.67, bFade: 780, bCap: 7000,         // freio (g), distribuição na frente; carbono-cerâmica (PCCB): leve e aguenta calor
  drift: { m: 1430, a: 1.30, b: 1.15, h: 0.46, mu: 1.27, bF: 8.5, drag: 0.5, dfF: 0, dfR: 0, ls: 0, brk: 1.15, bb: 0.66 },
  steerMax: 0.62, steerRate: 5.5, steerBack: 8,
  hl: 2.28, hw: 0.97, hh: 1.3,                        // meia-caixa de colisão
  drive: 'rwd', rpmHi: 9000, idle: 950, wheelR: 0.34, // tração, corte de giro, marcha lenta, raio da roda (visual)
  tire: 'semi', kPk: 0.095,                           // de fábrica: Michelin Pilot Sport Cup 2 R
};
// Civic Type R (FL5): 2.0 turbo, tração dianteira, câmbio manual, ~62% do peso na frente
export const SPEC_TYPER = {
  m: 1430, iz: 2350, a: 1.04, b: 1.70, h: 0.5,
  mu: 1.32, muRear: 1.04, bF: 9, bR: 10, c: 1.55, cR: 1.45,
  // K20C1 2.0 turbo: 329 cv a 6.500 rpm, 420 Nm de 2.600 a 4.000 rpm (com o turbo cheio, 25,2 psi)
  eng: { tq: [[1000, 190], [1500, 250], [2000, 340], [2600, 420], [4000, 420], [5000, 395], [6000, 362], [6500, 341], [7000, 305]], I: 0.13, fric: [15, 7], eff: 0.92, launch: 3500 },
  turbo: { psi: 25.2, spool: [1400, 2600], up: 0.42, down: 1.4, taper: 0.12 },
  // manual de 6 marchas (relações de fábrica), diferencial 3,842; pneu 265/30 R19 (raio 0,321 m)
  box: { type: 'mt', r: [3.625, 2.115, 1.529, 1.125, 0.911, 0.734], fd: 3.842, rev: 3.757, t: 0.36 }, R: 0.321,
  drag: 0.43, roll: 3,                               // Cd·A ≈ 0,71 m²: máxima ~275 km/h
  dfF: 0.1, dfR: 0.12,                                // aerofólio pequeno: pouca pressão
  susp: [2.0, 0.62, 1.4, 1.0],
  tw: 1.61, ltdF: 0.5, ls: 0.12, lsd: 0.65,           // diferencial helicoidal; traseira firme ajuda a girar
  brk: 1.4, bb: 0.78,
  steerMax: 0.6, steerRate: 5.5, steerBack: 8,
  hl: 2.29, hw: 0.95, hh: 1.42,
  drive: 'fwd', rpmHi: 7000, idle: 850, wheelR: 0.33,
  tire: 'esportivo', kPk: 0.11,                       // Michelin Pilot Sport 4S
};

// Mercedes C63 AMG (W204): 6.2 V8 aspirado, tração traseira, pesado e com torque de sobra
export const SPEC_C63 = {
  m: 1730, iz: 2950, a: 1.30, b: 1.46, h: 0.53,
  mu: 1.21, muRear: 1.0, bF: 8, bR: 9.5, c: 1.6, cR: 1.45,
  // M156 6.2 V8 aspirado: 457 cv a 6.800 rpm, 600 Nm a 5.000 rpm; motor grande e pesado (gira mais devagar)
  eng: { tq: [[1000, 330], [2000, 420], [3000, 480], [4000, 545], [5000, 600], [6000, 575], [6800, 472], [7200, 430]], I: 0.3, fric: [30, 12], eff: 0.88, launch: 3000 },
  // AMG SPEEDSHIFT MCT de 7 marchas (embreagem úmida no lugar do conversor), diferencial 3,06; pneu 255/35 R18
  box: { type: 'mct', r: [4.38, 2.86, 1.92, 1.37, 1.0, 0.82, 0.73], fd: 3.06, rev: 3.42, t: 0.12, fill: 0.5 }, R: 0.318,
  drag: 0.42, roll: 3,                                // Cd·A ≈ 0,70 m²; sem o limitador de 250 km/h
  dfF: 0.02, dfR: 0.03,                               // sedã: praticamente sem pressão aerodinâmica
  susp: [1.5, 0.55, 2.4, 1.6],
  tw: 1.55, ltdF: 0.58, ls: 0.12, lsd: 0.4,           // V8 pesado na frente (sai de frente); diferencial quase aberto: a roda de dentro patina
  brk: 1.35, bb: 0.78,
  drift: { mu: 1.18, h: 0.52, ls: 0, dfF: 0, dfR: 0, brk: 1.15, bb: 0.66 },
  steerMax: 0.6, steerRate: 5.2, steerBack: 8,
  hl: 2.3, hw: 0.95, hh: 1.44,
  drive: 'rwd', rpmHi: 7200, idle: 720, wheelR: 0.34,
  tire: 'esportivo', kPk: 0.11,
  nLim: 3900,                                         // em ponto morto (parado na largada) a injeção segura em ~4.000 rpm
};
// Nissan GT-R (R35): V6 3.8 biturbo (VR38DETT), câmbio de dupla embreagem atrás (transeixo) e tração integral
// ATTESA E-TS: normalmente quase tudo atrás; quando a traseira chega no limite, até 50% vai para a frente.
// Pesado (1.750 kg, ~54% na frente), largada brutal com controle de largada; no limite tende a sair de frente,
// e na saída da curva a frente puxa o carro para a reta.
export const SPEC_GTR = {
  m: 1750, iz: 3050, a: 1.29, b: 1.49, h: 0.5,
  mu: 1.36, muRear: 1.08, bF: 8.5, bR: 10.5, c: 1.6, cR: 1.45,   // traseira mais larga (285 x 255): estável
  // VR38DETT 3.8 V6 biturbo: 570 cv a 6.800 rpm, 637 Nm de 3.300 a 5.800 rpm (turbos cheios, ~14,5 psi)
  eng: { tq: [[1000, 300], [2000, 440], [2800, 590], [3300, 637], [5800, 637], [6400, 615], [6800, 588], [7100, 548]], I: 0.25, fric: [25, 10], eff: 0.86, launch: 3900 },
  turbo: { psi: 14.5, spool: [1800, 3300], up: 0.32, down: 1.6, taper: 0.1 },
  // GR6 de dupla embreagem e 6 marchas (relações de fábrica), diferencial 3,7; pneu traseiro 285/35 R20 (raio 0,354 m)
  box: { type: 'dct', r: [4.056, 2.301, 1.595, 1.248, 1.001, 0.796], fd: 3.7, rev: 3.383, t: 0.15, fill: 0.6 }, R: 0.354,
  drag: 0.36, roll: 3,                               // Cd·A ≈ 0,60 m²: máxima ~315 km/h (no corte da 6ª)
  dfF: 0.07, dfR: 0.11,                               // difusor e aerofólio pequeno: um pouco de pressão
  susp: [1.8, 0.6, 1.5, 1.0],
  tw: 1.6, ltdF: 0.6, ls: 0.12, lsd: 0.7, lsdF: 0.3,  // autoblocante atrás; diferencial dianteiro aberto; frente mais carregada nas curvas
  awd: [0.02, 0.5, 2.2, 0.55, 12, 1, 0.15],           // parte na frente: mínima, máxima, ganho, início (uso da traseira), resposta, peso da curva, extra se a traseira patinar
  brk: 1.45, bb: 0.7,
  // modo drift: pneus de drift atrás e a frente só entra quando a traseira já está bem solta (até 27%):
  // o carro não roda, desliza rápido e a frente vai puxando para fora do drift se acelerar demais
  drift: { muRear: 0.95, awd: [0, 0.27, 1.4, 0.85, 9, 0, 0], lsd: 1, h: 0.5, ls: 0, dfF: 0, dfR: 0, brk: 1.2, bb: 0.66 },
  steerMax: 0.6, steerRate: 5.3, steerBack: 8,
  hl: 2.33, hw: 0.95, hh: 1.37,
  drive: 'awd', rpmHi: 7100, idle: 850, wheelR: 0.37,
  tire: 'esportivo', kPk: 0.11,                       // Dunlop SP Sport Maxx GT600 (run-flat)
  nLim: 4200,                                         // controle de largada: segura ~4.000 rpm parado e a embreagem patina na saída
};
// Dodge Challenger SRT Demon 170 (2023): HEMI 6.2 V8 com compressor de parafuso duplo de 3,0 L, feito para arrancada.
// Muito pesado (1.940 kg, ~56% na frente), suspensão mole que agacha na largada, pneus de arrancada (Mickey Thompson
// ET Street R 315/50 R18 atrás, 245/55 R18 na frente): tração enorme em linha reta, pouca aderência de lado.
// Sai de traseira com qualquer pisada: é o carro mais fácil de colocar de lado e o mais difícil de segurar reto.
export const SPEC_DEMON = {
  m: 1940, iz: 3750, a: 1.3, b: 1.646, h: 0.55,
  mu: 1.12, muRear: 1.08, bF: 8, bR: 9.5, c: 1.6, cR: 1.45,   // frente fininha (245), traseira enorme (315)
  // 1.025 hp (1.039 cv) a 6.500 rpm e 1.281 Nm a 4.200 rpm com etanol E85; o compressor não tem atraso
  eng: { tq: [[1000, 650], [2000, 960], [3000, 1170], [4200, 1281], [5000, 1262], [5800, 1205], [6500, 1123]], I: 0.34, fric: [33, 13], eff: 0.85, launch: 2400 },
  // TorqueFlite 8HP90 (automático de 8 marchas, conversor de torque), diferencial 3,09; pneu traseiro 315/50 R18 (raio 0,386 m)
  box: { type: 'mct', r: [4.71, 3.14, 2.1, 1.67, 1.29, 1.0, 0.84, 0.67], fd: 3.09, rev: 3.53, t: 0.16, fill: 0.55 }, R: 0.386,
  drag: 0.56, roll: 3.5,                              // Cd·A ≈ 0,93 m² (carroceria alta e larga)
  dfF: 0.02, dfR: 0.04,
  susp: [1.35, 0.5, 2.6, 2.3],                        // mole: inclina muito e agacha na largada
  tw: 1.6, ltdF: 0.6, ls: 0.12, lsd: 0.6,
  brk: 1.3, bb: 0.72, bFade: 640,                     // freios menores (economia de peso): esquentam antes
  drift: { mu: 1.12, h: 0.55, ls: 0, dfF: 0, dfR: 0, brk: 1.15, bb: 0.66, muX: 1.25, lsd: 0.85, muRear: 1 },   // pneu de drift largo atrás e diferencial quase travado: com 1.044 Nm, travado de vez ele só rodava
  steerMax: 0.58, steerRate: 5, steerBack: 8,
  hl: 2.51, hw: 0.96, hh: 1.44,
  drive: 'rwd', rpmHi: 6500, idle: 750, wheelR: 0.36,
  tire: 'esportivo', kPk: 0.12, muX: 1.7,             // ET Street R: tração em linha reta bem maior que a de lado
  nLim: 4000,
};
// Ferrari 812 Superfast (2017): V12 6.5 aspirado na frente, atrás do eixo (47% do peso na frente), tração traseira.
// O motor aspirado de série mais forte já feito. Eixo traseiro que esterça (Virtual Short Wheelbase 2.0): devagar
// as rodas de trás viram ao contrário (o carro gira mais) e rápido viram junto (mais estável).
export const SPEC_812 = {
  m: 1630, iz: 2700, a: 1.44, b: 1.28, h: 0.46,
  mu: 1.33, muRear: 1.06, bF: 9, bR: 10.5, c: 1.6, cR: 1.45,   // Michelin Pilot Sport 4S 275/35 R20 na frente, 315/35 R20 atrás
  // F140GA 6.5 V12 aspirado: 800 cv a 8.500 rpm, 718 Nm a 7.000 rpm (80% do torque já a 3.500 rpm), corte a 8.900
  eng: { tq: [[1000, 380], [2000, 480], [3000, 548], [3500, 575], [4500, 615], [5500, 660], [6200, 695], [7000, 718], [7600, 708], [8000, 690], [8500, 662], [8900, 618]], I: 0.2, fric: [26, 10], eff: 0.9, launch: 4200 },
  // dupla embreagem de 7 marchas (Getrag 7DCL750, relações ~6% mais curtas que as da F12); pneu traseiro 315/35 R20 (raio 0,364 m)
  box: { type: 'dct', r: [2.9, 2.06, 1.53, 1.21, 0.97, 0.79, 0.65], fd: 4.38, rev: 2.62, t: 0.07, fill: 0.85 }, R: 0.364,
  drag: 0.56, roll: 3,                               // máxima 340 km/h (na 6ª, perto da potência máxima)
  dfF: 0.1, dfR: 0.15,                                // aerodinâmica ativa (abas no difusor): pressão moderada
  susp: [1.9, 0.62, 1.2, 0.9],                        // amortecedores magnetorreológicos (SCM-E)
  tw: 1.66, ltdF: 0.52, ls: 0.12, lsd: 0.75,          // diferencial eletrônico (E-Diff 3.0)
  brk: 1.55, bb: 0.68, bFade: 760, bCap: 6800,        // carbono-cerâmica
  rws: [-0.05, 0.035, 0.035, 9, 22],                  // eixo traseiro: fração do esterço devagar e rápido, máximo (rad, ~2°), faixa de troca (m/s)
  drift: { mu: 1.24, h: 0.46, ls: 0, dfF: 0, dfR: 0, brk: 1.15, bb: 0.66, rws: [-0.06, 0, 0.035, 9, 22] },
  steerMax: 0.6, steerRate: 6.2, steerBack: 8.5,      // direção bem rápida (marca da Ferrari)
  hl: 2.33, hw: 0.98, hh: 1.28,
  drive: 'rwd', rpmHi: 8900, idle: 900, wheelR: 0.34,
  tire: 'esportivo', kPk: 0.11,
  nLim: 4000,                                         // controle de largada: segura ~4.000 rpm parado
};
// "Modo drift": carros de tração traseira trocam os pneus traseiros por pneus de drift
// (menos aderência no pico, mas quase não perdem força de lado: o drift fica mais fácil de segurar)
// e ganham mais esterço para contraesterçar. Tração dianteira não muda.
export const DRIFT_TIRES = { muRear: 0.94, bR: 9.5, cR: 1.3, steerMax: 0.75, tHot: 150, surfK: 0.03, peakSteer: 0, lsd: 1, sp0: 0.8 };   // diferencial travado (solda)
export const withTires = (spec, mode) => mode === 'drift' && spec.drive !== 'fwd' ? { ...spec, ...DRIFT_TIRES, ...(spec.drift || {}) } : spec;

const tire = (alpha, b, c) => Math.sin(c * Math.atan(b * alpha));

export class Car {
  constructor(id, x, y, h, spec = SPEC) {
    Object.assign(this, { id, x, y, h, s: spec });
    this.vx = 0; this.vy = 0; this.r = 0;              // velocidade no mundo e guinada
    this.steer = 0; this.delta = 0; this.thr = 0; this.brk = 0; this.pw = 1; this.toe = 0; this.dgF = this.dgR = 1; this.crush = [0, 0, 0, 0];   // (dano: força do motor que sobrou, direção puxando)
    this.ax = 0; this.ay = 0;                          // acelerações no corpo (filtradas) p/ carga e balanço
    this.gear = 1; this.rpm = 1000; this.spin = 0;     // spin = patinação das rodas de tração 0..1
    this.fwd = spec.drive === 'fwd'; this.awd = spec.drive === 'awd'; this.kF = 0; this.spinF = this.spinR = 0; this.wheelRoll = 0;
    this.slipR = 0; this.slipF = 0; this.beta = 0;
    this.input = { gas: 0, brake: 0, steer: 0, hb: 0 };
    this.assist = 0.6;                                  // ajuda de contraesterço (0 = desligada)
    this.surface = 1;                                   // 1 = asfalto; < 1 = terra/grama
    this.offroad = 0;
    this.wheelSpin = 0;                                 // ângulo das rodas (visual)
    this.pop = 0;
    this.aid = AIDS.drift;                              // assistências (o jogo troca pelo modo escolhido)
    this.wearOn = false;                                // desgaste dos pneus ligado?
    this.tires = [0, 1, 2, 3].map(() => ({ ts: AMB, tc: AMB, wear: 0 }));   // 0/1 dianteiros esq./dir., 2/3 traseiros
    this.tcAct = this.espAct = this.absAct = 0; this.lockF = this.lockR = false; this.latUse = 0;
    this.sl = 0;                                        // velocidade a mais da roda de tração (patinando), m/s
    this.wF = this.wR = 0; this.FyF = this.FyR = 0; this.tcK = 1; this.inF = this.inR = 0; this.ebd = 1; this.bT = [AMB, AMB]; this.msr = 0;   // inF/inR: roda de dentro patinando (m/s a mais)     // rotação de cada eixo (rad/s) e força lateral anterior (ABS)
    this.axV = this.ayV = 0;                            // suspensão (velocidade da transferência de carga)
    this.t = 0; this.lastSh = -9; this.sh = null;       // troca de marcha em andamento
    this.manual = false; this.req = 0; this.deny = 0;   // câmbio manual: pedido de troca e aviso de redução negada
    this.cut = false; this.limT = 0; this.downshift = 0; this.blipT = 0;
    this.boost = 0; this.shaft = 0;                     // turbo: pressão no coletor (bar, < 0 = vácuo) e rotação da turbina 0..1
    // relevo (só nas pistas com chão de altura: ground(x, y, zRef) devolve a altura do chão; sem ele nada disso roda)
    this.ground = null; this.z = 0; this.vz = 0; this.pit = 0; this.rol = 0; this.vpit = 0; this.vrol = 0;
    this.gh = null; this.gd = [0, 0, 0, 0]; this.cF = this.cR = 1; this.slp = this.sll = 0; this.airT = 0; this.jolt = 0; this.land = 0;
  }
  // põe o carro no chão (largada, volta para a rua): altura e inclinação do chão, suspensão parada
  settle(z) {
    this.tb = null; this.flipped = false;   // (de volta ao chão: sai do capotamento)
    if (!this.ground) return;
    if (z != null) this.z = z;
    const S = this.s, L = S.a + S.b, h = this.wheelGround(true), mw = S.m * 0.028;
    this.wz = this.wz || [0, 0, 0, 0]; this.wv = [0, 0, 0, 0];
    this.dzw = [0, 0, 0, 0].map((_, i) => (S.m * (i < 2 ? S.b : S.a) / L / 2 + mw) * G / KT); this.dz0 = (this.dzw[0] + this.dzw[2]) / 2;   // pneu amassado parado
    for (let i = 0; i < 4; i++) this.wz[i] = h[i] - this.dzw[i];
    this.z = (this.wz[0] + this.wz[1] + this.wz[2] + this.wz[3]) / 4; this.vz = this.vpit = this.vrol = 0;
    this.pit = this.slp; this.rol = this.sll; this.gh = h.slice(); this.gd.fill(0); this.airT = 0; this.cF = this.cR = this.lF = this.lR = 1;
  }
  wheelGround(fresh) {
    const S = this.s, c = Math.cos(this.h), s = Math.sin(this.h), t = (S.tw || 1.6) / 2, out = this._wg || (this._wg = [0, 0, 0, 0]);
    for (let i = 0; i < 4; i++) {
      const lx = i < 2 ? S.a : -S.b, ly = i & 1 ? -t : t, zr = (fresh ? this.z : this.z + lx * this.pit + ly * this.rol) + 0.55;
      out[i] = this.ground(this.x + lx * c - ly * s, this.y + lx * s + ly * c, zr);
    }
    this.slp = ((out[0] + out[1]) - (out[2] + out[3])) / (2 * (S.a + S.b)); this.sll = ((out[0] + out[2]) - (out[1] + out[3])) / (4 * t);
    return out;
  }
  // suspensão de verdade nas 4 rodas: o chão sob cada roda empurra a mola e o amortecedor (frequência e amortecimento
  // de cada carro); o chassi sobe, desce, arfa e rola. Lombada, buraco, meio-fio e rampa mudam a carga de cada eixo
  // (aderência); sem carga a roda está no ar. (A transferência de carga por aceleração continua no modelo de sempre.)
  // suspensão de verdade em cada canto: massa não suspensa (roda) entre o pneu (mola dura, envolve buraquinhos) e a
  // mola/amortecedor (progressivo na compressão, digressivo em velocidade alta, batente e fim de curso). A carga
  // que vai para a aderência passa pelo "comprimento de relaxação" do pneu (paralelepípedo não zera o grip).
  vertical(dt) {
    const S = this.s, h = this.wheelGround(false), t = (S.tw || 1.6) / 2, L = S.a + S.b, m = S.m, mw = m * 0.028;
    if (!this.gh || !this.wz) { this.settle(); return; }
    const [fq, zt] = S.susp || [1.8, 0.6], w2 = (2 * Math.PI * fq) ** 2, ct = 2 * 0.12 * Math.sqrt(KT * mw);
    let Fz = 0, Mp = 0, Mr = 0, fF = 0, fR = 0, tz = 0, jolt = 0;
    for (let i = 0; i < 4; i++) {
      const lx = i < 2 ? S.a : -S.b, ly = i & 1 ? -t : t, mc = m * (i < 2 ? S.b : S.a) / L / 2, k = mc * w2, cd = 2 * zt * Math.sqrt(k * mc);
      const zb = this.z + lx * this.pit + ly * this.rol, vb = this.vz + lx * this.vpit + ly * this.vrol;
      const vg = clamp((h[i] - this.gh[i]) / dt, -8, 8); this.gh[i] = h[i];
      // pneu: só empurra (sem contato, a roda está no ar); afundou 10 cm = aro, segue o chão
      let pen = h[i] - this.wz[i];
      if (pen > 0.1) { this.wz[i] = h[i] - 0.1; this.wv[i] = Math.max(this.wv[i], vg); pen = 0.1; }
      const Ft = pen > 0 ? Math.max(0, KT * pen + ct * (vg - this.wv[i])) : 0;
      // mola + amortecedor (compressão mais macia que retorno; acima de 0,3 m/s a válvula abre)
      const sd = this.wz[i] - zb, sv = this.wv[i] - vb, av = Math.abs(sv);
      let Fs = mc * G + k * sd + cd * (sv > 0 ? 0.75 : 1.25) * Math.sign(sv) * (av < 0.3 ? av : 0.3 + 0.35 * (av - 0.3));
      if (sd > 0.08) Fs += k * 14 * (sd - 0.08);                        // batente (bate seco)
      Fs = Math.max(0, Fs);
      this.wv[i] += (Ft - Fs - mw * G) / mw * dt; this.wz[i] += this.wv[i] * dt;
      if (this.wz[i] < zb - 0.13) { this.wz[i] = zb - 0.13; this.wv[i] = Math.max(this.wv[i], vb); }   // fim de curso (roda pendurada)
      this.gd[i] = sd; Fz += Fs; Mp += lx * Fs; Mr += ly * Fs; tz += Ft;
      if (i < 2) fF += Ft; else fR += Ft;
      jolt = Math.max(jolt, Math.abs(vg));
    }
    const Ip = m * (0.42 * L) ** 2, Ir = m * 0.3;
    this.vz += (Fz / m - G) * dt; this.z += this.vz * dt;
    this.vpit += Mp / Ip * dt; this.pit += this.vpit * dt; this.vrol += Mr / Ir * dt; this.rol += this.vrol * dt;
    // tombou além do que a suspensão segura, ainda girando: capota
    if (this.canRoll && (Math.abs(this.rol) > 0.45 && this.rol * this.vrol > 0 && Math.abs(this.vrol) > 1.5 || Math.abs(this.pit) > 0.52 && this.pit * this.vpit > 0 && Math.abs(this.vpit) > 1.5)) { tumbleStart(this); return; }
    this.pit = clamp(this.pit, -0.6, 0.6); this.rol = clamp(this.rol, -0.5, 0.5);
    // carga de cada eixo em relação à parada (0 = no ar), filtrada pela relaxação do pneu (~0,35 m rodados)
    const sF = (m * S.b / L + 2 * mw) * G, sR = (m * S.a / L + 2 * mw) * G, kr = 1 - Math.exp(-dt * Math.max(14, Math.hypot(this.vx, this.vy) / 0.35));
    this.lF = clamp(fF / sF, 0, 3); this.lR = clamp(fR / sR, 0, 3);
    this.cF += (Math.min(2.5, this.lF) - this.cF) * kr; this.cR += (Math.min(2.5, this.lR) - this.cR) * kr;
    if (tz <= 0) this.airT += dt; else { if (this.airT > 0.12) this.land = Math.max(this.land, -this.vz + 2); this.airT = 0; }
    this.jolt = Math.max(this.jolt * Math.exp(-dt * 12), jolt > 0.6 ? jolt : 0);
  }
  // pneus na largada: frios (temperatura do ar) ou já na temperatura ideal
  warm(ideal) { for (const w of this.tires) { w.ts = w.tc = ideal ? 92 : AMB; w.wear = 0; } }
  axleGrip(a) { const S = a ? this.s : {}; return (tireGrip(this.tires[a * 2], S) + tireGrip(this.tires[a * 2 + 1], S)) / 2; }
  get speed() { return Math.hypot(this.vx, this.vy); }
  body() { const c = Math.cos(this.h), s = Math.sin(this.h); return [this.vx * c + this.vy * s, -this.vx * s + this.vy * c]; }


  // força do pneu (eixo): cap = força máxima; curva lateral sin(c·atan(b·α)) com o pico em α_pk; longitudinal com
  // o pico em κ = kp. Escorregamento combinado: o vetor (κ/kp, α/α_pk) dá o quanto o pneu está no limite; já
  // deslizando, a força aponta contra a velocidade de escorregamento (atrito de verdade). out = [Fx, Fy]
  tyre(cap, al, ka, b, c, kp, dm, out, vd = 9) {
    const B = Math.tan(Math.PI / (2 * c)), ap = B / b, ta = Math.tan(al);
    const sx = ka / kp, sy = ta / Math.tan(ap), s = Math.hypot(sx, sy);
    if (s < 1e-9) { out[0] = out[1] = 0; return; }
    let f = cap * Math.sin(c * Math.atan(B * s)); const w = sm(1, 3, s), ks = Math.hypot(ka, ta) || 1;
    // borracha escorregando devagar ainda agarra quase tudo; a queda depois do pico só aparece com o pneu deslizando rápido
    if (s > 1) f = cap - (cap - f) * clamp((vd * ks - 0.8) / 5, 0, 1);
    let dx = (1 - w) * sx / s + w * ka / ks, dy = (1 - w) * sy / s + w * ta / ks; const dl = Math.hypot(dx, dy) || 1;
    out[0] = f * dx / dl; out[1] = -f * dy / dl;
    if (out[0] > 0) out[0] *= dm * (this.s.muX || 1);  // muX: pneu de arrancada agarra muito mais tracionando do que de lado ou freando                       // diferencial aberto: tração limitada pela roda de dentro
  }
  // rotação da roda (eixo): torque do motor, força do pneu (implícita) e freio (atrito seco: leva até parar e segura)
  wheel(dt, w, Td, Tb, I, cap, al, vxw, b, c, kp, dm, out) {
    const R = this.s.R, den = Math.max(Math.abs(vxw), 3), eps = 0.01 * den / R;
    this.tyre(cap, al, (w * R - vxw) / den, b, c, kp, dm, out, den); const F0 = out[0];
    this.tyre(cap, al, ((w + eps) * R - vxw) / den, b, c, kp, dm, out, den);
    const kx = Math.max(0, (out[0] - F0) / eps), Ie = I + dt * R * kx;
    // o chão sozinho só leva a roda até rolar junto com ele (nunca passa disso num passo)
    const ws = vxw / R, wT = -dt * R * F0 / Ie;
    let w1 = w + dt * Td / Ie;
    w1 = (w1 - ws) * (w1 + wT - ws) < 0 ? ws : w1 + wT;
    const db = Tb * dt / Ie;
    if (Math.abs(w1) <= db) w1 = 0; else w1 -= Math.sign(w1) * db;
    this.tyre(cap, al, (w1 * R - vxw) / den, b, c, kp, dm, out, den);
    return w1;
  }
  // relação total (caixa × diferencial) de uma marcha; -1 = ré
  ratio(g) { const B = this.s.box; return (g < 0 ? B.rev : B.r[g - 1]) * B.fd; }
  // pressão que o turbo sustenta num giro com o pé no fundo (bar): enche entre spool[0] e spool[1], cai um pouco no alto giro
  bSS(rpm) { const T = this.s.turbo; return T.psi / PSI * sm(T.spool[0], T.spool[1], rpm) * (1 - T.taper * sm(T.spool[1], this.s.rpmHi, rpm)); }
  // turbo: a turbina leva tempo para ganhar rotação (lag, maior em baixo giro) e o coletor segue a turbina;
  // pé fora: a borboleta fecha e o coletor vai para vácuo (a válvula de alívio solta a pressão). Devolve o fator de torque.
  turboStep(dt, rpm, u) {
    const S = this.s, T = S.turbo;
    if (!T) { this.boost += ((u > 0.05 ? -0.05 * (1 - u) : -0.65 - 0.15 * rpm / S.rpmHi) - this.boost) * Math.min(1, dt * 12); return 1; }
    const bMax = T.psi / PSI, bss = this.bSS(rpm), x = rpm / S.rpmHi;
    const nT = Math.max(0.1 * x + 0.05, Math.sqrt(bss / bMax) * u);
    this.shaft += (nT - this.shaft) * Math.min(1, dt / (nT > this.shaft ? T.up * (1.5 - x) : T.down));
    const vac = -0.6 - 0.2 * x, on = Math.min(1, u / 0.4);
    const pT = u < 0.02 ? vac : vac * (1 - on) + Math.min(bMax * this.shaft * this.shaft, bss) * on;
    this.boost += (pT - this.boost) * Math.min(1, dt / (pT > this.boost ? 0.07 : 0.04));
    return (1 + Math.max(0, this.boost) / PA) / (1 + bss / PA);
  }
  // motor + turbo + embreagem: devolve o torque que sai da embreagem (N·m) e a inércia do motor presa às rodas
  drivetrain(dt, vx, vw, espCut, parado, open) {
    const S = this.s, E = S.eng, B = S.box; let sh = this.sh;
    const fr = r => E.fric[0] + E.fric[1] * r / 1000;                // atrito/bombeamento (freio-motor)
    if (parado) {   // largada: ponto morto (dá para acelerar até o corte) ou marcha lenta
      const nt = S.idle + this.thr * ((S.nLim || S.rpmHi) + 150 - S.idle);
      this.rpm += (nt - this.rpm) * Math.min(1, dt * (nt > this.rpm ? 14 : 2.2)); if (S.nLim) this.rpm = Math.min(this.rpm, S.nLim + 60);
      this.turboStep(dt, this.rpm, this.thr * 0.7); return { T: 0, I: 0 };   // controle de largada: segura o giro e já enche um pouco
    }
    // corte de giro: a injeção corta no limite e só volta ~180 rpm abaixo (o giro "bate" no corte)
    if (this.rpm >= S.rpmHi) this.cut = true; else if (this.rpm < S.rpmHi - 180) this.cut = false;
    if (open) {   // embreagem aberta (freio de mão puxado): o motor gira solto e a roda trava sem apagar o motor
      const nt = this.cut ? S.idle : S.idle + this.thr * (S.rpmHi + 100 - S.idle);
      this.rpm += (nt - this.rpm) * Math.min(1, dt * (nt > this.rpm ? 9 : 2.5));
      this.turboStep(dt, this.rpm, this.cut ? 0 : this.thr * 0.6); this.wasOpen = true; this.sh = null; return { T: 0, I: 0 };
    }
    let u = this.cut ? 0 : this.thr * espCut;
    if (S.vLim) u *= clamp((S.vLim - vx) / 0.7, 0, 1);                // velocidade limitada eletronicamente
    const g = this.gear >= 1 ? this.ratio(this.gear) : 0, rW = vw / S.R * g * RPM;   // giro que as rodas impõem
    let rpm = this.rpm, T = 0, I = 0, f = 1;
    if (this.wasOpen) {   // soltou o freio de mão com o giro alto: a embreagem "chuta" (a energia do volante vai para a roda)
      this.wasOpen = false;
      if (g && this.rpm > rW + 400) sh = this.sh = { t: 0, T: 0.2, up: true, r0: this.rpm, from: this.gear, kick: true };
    }
    if (sh && sh.kick) {
      sh.t += dt; const p = Math.min(1, sh.t / sh.T), rN = Math.max(rW, S.idle);
      rpm = sh.r0 + (rN - sh.r0) * sm(0, 1, p); T = 0.6 * E.I * Math.max(0, sh.r0 - rN) / RPM / sh.T; f = 1;
      if (p >= 1) this.sh = null;
    } else if (sh) {
      sh.t += dt; const p = Math.min(1, sh.t / sh.T), rN = Math.max(rW, S.idle);
      if (sh.up && B.type !== 'mt') {     // dupla embreagem: a outra embreagem já assume, o torque quase não cai
        const w = sm(0.1, 0.9, p); rpm = sh.r0 + (rN - sh.r0) * w;       // e o giro desce numa curva em S
        f = B.fill; T = 0.3 * E.I * (sh.r0 - rN) / RPM / sh.T * (p > 0.1 && p < 0.9 ? 1 : 0);   // energia do volante do motor
      } else if (sh.up) {                 // manual: alivia, pisa na embreagem, o giro cai sozinho, engata e solta
        if (p < 0.2) { rpm = vw / S.R * this.ratio(sh.from) * RPM; f = (1 - p / 0.2) * this.ratio(sh.from) / g; }
        else if (p < 0.75) { rpm = Math.max(rN * 0.9, S.idle, rpm - fr(rpm) / E.I * RPM * dt); u = 0; f = 0; }
        else { const w = (p - 0.75) / 0.25; rpm += (rN - rpm) * Math.min(1, w * w + dt * 20); f = w; }
      } else {                            // redução: punta-taco (acelerada automática) para o giro já chegar casado
        rpm = sh.r0 + (rN - sh.r0) * sm(0.05, 0.75, p);
        f = p < 0.8 ? (B.type !== 'mt' && this.thr > 0.5 ? 0.5 : 0) : (p - 0.8) / 0.2;
        if (p < 0.8 && this.thr < 0.5) u = 0;
      }
      if (p >= 1) this.sh = null;
    }
    const tf = this.turboStep(dt, rpm, u);
    const Te = r => (u > 0 ? Math.min(u, tf) * tab(E.tq, r) * this.pw : 0) - (1 - u) * fr(r) * (1 - this.msr);
    const rT = this.burn ? S.rpmHi - 700 : S.idle + this.thr * (E.launch - S.idle);               // giro em que a embreagem patina na saída
    if (sh) { T += Te(rpm) * f; I = f > 0.5 ? E.I : 0; }
    else if (rW < rT || g === 0) {        // embreagem patinando (saída/arrancada): segura o giro, passa o torque do motor
      rpm += (rT - rpm) * Math.min(1, dt * (rT > rpm ? 7 : 3)); T = g ? Math.max(0, Te(rpm)) : 0;
    } else { rpm = rW; T = Te(rpm); I = E.I; }                        // engatado: motor preso às rodas
    this.rpm = clamp(rpm, S.idle * 0.85, S.rpmHi + 250);
    return { T, I };
  }
  // câmbio: automático (cada modo troca de um jeito) ou manual (pedidos em this.req)
  gearbox(dt, vx, vw, wantRev) {
    const S = this.s, B = S.box, A = this.aid, n = B.r.length, hi = S.rpmHi;
    this.deny = Math.max(0, this.deny - dt);
    // ré só quando o jogador pede (parado segurando o freio); acelerou (ou já está indo para frente): 1ª na hora
    if (wantRev) { if (this.gear !== -1) { this.gear = -1; this.sh = null; } return; }
    if (this.gear === -1) { if ((this.input.gas > 0 && vx > -0.8) || vx > 0.8) this.gear = 1; else return; }
    if (this.gear < 1) { this.gear = 1; this.sh = null; }
    const rAt = gg => Math.max(vw, vx) / S.R * this.ratio(gg) * RPM, rpm = rAt(this.gear), u = Math.min(this.thr, this.input.gas ?? 1);   // tirou o pé: o câmbio vê na hora   // (roda travada não conta como parado)
    this.limT = this.cut || rpm > hi - 250 ? this.limT + dt : Math.max(0, this.limT - dt * 3);   // tempo batendo no corte
    if (this.sh) return;
    const req = this.req; this.req = 0;
    let to = 0;
    if (this.manual) {
      if (req > 0 && this.gear < n) to = this.gear + 1;
      else if (req < 0 && this.gear > 1) { if (rAt(this.gear - 1) <= hi + 150) to = this.gear - 1; else this.deny = 0.6; }
      else if (this.gear > 1 && vx < 3 && rpm < S.idle) to = 1;                      // quase parando: volta para a 1ª
    } else {
      const m = A.id, race = m === 'drift' || m === 'off', side = Math.abs(this.beta) > 0.2, brake = this.brk > 0.2;
      const gap = this.t - this.lastSh, r1 = this.gear > 1 ? rAt(this.gear - 1) : 1e9, L = (a, b) => (a + (b - a) * u) * hi;
      // giro mínimo antes de reduzir (com o pé mais fundo, segura mais giro)
      const dn = S.dnRpm || Math.max(S.idle + 350, m === 'conforto' ? L(0.2, 0.36) : m === 'esporte' ? L(0.32, 0.45) : L(0.4, 0.5));
      let up = m === 'conforto' ? (u > 0.9 ? hi - 300 : L(0.3, 0.72))
        : m === 'esporte' ? (u > 0.9 ? hi - 120 : this.latUse > 0.55 || u < 0.1 ? hi * 0.88 : L(0.48, 0.9))   // tirou o pé: segura a marcha
          : (u > 0.9 ? (this.limT > (side ? 0.9 : 0.12) ? 0 : 1e9) : side && u > 0.3 ? 1e9 : u < 0.1 ? hi * 0.9 : L(0.55, 0.85));   // corrida: bate no corte antes
      // na final: se a marcha de cima entrega quase a mesma potência (marcha longa), o automático sobe para ela
      if (u > 0.9 && vx > 40 && this.gear < n && Math.abs(this.ax) < 0.35 && gap > 2) { const rN = rAt(this.gear + 1); if (tab(S.eng.tq, rN) * rN > 0.96 * tab(S.eng.tq, rpm) * rpm) up = 0; }
      if (brake) up = 1e9;
      if (this.gear < n && rpm > up && rAt(this.gear + 1) > dn + 0.06 * hi * (1 - u) && gap > (race ? 0.2 : m === 'esporte' ? 0.35 : 0.7)) to = this.gear + 1;
      else if (this.gear > 1 && gap > (race ? 0.18 : 0.3)) {
        const kick = u > 0.9 && rpm < hi * 0.62 && r1 < hi * (race ? 0.92 : 0.86);    // kickdown / pé no fundo: busca a faixa forte
        const brk = brake && !(race && side) && r1 < hi * (m === 'conforto' ? 0.62 : m === 'esporte' ? 0.8 : 0.9);   // freando: reduz cedo
        if (kick || brk || (rpm < dn && r1 < hi * 0.9 && !(race && side && rpm > hi * 0.38))) to = this.gear - 1;
      }
    }
    if (to) this.shift(to);
  }
  shift(to) {
    const S = this.s, up = to > this.gear, id = this.aid.id;
    const mf = this.manual ? 1 : id === 'conforto' ? 1.7 : id === 'off' ? 0.9 : 1;
    this.sh = { t: 0, T: S.box.t * mf * (up ? 1 : 1.25), up, r0: this.rpm, from: this.gear };
    this.gear = to; this.lastSh = this.t;
    if (!up) {
      this.downshift++;
      if (this.thr < 0.5) this.blipT = this.sh.T;                       // acelerada da redução (som)
      if (this.thr < 0.2 && this.speed > 8) this.pop = 0.4 + Math.random() * 0.3;
    }
  }

  step(dt, locked = false) {
    if (this.tb) { tumbleStep(this, dt); return; }   // capotando (capota.js)
    const S = this.s, inp = this.input, c = Math.cos(this.h), s = Math.sin(this.h);
    let [vx, vy] = this.body();
    const spd = Math.hypot(vx, vy), L = S.a + S.b, W = S.m * G, mu = S.mu * this.surface, A = this.aid;
    const gF = this.axleGrip(0), gR = this.axleGrip(1);   // temperatura e desgaste dos pneus de cada eixo
    this.beta = spd > 2 ? Math.atan2(vy, Math.abs(vx)) : 0;
    // direção: rampa rápida; esterço máximo cai um pouco com a velocidade
    const tgt = clamp(inp.steer, -1, 1);
    const rate = (Math.abs(tgt) < Math.abs(this.steer) || Math.sign(tgt) !== Math.sign(this.steer)) ? S.steerBack : S.steerRate;
    this.steer += clamp(tgt - this.steer, -rate * dt, rate * dt);
    // no limite de aderência o volante pede no máximo ~1,2 g; já de lado, libera o curso para contraesterçar
    // ajuda: as rodas da frente tendem a apontar para onde o carro vai (como o cáster de um carro real)
    // de ré a roda alinha com o movimento ao contrário (vfd = ângulo que deixa o pneu dianteiro sem deriva)
    const vf = Math.atan2(vy + this.r * S.a, Math.max(Math.abs(vx), 1)), vfd = vx < -0.5 ? -vf : vf;
    const vd = S.dfSteer ? (S.dfV ? Math.min(vx * vx, S.dfV * S.dfV) : vx * vx) : 0;   // (dfSteer: o volante conta com a pressão aerodinâmica)
    const gripSteer = 1.25 * mu * G * (1 + ((S.dfF || 0) + (S.dfR || 0)) * vd / W) * L / Math.max(spd * spd, 1);
    const apk = Math.tan(Math.PI / (2 * S.c)) / S.bF;      // ângulo de deriva do pico do pneu dianteiro
    const counter = Math.sign(this.steer) === Math.sign(vfd) && Math.abs(vfd) > 0.05;
    // agarrado no asfalto, o volante leva o pneu dianteiro até o pico; de lado (drift) e com pneus de drift, limite antigo
    const grip = (S.peakSteer ?? 1) * (1 - sm(0.17, 0.3, Math.abs(this.beta))) * (Math.sign(this.steer) * vfd + apk * 0.95);
    const rv = clamp((-vx - 0.5) / 3, 0, 1);   // de ré: volante livre até o batente (para o J-turn)
    const dmax = Math.min(S.steerMax, Math.max(gripSteer, counter ? Math.abs(vfd) + 0.15 : 0, grip, 0.07, S.steerMax * rv));
    // (de ré o cáster não ajuda: a ajuda some)
    // (em curva agarrada ela não mexe no volante, senão o carro "passa do ponto")
    const auto = clamp(vf, -0.7, 0.7) * this.assist * clamp(spd / 6, 0, 1) * clamp((vx + 1) / 2, 0, 1) * sm(0.02, 0.06, Math.abs(this.beta - Math.atan(S.b * Math.tan(this.delta) / L) * clamp(1 - vx / 15, 0, 1)));   // só quando a traseira escorrega além do normal da curva
    // o motorista vai até o batente; no contraesterço a roda ainda se alinha com o movimento (cáster) um pouco além
    this.delta = clamp(clamp(this.steer * dmax, -S.steerMax, S.steerMax) + auto * (1 - Math.abs(this.steer) * 0.5) + this.toe, -0.75, 0.75);
    const delta = this.delta;
    this.neutral = locked && !!S.nLim;                // na contagem: ponto morto, dá para acelerar parado
    // acelerador eletrônico: fecha em ~50 ms e abre em ~0,25 s (a central suaviza a entrada de torque, sem tranco)
    this.thr += clamp((locked && !this.neutral ? 0 : inp.gas) - this.thr, -20 * dt, 4 * dt);
    this.brk = locked ? 1 : inp.brake;
    const hb = !locked && !!inp.hb;
    // cargas: transferência longitudinal + pressão aerodinâmica (cresce com o quadrado da velocidade)
    if (this.ground) this.vertical(dt);
    // (dfV: a pressão aerodinâmica para de crescer nessa velocidade · axCap: limita a transferência de carga)
    const v2 = S.dfV ? Math.min(vx * vx, S.dfV * S.dfV) : vx * vx, Fs = W * S.b / L, Rs = W * S.a / L, axw = S.axCap ? clamp(this.ax, -S.axCap, S.axCap) : this.ax;
    const Fzf = Math.max(0.25 * W, Fs - S.m * axw * S.h / L) + (S.dfF || 0) * v2;
    const Fzr = Math.max(0.25 * W, Rs + S.m * axw * S.h / L) + (S.dfR || 0) * v2;
    // transferência lateral (dividida entre os eixos pelas barras/molas) e sensibilidade à carga: o pneu de fora
    // ganha menos do que o de dentro perde, então o eixo que recebe mais transferência perde aderência
    const ls = S.ls || 0, lt = S.m * Math.abs(this.ay) * S.h / (S.tw || 1.6), ltF = S.ltdF ?? 0.5;
    const dF = Math.min(Fzf * 0.5, lt * ltF), dR = Math.min(Fzr * 0.5, lt * (1 - ltF));
    const axle = (Fa, d, n) => Math.max(0.4 * Fa, Fa * (1 + ls) - ls / n * (Fa * Fa / 2 + 2 * d * d));   // Σ Fz·(1 − ls·(Fz/Fz0 − 1))
    // relevo: carga de cada eixo vinda da suspensão (lombada alivia, compressão aperta, no ar não há força)
    const gcF = this.ground ? Math.max(0.01, this.cF) : 1, gcR = this.ground ? Math.max(0.01, this.cR) : 1;
    const capF = mu * axle(Fzf, dF, Fs / 2) * gF * gcF * this.dgF, capR = mu * S.muRear * axle(Fzr, dR, Rs / 2) * gR * gcR * this.dgR;   // (dg: suspensão quebrada na batida)
    // ESP: compara a guinada com a que o volante pede (limitada pela aderência) e o ângulo de deriva;
    // freia uma roda (torque de correção, também tira velocidade) e corta o acelerador
    let Mz = 0, espBrake = 0, espCut = 1; this.espAct = 0;
    if (A.esp > 0 && vx > 3 && !locked && !hb) {
      const rMax = mu * G * (1 + ((S.dfF || 0) + (S.dfR || 0)) * v2 / W) / vx, rRef = clamp(vx * Math.tan(delta - (this.dR || 0)) / L, -rMax, rMax), e = this.r - rRef;
      const b = Math.atan2(vy, vx) - Math.atan(S.b * Math.tan(delta) / L) * clamp(1 - vx / 15, 0, 1);   // (devagar, a traseira corta por dentro)
      let eo = Math.sign(e) * Math.max(0, Math.abs(e) - (0.04 + 0.12 * (1 - A.esp)));
      if (Math.abs(this.r) < Math.abs(rRef) && Math.sign(this.r) === Math.sign(rRef)) eo *= 0.4;   // saindo de frente: ajuda menos
      const eb = Math.sign(b) * Math.max(0, Math.abs(b) - A.espBeta), cap = A.esp * 0.4 * mu * W * 0.8;
      Mz = clamp(A.esp * S.iz * (-7 * eo + 5 * eb), -cap, cap);
      espBrake = Math.abs(Mz) / 0.8 * 0.6; espCut = clamp(1 - A.esp * 4 * (Math.abs(eo) + Math.abs(eb)) * sm(3, 8, vx), 0, 1);
      this.espAct = Math.abs(Mz) > 250 ? 1 : 0;
    }
    // ------------------------------------------------------------ rodas e pneus
    // Cada eixo tem a própria rotação (ω). O pneu só faz força escorregando: no sentido da roda (κ = roda girando
    // mais ou menos que o chão passa) e de lado (ângulo de deriva α). Os dois somam num vetor só, limitado pelo
    // atrito do pneu ("círculo de atrito"): patinar ou travar tira aderência de lado. Motor, freio e freio de mão
    // agem na rotação da roda; o chão devolve a força do pneu (integração implícita: estável mesmo devagar).
    this.tcAct = this.absAct = 0;
    const R = S.R, eff = S.eng.eff, fwd = this.fwd, awd = this.awd, sp0 = S.sp0 || 0.9, kp = S.kPk || 0.1;
    const cs = Math.cos(delta), sn = Math.sin(delta), vfy0 = vy + this.r * S.a;
    const vfx = vx * cs + vfy0 * sn, vfl = vfy0 * cs - vx * sn, vrl = vy - this.r * S.b;   // velocidade no contato (frente no referencial da roda)
    // eixo traseiro que esterça: devagar ao contrário da frente, rápido no mesmo sentido (ângulo pequeno: só desloca a deriva)
    const W5 = S.rws, rsA = this.dR = W5 ? clamp(delta * (W5[0] + (W5[1] - W5[0]) * sm(W5[3], W5[4], Math.abs(vx))), -W5[2], W5[2]) * (vx < -0.5 ? 0 : 1) : 0;
    const af = Math.atan2(vfl, Math.max(Math.abs(vfx), 1.2)), ar = Math.atan2(vrl, Math.max(Math.abs(vx), 1.2)) - rsA;
    this.slipF = af; this.slipR = ar;
    // entradas: freio de serviço, ré e acelerador (andando para trás, o acelerador freia se estiver de ré engatada)
    const back = vx < -0.8, rev = this.gear === -1;
    // burnout: acelerador + freio quase parado segura só o eixo que não traciona (trava de linha)
    const lineLock = !locked && inp.gas > 0.3 && this.brk > 0.3 && vx > -0.8 && vx < 6;
    const bIn = locked ? 1 : lineLock || vx > 0.8 ? this.brk : back ? (rev ? inp.gas : this.brk) : 0;
    const wantRev = !locked && this.brk > 0 && !inp.gas && vx < 0.8;   // parado (ou de ré) segurando o freio: ré
    this.reverse = wantRev;
    // diferencial: aberto, a roda de dentro (aliviada na curva) patina primeiro e limita a tração; autoblocante segura
    const capD = fwd ? capF : capR;
    const tract = Math.max(1, capD * (S.muX || 1) * (1 - (1 - (S.lsd ?? 1)) * clamp(2 * (fwd ? dF / Fzf : dR / Fzr), 0, 1)));
    let tractF = 1, k = 0, tTot = tract;
    // motor -> embreagem -> caixa: freio de mão puxado em carro de tração traseira/integral = embreagem aberta
    this.burn = lineLock && !awd;
    const open = hb && (!fwd || !inp.gas), wD = (fwd ? this.wF + this.inF / 2 / R : this.wR + this.inR / 2 / R);   // (diferencial: média das duas rodas)
    let drive = 0, Ieng = 0;
    if (locked) this.drivetrain(dt, vx, wD * R, 1, true);
    else if (rev) { if (wantRev) drive = -this.brk * S.m * 3.6 * clamp((12.5 + vx) / 3, 0, 1); this.turboStep(dt, this.rpm, this.brk * 0.3); }
    else {
      const pt = this.drivetrain(dt, vx, wD * R, espCut, false, open);
      if (this.gear >= 1 && !open) { const g = this.ratio(this.gear); Ieng = pt.I * g * g; drive = pt.T * g * eff / R; }
    }
    // tração integral (ATTESA E-TS): a traseira empurra; quanto mais perto do limite ela trabalha, mais força a
    // embreagem central manda para a frente (até awd[1], ~50%)
    if (awd) {
      const W4 = S.awd;
      tractF = Math.max(1, capF * (1 - (1 - (S.lsdF ?? 0.3)) * clamp(2 * dF / Fzf, 0, 1)));
      const dg = Math.max(0, drive) * S.m / (S.m + Ieng / (R * R)), uR = W4[5] ? Math.hypot(dg / tract, W4[5] * this.latUse) : dg / tract;
      const slR = this.wR * R - Math.max(this.wF * R, vx);   // traseira girando mais que a frente: a embreagem passa mais
      const kT = drive > 0 ? clamp(W4[0] + W4[2] * (uR - W4[3]) + (slR > 0.5 ? W4[6] || 0 : 0), W4[0], Math.min(W4[1], tractF / (tractF + tract))) : W4[0];
      // a embreagem central só passa força para a frente enquanto a traseira gira mais: se a frente dispara, ela solta
      const slF = this.wF * R + this.inF / 2 - Math.max(this.wR * R + this.inR / 2, vx);
      const kT2 = slF > 0.25 ? Math.min(kT, this.kF * 0.5) : kT;
      this.kF += (kT2 - this.kF) * Math.min(1, dt * (kT2 < this.kF && slF > 0.25 ? 40 : W4[4] || 12)); k = this.kF;
      tTot = Math.min(tract / (1 - k), k > 0.01 ? tractF / k : 1e9);
    }
    // controle de tração: corta o motor para patinar no máximo o permitido e guardar aderência de lado
    // (a patinação tolerada cai com a velocidade); se a roda já disparou, corta mais
    if (A.tc != null && drive > 0) {
      const lu = Math.min(0.98, this.latUse) * A.tcLat, sl = A.tc * (1 - 0.85 * sm(6, 18, vx));
      const allow = tTot * Math.min(sp0 + sl * 0.3, Math.sqrt(Math.max(0.04, 1 - lu * lu)) * (sp0 + sl * 0.3)) * 1.1;
      const slA = f => (Math.max(f ? this.wF : this.wR, 0) * R + (f ? this.inF : this.inR) - vx) / Math.max(Math.abs(vx), 3);
      const kD = awd ? Math.max(slA(true), slA(false)) : slA(fwd), kT = kp * (1 + A.tc);   // integral: olha os dois eixos   // patinação alvo: perto do pico do pneu
      this.tcK = kD > kT ? Math.max(0.15, this.tcK - dt * (6 + 60 * (kD - kT) / kp)) : Math.min(1, this.tcK + dt * 2.5);
      const fI = S.m / (S.m + Ieng / (R * R));   // parte da força que vai para o chão (o resto acelera o motor e as rodas)
      if (drive * fI > allow || this.tcK < 0.98) { drive = Math.max(0, Math.min(drive, allow / fI) * this.tcK); this.tcAct = 1; }
    } else this.tcK = 1;
    // freios (N·m em cada eixo); freio de mão trava a traseira; ABS segura cada eixo no limite do pneu
    const bf = bIn * W * (S.brk || 1.15), bb = clamp((S.bb || 0.66) + (S.bbAdj || 0), 0.45, 0.9);
    let TbF = bf * bb * R, TbR = bf * (1 - bb) * R;
    if (lineLock) { if (fwd) { TbR = bf * 1.3 * R; TbF = 0; } else if (!awd) { TbF = bf * 1.3 * R; TbR = 0; } }   // integral: segura tudo e o motor gira (controle de largada)
    else if (A.abs && bIn > 0) {   // ABS: pressão no máximo que o pneu aguenta (o que sobra da força lateral); se a roda começar a travar, alivia
      const Iw0 = S.Iw || 2.4, ad = Math.abs(this.ax) / R * Iw0;
      const kF0 = (this.wF * R - vfx) / Math.max(Math.abs(vfx), 3), kR0 = (this.wR * R - vx) / Math.max(Math.abs(vx), 3);
      const mF = Math.sqrt(Math.max(0, capF * capF - this.FyF * this.FyF)) * R * 0.97 * (kF0 < -kp * 1.15 ? 0.6 : 1) + ad;
      // traseira: o ABS regula pela roda de dentro (mais aliviada) e deixa sobra para segurar de lado
      const mR = Math.sqrt(Math.max(0, (capR * 0.9) ** 2 - this.FyR * this.FyR)) * R * 0.9 * (kR0 < -kp * 0.9 ? 0.6 : 1) + ad;
      // EBD: a traseira nunca escorrega mais que a frente (alivia a pressão atrás nas freadas fortes e em curva)
      this.ebd = kR0 < kF0 - 0.01 && kR0 < -0.02 ? Math.max(0.3, this.ebd - dt * 6) : Math.min(1, this.ebd + dt * 2);
      TbR *= this.ebd;
      if (TbF > mF) { TbF = mF; this.absAct = 1; }
      if (TbR > mR) { TbR = mR; this.absAct = 1; }
    }
    // disco quente perde atrito (fadiga): aço a partir de ~600 °C, carbono-cerâmica aguenta mais
    const bF0 = S.bFade || 600, fade = T => 1 - 0.38 * sm(bF0, bF0 + 260, T);
    TbF *= fade(this.bT[0]); TbR *= fade(this.bT[1]);
    if (hb) TbR += 5200;
    // torque de motor em cada eixo e inércia girando junto (motor engatado fica preso à roda de tração)
    let TdF = 0, TdR = 0;
    if (awd) { TdR = drive * (1 - k) * R; TdF = drive * k * R; } else if (fwd) TdF = drive * R; else TdR = drive * R;
    const Iw = S.Iw || 2.4, IF = Iw + (fwd ? Ieng : 0), IR = Iw + (fwd ? 0 : Ieng);
    // diferencial aberto: passou do que a roda de dentro (aliviada) aguenta, ela dispara sozinha (o giro sobe) e o
    // eixo só transmite o dobro do que ela segura; a roda de fora continua rolando e segurando a curva
    const Iw2 = (S.Iw || 2.4) / 2;
    const odiff = (Td, tr, Ie, key) => {
      const lim = tr * R * 1.03, ex = Td - lim, mi = (Iw2 + Ie / 4) / (R * R);
      if (ex > 0 && tr < (key === 'inF' ? capF : capR) * 0.995) { this[key] += ex / R / mi * dt * 0.5; return lim; }
      this[key] = Math.max(0, this[key] - (tr * 0.5 / mi + 4) * dt); return Td;
    };
    if (fwd || awd) TdF = odiff(TdF, fwd ? tract : tractF, fwd ? Ieng : 0, 'inF'); else this.inF = 0;
    if (!fwd) TdR = odiff(TdR, tract, Ieng, 'inR'); else this.inR = 0;
    this.inF = Math.min(this.inF, 40); this.inR = Math.min(this.inR, 40);
    if (hb) this.inR = 0;
    // a roda de dentro patinando tira só a parte dela da aderência lateral (ela está aliviada)
    const ldF = 1 - clamp(this.inF / 3, 0, 1) * clamp(0.5 - dF / Fzf, 0, 0.5) * 0.8, ldR = 1 - clamp(this.inR / 3, 0, 1) * clamp(0.5 - dR / Fzr, 0, 0.5) * 0.8;
    const dmF = 1, dmR = 1;
    const Ff = this.FF || (this.FF = [0, 0]), Fr = this.FR || (this.FR = [0, 0]);
    this.wF = this.wheel(dt, this.wF, TdF, TbF, IF, capF * ldF, af, vfx, S.bF, S.c, kp, dmF, Ff);
    this.wR = this.wheel(dt, this.wR, TdR, TbR, IR, capR * ldR, ar, vx, S.bR, S.cR || S.c, kp, dmR, Fr);
    if (Math.abs(vx) < 0.05 && bIn > 0 && !drive) this.wF = this.wR = 0;
    // temperatura dos discos: o calor da freada entra, o vento esfria (mais rápido andando)
    const cool = 0.003 + 0.0004 * Math.abs(vx);
    this.bT[0] += (TbF * Math.abs(this.wF) / (S.bCap || 9000) - cool * (this.bT[0] - AMB)) * dt;
    this.bT[1] += ((hb ? 0 : TbR) * Math.abs(this.wR) / (S.bCap || 9000) / 0.7 - cool * (this.bT[1] - AMB)) * dt;
    const Fxf = Ff[0], Fyf = Ff[1], Fxr = Fr[0], Fyr = Fr[1];
    this.FyF = Fyf; this.FyR = Fyr;
    // patinação / travamento (fumaça, marcas, som, painel)
    const kF = (this.wF * R - vfx) / Math.max(Math.abs(vfx), 3), kR = (this.wR * R - vx) / Math.max(Math.abs(vx), 3);
    this.spinF = Math.max(clamp((kF - kp * 1.6) / 0.5, 0, 1), clamp(this.inF / 8, 0, 0.7)); this.spinR = Math.max(clamp((kR - kp * 1.6) / 0.5, 0, 1), clamp(this.inR / 8, 0, 0.7));
    this.spin = awd ? Math.max(this.spinF, this.spinR) : fwd ? this.spinF : this.spinR;
    // MSR (controle de arrasto do motor): tirou o pé e as rodas de tração começaram a frear mais que o chão
    // (freio-motor travando a traseira), a central abre um pouco o acelerador; só com a eletrônica ligada
    const kDrv = awd ? Math.min(kF, kR) : fwd ? kF : kR;
    this.msr += ((A.abs && !bIn && !hb && kDrv < -kp * 0.6 ? 1 : 0) - this.msr) * Math.min(1, dt * 10);
    this.lockF = bIn > 0 && spd > 2 && kF < -0.5; this.lockR = (bIn > 0 || hb) && spd > 2 && kR < -0.5;
    this.sl = Math.max(0, wD * R - Math.max(0, vx));
    let fx = Fxr + Fxf * cs - Fyf * sn - espBrake * Math.sign(vx) - S.drag * vx * Math.abs(vx) - 0.012 * W * clamp(vx / 2, -1, 1) - S.roll * vx - (this.offroad ? 900 * this.offroad * Math.sign(vx) * Math.min(1, Math.abs(vx)) : 0);
    let fy = Fyr + Fxf * sn + Fyf * cs;
    // Uno com escada: a escada vira foguete (pé no fundo, de 90 km/h para cima, fora do corte de giro) e, freando, freio aerodinâmico
    this.jet = S.jet && vx > 0 ? this.thr * clamp((vx - 25) / 40, 0, 1) * clamp((S.rpmHi - this.rpm) / 250, 0, 1) : 0;
    if (this.jet) fx += S.jet * this.jet;
    if (S.aBrk && bIn > 0) fx -= S.aBrk * bIn * vx * Math.abs(vx);
    if (this.ground) {   // ladeira: a gravidade puxa ao longo do chão (subida freia, descida empurra, rua torta puxa de lado)
      const on = Math.min(1, (this.cF + this.cR) / 2); fx -= W * this.slp * on; fy -= W * this.sll * on;
    }
    const tq = S.a * (Fyf * cs + Fxf * sn) - S.b * Fyr - this.r * 260 + Mz;   // pequeno amortecimento de guinada + ESP
    this.latUse = Math.abs(fwd ? Fyf : Fyr) / Math.max(1, fwd ? capF : capR);
    this.heat(dt, vx, [Math.abs(Fyf) * Math.abs(vfl) + Math.abs(Fxf) * Math.abs(this.wF * R - vfx), Math.abs(Fyr) * Math.abs(vrl) + Math.abs(Fxr) * Math.abs(this.wR * R - vx)], Fzf, Fzr);
    // suspensão: a carroceria inclina e a carga passa de um eixo/lado para o outro pelas molas e amortecedores
    // (resposta de 2ª ordem, com a frequência e o amortecimento de cada carro: firme no GT3 RS, macio no C63)
    const [fq, zt] = S.susp || [1.8, 0.6], wn = 2 * Math.PI * fq;
    this.axV += (wn * wn * (fx / S.m - this.ax) - 2 * zt * wn * this.axV) * dt; this.ax += this.axV * dt;
    this.ayV += (wn * wn * (fy / S.m - this.ay) - 2 * zt * wn * this.ayV) * dt; this.ay += this.ayV * dt;
    // integra no mundo (a rotação já entra ao reprojetar no próximo passo)
    let wx = this.vx + (fx * c - fy * s) / S.m * dt;
    let wy = this.vy + (fx * s + fy * c) / S.m * dt;
    this.r += tq / S.iz * dt;
    // muito devagar: comportamento cinemático (sem patinar parado)
    if (spd < 1.5) {
      const k = Math.min(1, dt * 9 * (1 - spd / 1.5));
      const bvx = wx * c + wy * s, bvy = -wx * s + wy * c;
      const nvy = bvy * (1 - k);
      wx = bvx * c - nvy * s; wy = bvx * s + nvy * c;
      this.r += (bvx * Math.tan(delta) / L - this.r) * k;
      if (!this.thr && !inp.brake && spd < 0.3) { wx *= 0.9; wy *= 0.9; }
    }
    this.vx = wx; this.vy = wy;
    this.x += wx * dt; this.y += wy * dt; this.h += this.r * dt;
    // câmbio (automático conforme o modo, ou manual) e giro de ré
    this.t += dt;
    if (!locked) this.gearbox(dt, vx, (fwd ? this.wF * R + this.inF / 2 : this.wR * R + this.inR / 2), wantRev);
    if (this.gear === -1) this.rpm += (S.idle + Math.abs(vx) / S.R * this.ratio(-1) * RPM - this.rpm) * Math.min(1, dt * 10);
    this.blipT = Math.max(0, (this.blipT || 0) - dt);
    if (this.thr < 0.1 && this.rpm > S.rpmHi * 0.8 && Math.random() < dt * 3) this.pop = Math.max(this.pop, 0.25);
    this.pop = Math.max(0, this.pop - dt);
    this.wheelSpin += (fwd ? this.wF : this.wR) * dt;            // rodas de tração (ângulo de verdade)
    this.wheelRoll += (fwd ? this.wR : this.wF) * dt;             // rodas livres
  }

  // temperatura dos pneus: a potência dissipada no escorregamento (força × velocidade de escorregamento) esquenta a
  // superfície em segundos; a superfície passa calor para o miolo (lento), e o ar esfria mais quanto mais rápido.
  // A rodagem (flexão) também esquenta o miolo um pouco. Desgaste proporcional ao trabalho, pior com superfície derretida.
  heat(dt, vx, P, Fzf, Fzr) {
    const S = this.s, av = Math.abs(vx);
    const sh = clamp(0.5 + this.ay / G * 0.32, 0.15, 0.85), cool = 0.08 + 0.01 * av, kc = 0.003 + 0.00015 * av;
    for (let i = 0; i < 4; i++) {
      const w = this.tires[i], a = i >> 1, p = P[a] * (i & 1 ? sh : 1 - sh), Fz = (a ? Fzr : Fzf) / 2;
      w.ts = Math.min(420, w.ts + (p / 250 - 0.5 * (w.ts - w.tc) - cool * (w.ts - AMB)) * dt);
      w.tc += (((w.ts - w.tc) * 120 + 0.015 * Fz * av) / 7000 - kc * (w.tc - AMB)) * dt;
      if (this.wearOn) w.wear = Math.min(1, w.wear + p * dt * (S.wearK || 1) * (1 + clamp((w.ts - 220) / 100, 0, 1.5)) / 25e6);
    }
  }
  // pontos da caixa de colisão (cantos e meios)
  // caixa de colisão que sobrou: o dano (dano.js) encolhe a face amassada (crush: frente, trás, esquerda, direita), então
  // o centro anda e as meias-medidas diminuem (sem "parachoque invisível" depois de amassar)
  box() {
    const B = this._box || (this._box = { cx: 0, cy: 0, hl: 0, hw: 0, ox: 0, oy: 0 }), { hl, hw } = this.s, k = this.crush;
    B.ox = (k[1] - k[0]) / 2; B.oy = (k[3] - k[2]) / 2; B.hl = hl - (k[0] + k[1]) / 2; B.hw = hw - (k[2] + k[3]) / 2;
    const c = Math.cos(this.h), s = Math.sin(this.h); B.cx = this.x + B.ox * c - B.oy * s; B.cy = this.y + B.ox * s + B.oy * c;
    return B;
  }
  points() {
    const c = Math.cos(this.h), s = Math.sin(this.h), B = this.box(), hl = B.hl, hw = B.hw, out = [];
    for (const [a, b] of [[hl, hw], [hl, -hw], [-hl, -hw], [-hl, hw], [0, hw], [0, -hw], [hl, 0], [-hl, 0]])
      out.push([B.cx + a * c - b * s, B.cy + a * s + b * c]);
    return out;
  }
  pointVel(px, py) { return [this.vx - this.r * (py - this.y), this.vy + this.r * (px - this.x)]; }
  impulse(px, py, jx, jy, iz = this.s.iz) {
    this.vx += jx / this.s.m; this.vy += jy / this.s.m;
    this.r += ((px - this.x) * jy - (py - this.y) * jx) / iz;
  }
  // rodas traseiras no mundo (fumaça e marcas)
  rearWheels() {
    const c = Math.cos(this.h), s = Math.sin(this.h), b = -this.s.b - 0.05, w = 0.8;
    return [[this.x + b * c - w * s, this.y + b * s + w * c], [this.x + b * c + w * s, this.y + b * s - w * c]];
  }
  frontWheels() {
    const c = Math.cos(this.h), s = Math.sin(this.h), a = this.s.a, w = 0.82;
    return [[this.x + a * c - w * s, this.y + a * s + w * c], [this.x + a * c + w * s, this.y + a * s - w * c]];
  }
}

// Pontuação de drift: ângulo × velocidade, com multiplicador por drift contínuo.
export class DriftScore {
  constructor() { this.total = 0; this.combo = 0; this.mult = 1; this.chain = 0; this.idle = 0; this.active = false; this.best = 0; this.last = null; }
  update(car, dt) {
    const spd = car.speed, ang = Math.abs(car.beta) * 180 / Math.PI;
    this.active = spd > 7 && ang > 11 && ang < 115 && car.gear !== -1;
    if (this.active) {
      this.combo += dt * (ang - 8) * spd * 0.9;
      this.chain += dt; this.idle = 0;
      this.mult = Math.min(5, 1 + Math.floor(this.chain / 2.2));
    } else if (this.combo > 0) {
      this.idle += dt;
      if (this.idle > 1.6) this.bank();
    }
    this.angle = ang;
  }
  bank() {
    if (this.combo <= 0) return;
    const pts = Math.round(this.combo * this.mult);
    this.total += pts; this.best = Math.max(this.best, pts); this.last = { pts, mult: this.mult, t: performance.now() };
    this.combo = 0; this.chain = 0; this.mult = 1; this.idle = 0;
  }
  crash() { if (this.combo > 0) this.last = { pts: 0, lost: Math.round(this.combo * this.mult), t: performance.now() }; this.combo = 0; this.chain = 0; this.mult = 1; this.idle = 0; }
}

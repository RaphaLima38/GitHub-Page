// Cidade (v4): uma cidade de verdade, com relevo. Tudo sai de uma malha de vias em grafo (cruzamentos = nós,
// trechos = ligações com faixas). A mesma malha gera o chão da física (com altura: viaduto, pontes com corcova,
// serra, meio-fio, lombadas, buracos, paralelepípedo), os muros por nível, o trânsito, o minimapa e o desenho.
// Bairros: Centro (grade de quadras de 120 m, arranha-céus), Zona Norte e Jardins (residenciais, curvas, balões de
// retorno, lombadas), Distrito Industrial (galpões e pátio de drift), Vila Antiga (paralelepípedo, buracos),
// Parque (lago e rotatória), Rio/Canal (pontes com corcova), Orla (praia e mar) e Serra (morros e mirante).
// Via Expressa elevada a 8 m cruzando de leste a oeste, com trevo na Av. Central. Semente fixa: a mesma cidade
// em qualquer aparelho (também no online). Metros; x para a direita, y para baixo (como as outras pistas).

import { makeTraffic } from './transito.js?v=5.0';
const rng = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const CW = 2800, CH = 2400;
// pisos: 0 grama/terra, 1 asfalto, 2 concreto/calçada, 3 água, 4 areia, 5 paralelepípedo
export const GRIP = [0.62, 1, 0.96, 0.3, 0.55, 0.86];
export const coastY = x => 2235 + 14 * Math.sin(x / 130) + 6 * Math.sin(x / 53 + 1);
export const orlaY = x => coastY(x) - 42;
export const riverX = y => 1700 + 60 * Math.sin(y / 280) + 20 * Math.sin(y / 110 + 1);
export const RIVER = { wall: 17, water: -2.2, bed: -3.2, bank: 60 };
export const EXP_Y = 1000, EXP_Z = 8;            // Via Expressa
const CURB = 0.15;                               // altura do meio-fio

// ---------------------------------------------------------------- geometria
function spline(P, step, closed) {
  const n = P.length, out = [], m = closed ? n : n - 1, at = i => closed ? P[(i % n + n) % n] : P[clamp(i, 0, n - 1)];
  for (let i = 0; i < m; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    for (let t = 0; t < 1; t += 0.02) {
      const t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map(k => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  if (!closed) out.push(P[n - 1].slice());
  return resample(out, step, closed);
}
function resample(pts, step, closed) {
  const out = [pts[0].slice()], all = closed ? [...pts, pts[0]] : pts; let acc = 0;
  for (let i = 1; i < all.length; i++) {
    let [ax, ay] = all[i - 1]; const [bx, by] = all[i]; let seg = Math.hypot(bx - ax, by - ay);
    if (seg <= 1e-9) continue;
    while (acc + seg >= step) { const t = (step - acc) / seg; ax += (bx - ax) * t; ay += (by - ay) * t; out.push([ax, ay]); seg = Math.hypot(bx - ax, by - ay); acc = 0; }
    acc += seg;
  }
  const L = out[out.length - 1], e = closed ? out[0] : pts[pts.length - 1];
  if (closed) { if (Math.hypot(L[0] - e[0], L[1] - e[1]) < step * 0.5) out.pop(); }
  else if (Math.hypot(L[0] - e[0], L[1] - e[1]) > step * 0.3) out.push(e.slice()); else out[out.length - 1] = e.slice();
  return out;
}
// polilinha reta com pontos a cada `step` (mantém os vértices)
function poly(P, step = 4) {
  const out = [P[0].slice()];
  for (let i = 1; i < P.length; i++) {
    const [ax, ay] = P[i - 1], [bx, by] = P[i], n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 1; k <= n; k++) out.push([ax + (bx - ax) * k / n, ay + (by - ay) * k / n]);
  }
  return out;
}
function inPoly(P, x, y) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
  return c;
}
// grade espacial genérica (itens com caixa)
class Hash {
  constructor(cell = 20) { this.c = cell; this.m = new Map(); this.q = 0; }
  add(o, x0, y0, x1, y1) { const c = this.c; for (let i = Math.floor(x0 / c); i <= Math.floor(x1 / c); i++) for (let j = Math.floor(y0 / c); j <= Math.floor(y1 / c); j++) { const k = i * 4096 + j; let L = this.m.get(k); if (!L) this.m.set(k, L = []); L.push(o); } }
  at(x, y) { return this.m.get(Math.floor(x / this.c) * 4096 + Math.floor(y / this.c)) || EMPTY; }
  around(x, y, r, out = []) {   // sem repetir
    const c = this.c, q = ++this.q;
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) for (let j = Math.floor((y - r) / c); j <= Math.floor((y + r) / c); j++) {
      const L = this.m.get(i * 4096 + j); if (L) for (const o of L) if (o._q !== q) { o._q = q; out.push(o); }
    }
    return out;
  }
}
const EMPTY = [];

// ---------------------------------------------------------------- relevo natural (serra) em grade de 4 m
const TS = 4, TW = CW / TS + 1, TH = CH / TS + 1;
const HILLS = [[2200, 585, 150, 135, 58], [2385, 420, 110, 95, 32], [2010, 690, 115, 105, 24], [2405, 770, 95, 85, 20], [2075, 430, 90, 80, 16], [2290, 705, 80, 75, 14], [2150, 330, 70, 60, 9]];
export const SUMMIT = [2200, 575];
function hillZ(x, y) {
  let z = 0;
  for (const [cx, cy, sx, sy, h] of HILLS) { const dx = (x - cx) / sx, dy = (y - cy) / sy, r2 = dx * dx + dy * dy; if (r2 < 9) z += h * Math.exp(-r2 / 2) * sstep(9, 5, r2); }
  // fica plano perto do rio, do anel e da Via Expressa
  return z * sstep(1790, 1930, x) * sstep(200, 320, y) * sstep(965, 860, y) * sstep(2595, 2470, x);
}

// ---------------------------------------------------------------- tipos de via
// hw: meia largura de meio-fio a meio-fio; sw: calçada; lanes: [ida, volta]; lw: largura da faixa; med: canteiro
// pintado; pk: estacionamento junto ao meio-fio; R: raio da esquina; surf: piso; curb: tem meio-fio
export const KINDS = {
  expressa: { hw: 12.5, sw: 0, lanes: [3, 3], lw: 3.6, med: 1.6, R: 0, surf: 2, curb: false, v: 25 },
  anel: { hw: 8.5, sw: 3, lanes: [2, 2], lw: 3.5, med: 1.4, R: 10, v: 18 },
  av: { hw: 8.5, sw: 4.5, lanes: [2, 2], lw: 3.4, med: 1.7, R: 9, v: 15 },
  orla: { hw: 8.5, sw: 6, lanes: [2, 2], lw: 3.4, med: 1.7, R: 9, v: 15 },
  beira: { hw: 7.2, sw: 3.5, lanes: [2, 2], lw: 3.2, med: 1.2, R: 8, v: 15 },
  rua: { hw: 5.8, sw: 3.5, lanes: [1, 1], lw: 3.2, pk: 2.6, R: 6, v: 11 },
  resid: { hw: 4.3, sw: 2.6, lanes: [1, 1], lw: 3.1, R: 5, v: 9 },
  vila: { hw: 3.7, sw: 1.6, lanes: [1, 1], lw: 3.0, R: 3, surf: 5, v: 8 },
  ind: { hw: 6.8, sw: 2.5, lanes: [1, 1], lw: 4.2, R: 10, v: 11 },
  serra: { hw: 4.2, sw: 0, lanes: [1, 1], lw: 3.4, R: 6, curb: false, v: 12 },
  rampa: { hw: 5, sw: 0, lanes: [1, 0], lw: 4, R: 0, surf: 2, curb: false, v: 17 },
  parque: { hw: 3.4, sw: 2.2, lanes: [1, 1], lw: 3, R: 4, v: 7 },
};
const RANKK = { expressa: 9, anel: 8, av: 7, orla: 7, beira: 6, rampa: 6, ind: 5, rua: 4, serra: 4, resid: 3, parque: 2, vila: 2 };

// ---------------------------------------------------------------- traçado
// cada via: { pts, kind, name, closed, elev } (elev: via elevada que não cruza as de baixo; z é dado por zf(s))
function layout() {
  const R = [], add = (pts, kind, name, ex = {}) => { const o = { pts, kind, name, ...ex }; R.push(o); return o; };
  const r = rng(424242), jit = a => (r() - 0.5) * 2 * a;
  // Orla e anel viário (o anel sai da orla a oeste, sobe, contorna pelo norte e desce até a orla a leste)
  const orla = []; for (let x = 40; x <= CW - 40; x += 40) orla.push([x, orlaY(x)]);
  add(spline(orla, 4), 'orla', 'Av. Atlântica');
  add(spline([[170, orlaY(170) + 2], [188, 1900], [162, 1600], [184, 1300], [175, EXP_Y], [190, 700], [166, 420], [212, 215], [400, 168], [800, 180], [1200, 166],
    [1600, 176], [2000, 166], [2400, 180], [2585, 240], [2622, 450], [2602, 700], [2625, EXP_Y], [2612, 1300], [2630, 1600], [2614, 1900], [2620, orlaY(2620) + 2]], 4), 'anel', 'Anel Viário');
  // margens do rio: avenida na margem oeste, rua na leste
  const bankW = [], bankE = []; for (let y = 176; y <= 2160; y += 30) { bankW.push([riverX(y) - RIVER.bank, y]); bankE.push([riverX(y) + RIVER.bank, y]); }
  for (const [B, sg] of [[bankW, -1], [bankE, 1]]) { const x = riverX(2190) + sg * RIVER.bank; B.push([x, orlaY(x)]); }
  add(spline(bankW, 4), 'beira', 'Av. Beira-Rio'); add(spline(bankE, 4), 'beira', 'Rua da Margem');
  const bwX = y => riverX(y) - RIVER.bank, beX = y => riverX(y) + RIVER.bank;

  // Centro: grade de 120 m (Av. Central em x = 1000; a avenida de baixo da Via Expressa em y = 1000)
  const GX = [640, 760, 880, 1000, 1120, 1240, 1360, 1480], GY = [640, 760, 880, 1000, 1120, 1240, 1360];
  const skipV = (x, y0) => (x === 880 || x === 1120) && (y0 === 880 || y0 === 1000);   // quadras duplas: as alças do trevo passam aí
  for (const y of GY) {
    const k = y === EXP_Y ? 'av' : 'rua', nm = y === EXP_Y ? 'Av. dos Andradas' : 'Rua ' + ['Augusta', 'da Consolação', 'Direita', '', 'XV de Novembro', 'do Comércio', 'São Bento'][GY.indexOf(y)];
    add(poly([[GX[0], y], [GX[GX.length - 1], y]]), k, nm);
    add(poly([[GX[GX.length - 1], y], [bwX(y), y]]), k, nm);          // até a Beira-Rio
  }
  for (const x of GX) for (let j = 0; j < GY.length - 1; j++) if (!skipV(x, GY[j])) add(poly([[x, GY[j]], [x, GY[j + 1]]]), x === 1000 ? 'av' : 'rua', x === 1000 ? 'Av. Central' : 'Rua ' + x);
  // Zona Norte (residencial em grade, até o anel) e a Av. Central subindo até o anel
  const ZN = [290, 410, 530];
  for (const x of GX) add(poly([[x, 172], [x, GY[0]]]), x === 1000 ? 'av' : x === 640 ? 'rua' : 'resid', x === 1000 ? 'Av. Central' : 'Rua ' + x, { bumps: x !== 1000 && x !== 640 });
  for (const y of ZN) add(poly([[640, y], [1480, y]]), 'resid', 'Rua ' + y, { bumps: true }), add(poly([[1480, y], [bwX(y), y]]), 'resid', 'Rua ' + y, { bumps: true });
  // Distrito Industrial (noroeste): ruas largas, quadras grandes, pátio de drift entre 520 e 760
  for (const y of [330, 520, 760, 880]) add(poly([[180, y], [640, y]]), 'ind', y === 760 ? 'Rua Augusta' : 'Rua Industrial ' + y);
  for (const x of [300, 470]) { add(poly([[x, 170], [x, 330], [x, 520]]), 'ind', 'Av. Fabril ' + x); add(poly([[x, 760], [x, 880]]), 'ind', 'Av. Fabril ' + x); }
  // Jardins (oeste): ruas sinuosas, balões de retorno e lombadas
  const wig = (pts, a) => pts.map(([x, y], i) => i === 0 || i === pts.length - 1 ? [x, y] : [x + jit(a), y + jit(a)]);
  for (const y of [1120, 1240, 1360]) add(spline(wig([[178, y + 10], [300, y + 18], [420, y - 12], [540, y + 8], [640, y]], 10), 4), 'resid', 'Rua das ' + ['Acácias', 'Hortênsias', 'Orquídeas'][(y - 1120) / 120], { bumps: true });
  for (const y of [1560, 1760, 1960]) add(spline(wig([[183, y], [310, y + 22], [450, y - 16], [560, y + 10], [640, y]], 12), 4), 'resid', 'Rua dos ' + ['Ipês', 'Jacarandás', 'Flamboyants'][(y - 1560) / 200], { bumps: true });
  for (const x of [330, 490]) add(spline(wig([[x, 1123], [x + 20, 1240], [x - 14, 1360], [x + 10, 1460], [x - 8, 1560], [x + 16, 1660], [x, 1760], [x - 10, 1860], [x + 6, 1960], [x, orlaY(x) + 1]], 8), 4), 'resid', 'Alameda ' + x, { bumps: true });
  // balões de retorno (sem saída)
  for (const [x, y, dx, dy] of [[250, 1180, 0, 1], [410, 1300, 1, 0.3], [260, 1460, 0.2, 1], [560, 1460, -0.3, 1], [400, 1660, 1, -0.2], [250, 1860, 0, -1], [560, 1860, 0.2, -1]]) {
    const L = 70 + r() * 25, l = Math.hypot(dx, dy); add(spline([[x, y], [x + dx / l * L * 0.5 + jit(6), y + dy / l * L * 0.5], [x + dx / l * L, y + dy / l * L]], 4), 'resid', 'Travessa', { bumps: false, culdesac: true, snapA: true });
  }
  // Parque: rotatória em (1000, 1420), alameda em volta do lago e as ruas do Bairro Sul até a orla
  add(poly([[640, 1420], [976, 1420]]), 'rua', 'Rua do Parque'); add(poly([[1024, 1420], [bwX(1420), 1420]]), 'rua', 'Rua do Parque');
  add(poly([[1000, 1360], [1000, 1396]]), 'av', 'Av. Central');
  const rot = []; for (let k = 0; k < 48; k++) { const a = k / 48 * Math.PI * 2; rot.push([1000 + Math.cos(a) * 24, 1420 + Math.sin(a) * 24]); }
  add(resample(rot, 3, true), 'rua', 'Rotatória do Chafariz', { closed: true, rot: [1000, 1420, 24, 11] });
  for (const x of [640, 760, 1240, 1360, 1480]) add(poly([[x, 1360], [x, 1800]]), 'rua', 'Rua ' + x);
  for (const y of [1540, 1660]) { add(poly([[640, y], [760, y]]), 'rua', 'Rua ' + y); add(poly([[1240, y], [bwX(y), y]]), 'rua', 'Rua ' + y); }
  for (const y of [1800, 1920, 2040]) add(poly([[640, y], [bwX(y), y]]), 'rua', 'Rua ' + y);
  for (const x of [640, 760, 880, 1000, 1120, 1240, 1360, 1480]) add(poly([[x, 1800], [x, orlaY(x) + 1]]), 'rua', 'Rua ' + x);
  const loop = []; for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; loop.push([1000 + Math.cos(a) * 160 * (1 + 0.06 * Math.sin(3 * a)), 1615 + Math.sin(a) * 118]); }
  add(spline(loop, 4, true), 'parque', 'Alameda do Lago', { closed: true });
  add(poly([[1000, 1444], [1000, 1497]]), 'parque', 'Entrada do Parque'); add(poly([[1000, 1733], [1000, 1800]]), 'parque', 'Saída do Parque');
  // Vila Antiga (leste do rio): grade torta de ruas estreitas de paralelepípedo
  const VX = [1840, 1915, 1990, 2065, 2140, 2215, 2295], VY = [1080, 1160, 1240, 1320, 1400, 1480, 1560, 1660];
  const vp = VX.map((x, i) => VY.map((y, j) => [x + (i && i < VX.length - 1 ? jit(9) : 0), y + (j && j < VY.length - 1 ? jit(9) : 0)]));
  for (let i = 0; i < VX.length; i++) for (let j = 0; j < VY.length - 1; j++) if (!(i > 0 && i < VX.length - 1 && r() < 0.18)) add(poly([vp[i][j], vp[i][j + 1]]), 'vila', 'Rua da Vila', { holes: true });
  for (let j = 0; j < VY.length; j++) for (let i = 0; i < VX.length - 1; i++) if (!(j > 0 && j < VY.length - 1 && r() < 0.15)) add(poly([vp[i][j], vp[i + 1][j]]), 'vila', 'Rua da Vila', { holes: true });
  for (const y of [1240, 1660]) add(poly([[beX(y), y], vp[0][VY.indexOf(y)]]), y === 1240 ? 'rua' : 'vila', 'Rua da Ponte', { holes: y !== 1240 });
  for (const j of [0, 3, 6]) add(poly([vp[VX.length - 1][j], [2440, VY[j] + jit(10)], [2614, VY[j]]]), 'resid', 'Rua ' + VY[j], { bumps: true });   // Jardins Leste até o anel
  add(poly([[2440, 1080], [2440, 1780]]), 'resid', 'Rua 2440', { bumps: true });
  // Sudeste (bairro do mar): grade até a orla
  const SX = [1910, 2030, 2150, 2270, 2440, 2530];
  for (const y of [1780, 1900, 2040]) add(poly([[beX(y), y], [2614, y]]), 'rua', 'Rua ' + y);
  for (const x of SX) add(poly([[x, x < 2300 ? 1660 : 1780], [x, orlaY(x) + 1]]), 'rua', 'Rua ' + x);
  // pontes (ruas do centro e do sul que atravessam o rio)
  for (const y of [760, 1240, 1660, 2040]) add(poly([[bwX(y), y], [beX(y), y]]), y === 760 || y === 1240 ? 'rua' : 'rua', 'Ponte ' + ['do Comércio', 'Velha', 'Nova', 'do Mar'][[760, 1240, 1660, 2040].indexOf(y)]);
  // Serra: sai do anel ao norte, sobe em grampos até o mirante e desce até o anel a leste
  add(spline([[1990, 167], [2040, 230], [2200, 268], [2340, 300], [2385, 338], [2340, 372], [2170, 396], [2060, 420], [2032, 462], [2080, 494], [2230, 498], [2300, 520], [2310, 556],
    [2260, 590], [2200, 600], [2140, 620], [2120, 670], [2170, 720], [2300, 730], [2420, 700], [2480, 740], [2470, 810], [2520, 850], [2622, 860]], 3), 'serra', 'Estrada da Serra');
  add(spline([[2205, 600], [2205, 560]], 3), 'serra', 'Mirante', { culdesac: false, snapA: true });
  // Via Expressa (elevada) e o trevo da Av. Central: 4 alças paralelas que pousam na avenida (y = 955 e 1045)
  const ez = x => x < 420 ? 0 : x < 640 ? EXP_Z * sstep(420, 640, x) : x < 2280 ? EXP_Z + 1.2 * sstep(1500, 1640, x) * sstep(1900, 1760, x) : x < 2500 ? EXP_Z * sstep(2500, 2280, x) : 0;
  add(poly([[175, EXP_Y], [2625, EXP_Y]]), 'expressa', 'Via Expressa', { elev: true, zx: ez });
  const rz = (s0, s1, up) => s => EXP_Z * (up ? sstep(s0, s1, s) : sstep(s1, s0, s));
  add(spline([[670, EXP_Y + 7], [760, EXP_Y + 14], [850, EXP_Y + 38], [930, EXP_Y + 45], [1000, EXP_Y + 45]], 3), 'rampa', 'Alça de saída', { elev: true, zs: L => rz(L - 180, L - 22, false), oneway: true });
  add(spline([[1000, EXP_Y + 45], [1070, EXP_Y + 45], [1150, EXP_Y + 38], [1240, EXP_Y + 14], [1330, EXP_Y + 7]], 3), 'rampa', 'Alça de acesso', { elev: true, zs: () => rz(22, 180, true), oneway: true });
  add(spline([[1330, EXP_Y - 7], [1240, EXP_Y - 14], [1150, EXP_Y - 38], [1070, EXP_Y - 45], [1000, EXP_Y - 45]], 3), 'rampa', 'Alça de saída', { elev: true, zs: L => rz(L - 180, L - 22, false), oneway: true });
  add(spline([[1000, EXP_Y - 45], [930, EXP_Y - 45], [850, EXP_Y - 38], [760, EXP_Y - 14], [670, EXP_Y - 7]], 3), 'rampa', 'Alça de acesso', { elev: true, zs: () => rz(22, 180, true), oneway: true });
  return R;
}

// ---------------------------------------------------------------- malha: cruzamentos, entroncamentos e ligações
function graph(roads) {
  const flat = roads.filter(o => !o.elev); let segs;
  const index = () => { segs = new Hash(30); flat.forEach((o, i) => { o.i = i; const P = o.pts, n = P.length - (o.closed ? 0 : 1); for (let k = 0; k < n; k++) { const a = P[k], b = P[(k + 1) % P.length]; segs.add({ o, k }, Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])); } }); };
  index();
  const proj = (x, y, skip, maxD) => {   // ponto mais perto (em outra via)
    let best = null;
    for (const { o, k } of segs.around(x, y, maxD)) {
      if (o === skip) continue;
      const a = o.pts[k], b = o.pts[(k + 1) % o.pts.length], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l2, 0, 1);
      const px = a[0] + dx * t, py = a[1] + dy * t, d = Math.hypot(px - x, py - y);
      if (d <= maxD && (!best || d < best.d)) best = { o, k, t, x: px, y: py, d };
    }
    return best;
  };
  const cuts = new Map(); flat.forEach(o => cuts.set(o, []));
  const cut = (o, k, t, x, y) => cuts.get(o).push({ k, t, x, y });
  // 1) pontas: balão de retorno começa numa via; as outras pontas encostam na via mais perto (até 15 m)
  for (const o of flat) if (o.snapA) { const p = proj(o.pts[0][0], o.pts[0][1], o, 200); if (p) o.pts.unshift([p.x, p.y]); }
  const ends = [];
  for (const o of [...flat, ...roads.filter(o => o.elev)]) {
    if (o.closed) continue;
    for (const e of [0, 1]) {
      if (o.culdesac && e === 1) continue;
      if (o.elev && Math.abs(o.zAt(e)) > 0.5) continue;           // ponta lá em cima (alça entrando na Expressa)
      const P = o.pts, q = P[e ? P.length - 1 : 0], p = proj(q[0], q[1], o, 15);
      if (!p) continue;
      q[0] = p.x; q[1] = p.y; ends.push([o, e]);
      // tira os pontos que ficaram para trás da ponta nova
      const at = k => e ? P[P.length - 1 - k] : P[k], del = k => P.splice(e ? P.length - 1 - k : k, 1);
      while (P.length > 2) { const a = at(0), b = at(1), c = at(2), d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (d < 2 || (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0) del(1); else break; }
    }
  }
  index();   // (com as pontas já no lugar) o entroncamento corta a outra via
  for (const [o, e] of ends) { const q = o.pts[e ? o.pts.length - 1 : 0], p = proj(q[0], q[1], o, 0.5); if (p) cut(p.o, p.k, p.t, p.x, p.y); }
  // 2) cruzamentos entre vias
  for (const o of flat) {
    const P = o.pts, n = P.length - (o.closed ? 0 : 1);
    for (let k = 0; k < n; k++) {
      const a = P[k], b = P[(k + 1) % P.length];
      for (const { o: q, k: m } of segs.around((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2 + 1)) {
        if (q.i <= o.i) continue;
        const c = q.pts[m], d = q.pts[(m + 1) % q.pts.length], ex = b[0] - a[0], ey = b[1] - a[1], fx = d[0] - c[0], fy = d[1] - c[1], den = ex * fy - ey * fx;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((c[0] - a[0]) * fy - (c[1] - a[1]) * fx) / den, u = ((c[0] - a[0]) * ey - (c[1] - a[1]) * ex) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const x = a[0] + ex * t, y = a[1] + ey * t; cut(o, k, t, x, y); cut(q, m, u, x, y);
      }
    }
  }
  // 3) nós: pontos de corte e pontas agrupados (até 4 m)
  const nodes = [], nh = new Hash(16);
  const nodeAt = (x, y) => {
    for (const n of nh.around(x, y, 4)) if (Math.hypot(n.x - x, n.y - y) < 4) return n;
    const n = { id: nodes.length, x, y, z: 0, ends: [] }; nodes.push(n); nh.add(n, x, y, x, y); return n;
  };
  for (const o of flat) for (const c of cuts.get(o)) c.n = nodeAt(c.x, c.y);
  // 4) ligações entre nós consecutivos de cada via
  const edges = [];
  const mk = (o, pts, a, b) => {
    if (pts.length < 2) return;
    let L = 0; const S = [0]; for (let i = 1; i < pts.length; i++) S.push(L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    if (L < 1) return;
    const e = { id: edges.length, o, kind: o.kind, K: KINDS[o.kind], name: o.name, pts, S, L, a, b, elev: !!o.elev };
    edges.push(e); a.ends.push({ e, end: 0 }); b.ends.push({ e, end: 1 });
  };
  for (const o of flat) {
    const P = o.pts, C = cuts.get(o).sort((p, q) => p.k - q.k || p.t - q.t);
    const at = c => c.k + c.t;
    const pieces = [];   // [nó, posição na polilinha]
    if (!o.closed) { pieces.push([C.length && at(C[0]) < 0.01 ? C[0].n : nodeAt(P[0][0], P[0][1]), 0]); }
    for (const c of C) if (!pieces.length || pieces[pieces.length - 1][0] !== c.n) pieces.push([c.n, at(c)]);
    if (!o.closed) { const lst = P.length - 1, l = pieces[pieces.length - 1]; if (lst - l[1] > 0.01) pieces.push([nodeAt(P[lst][0], P[lst][1]), lst]); }
    if (o.closed) { if (!pieces.length) continue; pieces.push([pieces[0][0], pieces[0][1] + P.length]); }
    for (let i = 0; i + 1 < pieces.length; i++) {
      const [na, ta] = pieces[i], [nb, tb] = pieces[i + 1], pts = [[na.x, na.y]];
      for (let k = Math.floor(ta) + 1; k <= Math.ceil(tb) - 1; k++) { const p = P[k % P.length]; if (Math.hypot(p[0] - pts[pts.length - 1][0], p[1] - pts[pts.length - 1][1]) > 0.8 && Math.hypot(p[0] - nb.x, p[1] - nb.y) > 0.8) pts.push(p.slice()); }
      pts.push([nb.x, nb.y]);
      if (na === nb && pts.length < 4) continue;
      mk(o, pts, na, nb);
    }
  }
  // vias elevadas: uma ligação só (as pontas de baixo viram nós da malha)
  for (const o of roads.filter(o => o.elev)) {
    const P = o.pts, a = Math.abs(o.zAt(0)) < 0.5 ? nodeAt(P[0][0], P[0][1]) : { id: -1, x: P[0][0], y: P[0][1], z: o.zAt(0), ends: [], top: true };
    const L = P.length - 1, b = Math.abs(o.zAt(1)) < 0.5 ? nodeAt(P[L][0], P[L][1]) : { id: -1, x: P[L][0], y: P[L][1], z: o.zAt(1), ends: [], top: true };
    mk(o, P.map(p => p.slice()), a, b);
  }
  return { nodes, edges };
}

// ---------------------------------------------------------------- alturas: serra, corcova das pontes, viaduto
function prepElev(roads) {
  for (const o of roads) if (o.elev) {
    const P = o.pts; let L = 0; const S = [0]; for (let i = 1; i < P.length; i++) S.push(L += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const f = o.zx ? (s, x) => o.zx(x) : o.zs(L);
    o.zAt = e => e ? f(L, P[P.length - 1][0]) : f(0, P[0][0]); o.zf = f; o.L0 = L;
  }
}
function profiles(G) {
  for (const e of G.edges) {
    const P = e.pts, n = P.length, z = e.z = new Float32Array(n);
    if (e.elev) { for (let i = 0; i < n; i++) z[i] = e.o.zf(e.S[i], P[i][0]); continue; }
    // serra: o terreno ao longo da via, suavizado e com rampa máxima de 10%
    let any = false; for (let i = 0; i < n; i++) { z[i] = hillZ(P[i][0], P[i][1]); if (z[i] > 0.01) any = true; }
    if (any) {
      for (let pass = 0; pass < 3; pass++) { const c = z.slice(); for (let i = 0; i < n; i++) { let a = 0, w = 0; for (let k = i - 6; k <= i + 6; k++) if (k >= 0 && k < n) { a += c[k]; w++; } z[i] = a / w; } }
      for (let it = 0; it < 2; it++) {
        for (let i = 1; i < n; i++) { const d = e.S[i] - e.S[i - 1]; z[i] = clamp(z[i], z[i - 1] - d * 0.1, z[i - 1] + d * 0.1); }
        for (let i = n - 2; i >= 0; i--) { const d = e.S[i + 1] - e.S[i]; z[i] = clamp(z[i], z[i + 1] - d * 0.1, z[i + 1] + d * 0.1); }
      }
    }
    // ponte: corcova sobre o canal (dá para voar se vier rápido)
    const H = e.kind === 'orla' || e.kind === 'anel' ? 1.6 : 2.2;
    for (let i = 0; i < n; i++) { const u = Math.abs(P[i][0] - riverX(P[i][1])); if (u < 46 && P[i][1] < coastY(P[i][0])) { z[i] += H * sstep(46, 12, u); e.bridge = true; } }
  }
  // nó: altura média das pontas; cada via encosta na altura do nó nos primeiros 20 m
  for (const nd of G.nodes) { if (!nd.ends.length) continue; let a = 0; for (const { e, end } of nd.ends) a += end ? e.z[e.z.length - 1] : e.z[0]; nd.z = a / nd.ends.length; }
  for (const e of G.edges) {
    if (e.elev) continue;
    const z0 = e.z[0], z1 = e.z[e.z.length - 1];
    for (let i = 0; i < e.z.length; i++) { const s = e.S[i]; e.z[i] += (e.a.z - z0) * sstep(20, 0, s) + (e.b.z - z1) * sstep(e.L - 20, e.L, s); }
  }
}
// z e posição num ponto s da ligação (busca binária)
function edgeAt(e, s) {
  const S = e.S; let lo = 0, hi = S.length - 1; s = clamp(s, 0, e.L);
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; }
  const t = (s - S[lo]) / (S[hi] - S[lo] || 1), a = e.pts[lo], b = e.pts[hi];
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, z: e.z[lo] + (e.z[hi] - e.z[lo]) * t, tx: (b[0] - a[0]) / (S[hi] - S[lo] || 1), ty: (b[1] - a[1]) / (S[hi] - S[lo] || 1), i: lo };
}

// ---------------------------------------------------------------- cruzamentos: esquinas arredondadas e o asfalto do nó
// Pontas ordenadas pelo ângulo; entre duas pontas vizinhas, as linhas de meio-fio se encontram em K e a esquina é
// um arco de raio R tangente às duas. Cada via começa (recuo) depois da tangente mais distante. Sem saída: balão.
function nodeGeo(G) {
  for (const nd of G.nodes) {
    const E = nd.ends; if (!E.length) continue;
    for (const p of E) {
      const e = p.e, q = edgeAt(e, p.end ? e.L - Math.min(6, e.L / 2) : Math.min(6, e.L / 2)), dx = q.x - nd.x, dy = q.y - nd.y, l = Math.hypot(dx, dy) || 1;
      p.ux = dx / l; p.uy = dy / l; p.nx = -p.uy; p.ny = p.ux; p.ang = Math.atan2(p.uy, p.ux); p.hw = e.K.hw; p.R = e.K.R || 3; p.trim = 0;
    }
    E.sort((a, b) => a.ang - b.ang);
    const n = E.length, poly = []; nd.corners = [];
    if (n === 1) {   // balão de retorno (ou fim de linha)
      const p = E[0], rc = e => Math.max(e.hw + (e.e.o.culdesac ? 4.5 : 1.5), 6);
      nd.cul = rc(p); p.trim = Math.sqrt(nd.cul * nd.cul - p.hw * p.hw);
      for (let k = 0; k < 28; k++) { const a = p.ang + Math.PI / 2 + k / 28 * Math.PI * 2; poly.push([nd.x + Math.cos(a) * nd.cul, nd.y + Math.sin(a) * nd.cul]); }
      nd.poly = poly; nd.r = nd.cul; continue;
    }
    for (let i = 0; i < n; i++) {
      const A = E[i], B = E[(i + 1) % n];
      let phi = Math.atan2(A.ux * B.uy - A.uy * B.ux, A.ux * B.ux + A.uy * B.uy); if (phi <= 1e-6) phi += Math.PI * 2;
      const c = { A, B, phi, straight: phi > 2.75 };
      if (!c.straight) {
        const wx = -(B.nx * B.hw + A.nx * A.hw), wy = -(B.ny * B.hw + A.ny * A.hw), det = -(A.ux * B.uy - A.uy * B.ux);
        const a = (-wx * B.uy + B.ux * wy) / det, b = (A.ux * wy - A.uy * wx) / det;
        const R = Math.min(A.R, B.R), tau = R / Math.tan(phi / 2), kx = nd.x + A.nx * A.hw + A.ux * a, ky = nd.y + A.ny * A.hw + A.uy * a;
        const bx = A.ux + B.ux, by = A.uy + B.uy, bl = Math.hypot(bx, by) || 1, cd = R / Math.sin(phi / 2);
        Object.assign(c, { a, b, R, tau, K: [kx, ky], C: [kx + bx / bl * cd, ky + by / bl * cd], Ti: [kx + A.ux * tau, ky + A.uy * tau], Tj: [kx + B.ux * tau, ky + B.uy * tau] });
        A.trim = Math.max(A.trim, a + tau); B.trim = Math.max(B.trim, b + tau);
      }
      nd.corners.push(c);
    }
    for (const p of E) p.trim = Math.min(Math.max(p.trim, 3) + 1, p.e.L * 0.45);
    for (let i = 0; i < n; i++) {
      const A = E[i], c = nd.corners[i];
      poly.push([nd.x - A.nx * A.hw + A.ux * A.trim, nd.y - A.ny * A.hw + A.uy * A.trim], [nd.x + A.nx * A.hw + A.ux * A.trim, nd.y + A.ny * A.hw + A.uy * A.trim]);
      if (!c.straight) {
        poly.push(c.Ti); c.arc = [c.Ti];
        const a0 = Math.atan2(c.Ti[1] - c.C[1], c.Ti[0] - c.C[0]); let da = Math.atan2(c.Tj[1] - c.C[1], c.Tj[0] - c.C[0]) - a0;
        while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
        const m = Math.max(2, Math.ceil(Math.abs(da) * c.R / 1.2));
        for (let k = 1; k < m; k++) { const a = a0 + da * k / m, p = [c.C[0] + Math.cos(a) * c.R, c.C[1] + Math.sin(a) * c.R]; poly.push(p); c.arc.push(p); }
        poly.push(c.Tj); c.arc.push(c.Tj);
      }
    }
    nd.poly = poly; nd.r = Math.max(...poly.map(p => Math.hypot(p[0] - nd.x, p[1] - nd.y)));
  }
  for (const e of G.edges) { e.tA = 0; e.tB = 0; }
  for (const nd of G.nodes) for (const p of nd.ends) { if (p.end) p.e.tB = p.trim; else p.e.tA = p.trim; }
}

// ---------------------------------------------------------------- quadras: faces da malha (o que fica entre as vias)
// Percorre as bordas com a quadra à direita: ao chegar num nó pela ponta i, sai pela ponta i-1 (ordem dos ângulos).
// A borda é o meio-fio das vias e os arcos das esquinas; via elevada entra só até onde ainda está no chão (toco).
function curbLine(e, side, s0, s1) {   // pontos do meio-fio (lado +1 ou -1 da ligação) entre s0 e s1, no sentido de s0 para s1
  const out = [], hw = e.K.hw * side, sw = e.K.sw, add = s => { const q = edgeAt(e, s); out.push([q.x - q.ty * hw, q.y + q.tx * hw, sw, e.id]); };
  if (s0 < s1) { add(s0); for (let i = 0; i < e.S.length; i++) if (e.S[i] > s0 + 0.5 && e.S[i] < s1 - 0.5) add(e.S[i]); add(s1); }
  else { add(s0); for (let i = e.S.length - 1; i >= 0; i--) if (e.S[i] < s0 - 0.5 && e.S[i] > s1 + 0.5) add(e.S[i]); add(s1); }
  return out;
}
function stubS(e, fromEnd) {   // até onde a via elevada ainda está no chão, a partir da ponta
  if (!fromEnd) { for (let i = 0; i < e.z.length; i++) if (e.z[i] > 0.9) return e.S[i]; return e.L; }
  for (let i = e.z.length - 1; i >= 0; i--) if (e.z[i] > 0.9) return e.S[i]; return 0;
}
function faces(G) {
  const seen = new Set(), F = [];
  for (const nd of G.nodes) for (const p0 of nd.ends) {
    if (seen.has(p0.e.id * 2 + p0.end)) continue;
    const P = []; let v = nd, p = p0, guard = 0;
    while (guard++ < 5000) {
      const key = p.e.id * 2 + p.end; if (seen.has(key)) break; seen.add(key);
      const e = p.e, fw = p.end === 0, side = fw ? 1 : -1;
      if (e.elev) {   // toco da via elevada: vai até onde sobe e volta pelo outro lado
        const s0 = fw ? e.tA : e.L - e.tB, sS = stubS(e, !fw);
        P.push(...curbLine(e, side, s0, sS), ...curbLine(e, -side, sS, s0));
      } else P.push(...curbLine(e, side, fw ? e.tA : e.L - e.tB, fw ? e.L - e.tB : e.tA));
      // chegada no outro nó (ou de volta no mesmo, no toco)
      const w = e.elev ? v : fw ? e.b : e.a, q = e.elev ? p : w.ends.find(x => x.e === e && x.end === (fw ? 1 : 0));
      const E = w.ends, i = E.indexOf(q), n = E.length;
      if (n === 1) {   // balão: contorna o círculo
        const be = Math.atan2(q.hw, q.trim);
        for (let k = 1; k < 28; k++) { const a = q.ang - be - k / 28 * (Math.PI * 2 - 2 * be); P.push([w.x + Math.cos(a) * w.cul, w.y + Math.sin(a) * w.cul]); }
        p = q; v = w;
        // sai pela mesma ponta (volta pelo outro lado)
        const k2 = q.e.id * 2 + q.end; if (seen.has(k2)) break; continue;
      }
      const c = w.corners[(i - 1 + n) % n];
      if (!c.straight) for (let k = c.arc.length - 1; k >= 0; k--) P.push(c.arc[k]);
      p = E[(i - 1 + n) % n]; v = w;
      if (p === p0 && v === nd) break;
    }
    if (P.length < 3) continue;
    let A = 0, cx = 0, cy = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const f = P[j][0] * P[i][1] - P[i][0] * P[j][1]; A += f; cx += (P[j][0] + P[i][0]) * f; cy += (P[j][1] + P[i][1]) * f; }
    A /= 2; F.push({ id: F.length, poly: P, area: A, cx: cx / (6 * A || 1), cy: cy / (6 * A || 1) });
  }
  return F;
}

// ---------------------------------------------------------------- bairros
const PARK = { x: 1000, y: 1615, rx: 160, ry: 118, lake: [1000, 1612, 108, 72] };
export function districtOf(x, y) {
  if (y > orlaY(x) + 8) return 'Orla';
  if (Math.abs(x - riverX(y)) < 58) return 'Rio';
  if (hillZ(x, y) > 3) return 'Serra';
  if (x > 760 && x < 1240 && y > 1430 && y < 1800) return 'Parque do Lago';
  if (x < 640 && y > 1030) return 'Jardins';
  if (x < 640 && y < 960) return 'Distrito Industrial';
  if (x >= 640 && x < riverX(y) && y >= 630 && y <= 1370) return 'Centro';
  if (x >= 640 && x < riverX(y) && y < 630) return 'Zona Norte';
  if (x >= 640 && x < riverX(y)) return 'Bairro Sul';
  if (x > 1800 && x < 2320 && y > 1050 && y < 1680) return 'Vila Antiga';
  if (x > riverX(y) && y >= 1680) return 'Bairro do Mar';
  if (x >= 2320 && y > 1030) return 'Jardins Leste';
  return 'Mata do Rio';
}
function classify(G, F) {
  let outer = F[0]; for (const f of F) if (f.area < outer.area) outer = f;
  for (const f of F) {
    f.outer = f === outer; if (f.outer) { f.kind = 'fora'; continue; }
    let hz = 0; for (const p of f.poly) hz = Math.max(hz, hillZ(p[0], p[1]));
    let ix = 0, iy = 0; for (const p of f.poly) { ix += p[0]; iy += p[1]; } ix /= f.poly.length; iy /= f.poly.length;
    const inside = inPoly(f.poly, f.cx, f.cy) ? [f.cx, f.cy] : [ix, iy];
    f.dist = districtOf(inside[0], inside[1]);
    if (Math.hypot(inside[0] - 1000, inside[1] - 1420) < 24) { f.kind = 'ilha'; f.curb = CURB; continue; }   // miolo da rotatória
    f.kind = hz > 0.6 || f.dist === 'Serra' ? 'serra' : f.dist === 'Rio' ? 'rio' : f.dist === 'Parque do Lago' ? 'parque' : f.dist === 'Mata do Rio' ? 'mata' : 'urb';
    if (f.kind === 'urb' && f.dist === 'Distrito Industrial' && f.cy > 525 && f.cy < 755 && f.cx < 640 && f.area > 50000) f.kind = 'patio';
    f.curb = f.kind === 'urb' || f.kind === 'rio' || f.kind === 'parque' ? CURB : 0;
  }
  return outer;
}

// ---------------------------------------------------------------- grades de 4 m: relevo final e a quadra de cada ponto
function rasters(G, F, eh) {
  const T = new Float32Array(TW * TH), Fi = new Int16Array(TW * TH).fill(-1);
  for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) T[j * TW + i] = hillZ(i * TS, j * TS);
  // a serra se acomoda nas vias (corte e aterro): perto da via o chão fica na altura dela
  for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) {
    const k = j * TW + i; if (T[k] < 0.05) continue;
    const x = i * TS, y = j * TS; let best = 1e9, bz = 0, bh = 4;
    for (const { e, k: m } of eh.around(x, y, 30)) {
      const a = e.pts[m], b = e.pts[m + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l2, 0, 1);
      const d = Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t); if (d < best) { best = d; bz = e.z[m] + (e.z[m + 1] - e.z[m]) * t; bh = e.K.hw; }
    }
    if (best < 30) T[k] += (bz - T[k]) * sstep(bh + 16, bh + 1.5, best);
  }
  // quadra de cada célula (centro da célula dentro do polígono); as da via ficam com a vizinha
  for (const f of F) {
    if (f.outer) continue;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of f.poly) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    f.box = [x0, y0, x1, y1];
    for (let j = Math.max(0, Math.floor(y0 / TS)); j <= Math.min(TH - 1, Math.ceil(y1 / TS)); j++) {
      const y = j * TS, xs = [];   // varredura: cruzamentos da linha com o polígono
      for (let a = 0, b = f.poly.length - 1; a < f.poly.length; b = a++) { const P = f.poly[a], Q = f.poly[b]; if ((P[1] > y) !== (Q[1] > y)) xs.push(P[0] + (y - P[1]) / (Q[1] - P[1]) * (Q[0] - P[0])); }
      xs.sort((p, q) => p - q);
      for (let q = 0; q + 1 < xs.length; q += 2) for (let i = Math.max(0, Math.ceil(xs[q] / TS)); i <= Math.min(TW - 1, Math.floor(xs[q + 1] / TS)); i++) Fi[j * TW + i] = f.id;
    }
  }
  for (let pass = 0; pass < 3; pass++) { const c = Fi.slice(); for (let j = 1; j < TH - 1; j++) for (let i = 1; i < TW - 1; i++) { const k = j * TW + i; if (c[k] >= 0) continue; const v = c[k - 1] >= 0 ? c[k - 1] : c[k + 1] >= 0 ? c[k + 1] : c[k - TW] >= 0 ? c[k - TW] : c[k + TW]; if (v >= 0) Fi[k] = v; } }
  return { T, Fi };
}
const bil = (A, x, y) => {
  const fx = clamp(x / TS, 0, TW - 1.001), fy = clamp(y / TS, 0, TH - 1.001), i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, k = j * TW + i;
  return (A[k] * (1 - u) + A[k + 1] * u) * (1 - v) + (A[k + TW] * (1 - u) + A[k + TW + 1] * u) * v;
};

// ---------------------------------------------------------------- ocupação (2 m): o que já tem dono
const OS = 2, OW = CW / OS, OH = CH / OS;
function occStamp(O, x0, y0, x1, y1, v, test) {
  for (let j = Math.max(0, Math.floor(y0 / OS)); j <= Math.min(OH - 1, Math.floor(y1 / OS)); j++) for (let i = Math.max(0, Math.floor(x0 / OS)); i <= Math.min(OW - 1, Math.floor(x1 / OS)); i++) {
    const x = (i + 0.5) * OS, y = (j + 0.5) * OS; if (!test || test(x, y)) { const k = j * OW + i; if (O[k] < v) O[k] = v; }
  }
}
function occFree(O, x0, y0, x1, y1, test) {
  for (let j = Math.max(0, Math.floor(y0 / OS)); j <= Math.min(OH - 1, Math.floor(y1 / OS)); j++) for (let i = Math.max(0, Math.floor(x0 / OS)); i <= Math.min(OW - 1, Math.floor(x1 / OS)); i++) {
    const x = (i + 0.5) * OS, y = (j + 0.5) * OS; if ((!test || test(x, y)) && O[j * OW + i]) return false;
  }
  return true;
}
const segDist = (x, y, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l2, 0, 1); return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t); };
function occupancy(G) {
  const O = new Uint8Array(OW * OH);
  for (const e of G.edges) for (let k = 0; k + 1 < e.pts.length; k++) {
    const a = e.pts[k], b = e.pts[k + 1], hi = e.elev && Math.min(e.z[k], e.z[k + 1]) > 0.9, r = e.K.hw + (e.elev ? (hi ? 3 : 2.5) : e.K.sw);
    occStamp(O, Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, hi ? 3 : 1, (x, y) => segDist(x, y, a, b) < r);
  }
  for (const n of G.nodes) if (n.poly) { const r = n.r + 3; occStamp(O, n.x - r, n.y - r, n.x + r, n.y + r, 1, (x, y) => Math.hypot(x - n.x, y - n.y) < r); }
  for (let j = 0; j < OH; j++) for (let i = 0; i < OW; i++) { const x = (i + 0.5) * OS, y = (j + 0.5) * OS; if (Math.abs(x - riverX(y)) < 21 || y > orlaY(x) + 9) O[j * OW + i] = 3; }
  return O;
}

// ---------------------------------------------------------------- lotes: prédios de frente para a rua
// cada bairro com o seu tipo: [recuo, largura, profundidade, altura, folga entre lotes, tipo]
const BCFG = {
  'Centro': { set: 0.6, w: [18, 34], d: [22, 40], gap: 0.8, k: 'torre' },
  'Zona Norte': { set: 4, w: [10, 15], d: [10, 13], gap: 3, k: 'casa', apt: 0.3 },
  'Jardins': { set: 5, w: [10, 15], d: [10, 14], gap: 4, k: 'casa', muro: true },
  'Jardins Leste': { set: 5, w: [10, 15], d: [10, 14], gap: 4, k: 'casa', muro: true },
  'Distrito Industrial': { set: 6, w: [28, 52], d: [22, 38], gap: 7, k: 'galpao' },
  'Vila Antiga': { set: 0, w: [6, 9.5], d: [9, 13], gap: 0.15, k: 'sobrado' },
  'Bairro Sul': { set: 2.5, w: [16, 26], d: [16, 26], gap: 2.5, k: 'predio' },
  'Bairro do Mar': { set: 2.5, w: [16, 26], d: [16, 26], gap: 2.5, k: 'predio' },
};
// pátio de contêineres: fileiras duplas ao longo do lado maior, pilhas de 1 a 3, corredores de 14 m
function containers(f, O, B) {
  const r = rng(91 + Math.floor(f.cx)), P = f.poly; let best = 0, a = 0;
  for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L > best) { best = L; a = Math.atan2(q[1] - p[1], q[0] - p[0]); } }
  const dx = Math.cos(a), dy = Math.sin(a), mx = -dy, my = dx; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (const p of P) { const u = (p[0] - f.cx) * dx + (p[1] - f.cy) * dy, v = (p[0] - f.cx) * mx + (p[1] - f.cy) * my; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const W = 12.2, D = 2.44, M = 16;
  for (let v = v0 + M; v < v1 - M; v += 2 * D + 0.3 + 14) for (let k = 0; k < 2; k++) {
    const vv = v + k * (D + 0.3);
    for (let u = u0 + M; u < u1 - M - W; u += W + 0.4 + (r() < 0.12 ? 14 : 0)) {
      const cu = u + W / 2, x = f.cx + dx * cu + mx * vv, y = f.cy + dy * cu + my * vv;
      const cs = [[-W / 2 - 1, -D / 2 - 1], [W / 2 + 1, -D / 2 - 1], [W / 2 + 1, D / 2 + 1], [-W / 2 - 1, D / 2 + 1]].map(([p, q]) => [x + dx * p + mx * q, y + dy * p + my * q]);
      if (!cs.every(c => inPoly(P, c[0], c[1])) || !occFree(O, x - 7, y - 7, x + 7, y + 7, (X, Y) => Math.abs((X - x) * dx + (Y - y) * dy) < W / 2 + 0.5 && Math.abs((X - x) * mx + (Y - y) * my) < D / 2 + 0.5)) continue;
      if (r() < 0.15) continue;   // vaga vazia
      const n = 1 + Math.floor(r() * r() * 3.2);
      B.push({ x, y, a, w: W, d: D, h: n * 2.6, k: 'cont', n, c: r(), s: Math.floor(r() * 1e6), dist: f.dist });
    }
  }
}
function lots(F, O, r) {
  const B = [], walls = [], yard = [], ry = rng(77);   // (sorteio à parte: as árvores do quintal não mexem no resto)
  for (const f of F) {
    if (f.kind === 'patio') { containers(f, O, B); continue; }
    if (f.kind !== 'urb') continue;
    const C = BCFG[f.dist]; if (!C) continue;
    const P = f.poly, n = P.length; let acc = 0;
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.01) continue;
      const dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L, mx = -dy, my = dx;
      for (let s = -acc; s < L; ) {
        if (s < 0) { s = 0; }
        const w = C.w[0] + r() * (C.w[1] - C.w[0]), sw = a[2] || 2;
        let k = C.k, d = C.d[0] + r() * (C.d[1] - C.d[0]), ww = w, set = C.set;
        if (C.apt && r() < C.apt) { k = 'predio'; ww = 14 + r() * 6; d = 14 + r() * 6; set = 3; }
        const px = a[0] + dx * s, py = a[1] + dy * s, fx = px + mx * (sw + set + 0.4), fy = py + my * (sw + set + 0.4);
        const cx = fx + dx * ww / 2 + mx * d / 2, cy = fy + dy * ww / 2 + my * d / 2;
        const hx = ww / 2, hy = d / 2, inR = (x, y) => { const lx = (x - cx) * dx + (y - cy) * dy, ly = (x - cx) * mx + (y - cy) * my; return Math.abs(lx) < hx + 0.3 && Math.abs(ly) < hy + 0.3; };
        const ex = Math.abs(dx) * hx + Math.abs(mx) * hy + 1, ey = Math.abs(dy) * hx + Math.abs(my) * hy + 1;
        const corners = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]].map(([u, v]) => [cx + dx * u + mx * v, cy + dy * u + my * v]);
        if (corners.every(q => inPoly(P, q[0], q[1])) && occFree(O, cx - ex, cy - ey, cx + ex, cy + ey, inR)) {
          let h;
          const dc = Math.hypot(cx - 1060, cy - 1000);
          if (k === 'torre') { h = 12 + (18 + 72 * Math.max(0, 1 - dc / 560)) * (0.35 + 0.65 * r()); if (h < 30) k = 'predio'; }
          else if (k === 'predio') { const near = Math.max(0, 1 - (orlaY(cx) - cy) / 320); h = 10 + r() * 16 + near * (18 + r() * 34); }
          else if (k === 'galpao') h = 7 + r() * 5;
          else if (k === 'sobrado') h = 6 + r() * 2.5;
          else h = 3.2 + r() * 3.4;
          B.push({ x: cx, y: cy, a: Math.atan2(dy, dx), w: ww, d, h, k, c: r(), s: Math.floor(r() * 1e6), dist: f.dist });
          occStamp(O, cx - ex, cy - ey, cx + ex, cy + ey, 2, (x, y) => { const lx = (x - cx) * dx + (y - cy) * dy, ly = (x - cx) * mx + (y - cy) * my; return Math.abs(lx) < hx + C.gap / 2 + 0.6 && Math.abs(ly) < hy + 1.2; });
          // árvore no quintal (atrás da casa), se couber
          if ((k === 'casa' || k === 'sobrado') && ry() < (k === 'casa' ? 0.7 : 0.35)) {
            const u = ww * (0.2 + ry() * 0.6), v = d + 3 + ry() * 4, tx = fx + dx * u + mx * v, ty = fy + dy * u + my * v;
            if (inPoly(P, tx, ty)) yard.push([tx, ty, 0.7 + ry() * 0.5, ry() < 0.2 ? 1 : 0]);
          }
          // muro com portão na frente da casa (Jardins)
          if (C.muro && k === 'casa') { const m0 = sw + 0.4; walls.push({ x0: px + mx * m0, y0: py + my * m0, x1: px + mx * m0 + dx * (ww + C.gap * 0.6), y1: py + my * m0 + dy * (ww + C.gap * 0.6), gate: 0.25 + r() * 0.5, c: r() }); }
          s += ww + C.gap;
        } else s += 3;
      }
      acc = 0;
    }
  }
  // (depois de todas as casas: a árvore só fica se não encostar em nada)
  const ok = yard.filter(([x, y]) => { const f = (X, Y) => Math.hypot(X - x, Y - y) < 1.2; if (!occFree(O, x - 1.2, y - 1.2, x + 1.2, y + 1.2, f)) return false; occStamp(O, x - 2.4, y - 2.4, x + 2.4, y + 2.4, 2, (X, Y) => Math.hypot(X - x, Y - y) < 2.4); return true; });
  return { B, walls, yard: ok };
}

// ---------------------------------------------------------------- sinalização, postes, estacionados, árvores, buracos
const MAJOR = { expressa: 1, anel: 1, av: 1, orla: 1, beira: 1, rampa: 1 };
function signals(G) {
  for (const n of G.nodes) {
    const E = n.ends; n.ctrl = null; if (E.length < 3) continue;
    if (E.some(p => p.e.o.rot)) { n.ctrl = 'rot'; continue; }
    const major = E.filter(p => MAJOR[p.e.kind]).length, rua = E.filter(p => p.e.kind === 'rua').length;
    if (major >= 2 || (major && rua) || (rua >= 3 && E.length >= 4) || E.some(p => p.e.kind === 'rampa')) n.ctrl = 'sinal';
    else if (E.length >= 3) n.ctrl = 'pare';
    // grupos de fase: aproximações no mesmo eixo andam juntas
    const ax = E[0].ang; for (const p of E) { let d = Math.abs(((p.ang - ax) % Math.PI + Math.PI) % Math.PI); d = Math.min(d, Math.PI - d); p.grp = d < Math.PI / 4 ? 0 : 1; }
    // PARE: na via de menor importância (no empate, todas param)
    if (n.ctrl === 'pare') { const top = Math.max(...E.map(p => RANKK[p.e.kind])); for (const p of E) p.stop = RANKK[p.e.kind] < top || E.every(q => RANKK[q.e.kind] === top); }
    n.off = ((n.x * 0.013 + n.y * 0.011) % 1) * 36;   // onda verde
  }
}
export const CYCLE = 36;   // ciclo do semáforo (s): 14 verde, 3 amarelo, 1 todos vermelhos, para cada grupo
export function lightOf(n, grp, t) { const c = ((t + n.off) % CYCLE + CYCLE) % CYCLE, g = grp ? c - 18 : c; return g >= 0 && g < 14 ? 0 : g >= 14 && g < 17 ? 1 : 2; }   // 0 verde, 1 amarelo, 2 vermelho

function props(G, F, O, r, eh) {
  const lamps = [], deckLamps = [], lights = [], stops = [], parked = [], trees = [], holes = [], bumps = [], benches = [], bus = [];
  // postes ao longo das vias (braço para a rua)
  for (const e of G.edges) {
    const K = e.K, both = e.kind === 'av' || e.kind === 'anel' || e.kind === 'orla' || e.kind === 'beira' || e.kind === 'rua' || e.kind === 'expressa';
    const every = e.kind === 'serra' ? 44 : e.kind === 'expressa' ? 40 : e.kind === 'vila' ? 26 : 34;
    if (e.kind === 'parque') continue;
    let k = 0;
    for (let s = e.tA + every / 2; s < e.L - e.tB - 4; s += every, k++) {
      const q = edgeAt(e, s);
      if (e.elev) {
        if (q.z < 1) continue;
        if (e.kind === 'expressa') deckLamps.push({ x: q.x, y: q.y, z: q.z, a: Math.atan2(q.ty, q.tx), mid: true });
        else { const o = K.hw + 0.3; deckLamps.push({ x: q.x - q.ty * o, y: q.y + q.tx * o, z: q.z, a: Math.atan2(-q.tx, q.ty) }); }
        continue;
      }
      for (const sg of both ? [1, -1] : [k % 2 ? 1 : -1]) {
        const o = K.hw + (K.sw ? Math.min(0.7, K.sw * 0.3) : 1.3), x = q.x - q.ty * o * sg, y = q.y + q.tx * o * sg;
        if (e.bridge && Math.abs(x - riverX(y)) < 50) { if (sg > 0 || k % 2) continue; }
        lamps.push({ x, y, z: q.z, a: Math.atan2(-q.tx * sg, q.ty * sg), e: e.id });
      }
    }
  }
  // semáforos e placas de PARE (na esquina da direita de quem chega)
  for (const n of G.nodes) {
    if (n.ctrl !== 'sinal' && n.ctrl !== 'pare') continue;
    for (const p of n.ends) {
      if (p.e.o.oneway && p.end === 0) continue;   // mão única saindo do nó: ninguém chega por ela
      const d = p.trim + 0.6, o = p.hw + 0.9, x = n.x + p.ux * d - p.nx * o, y = n.y + p.uy * d - p.ny * o;
      if (n.ctrl === 'sinal') lights.push({ x, y, z: n.z, a: Math.atan2(p.uy, p.ux), n: n.id, g: p.grp, arm: Math.min(p.hw * 0.75, 5.5) });
      else if (p.stop) stops.push({ x, y, z: n.z, a: Math.atan2(p.uy, p.ux) });
    }
  }
  // estacionados nas ruas com faixa de estacionamento
  const PAL = [0xd8dadc, 0x1d1f22, 0x8d939a, 0x9c1b1b, 0x1f3f7a, 0xe8e2d0, 0x2d5d3a, 0xc98a2a, 0x5a6470, 0xf0f0ee, 0x6b1f2a, 0x33475b];
  for (const e of G.edges) {
    if (!e.K.pk || e.elev) continue;
    for (const sg of [1, -1]) { if (r() < 0.3) continue; for (let s = e.tA + 12; s < e.L - e.tB - 12; s += 6.4) {
      if (r() > 0.42) continue;
      const q = edgeAt(e, s), o = e.K.hw - 1.25, x = q.x - q.ty * o * sg, y = q.y + q.tx * o * sg;
      if (e.bridge && Math.abs(x - riverX(y)) < 50) continue;
      parked.push({ x, y, z: q.z, a: Math.atan2(q.ty, q.tx) + (sg > 0 ? 0 : Math.PI), col: PAL[Math.floor(r() * PAL.length)] });
    } }
  }
  // árvores: calçadas (não nas esquinas), parques, margens do rio, serra e mata
  const nodeNear = (x, y) => G.nodes.some(n => Math.abs(n.x - x) < 40 && Math.abs(n.y - y) < 40 && Math.hypot(n.x - x, n.y - y) < n.r + 4);
  for (const e of G.edges) {
    if (e.elev || e.kind === 'expressa' || e.K.sw < 2.4 || e.kind === 'vila') continue;
    const d = districtOf(...e.pts[Math.floor(e.pts.length / 2)]); if (d === 'Distrito Industrial') continue;
    const every = e.kind === 'av' || e.kind === 'orla' ? 11 : 13;
    for (const sg of [1, -1]) for (let s = e.tA + 7; s < e.L - e.tB - 7; s += every) {
      if (r() < (d === 'Centro' && e.kind !== 'av' ? 0.55 : 0.2)) continue;
      const q = edgeAt(e, s), o = e.K.hw + e.K.sw * 0.55, x = q.x - q.ty * o * sg, y = q.y + q.tx * o * sg;
      if (nodeNear(x, y) || Math.abs(x - riverX(y)) < 22 || y > orlaY(x) + 8) continue;
      const i = Math.floor(x / OS), j = Math.floor(y / OS); if (O[j * OW + i] >= 2) continue;
      trees.push([x, y, 0.65 + r() * 0.35, e.kind === 'orla' ? 2 : 0]);
    }
  }
  const scatter = (f, dens, type) => {
    const [x0, y0, x1, y1] = f.box, n = Math.round(Math.abs(f.area) * dens);
    for (let k = 0; k < n; k++) {
      const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0);
      if (!inPoly(f.poly, x, y)) continue;
      const i = Math.floor(x / OS), j = Math.floor(y / OS); if (i < 0 || j < 0 || i >= OW || j >= OH || O[j * OW + i]) continue;
      if (f.kind === 'parque' && ((x - PARK.lake[0]) / PARK.lake[2]) ** 2 + ((y - PARK.lake[1]) / PARK.lake[3]) ** 2 < 1.25) continue;
      O[j * OW + i] = 2; trees.push([x, y, 0.7 + r() * 0.6, type(x, y)]);
    }
  };
  for (const f of F) {
    if (f.kind === 'parque') scatter(f, 0.0016, () => r() < 0.15 ? 1 : 0);
    else if (f.kind === 'rio') scatter(f, 0.0011, () => r() < 0.2 ? 2 : 0);
    else if (f.kind === 'serra') scatter(f, 0.0024, (x, y) => hillZ(x, y) > 25 && r() < 0.6 ? 1 : 0);
    else if (f.kind === 'mata') scatter(f, 0.0026, () => r() < 0.3 ? 1 : 0);
    else if (f.kind === 'urb' && (f.dist === 'Jardins' || f.dist === 'Jardins Leste' || f.dist === 'Zona Norte')) scatter(f, 0.0005, () => 0);
  }
  // mata fora do anel (o mapa termina num muro escondido nela)
  for (let k = 0; k < 9000; k++) {
    const x = r() * CW, y = r() * CH; if (y > orlaY(x) - 20) continue;
    const i = Math.floor(x / OS), j = Math.floor(y / OS); if (O[j * OW + i]) continue;
    if (!(x < 150 || y < 150 || x > 2645)) continue;
    O[j * OW + i] = 2; trees.push([x, y, 0.75 + r() * 0.6, r() < 0.35 ? 1 : 0]);
  }
  // lombadas (ruas residenciais) e faixa elevada (perto do parque e da escola dos Jardins)
  for (const e of G.edges) {
    const room = e.L - e.tA - e.tB;
    if (e.o.bumps && room > 80) { bumps.push({ e: e.id, s: e.tA + 26, len: 3.7, h: 0.085, type: 'lombada' }); if (room > 170) bumps.push({ e: e.id, s: e.L - e.tB - 26, len: 3.7, h: 0.085, type: 'lombada' }); }
    if ((e.name === 'Entrada do Parque' || e.name === 'Alameda 330') && room > 40) bumps.push({ e: e.id, s: e.tA + room / 2, len: 6, h: 0.1, type: 'elevada' });
  }
  // buracos: muitos na Vila Antiga, alguns nas ruas do distrito industrial
  for (const e of G.edges) {
    const dens = e.o.holes ? 0.03 : e.kind === 'ind' ? 0.008 : e.kind === 'rua' && r() < 0.15 ? 0.006 : 0;
    const n = Math.floor(Math.max(0, e.L - e.tA - e.tB) * dens + r());
    for (let k = 0; k < n; k++) {
      const s = e.tA + 4 + r() * Math.max(1, e.L - e.tA - e.tB - 8), q = edgeAt(e, s), o = (r() - 0.5) * 2 * (e.K.hw - 0.9);
      holes.push([q.x - q.ty * o, q.y + q.tx * o, 0.3 + r() * 0.5, 0.045 + r() * 0.06]);
    }
  }
  // bancos e lixeiras: calçadão da orla e o centro
  for (let x = 80; x < CW - 80; x += 22) { const y = orlaY(x) + KINDS.orla.hw + 4; if (Math.abs(x - riverX(y)) > 60) benches.push({ x, y, a: 0 }); }
  return { lamps, deckLamps, lights, stops, parked, trees, holes, bumps, benches, bus };
}

// ---------------------------------------------------------------- muros (com nível): [ax, ay, bx, by, z0, z1, faixa]; lado livre = esquerda de a→b em y para baixo
// Linha deslocada da ligação (lado +1 = direita de quem anda no sentido dos pontos), com a altura da via.
function offLine(e, side, off, s0, s1) {
  const out = [], add = s => { const q = edgeAt(e, s); out.push([q.x - q.ty * off * side, q.y + q.tx * off * side, q.z, s]); };
  add(s0); for (let i = 0; i < e.S.length; i++) if (e.S[i] > s0 + 0.5 && e.S[i] < s1 - 0.5) add(e.S[i]); add(s1);
  // trechos longos viram pedaços de até 6 m (o muro acompanha a altura)
  const o = [out[0]];
  for (let i = 1; i < out.length; i++) { const a = out[i - 1], b = out[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6); for (let k = 1; k <= n; k++) { const t = k / n; o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t]); } }
  return o;
}
function barriers(G, eh, W, rails) {
  // guard-rail / mureta de concreto de um lado da via, pedaço a pedaço conforme a altura:
  //  baixo (< 1,3 m): mureta fina dos dois lados (ninguém atravessa, nem de fora nem de dentro)
  //  alto: grade de dentro só para quem está em cima; parede de fora (aterro) só para quem está embaixo, até 4,2 m (depois passa por baixo)
  const other = (x, y, z, e) => {
    for (const { e: o, k } of eh.at(x, y)) {
      if (o === e || !o.elev) continue;
      const a = o.pts[k], b = o.pts[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l2, 0, 1);
      if (Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) < o.K.hw + 1.2 && Math.abs(o.z[k] + (o.z[k + 1] - o.z[k]) * t - z) < 2) return true;
    }
    return false;
  };
  const run = (e, side, off, s0, s1, keep, kind, mode) => {   // mode: 'thin' sempre fina; 'mid' canteiro (as duas faces só para quem está em cima)
    const L = offLine(e, side, off, s0, s1); let cur = null;
    for (let i = 0; i + 1 < L.length; i++) {
      const a = L[i], b = L[i + 1], zm = Math.min(a[2], b[2]), zM = Math.max(a[2], b[2]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      const ok = keep(zm, (a[3] + b[3]) / 2) && !other(mx, my, zm, e);
      if (!ok) { cur = null; continue; }
      // sentido: lado +1 (direita) com a frente para dentro = de b para a
      const [p, q] = side > 0 ? [b, a] : [a, b], [P, Q] = side > 0 ? [a, b] : [b, a];
      const nx = -(Q[1] - P[1]), ny = Q[0] - P[0], l = Math.hypot(nx, ny) || 1, ox = nx / l * 0.35, oy = ny / l * 0.35;   // para fora
      if (mode === 'mid' && zm >= 1.3) {
        W.push([p[0] - ox, p[1] - oy, q[0] - ox, q[1] - oy, zm - 0.3, zM + 1.1, 0.34], [P[0] + ox, P[1] + oy, Q[0] + ox, Q[1] + oy, zm - 0.3, zM + 1.1, 0.34]);
      } else if (zm < 1.3 || mode) {
        W.push([p[0] - ox, p[1] - oy, q[0] - ox, q[1] - oy, -4, zM + 1.1, 0.34]);   // face de dentro
        W.push([P[0] + ox, P[1] + oy, Q[0] + ox, Q[1] + oy, -4, zM + 1.1, 0.34]);   // face de fora
      } else {
        W.push([p[0] - ox, p[1] - oy, q[0] - ox, q[1] - oy, zm - 0.3, zM + 1.3, 0.9]);
        if (zm < 4.2) W.push([P[0] + ox, P[1] + oy, Q[0] + ox, Q[1] + oy, -4, zm - 0.5, 2.5]);
      }
      if (!cur) rails.push(cur = { kind, pts: [a.slice(0, 3)] });
      cur.pts.push(b.slice(0, 3));
    }
  };
  for (const e of G.edges) {
    const s0 = e.tA, s1 = e.L - e.tB; if (s1 - s0 < 2) continue;
    if (e.elev) {
      const off = e.K.hw + 0.35;
      for (const sg of [1, -1]) run(e, sg, off, s0, s1, () => true, 'mureta');
      if (e.kind === 'expressa') run(e, 1, 0, s0, s1, () => true, 'canteiro', 'mid');   // New Jersey no meio
    } else if (e.bridge) {
      const off = e.K.hw + e.K.sw + 0.35;
      for (const sg of [1, -1]) run(e, sg, off, s0, s1, z => z > 0.25, 'ponte');
    } else if (e.kind === 'serra') {   // guard-rail onde o morro cai do lado da estrada
      for (const sg of [1, -1]) run(e, sg, e.K.hw + 0.9, s0, s1, (z, s) => { const q = edgeAt(e, s), x = q.x - q.ty * (e.K.hw + 9) * sg, y = q.y + q.tx * (e.K.hw + 9) * sg; return q.z - hillZ(x, y) > 2.2; }, 'guard', 'thin');
    }
  }
}
function cityWalls(G, eh, bridgesY) {
  const W = [], rails = [], m = 24;
  W.push([m, m, CW - m, m, -99, 99, 6], [CW - m, m, CW - m, CH, -99, 99, 6], [m, CH, m, m, -99, 99, 6]);   // borda (escondida na mata)
  // paredão do mar (de leste para oeste: a frente é a terra) e a mureta do calçadão com descidas para a areia
  for (let x = CW; x > 0; x -= 8) W.push([x, coastY(x) + BEACH.wall, x - 8, coastY(x - 8) + BEACH.wall, -99, 99, 6]);
  for (let x = 40; x < CW - 40; x += 4) {
    const gap = ((x + 30) % 90) < 8 || Math.abs(x - riverX(coastY(x))) < RIVER.wall + 2; if (gap) continue;
    const a = [x, coastY(x) + BEACH.mur], b = [x + 4, coastY(x + 4) + BEACH.mur];
    W.push([b[0], b[1] - 0.3, a[0], a[1] - 0.3, -4, 0.85, 0.3], [a[0], a[1] + 0.3, b[0], b[1] + 0.3, -4, 0.85, 0.3]);   // face do calçadão (norte) e face da areia
  }
  // canal: grade dos dois lados, aberta só onde passa ponte
  for (const sg of [-1, 1]) {
    let cur = null;
    for (let y = 0; y < CH; y += 4) {
      const y1 = y + 4; if (y > coastY(riverX(y)) + BEACH.wall) break;
      if (bridgesY.some(b => y1 > b[0] - b[1] && y < b[0] + b[1])) { cur = null; continue; }
      const a = [riverX(y) + sg * (RIVER.wall + 0.2), y], b = [riverX(y1) + sg * (RIVER.wall + 0.2), y1];
      // frente para a terra: lado leste (sg 1) anda para baixo com a frente para +x? normal (-dy, dx) = (-4, 0) aponta para -x; então inverte
      if (sg > 0) W.push([b[0], b[1], a[0], a[1], -6, 1.1, 0.35], [a[0] - 0.5, a[1], b[0] - 0.5, b[1], -6, 1.1, 0.35]);
      else W.push([a[0], a[1], b[0], b[1], -6, 1.1, 0.35], [b[0] + 0.5, b[1], a[0] + 0.5, a[1], -6, 1.1, 0.35]);
      if (!cur) rails.push(cur = { kind: 'canal', pts: [[a[0], a[1], 0.15]] });
      cur.pts.push([b[0], b[1], 0.15]);
    }
  }
  // lago do parque: margem com a frente para fora
  const [lx, ly, lrx, lry] = PARK.lake;
  for (let k = 0; k < 72; k++) { const a0 = -k / 72 * Math.PI * 2, a1 = -(k + 1) / 72 * Math.PI * 2; W.push([lx + Math.cos(a0) * lrx, ly + Math.sin(a0) * lry, lx + Math.cos(a1) * lrx, ly + Math.sin(a1) * lry, -4, 1.2, 3]); }
  barriers(G, eh, W, rails);
  return { W, rails };
}

// ---------------------------------------------------------------- praia: calçadão, areia descendo, mar raso e o paredão
export const BEACH = { mur: -20, wall: 12, sea: -0.85 };
const beachZ = d => d < BEACH.mur ? CURB : Math.max(-1.6, CURB - 1.25 * Math.pow((d - BEACH.mur) / 30, 0.9));

// ---------------------------------------------------------------- montagem
const SURF_DIST = { 'Centro': 2, 'Bairro Sul': 2, 'Bairro do Mar': 2, 'Vila Antiga': 2, 'Distrito Industrial': 2 };
function buildBase(opts = {}) {
  const t0 = performance.now(), r = rng(777);
  const roads = layout(); prepElev(roads);
  const G = graph(roads); profiles(G); nodeGeo(G);
  const F = faces(G), outer = classify(G, F);
  // índice dos trechos das vias (cada célula sabe quem passa perto)
  const eh = new Hash(16);
  for (const e of G.edges) for (let k = 0; k + 1 < e.pts.length; k++) {
    const a = e.pts[k], b = e.pts[k + 1], m = e.K.hw + e.K.sw + 2;
    eh.add({ e, k }, Math.min(a[0], b[0]) - m, Math.min(a[1], b[1]) - m, Math.max(a[0], b[0]) + m, Math.max(a[1], b[1]) + m);
  }
  const nh = new Hash(20); for (const n of G.nodes) if (n.poly) nh.add(n, n.x - n.r, n.y - n.r, n.x + n.r, n.y + n.r);
  const { T: TR, Fi } = rasters(G, F, eh);
  const O = occupancy(G), { B, walls: muros, yard } = lots(F, O, r);
  signals(G);
  const P = props(G, F, O, r, eh); for (const t of yard) P.trees.push(t);
  for (const e of G.edges) e.feat = [];
  for (const b of P.bumps) G.edges[b.e].feat.push(b);
  const hh = new Hash(8); for (const h of P.holes) hh.add(h, h[0] - h[2], h[1] - h[2], h[0] + h[2], h[1] + h[2]);
  // pontes: onde cruzam o canal (para abrir a grade)
  const bridgesY = [];
  for (const e of G.edges) if (e.bridge) { let bu = 1e9, by = 0; for (const p of e.pts) { const u = Math.abs(p[0] - riverX(p[1])); if (u < bu) { bu = u; by = p[1]; } } bridgesY.push([by, e.K.hw + e.K.sw + 0.4]); }

  // ------------------------------------------------ chão: a altura no ponto, no nível de quem pergunta (zr: altura do carro + folga)
  let PS = 1, PE = null;   // piso e via do último ponto
  const seg = (e, k, x, y) => {
    const a = e.pts[k], b = e.pts[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l2, 0, 1);
    return [Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t), t];
  };
  const roadZ = (e, k, t, x, y, d) => {
    let z = e.z[k] + (e.z[k + 1] - e.z[k]) * t;
    const s = e.S[k] + (e.S[k + 1] - e.S[k]) * t;
    for (const f of e.feat) { const u = Math.abs(s - f.s); if (u < f.len / 2 + 1.5) z += f.type === 'lombada' ? (u < f.len / 2 ? f.h * Math.cos(Math.PI * u / f.len) ** 2 : 0) : f.h * sstep(f.len / 2 + 1.5, f.len / 2, u); }
    if (e.K.med && d < e.K.med / 2 && s > e.tA + 2 && s < e.L - e.tB - 2) { z += CURB; PS = 0; return z; }   // canteiro central
    if (e.K.surf === 5) z += 0.011 * Math.sin(x * 6.9 + Math.sin(y * 2.1)) * Math.sin(y * 7.3 + Math.sin(x * 1.7));   // paralelepípedo
    if (e.kind === 'expressa' && z > 1 && s % 32 < 0.35) z -= 0.008;   // junta de dilatação
    for (const h of hh.at(x, y)) { const q = Math.hypot(x - h[0], y - h[1]); if (q < h[2]) z -= h[3] * sstep(h[2], h[2] * 0.55, q); }
    PS = e.K.surf || 1; return z;
  };
  const probe = (x, y, zr = 0.6) => {
    let be = null, bk = 0, bt = 0, bd = 1e9, bo = 1e9, de = null, dk = 0, dt = 0, dd = 0, dz = -1e9;
    for (const { e, k } of eh.at(x, y)) {
      const [d, t] = seg(e, k, x, y);
      if (e.elev) {
        if (d < e.K.hw + 0.6) { const z = e.z[k] + (e.z[k + 1] - e.z[k]) * t; if (zr > z - 1.2 && (e === de ? d < dd : z > dz)) { dz = z; de = e; dk = k; dt = t; dd = d; } }
      } else if (d - e.K.hw < bo) { bo = d - e.K.hw; bd = d; be = e; bk = k; bt = t; }
    }
    let zg, se = null;
    if (be && bo < 0) { zg = roadZ(be, bk, bt, x, y, bd); se = be; }
    else {
      let nd = null; for (const n of nh.at(x, y)) if (Math.abs(n.x - x) < n.r && Math.abs(n.y - y) < n.r && inPoly(n.poly, x, y)) { nd = n; break; }
      if (nd) { zg = nd.z; PS = nd.ends.length && nd.ends.every(p => p.e.K.surf === 5) ? 5 : 1; se = nd.ends[0] && nd.ends[0].e; }
      else if (be && bo < be.K.sw && be.K.curb !== false) { zg = be.z[bk] + (be.z[bk + 1] - be.z[bk]) * bt + CURB; PS = 2; se = be; }
      else {
        const u = Math.abs(x - riverX(y)), dc = y - coastY(x);
        if (u < RIVER.wall && dc < BEACH.wall + 4) { zg = RIVER.bed; PS = 3; }
        else if (y > orlaY(x) + KINDS.orla.hw + KINDS.orla.sw) { zg = beachZ(dc); PS = dc < BEACH.mur ? 2 : zg < BEACH.sea ? 3 : 4; }
        else {
          const i = clamp(Math.round(x / TS), 0, TW - 1), j = clamp(Math.round(y / TS), 0, TH - 1), fi = Fi[j * TW + i], f = fi >= 0 ? F[fi] : outer;
          zg = bil(TR, x, y) + (f.curb || 0);
          PS = f.kind === 'patio' ? 1 : f.kind === 'urb' ? (SURF_DIST[f.dist] ?? 0) : 0;
        }
      }
    }
    if (de && dz >= zg - 0.3) { PE = de; const z = roadZ(de, dk, dt, x, y, dd); PS = de.K.surf || 2; return z; }
    PE = se; return zg;
  };

  // ------------------------------------------------ obstáculos (caixas e círculos com faixa de altura) num índice espacial
  const obs = [], oh = new Hash(12);
  const box = (x, y, hx, hy, a, z0, z1, kind) => { const o = { x, y, hx, hy, c: Math.cos(a), s: Math.sin(a), a, z0, z1, kind }; obs.push(o); const e = Math.abs(o.c) * hx + Math.abs(o.s) * hy, f = Math.abs(o.s) * hx + Math.abs(o.c) * hy; oh.add(o, x - e, y - f, x + e, y + f); return o; };
  const circ = (x, y, rr, z0, z1, kind) => { const o = { x, y, r: rr, z0, z1, kind }; obs.push(o); oh.add(o, x - rr, y - rr, x + rr, y + rr); return o; };
  for (const b of B) box(b.x, b.y, b.w / 2, b.d / 2, b.a, -1, b.h, 'predio');
  for (const w of muros) {   // muro com portão: dois pedaços
    const L = Math.hypot(w.x1 - w.x0, w.y1 - w.y0), ux = (w.x1 - w.x0) / L, uy = (w.y1 - w.y0) / L, g0 = L * w.gate - 1.7, g1 = L * w.gate + 1.7, a = Math.atan2(uy, ux);
    for (const [p, q] of [[0, g0], [g1, L]]) if (q - p > 0.3) box(w.x0 + ux * (p + q) / 2, w.y0 + uy * (p + q) / 2, (q - p) / 2, 0.12, a, -1, 1.8, 'muro');
  }
  const underDeck = (x, y) => eh.at(x, y).some(({ e, k }) => e.elev && e.z[k] > 3 && seg(e, k, x, y)[0] < e.K.hw + 2);
  P.lamps = P.lamps.filter(l => !underDeck(l.x, l.y));
  // o que quebra numa batida: src (o objeto que o desenho usa), brk (velocidade de batida que quebra, m/s), m (massa, kg)
  const brk = (o, src, v, m) => Object.assign(o, { src, brk: v, m });
  for (const l of P.lamps) brk(circ(l.x, l.y, 0.16, l.z - 1, l.z + 6, 'poste'), l, 8, 260);
  for (const l of P.lights) brk(circ(l.x, l.y, 0.14, l.z - 1, l.z + 5.5, 'semaforo'), l, 10, 320);
  for (const l of P.stops) brk(circ(l.x, l.y, 0.06, l.z - 1, l.z + 2.5, 'placa'), l, 1.5, 18);
  for (const t of P.trees) { const s = t[2]; brk(circ(t[0], t[1], (t[3] === 2 ? 0.25 : 0.32) * s + 0.04, -4, 8, 'arvore'), t, t[3] === 2 ? 8 + 6 * s : 3 + 15 * s * s, (t[3] === 2 ? 220 : 420) * s * s * s); }   // (árvore grande só cai muito rápido)
  // (estacionados: são do trânsito; ver transito.js)
  for (const b of P.benches) brk(box(b.x, b.y, 0.9, 0.23, b.a, -1, 1, 'banco'), b, 3, 70);
  circ(1000, 1420, 11, -1, 3, 'chafariz');
  // pilares do viaduto (no canteiro central quando passa em cima de avenida; nunca no meio da rua de baixo)
  const pillars = [];
  for (const e of G.edges) if (e.elev) {
    const every = e.kind === 'expressa' ? 30 : 24;
    for (let s = e.tA + every / 2; s < e.L - e.tB; s += every) {
      const q = edgeAt(e, s); if (q.z < 4.2 || Math.abs(q.x - riverX(q.y)) < RIVER.wall + 2) continue;
      let rr = e.kind === 'expressa' ? 0.95 : 0.6, ok = true;
      for (const { e: o, k } of eh.at(q.x, q.y)) {
        if (o.elev) continue; const [d] = seg(o, k, q.x, q.y);
        if (d < o.K.hw + o.K.sw + rr) { if (o.K.med >= 1.2 && d < 0.25) rr = Math.min(rr, o.K.med / 2 - 0.1); else { ok = false; break; } }
      }
      if (ok && !G.nodes.some(n => Math.hypot(n.x - q.x, n.y - q.y) < n.r + 3)) { pillars.push({ x: q.x, y: q.y, r: rr, z: q.z, a: Math.atan2(q.ty, q.tx), e: e.id }); circ(q.x, q.y, rr, -4, q.z - 1, 'pilar'); }
    }
  }
  const near = (x, y) => oh.around(x, y, 6);
  const { W, rails } = cityWalls(G, eh, bridgesY);
  const wh = new Hash(16); for (const w of W) { const m = (w[6] || 6) + 1; wh.add(w, Math.min(w[0], w[2]) - m, Math.min(w[1], w[3]) - m, Math.max(w[0], w[2]) + m, Math.max(w[1], w[3]) + m); }
  const wallsFor = c => wh.around(c.x, c.y, 4);

  // ------------------------------------------------ voltar para a rua (preso): ponto mais perto numa via do mesmo nível, na faixa da mão certa
  const resetAt = (x, y, h, z = 0) => {
    let best = null, bd = 1e18;
    for (const R of [30, 120, 600]) {
      for (const { e, k } of eh.around(x, y, R)) {
        if (Math.abs(e.z[k] - z) > 3 && R < 600) continue;
        const [d, t] = seg(e, k, x, y), s = e.S[k] + (e.S[k + 1] - e.S[k]) * t;
        if (d < bd && e.L - e.tA - e.tB > 12) { bd = d; best = { e, s }; }
      }
      if (best) break;
    }
    if (!best) return [T.spawn[0][0], T.spawn[0][1], T.spawn[0][2], T.spawn[0][3]];
    const e = best.e, s = clamp(best.s, e.tA + 5, e.L - e.tB - 5), q = edgeAt(e, s);
    let a = Math.atan2(q.ty, q.tx), dd = a - h; while (dd > Math.PI) dd -= 2 * Math.PI; while (dd < -Math.PI) dd += 2 * Math.PI;
    const back = !e.o.oneway && Math.abs(dd) > Math.PI / 2; if (back) a += Math.PI;
    const off = e.K.lanes[1] ? (e.K.med || 0) / 2 + e.K.lw / 2 : 0, sg = back ? -1 : 1, px = q.x - q.ty * off * sg, py = q.y + q.tx * off * sg;
    return [px, py, a, probe(px, py, q.z + 0.6)];
  };
  // ------------------------------------------------ nome do lugar (painel)
  const district = (x, y, z = 0) => { probe(x, y, z + 0.6); const d = districtOf(x, y); return PE && PE.name && PE.name !== d ? d + ' · ' + PE.name : d; };

  // ------------------------------------------------ volta do carro do menu: anel e orla, na faixa da esquerda
  const ring = roads.find(o => o.kind === 'anel'), orla = roads.find(o => o.kind === 'orla');
  const x0 = ring.pts[0][0], x1 = ring.pts[ring.pts.length - 1][0];
  const loop = [...ring.pts, ...orla.pts.filter(p => p[0] < x1 - 6 && p[0] > x0 + 6).reverse()];
  const demo = frame(offset(resample(loop, 4, true), (KINDS.anel.med) / 2 + KINDS.anel.lw / 2), true);

  const zs = (x, y) => probe(x, y, 0.6);
  const T = {
    id: 'cidade', name: 'Cidade', desc: 'Cidade de verdade: centro com viaduto e trevo, avenidas com semáforo, bairros residenciais com lombada, vila de paralelepípedo, rio com pontes, serra, orla e praia.',
    city: true, v4: true, theme: opts.theme || 'cdia', laps: 0, halfW: 8, wallD: 9, offGrip: GRIP[0],
    bounds: { minX: 0, minY: 0, maxX: CW, maxY: CH }, walls: W, rails, cones: [],
    spawn: [[1006, 1200, -Math.PI / 2, zs(1006, 1200)], [1002.6, 1210, -Math.PI / 2, zs(1002.6, 1210)]],
    graph: G, faces: F, buildings: B, muros, props: P, pillars, obstacles: obs, lanes: [],
    terrain: { T: TR, TW, TH, TS }, faceAt: Fi, park: PARK, river: RIVER, beach: BEACH, roads,
    near, wallsFor, resetAt, district,
    ground: (x, y, zr) => probe(x, y, zr),
    surfAt: (x, y, z = 0) => { probe(x, y, z + 0.6); return PS; },
    edgeAt, lightOf, hillZ, districtOf, coastY, orlaY, riverX,
    X: demo.X, Y: demo.Y, TX: demo.TX, TY: demo.TY, S: demo.S, K: demo.K, N: demo.N, L: demo.L,
    demo0: [demo.X[0], demo.Y[0], Math.atan2(demo.TY[0], demo.TX[0]), zs(demo.X[0], demo.Y[0])],
    ms: 0,
  };
  T.ms = performance.now() - t0;
  return T;
}
// a cidade é sempre a mesma (sorteio fixo): monta uma vez e reaproveita; cada partida ganha o horário e um trânsito novo
let BASE = null;
export function buildCity(opts = {}) {
  const t0 = performance.now(); if (!BASE) BASE = buildBase();
  const T = Object.assign({}, BASE, { theme: opts.theme || 'cdia', clock: 0 });
  for (const n of T.graph.nodes) { n.res = null; n.prio = null; }
  const tr = T.traffic = makeTraffic(T, { lightOf, count: opts.traffic === false ? 0 : typeof opts.traffic === 'number' ? opts.traffic : 260, avoid: T.spawn });
  T.lanes = [{ cars: tr.cars }]; T.step = (_, dt, P) => tr.step(dt, P);
  T.ms = performance.now() - t0;
  return T;
}
// linha deslocada para a direita (off > 0) de quem anda no sentido dos pontos
function offset(P, off) {
  const n = P.length;
  return P.map((p, i) => { const a = P[(i + 1) % n], b = P[(i - 1 + n) % n], l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [p[0] - (a[1] - b[1]) / l * off, p[1] + (a[0] - b[0]) / l * off]; });
}
// tangentes, comprimento e curvatura (carro do menu)
function frame(P, closed) {
  const N = P.length, X = new Float64Array(N), Y = new Float64Array(N), TX = new Float64Array(N), TY = new Float64Array(N), S = new Float64Array(N), K = new Float64Array(N);
  P.forEach(([x, y], i) => { X[i] = x; Y[i] = y; });
  for (let i = 0; i < N; i++) {
    const a = closed ? (i + 1) % N : Math.min(N - 1, i + 1), b = closed ? (i - 1 + N) % N : Math.max(0, i - 1), l = Math.hypot(X[a] - X[b], Y[a] - Y[b]) || 1;
    TX[i] = (X[a] - X[b]) / l; TY[i] = (Y[a] - Y[b]) / l;
    if (i) S[i] = S[i - 1] + Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]);
  }
  for (let i = 0; i < N; i++) { const a = (i + 3) % N, b = (i - 3 + N) % N; let d = Math.atan2(TY[a], TX[a]) - Math.atan2(TY[b], TX[b]); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; K[i] = d / 12; }
  const L = S[N - 1] + (closed ? Math.hypot(X[0] - X[N - 1], Y[0] - Y[N - 1]) : 0);
  return { X, Y, TX, TY, S, K, N, L, closed };
}
// para os testes (mapa 2D e números)
export const debugBuild = () => { const T = buildCity(); return { T, G: T.graph, F: T.faces, ms: T.ms }; };
export const __hill = hillZ;

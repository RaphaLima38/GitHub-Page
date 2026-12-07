// Cidade: mapa grande e aberto para rodar à vontade. Centro em grade com avenidas, Parque Central com lago,
// rotatória com chafariz, estacionamento, pátio industrial para drift, anel viário em volta, orla com o mar ao sul
// e uma estrada de serra cheia de curvas no nordeste. Tem trânsito (carros que seguem a faixa e param para você),
// carros estacionados, árvores e prédios sólidos.
// Tudo nasce de uma semente fixa: a mesma cidade em qualquer aparelho (também no online).
// Unidades em metros; x para a direita, y para baixo (como as outras pistas).

const rng = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const CW = 1800, CH = 1400, CS = 2;                 // tamanho do mapa e da célula do mapa de piso
const GW = CW / CS, GH = CH / CS;
// pisos: 0 grama, 1 asfalto, 2 calçada/concreto, 3 água, 4 areia
export const GRIP = [0.62, 1, 0.96, 0.3, 0.55];
export const coastY = x => 1185 + 12 * Math.sin(x / 97) + 5 * Math.sin(x / 41 + 1);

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
  else if (Math.hypot(L[0] - e[0], L[1] - e[1]) > step * 0.3) out.push(e.slice());
  return out;
}
const segD = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1, t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
};
// tangentes, comprimento acumulado e curvatura de uma linha (para o carro do menu, o trânsito e as faixas)
function frame(P, closed) {
  const N = P.length, X = new Float64Array(N), Y = new Float64Array(N), TX = new Float64Array(N), TY = new Float64Array(N), S = new Float64Array(N), K = new Float64Array(N);
  P.forEach(([x, y], i) => { X[i] = x; Y[i] = y; });
  for (let i = 0; i < N; i++) {
    const a = closed ? (i + 1) % N : Math.min(N - 1, i + 1), b = closed ? (i - 1 + N) % N : Math.max(0, i - 1), l = Math.hypot(X[a] - X[b], Y[a] - Y[b]) || 1;
    TX[i] = (X[a] - X[b]) / l; TY[i] = (Y[a] - Y[b]) / l;
    if (i) S[i] = S[i - 1] + Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]);
  }
  for (let i = 0; i < N; i++) {
    const a = (i + 3) % N, b = (i - 3 + N) % N;
    let d = Math.atan2(TY[a], TX[a]) - Math.atan2(TY[b], TX[b]); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    K[i] = d / 12;
  }
  const L = S[N - 1] + (closed ? Math.hypot(X[0] - X[N - 1], Y[0] - Y[N - 1]) : 0);
  return { X, Y, TX, TY, S, K, N, L, closed };
}
// faixa deslocada para a direita (off > 0) de quem anda no sentido dos pontos
function offsetLine(P, off, closed) {
  const f = frame(P, closed), out = [];
  for (let i = 0; i < f.N; i++) out.push([f.X[i] - f.TY[i] * off, f.Y[i] + f.TX[i] * off]);
  return out;
}

// ---------------------------------------------------------------- mapas em grade (piso e ocupação)
const G = () => new Uint8Array(GW * GH);
function cells(x0, y0, x1, y1, fn) {
  const a = Math.max(0, Math.floor(x0 / CS)), b = Math.min(GW - 1, Math.floor(x1 / CS)), c = Math.max(0, Math.floor(y0 / CS)), d = Math.min(GH - 1, Math.floor(y1 / CS));
  for (let gy = c; gy <= d; gy++) for (let gx = a; gx <= b; gx++) fn(gy * GW + gx, (gx + 0.5) * CS, (gy + 0.5) * CS);
}
const stampSeg = (M, ax, ay, bx, by, r, v, keep) => cells(Math.min(ax, bx) - r, Math.min(ay, by) - r, Math.max(ax, bx) + r, Math.max(ay, by) + r, (i, x, y) => { if ((!keep || !M[i]) && segD(x, y, ax, ay, bx, by) <= r) M[i] = v; });
const stampLine = (M, P, r, v, closed, keep) => { for (let i = 0; i < P.length - (closed ? 0 : 1); i++) { const a = P[i], b = P[(i + 1) % P.length]; stampSeg(M, a[0], a[1], b[0], b[1], r, v, keep); } };
const stampRect = (M, x0, y0, x1, y1, v, keep) => cells(x0, y0, x1, y1, i => { if (!keep || !M[i]) M[i] = v; });
const stampDisc = (M, cx, cy, r, v) => cells(cx - r, cy - r, cx + r, cy + r, (i, x, y) => { if (Math.hypot(x - cx, y - cy) <= r) M[i] = v; });
const free = (M, x0, y0, x1, y1, bad) => { let ok = true; cells(x0, y0, x1, y1, i => { if (bad(M[i])) ok = false; }); return ok; };
function inPoly(P, x, y) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
  return c;
}

// ---------------------------------------------------------------- traçado
export const GX = [360, 480, 600, 720, 840, 960, 1080, 1200], GY = [300, 400, 500, 600, 700, 800, 900];
const hwX = x => x === 720 ? 10 : 6, hwY = y => y === 600 ? 10 : 6;
const RING = [[300, 140], [520, 110], [760, 160], [990, 115], [1210, 150], [1400, 130], [1530, 250], [1490, 430], [1550, 610], [1480, 800], [1520, 970],
  [1400, 1090], [1160, 1115], [930, 1085], [700, 1125], [470, 1095], [260, 1115], [140, 1000], [185, 800], [120, 610], [195, 430], [135, 260]];
const SERRA = [[1400, 60], [1500, 38], [1600, 55], [1700, 45], [1758, 105], [1690, 155], [1600, 140], [1555, 195], [1610, 245], [1700, 230], [1762, 290],
  [1722, 362], [1640, 350], [1598, 405], [1645, 462], [1742, 470], [1765, 560], [1690, 625]];
const PARK_C = [598, 498], LAKE_R = 30;
export const ROUNDABOUTS = [{ x: 960, y: 700, r: 24, island: 9 }];
const LOTS = [{ x0: 1086, y0: 306, x1: 1194, y1: 394, kind: 'estac', name: 'Estacionamento' }, { x0: 212, y0: 608, x1: 340, y1: 762, kind: 'patio', name: 'Pátio industrial' }];
const CARPAL = [0xd8dadc, 0x1d1f22, 0x8d939a, 0x9c1b1b, 0x1f3f7a, 0xe8e2d0, 0x2d5d3a, 0xc98a2a, 0x5a6470, 0xf0f0ee];

export function buildCity(opts = {}) {
  const r = rng(20240), roads = [];
  const add = (pts, hw, kind, closed = false, extra = {}) => { const o = { pts, hw, kind, closed, id: roads.length, ...extra }; roads.push(o); return o; };
  // grade do centro (uma rua por trecho entre cruzamentos; o parque ocupa quatro quadras)
  const cut = (ax, ay, bx, by) => (ax === 600 && bx === 600 && ay >= 400 && by <= 600) || (ay === 500 && by === 500 && ax >= 480 && bx <= 720);
  for (const y of GY) for (let i = 0; i < GX.length - 1; i++) if (!cut(GX[i], y, GX[i + 1], y)) add([[GX[i], y], [GX[i + 1], y]], hwY(y), y === 600 ? 'av' : 'rua', false, { grid: true });
  for (const x of GX) for (let j = 0; j < GY.length - 1; j++) if (!cut(x, GY[j], x, GY[j + 1])) add([[x, GY[j]], [x, GY[j + 1]]], hwX(x), x === 720 ? 'av' : 'rua', false, { grid: true });
  // anel viário
  const ringPts = spline(RING, 2, true), ring = add(ringPts, 8, 'anel', true);
  const ringNear = (x, y) => { let b = 1e9, bi = 0; ringPts.forEach((p, i) => { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < b) { b = d; bi = i; } }); return bi; };
  // ligações da grade com o anel (avenidas retas)
  for (const [x, y, dx, dy, hw] of [[360, 400, -1, 0, 7], [360, 600, -1, 0, 10], [360, 800, -1, 0, 7], [1200, 400, 1, 0, 7], [1200, 600, 1, 0, 10], [1200, 800, 1, 0, 7],
    [480, 300, 0, -1, 7], [720, 300, 0, -1, 10], [1080, 300, 0, -1, 7], [360, 900, 0, 1, 7], [720, 900, 0, 1, 10], [1080, 900, 0, 1, 7]]) {
    let best = 1e9;
    for (let i = 0; i < ringPts.length; i++) {   // primeiro cruzamento do raio com o anel
      const a = ringPts[i], b = ringPts[(i + 1) % ringPts.length], ex = b[0] - a[0], ey = b[1] - a[1], den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((a[0] - x) * ey - (a[1] - y) * ex) / den, u = ((a[0] - x) * dy - (a[1] - y) * dx) / den;
      if (t > 0 && u >= 0 && u <= 1) best = Math.min(best, t);
    }
    add([[x, y], [x + dx * (best + 4), y + dy * (best + 4)]], hw, hw === 10 ? 'av' : 'via');
  }
  // serra: sai do anel ao norte, sobe pelos morros com grampos e volta ao anel no leste
  const s0 = ringPts[ringNear(1335, 130)], s1 = ringPts[ringNear(1560, 650)];
  const serra = add(spline([s0, [s0[0] + 25, s0[1] - 40], ...SERRA, [s1[0] + 45, s1[1] + 8], s1], 2, false), 6, 'serra');
  // Parque Central: alameda em volta do lago, com três entradas
  const pp = []; for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2, w = 1 + 0.1 * Math.sin(a * 3 + 1); pp.push([PARK_C[0] + Math.cos(a) * 86 * w, PARK_C[1] + Math.sin(a) * 64 * w]); }
  const path = spline(pp, 2, true); add(path, 3.5, 'trilha', true);
  const pathNear = (x, y) => path.reduce((b, p) => (Math.hypot(p[0] - x, p[1] - y) < Math.hypot(b[0] - x, b[1] - y) ? p : b));
  for (const [ex, ey, tx, ty] of [[482, 498, 515, 498], [714, 498, 680, 498], [598, 594, 598, 560]]) add([[ex, ey], pathNear(tx, ty)], 3.5, 'trilha');

  // ------------------------------------------------ piso e ocupação
  const surf = G(), occ = G();     // occ: 0 livre, 1 ocupado, 2 perto de via (árvore pode, casa não)
  const blocks = [];
  for (let i = 0; i < 7; i++) for (let j = 0; j < 6; j++) {
    if (i >= 1 && i <= 2 && j >= 1 && j <= 2) { if (i === 1 && j === 1) blocks.push({ x0: 486, y0: 406, x1: 710, y1: 590, kind: 'parque', rad: [6, 6, 6, 6] }); continue; }
    if (i === 6 && j === 0) continue;
    const x0 = GX[i] + hwX(GX[i]), x1 = GX[i + 1] - hwX(GX[i + 1]), y0 = GY[j] + hwY(GY[j]), y1 = GY[j + 1] - hwY(GY[j + 1]);
    const rad = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([cx, cy]) => ROUNDABOUTS.some(o => Math.hypot(cx - o.x, cy - o.y) < 20) ? 38 : 5);
    blocks.push({ x0, y0, x1, y1, kind: 'quadra', rad });
  }
  for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {   // mar e calçadão da orla
    const x = (gx + 0.5) * CS, y = (gy + 0.5) * CS, cy = coastY(x), i = gy * GW + gx;
    if (y > cy) { surf[i] = 3; occ[i] = 1; } else if (y > cy - 14) { surf[i] = 2; occ[i] = 1; } else if (y > cy - 22) occ[i] = 2;
  }
  for (const b of blocks) {
    if (b.kind === 'parque') { stampRect(surf, b.x0, b.y0, b.x1, b.y1, 2); stampRect(surf, b.x0 + 4, b.y0 + 4, b.x1 - 4, b.y1 - 4, 0); stampRect(occ, b.x0, b.y0, b.x1, b.y1, 1); stampRect(occ, b.x0 + 4, b.y0 + 4, b.x1 - 4, b.y1 - 4, 2); }
    else { stampRect(surf, b.x0, b.y0, b.x1, b.y1, 2); stampRect(occ, b.x0, b.y0, b.x1, b.y1, 1); }
  }
  stampRect(occ, 346, 286, 1214, 914, 2, true);          // o centro todo: sem casas
  for (const l of LOTS) { stampRect(surf, l.x0, l.y0, l.x1, l.y1, 1); stampRect(occ, l.x0 - 4, l.y0 - 4, l.x1 + 4, l.y1 + 4, 1); }
  for (const o of roads) { stampLine(occ, o.pts, o.hw + 9, 2, o.closed, true); }
  for (const o of roads) { stampLine(surf, o.pts, o.hw, 1, o.closed); stampLine(occ, o.pts, o.hw + 3, 1, o.closed); }
  for (const o of ROUNDABOUTS) { stampDisc(surf, o.x, o.y, o.r, 1); stampDisc(surf, o.x, o.y, o.island, 0); stampDisc(occ, o.x, o.y, o.r + 2, 1); }
  stampDisc(surf, PARK_C[0], PARK_C[1], LAKE_R, 3); stampDisc(occ, PARK_C[0], PARK_C[1], LAKE_R + 3, 1);

  // ------------------------------------------------ obstáculos sólidos: prédios, casas, galpões, árvores, carros parados
  const boxes = [], circles = [], buildings = [], houses = [], trees = [], parked = [], planters = [];
  const box = (x, y, hx, hy, a = 0, kind = 'b') => { const o = { x, y, hx, hy, c: Math.cos(a), s: Math.sin(a), a, kind }; boxes.push(o); return o; };
  const center = [780, 600];
  for (const b of blocks) {
    if (b.kind !== 'quadra') continue;
    const ix0 = b.x0 + 4, ix1 = b.x1 - 4, iy0 = b.y0 + 4, iy1 = b.y1 - 4, W = ix1 - ix0;
    const w1 = W * (0.28 + 0.12 * r()), w2 = W * (0.26 + 0.12 * r()), xs = [ix0, ix0 + w1, ix0 + w1 + w2, ix1], ym = (iy0 + iy1) / 2 + (r() - 0.5) * 10, ys = [iy0, ym, iy1];
    for (let a = 0; a < 3; a++) for (let c = 0; c < 2; c++) {
      const x0 = xs[a], x1 = xs[a + 1], y0 = ys[c], y1 = ys[c + 1], cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const nearRb = ROUNDABOUTS.some(o => Math.hypot(clamp(o.x, x0, x1) - o.x, clamp(o.y, y0, y1) - o.y) < o.r + 7);
      if (nearRb || r() < 0.08) {    // pracinha com árvores
        for (let k = 0; k < 4; k++) { const tx = x0 + 4 + r() * (x1 - x0 - 8), ty = y0 + 4 + r() * (y1 - y0 - 8); if (!ROUNDABOUTS.some(o => Math.hypot(tx - o.x, ty - o.y) < o.r + 8)) trees.push([tx, ty, 0.8 + r() * 0.5]); }
        continue;
      }
      const dn = Math.hypot(cx - center[0], cy - center[1]) / 520, hMax = 9 + 23 * Math.max(0, 1 - dn);
      const h = Math.round(4 + hMax * (0.45 + 0.55 * r())), col = r();
      buildings.push({ x0, y0, x1, y1, h, col });
      box(cx, cy, (x1 - x0) / 2, (y1 - y0) / 2, 0, 'b');
    }
  }
  // árvores das avenidas (no canteiro da calçada)
  for (const o of roads) if (o.grid && o.kind === 'av') {
    const [a, b] = o.pts, L = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / L, ty = (b[1] - a[1]) / L;
    for (let s = 16; s < L - 16; s += 18) for (const sg of [-1, 1]) planters.push([a[0] + tx * s - ty * sg * (o.hw + 2), a[1] + ty * s + tx * sg * (o.hw + 2), 0.75 + r() * 0.3]);
  }
  // carros estacionados junto ao meio-fio das ruas internas
  const perim = (o) => { const [a, b] = o.pts; return (a[0] === b[0] && (a[0] === 360 || a[0] === 1200)) || (a[1] === b[1] && (a[1] === 300 || a[1] === 900)); };
  for (const o of roads) if (o.grid && o.kind === 'rua' && !perim(o)) {
    const [a, b] = o.pts; if (ROUNDABOUTS.some(q => [a, b].some(p => Math.hypot(p[0] - q.x, p[1] - q.y) < 1))) continue;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / L, ty = (b[1] - a[1]) / L, ang = Math.atan2(ty, tx);
    for (const sg of [-1, 1]) { if (r() < 0.35) continue; for (let s = 16; s < L - 16; s += 6.4) if (r() < 0.38) {
      const x = a[0] + tx * s - ty * sg * 5, y = a[1] + ty * s + tx * sg * 5;
      parked.push({ x, y, a: ang + (r() < 0.5 ? Math.PI : 0), col: CARPAL[Math.floor(r() * CARPAL.length)] }); box(x, y, 2.15, 0.92, ang, 'car');
    } }
  }
  // casas, galpões e mata fora do centro
  const ringPoly = ringPts;
  for (let k = 0; k < 9000 && houses.length < 300; k++) {
    const x = 60 + r() * (CW - 120), y = 60 + r() * (CH - 120); if (!inPoly(ringPoly, x, y)) continue;
    const ind = x < 360 && y > 460 && y < 960, w = ind ? 26 + r() * 20 : 10 + r() * 6, d = ind ? 16 + r() * 10 : 8 + r() * 5, a = (r() < 0.5 ? 0 : Math.PI / 2) + (ind ? 0 : (r() - 0.5) * 0.5);
    const ex = (Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * d) / 2 + 3, ey = (Math.abs(Math.sin(a)) * w + Math.abs(Math.cos(a)) * d) / 2 + 3;
    if (!free(occ, x - ex, y - ey, x + ex, y + ey, v => v !== 0)) continue;
    stampRect(occ, x - ex - 2, y - ey - 2, x + ex + 2, y + ey + 2, 1);
    houses.push({ x, y, w, d, a, h: ind ? 7 + r() * 4 : 3.4 + r() * 2.4, ind, col: r(), roof: r() });
    box(x, y, w / 2, d / 2, a, ind ? 'galpao' : 'casa');
  }
  // árvores: parque, bairros e a mata fora do anel
  for (let k = 0; k < 30000 && trees.length < 1150; k++) {
    const x = 20 + r() * (CW - 40), y = 20 + r() * (CH - 40), inRing = inPoly(ringPoly, x, y), inPark = x > 490 && x < 706 && y > 410 && y < 586;
    if (!inRing && r() < 0.25) continue;
    if (inRing && !inPark && r() < 0.55) continue;
    if (!free(occ, x - 1.6, y - 1.6, x + 1.6, y + 1.6, v => v === 1)) continue;
    stampRect(occ, x - 2.5, y - 2.5, x + 2.5, y + 2.5, 1);
    trees.push([x, y, 0.75 + r() * 0.7]);
  }
  for (const [x, y, s] of [...trees, ...planters]) circles.push({ x, y, r: 0.35 + 0.22 * s, kind: 'tree' });
  circles.push({ x: PARK_C[0], y: PARK_C[1], r: LAKE_R - 1, kind: 'lake' });
  for (const o of ROUNDABOUTS) circles.push({ x: o.x, y: o.y, r: o.island, kind: 'island' });

  // ------------------------------------------------ cones (estacionamento e pátio)
  const cones = [];
  { const l = LOTS[0]; for (let i = 0; i < 7; i++) cones.push([l.x0 + 18 + i * 12, (l.y0 + l.y1) / 2]); }
  { const l = LOTS[1], cx = (l.x0 + l.x1) / 2, cy = (l.y0 + l.y1) / 2 + 20; for (let k = 0; k < 16; k++) cones.push([cx + Math.cos(k / 16 * 6.283) * 11, cy + Math.sin(k / 16 * 6.283) * 11]);
    for (let i = 0; i < 6; i++) cones.push([l.x0 + 16 + i * 16, l.y0 + 24]); }

  // ------------------------------------------------ grade espacial dos obstáculos (consulta rápida na colisão)
  const HC = 25, HW = Math.ceil(CW / HC), HH = Math.ceil(CH / HC), hash = new Map();
  const put = (o, x0, y0, x1, y1) => { for (let a = Math.max(0, Math.floor(x0 / HC)); a <= Math.min(HW - 1, Math.floor(x1 / HC)); a++) for (let b = Math.max(0, Math.floor(y0 / HC)); b <= Math.min(HH - 1, Math.floor(y1 / HC)); b++) { const k = b * HW + a; if (!hash.has(k)) hash.set(k, []); hash.get(k).push(o); } };
  for (const o of boxes) { const e = Math.abs(o.c) * o.hx + Math.abs(o.s) * o.hy, f = Math.abs(o.s) * o.hx + Math.abs(o.c) * o.hy; put(o, o.x - e, o.y - f, o.x + e, o.y + f); }
  for (const o of circles) put(o, o.x - o.r, o.y - o.r, o.x + o.r, o.y + o.r);
  let qid = 0;
  const near = (x, y) => {   // obstáculos nas 9 células em volta (sem repetir)
    const out = [], a = Math.floor(x / HC), b = Math.floor(y / HC); qid++;
    for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) { const L = hash.get(j * HW + i); if (L) for (const o of L) if (o.q !== qid) { o.q = qid; out.push(o); } }
    return out;
  };

  // ------------------------------------------------ muros: borda do mapa e o paredão da orla (de leste para oeste: normal para a terra)
  const walls = [[0, 0, CW, 0], [CW, 0, CW, CH], [CW, CH, 0, CH], [0, CH, 0, 0]];
  for (let x = CW; x > 0; x -= 20) walls.push([x, coastY(x) + 0.6, x - 20, coastY(x - 20) + 0.6]);

  // ------------------------------------------------ trânsito: faixas (direita de quem anda) e carros
  const lanes = [];
  const lane = (P, closed, v0, n) => {
    const f = frame(P, closed), L = { ...f, v0, cars: [] };
    for (let k = 0; k < n; k++) L.cars.push({ d: (k + r() * 0.4) * f.L / n, v: v0, v0: v0 * (0.9 + r() * 0.2), stun: 0, x: 0, y: 0, co: 1, si: 0, col: CARPAL[Math.floor(r() * CARPAL.length)], lane: L });
    L.cars.sort((a, b) => a.d - b.d); lanes.push(L); return L;
  };
  const rr = [];   // contorno da grade com cantos arredondados
  { const R = 14, C = [[360, 300], [1200, 300], [1200, 900], [360, 900]];
    for (let k = 0; k < 4; k++) { const [px, py] = C[k], a0 = -Math.PI / 2 + (k - 1) * Math.PI / 2, cx = px + [R, -R, -R, R][k], cy = py + [R, R, -R, -R][k];
      for (let q = 0; q <= 8; q++) { const a = a0 + q / 8 * Math.PI / 2; rr.push([cx + Math.cos(a) * R, cy + Math.sin(a) * R]); } } }
  const rect = resample(rr, 2, true);
  if (opts.traffic !== false) {
    lane(offsetLine(ringPts, 4, true), true, 16, 12); lane(offsetLine([...ringPts].reverse(), 4, true), true, 15, 12);
    lane(offsetLine(rect, 2.8, true), true, 10.5, 6); lane(offsetLine([...rect].reverse(), 2.8, true), true, 10, 6);
  }

  // ------------------------------------------------ pontos para voltar à pista (preso) e o percurso do carro do menu
  const resets = [];
  for (const o of roads) { const f = frame(resample(o.pts, 8, o.closed), o.closed); for (let i = 0; i < f.N; i++) resets.push([f.X[i], f.Y[i], Math.atan2(f.TY[i], f.TX[i])]); }
  const demo = frame(offsetLine(ringPts, 4, true), true);

  const T = {
    id: 'cidade', name: 'Cidade', desc: 'Mapa grande e aberto: centro com avenidas e cruzamentos, parque, rotatória, orla, serra cheia de curvas, pátio para drift e trânsito.',
    city: true, theme: opts.theme || 'cdia', laps: 0, halfW: 8, wallD: 9, offGrip: GRIP[0],
    bounds: { minX: 0, minY: 0, maxX: CW, maxY: CH }, walls, cones,
    spawn: [[725, 772, -Math.PI / 2], [715, 772, -Math.PI / 2]],
    roads, ring, serra, blocks, buildings, houses, trees, planters, parked, lots: LOTS, park: { c: PARK_C, lake: LAKE_R }, roundabouts: ROUNDABOUTS,
    lanes, near, surf, GW, GH, CS,
    X: demo.X, Y: demo.Y, TX: demo.TX, TY: demo.TY, S: demo.S, K: demo.K, N: demo.N, L: demo.L,
  };
  T.surfAt = (x, y) => { const gx = Math.floor(x / CS), gy = Math.floor(y / CS); return gx < 0 || gy < 0 || gx >= GW || gy >= GH ? 0 : surf[gy * GW + gx]; };
  T.resetAt = (x, y, h) => {
    let best = null, bd = 1e18;
    for (const p of resets) { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < bd) { bd = d; best = p; } }
    let a = best[2], dd = a - h; while (dd > Math.PI) dd -= 2 * Math.PI; while (dd < -Math.PI) dd += 2 * Math.PI;
    if (Math.abs(dd) > Math.PI / 2) a += Math.PI;
    return [best[0], best[1], a];
  };
  T.district = (x, y) => {
    if (x > 486 && x < 710 && y > 406 && y < 590) return 'Parque Central';
    for (const l of LOTS) if (x > l.x0 && x < l.x1 && y > l.y0 && y < l.y1) return l.name;
    if (ROUNDABOUTS.some(o => Math.hypot(x - o.x, y - o.y) < o.r + 6)) return 'Rotatória do Chafariz';
    if (x > 346 && x < 1214 && y > 286 && y < 914) return 'Centro';
    if (y > coastY(x) - 120) return 'Orla';
    if (!inPoly(ringPoly, x, y) && x > 1380 && y < 700) return 'Serra';
    return x < 360 ? 'Zona Oeste' : x > 1200 ? 'Zona Leste' : y < 300 ? 'Zona Norte' : 'Zona Sul';
  };
  trafficStep(T, 0, []);
  return T;
}

// trânsito: segue a faixa, mantém distância do carro da frente e para antes de bater em quem está na frente
export function trafficStep(T, dt, players) {
  for (const L of T.lanes) {
    const C = L.cars, n = C.length;
    for (let k = 0; k < n; k++) {
      const a = C[k], lead = C[(k + 1) % n];
      let gap = n > 1 ? lead.d - a.d : 1e9; if (gap <= 0) gap += L.L;
      let vt = a.v0 * clamp((gap - 9) / 14, 0, 1);
      for (const p of players) {
        const dx = p.x - a.x, dy = p.y - a.y; if (dx * dx + dy * dy > 900) continue;
        const lx = dx * a.co + dy * a.si, ly = -dx * a.si + dy * a.co;
        if (lx > 0 && lx < 26 && Math.abs(ly) < 3.2) vt = Math.min(vt, a.v0 * clamp((lx - 8) / 16, 0, 1));
      }
      if (a.stun > 0) { a.stun -= dt; vt = 0; }
      a.v += clamp(vt - a.v, -10 * dt, 3 * dt);
    }
    for (const a of C) {
      a.d = (a.d + a.v * dt) % L.L;
      // posição na faixa (busca binária no comprimento acumulado)
      let lo = 0, hi = L.N - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L.S[m] <= a.d) lo = m; else hi = m; }
      const j = (lo + 1) % L.N, seg = (lo + 1 < L.N ? L.S[lo + 1] : L.L) - L.S[lo] || 1, t = clamp((a.d - L.S[lo]) / seg, 0, 1);
      a.x = L.X[lo] + (L.X[j] - L.X[lo]) * t; a.y = L.Y[lo] + (L.Y[j] - L.Y[lo]) * t;
      const h = Math.atan2(L.Y[j] - L.Y[lo], L.X[j] - L.X[lo]); a.co = Math.cos(h); a.si = Math.sin(h); a.h = h;
    }
  }
}

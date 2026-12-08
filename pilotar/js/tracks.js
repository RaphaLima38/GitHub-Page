import { buildCity } from './cidade.js?v=4.3';
import { buildHighway } from './estrada.js?v=4.3';
// Pistas: cada uma é uma linha central (fechada) com largura de pista, área de escape e muro.
// O pátio é uma arena livre com muros e cones. Tudo em metros; x para a direita, y para baixo.

const rng = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// Catmull-Rom fechada, reamostrada a cada `step` metros
function spline(pts, step = 1) {
  const n = pts.length, dense = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let t = 0; t < 1; t += 0.02) {
      const t2 = t * t, t3 = t2 * t;
      dense.push([0, 1].map(k => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  return resample(dense, step);
}
function resample(pts, step) {
  const out = [pts[0]]; let acc = 0;
  const all = [...pts, pts[0]];
  for (let i = 1; i < all.length; i++) {
    let [ax, ay] = all[i - 1]; const [bx, by] = all[i];
    let seg = Math.hypot(bx - ax, by - ay);
    while (acc + seg >= step) {
      const t = (step - acc) / seg; ax += (bx - ax) * t; ay += (by - ay) * t;
      out.push([ax, ay]); seg = Math.hypot(bx - ax, by - ay); acc = 0;
    }
    acc += seg;
  }
  if (Math.hypot(out[out.length - 1][0] - out[0][0], out[out.length - 1][1] - out[0][1]) < step * 0.5) out.pop();
  return out;
}

function finish(T) {
  const N = T.X.length;
  T.N = N; T.S = new Float64Array(N); T.TX = new Float64Array(N); T.TY = new Float64Array(N); T.K = new Float64Array(N);
  for (let i = 1; i < N; i++) T.S[i] = T.S[i - 1] + Math.hypot(T.X[i] - T.X[i - 1], T.Y[i] - T.Y[i - 1]);
  T.L = T.S[N - 1] + Math.hypot(T.X[0] - T.X[N - 1], T.Y[0] - T.Y[N - 1]);
  for (let i = 0; i < N; i++) {
    const a = (i + 1) % N, b = (i - 1 + N) % N, l = Math.hypot(T.X[a] - T.X[b], T.Y[a] - T.Y[b]) || 1;
    T.TX[i] = (T.X[a] - T.X[b]) / l; T.TY[i] = (T.Y[a] - T.Y[b]) / l;
  }
  // curvatura (sinal: + vira para a direita na tela)
  for (let i = 0; i < N; i++) {
    const a = (i + 3) % N, b = (i - 3 + N) % N;
    const h1 = Math.atan2(T.TY[a], T.TX[a]), h0 = Math.atan2(T.TY[b], T.TX[b]);
    let d = h1 - h0; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    T.K[i] = d / Math.max(1e-6, T.S[a] - T.S[b] || 6 * (T.step || 1));
  }
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (let i = 0; i < N; i++) { minX = Math.min(minX, T.X[i]); maxX = Math.max(maxX, T.X[i]); minY = Math.min(minY, T.Y[i]); maxY = Math.max(maxY, T.Y[i]); }
  const m = T.wallD + 30;
  T.bounds = T.bounds || { minX: minX - m, minY: minY - m, maxX: maxX + m, maxY: maxY + m };
  // zebras: trechos de curva fechada, do lado de fora
  T.kerbs = []; let run = null;
  for (let i = 0; i <= N; i++) {
    const k = i < N ? T.K[i] : 0, on = Math.abs(k) > (T.kerbK || 0.035);
    if (on && !run) run = { i0: i, side: Math.sign(k) };
    if ((!on || i === N) && run) { if (i - run.i0 > 6) T.kerbs.push({ ...run, i1: i - 1 }); run = null; }
  }
  T.kerbAt = new Uint8Array(N); for (const k of T.kerbs) for (let i = k.i0; i <= k.i1; i++) T.kerbAt[i % N] = 1;
  return T;
}

// ponto mais próximo da linha central perto do índice i0
export function nearest(T, px, py, i0, win) {
  let best = 1e18, bi = i0, bx = 0, by = 0;
  for (let k = -win; k <= win; k++) {
    const i = ((i0 + k) % T.N + T.N) % T.N, j = (i + 1) % T.N;
    const ax = T.X[i], ay = T.Y[i], dx = T.X[j] - ax, dy = T.Y[j] - ay, l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
    const qx = ax + dx * t, qy = ay + dy * t, d = (px - qx) ** 2 + (py - qy) ** 2;
    if (d < best) { best = d; bi = i; bx = qx; by = qy; }
  }
  return { d: Math.sqrt(best), i: bi, x: bx, y: by };
}
export function nearestGlobal(T, px, py) { return nearest(T, px, py, 0, Math.ceil(T.N / 2)); }

// ---------------------------------------------------------------- pistas
function serra() {
  const P = [[0, 0], [70, -4], [130, 6], [168, 36], [172, 82], [146, 112], [104, 118], [80, 146], [92, 186], [132, 200], [180, 196], [222, 214], [236, 256], [216, 292], [172, 304], [118, 300], [70, 312], [28, 300], [6, 266], [-18, 232], [-60, 226], [-96, 246], [-132, 238], [-150, 204], [-136, 166], [-96, 150], [-64, 122], [-74, 84], [-108, 64], [-112, 26], [-74, 2], [-36, -6]];
  const pts = spline(P, 1);
  return finish({ id: 'serra', name: 'Serra', desc: 'Estrada de montanha com grampos e esses. Grama fora da pista e guard-rail.', theme: 'dia', closed: true,
    X: pts.map(p => p[0]), Y: pts.map(p => p[1]), halfW: 5, wallD: 9.5, offGrip: 0.62, kerbK: 0.04, laps: 3, step: 1 });
}
function porto() {
  const P = [[0, 0], [110, 0], [190, 2], [236, 22], [250, 64], [230, 98], [190, 104], [168, 126], [178, 162], [160, 196], [112, 206], [66, 192], [46, 158], [8, 146], [-34, 162], [-74, 150], [-92, 110], [-80, 62], [-48, 22]];
  const pts = spline(P, 1);
  return finish({ id: 'porto', name: 'Porto à noite', desc: 'Circuito de rua largo e rápido, com muros de concreto e luz de sódio.', theme: 'noite', closed: true,
    X: pts.map(p => p[0]), Y: pts.map(p => p[1]), halfW: 7.5, wallD: 9, offGrip: 0.85, kerbK: 0.03, laps: 3, step: 1 });
}
function patio() {
  const W = 190, H = 120, r = rng(7), cones = [];
  for (let i = 0; i < 8; i++) cones.push([40 + i * 14, 38]);                         // slalom
  for (const [cx, cy, rad] of [[150, 82, 9], [52, 84, 7]])                             // círculos para donut
    for (let k = 0; k < 14; k++) cones.push([cx + Math.cos(k / 14 * 6.283) * rad, cy + Math.sin(k / 14 * 6.283) * rad]);
  for (let i = 0; i < 6; i++) cones.push([92 + (i % 2) * 6, 68 + Math.floor(i / 2) * 9]); // portão
  return { id: 'patio', name: 'Pátio', desc: 'Área livre para treinar: slalom, círculos para donut e muito espaço para drift.', theme: 'tarde', arena: true,
    bounds: { minX: -20, minY: -20, maxX: W + 20, maxY: H + 20 }, rect: [0, 0, W, H], cones,
    walls: [[0, 0, W, 0], [W, 0, W, H], [W, H, 0, H], [0, H, 0, 0]], spawn: [[20, 100, -Math.PI / 4], [30, 108, -Math.PI / 4]], laps: 0 };
}
function contribuicoes(data) {
  const PITCH = 3.0, CELL = 2.3, RS = 13, E = 5, R2 = 6.5, STEP = 1;
  const first = new Date(data.days[0][0] + 'T12:00:00'), off = first.getDay();
  const cells = data.days.map(([d, lv], i) => ({ c: Math.floor((i + off) / 7), r: (i + off) % 7, d, lv, owner: -1 }));
  const cols = cells[cells.length - 1].c + 1, X0 = 40, Y0 = 20;
  const xs = X0 + CELL / 2, xe = X0 + (cols - 1) * PITCH + CELL / 2, yr = r => Y0 + r * RS, ybot = yr(6) + RS, xl = xs - E - 20;
  const X = [], Y = []; let cx = xs - E, cy = yr(0); X.push(cx); Y.push(cy);
  const line = (x, y) => { const n = Math.max(1, Math.round(Math.hypot(x - cx, y - cy) / STEP)); for (let i = 1; i <= n; i++) { X.push(cx + (x - cx) * i / n); Y.push(cy + (y - cy) * i / n); } cx = x; cy = y; };
  const arc = (ox, oy, r, a0, a1) => { const n = Math.max(2, Math.round(Math.abs(a1 - a0) * Math.PI / 180 * r / STEP)); for (let i = 1; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; X.push(ox + r * Math.cos(a)); Y.push(oy + r * Math.sin(a)); } cx = X[X.length - 1]; cy = Y[Y.length - 1]; };
  for (let r = 0; r < 7; r++) {
    const right = r % 2 === 0; line(right ? xe + E : xs - E, yr(r));
    if (r < 6) right ? arc(xe + E, yr(r) + RS / 2, RS / 2, -90, 90) : arc(xs - E, yr(r) + RS / 2, RS / 2, -90, -270);
  }
  arc(xe + E, yr(6) + R2, R2, -90, 0); line(xe + E + R2, ybot - R2); arc(xe + E, ybot - R2, R2, 0, 90);
  line(xl + R2, ybot); arc(xl + R2, ybot - R2, R2, 90, 180); line(xl, yr(0) + R2); arc(xl + R2, yr(0) + R2, R2, 180, 270); line(xs - E, yr(0));
  X.pop(); Y.pop();
  return finish({ id: 'contribuicoes', name: 'Contribuições', desc: 'O seu gráfico de contribuições do GitHub virou circuito: cada linha é um dia da semana.', theme: 'tunel', closed: true,
    X, Y, halfW: 6, wallD: 6.45, offGrip: 1, kerbK: 0.1, laps: 3, step: 1, cells, grid: { PITCH, CELL, X0, Y0, RS, cols }, total: data.total, demo: data.demo });
}

export const TRACKS = [
  { id: 'serra', build: serra }, { id: 'porto', build: porto }, { id: 'patio', build: patio }, { id: 'contribuicoes', build: contribuicoes },
  { id: 'cidade', build: (data, ex = {}) => buildCity({ theme: 'c' + (ex.hour || 'dia'), traffic: ex.traffic !== false }) },
  { id: 'estrada', build: (data, ex = {}) => buildHighway({ theme: 'c' + (ex.hour || 'dia'), traffic: ex.traffic !== false }) },
];
export function buildTrack(id, data, ex) { return TRACKS.find(t => t.id === id).build(data, ex); }

// largada: atrás da linha (índice 0), lado a lado
export function spawnPoints(T) {
  if (T.arena || T.city) return T.spawn;
  const out = [];
  for (const [back, side] of [[10, -2.2], [17, 2.2]]) {
    const i = (T.N - back) % T.N, h = Math.atan2(T.TY[i], T.TX[i]);
    out.push([T.X[i] - T.TY[i] * side, T.Y[i] + T.TX[i] * side, h]);
  }
  return out;
}

// verificação: trechos diferentes da pista não podem se encostar
export function validate(T) {
  if (T.arena || T.city) return [];
  const bad = [], need = 2 * T.wallD + 1.5, stride = 3;
  for (let i = 0; i < T.N; i += stride) for (let j = i + stride; j < T.N; j += stride) {
    const along = Math.min(Math.abs(T.S[i] - T.S[j]), T.L - Math.abs(T.S[i] - T.S[j]));
    if (along < Math.PI * need) continue;
    const d = Math.hypot(T.X[i] - T.X[j], T.Y[i] - T.Y[j]);
    if (d < need) bad.push([i, j, +d.toFixed(1)]);
  }
  return bad;
}
export { rng };

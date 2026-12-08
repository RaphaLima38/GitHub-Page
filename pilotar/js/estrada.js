// Estrada: rodovia reta sem fim, 3 faixas por sentido com canteiro de concreto no meio.
// O eixo da pista é y = 0 e ela corre ao longo de x. Quem vai para +x anda no lado y > 0 (mão direita).
import { GRIP } from './cidade.js?v=4.1';

export const HW = { med: 0.4, lane: 3.6, in: 1, out: 11.8, edge: 14.3, rail: 14.5 };
export const LANE_Y = [2.8, 6.4, 10];               // centro das faixas (da esquerda/rápida para a direita/lenta)
const COLS = [0xd8d8d8, 0x1d1f24, 0x8a1c1c, 0x2b4a7a, 0xb8b8b0, 0x3d3d40, 0xe6e1d3, 0x6b7280, 0x14532d, 0xc2410c];

function rngf(seed) { seed = (seed % 2147483647 + 2147483647) % 2147483647 || 1; return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function buildHighway(opts = {}) {
  const r = rngf(9031), lanes = [];
  const WIN0 = -500, WIN1 = 900;
  if (opts.traffic !== false) for (const dir of [1, -1]) LANE_Y.forEach((ly, k) => {
    const L = { dir, y: ly * dir, cars: [] }, v = [32, 27.5, 23][k];   // esquerda mais rápida
    for (let i = 0; i < 8; i++) {
      let x = WIN0 + (i + r() * 0.6) * (WIN1 - WIN0) / 8;
      if (dir > 0 && Math.abs(x) < 70) x += 140;                  // longe de onde o jogador nasce
      const v0 = v * (0.9 + r() * 0.2);
      L.cars.push({ x, y: L.y, d: x * dir, v: v0, v0, h: dir > 0 ? 0 : Math.PI, co: dir, si: 0, stun: 0, col: COLS[Math.floor(r() * COLS.length)] });
    }
    lanes.push(L);
  });
  // linha de referência (o carro da vitrine segue por ela)
  const N = 6000, X = new Float64Array(N), Y = new Float64Array(N), TX = new Float64Array(N).fill(1), TY = new Float64Array(N), S = new Float64Array(N), K = new Float64Array(N);
  for (let i = 0; i < N; i++) { X[i] = i * 5 - 100; Y[i] = LANE_Y[1]; S[i] = i * 5; }
  const T = {
    id: 'estrada', name: 'Estrada', desc: 'Rodovia reta sem fim com 3 faixas em cada sentido. Casas, fazendas, plantações e mata aparecem ao longo do caminho, sempre diferentes.',
    city: true, hwy: true, theme: opts.theme || 'cdia', laps: 0, halfW: HW.edge, wallD: HW.rail, offGrip: GRIP[0],
    bounds: { minX: -2000, minY: -1000, maxX: 2000, maxY: 1000 }, walls: [], cones: [],
    spawn: [[0, LANE_Y[1], 0], [-9, LANE_Y[2], 0]],
    lanes, X, Y, TX, TY, S, K, N, L: N * 5,
  };
  const none = [];
  T.near = () => none;
  T.surfAt = (x, y) => { const a = Math.abs(y); return a < HW.in || a > HW.out ? (a > HW.rail + 0.3 ? 0 : 2) : 1; };
  // muretas: a do canteiro só vale do lado em que o carro está (as paredes têm um lado só)
  T.wallsFor = c => {
    const x0 = c.x - 40, x1 = c.x + 40;
    return c.y >= 0 ? [[x0, HW.med, x1, HW.med], [x1, HW.rail, x0, HW.rail]] : [[x1, -HW.med, x0, -HW.med], [x0, -HW.rail, x1, -HW.rail]];
  };
  T.resetAt = (x, y) => (y >= 0 ? [x, LANE_Y[2], 0] : [x, -LANE_Y[2], Math.PI]);
  T.district = x => `Km ${(Math.abs(x) / 1000).toFixed(1).replace('.', ',')}`;
  T.step = (T, dt, players) => hwyStep(T, dt, players, r);
  return T;
}

// trânsito: cada faixa segue o carro da frente; quem sai da janela em volta dos jogadores reaparece do outro lado
function hwyStep(T, dt, players, r) {
  if (!T.lanes.length) return;
  let lo = 1e18, hi = -1e18;
  for (const p of players) { lo = Math.min(lo, p.x); hi = Math.max(hi, p.x); }
  lo -= 500; hi += 900;
  for (const L of T.lanes) {
    const C = L.cars, n = C.length;
    C.sort((a, b) => a.d - b.d);
    for (let k = 0; k < n; k++) {
      const a = C[k], gap = k + 1 < n ? C[k + 1].d - a.d : 1e9;
      let vt = a.v0 * clamp((gap - 10) / 30, 0, 1);
      for (const p of players) {
        const dx = p.x - a.x, dy = p.y - a.y; if (dx * dx + dy * dy > 4900) continue;
        const lx = dx * a.co, ly = dy;
        if (lx > 0 && lx < 70 && Math.abs(ly) < 3.2) vt = Math.min(vt, a.v0 * clamp((lx - 10) / 45, 0, 1));
      }
      if (a.stun > 0) { a.stun -= dt; vt = 0; }
      a.v += clamp(vt - a.v, -9 * dt, 2.5 * dt);
    }
    for (const a of C) {
      a.d += a.v * dt; a.x = a.d * L.dir;
      if (a.x < lo || a.x > hi) {     // reaparece do outro lado da janela, longe da vista
        const back = a.x < lo;
        let x = back ? hi - r() * 180 : lo + r() * 120;
        for (let t = 0; t < 8 && C.some(b => b !== a && Math.abs(b.x - x) < 35); t++) x += back ? -40 : 40;
        a.x = x; a.d = x * L.dir; a.v = a.v0; a.stun = 0;
      }
    }
  }
}

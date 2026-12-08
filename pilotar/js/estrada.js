// Estrada: rodovia reta sem fim, 3 faixas por sentido com canteiro de concreto no meio.
// O eixo da pista é y = 0 e ela corre ao longo de x. Quem vai para +x anda no lado y > 0 (mão direita).
import { GRIP } from './cidade.js?v=4.9';
import { idm, persona } from './ia.js?v=4.9';
import { FROTA, pickModel, UNO, UNOESC } from './frota.js?v=4.9';
// o Uno com escada (ver transito.js): encontra um jogador, acelera tudo e some
const DEMON = { agg: 1, drv: 1, T: 0.45, s0: 1.2, A: 200, B: 11, alat: 19, pat: 0.2, sigT: 0.25 };   // (na estrada ele passa de Mach 1,9 e some)
const jetOf = a => { const j = a.jx || (a.jx = { jet: 1, s: { jet: 1, a: 1.2, b: 1.16 } }); j.x = a.x; j.y = a.y; j.z = a.z || 0; j.h = a.h; j.speed = a.v; j.vx = a.v * Math.cos(a.h); j.vy = a.v * Math.sin(a.h); return j; };   // Uno com escada fugindo: foguete e barreira do som (sonico.js)


export const HW = { med: 0.4, lane: 3.6, in: 1, out: 11.8, edge: 14.3, rail: 14.5 };
export const LANE_Y = [2.8, 6.4, 10];               // centro das faixas (da esquerda/rápida para a direita/lenta)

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
      const fm = pickModel(r(), r()), P = persona(r(), r());
      if (fm.m === UNO && r() < 0.35 && !lanes.some(L2 => L2.cars.some(c => c.m === UNOESC)) && !L.cars.some(c => c.m === UNOESC)) { const Pe = FROTA[UNOESC].paints; fm.m = UNOESC; fm.hex = Pe[Math.floor(r() * Pe.length)][1]; }
      L.cars.push({ P0: P, vb: v0, x, y: L.y, z: 0, d: x * dir, v: v0, v0, h: dir > 0 ? 0 : Math.PI, co: dir, si: 0, stun: 0, m: fm.m, col: fm.hex, P, len: FROTA[fm.m].L, k, dir,
        r: 0, rv: 0, lc: null, lcT: r() * 4, sig: 0, brk: 0, ws: 0, st: 0, pt: 0, rl: 0, ak: 0, blkT: 0, hornCD: 0 });
    }
    L.k = k; lanes.push(L);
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
  T.horns = []; T.hcars = lanes.flatMap(L => L.cars); T.laneOf = (dir, k) => lanes.find(L => L.dir === dir && L.k === k);
  for (const L of lanes) for (const a of L.cars) a.lane = L;
  T.step = (T, dt, players) => hwyStep(T, dt, players, r);
  return T;
}

// trânsito: cada um segue o da frente (o que estiver na frente dele na pista, mesmo no meio de uma troca de faixa),
// passa os lentos pela esquerda com seta e retrovisor e volta para a direita; quem sai da janela em volta dos
// jogadores reaparece do outro lado
function hwyStep(T, dt, players, r) {
  if (!T.lanes.length) return;
  T.horns.length = 0;
  const jets = T.jets = [];
  let lo = 1e18, hi = -1e18;
  for (const p of players) { lo = Math.min(lo, p.x); hi = Math.max(hi, p.x); }
  lo -= 500; hi += 900;
  const byDir = { 1: [], '-1': [] }, laneOf = {};
  for (const L of T.lanes) { for (const a of L.cars) byDir[L.dir].push(a); laneOf[L.dir + ':' + L.k] = L; }
  const lead = (a, D, yy) => {   // o da frente (até D m) na pista em volta de yy
    let g = 1e9, lv = 0;
    for (const b of byDir[a.dir]) { if (b === a) continue; const ds = b.d - a.d; if (ds <= 0 || ds > D) continue; if (Math.abs(b.y - yy) > 2.7) continue; const gg = ds - (a.len + b.len) / 2; if (gg < g) { g = gg; lv = b.v; } }
    return [g, lv];
  };
  for (const L of T.lanes) for (const a of L.cars) {
    if (a.m === UNOESC && !a.esc && !T.client && players.some(p => Math.hypot(p.x - a.x, p.y - a.y) < 26)) { a.esc = 2; a.P = DEMON; a.v0 = 650; a.lcT = 0; a.hornCD = 0; T.horns.push({ x: a.x, y: a.y, id: a.d, m: a.m, d: 0.18 }); }
    const P = a.P, vt = a.v0 * (0.92 + 0.12 * P.agg);
    let [g, lv] = a.esc ? [1e9, 0] : lead(a, 160, a.y), acc = idm(a.v, vt, g, lv, P), why = g < 160 ? 'car' : '';
    for (const p of players) {
      const dx = p.x - a.x, dy = p.y - a.y; if (dx * dx + dy * dy > 6400) continue;
      const lx = dx * a.dir, ly = dy * a.dir;
      if (lx > 0 && lx < 80 && Math.abs(ly) < 2.2) { const pv = p.vx * a.dir, q = idm(a.v, vt, lx - a.len / 2 - 2.2, Math.max(0, pv), P); if (q < acc) { acc = q; why = 'player'; g = lx; lv = pv; } }
    }
    if (a.stun > 0) { a.stun -= dt; acc = -8; }
    a.acc = acc; a.why = why;
    // buzina: jogador lento ou parado na frente
    a.hornCD -= dt; a.blkT = why === 'player' && g < 25 && lv < vt * 0.4 ? a.blkT + dt : 0;
    if (a.blkT > P.pat && a.hornCD <= 0) { a.hornCD = 3 + (1 - P.agg) * 4; T.horns.push({ x: a.x, y: a.y, id: a.d, m: a.m, d: 0.4 + P.agg * 0.4 }); }
    // troca de faixa: seta, espera, olha o retrovisor, vai
    if (a.lc) {
      const t = a.lc; t.T -= dt; t.age += dt;
      if (t.age > 8) a.lc = null;
      else if (t.T <= 0 && hwySafe(a, t.L, byDir, players)) {
        const old = L; old.cars.splice(old.cars.indexOf(a), 1); t.L.cars.push(a); a.r += (old.y - t.L.y) * a.dir; a.lc = null; a.lane = t.L;
      }
    } else if (!T.client && (a.lcT -= dt) <= 0 && Math.abs(a.r) < 0.2) {   // (no online o anfitrião decide)
      a.lcT = a.esc ? 0.3 : 1.2 + r() * 2;
      const cur = acc, opts = [];
      for (const dk of [-1, 1]) {
        const L2 = laneOf[L.dir + ':' + (L.k + dk)]; if (!L2) continue;
        const [g2, lv2] = lead(a, 160, L2.y), q = idm(a.v, vt, g2, lv2, P);
        opts.push([q - cur + (dk > 0 ? 0.2 : -0.1), L2, dk]);   // na dúvida, fica na direita
      }
      opts.sort((p, q) => q[0] - p[0]);
      if (opts.length && opts[0][0] > 0.4 - 0.3 * P.agg) a.lc = { L: opts[0][1], T: P.sigT, age: 0, side: opts[0][2] > 0 ? 1 : -1 };
    }
  }
  for (const L of T.lanes) {
    for (const a of L.cars) {
      a.ak += (a.acc - a.ak) * Math.min(1, dt * 5); a.v = Math.max(0, a.v + a.ak * dt);
      a.d += a.v * dt; a.x = a.d * L.dir;
      // de lado (curva em S) até o meio da faixa nova
      const e = -a.r, want = Math.sign(e) * Math.min(1.5, Math.sqrt(2.4 * Math.abs(e)));
      a.rv += Math.max(-2.4 * dt, Math.min(2.4 * dt, want - a.rv)); if (Math.abs(e) < 0.02 && Math.abs(a.rv) < 0.1) { a.r = 0; a.rv = 0; } else a.r += a.rv * dt;
      a.y = L.y + a.r * L.dir; a.h = (L.dir > 0 ? 0 : Math.PI) + Math.atan(a.rv / Math.max(3, a.v)); a.co = Math.cos(a.h); a.si = Math.sin(a.h);
      a.sig = a.lc ? a.lc.side : Math.abs(a.r) > 0.4 ? (a.r > 0 ? -1 : 1) : 0;
      a.brk = a.ak < -0.7 ? 1 : 0; a.ws += a.v / 0.32 * dt; a.st = Math.atan(2.7 * (a.rv / Math.max(a.v, 3)) / 6);
      if (a.x < lo || a.x > hi) {     // reaparece do outro lado da janela, longe da vista
        const back = a.x < lo;
        let x = back ? hi - r() * 180 : lo + r() * 120;
        for (let t = 0; t < 8 && L.cars.some(b => b !== a && Math.abs(b.x - x) < 35); t++) x += back ? -40 : 40;
        if (a.esc) { a.esc = 0; a.m = UNO; a.len = FROTA[UNO].L; a.P = a.P0 || a.P; a.v0 = a.vb || 27; }   // o da escada sumiu: quem volta é um Uno comum
        else if (a.m === UNO && !T.client && r() < 0.04 && !T.lanes.some(L2 => L2.cars.some(c => c.m === UNOESC))) { a.m = UNOESC; a.len = FROTA[UNOESC].L; }   // e de vez em quando outro aparece
        a.x = x; a.d = x * L.dir; a.v = a.v0; a.stun = 0; a.r = a.rv = 0; a.lc = null;
      }
    }
    L.cars.sort((a, b) => a.d - b.d);
    for (const a of L.cars) if (a.esc) jets.push(jetOf(a));
  }
}
// retrovisor: na faixa nova, quem vem atrás não precisa frear forte e cabe na frente; nenhum jogador do lado
function hwySafe(a, L2, byDir, players) {
  for (const b of byDir[a.dir]) {
    if (b === a || Math.abs(b.y - L2.y) > 2.7) continue;
    const ds = b.d - a.d, gap = Math.abs(ds) - (a.len + b.len) / 2;
    if (gap < 2) return false;
    if (ds < 0 && idm(b.v, b.v0, gap, a.v, b.P) < -2.5) return false;
    if (ds > 0 && idm(a.v, a.v0, gap, b.v, a.P) < -3) return false;
  }
  for (const p of players) {
    const lx = (p.x - a.x) * a.dir, ly = (p.y - L2.y) * a.dir; if (Math.abs(ly) > 2.6) continue;
    const pv = p.vx * a.dir, back = a.len / 2 + 3 + Math.max(0, pv - a.v) * 3;
    if (lx > -back && lx < a.len / 2 + 8) return false;
  }
  return true;
}

// PILOTAR — treino da IA do trânsito: a cidade inteira sem tela, um observador em vários pontos (os carros perto dele
// dirigem com a física completa) e as medidas: batidas, saídas da faixa, sinal vermelho, enroscos, tranco e quanto andam.
// Uso (na pasta pilotar): node tools/treino-ia.mjs [segundos] ['{"ld0":4.2,...}']   ·   N=600 (carros)  OBSG=1 (observador
// parado no meio de uma rua: testa buzina e contorno)  DBG=1 (mostra cada batida)

import fs from 'fs';
const J = new URL('../js/', import.meta.url).href;
const { buildCity, lightOf } = await import(J + 'cidade.js?v=4.9');
const IA = await import(J + 'ia.js?v=4.9');
const { fleetDefs } = await import(J + 'frota.js?v=4.9');
const glb = fs.readFileSync(new URL('../assets/frota.glb', import.meta.url)), jl = glb.readUInt32LE(12);
const meta = JSON.parse(glb.subarray(20, 20 + jl).toString()).asset.extras;
const SEC = +(process.argv[2] || 120), KO = process.argv[3] ? JSON.parse(process.argv[3]) : {};
Object.assign(IA.K, KO);
const T = buildCity({ traffic: +(process.env.N || 260) }), tr = T.traffic;
tr.setSpecs(fleetDefs(meta.cars).map(d => d.spec)); tr.setMax(+(process.env.MAXP || 20));
// colisão simples entre carros de verdade (igual à do jogo, sem som)
const box = c => { const co = Math.cos(c.h), si = Math.sin(c.h), { hl, hw } = c.s; return { ax: [[co, si], [-si, co]], pts: [[hl, hw], [hl, -hw], [-hl, -hw], [-hl, hw]].map(([p, q]) => [c.x + p * co - q * si, c.y + p * si + q * co]) }; };
let hits = 0, hitV = 0;
function carCar(a, b) {
  if (Math.hypot(a.x - b.x, a.y - b.y) > 6 || Math.abs(a.z - b.z) > 2) return;
  const A = box(a), B = box(b); let min = 1e9, n = null;
  for (const ax of [...A.ax, ...B.ax]) { const pa = A.pts.map(p => p[0] * ax[0] + p[1] * ax[1]), pb = B.pts.map(p => p[0] * ax[0] + p[1] * ax[1]); const o = Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb)); if (o <= 0) return; if (o < min) { min = o; n = ax; } }
  let [nx, ny] = n; if ((b.x - a.x) * nx + (b.y - a.y) * ny < 0) { nx = -nx; ny = -ny; }
  a.x -= nx * min / 2; a.y -= ny * min / 2; b.x += nx * min / 2; b.y += ny * min / 2;
  const pa = A.pts.reduce((p, q) => (q[0] * nx + q[1] * ny > p[0] * nx + p[1] * ny ? q : p)), pb = B.pts.reduce((p, q) => (q[0] * nx + q[1] * ny < p[0] * nx + p[1] * ny ? q : p));
  const cp = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2], va = a.pointVel(...cp), vb = b.pointVel(...cp);
  const vn = (vb[0] - va[0]) * nx + (vb[1] - va[1]) * ny; if (vn >= 0) return;
  const IH = a.s.iz * 2.2, ra = (cp[0] - a.x) * ny - (cp[1] - a.y) * nx, rb = (cp[0] - b.x) * ny - (cp[1] - b.y) * nx;
  const j = -1.2 * vn / (2 / a.s.m + ra * ra / IH + rb * rb / IH);
  a.impulse(cp[0], cp[1], -j * nx, -j * ny, IH); b.impulse(cp[0], cp[1], j * nx, j * ny, IH);
  if (-vn > 1) { hits++; hitV = Math.max(hitV, -vn); if (process.env.DBG) { const A2 = tr.R.phys.find(q => q.c === a), B2 = tr.R.phys.find(q => q.c === b); console.log('HIT', (-vn).toFixed(1), [A2, B2].map(q => q && [q.id, q.lane.e.kind, q.lane.id, q.u.toFixed(1), q.v.toFixed(1), q.why, q.lost, q.off.toFixed(2), q.herr.toFixed(2), q.tp ? 'T' : '', q.sig].join(',')).join(' | ')); } }
}
tr.R.hook = (P) => { for (let i = 0; i < P.length; i++) for (let k = i + 1; k < P.length; k++) carCar(P[i].c, P[k].c); };
// observador (fora do chão: não atrapalha ninguém) em pontos movimentados
// pontos: os nós com semáforo mais cheios de carro em volta
const sig = T.graph.nodes.filter(n => n.ctrl === 'sinal' || n.ctrl === 'rot' || n.ctrl === 'pare');
const dens = n => tr.cars.filter(a => Math.hypot(a.x - n.x, a.y - n.y) < 150).length;
const spots = sig.map(n => [dens(n), n]).sort((p, q) => q[0] - p[0]).filter((_, i) => i % 3 === 0).slice(0, 6).map(([, n]) => [n.x, n.y]);
const obs = { x: 0, y: 0, z: 500, vx: 0, vy: 0, h: 0, s: { hw: 0.9, hl: 2.2 } };
// OBSG=1: o observador é um carro parado no meio de uma rua de mão dupla de uma faixa (testa buzina e contorno)
let gl = null; if (process.env.OBSG) { const two = tr.lanes.filter(l => !l.ow && l.n === 1 && l.u1 - l.u0 > 140 && l.e.ln[0].length && l.e.ln[1].length && !l.e.K.med);
  gl = two.map(l => [l, tr.cars.filter(a => Math.hypot(a.x - tr.routeAt({ lane: l, u: (l.u0 + l.u1) / 2, xu: Infinity, nx: -1 }, 0, 0, {}).x, a.y - tr.routeAt({ lane: l, u: (l.u0 + l.u1) / 2, xu: Infinity, nx: -1 }, 0, 0, {}).y) < 250).length]).sort((p, q) => q[1] - p[1])[0][0];
  const o = tr.routeAt({ lane: gl, u: (gl.u0 + gl.u1) / 2, xu: Infinity, nx: -1 }, 0, 0, {}); Object.assign(obs, { x: o.x, y: o.y, z: o.z, h: o.h }); spots.length = 0; spots.push([o.x, o.y]); console.log('rua', gl.e.kind, gl.id, (gl.u1 - gl.u0).toFixed(0)); }
let pHit = 0; const latOf2 = q => q.c ? q.off : q.dl + q.bl;
const dt = 1 / 60; let pAvg = 0, t = 0, kinOv = 0, red = 0, latE = 0, latN = 0, lost = 0, jerk = 0, jN = 0, dist = 0, stuck = 0, lcs = 0, horns = 0, byps = 0, sigs = 0, cpu = 0;
const prev = new Map();
for (const a of tr.cars) prev.set(a, { lane: a.lane, ak: 0, lost: false, byp: false, st: 0 });
const t0 = performance.now();
for (let f = 0; t < SEC; f++, t += dt) {
  const sp = spots[Math.floor(t / (SEC / spots.length)) % spots.length]; obs.x = sp[0]; obs.y = sp[1];
  const c0 = performance.now(); tr.step(dt, [obs]); cpu += performance.now() - c0;
  horns += tr.R.horns.length; pAvg += tr.R.phys.length;
  for (const a of tr.cars) {
    const p = prev.get(a);
    if (a.lane !== p.lane) {
      if (a.lane.e === p.lane.e && a.lane.d === p.lane.d) lcs++;
      else if (a.c && p.lane.to.ctrl === 'sinal' && p.lane.rec && lightOf(p.lane.to, p.lane.rec.grp, tr.R.clock) === 2 && a.tp) red++;
      p.lane = a.lane;
    }
    if (a.byp && !p.byp) byps++; p.byp = !!a.byp;
    if (!a.c) continue;
    dist += Math.max(0, a.v) * dt;
    if (a.lost && !p.lost) lost++; p.lost = a.lost;
    if (!a.lost) { const e = a.off - a.dl - a.bl; latE += e * e; latN++; }
    const j = ((a.am || 0) - p.ak) / dt; p.ak = a.am || 0; jerk += j * j; jN++;
    p.st = Math.abs(a.v) < 0.2 && a.why !== 'line' && a.why !== 'car' ? p.st + dt : 0; if (p.st > 15) { stuck++; p.st = -1e9; }
    if (gl && Math.hypot(a.x - obs.x, a.y - obs.y) < 4.2 && Math.abs(a.z - obs.z) < 2) { const lx = (a.x - obs.x) * Math.cos(obs.h) + (a.y - obs.y) * Math.sin(obs.h), ly = -(a.x - obs.x) * Math.sin(obs.h) + (a.y - obs.y) * Math.cos(obs.h); if (Math.abs(lx) < 2.2 + a.len / 2 - 0.2 && Math.abs(ly) < 1.8) { pHit++; if (process.env.DBG && pHit % 20 === 1) console.log("PH", t.toFixed(1), a.id, a.lane.id, a.u.toFixed(1), a.v.toFixed(1), a.why, a.c ? "c" : "k", lx.toFixed(1), ly.toFixed(1), a.off.toFixed(2), a.dl.toFixed(2), a.bl.toFixed(2), !!a.byp); } }
    for (const b of a.lane.cars) if (!b.c && Math.abs(b.u - a.u) < (a.len + b.len) / 2 - 0.3 && Math.abs(a.off - (b.dl + b.bl)) < 1.6) { kinOv++; if (process.env.DBG && kinOv % 5 === 1) console.log("KO", t.toFixed(1), [a, b].map(q => [q.id, q.lane.id, q.u.toFixed(1), q.v.toFixed(1), q.why, q.c ? "c" : "k", latOf2(q).toFixed(2), q.byp ? "B" : "", q.pd.toFixed(0)].join(",")).join(" | ")); break; }
  }
}
const pc = +(pAvg / (SEC / dt)).toFixed(1);
const out = { pHit, s: SEC, phys: pc, hits, hitV: +hitV.toFixed(1), kinOv, red, lost, stuck, latRMS: +Math.sqrt(latE / Math.max(1, latN)).toFixed(3), jerk: +Math.sqrt(jerk / Math.max(1, jN)).toFixed(2), km: +(dist / 1000).toFixed(2), lcs, byps, horns, msFrame: +(cpu / (SEC / dt)).toFixed(3) };
console.log(JSON.stringify(out));

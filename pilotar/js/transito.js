// PILOTAR — trânsito da cidade: carros nas faixas do grafo de ruas, curva pelos cruzamentos, semáforo, PARE,
// rotatória, alças do viaduto. Cada carro é um modelo da frota com motorista de personalidade própria (calmo ou
// apressado): segue o da frente com distância de segurança, dá seta antes de virar e de mudar de faixa, olha o
// retrovisor antes de mudar, espera quem vem na contramão para virar à esquerda, contorna carro batido quando a mão
// contrária está livre, buzina para quem atrapalha e liga o pisca-alerta depois de bater.
// Perto dos jogadores o carro vira carro de verdade (física dos carros da garagem, ver ia.js); longe, anda na faixa.
// Escolhas por sorteio fixo (o mesmo nos dois aparelhos no online).
import { clamp, wrap, K, persona, idm, curveSpeed, pedals, steerTo, physCar } from './ia.js?v=4.8';
import { FROTA, pickModel, UNO, UNOESC } from './frota.js?v=4.8';
const hash = (a, b) => { let h = Math.imul(a + 0x9e3779b9 | 0, 374761393) ^ Math.imul(b + 1 | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const DENS = { expressa: 1 / 55, anel: 1 / 60, av: 1 / 60, orla: 1 / 70, beira: 1 / 80, rampa: 1 / 90, rua: 1 / 110, ind: 1 / 120, resid: 1 / 170, vila: 1 / 190, serra: 1 / 220, parque: 1 / 400 };
const NEAR = 110, FAR = 150;                       // vira carro de verdade a menos de NEAR m de um jogador; volta a mais de FAR

export function makeTraffic(T, { count = 260, lightOf, avoid = [] } = {}) {
  const G = T.graph, edgeAt = T.edgeAt, lanes = [], Q = { x: 0, y: 0, z: 0, h: 0 }, Q2 = { x: 0, y: 0, z: 0, h: 0 };
  // ------------------------------------------------ faixas: (via, sentido, índice); i = n-1 é a da direita
  for (const e of G.edges) {
    const K2 = e.K, rot = e.o.rot, ow = !!(e.o.oneway || rot); e.ln = [[], []];
    let dirs = ow ? [1] : [1, -1];
    if (rot) { const q = edgeAt(e, e.L / 2), cr = (q.x - rot[0]) * q.ty - (q.y - rot[1]) * q.tx; dirs = [cr < 0 ? 1 : -1]; }   // rotatória: anti-horário na tela
    for (const d of dirs) {
      const n = ow ? K2.lanes[0] + K2.lanes[1] : K2.lanes[d > 0 ? 0 : 1];
      let u0 = d > 0 ? e.tA : e.tB, u1 = d > 0 ? e.L - e.tB : e.L - e.tA; if (u1 < u0 + 0.5) u0 = u1 = (u0 + u1) / 2;
      const from = d > 0 ? e.a : e.b, to = d > 0 ? e.b : e.a, rec = to.ends.find(p => p.e === e && p.end === (d > 0 ? 1 : 0)) || null;
      for (let i = 0; i < n; i++) {
        const l = { id: lanes.length, e, d, i, n, off: ow ? (i - (n - 1) / 2) * K2.lw : (K2.med || 0) / 2 + (i + 0.5) * K2.lw, lw: K2.lw || 3.3, ow, u0, u1, from, to, rec, v: K2.v, cars: [], outs: null, exits: null, merge: null, opp: null };
        lanes.push(l); e.ln[d > 0 ? 0 : 1].push(l);
      }
    }
  }
  // posição na faixa (u ao longo do sentido)
  const at = (l, u, o = Q) => {
    const e = l.e, s = clamp(l.d > 0 ? u : e.L - u, 0, e.L), q = edgeAt(e, s), tx = q.tx * l.d, ty = q.ty * l.d;
    o.x = q.x - ty * l.off; o.y = q.y + tx * l.off; o.z = q.z; o.h = Math.atan2(ty, tx); return o;
  };
  // alças do viaduto: a ponta de cima entra ou sai da faixa da direita da Expressa
  const X = G.edges.find(e => e.kind === 'expressa');
  const proj = (e, x, y) => { let bs = 0, bd = 1e18; for (let k = 0; k + 1 < e.pts.length; k++) { const a = e.pts[k], b = e.pts[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1, t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / L2, 0, 1), d = (a[0] + dx * t - x) ** 2 + (a[1] + dy * t - y) ** 2; if (d < bd) { bd = d; bs = e.S[k] + (e.S[k + 1] - e.S[k]) * t; } } return bs; };
  if (X) for (const e of G.edges) if (e.kind === 'rampa') for (const l of e.ln[0].concat(e.ln[1])) {
    const top = l.to.id === -1 ? 'in' : l.from.id === -1 ? 'out' : null; if (!top) continue;
    const p = top === 'in' ? at(l, l.u1, {}) : at(l, l.u0, {}), s = proj(X, p.x, p.y), q = edgeAt(X, s), dx = Math.cos(p.h) * q.tx + Math.sin(p.h) * q.ty > 0 ? 1 : -1;
    const L = X.ln[dx > 0 ? 0 : 1]; if (!L.length) continue; const xl = L[L.length - 1], u = dx > 0 ? s : X.L - s;
    if (top === 'in') l.merge = { lane: xl, u }; else (xl.exits || (xl.exits = [])).push({ u, lane: l });
    // trechos em que a alça corre colada na Expressa: lá todo mundo se enxerga pela posição (não pela faixa)
    const zn = (m, a, b) => (m.zones || (m.zones = [])).push([a, b]);
    if (top === 'in') { zn(l, l.u1 - 110, l.u1 + 1); zn(xl, u - 120, u + 25); } else { zn(l, l.u0 - 1, l.u0 + 90); zn(xl, u - 25, u + 90); }
  }
  // saídas de cada faixa num cruzamento (com o peso de cada caminho, a faixa certa da via nova e para que lado vira)
  const outsOf = l => {
    if (l.outs) return l.outs;
    const N = l.to, o = [];
    if (l.merge) return l.outs = [{ lane: l.merge.lane, w: 1, merge: true, dh: 0 }];
    if (N.id >= 0) {
      const h0 = at(l, l.u1, {}).h;
      for (const p of N.ends) {
        const d = p.end === 0 ? 1 : -1, L = p.e.ln[d > 0 ? 0 : 1]; if (!L.length) continue;
        const uturn = p.e === l.e && d === -l.d, h1 = at(L[0], L[0].u0, {}).h, dh = wrap(h1 - h0);
        const i = dh > 0.5 ? L.length - 1 : dh < -0.5 ? 0 : Math.min(l.i, L.length - 1);
        if (dh > 0.5 && l.i !== l.n - 1 && l.n > 1) continue;   // vira à direita só da faixa da direita
        if (dh < -0.5 && l.i !== 0 && l.n > 1) continue;         // e à esquerda só da da esquerda
        o.push({ lane: L[i], w: (uturn ? 0.001 : Math.abs(dh) < 0.5 ? 3 : dh > 0 ? 1.6 : 1.2) * (0.4 + p.e.K.v / 12), uturn, dh: uturn ? -3 : dh });
      }
      if (o.some(c => !c.uturn)) for (const c of o) if (c.uturn) c.w = 0;
    }
    return l.outs = o.filter(c => c.w > 0);
  };
  // quem vem de frente no mesmo cruzamento (para quem vai virar à esquerda esperar)
  const oppOf = l => l.opp || (l.opp = (() => { const h0 = at(l, l.u1, {}).h; return lanes.filter(m => m.to === l.to && m.e !== l.e && m.rec && Math.abs(wrap(at(m, m.u1, Q2).h - h0 - Math.PI)) < 0.6); })());
  // curva pelo cruzamento: Bézier da ponta de uma faixa ao começo da outra (amostrada), com a velocidade que dá
  const turns = new Map();
  const turnOf = (a, b) => {
    const key = a.id * 65536 + b.id; let t = turns.get(key); if (t) return t;
    const P = at(a, a.u1, {}), R = at(b, b.u0, {}), dist = Math.hypot(R.x - P.x, R.y - P.y);
    if (dist < 0.3) { turns.set(key, t = { L: 0, vmax: 99 }); return t; }
    const dh = wrap(R.h - P.h), k = Math.max(dist * 0.42, Math.abs(dh) > 2.5 ? 4 : 0);
    const c0x = P.x + Math.cos(P.h) * k, c0y = P.y + Math.sin(P.h) * k, c1x = R.x - Math.cos(R.h) * k, c1y = R.y - Math.sin(R.h) * k, n = 10, X2 = [], Y2 = [], S = [0];
    for (let i = 0; i <= n; i++) { const s = i / n, m = 1 - s; X2.push(m * m * m * P.x + 3 * m * m * s * c0x + 3 * m * s * s * c1x + s * s * s * R.x); Y2.push(m * m * m * P.y + 3 * m * m * s * c0y + 3 * m * s * s * c1y + s * s * s * R.y); if (i) S.push(S[i - 1] + Math.hypot(X2[i] - X2[i - 1], Y2[i] - Y2[i - 1])); }
    const L = S[n], Rr = Math.abs(dh) > 0.05 ? L / Math.abs(dh) : 1e4;
    turns.set(key, t = { L, X: X2, Y: Y2, S, z0: P.z, z1: R.z, vmax: clamp(Math.sqrt(2.6 * Rr), 3.5, 40) }); return t;
  };
  const onTurn = (t, s, o) => { if (!t.X) return o; let i = 0; while (i < 9 && t.S[i + 1] < s) i++; const f = clamp((s - t.S[i]) / (t.S[i + 1] - t.S[i] || 1), 0, 1); o.x = t.X[i] + (t.X[i + 1] - t.X[i]) * f; o.y = t.Y[i] + (t.Y[i + 1] - t.Y[i]) * f; o.h = Math.atan2(t.Y[i + 1] - t.Y[i], t.X[i + 1] - t.X[i]); o.z = t.z0 + (t.z1 - t.z0) * clamp(s / (t.L || 1), 0, 1); return o; };
  // ponto do caminho do carro a s metros do lugar dele (passa pela curva e entra na próxima faixa), deslocado `off` m para a direita
  const routeAt = (a, s, off, o) => {
    const l = a.lane; let u = a.u + s;
    if (a.xl && u >= a.xu) at(a.xl, a.xl.u0 + (u - a.xu), o);
    else if (u < l.u0 && a.tp && a.tp.X) onTurn(a.tp, a.tp.L - (l.u0 - u), o);
    else if (u <= l.u1) at(l, u, o);
    else {
      const O = outsOf(l), nx = a.nx >= 0 ? O[a.nx] : null, ex = u - l.u1;
      if (!nx) at(l, l.u1, o);
      else if (nx.merge) at(nx.lane, l.merge.u + ex, o);
      else { const tp = turnOf(l, nx.lane); if (ex < tp.L) onTurn(tp, ex, o); else at(nx.lane, Math.min(nx.lane.u1, nx.lane.u0 + ex - tp.L), o); }
    }
    if (off) { o.x -= Math.sin(o.h) * off; o.y += Math.cos(o.h) * off; }
    return o;
  };

  // ------------------------------------------------ carros
  const W = lanes.map(l => (l.u1 - l.u0) * (DENS[l.e.kind] || 1 / 150)), Wsum = W.reduce((a, b) => a + b, 0);
  const pickLane = r => { let x = r * Wsum; for (let i = 0; i < lanes.length; i++) { x -= W[i]; if (x <= 0) return lanes[i]; } return lanes[lanes.length - 1]; };
  const free = (l, u, back = 10, ahead = 12) => l.cars.every(b => b.u < u - back || b.u > u + ahead);
  const cars = [];
  // o Uno com escada: um Uno comum de vez em quando (no máximo 2 na cidade). Quando encontra um jogador, acelera tudo
  // (direção perfeita, 1ª marcha até 200 km/h), não respeita sinal nem PARE e some do mapa
  let nEsc = 0;
  const escPaint = (fm, r) => { const P = FROTA[UNOESC].paints, k = Math.floor(Math.pow(r, 1.6) * P.length); fm.m = UNOESC; fm.k = k; fm.hex = P[k][1]; };
  const jetOf = a => { const j = a.jx || (a.jx = { jet: 1, s: { jet: 1, a: 1.2, b: 1.16 } }); j.x = a.x; j.y = a.y; j.z = a.z || 0; j.h = a.h; j.speed = a.v; j.vx = a.v * Math.cos(a.h); j.vy = a.v * Math.sin(a.h); return j; };   // Uno com escada fugindo: foguete e barreira do som (sonico.js)
const DEMON = { agg: 1, drv: 1, T: 0.45, s0: 1.2, A: 13, B: 11, alat: 19, pat: 0.2, sigT: 0.25 };
  const choose = a => { const O = outsOf(a.lane); a.xl = null; a.xu = Infinity; if (!O.length) { a.nx = -1; return; } let tw = 0; for (const c of O) tw += c.w; let x = hash(a.id, a.k++) * tw, i = 0; for (; i < O.length - 1; i++) { x -= O[i].w; if (x <= 0) break; } a.nx = i; a.ok = false; a.w = 0;
    const ex = a.lane.exits; if (ex) for (const x2 of ex) if (x2.u > a.u + 20 && hash(a.id, a.k++) < 0.4) { a.xu = x2.u; a.xl = x2.lane; break; } };
  const place = (a, l, u) => { if (a.lane) { const c = a.lane.cars, i = c.indexOf(a); if (i >= 0) c.splice(i, 1); } a.lane = l; a.u = u; a.tp = null; l.cars.push(a); choose(a); };
  for (let id = 0, tries = 0; id < count && tries < count * 40; tries++) {
    const l = pickLane(hash(7, tries * 2)), u = l.u0 + hash(9, tries * 2 + 1) * (l.u1 - l.u0); if (!free(l, u, 12, 12) || l.u1 - l.u0 < 8) continue;
    { const p = at(l, u, {}); if (avoid.some(q => Math.hypot(q[0] - p.x, q[1] - p.y) < 30)) continue; }
    const fm = pickModel(hash(id, 5), hash(id, 6)), P = persona(hash(id, 3), hash(id, 4));
    if (fm.m === UNO && nEsc < 2 && hash(id, 17) < 0.06) { escPaint(fm, hash(id, 18)); nEsc++; }
    const a = { id, lane: null, u: 0, v: 0, ak: 0, acmd: 0, m: fm.m, pk: fm.k, col: fm.hex, P, len: FROTA[fm.m].L, snd: FROTA[fm.m].snd, stun: 0, dl: 0, dlv: 0, bl: 0, blv: 0, byp: null, lc: null, k: 0, nx: 0, ok: false, w: 0, lcT: hash(id, 11) * 4, still: 0, rn: null, tp: null, xl: null, xu: Infinity,
      x: 0, y: 0, z: 0, h: 0, co: 1, si: 0, pt: 0, rl: 0, st: 0, ws: 0, brk: 0, sig: 0, haz: 0, rev: 0, hz: 0, near: false, c: null, ix: 0, blkT: 0, hornCD: 0, hornQ: 0, shock: 0, rec: 0, stk: 0, off: 0, herr: 0, lost: false, why: '' };
    a.esc = fm.m === UNOESC ? 1 : 0;
    place(a, l, u); a.v = l.v * P.drv * 0.7; cars.push(a); id++;
  }
  // ------------------------------------------------ estacionados: nas vagas das ruas com faixa de estacionamento, modelo e cor
  // sorteados. Parados (freio de mão puxado) até alguém chegar perto: aí viram carro de verdade e podem ser batidos,
  // empurrados e arrastados; depois de parados e longe de todo mundo voltam a dormir onde ficaram. Sem trânsito, não há.
  const parked = [], HOLD = { gas: 0, brake: 1, steer: 0, hb: 1 };
  if (count > 0 && T.props) T.props.parked.forEach((s, i) => {
    if (avoid.some(q => Math.hypot(q[0] - s.x, q[1] - s.y) < 14)) return;
    const fm = pickModel(hash(i, 41), hash(i, 42));
    parked.push({ id: 50000 + i, park: true, m: fm.m, pk: fm.k, col: fm.hex, len: FROTA[fm.m].L, x: s.x, y: s.y, z: s.z, h: s.a, co: Math.cos(s.a), si: Math.sin(s.a),
      v: 0, pt: 0, rl: 0, st: 0, ws: 0, brk: 0, sig: 0, haz: 0, rev: 0, c: null, lost: true, off: 0, dl: 0, bl: 0, alarm: 0 });
  });
  function parkWake(players) {
    if (R.client || !R.specs || !parked.length) return;
    for (const p of parked) {
      let d = 1e9; for (const q of players) d = Math.min(d, Math.abs(q.x - p.x) + Math.abs(q.y - p.y));
      if (!p.c && d < 16) { p.c = physCar(p, R.specs[p.m]); p.c.input = HOLD; R.pphys.push(p); }
      else if (p.c && d > 45 && p.c.speed < 0.5) { p.c = null; R.pphys.splice(R.pphys.indexOf(p), 1); }
    }
  }
  function parkSync(p, dt) {
    const c = p.c, [vx] = c.body(), dv = Math.hypot(c.vx - (p.pvx ?? c.vx), c.vy - (p.pvy ?? c.vy)); p.pvx = c.vx; p.pvy = c.vy;
    if (dv > 1.5 * Math.max(1, dt * 60) && !p.alarm) p.alarm = 25;   // bateram: o alarme dispara (pisca-alerta)
    p.v = vx; p.x = c.x; p.y = c.y; p.h = c.h; p.co = Math.cos(c.h); p.si = Math.sin(c.h);
    if (T.ground) p.z = c.z = T.ground(c.x, c.y, p.z + 0.6) ?? p.z;
    p.ws += vx / c.s.R * dt; p.rl = clamp(0.007 * vx * c.r, -0.05, 0.05);
  }
  // deslocamento lateral suave (curva em S): vai a `to` com velocidade lateral máx. vm e aceleração lateral al
  const sLat = (p, vk, to, dt, vm = 1.5, al = 1.3) => {
    const e = to - p, want = Math.sign(e) * Math.min(vm, Math.sqrt(2 * al * Math.abs(e)));
    let v = p === to ? 0 : vk + clamp(want - vk, -al * 2 * dt, al * 2 * dt);
    if (Math.abs(e) < 0.02 && Math.abs(v) < 0.1) return [to, 0];
    return [p + v * dt, v];
  };
  const latOf = a => a.c ? a.off : a.dl + a.bl;
  const INS = new Map(), insOf = N => INS.get(N) || (INS.set(N, lanes.filter(q => q.to === N)), INS.get(N));
  const sm = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
  const bo = (B, u) => u < B.ue ? B.bl0 + (-B.W - B.bl0) * sm((u - B.us) / Math.max(1, B.ue - B.us)) : u < B.uf ? -B.W : -B.W * (1 - sm((u - B.uf) / (B.ur - B.uf)));   // deslocamento do contorno no ponto u
  const predL = (p, to, t) => to + (p - to) * clamp(1 - t / (Math.abs(p - to) / 1.1 + 0.7), 0, 1);   // onde a curva em S vai estar daqui a t s
  // pose (e a altura exata perto dos jogadores)
  const pose = (a, dt) => {
    const l = a.lane, turn = a.tp && a.u < l.u0, o = turn ? onTurn(a.tp, a.tp.L - (l.u0 - a.u), Q) : at(l, a.u, Q);
    if (a.near) {   // direção pela corda de ±2 m (a polilinha tem quinas: sem isso o carro dá trancos)
      let x0 = o.x, y0 = o.y, z0 = o.z, h0 = o.h;
      if (turn) { const s = a.tp.L - (l.u0 - a.u); onTurn(a.tp, Math.min(a.tp.L, s + 1.5), Q2); const fx = Q2.x, fy = Q2.y; onTurn(a.tp, Math.max(0, s - 1.5), Q2); h0 = Math.atan2(fy - Q2.y, fx - Q2.x); }
      else { at(l, a.u + 2, Q2); const fx = Q2.x, fy = Q2.y; at(l, a.u - 2, Q2); h0 = Math.atan2(fy - Q2.y, fx - Q2.x); }
      o.x = x0; o.y = y0; o.z = z0; o.h = h0;
    }
    const lt = a.dl + a.bl, nx = -Math.sin(o.h), ny = Math.cos(o.h);
    const x = o.x + nx * lt, y = o.y + ny * lt;
    let z = o.z; if (a.near && T.ground) z = T.ground(x, y, o.z + 0.6) ?? o.z;
    const dd = Math.hypot(x - a.x, y - a.y);
    a.ps = a.near && a.v > 0.5 ? clamp((z - a.z) / Math.max(0.05, dd), -0.25, 0.25) * 0.5 + (a.ps || 0) * 0.5 : (a.ps || 0) * 0.9;
    a.pt = a.ps + clamp(a.ak * 0.004, -0.03, 0.02);
    const h = o.h + Math.atan((a.dlv + a.blv) / Math.max(3, a.v));
    if (dt) {   // esterço e giro das rodas para o desenho (pela guinada)
      const yr = wrap(h - a.h) / dt; a.st += (clamp(Math.atan(2.7 * yr / Math.max(a.v, 1.5)), -0.6, 0.6) - a.st) * Math.min(1, dt * 8);
      a.ws += a.v / 0.32 * dt; a.rl = clamp(0.007 * a.v * yr, -0.05, 0.05);
    }
    a.x = x; a.y = y; a.z = z; a.h = h; a.co = Math.cos(h); a.si = Math.sin(h);
  };
  for (const a of cars) pose(a, 0);

  // ------------------------------------------------ passo
  const R = { clock: 0, recT: 0, pphys: [], phys: [], horns: [], intr: [], max: 20, specs: null, hook: null, client: false, mgT: 0 };
  function nodeFree(N, a) {
    if (N.res != null && N.res !== a.id) return false;
    for (const l of N.prio || (N.prio = lanes.filter(l => l.to === N && l.rec && (N.ctrl === 'rot' ? l.e.o.rot : !l.rec.stop)))) for (const b of l.cars) if (b !== a && l.u1 - b.u < 16 && l.u1 - b.u > -1 && b.v > 0.8) return false;
    return true;
  }
  const horn = (a, d) => { if (a.hornCD > 0) return; a.hornCD = 2.5 + (1 - a.P.agg) * 4 + hash(a.id, a.k++) * 2; R.horns.push({ x: a.x, y: a.y, id: a.id, m: a.m, d }); };
  const stuckish = b => b && (b.lost || b.shock > 0 || b.stun > 0 || b.hz > 0) && Math.abs(b.v) < 0.6;
  // mão contrária livre por D m à frente (para contornar)
  function oncomingFree(a, D, players) {
    const l = a.lane, e = l.e, L = e.ln[l.d > 0 ? 1 : 0], sa = l.d > 0 ? a.u : e.L - a.u;
    for (const m of L) for (const b of m.cars) { const sb = m.d > 0 ? b.u : e.L - b.u, ah = (sb - sa) * l.d; if (ah > -9 && ah < D + Math.max(0, b.v) * 4.5) return false; }
    for (const p of players) { const dx = p.x - a.x, dy = p.y - a.y, lx = dx * a.co + dy * a.si, ly = -dx * a.si + dy * a.co; if (lx > -9 && lx < D + 30 && ly < -1 && ly > -l.lw * 2.2) return false; }
    return true;
  }
  // olha o retrovisor: dá para ir para a faixa t agora? (quem vem atrás não precisa frear forte; cabe na frente)
  function safeTo(a, t, players) {
    let f = null, g = null; for (const b of t.cars) { if (b.u <= a.u) { if (!f || b.u > f.u) f = b; } else if (!g || b.u < g.u) g = b; }
    if (f) { const gb = a.u - f.u - (a.len + f.len) / 2; if (gb < 1.5 || idm(Math.max(0, f.v), t.v * f.P.drv, gb, a.v, f.P) < -2.2 - a.P.agg) return false; }
    if (g) { const gf = g.u - a.u - (a.len + g.len) / 2; if (gf < a.P.s0 * 0.7 || idm(a.v, t.v, gf, g.v, a.P) < -3) return false; }
    const lo = (t.i - a.lane.i) * a.lane.lw;   // centro da faixa nova no referencial do carro (aprox.)
    for (const p of players) {
      const dx = p.x - a.x, dy = p.y - a.y; if (dx * dx + dy * dy > 3600 || Math.abs((p.z || 0) - a.z) > 2.5) continue;
      const lx = dx * a.co + dy * a.si, ly = -dx * a.si + dy * a.co; if (Math.abs(ly - lo) > 2.6) continue;
      const pv = p.vx * a.co + p.vy * a.si, back = a.len / 2 + 2.5 + Math.max(0, pv - a.v) * 2.8;
      if (lx > -back && lx < a.len / 2 + 6) return false;
    }
    for (const b of R.intr) if (b !== a && Math.hypot(b.x - a.x, b.y - a.y) < 14 && Math.abs(b.z - a.z) < 2.5) return false;
    return true;
  }
  function plan(a, players, dt) {
    const l = a.lane, P = a.P, O = outsOf(l), nx = a.nx >= 0 ? O[a.nx] : null, rem = l.u1 - a.u, onT = !!(a.tp && a.u < l.u0), v = Math.max(0, a.v);
    const fug = a.esc === 2, kc = fug ? 2.3 : 1;   // fugindo: curva com a aderência do Uno com escada
    let vt = fug ? 92 : l.v * P.drv;
    if (onT) vt = Math.min(vt, a.tp.vmax * (0.85 + 0.25 * P.agg) * kc);
    if (a.c) {   // carro de verdade: freia antes da curva que vê à frente (também as da própria rua)
      const hs = [], ds = []; for (let s = 0; s <= 48; s += 6) { hs.push(routeAt(a, s, 0, Q2).h); ds.push(s); } vt = Math.min(vt, curveSpeed(hs, ds, v, P));
    }
    if (nx && !nx.merge && rem < 110) vt = Math.min(vt, Math.sqrt((turnOf(l, nx.lane).vmax * kc) ** 2 + 2 * P.B * 0.9 * Math.max(0, rem)));
    let acc = idm(v, vt, 1e9, 0, P), why = '', ob = null, obG = 1e9, stopL = false;
    const con = (g, lv, w, o) => { const q = idm(v, vt, g, lv, P); if (q < acc) { acc = q; why = w; ob = o; obG = g; } };
    // o da frente na mesma faixa (pulando quem está na outra metade da pista), ou o primeiro da próxima
    const C = l.cars, B = a.byp, my = B ? -B.W : latOf(a), skip = o => B && o === B.b && (!a.c || Math.abs(a.off - bo(B, a.u)) < 1);
    if (B && a.u < B.uf) vt = Math.min(vt, 3.5 + 2.5 * P.agg);
    let found = false;
    for (let i = a.ix + 1; i < C.length; i++) {
      const b = C[i], g = b.u - a.u - (a.len + b.len) / 2; if (g > 160) break;
      if (skip(b)) continue;
      if (Math.abs(latOf(b) - my) > 2.9 && !(B && b === B.b)) continue;
      con(g, Math.max(0, b.v), 'car', b); found = true; break;
    }
    if (!found && nx && rem < 110) {
      const n2 = nx.lane, t0 = nx.merge ? l.merge.u : n2.u0 - turnOf(l, n2).L, back = nx.merge ? 10 + v * 0.8 : 1;
      let b = null; for (const c of n2.cars) if (c !== a && c.u >= t0 - back && (!b || c.u < b.u)) b = c;
      if (b) con(rem + (b.u - t0) - (a.len + b.len) / 2, Math.max(0, b.v), 'car', b);
    }
    // fim da faixa: semáforo, PARE, rotatória, sem saída, esperar quem vem de frente para virar à esquerda
    const N = l.to, line = () => { stopL = true; con(rem + P.s0 - 1.6, 0, 'line', null); };
    if (!nx && !l.merge) line();
    else if (N.id >= 0 && l.rec && !onT && rem < 120 && !fug) {
      let stop = false;
      if (N.ctrl === 'sinal') {
        const s = lightOf(N, l.rec.grp, R.clock);
        stop = s === 2 || (s === 1 && rem > v * v / (2 * (P.B + 0.8)) + 1.5);
        if (!stop && nx && nx.dh < -0.5 && !nx.uturn && rem < 30) for (const m of oppOf(l)) {   // vai virar à esquerda: quem vem de frente passa antes
          for (const b of m.cars) { const r2 = m.u1 - b.u; if (r2 > -2 && r2 < 45 && b.v > 1.5 && r2 / b.v < 4.5) { const O2 = outsOf(m), n3 = b.nx >= 0 ? O2[b.nx] : null; if (!n3 || n3.dh > -0.5) { stop = true; break; } } }
          if (stop) break;
        }
      } else if ((N.ctrl === 'pare' && l.rec.stop) || (N.ctrl === 'rot' && !l.e.o.rot)) {
        if (!a.ok) {
          if (rem < 3 && v < 0.7) { a.w += dt; if ((a.w > 0.5 + (1 - P.agg) * 0.5 || N.ctrl === 'rot') && (nodeFree(N, a) || a.w > 6)) a.ok = true; }
          else if (N.ctrl === 'rot' && rem < 14 && nodeFree(N, a)) a.ok = true;
          stop = !a.ok;
        }
      }
      if (stop) line();
    }
    // dois indo para a mesma faixa por caminhos diferentes (ex.: um vira à direita e o da frente vira à esquerda):
    // passa primeiro quem chega antes; o outro espera (com memória, para não ficar trocando de ideia)
    if (nx && !nx.merge && !onT && rem < 40 && N.id >= 0 && !fug) {
      const n2 = nx.lane, da = rem + turnOf(l, n2).L, ta = da / Math.max(v, 2); let yb = null;
      for (const m of insOf(N)) {
        if (m === l) continue; const Om = outsOf(m);
        for (const b of m.cars) {
          const rb = m.u1 - b.u; if (rb < -0.5 || rb > 40) continue;
          const nb = b.nx >= 0 ? Om[b.nx] : null; if (!nb || nb.lane !== n2) continue;
          const db = rb + turnOf(m, n2).L, tb = db / Math.max(b.v, 2);
          if (tb + (b.id < a.id ? -1e-3 : 1e-3) < ta + (a.yb === b ? 0.6 : 0)) {
            yb = b; const g = da - db - (a.len + b.len) / 2;
            if (g > P.s0 + 1) con(g, Math.max(0, b.v), 'car', b); else line();
          }
        }
      }
      a.yb = yb;
      // não entra no cruzamento se não couber do outro lado (fila parada): espera na faixa de retenção
      if (rem < 25) { let lb = null; for (const b of n2.cars) if (b !== a && (!lb || b.u < lb.u)) lb = b; if (lb && lb.u - lb.len / 2 - n2.u0 < a.len + 2.5 && lb.v < 3) line(); }
    }
    // jogadores e carros fora da faixa (batidos, contornando) no corredor à frente
    const co = a.co, si = a.si, hw = 1.05;
    for (const p of players) {
      const dx = p.x - a.x, dy = p.y - a.y; if (dx * dx + dy * dy > 2500 || Math.abs((p.z || 0) - a.z) > 2.5) continue;
      if (skip(p)) continue;
      const lx = dx * co + dy * si, ly = -dx * si + dy * co;
      if (lx > 0 && lx < 50 && Math.abs(ly) < hw + (p.s ? p.s.hw : 0.95) + 0.25) {
        const pv = p.vx * co + p.vy * si, g = lx - a.len / 2 - (p.s ? p.s.hl : 2.2);
        con(g, Math.max(0, pv), 'player', p);
        if (g < 7 && v - pv > 3.5 && v > 4) horn(a, 0.8);                  // fechou na frente: buzina comprida
      }
    }
    for (const b of R.intr) {
      if (b === a || skip(b)) continue;
      const dx = b.x - a.x, dy = b.y - a.y; if (dx * dx + dy * dy > 2500 || Math.abs(b.z - a.z) > 2.5) continue;
      const lx = dx * co + dy * si, ly = -dx * si + dy * co;
      const ch = Math.abs(Math.cos(b.h - a.h)), sh = Math.abs(Math.sin(b.h - a.h));   // tamanho dele visto daqui (atravessado ocupa mais)
      if (lx > 0 && lx < 50 && Math.abs(ly) < hw + sh * b.len / 2 + ch * 0.95 + 0.3) con(lx - a.len / 2 - ch * b.len / 2 - sh * 0.95, Math.max(0, b.v * Math.cos(b.h - a.h)), 'car', b);
    }
    if (a.stun > 0 || a.shock > 0) acc = Math.min(acc, -P.B - 2);
    // parado atrás de algo que não anda
    const blocked = (why === 'car' || why === 'player') && obG < 14 && v < 1.2 && !(stopL && rem < obG + 25) && (why === 'player' ? Math.hypot(ob.vx, ob.vy) < 1 : stuckish(ob));
    a.blkT = blocked ? a.blkT + dt : 0;
    if (blocked && a.blkT > P.pat && (why === 'player' || P.agg > 0.25)) horn(a, 0.35 + P.agg * 0.5);
    // contornar: muda de faixa se houver outra no mesmo sentido; senão usa a mão contrária quando está livre
    if (blocked && a.blkT > P.pat + 1.2 && !a.byp && !a.lc && rem > 18) {
      if (l.n > 1) a.lcT = 0;
      else if (!l.ow && !l.e.K.med && !onT && oncomingFree(a, Math.max(35, obG + 25), players)) {
        // caminho em S pela distância: chega ao meio da outra mão antes da traseira do obstáculo, passa, volta
        const obR = a.u + a.len / 2 + obG, obF = obR + (why === 'car' ? ob.len : 4.4), ue = obR - a.len / 2 - 0.6;
        a.byp = { b: ob, W: l.lw, us: Math.min(a.u, ue - 3), ue, uf: obF + a.len / 2 + 1.5, ur: obF + a.len / 2 + 14, bl0: a.bl, back: !!a.c && ue - a.u < 6 };
      }
    }
    if (B) {
      if (a.u > B.ur || rem < 8) a.byp = null;
      else if (a.u < B.ue - 2 && !oncomingFree(a, 30, players)) a.byp = null;   // ainda nem saiu e vem gente: desiste
    }
    a.acmd = acc; a.why = why; a.ob = ob; a.vt = vt; a.nxo = nx;
  }
  // troca de faixa (MOBIL simples): vale a pena (anda mais) ou volta para a direita; seta antes, retrovisor na hora
  function laneChange(a, players, dt) {
    const l = a.lane, P = a.P;
    if (a.lc) {
      const t = a.lc.t; a.lc.T -= dt; a.lc.age += dt;
      if (t.e !== l.e || a.lane.u1 - a.u < 25 || a.lc.age > 7) { a.lc = null; return; }
      if (a.lc.T <= 0 && safeTo(a, t, players)) { const old = pose0(a); place(a, t, a.u); lat(a, old); a.lc = null; }
      return;
    }
    if ((a.lcT -= dt) > 0 || l.n < 2 || a.byp || Math.abs(a.dl) > 0.3 || a.u < l.u0 + 8 || l.u1 - a.u < 45 || (a.xl && a.xu - a.u < 120)) return;
    a.lcT = 1 + hash(a.id, a.k++) * 2;
    const L = l.e.ln[l.d > 0 ? 0 : 1], v = Math.max(0, a.v), vt = l.v * P.drv;
    const accIn = t => { let g = null; for (const b of t.cars) if (b.u > a.u && (!g || b.u < g.u)) g = b; return g ? idm(v, vt, g.u - a.u - (a.len + g.len) / 2, Math.max(0, g.v), P) : idm(v, vt, 1e9, 0, P); };
    const cur = Math.min(accIn(l), a.why === 'player' || (a.why === 'car' && stuckish(a.ob)) ? a.acmd : 9);
    let best = null, bg = 0.45 - 0.3 * P.agg;
    for (const di of [1, -1]) {
      const t = L[l.i + di]; if (!t) continue;
      const g = accIn(t) - cur + (di > 0 ? 0.25 : -0.05);
      if (g > bg) { bg = g; best = t; }
    }
    if (best) a.lc = { t: best, T: P.sigT, age: 0, side: best.i > l.i ? 1 : -1 };
  }
  // carro de verdade: volante e pedais (ou a manobra de ré quando enroscou)
  function drive(a, dt) {
    const c = a.c, v = c.body()[0], I = c.input;
    if (a.rec > 0) {
      a.rec -= dt; I.gas = 0; I.hb = 0; I.brake = 0.45; if (!behindFree(a)) { a.rec = 0; I.brake = 0; I.hb = 1; return; }
      const o = routeAt(a, 8, a.dl + a.bl, Q); steerTo(c, o.x, o.y, 8, true); return;
    }
    const Ld = clamp(K.ld0 + K.ldv * Math.abs(v), K.ld0, K.ldMax), tl = Ld / Math.max(3, v);
    const B = a.byp;
    if (B && B.back) {   // muito colado no obstáculo para sair: ré um pouco (se atrás estiver livre)
      if (B.ue - a.u >= 6.5 || !behindFree(a)) { B.back = false; B.us = a.u; }
      else { I.gas = 0; I.hb = 0; I.brake = 0.4; c.input.steer = 0; return; }
    }
    const lt = predL(a.dl, 0, tl) + (B ? bo(B, a.u + Ld) : predL(a.bl, 0, tl));
    const o = routeAt(a, Ld, a.lost ? 0 : lt, Q);
    steerTo(c, o.x, o.y, Ld);
    pedals(c, a, a.lost ? Math.min(a.acmd, idm(v, 4, 1e9, 0, a.P)) : a.acmd, dt);
    // enroscou (acelera e não sai do lugar, ou ficou de lado para a rua): dá ré um pouco, se atrás estiver livre
    a.stk = (I.gas > 0.3 && Math.abs(v) < 0.25) || (a.lost && Math.abs(a.herr) > 1.6 && Math.abs(v) < 1) ? a.stk + dt : 0;
    if (a.stk > 2 && behindFree(a)) { a.rec = 1.2 + hash(a.id, a.k++) * 0.8; a.stk = 0; }
  }
  function behindFree(a) {
    for (const b of cars) { if (b === a) continue; const dx = b.x - a.x, dy = b.y - a.y; if (dx * dx + dy * dy > 120 || Math.abs(b.z - a.z) > 2.5) continue; if (dx * a.co + dy * a.si < 0) return false; }
    return true;
  }
  // posição do carro de verdade de volta para a faixa (u ao longo do caminho, quanto está para o lado)
  function sync(a, dt) {
    const c = a.c;
    for (let it = 0; it < 3; it++) { const o = routeAt(a, 0, 0, Q), du = (c.x - o.x) * Math.cos(o.h) + (c.y - o.y) * Math.sin(o.h); a.u += clamp(du, -8, 8); if (Math.abs(du) < 0.05) break; }
    const minU = a.lane.u0 - (a.tp && a.tp.X ? a.tp.L : 0) - 3; if (a.u < minU) a.u = minU;
    const o = routeAt(a, 0, 0, Q);
    a.off = (c.x - o.x) * -Math.sin(o.h) + (c.y - o.y) * Math.cos(o.h); a.herr = wrap(c.h - o.h);
    a.lost = Math.abs(a.off - a.dl - a.bl) > 3.4 || Math.abs(a.herr) > 1.0;
    const [vx] = c.body(), dv = Math.hypot(c.vx - (a.pvx ?? c.vx), c.vy - (a.pvy ?? c.vy)); a.pvx = c.vx; a.pvy = c.vy;
    if (dv > 2.2 * Math.max(1, dt * 60)) bump(a, dv);                       // batida (mudança brusca de velocidade)
    a.v = vx; a.x = c.x; a.y = c.y; a.h = c.h; a.co = Math.cos(c.h); a.si = Math.sin(c.h);
    let z = o.z; if (T.ground) z = T.ground(c.x, c.y, a.z + 0.6) ?? o.z;
    const dd = Math.abs(vx) * dt; a.ps = dd > 0.01 ? clamp((z - a.z) / dd, -0.25, 0.25) * 0.4 + (a.ps || 0) * 0.6 : a.ps || 0;
    a.pt = a.ps + clamp((a.am || 0) * 0.004, -0.03, 0.02);
    a.z = c.z = z;
    a.ak = a.am || 0; a.rl = clamp(0.007 * vx * c.r, -0.05, 0.05);
    a.st = c.delta; a.ws += vx / c.s.R * dt;
    a.brk = c.input.brake > 0.04 && vx > 0.8 || (vx < 0.9 && c.input.hb) ? 1 : 0; a.rev = c.gear === -1 ? 1 : 0;
  }
  function bump(a, dv) {
    if (a.shock <= 0) a.hornQ = 0.5 + hash(a.id, a.k++) * 0.6;
    a.shock = 1.6 + Math.min(2.5, dv * 0.25); a.hz = 12; a.lc = null; a.byp = null;
  }
  function promote(a) {
    a.c = physCar(a, R.specs[a.m]); a.off = a.dl + a.bl; a.herr = 0; a.lost = false; a.pvx = a.pvy = undefined; a.stk = 0; a.rec = 0; a.am = 0; a.vp = undefined; a.ui = 0; R.phys.push(a);
  }
  function demote(a) {
    a.v = Math.max(0, a.c.body()[0]); a.dl = clamp(a.off - a.bl, -8, 8); a.dlv = 0; a.c = null; a.lost = false; a.rec = 0; a.rev = 0;
    const i = R.phys.indexOf(a); if (i >= 0) R.phys.splice(i, 1);
  }
  // quem vira carro de verdade: os mais perto dos jogadores (até R.max)
  function manage(players) {
    if (!R.specs || R.client || !R.max) { while (R.phys.length) demote(R.phys[0]); return; }
    const ed = a => { let e = 1e9; for (const p of players) e = Math.min(e, Math.hypot(p.x - a.x, p.y - a.y)); return e; };
    for (const a of R.phys.slice()) if (ed(a) > FAR) { if (!a.lost && Math.abs(a.herr) < 0.4 && a.rec <= 0) demote(a); else if (ed(a) > 230) respawn(a, players); }
    const cand = []; for (const a of cars) if (!a.c && a.pd < NEAR * 1.3) { let d = 1e9; for (const p of players) d = Math.min(d, Math.hypot(p.x - a.x, p.y - a.y)); if (d < NEAR) cand.push([d, a]); }
    if (!cand.length) return; cand.sort((p, q) => p[0] - q[0]);
    for (const [d, a] of cand) {
      if (R.phys.length >= R.max) {   // cheio: troca o mais longe (andando na faixa) por este, se for bem mais perto
        let w = null, wd = 0; for (const b of R.phys) { if (b.lost || b.rec > 0) continue; const e = ed(b); if (e > wd) { wd = e; w = b; } }
        if (!w || wd < d + 25) break; demote(w);
      }
      promote(a);
    }
  }
  function step(dt, players) {
    R.clock += dt; T.clock = R.clock; R.horns.length = 0;
    R.jets = cars.filter(a => a.esc === 2).map(jetOf);
    for (const a of cars) { let d = 1e9; for (const p of players) d = Math.min(d, Math.abs(p.x - a.x) + Math.abs(p.y - a.y)); a.pd = d; a.near = d < 300; }
    if (!R.client) for (const a of cars) {
      if (a.esc === 1 && a.pd < 34 && a.stun <= 0 && players.some(p => Math.abs((p.z || 0) - a.z) < 3)) { a.esc = 2; a.P = DEMON; a.lc = null; a.byp = null; a.hornCD = 0; horn(a, 0.18); a.hornQ = 0.35; }
      else if (a.esc === 2 && a.pd > 330) { a.esc = 0; a.m = UNO; a.snd = FROTA[UNO].snd; a.len = FROTA[UNO].L; a.P = persona(hash(a.id, 3), hash(a.id, 4)); nEsc--; respawn(a, players); }
    }
    if ((R.mgT -= dt) <= 0) { R.mgT = 0.2; manage(players); parkWake(players); }
    for (const l of lanes) { const C = l.cars; if (C.length > 1) C.sort((p, q) => p.u - q.u); for (let i = 0; i < C.length; i++) C[i].ix = i; }
    // fora do lugar na faixa (batido, contornando, no meio da troca de faixa, na alça colada na Expressa): os outros o
    // enxergam pela posição
    R.intr.length = 0;
    for (const a of cars) if (a.near && (a.lost || a.byp || (a.tp && a.u < a.lane.u0) || Math.abs(a.dl) > 0.5 || Math.abs(a.bl) > 0.5 || (a.lane.zones && a.lane.zones.some(z => a.u > z[0] && a.u < z[1])))) R.intr.push(a);
    // decide (só quem está perto decide a cada quadro; os longe, a cada 3)
    R.fr = (R.fr || 0) + 1;
    for (const a of cars) {
      a.hornCD -= dt; if (a.hz > 0) a.hz -= dt; if (a.shock > 0) a.shock -= dt;
      if (a.stun > 0 && !a.sw) { a.sw = 1; a.hz = 10; a.hornQ = 0.6; a.lc = null; } else if (a.stun <= 0) a.sw = 0;
      if (a.hornQ > 0 && (a.hornQ -= dt) <= 0 && hash(a.id, a.k++) < 0.4 + a.P.agg * 0.6) { a.hornCD = 0; horn(a, 0.5 + a.P.agg * 0.4); }
      const fz = a.near || ((a.id + R.fr) % 3) === 0;
      if (fz) { plan(a, players, a.near ? dt : dt * 3); laneChange(a, players, a.near ? dt : dt * 3); }
    }
    // anda: carros de verdade (física a 120 Hz) e os outros na faixa
    for (const a of R.phys) drive(a, dt);
    if (R.phys.length || R.pphys.length) {
      const PH = R.pphys.length ? R.phys.concat(R.pphys) : R.phys, n = clamp(Math.ceil(dt * 120 - 0.01), 1, 4), h = dt / n;
      for (let i = 0; i < n; i++) { for (const a of PH) a.c.step(h); if (R.hook) R.hook(PH, h); }
      for (const a of R.phys) sync(a, dt);
      for (const p of R.pphys) parkSync(p, dt);
    }
    for (const p of parked) if (p.alarm > 0) { p.alarm -= dt; p.haz = p.alarm > 0 ? 1 : 0; }
    for (const a of cars) {
      if (a.c) {
        [a.dl, a.dlv] = sLat(a.dl, a.dlv, 0, dt, 1.4, 1.2);
        if (a.byp) { const nb = bo(a.byp, a.u); a.blv = (nb - a.bl) / Math.max(dt, 1e-3); a.bl = nb; } else [a.bl, a.blv] = sLat(a.bl, a.blv, 0, dt, 1.6, 1.4);
      } else {
        a.ak += (a.acmd - a.ak) * Math.min(1, dt * 5);
        a.v = Math.max(0, a.v + a.ak * dt); if (a.v < 0.05 && a.acmd < 0) a.v = 0;
        a.u += a.v * dt;
        [a.dl, a.dlv] = sLat(a.dl, a.dlv, 0, dt, 1.4, 1.2);
        if (a.byp) { const nb = bo(a.byp, a.u); a.blv = (nb - a.bl) / Math.max(dt, 1e-3); a.bl = nb; } else [a.bl, a.blv] = sLat(a.bl, a.blv, 0, dt, 1.6, 1.4);
      }
      // passa de uma faixa para outra (os de verdade também: o u deles vem da posição)
      for (let g = 0; g < 4; g++) {
        const l = a.lane;
        if (a.u >= a.xu && a.xl) { const xl = a.xl, old = pose0(a); place(a, xl, xl.u0 + (a.u - a.xu)); lat(a, old); continue; }
        if (a.u < l.u1) break;
        const O = outsOf(l), nx = a.nx >= 0 ? O[a.nx] : null;
        if (!nx) { if (!a.c) respawn(a, players); break; }
        const old = pose0(a);
        if (nx.merge) { place(a, nx.lane, l.merge.u + (a.u - l.u1)); lat(a, old); continue; }
        const tp = turnOf(l, nx.lane), N = l.to, extra = a.u - l.u1;
        place(a, nx.lane, nx.lane.u0 - tp.L + extra); a.tp = tp; a.byp = null;
        if ((N.ctrl === 'pare' || N.ctrl === 'rot') && N.res == null) { N.res = a.id; a.rn = N; }
      }
      if (a.rn && (a.u > a.lane.u0 + 2 || a.rn.res !== a.id)) { if (a.rn.res === a.id) a.rn.res = null; a.rn = null; }
      // seta: contornando > mudando de faixa > na curva (a do cruzamento) > alça (sai/entra) > vai virar no cruzamento
      const nx = a.nxo, rem = a.lane.u1 - a.u, onT = a.tp && a.u < a.lane.u0, tv = nx && !nx.merge && Math.abs(nx.dh) > 0.5 ? Math.sign(nx.dh) : 0;
      a.sig = a.byp ? (a.u > a.byp.uf ? 1 : -1) : a.bl < -0.5 ? 1 : a.lc ? a.lc.side : Math.abs(a.dl) > 0.45 ? (a.dl > 0 ? -1 : 1) : onT ? a.tsig || 0
        : a.xl && a.xu - a.u < 80 ? 1 : a.lane.merge && rem < 70 ? -1 : tv && rem < 35 + Math.max(0, a.v) * 2.2 ? tv : 0;
      if (!onT) a.tsig = tv;
      a.haz = a.hz > 0 || (a.c && a.lost && Math.abs(a.v) < 1) ? 1 : 0;
      // parado há muito tempo e longe de todo mundo: some e reaparece em outro lugar
      a.still = Math.abs(a.v) < 0.2 && a.stun <= 0 ? a.still + dt : 0;
      if (a.still > 45 && a.pd > 260) respawn(a, players);
    }
    // os que ficaram longe dos jogadores voltam perto (a cidade parece cheia onde você está)
    if ((R.recT -= dt) <= 0 && players.length) {
      R.recT = 0.4; let n = 0;
      for (const a of cars) if (a.pd > 900 && n < 5 && !a.c) { respawn(a, players); n++; }
    }
    // pose dos que andam na faixa; os longe (fora da tela) a cada 4 quadros (cada um no seu quadro)
    for (const a of cars) if (!a.c && (a.near || ((a.id + R.fr) & 3) === 0)) {
      pose(a, a.near ? dt : 0);
      a.brk = a.ak < -0.7 || (a.v < 0.3 && a.acmd <= 0) ? 1 : 0; a.rev = 0;
    }
  }
  const pose0 = a => { const l = a.lane; return a.tp && a.u < l.u0 ? onTurn(a.tp, a.tp.L - (l.u0 - a.u), {}) : at(l, a.u, {}); };
  const lat = (a, P) => { const o = pose0(a), nx = -Math.sin(o.h), ny = Math.cos(o.h); a.dl = clamp((P.x - o.x) * nx + (P.y - o.y) * ny + a.dl, -8, 8); };
  // reaparecer: numa faixa entre 260 e 600 m de um jogador (fora da tela), com espaço livre
  let rs = 0;
  function respawn(a, players) {
    for (let t = 0; t < 30; t++) {
      const l = pickLane(hash(a.id * 7 + 1, rs++)); if (l.u1 - l.u0 < 10) continue;
      const u = l.u0 + 4 + hash(a.id, rs++) * (l.u1 - l.u0 - 8), p = at(l, u, {});
      let d = 1e9; for (const q of players) d = Math.min(d, Math.hypot(q.x - p.x, q.y - p.y));
      if (players.length && (d < 260 || d > 600)) continue;
      if (!free(l, u, 14, 14)) continue;
      if (a.rn && a.rn.res === a.id) a.rn.res = null; a.rn = null;
      if (a.c) { a.c = null; const i = R.phys.indexOf(a); if (i >= 0) R.phys.splice(i, 1); }
      if (a.esc === 2) { a.esc = 0; a.m = UNO; a.snd = FROTA[UNO].snd; a.len = FROTA[UNO].L; a.P = persona(hash(a.id, 3), hash(a.id, 4)); nEsc--; }
      else if (a.m === UNO && nEsc < 2 && hash(a.id * 13 + (a.rsp || 0), 19) < 0.05) { const fm = {}; escPaint(fm, hash(a.id, a.rsp || 0)); a.m = UNOESC; a.col = fm.hex; a.pk = fm.k; a.snd = FROTA[UNOESC].snd; a.len = FROTA[UNOESC].L; a.esc = 1; nEsc++; }
      place(a, l, u); a.rsp = (a.rsp || 0) + 1; a.v = l.v * a.P.drv * 0.8; a.ak = 0; a.stun = 0; a.dl = a.dlv = a.bl = a.blv = 0; a.byp = a.lc = null; a.hz = a.shock = 0; a.lost = false; a.rec = 0;
      a.still = 0; a.pd = d; a.near = d < 300; a.z = p.z; pose(a, 0); return;
    }
  }
  // ------------------------------------------------ online: o anfitrião manda os carros perto dos dois; o outro corrige
  function pack(players) {
    const o = [];
    for (const a of cars) { let d = 1e9; for (const p of players) d = Math.min(d, Math.abs(p.x - a.x) + Math.abs(p.y - a.y)); if (d > 520) continue; o.push(a.id, a.lane.id, Math.round(a.u * 10), Math.round(Math.max(0, a.v) * 10), Math.round(Math.max(a.stun, a.shock, 0) * 10), a.nx, a.k, Math.round((a.c ? a.off : a.dl + a.bl) * 10)); }
    return { c: Math.round(R.clock * 100), t: o, n: 8 };
  }
  function apply(m, lag) {
    R.client = true;
    const ck = m.c / 100 + lag; if (Math.abs(ck - R.clock) > 0.3) R.clock = ck; else R.clock += (ck - R.clock) * 0.2; T.clock = R.clock;
    const A = m.t, n = m.n || 7;
    for (let i = 0; i + n - 1 < A.length; i += n) {
      const a = cars[A[i]], l = lanes[A[i + 1]]; if (!a || !l) continue;
      const u = A[i + 2] / 10 + (A[i + 3] / 10) * lag;
      if (a.lane !== l) { const old = pose0(a), far = Math.hypot(old.x - at(l, u, Q).x, old.y - Q.y) > 30; place(a, l, u); if (!far) lat(a, old); }
      else a.u = Math.abs(u - a.u) > 25 ? u : a.u + (u - a.u) * 0.5;
      a.v = A[i + 3] / 10; a.stun = A[i + 4] / 10; a.nx = A[i + 5]; a.k = A[i + 6];
      if (n > 7) { const lo = A[i + 7] / 10; a.dl += (lo - a.bl - a.dl) * 0.3; }
    }
  }
  const setSpecs = s => { R.specs = s; };
  const setMax = n => { R.max = n; };
  return { cars, parked, all: cars.concat(parked), lanes, step, pack, apply, R, outsOf, turnOf, routeAt, setSpecs, setMax };
}

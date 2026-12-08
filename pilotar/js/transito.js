// PILOTAR — trânsito da cidade nova: carros nas faixas do grafo de ruas, curva pelos cruzamentos, semáforo,
// PARE, rotatória, alças do viaduto e troca de faixa. Escolhas por sorteio fixo (o mesmo nos dois aparelhos no online).
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const hash = (a, b) => { let h = Math.imul(a + 0x9e3779b9 | 0, 374761393) ^ Math.imul(b + 1 | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const CAR = 4.6;                                   // comprimento do carro (distância mínima entre centros)
const DENS = { expressa: 1 / 55, anel: 1 / 60, av: 1 / 60, orla: 1 / 70, beira: 1 / 80, rampa: 1 / 90, rua: 1 / 110, ind: 1 / 120, resid: 1 / 170, vila: 1 / 190, serra: 1 / 220, parque: 1 / 400 };
const COLS = [0xd8d8d8, 0x1a1c20, 0x8e939a, 0xf2f2f0, 0x7a1f1f, 0x1f3e6e, 0x40464e, 0xb8b0a0, 0x2f5a3a, 0xc9a227, 0x5a2a6e, 0xe0e0e0, 0x23262b, 0x9a3b1c];

export function makeTraffic(T, { count = 260, lightOf, avoid = [] } = {}) {
  const G = T.graph, edgeAt = T.edgeAt, lanes = [], Q = { x: 0, y: 0, z: 0, h: 0 }, Q2 = { x: 0, y: 0, z: 0, h: 0 };
  // ------------------------------------------------ faixas: (via, sentido, índice); i = n-1 é a da direita
  for (const e of G.edges) {
    const K = e.K, rot = e.o.rot, ow = !!(e.o.oneway || rot); e.ln = [[], []];
    let dirs = ow ? [1] : [1, -1];
    if (rot) { const q = edgeAt(e, e.L / 2), cr = (q.x - rot[0]) * q.ty - (q.y - rot[1]) * q.tx; dirs = [cr < 0 ? 1 : -1]; }   // rotatória: anti-horário na tela
    for (const d of dirs) {
      const n = ow ? K.lanes[0] + K.lanes[1] : K.lanes[d > 0 ? 0 : 1];
      let u0 = d > 0 ? e.tA : e.tB, u1 = d > 0 ? e.L - e.tB : e.L - e.tA; if (u1 < u0 + 0.5) u0 = u1 = (u0 + u1) / 2;
      const from = d > 0 ? e.a : e.b, to = d > 0 ? e.b : e.a, rec = to.ends.find(p => p.e === e && p.end === (d > 0 ? 1 : 0)) || null;
      for (let i = 0; i < n; i++) {
        const l = { id: lanes.length, e, d, i, n, off: ow ? (i - (n - 1) / 2) * K.lw : (K.med || 0) / 2 + (i + 0.5) * K.lw, u0, u1, from, to, rec, v: K.v, cars: [], outs: null, exits: null, merge: null };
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
  }
  // saídas de cada faixa num cruzamento (com o peso de cada caminho e a faixa certa da via nova)
  const outsOf = l => {
    if (l.outs) return l.outs;
    const N = l.to, o = [];
    if (l.merge) return l.outs = [{ lane: l.merge.lane, w: 1, merge: true }];
    if (N.id >= 0) {
      const h0 = at(l, l.u1, {}).h;
      for (const p of N.ends) {
        const d = p.end === 0 ? 1 : -1, L = p.e.ln[d > 0 ? 0 : 1]; if (!L.length) continue;
        const uturn = p.e === l.e && d === -l.d, h1 = at(L[0], L[0].u0, {}).h, dh = wrap(h1 - h0);
        const i = dh > 0.5 ? L.length - 1 : dh < -0.5 ? 0 : Math.min(l.i, L.length - 1);
        if (dh > 0.5 && l.i !== l.n - 1 && l.n > 1) continue;   // vira à direita só da faixa da direita
        if (dh < -0.5 && l.i !== 0 && l.n > 1) continue;         // e à esquerda só da da esquerda
        o.push({ lane: L[i], w: (uturn ? 0.001 : Math.abs(dh) < 0.5 ? 3 : dh > 0 ? 1.6 : 1.2) * (0.4 + p.e.K.v / 12), uturn });
      }
      if (o.some(c => !c.uturn)) for (const c of o) if (c.uturn) c.w = 0;
    }
    return l.outs = o.filter(c => c.w > 0);
  };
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
  const onTurn = (t, s, o) => { let i = 0; while (i < 9 && t.S[i + 1] < s) i++; const f = clamp((s - t.S[i]) / (t.S[i + 1] - t.S[i] || 1), 0, 1); o.x = t.X[i] + (t.X[i + 1] - t.X[i]) * f; o.y = t.Y[i] + (t.Y[i + 1] - t.Y[i]) * f; o.h = Math.atan2(t.Y[i + 1] - t.Y[i], t.X[i + 1] - t.X[i]); o.z = t.z0 + (t.z1 - t.z0) * s / (t.L || 1); return o; };

  // ------------------------------------------------ carros
  const W = lanes.map(l => (l.u1 - l.u0) * (DENS[l.e.kind] || 1 / 150)), Wsum = W.reduce((a, b) => a + b, 0);
  const pickLane = r => { let x = r * Wsum; for (let i = 0; i < lanes.length; i++) { x -= W[i]; if (x <= 0) return lanes[i]; } return lanes[lanes.length - 1]; };
  const free = (l, u, back = 10, ahead = 12) => l.cars.every(b => b.u < u - back || b.u > u + ahead);
  const cars = [];
  const choose = a => { const O = outsOf(a.lane); if (!O.length) { a.nx = -1; return; } let tw = 0; for (const c of O) tw += c.w; let x = hash(a.id, a.k++) * tw, i = 0; for (; i < O.length - 1; i++) { x -= O[i].w; if (x <= 0) break; } a.nx = i; a.ok = false; a.w = 0; a.xu = Infinity;
    const ex = a.lane.exits; if (ex) for (const x2 of ex) if (x2.u > a.u + 20 && hash(a.id, a.k++) < 0.4) { a.xu = x2.u; a.xl = x2.lane; break; } };
  const place = (a, l, u) => { if (a.lane) { const c = a.lane.cars, i = c.indexOf(a); if (i >= 0) c.splice(i, 1); } a.lane = l; a.u = u; a.tp = null; l.cars.push(a); choose(a); };
  for (let id = 0, tries = 0; id < count && tries < count * 40; tries++) {
    const l = pickLane(hash(7, tries * 2)), u = l.u0 + hash(9, tries * 2 + 1) * (l.u1 - l.u0); if (!free(l, u, 12, 12) || l.u1 - l.u0 < 8) continue;
    { const p = at(l, u, {}); if (avoid.some(q => Math.hypot(q[0] - p.x, q[1] - p.y) < 30)) continue; }
    const a = { id, lane: null, u: 0, v: 0, drv: 0.85 + hash(id, 3) * 0.3, col: COLS[Math.floor(hash(id, 5) * COLS.length)], stun: 0, dl: 0, k: 0, nx: 0, ok: false, w: 0, lcT: hash(id, 11) * 6, still: 0, rn: null, tp: null, x: 0, y: 0, z: 0, h: 0, co: 1, si: 0, pt: 0, near: false };
    place(a, l, u); a.v = l.v * a.drv * 0.7; cars.push(a); id++;
  }
  // pose (e a altura exata perto dos jogadores)
  const pose = a => {
    const l = a.lane, turn = a.tp && a.u < l.u0, o = turn ? onTurn(a.tp, a.tp.L - (l.u0 - a.u), Q) : at(l, a.u, Q);
    if (a.near) {   // direção pela corda de ±2 m (a polilinha tem quinas: sem isso o carro dá trancos)
      let x0 = o.x, y0 = o.y, z0 = o.z, h0 = o.h;
      if (turn) { const s = a.tp.L - (l.u0 - a.u); onTurn(a.tp, Math.min(a.tp.L, s + 1.5), Q2); const fx = Q2.x, fy = Q2.y; onTurn(a.tp, Math.max(0, s - 1.5), Q2); h0 = Math.atan2(fy - Q2.y, fx - Q2.x); }
      else { at(l, a.u + 2, Q2); const fx = Q2.x, fy = Q2.y; at(l, a.u - 2, Q2); h0 = Math.atan2(fy - Q2.y, fx - Q2.x); }
      o.x = x0; o.y = y0; o.z = z0; o.h = h0;
    }
    const nx = -Math.sin(o.h), ny = Math.cos(o.h);
    const x = o.x + nx * a.dl, y = o.y + ny * a.dl;
    let z = o.z; if (a.near && T.ground) z = T.ground(x, y, o.z + 0.6);
    a.pt = a.near && a.v > 0.5 ? clamp((z - a.z) / Math.max(0.05, Math.hypot(x - a.x, y - a.y)), -0.25, 0.25) * 0.5 + a.pt * 0.5 : a.pt * 0.9;
    a.x = x; a.y = y; a.z = z; a.h = o.h - clamp(a.dlv / Math.max(3, a.v), -0.25, 0.25); a.co = Math.cos(a.h); a.si = Math.sin(a.h);
  };
  for (const a of cars) { a.dlv = 0; pose(a); }

  // ------------------------------------------------ passo
  const R = { clock: 0, recT: 0 };
  function nodeFree(N, a) {
    if (N.res != null && N.res !== a.id) return false;
    for (const l of N.prio || (N.prio = lanes.filter(l => l.to === N && l.rec && (N.ctrl === 'rot' ? l.e.o.rot : !l.rec.stop)))) for (const b of l.cars) if (b !== a && l.u1 - b.u < 16 && l.u1 - b.u > -1 && b.v > 0.8) return false;
    return true;
  }
  function step(dt, players) {
    R.clock += dt; T.clock = R.clock;
    for (const a of cars) { let d = 1e9; for (const p of players) d = Math.min(d, Math.abs(p.x - a.x) + Math.abs(p.y - a.y)); a.pd = d; a.near = d < 300; }
    for (const l of lanes) if (l.cars.length > 1) l.cars.sort((p, q) => p.u - q.u);
    // velocidade alvo de cada carro
    for (const a of cars) {
      const l = a.lane, O = outsOf(l), nx = a.nx >= 0 ? O[a.nx] : null, rem = l.u1 - a.u;
      let vt = l.v * a.drv;
      if (a.tp && a.u < l.u0) vt = Math.min(vt, a.tp.vmax);
      // o da frente na mesma faixa, ou o primeiro da próxima
      const C = l.cars, k = C.indexOf(a); let gap = 1e9, lv = 0;
      if (k + 1 < C.length) { gap = C[k + 1].u - a.u - CAR; lv = C[k + 1].v; }
      else if (nx && rem < 90) {
        const n2 = nx.lane, t0 = nx.merge ? l.merge.u : n2.u0 - turnOf(l, n2).L;
        let b = null; for (const c of n2.cars) if (c !== a && c.u >= t0 - 1 && (!b || c.u < b.u)) b = c;
        if (b) { gap = rem + (b.u - t0) - CAR; lv = b.v; }
        if (!nx.merge) vt = Math.min(vt, Math.sqrt(turnOf(l, n2).vmax ** 2 + 6 * Math.max(0, rem)));
      }
      if (gap < 80) vt = Math.min(vt, Math.max(0, lv + (gap - 2.2 - a.v * 0.9) * 0.7));
      // fim da faixa: semáforo, PARE, rotatória, sem saída
      const N = l.to;
      if (!nx && !l.merge) vt = Math.min(vt, Math.sqrt(7 * Math.max(0, rem - 1)));
      else if (N.id >= 0 && l.rec && !(a.tp && a.u < l.u0)) {
        let stop = false;
        if (N.ctrl === 'sinal') { const s = lightOf(N, l.rec.grp, R.clock); stop = s === 2 || (s === 1 && rem > a.v * a.v / 8 + 1.5); }
        else if ((N.ctrl === 'pare' && l.rec.stop) || (N.ctrl === 'rot' && !l.e.o.rot)) {
          if (!a.ok) {
            if (rem < 3 && a.v < 0.7) { a.w += dt; if ((a.w > 0.7 || N.ctrl === 'rot') && (nodeFree(N, a) || a.w > 6)) a.ok = true; }
            else if (N.ctrl === 'rot' && rem < 14 && nodeFree(N, a)) a.ok = true;
            stop = !a.ok;
          }
        }
        if (stop) vt = Math.min(vt, Math.sqrt(7 * Math.max(0, rem - 1.2)));
      }
      // jogadores na frente (no mesmo nível)
      if (a.pd < 40) for (const p of players) {
        const dx = p.x - a.x, dy = p.y - a.y; if (dx * dx + dy * dy > 900 || Math.abs((p.z || 0) - a.z) > 2.5) continue;
        const lx = dx * a.co + dy * a.si, ly = -dx * a.si + dy * a.co;
        if (lx > 0 && lx < 26 && Math.abs(ly) < 3.2) vt = Math.min(vt, l.v * clamp((lx - 8) / 16, 0, 1));
      }
      if (a.stun > 0) { a.stun -= dt; vt = 0; }
      a.vt = vt;
    }
    // anda, troca de faixa e passa de uma faixa para outra
    for (const a of cars) {
      a.v += clamp(a.vt - a.v, -9 * dt, 2.2 * dt); if (a.v < 0) a.v = 0;
      a.u += a.v * dt;
      if (a.dl) { const s = Math.sign(a.dl), m = Math.min(Math.abs(a.dl), (0.6 + Math.abs(a.dl) * 0.8) * dt); a.dl -= s * m; a.dlv = -s * m / dt; } else a.dlv = 0;
      for (let g = 0; g < 4; g++) {
        const l = a.lane;
        if (a.u >= a.xu && a.xl) { const xl = a.xl, old = pose0(a); place(a, xl, xl.u0 + (a.u - a.xu)); lat(a, old); continue; }
        if (a.u < l.u1) break;
        const O = outsOf(l), nx = a.nx >= 0 ? O[a.nx] : null;
        if (!nx) { respawn(a, players); break; }
        const old = pose0(a);
        if (nx.merge) { place(a, nx.lane, l.merge.u + (a.u - l.u1)); lat(a, old); continue; }
        const tp = turnOf(l, nx.lane), N = l.to, extra = a.u - l.u1;
        place(a, nx.lane, nx.lane.u0 - tp.L + extra); a.tp = tp;
        if ((N.ctrl === 'pare' || N.ctrl === 'rot') && N.res == null) { N.res = a.id; a.rn = N; }
      }
      if (a.rn && (a.u > a.lane.u0 + 2 || a.rn.res !== a.id)) { if (a.rn.res === a.id) a.rn.res = null; a.rn = null; }
      // troca de faixa (na reta, longe do cruzamento): ultrapassa o lento ou volta para a direita
      if ((a.lcT -= dt) <= 0 && a.lane.n > 1 && !a.dl && a.u > a.lane.u0 + 10 && a.lane.u1 - a.u > 45) {
        a.lcT = 2 + hash(a.id, a.k++) * 6;
        const l = a.lane, L = l.e.ln[l.d > 0 ? 0 : 1], C = l.cars, k = C.indexOf(a), lead = C[k + 1], slow = lead && lead.u - a.u < 35 && lead.v < l.v * a.drv * 0.8;
        const want = slow ? [l.i + 1, l.i - 1] : l.i < l.n - 1 && hash(a.id, a.k++) < 0.3 ? [l.i + 1] : [];
        for (const i of want) { const t = L[i]; if (!t || !free(t, a.u, 12, 14)) continue; const old = pose0(a); place(a, t, a.u); lat(a, old); break; }
      }
      // parado há muito tempo e longe de todo mundo: some e reaparece em outro lugar
      a.still = a.v < 0.2 && a.stun <= 0 ? a.still + dt : 0;
      if (a.still > 45 && a.pd > 260) respawn(a, players);
    }
    // os que ficaram longe dos jogadores voltam perto (a cidade parece cheia onde você está)
    if ((R.recT -= dt) <= 0 && players.length) {
      R.recT = 0.4; let n = 0;
      for (const a of cars) if (a.pd > 900 && n < 5) { respawn(a, players); n++; }
    }
    // os longe (fora da tela) só têm a posição refeita a cada 4 quadros (cada um no seu quadro)
    R.fr = (R.fr || 0) + 1; for (const a of cars) if (a.near || ((a.id + R.fr) & 3) === 0) pose(a);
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
      place(a, l, u); a.rsp = (a.rsp || 0) + 1; a.v = l.v * a.drv * 0.8; a.stun = 0; a.dl = 0; a.still = 0; a.pd = d; a.near = d < 300; a.z = p.z; pose(a); return;
    }
  }
  // ------------------------------------------------ online: o anfitrião manda os carros perto dos dois; o outro corrige
  function pack(players) {
    const o = [];
    for (const a of cars) { let d = 1e9; for (const p of players) d = Math.min(d, Math.abs(p.x - a.x) + Math.abs(p.y - a.y)); if (d > 520) continue; o.push(a.id, a.lane.id, Math.round(a.u * 10), Math.round(a.v * 10), Math.round(a.stun * 10), a.nx, a.k); }
    return { c: Math.round(R.clock * 100), t: o };
  }
  function apply(m, lag) {
    const ck = m.c / 100 + lag; if (Math.abs(ck - R.clock) > 0.3) R.clock = ck; else R.clock += (ck - R.clock) * 0.2; T.clock = R.clock;
    const A = m.t;
    for (let i = 0; i + 6 < A.length; i += 7) {
      const a = cars[A[i]], l = lanes[A[i + 1]]; if (!a || !l) continue;
      const u = A[i + 2] / 10 + (A[i + 3] / 10) * lag;
      if (a.lane !== l) { const old = pose0(a), far = Math.hypot(old.x - at(l, u, Q).x, old.y - Q.y) > 30; place(a, l, u); if (!far) lat(a, old); }
      else a.u = Math.abs(u - a.u) > 25 ? u : a.u + (u - a.u) * 0.5;
      a.v = A[i + 3] / 10; a.stun = A[i + 4] / 10; a.nx = A[i + 5]; a.k = A[i + 6];
    }
  }
  return { cars, lanes, step, pack, apply, R, outsOf, turnOf };
}

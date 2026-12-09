// PILOTAR · capotamento. Pancada grande (de lado, ou de frente muito forte) ou o chão tombando o carro além do que a
// suspensão segura tira o carro da física plana: ele vira um corpo rígido 3D que gira em qualquer eixo, quica e
// arrasta no chão pelos cantos da carroceria, pelo teto (perfil do modelo) e pelas rodas. O pneu segura de lado e
// rola para a frente: é ele que faz o carro "tropeçar" e dar mais voltas quando escorrega de lado sobre as rodas.
// Assentou em pé nas rodas: volta para a física de sempre. Parado de lado ou de cabeça para baixo: c.flipped (o jogo
// mostra "Desvirar"; unflip() levanta o carro e põe de pé).
// Referencial do carro: x para a frente, y para a esquerda, z para cima, origem no centro de massa.
const G = 9.81, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const PROF = { z0: -2.3, dz: 4.6 / 6, top: [0.95, 1.05, 1.32, 1.36, 1.05, 0.92, 0.72] };

// matriz de rotação (linha a linha) do quatérnio [w, x, y, z]: mundo = M · carro
export function qmat(q, m = new Array(9)) {
  const [w, x, y, z] = q;
  m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y - w * z); m[2] = 2 * (x * z + w * y);
  m[3] = 2 * (x * y + w * z); m[4] = 1 - 2 * (x * x + z * z); m[5] = 2 * (y * z - w * x);
  m[6] = 2 * (x * z - w * y); m[7] = 2 * (y * z + w * x); m[8] = 1 - 2 * (x * x + y * y);
  return m;
}
const qmul = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
const qax = (x, y, z, t) => { const s = Math.sin(t / 2); return [Math.cos(t / 2), x * s, y * s, z * s]; };
function slerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1; if (d < 0) { d = -d; s = -1; }
  if (d > 0.9995) { const r = a.map((v, i) => v + (s * b[i] - v) * t), l = Math.hypot(...r); return r.map(v => v / l); }
  const th = Math.acos(d), k0 = Math.sin((1 - t) * th) / Math.sin(th), k1 = s * Math.sin(t * th) / Math.sin(th);
  return a.map((v, i) => v * k0 + b[i] * k1);
}
const smooth = t => t * t * (3 - 2 * t);

// pontos de contato: as 4 rodas (tipo 1, e o ombro do pneu: tipo 2) e a carroceria em 5 seções (teto pelo perfil do modelo, cintura, soleira;
// a lateral é reta da soleira à cintura: de lado, o carro fica deitado na porta)
function points(c) {
  const S = c.s, h = S.h, t = (S.tw || 1.6) / 2, hl = S.hl, hw = S.hw, P = c.prof || PROF, n = P.top.length, out = [];
  for (const [x, y] of [[S.a, t], [S.a, -t], [-S.b, t], [-S.b, -t]]) out.push([x, y, -h - 0.02, 1], [x, y + Math.sign(y) * 0.13, -h + 0.07, 2]);   // (e o ombro de fora do pneu)
  for (const f of [0, 0.25, 0.5, 0.75, 1]) {
    const k = f * (n - 1), k0 = Math.min(n - 2, k | 0), top = P.top[k0] + (P.top[k0 + 1] - P.top[k0]) * (k - k0);
    const x = clamp(P.z0 + k * P.dz, -hl, hl), wt = f > 0.1 && f < 0.9 ? hw * 0.78 : hw * 0.9;
    for (const s of [1, -1]) { out.push([x, s * wt, top - h - 0.02, 0]); out.push([x, s * hw, Math.min(top - 0.3, 0.62) - h, 0]); out.push([x, s * hw, 0.3 - h, 0]); }
  }
  return out;
}

// entra no capotamento (ou, se já estiver, soma o giro): wr = giro de rolagem, wp = de arfagem (rad/s, no carro)
export function tumbleStart(c, wr = 0, wp = 0) {
  if (c.tb) { const m = qmat(c.tb.q); c.tb.wx += m[0] * wr + m[1] * wp; c.tb.wy += m[3] * wr + m[4] * wp; c.r += m[6] * wr + m[7] * wp; c.tb.fix = 0; return; }
  const S = c.s, q = qmul(qmul(qax(0, 0, 1, c.h), qax(0, 1, 0, -Math.atan(c.pit || 0))), qax(1, 0, 0, Math.atan(c.rol || 0))), m = qmat(q);
  const bx = (c.vrol || 0) + wr, by = -(c.vpit || 0) + wp, L = 2 * S.hl, W = 2 * S.hw;
  c.r += m[6] * bx + m[7] * by;
  const pts = c._tbp || (c._tbp = points(c));
  c.tb = { q, m, wx: m[0] * bx + m[1] * by, wy: m[3] * bx + m[4] * by, cz: (c.z || 0) + S.h + 0.01, pts, I: [S.m * (W * W + 1.7) / 12, S.m * (L * L + 1.7) / 12, S.iz],
    pen: new Float64Array(pts.length), rw: new Float64Array(pts.length * 3), cd: new Float32Array(pts.length), jn: new Float64Array(pts.length),
    t: 0, ok: 0, still: 0, fix: 0, bang: 0, scr: 0, sp: null, up: 1 };
  c.vz = c.vz || 0; c.flipped = false;
}

// desvirar: levanta, gira de volta para em pé (mesmo rumo) e solta um pouco acima do chão
export function unflip(c) {
  const T = c.tb; if (!T || T.fix) return;
  Object.assign(T, { fix: 1e-6, q0: T.q.slice(), q1: qax(0, 0, 1, c.h), z0: T.cz, wx: 0, wy: 0, still: 0, ok: 0 });
  c.vx = c.vy = c.vz = c.r = 0; c.flipped = false;
}

// pancada (impulso no mundo, N·s): grande de lado faz o lado da batida subir; de frente/trás muito forte, a traseira/frente levanta
export function knock(c, jx, jy, kind) {
  if (!c.canRoll) return;
  const M = c.s.m, ch = Math.cos(c.h), sh = Math.sin(c.h), dvf = (jx * ch + jy * sh) / M, dvl = (-jx * sh + jy * ch) / M;
  const el = Math.abs(dvl) - (kind === 'car' ? 6 : 10), ef = Math.abs(dvf) - 15;
  let wr = el > 0 ? -Math.sign(dvl) * el * 0.3 : 0, wp = ef > 0 ? -Math.sign(dvf) * ef * 0.1 : 0;
  if (Math.hypot(wr, wp) < 0.7) return;   // (pouco: fica só no balanço da suspensão)
  wr *= 0.85 + Math.random() * 0.3; wp *= 0.85 + Math.random() * 0.3;
  wr += wp * (Math.random() - 0.5) * 0.3; wp += wr * (Math.random() - 0.5) * 0.25;
  const fresh = !c.tb; tumbleStart(c, wr, wp);
  if (!fresh) return;
  // gira em volta das rodas que ficam no chão (o centro de massa sobe junto), não em volta do próprio centro
  const S = c.s, m = c.tb.m, px = Math.abs(wp) > 0.3 ? (wp > 0 ? S.a : -S.b) : 0, py = Math.abs(wr) > 0.3 ? (wr < 0 ? 1 : -1) * (S.tw || 1.6) / 2 : 0;
  const rx = -px, ry = -py, rz = S.h, bx = wp * rz, by = -wr * rz, bz = wr * ry - wp * rx;   // ω × (centro − apoio)
  c.vx += m[0] * bx + m[1] * by + m[2] * bz; c.vy += m[3] * bx + m[4] * by + m[5] * bz; c.vz += m[6] * bx + m[7] * by + m[8] * bz;
}

const V = [0, 0, 0], RN = [0, 0, 0], U = [0, 0, 0];
const cross = (a, b, o) => { const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0]; o[0] = x; o[1] = y; o[2] = z; return o; };
// inércia⁻¹ no mundo aplicada a u (gira para o carro, divide, volta)
function iinv(T, u, o) {
  const m = T.m, I = T.I, bx = (m[0] * u[0] + m[3] * u[1] + m[6] * u[2]) / I[0], by = (m[1] * u[0] + m[4] * u[1] + m[7] * u[2]) / I[1], bz = (m[2] * u[0] + m[5] * u[1] + m[8] * u[2]) / I[2];
  o[0] = m[0] * bx + m[1] * by + m[2] * bz; o[1] = m[3] * bx + m[4] * by + m[5] * bz; o[2] = m[6] * bx + m[7] * by + m[8] * bz; return o;
}
// massa efetiva no ponto r ao longo de d
function keff(T, M, r, d) { cross(r, d, RN); iinv(T, RN, U); cross(U, r, RN); return 1 / M + RN[0] * d[0] + RN[1] * d[1] + RN[2] * d[2]; }
function push(c, T, r, jx, jy, jz) {
  const M = c.s.m; c.vx += jx / M; c.vy += jy / M; c.vz += jz / M;
  V[0] = jx; V[1] = jy; V[2] = jz; cross(r, V, RN); iinv(T, RN, U); T.wx += U[0]; T.wy += U[1]; c.r += U[2];
}
function velAt(c, T, r) { V[0] = c.vx + T.wy * r[2] - c.r * r[1]; V[1] = c.vy + c.r * r[0] - T.wx * r[2]; V[2] = c.vz + T.wx * r[1] - T.wy * r[0]; return V; }

export function tumbleStep(c, dt) {
  const T = c.tb, S = c.s, M = S.m, inp = c.input;
  T.t += dt; c.t += dt;
  // motor solto: com as rodas no ar ele sobe de giro com o acelerador
  c.thr += clamp(inp.gas - c.thr, -20 * dt, 4 * dt); c.brk = inp.brake;
  c.rpm += ((S.idle || 900) + c.thr * ((S.rpmHi || 6500) - (S.idle || 900)) * 0.85 - c.rpm) * Math.min(1, dt * 3);
  c.wheelSpin += c.thr * 40 * dt; c.slipF = c.slipR = c.spin = 0; c.ax = c.ay = 0; c.latUse = 0; c.jet = 0;
  // chão: plano pela altura sob o centro e a inclinação em volta
  let g0 = 0, gx = 0, gy = 0;
  if (c.ground) { const zr = T.cz + 0.5; g0 = c.ground(c.x, c.y, zr); gx = (c.ground(c.x + 0.6, c.y, zr) - g0) / 0.6; gy = (c.ground(c.x, c.y + 0.6, zr) - g0) / 0.6; }
  const nl = Math.hypot(gx, gy, 1), N = [-gx / nl, -gy / nl, 1 / nl];
  if (T.fix) {   // desvirando
    T.fix = Math.min(1, T.fix + dt / 1.1); const k = smooth(T.fix);
    T.q = slerp(T.q0, T.q1, k); T.cz = T.z0 + (g0 + S.h + 0.45 - T.z0) * smooth(Math.min(1, T.fix * 1.6));
    c.vx = c.vy = c.vz = c.r = T.wx = T.wy = 0; qmat(T.q, T.m); c.z = T.cz - S.h;
    if (T.fix >= 1) { T.fix = 0; T.t = 0; }
    return;
  }
  c.vz -= G * dt;
  const m = qmat(T.q, T.m), P = T.pts, n = P.length, rw = T.rw, pen = T.pen;
  let maxPen = 0, wheels = 0, scr = 0;
  for (let i = 0; i < n; i++) {
    const p = P[i], x = m[0] * p[0] + m[1] * p[1] + m[2] * p[2], y = m[3] * p[0] + m[4] * p[1] + m[5] * p[2], z = m[6] * p[0] + m[7] * p[1] + m[8] * p[2];
    rw[i * 3] = x; rw[i * 3 + 1] = y; rw[i * 3 + 2] = z;
    pen[i] = (g0 + gx * x + gy * y - (T.cz + z)) / nl;   // (distância ao plano do chão)
    T.jn[i] = 0; T.cd[i] -= dt;
    if (pen[i] > maxPen) maxPen = pen[i];
    if (p[3] === 1 && pen[i] > -0.04) wheels++;
  }
  const r = [0, 0, 0], F = [0, 0, 0], L = [0, 0, 0];
  for (let it = 0; it < 4; it++) for (let i = 0; i < n; i++) {
    if (pen[i] < -0.005) continue;
    r[0] = rw[i * 3]; r[1] = rw[i * 3 + 1]; r[2] = rw[i * 3 + 2];
    const v = velAt(c, T, r), vn = v[0] * N[0] + v[1] * N[1] + v[2] * N[2], kind = P[i][3], wheel = kind === 1;
    if (it === 0 && !kind && -vn > 3 && T.cd[i] <= 0) {   // pancada da carroceria no chão: amassa e barulho
      T.cd[i] = 0.3; T.bang = Math.max(T.bang, -vn);
      if (c.onHit3) c.onHit3(P[i][0], P[i][1], P[i][2], -(m[0] * N[0] + m[3] * N[1] + m[6] * N[2]), -(m[1] * N[0] + m[4] * N[1] + m[7] * N[2]), -(m[2] * N[0] + m[5] * N[1] + m[8] * N[2]), -vn);
    }
    if (it < 3) {   // normal (quique só na primeira passada; um pouco de empurrão para fora se afundou)
      const e = it === 0 && -vn > 2 ? (wheel ? 0.1 : 0.18) : 0, bias = it === 0 && pen[i] > 0.04 ? Math.min(pen[i] - 0.04, 0.08) * 5 : 0, dv = -vn * (1 + e) + bias;
      if (dv <= 0) continue;
      const j = dv / keff(T, M, r, N); T.jn[i] += j; push(c, T, r, j * N[0], j * N[1], j * N[2]);
      continue;
    }
    // atrito (com a força normal que o ponto levou neste passo)
    const jn = T.jn[i]; if (jn <= 0) continue;
    const vt = [v[0] - vn * N[0], v[1] - vn * N[1], v[2] - vn * N[2]];
    if (wheel) {   // pneu: rola para a frente (freio segura), segura de lado
      F[0] = m[0]; F[1] = m[3]; F[2] = m[6]; const fn = F[0] * N[0] + F[1] * N[1] + F[2] * N[2]; F[0] -= fn * N[0]; F[1] -= fn * N[1]; F[2] -= fn * N[2];
      const fl = Math.hypot(F[0], F[1], F[2]); if (fl < 0.2) continue; F[0] /= fl; F[1] /= fl; F[2] /= fl; cross(N, F, L);
      for (const [d, mu] of [[F, 0.03 + 0.8 * c.brk], [L, 0.95 * (c.surface || 1)]]) {
        const vd = vt[0] * d[0] + vt[1] * d[1] + vt[2] * d[2], j = clamp(-vd / keff(T, M, r, d), -mu * jn, mu * jn);
        push(c, T, r, j * d[0], j * d[1], j * d[2]);
      }
    } else {   // lata e vidro arrastando (ou o pneu de lado)
      const s = Math.hypot(vt[0], vt[1], vt[2]); if (s < 1e-4) continue;
      const d = [vt[0] / s, vt[1] / s, vt[2] / s], j = Math.min(s / keff(T, M, r, d), (kind ? 0.8 : 0.5) * jn);
      push(c, T, r, -j * d[0], -j * d[1], -j * d[2]);
      if (s > 3 && !kind) { scr = Math.max(scr, s); if (Math.random() < 0.3) T.sp = [c.x + r[0], c.y + r[1], T.cz + r[2], vt[0], vt[1], s]; }
    }
  }
  T.scr = Math.max(T.scr * Math.exp(-dt * 8), scr);
  // afundou: corrige a posição (sem somar velocidade)
  if (maxPen > 0.01) { const k = (maxPen - 0.01) * 0.3; c.x += N[0] * k; c.y += N[1] * k; T.cz += N[2] * k; }
  // integra
  const ad = 1 - 0.12 * dt, ld = 1 - 0.015 * dt;
  T.wx *= ad; T.wy *= ad; c.r *= ad; c.vx *= ld; c.vy *= ld;
  c.x += c.vx * dt; c.y += c.vy * dt; T.cz += c.vz * dt;
  const w = [0, T.wx * dt / 2, T.wy * dt / 2, c.r * dt / 2], dq = qmul(w, T.q);
  const q = T.q; for (let k = 0; k < 4; k++) q[k] += dq[k]; const ql = Math.hypot(...q); for (let k = 0; k < 4; k++) q[k] /= ql;
  qmat(q, m);
  // rumo para o resto do jogo (colisão plana, câmera): a frente projetada no chão (em pé no nariz, fica o último)
  if (Math.hypot(m[0], m[3]) > 0.25) { const a = Math.atan2(m[3], m[0]); c.h += Math.atan2(Math.sin(a - c.h), Math.cos(a - c.h)); }
  c.z = T.cz - S.h; T.up = m[8];
  c.beta = T.scr > 0.5 ? clamp(T.scr / 8, 0, 1.2) : 0;
  // de pé nas rodas e sossegado: volta para a física de sempre
  const spin = Math.hypot(T.wx, T.wy);
  if (m[8] > 0.93 && wheels >= 3 && spin < 1 && Math.abs(c.vz) < 1.5) T.ok += dt; else T.ok = 0;
  if (T.ok > 0.12 && T.t > 0.3) { tumbleEnd(c); return; }
  // parado de lado ou de cabeça para baixo: pode desvirar
  if (Math.hypot(c.vx, c.vy) < 0.7 && spin + Math.abs(c.r) < 0.7 && Math.abs(c.vz) < 0.7) T.still += dt; else T.still = 0;
  if (T.still > 0.8 && m[8] > 0.85) { tumbleEnd(c); return; }   // (quase em pé, escorado em algo: assenta)
  c.flipped = T.still > 1;
}

export function tumbleEnd(c) {
  const S = c.s, bv = c.vx * Math.cos(c.h) + c.vy * Math.sin(c.h);
  c.tb = null; c.flipped = false; c.pit = c.rol = c.vpit = c.vrol = 0;
  if (c.ground) c.settle(); else { c.z = 0; c.vz = 0; }
  c.wF = c.wR = bv / (S.R || 0.33);   // (rodas girando com o chão: sem tranco de pneu travado)
}

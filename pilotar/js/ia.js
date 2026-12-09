// PILOTAR — IA de direção dos carros comuns. Perto dos jogadores cada carro do trânsito vira um carro de verdade
// (a mesma física dos carros da garagem: motor, câmbio, pneus, freios e peso) e a IA só mexe no volante e nos
// pedais, como uma pessoa: segue a faixa olhando à frente, freia para o carro da frente com distância de segurança,
// acelera devagar, freia de leve antes das curvas e para na faixa de retenção.
// Os números (ganhos do volante e dos pedais, tempo de reação, distâncias) foram ajustados e conferidos no treino:
// a cidade inteira simulada sem tela (tools/treino-ia.mjs), medindo batidas, saídas da faixa, sinal vermelho e tranco.
import { Car, AIDS } from './physics.js?v=5.0';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
// parâmetros (conferidos no treino: tools/treino-ia.mjs)
export const K = {
  ld0: 4.2, ldv: 0.5, ldMax: 20,     // olhar à frente (m): base + por m/s
  kr: 0.06,                           // amortece a guinada (volante não "caça")
  ga: 0.2, gv: 0.012, gi: 0.35,       // pedal do acelerador: por m/s², por m/s (vencer o arrasto) e integral
  bk: 8.5,                            // freio: m/s² por pedal inteiro
  alat: 2.9,                          // aceleração lateral nas curvas (m/s²) de um motorista calmo
};

// personalidade (fixa por carro): agg 0 = calmo, 1 = apressado
export function persona(r1, r2) {
  const agg = Math.pow(r1, 1.5);
  return {
    agg, drv: 0.86 + 0.2 * r2 + 0.12 * agg,            // quanto do limite da via ele usa
    T: 1.55 - 0.65 * agg, s0: 2.6 - 0.9 * agg,          // tempo e distância de segurança
    A: 1.2 + 1.3 * agg, B: 2.1 + 1.1 * agg,             // aceleração e freada confortáveis
    alat: K.alat * (0.9 + 0.45 * agg), pat: 3.6 - 2.4 * agg, sigT: 1.7 - 0.7 * agg + 0.5 * r2,   // paciência e tempo de seta antes de mudar
  };
}
// IDM (modelo do motorista inteligente): aceleração para a velocidade desejada vt, com um obstáculo a `gap`
// metros andando a `lv` m/s (o carro da frente, a faixa de retenção com sinal fechado, um jogador parado)
export function idm(v, vt, gap, lv, P) {
  let a = vt > 0.3 ? P.A * (1 - Math.pow(Math.min(v / vt, 1.6), 4)) : -P.B;
  a = Math.max(a, -(P.B + 1.2));
  if (gap < 250) {
    const ss = P.s0 + Math.max(0, v * P.T + v * (v - lv) / (2 * Math.sqrt(P.A * P.B)));
    a -= P.A * (ss / Math.max(gap, 0.2)) ** 2;
  }
  return clamp(a, -9.5, P.A);
}
// velocidade boa para a curva que vem: rumo nos pontos à frente (os ângulos mudando = curva)
export function curveSpeed(hs, ds, v, P) {
  let vt = 99;
  for (let i = 1; i < hs.length; i++) {
    const k = Math.abs(wrap(hs[i] - hs[i - 1])) / Math.max(1, ds[i] - ds[i - 1]);
    if (k < 1e-3) continue;
    const vc = Math.sqrt(P.alat / k), d = Math.max(0, ds[i - 1] - 3);
    vt = Math.min(vt, Math.sqrt(vc * vc + 2 * P.B * 0.8 * d));
  }
  return vt;
}
// pedais: acelerador com integral (vence arrasto e subida), freio proporcional à desaceleração pedida
export function pedals(c, a, acmd, dt) {
  const v = c.body()[0], I = c.input;
  a.am = (a.am || 0) + (((v - (a.vp ?? v)) / Math.max(dt, 1e-3)) - (a.am || 0)) * Math.min(1, dt * 6); a.vp = v;
  // parado (ou quase): segura no freio de mão (nesta física, freio com o carro parado engata a ré)
  if (v < 0.9 && acmd < (v < 0.3 ? 0.15 : -0.2)) { I.gas = 0; I.brake = 0; I.hb = 1; a.ui = Math.max(0, (a.ui || 0) * 0.9); return; }
  I.hb = 0;
  if (acmd > -0.35) {
    a.ui = clamp((a.ui || 0) + (acmd - a.am) * K.gi * dt, -0.15, 0.6);
    I.gas = clamp(acmd * K.ga + v * K.gv + a.ui, 0, 1); I.brake = 0;
  } else { I.gas = 0; I.brake = clamp((-acmd - 0.25) / K.bk, 0, 1); a.ui = (a.ui || 0) * 0.97; }
}
// volante: persegue o ponto (tx, ty) à frente; converte o ângulo de roda desejado em quanto girar o volante
// (o carro limita o ângulo com a velocidade: a razão esterço/volante do último passo diz quanto)
export function steerTo(c, tx, ty, Ld, back = false) {
  const co = Math.cos(c.h), si = Math.sin(c.h), dx = tx - c.x, dy = ty - c.y;
  const lx = dx * co + dy * si, ly = -dx * si + dy * co, L = c.s.a + c.s.b;
  let d = Math.atan2(2 * L * ly / Math.max(1, lx * lx + ly * ly), 1);
  if (back) d = -d;
  const v = c.body()[0]; d -= K.kr * (c.r - v * Math.tan(d) / L) * (back ? -1 : 1);
  const dm = Math.abs(c.steer) > 0.04 ? clamp(Math.abs(c.delta / c.steer), 0.05, c.s.steerMax) : c.s.steerMax * 0.6;
  c.input.steer = clamp(d / dm, -1, 1);
  return Math.abs(Math.atan2(ly, lx));
}
// carro comum vira carro de verdade (física completa no plano; a altura da rua vem de fora)
export function physCar(a, spec) {
  const c = new Car(1000 + a.id, a.x, a.y, a.h, spec); c.aid = AIDS.conforto; c.assist = 0; c.warm(true); c.z = a.z || 0;
  const v = a.v || 0; c.vx = v * Math.cos(a.h); c.vy = v * Math.sin(a.h); c.wF = c.wR = v / spec.R;
  const B = spec.box; let g = 1;
  for (let k = 1; k <= B.r.length; k++) { const rpm = v / spec.R * B.r[k - 1] * B.fd * 9.549; if (rpm > spec.idle + 900) g = k; }
  c.gear = g; c.rpm = Math.max(spec.idle, v / spec.R * B.r[g - 1] * B.fd * 9.549);
  c.input = { gas: 0, brake: 0, steer: 0, hb: 0 };
  return c;
}

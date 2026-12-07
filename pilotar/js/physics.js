// Física do carro (vista de cima, plano x/y em metros).
// Modelo bicicleta com pneus de curva com pico e queda (o pneu perde aderência depois do limite,
// e é isso que sustenta o drift), círculo de atrito na traseira (acelerar tira aderência lateral:
// a traseira sai no acelerador), patinação das rodas, transferência de carga e freio de mão.
// Pneus com temperatura (superfície e miolo) e desgaste opcional: frio escorrega, na janela ideal agarra,
// superaquecido perde aderência e solta fumaça. Assistências: controle de tração, ESP e ABS por modo.

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const G = 9.81, AMB = 28;                              // gravidade, temperatura do ar/asfalto (°C)
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Modos de assistência (como o seletor de modos de um carro de verdade):
// tc = patinação permitida (null = controle de tração desligado), tcLat = quanto ele protege a aderência lateral,
// esp = força do controle de estabilidade, espBeta = ângulo de deriva tolerado, abs = freio sem travar as rodas
export const AIDS = {
  conforto: { id: 'conforto', name: 'Conforto', tc: 0.12, tcLat: 1, esp: 1, espBeta: 0.15, abs: true },
  esporte: { id: 'esporte', name: 'Esporte', tc: 0.3, tcLat: 0.8, esp: 0.5, espBeta: 0.24, abs: true },
  drift: { id: 'drift', name: 'Drift', tc: null, tcLat: 0, esp: 0, espBeta: 9, abs: true },
  off: { id: 'off', name: 'Desligado', tc: null, tcLat: 0, esp: 0, espBeta: 9, abs: false },
};
export const AID_ORDER = ['conforto', 'esporte', 'drift', 'off'];
// aderência de um pneu: frio escorrega, janela ideal 85-110 °C (miolo), superaquecido perde; superfície derretida
// escorrega um pouco; gasto perde aderência (e muito no fim)
// (pneu de drift: feito para trabalhar quente, só superaquece bem mais tarde)
export const tireGrip = (w, S = {}) => {
  const T = w.tc, th = S.tHot || 110, cold = 0.84 + 0.16 * sm(AMB, 85, T), hot = 1 - 0.2 * sm(th, th + 55, T);
  const surf = 1 - (S.surfK ?? 0.08) * sm(230, 350, w.ts), wear = 1 - 0.25 * Math.pow(w.wear, 1.6) - 0.35 * sm(0.85, 1, w.wear);
  return cold * hot * surf * wear;
};
// quanto a superfície do pneu está fumegando (0 = nada; começa ~140 °C, forte acima de ~260 °C)
export const tireSmoke = w => sm(140, 270, w.ts);

export const SPEC = {
  m: 1430, iz: 2250, a: 1.30, b: 1.15, h: 0.46,      // massa, inércia, CG→eixos, altura do CG
  mu: 1.18, muRear: 1.06,                             // aderência (pneus de rua: traseira larga segura bem)
  bF: 8.5, bR: 10.5, c: 1.62, cR: 1.45,                // curva do pneu: pico ~9-10°, cai para ~70% em 45° (traseira ~85%)
  power: 205000, fLow: 11200,                         // potência e força máxima nas rodas (patina em 1ª/2ª)
  drag: 0.42, roll: 14,
  steerMax: 0.62, steerRate: 5.5, steerBack: 8,
  gears: [13.5, 21, 29, 37, 46, 58],                  // velocidade (m/s) no corte de giro de cada marcha
  hl: 2.28, hw: 0.97, hh: 1.3,                             // meia-caixa de colisão
  drive: 'rwd', rpmLo: 1800, rpmHi: 9000, idle: 950,  // tração e faixa de giro (rpmLo = giro parado em 1ª)
  down: 4300, shiftT: 0, wheelR: 0.34,                // giro de redução, corte de força na troca (PDK = 0)
};
// Civic Type R (FL5): 2.0 turbo, tração dianteira, câmbio manual, ~62% do peso na frente
export const SPEC_TYPER = {
  m: 1430, iz: 2350, a: 1.04, b: 1.70, h: 0.48,
  mu: 1.2, muRear: 1.04, bF: 9, bR: 10, c: 1.55, cR: 1.45,
  power: 140000, fLow: 8800, drag: 0.40, roll: 14,
  steerMax: 0.6, steerRate: 5.5, steerBack: 8,
  gears: [14, 24, 33, 42, 51, 60], hl: 2.29, hw: 0.95, hh: 1.42,
  drive: 'fwd', rpmLo: 1500, rpmHi: 7000, idle: 850, down: 3600, shiftT: 0.22, wheelR: 0.33,
};

// Mercedes C63 AMG (W204): 6.2 V8 aspirado, tração traseira, pesado e com torque de sobra
export const SPEC_C63 = {
  m: 1730, iz: 2950, a: 1.30, b: 1.46, h: 0.52,
  mu: 1.1, muRear: 1.0, bF: 8, bR: 9.5, c: 1.6, cR: 1.45,
  power: 188000, fLow: 12800, drag: 0.45, roll: 16,
  steerMax: 0.6, steerRate: 5.2, steerBack: 8,
  gears: [17, 26, 36, 46, 56, 65, 75], hl: 2.3, hw: 0.95, hh: 1.44,
  drive: 'rwd', rpmLo: 1500, rpmHi: 7200, idle: 720, down: 3300, shiftT: 0.18, wheelR: 0.34,
  rpmK: 6, shiftCurve: true,                          // na troca o giro desce em curva suave enquanto a marcha entra                                            // motor grande e pesado: o giro responde mais devagar
  nLim: 3900,                                         // em ponto morto (parado na largada) a injeção segura em ~4.000 rpm
};
// "Modo drift": carros de tração traseira trocam os pneus traseiros por pneus de drift
// (menos aderência no pico, mas quase não perdem força de lado: o drift fica mais fácil de segurar)
// e ganham mais esterço para contraesterçar. Tração dianteira não muda.
export const DRIFT_TIRES = { muRear: 0.9, bR: 9.5, cR: 1.3, steerMax: 0.75, tHot: 150, surfK: 0.03, peakSteer: 0 };
export const withTires = (spec, mode) => mode === 'drift' && spec.drive === 'rwd' ? { ...spec, ...DRIFT_TIRES, ...(spec.drift || {}) } : spec;

const tire = (alpha, b, c) => Math.sin(c * Math.atan(b * alpha));

export class Car {
  constructor(id, x, y, h, spec = SPEC) {
    Object.assign(this, { id, x, y, h, s: spec });
    this.vx = 0; this.vy = 0; this.r = 0;              // velocidade no mundo e guinada
    this.steer = 0; this.delta = 0; this.thr = 0; this.brk = 0;
    this.ax = 0; this.ay = 0;                          // acelerações no corpo (filtradas) p/ carga e balanço
    this.gear = 1; this.rpm = 1000; this.spin = 0;     // spin = patinação das rodas de tração 0..1
    this.fwd = spec.drive === 'fwd'; this.shiftCut = 0; this.wheelRoll = 0;
    this.slipR = 0; this.slipF = 0; this.beta = 0;
    this.input = { gas: 0, brake: 0, steer: 0, hb: 0 };
    this.assist = 0.6;                                  // ajuda de contraesterço (0 = desligada)
    this.surface = 1;                                   // 1 = asfalto; < 1 = terra/grama
    this.offroad = 0;
    this.wheelSpin = 0;                                 // ângulo das rodas (visual)
    this.pop = 0;
    this.aid = AIDS.drift;                              // assistências (o jogo troca pelo modo escolhido)
    this.wearOn = false;                                // desgaste dos pneus ligado?
    this.tires = [0, 1, 2, 3].map(() => ({ ts: AMB, tc: AMB, wear: 0 }));   // 0/1 dianteiros esq./dir., 2/3 traseiros
    this.tcAct = this.espAct = this.absAct = 0; this.lockF = this.lockR = false; this.latUse = 0;
  }
  // pneus na largada: frios (temperatura do ar) ou já na temperatura ideal
  warm(ideal) { for (const w of this.tires) { w.ts = w.tc = ideal ? 92 : AMB; w.wear = 0; } }
  axleGrip(a) { const S = a ? this.s : {}; return (tireGrip(this.tires[a * 2], S) + tireGrip(this.tires[a * 2 + 1], S)) / 2; }
  get speed() { return Math.hypot(this.vx, this.vy); }
  body() { const c = Math.cos(this.h), s = Math.sin(this.h); return [this.vx * c + this.vy * s, -this.vx * s + this.vy * c]; }

  step(dt, locked = false) {
    const S = this.s, inp = this.input, c = Math.cos(this.h), s = Math.sin(this.h);
    let [vx, vy] = this.body();
    const spd = Math.hypot(vx, vy), L = S.a + S.b, W = S.m * G, mu = S.mu * this.surface, A = this.aid;
    const gF = this.axleGrip(0), gR = this.axleGrip(1);   // temperatura e desgaste dos pneus de cada eixo
    this.beta = spd > 2 ? Math.atan2(vy, Math.abs(vx)) : 0;
    // direção: rampa rápida; esterço máximo cai um pouco com a velocidade
    const tgt = clamp(inp.steer, -1, 1);
    const rate = (Math.abs(tgt) < Math.abs(this.steer) || Math.sign(tgt) !== Math.sign(this.steer)) ? S.steerBack : S.steerRate;
    this.steer += clamp(tgt - this.steer, -rate * dt, rate * dt);
    // no limite de aderência o volante pede no máximo ~1,2 g; já de lado, libera o curso para contraesterçar
    // ajuda: as rodas da frente tendem a apontar para onde o carro vai (como o cáster de um carro real)
    const vf = Math.atan2(vy + this.r * S.a, Math.max(Math.abs(vx), 1));
    const gripSteer = 1.25 * mu * G * L / Math.max(spd * spd, 1);
    const apk = Math.tan(Math.PI / (2 * S.c)) / S.bF;      // ângulo de deriva do pico do pneu dianteiro
    const counter = Math.sign(this.steer) === Math.sign(vf) && Math.abs(vf) > 0.05;
    // agarrado no asfalto, o volante leva o pneu dianteiro até o pico; de lado (drift) e com pneus de drift, limite antigo
    const grip = (S.peakSteer ?? 1) * (1 - sm(0.17, 0.3, Math.abs(this.beta))) * (Math.sign(this.steer) * vf + apk * 0.95);
    const dmax = Math.min(S.steerMax, Math.max(gripSteer, counter ? Math.abs(vf) + 0.15 : 0, grip, 0.07));
    const auto = clamp(vf, -0.7, 0.7) * this.assist * clamp(spd / 6, 0, 1);
    this.delta = clamp(this.steer * dmax + auto * (1 - Math.abs(this.steer) * 0.5), -0.75, 0.75);
    const delta = this.delta;
    this.neutral = locked && !!S.nLim;                // na contagem: ponto morto, dá para acelerar parado
    this.thr += clamp((locked && !this.neutral ? 0 : inp.gas) - this.thr, -10 * dt, 6 * dt);
    this.brk = locked ? 1 : inp.brake;
    const hb = !locked && inp.hb && spd > 0.5;
    // cargas (transferência longitudinal)
    const Fzf = Math.max(0.25 * W, W * S.b / L - S.m * this.ax * S.h / L);
    const Fzr = Math.max(0.25 * W, W * S.a / L + S.m * this.ax * S.h / L);
    const capF = mu * Fzf * gF, capR = mu * S.muRear * Fzr * gR;
    // ESP: compara a guinada com a que o volante pede (limitada pela aderência) e o ângulo de deriva;
    // freia uma roda (torque de correção, também tira velocidade) e corta o acelerador
    let Mz = 0, espBrake = 0, espCut = 1; this.espAct = 0;
    if (A.esp > 0 && vx > 3 && !locked) {
      const rMax = mu * G / vx, rRef = clamp(vx * Math.tan(delta) / L, -rMax, rMax), e = this.r - rRef, b = Math.atan2(vy, vx);
      let eo = Math.sign(e) * Math.max(0, Math.abs(e) - (0.04 + 0.12 * (1 - A.esp)));
      if (Math.abs(this.r) < Math.abs(rRef) && Math.sign(this.r) === Math.sign(rRef)) eo *= 0.4;   // saindo de frente: ajuda menos
      const eb = Math.sign(b) * Math.max(0, Math.abs(b) - A.espBeta), cap = A.esp * 0.4 * mu * W * 0.8;
      Mz = clamp(A.esp * S.iz * (-7 * eo + 5 * eb), -cap, cap);
      espBrake = Math.abs(Mz) / 0.8 * 0.6; espCut = clamp(1 - A.esp * 4 * (Math.abs(eo) + Math.abs(eb)), 0, 1);
      this.espAct = Math.abs(Mz) > 250 ? 1 : 0;
    }
    // força longitudinal pedida
    let Fxf = 0, Fxr = 0, drive = 0, reverse = false;
    this.tcAct = this.absAct = 0; this.lockF = this.lockR = false;
    if (!locked) {
      if (this.thr > 0.01) {
        const top = S.gears[this.gear - 1] || 60;
        const limiter = this.rpm > S.rpmHi - 50 && this.gear === S.gears.length ? 0 : 1;
        drive = this.thr * Math.min(S.fLow, S.power / Math.max(vx, 5)) * limiter * (this.shiftCut > 0 ? 0.12 : 1) * espCut;
        if (vx > top * 1.02 && this.gear === S.gears.length) drive = 0;
      }
      if (this.brk > 0) {
        if (vx > 0.8) {
          const bf = this.brk * W * 1.15, wf = bf * 0.66, wr = bf * 0.34;
          if (A.abs) { Fxf -= Math.min(wf, capF * 0.95); Fxr -= Math.min(wr, capR * 0.7); this.absAct = wf > capF * 0.95 ? 1 : 0; }
          else {             // sem ABS: passou do limite, a roda trava (escorrega reto e perde a direção/traseira)
            this.lockF = wf > capF * 0.97; this.lockR = wr > capR;
            Fxf -= this.lockF ? capF * 0.78 : wf; Fxr -= this.lockR ? capR * 0.78 : wr;
          }
        }
        else if (!inp.gas) { drive = -this.brk * 5200; reverse = true; }
      }
    } else if (spd > 0.05) Fxf -= Math.sign(vx) * W * 0.9;
    // patinação: pedir mais força do que o pneu aguenta faz a roda girar em falso
    // (tração traseira: a traseira escapa; dianteira: o carro sai de frente)
    const fwd = this.fwd, capD = fwd ? capF : capR;
    if (A.tc != null && drive > 0) {   // controle de tração: corta o motor para patinar no máximo o permitido e guardar aderência de lado
      const lu = Math.min(0.98, this.latUse) * A.tcLat;
      const allow = capD * Math.min(0.8 + A.tc * 0.35, Math.sqrt(Math.max(0.04, 1 - lu * lu)) * (0.95 + A.tc * 0.3));
      if (drive > allow) { drive = Math.max(0, allow); this.tcAct = 1; }
    }
    const want = (fwd ? Fxf : Fxr) + drive;
    this.spin = clamp((Math.abs(want) / Math.max(capD, 1) - 0.8) / 0.35, 0, 1) * (drive > 0 ? 1 : 0);
    const Fxd = clamp(want, -capD * 0.98, capD * (0.98 - this.spin * 0.12));
    if (fwd) Fxf = Fxd; else Fxr = Fxd;
    // freio de mão: traseira travada desliza (força oposta ao deslizamento)
    let latCapR;
    if (hb) {
      Fxr = -Math.sign(vx) * Math.min(Math.abs(vx) * S.m * 2, capR * 0.55);
      latCapR = capR * 0.32;
    } else {
      latCapR = Math.sqrt(Math.max(0, capR * capR - Fxr * Fxr)) * (fwd ? 1 : 1 - this.spin * 0.55);
    }
    Fxf = clamp(Fxf, -capF, capF);
    const latCapF = Math.sqrt(Math.max(0, capF * capF - Fxf * Fxf)) * (fwd ? 1 - this.spin * 0.45 : 1) * (this.lockF ? 0.12 : 1);
    if (this.lockR) latCapR *= 0.12;
    // ângulos de deriva dos pneus
    const vxa = Math.max(Math.abs(vx), 1.2), sg = vx >= -0.5 ? 1 : -1;
    const af = Math.atan2(vy + this.r * S.a, vxa) - delta * sg;
    const ar = Math.atan2(vy - this.r * S.b, vxa);
    this.slipF = af; this.slipR = ar;
    const Fyf = -latCapF * tire(af, S.bF, S.c) * Math.sign(1);
    const Fyr = -latCapR * tire(ar, S.bR, S.cR || S.c);   // cR: pneu de drift (perde pouco depois do pico)
    const dl = this.lockF ? 0 : delta, cd = Math.cos(dl), sd = Math.sin(dl);   // roda travada: a força segue o escorregamento, não o volante
    const fx = Fxr + Fxf * cd - Fyf * sd - espBrake * Math.sign(vx) - S.drag * vx * Math.abs(vx) - S.roll * vx - (this.offroad ? 900 * this.offroad * Math.sign(vx) * Math.min(1, Math.abs(vx)) : 0);
    const fy = Fyr + Fxf * sd + Fyf * cd;
    const tq = S.a * (Fyf * cd + Fxf * sd) - S.b * Fyr - this.r * 260 + Mz;   // pequeno amortecimento de guinada + ESP
    this.latUse = Math.abs(fwd ? Fyf : Fyr) / Math.max(1, fwd ? capF : capR);
    this.heat(dt, vx, vy, delta, Fxf, Fxr, Fyf, Fyr, Fzf, Fzr, hb);
    this.ax += (fx / S.m - this.ax) * Math.min(1, dt * 7);
    this.ay += (fy / S.m - this.ay) * Math.min(1, dt * 7);
    // integra no mundo (a rotação já entra ao reprojetar no próximo passo)
    let wx = this.vx + (fx * c - fy * s) / S.m * dt;
    let wy = this.vy + (fx * s + fy * c) / S.m * dt;
    this.r += tq / S.iz * dt;
    // muito devagar: comportamento cinemático (sem patinar parado)
    if (spd < 1.5) {
      const k = Math.min(1, dt * 9 * (1 - spd / 1.5));
      const bvx = wx * c + wy * s, bvy = -wx * s + wy * c;
      const nvy = bvy * (1 - k);
      wx = bvx * c - nvy * s; wy = bvx * s + nvy * c;
      this.r += (bvx * Math.tan(delta) / L - this.r) * k;
      if (!this.thr && !inp.brake && spd < 0.3) { wx *= 0.9; wy *= 0.9; }
    }
    this.vx = wx; this.vy = wy;
    this.x += wx * dt; this.y += wy * dt; this.h += this.r * dt;
    // câmbio e giro do motor
    const v = Math.max(0, vx);
    if (reverse || vx < -0.5) this.gear = -1;
    else {
      if (this.gear < 1) this.gear = 1;
      const rpmAt = g => S.rpmLo + v / S.gears[g - 1] * (S.rpmHi - S.rpmLo);
      if (rpmAt(this.gear) > S.rpmHi - 100 && this.gear < S.gears.length && this.thr > 0.2) { this.gear++; this.shiftCut = S.shiftT; this.shR0 = this.rpm; }
      else if (this.gear > 1 && rpmAt(this.gear) < S.down) {
        this.gear--; this.downshift = (this.downshift || 0) + 1;
        if (this.thr < 0.5 && v > 6) this.blipT = 0.17;                       // PDK: acelerada automática para igualar o giro
        if (this.thr < 0.2 && v > 8) this.pop = 0.4 + Math.random() * 0.3;
      }
    }
    const span = S.rpmHi - S.rpmLo;
    const base = this.gear === -1 ? S.rpmLo + Math.abs(vx) / 8 * span * 0.55 : S.rpmLo + v / S.gears[this.gear - 1] * span;
    this.blipT = Math.max(0, (this.blipT || 0) - dt); this.shiftCut = Math.max(0, this.shiftCut - dt);
    const tgtRpm = clamp(Math.max(base + this.spin * span * 0.486 + (this.blipT > 0 ? span * 0.125 : 0), S.idle + this.thr * 1500), S.idle - 50, S.rpmHi + 100);
    if (this.neutral) {   // parado acelerando: sobe rápido até o corte e desce devagar (volante pesado)
      const nt = S.idle + this.thr * (S.nLim + 150 - S.idle);
      this.rpm += (nt - this.rpm) * Math.min(1, dt * (nt > this.rpm ? 14 : 2.2)); this.rpm = Math.min(this.rpm, S.nLim + 60);
    } else if (S.shiftCurve && this.shiftCut > 0) {   // embreagem da próxima marcha puxando o giro para baixo (curva em S)
      const u = 1 - this.shiftCut / S.shiftT, w = u < 0.15 ? 0 : u > 0.85 ? 1 : (u - 0.15) / 0.7;
      this.rpm = this.shR0 + (tgtRpm - this.shR0) * w * w * (3 - 2 * w);
    } else this.rpm += (tgtRpm - this.rpm) * Math.min(1, dt * (S.rpmK || 10));
    if (this.thr < 0.1 && this.rpm > S.rpmHi * 0.8 && Math.random() < dt * 3) this.pop = Math.max(this.pop, 0.25);
    this.pop = Math.max(0, this.pop - dt);
    this.wheelSpin += (vx + this.spin * 25) / S.wheelR * dt;     // rodas de tração
    this.wheelRoll += vx / S.wheelR * dt;                         // rodas livres
  }

  // temperatura dos pneus: a potência dissipada no escorregamento (força × velocidade de escorregamento) esquenta a
  // superfície em segundos; a superfície passa calor para o miolo (lento), e o ar esfria mais quanto mais rápido.
  // A rodagem (flexão) também esquenta o miolo um pouco. Desgaste proporcional ao trabalho, pior com superfície derretida.
  heat(dt, vx, vy, delta, Fxf, Fxr, Fyf, Fyr, Fzf, Fzr, hb) {
    const S = this.s, av = Math.abs(vx);
    const vfy = Math.abs((vy + this.r * S.a) * Math.cos(delta) - vx * Math.sin(delta)), vry = Math.abs(vy - this.r * S.b);
    const sp = this.spin * (9 + av * 0.35);
    const lf = this.lockF ? av : this.fwd ? sp : Fxf < 0 ? av * 0.05 : 0, lr = this.lockR || hb ? av : !this.fwd ? sp : Fxr < 0 ? av * 0.05 : 0;
    const P = [Math.abs(Fyf) * vfy + Math.abs(Fxf) * lf, Math.abs(Fyr) * vry + Math.abs(Fxr) * lr];
    const sh = clamp(0.5 + this.ay / G * 0.32, 0.15, 0.85), cool = 0.08 + 0.01 * av, kc = 0.003 + 0.00015 * av;
    for (let i = 0; i < 4; i++) {
      const w = this.tires[i], a = i >> 1, p = P[a] * (i & 1 ? sh : 1 - sh), Fz = (a ? Fzr : Fzf) / 2;
      w.ts = Math.min(420, w.ts + (p / 250 - 0.5 * (w.ts - w.tc) - cool * (w.ts - AMB)) * dt);
      w.tc += (((w.ts - w.tc) * 120 + 0.015 * Fz * av) / 7000 - kc * (w.tc - AMB)) * dt;
      if (this.wearOn) w.wear = Math.min(1, w.wear + p * dt * (1 + clamp((w.ts - 220) / 100, 0, 1.5)) / 25e6);
    }
  }
  // pontos da caixa de colisão (cantos e meios)
  points() {
    const c = Math.cos(this.h), s = Math.sin(this.h), { hl, hw } = this.s, out = [];
    for (const [a, b] of [[hl, hw], [hl, -hw], [-hl, -hw], [-hl, hw], [0, hw], [0, -hw], [hl, 0], [-hl, 0]])
      out.push([this.x + a * c - b * s, this.y + a * s + b * c]);
    return out;
  }
  pointVel(px, py) { return [this.vx - this.r * (py - this.y), this.vy + this.r * (px - this.x)]; }
  impulse(px, py, jx, jy, iz = this.s.iz) {
    this.vx += jx / this.s.m; this.vy += jy / this.s.m;
    this.r += ((px - this.x) * jy - (py - this.y) * jx) / iz;
  }
  // rodas traseiras no mundo (fumaça e marcas)
  rearWheels() {
    const c = Math.cos(this.h), s = Math.sin(this.h), b = -this.s.b - 0.05, w = 0.8;
    return [[this.x + b * c - w * s, this.y + b * s + w * c], [this.x + b * c + w * s, this.y + b * s - w * c]];
  }
  frontWheels() {
    const c = Math.cos(this.h), s = Math.sin(this.h), a = this.s.a, w = 0.82;
    return [[this.x + a * c - w * s, this.y + a * s + w * c], [this.x + a * c + w * s, this.y + a * s - w * c]];
  }
}

// Pontuação de drift: ângulo × velocidade, com multiplicador por drift contínuo.
export class DriftScore {
  constructor() { this.total = 0; this.combo = 0; this.mult = 1; this.chain = 0; this.idle = 0; this.active = false; this.best = 0; this.last = null; }
  update(car, dt) {
    const spd = car.speed, ang = Math.abs(car.beta) * 180 / Math.PI;
    this.active = spd > 7 && ang > 11 && ang < 115 && car.gear !== -1;
    if (this.active) {
      this.combo += dt * (ang - 8) * spd * 0.9;
      this.chain += dt; this.idle = 0;
      this.mult = Math.min(5, 1 + Math.floor(this.chain / 2.2));
    } else if (this.combo > 0) {
      this.idle += dt;
      if (this.idle > 1.6) this.bank();
    }
    this.angle = ang;
  }
  bank() {
    if (this.combo <= 0) return;
    const pts = Math.round(this.combo * this.mult);
    this.total += pts; this.best = Math.max(this.best, pts); this.last = { pts, mult: this.mult, t: performance.now() };
    this.combo = 0; this.chain = 0; this.mult = 1; this.idle = 0;
  }
  crash() { if (this.combo > 0) this.last = { pts: 0, lost: Math.round(this.combo * this.mult), t: performance.now() }; this.combo = 0; this.chain = 0; this.mult = 1; this.idle = 0; }
}

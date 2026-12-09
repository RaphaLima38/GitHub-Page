// Dano nos carros. A lataria amassa onde bateu, do jeito do que bateu (muro achata largo, poste faz um "V", outro carro
// amassa redondo), com a resistência de cada região: frente e traseira amassam fácil (zona de deformação), portas no
// meio, a cabine quase nada. Peças:
//  · parachoque de plástico: amassa e volta um pouco, solta de um lado e fica pendurado, depois cai;
//  · parachoque de fibra/carbono: quase não amassa: racha e sai em pedaços;
//  · retrovisor: arranca numa batida de lado; faróis e lanternas: quebram (o farol daquele lado apaga);
//  · capô: levanta na batida forte de frente.
// Mecânica: frente batida perde força e solta vapor do radiador; roda batida entorta (o carro puxa para um lado).
// Peças que soltam viram destroços (destroco.js). Corrida nova: carro novo.
import * as THREE from 'three';

const MAT = { gt3rs: 'carbono', gtr: 'fibra' };   // material do parachoque (o resto: plástico)
const BODY = 0, BF = 1, BR = 2, HOOD = 3, ML = 4, MR = 5, LFL = 6, LFR = 7, LRL = 8, LRR = 9, GONE = 255;
const V = new THREE.Vector3(), V2 = new THREE.Vector3(), Q = new THREE.Quaternion(), AX = new THREE.Vector3();
const sst = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const noise = (x, y, z) => Math.sin(x * 7.1 + y * 3.3) * Math.sin(y * 6.3 - z * 5.7) * Math.sin(z * 8.9 + x * 2.1);

export class CarDamage {
  constructor(v, d, { debris, smoke, sparks }) {
    Object.assign(this, { v, car: v.car, debris, smoke, sparks, kind: MAT[d.id] || 'plastico', q: [], hp: new Float32Array(10), gone: new Uint8Array(10), st: 0, hang: null, hood: 0, hoodT: 0,
      crF: 0, rad: 0, radS: 0, eng: 0, engS: 0, cool: 1, msgT: 0, said: 0, rearEng: d.id === 'gt3rs' });
    this.car.water = 52 + Math.random() * 8;   // temperatura da água (°C): esquenta rodando; o painel mostra
    v.root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(v.body.matrixWorld).invert(), L = d.look, box = new THREE.Box3();
    this.M = [];
    v.body.traverse(o => {
      if (!o.isMesh || o.name === 'sombra' || !o.geometry.attributes.position || o.isInstancedMesh) return;
      const g = o.geometry = o.geometry.clone();
      // modelo comprimido (meshopt): posição em inteiros de 16 bits e normal em 8 bits. Amassar escreve números
      // decimais: passa para float antes (senão o vértice empurrado além da caixa original "dá a volta" e vira espeto)
      for (const k of ['position', 'normal']) { const a = g.attributes[k]; if (a && (a.normalized || a.isInterleavedBufferAttribute || !(a.array instanceof Float32Array))) {
        const f = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); } g.setAttribute(k, new THREE.BufferAttribute(f, 3)); } }
      const pa = g.attributes.position, n = pa.count;
      if (!g.index) g.setIndex(Array.from({ length: n }, (_, i) => i));
      const M = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld), Mi = M.clone().invert(), p0 = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { V.fromBufferAttribute(pa, i).applyMatrix4(M); p0[i * 3] = V.x; p0[i * 3 + 1] = V.y; p0[i * 3 + 2] = V.z; box.expandByPoint(V); }
      const nm = o.material && o.material.name || '', light = L.head && L.head.test(nm) ? 'h' : L.brake && L.brake.test(nm) ? 'b' : null;
      // sombra simplificada (gfx.shadowProxy): os vértices desta peça estão lá, na mesma ordem, a partir de sp.vo
      const sp = o.userData.sp && o.userData.sp.mesh && o.userData.sp.mesh.parent ? o.userData.sp : null;
      const Q = sp ? new THREE.Matrix4().copy(sp.mesh.parent.matrixWorld).invert().multiply(v.body.matrixWorld) : null;
      this.M.push({ o, g, M, Mi, p0, off: new Float32Array(n * 3), reg: new Uint8Array(n), chg: new Uint8Array(n), light, paint: L.paint && L.paint.test(nm), dirty: false, sp, Q });
    });
    // regiões (coordenadas da carroceria: x para a direita, y para cima, z para a frente)
    const b = this.box = box, cz = (b.min.z + b.max.z) / 2, hl = (b.max.z - b.min.z) / 2, hw = Math.max(-b.min.x, b.max.x), H = b.max.y - b.min.y;
    Object.assign(this, { cz, hl, hw, H, y0: b.min.y });
    let hz0 = 1e9;
    for (const m of this.M) for (let i = 0, n = m.reg.length; i < n; i++) {
      const x = m.p0[i * 3], y = m.p0[i * 3 + 1], z = m.p0[i * 3 + 2], zn = (z - cz) / hl, yn = (y - b.min.y) / H, xn = x / hw;
      let r = BODY;
      if (m.light === 'h') r = zn > 0 ? (x < 0 ? LFL : LFR) : BODY;
      else if (m.light === 'b') r = zn < 0 ? (x < 0 ? LRL : LRR) : BODY;
      else if (zn > 0.84 && yn < 0.45) r = BF;
      else if (zn < -0.86 && yn < 0.48) r = BR;
      else if (Math.abs(xn) > 0.9 && yn > 0.5 && yn < 0.8 && zn > -0.15 && zn < 0.55) r = x < 0 ? ML : MR;
      else if (m.paint && zn > 0.4 && yn > 0.45 && Math.abs(xn) < 0.72) { r = HOOD; if (z < hz0) hz0 = z; }
      m.reg[i] = r;
    }
    this.hz0 = hz0;
    // perfil do teto ao longo do carro (para os destroços baterem na forma de verdade: destroco.js)
    { const nb = 12, dz = (b.max.z - b.min.z) / (nb - 1), top = new Array(nb).fill(0);
      for (const m of this.M) for (let i = 0; i < m.reg.length; i++) { const k = Math.round((m.p0[i * 3 + 2] - b.min.z) / dz); if (m.p0[i * 3 + 1] > top[k]) top[k] = m.p0[i * 3 + 1]; }
      for (let k = 0; k < nb; k++) if (!top[k]) top[k] = top[k - 1] || 0.8;
      this.car.prof = { z0: b.min.z, dz, top, max: b.max.y }; }
    // onde ficam as rodas (para desalinhar na batida)
    this.wheels = v.pivots.map(p => ((p.ox = p.oz = p.toe = p.bend = 0), { p, x: p.steer.position.x, z: p.steer.position.z, R: this.car.s.wheelR || 0.34 }));
    this.ft = 0; this.cut = [0, 0, 0, 0];   // ft: convergência média da frente (render); cut: quanto a caixa de colisão encolheu (frente, trás, esq., dir.)
    this.car.onHit = (px, py, nx, ny, vn, shape) => this.hit(px, py, nx, ny, vn, shape);
    // capotando (capota.js): ponto e normal no carro da física (x frente, y esquerda, z cima, do centro de massa) → carroceria
    const hcg = this.car.s.h;
    this.car.onHit3 = (x, y, z, nx, ny, nz, vn) => {
      const b = [-y, z + hcg, x, -ny, nz, nx];
      for (const h of this.q) if (h.b && Math.hypot(h.b[0] - b[0], h.b[1] - b[1], h.b[2] - b[2]) < 0.6) { if (vn > h.vn) Object.assign(h, { b, vn }); return; }
      if (this.q.length < 6) this.q.push({ b, vn, shape: 'wall' });
    };
  }

  // batida (física: ponto, normal para dentro do que bateu, velocidade de batida): junta as do mesmo quadro
  hit(px, py, nx, ny, vn, shape) {
    for (const h of this.q) if (Math.hypot(h.px - px, h.py - py) < 0.6) { if (vn > h.vn) Object.assign(h, { px, py, nx, ny, vn, shape }); return; }
    if (this.q.length < 6) this.q.push({ px, py, nx, ny, vn, shape });
  }

  update(dt) {
    const c = this.car;
    for (const h of this.q) this.apply(h);
    this.q.length = 0;
    let wrote = false;
    for (const m of this.M) if (m.dirty) { this.write(m); wrote = true; }
    // capô levantando, parachoque pendurado balançando (só os vértices da peça)
    if (this.hood > this.hoodT) { this.hoodT = Math.min(this.hood, this.hoodT + dt * 2.5); this.writeR(HOOD); }
    if (this.hang) { const g = this.hang; g.ph += dt * (4 + c.speed * 0.3); g.cur = g.a + Math.sin(g.ph) * Math.min(0.08, c.speed * 0.004); this.writeR(g.r); }
    this.mech(dt);
    return wrote;
  }

  // mecânica por componente: só estraga o que a batida alcançou de verdade
  //  radiador (logo atrás do parachoque) → vaza água → a temperatura sobe → o motor perde força e, fervendo, se estraga
  //  motor (na frente; no 911 atrás) → perde força direto se o amassado chegar nele
  mech(dt) {
    const c = this.car, S = c.s, sp = Math.hypot(c.vx, c.vy);
    // vazamento: furo pequeno pinga devagar (minutos); radiador estourado esvazia em ~20 s
    const leak = this.rad > 0 ? 0.004 + 0.05 * this.rad * this.rad : 0;
    this.cool = Math.max(0, this.cool - leak * dt);
    // calor do motor (carga) contra o que o radiador tira (vento + água que sobrou + estado do radiador); termostato em ~88 °C
    const load = Math.min(1, (c.thr || 0) * (0.35 + 0.65 * Math.min(1, (c.rpm || 1000) / (S.rpmHi || 7000))));
    const heat = 0.3 + 0.7 * load + this.eng * 0.4;
    const air = 0.3 + 0.7 * Math.min(1, sp / 22), cap = air * ((1 - 0.72 * this.rad) * sst(0.12, 0.55, this.cool) + 0.12);   // (+ o bloco, que esfria um pouco sozinho)
    let T = c.water;
    T += (heat * 3 - cap * 3 * Math.max(0, T - 85) / 6) * dt;
    c.water = T = Math.min(135, Math.max(20, T));
    // fervendo sem água: o motor vai se estragando (permanente)
    if (T > 124) this.eng = Math.min(Math.max(this.eng, 0.45), this.eng + dt * 0.025 * (T - 120) / 10);   // (fervendo estraga até um limite: ainda anda)
    // força que sobrou: motor batido/fervido + proteção de superaquecimento (corta força acima de ~112 °C)
    const hot = Math.min(0.4, Math.max(0, (T - 112) / 45));
    c.pw = (1 - 0.6 * this.eng) * (1 - hot);
    // avisos no painel do jogo (main.js mostra c.dmgMsg), cada um uma vez
    this.msgT -= dt;
    const say = (bit, t) => { if (!(this.said & bit) && this.msgT <= 0) { this.said |= bit; c.dmgMsg = t; this.msgT = 2.5; } };
    if (this.rad > 0.55) say(1, 'RADIADOR ESTOUROU'); else if (this.rad > 0) say(2, 'RADIADOR FUROU · VAZANDO ÁGUA');
    if (T > 112) say(4, 'MOTOR SUPERAQUECENDO');
    if (this.eng > 0.35) say(8, 'MOTOR DANIFICADO');
    // vapor: só com radiador furado (água quente saindo) ou fervendo; sem água não tem mais vapor, só um fio de fumaça
    if (!this.smoke || c.tb) return;
    const spray = this.rad > 0 && this.cool > 0.02 ? Math.min(1, leak * 30) * sst(55, 85, T) : 0;
    const boil = T > 114 && this.cool > 0.02 ? Math.min(1, (T - 114) / 10) : 0;
    const burn = this.cool <= 0.02 && T > 118 ? 0.35 : 0;
    const rate = Math.max(spray, boil, burn); if (rate < 0.03) return;
    this.st -= dt;
    if (this.st > 0) return;
    this.st = 0.1 / rate;
    const ch = Math.cos(c.h), sh = Math.sin(c.h), f = this.rearEng && burn ? this.cz - this.hl * 0.6 : this.cz + this.hl * (spray > boil ? 0.75 : 0.55), sd = (Math.random() - 0.5) * this.hw * 1.1;
    this.smoke.gzNow = c.gh ? (c.gh[0] + c.gh[1]) / 2 : c.z || 0;
    // jato do radiador sai baixo pela grade e sobe; fervendo sai pela fresta do capô
    const z0 = spray > boil ? this.H * 0.45 : this.H * 0.72 + 0.12;
    this.smoke.spawn(c.x + ch * f + sd * sh, c.y + sh * f - sd * ch, z0, c.vx * 0.7 + ch * (spray > boil ? 1.2 : 0) + (Math.random() - 0.5) * 0.6, c.vy * 0.7 + sh * (spray > boil ? 1.2 : 0) + (Math.random() - 0.5) * 0.6,
      0.9 + Math.random() * 0.6, 0.5 + Math.random() * 0.3 + 0.2 * rate, burn ? 0.5 : 0.3, burn ? 0.15 : 1, burn ? 0.25 : 0, !burn);
  }

  // física → carroceria
  local(px, py, nx, ny) {
    const c = this.car, ch = Math.cos(c.h), sh = Math.sin(c.h), dx = px - c.x, dy = py - c.y;
    return [-(-dx * sh + dy * ch), dx * ch + dy * sh, -(-nx * sh + ny * ch), nx * ch + ny * sh];   // x (direita), z (frente), normal
  }

  apply(h) {
    const vn = h.vn; if (vn < 2.2) return;
    // batida de lado (plano, na altura do parachoque) ou, capotando, com normal 3D (teto e coluna no chão)
    let bx, by, bz, nx, ny = 0, nz, d;
    if (h.b) { [bx, by, bz, nx, ny, nz] = h.b; d = Math.min(0.5, (vn - 2) * 0.06); }
    else {
      const [lx, lz, nbx, nbz] = this.local(h.px, h.py, h.nx, h.ny), nl = Math.hypot(nbx, nbz) || 1;
      bx = lx; bz = lz; nx = nbx / nl; nz = nbz / nl; by = this.y0 + Math.min(0.55, this.H * 0.42); d = Math.min(0.7, (vn - 2) * 0.034);
    }
    const flat = !h.b;
    const shape = h.shape, Rh = shape === 'pole' ? 0.3 : shape === 'car' ? 1.0 : 1.1;
    const zn0 = (bz - this.cz) / this.hl;
    // quanto cada peça sente a batida
    const near = (px, pz, r) => Math.max(0, 1 - Math.hypot(bx - px, bz - pz) / r);
    const fz = this.cz + this.hl, rz = this.cz - this.hl;
    this.hp[BF] += near(0, fz, this.hw * 1.4) * Math.max(0, vn - 3) / 10;
    this.hp[BR] += near(0, rz, this.hw * 1.4) * Math.max(0, vn - 3) / 10;
    this.hp[ML] += near(-this.hw, this.cz + this.hl * 0.25, 1.1) * Math.max(0, vn - 2.5) / 5;
    this.hp[MR] += near(this.hw, this.cz + this.hl * 0.25, 1.1) * Math.max(0, vn - 2.5) / 5;
    for (const [r, sx, sz] of [[LFL, -1, 1], [LFR, 1, 1], [LRL, -1, -1], [LRR, 1, -1]]) this.hp[r] += near(sx * this.hw * 0.7, sz > 0 ? fz : rz, 1.0) * Math.max(0, vn - 3.5) / 4.5;
    // até onde a batida chegou dentro do carro, medido na forma original: >0 = passou daquele ponto tantos metros
    const reach = (px, py, pz) => {
      const ex = px - bx, ey = py - by, ez = pz - bz, en = ex * nx + ey * ny + ez * nz, s = en + d; if (s <= 0) return 0;
      const tx = ex - nx * en, tz = ez - nz * en, rh = flat ? Math.hypot(tx, tz) : Math.hypot(tx, ey - ny * en, tz);
      return rh < Rh + d ? s : rh < Rh + d + 0.3 ? s * (1 - (rh - Rh - d) / 0.3) : 0;
    };
    const yr = this.y0 + Math.min(0.42, this.H * 0.32), xs = [-0.42, 0, 0.42].map(x => x * Math.min(1, this.hw / 0.9));
    const rch = (z, y, k = 1) => Math.max(...xs.map(x => reach(x * k, y, z)));
    // parachoque + travessa absorvem ~24 cm antes do radiador; furo pequeno a partir daí, estourado com +12 cm
    this.crF = Math.max(this.crF, rch(fz, yr));
    this.radS = Math.max(this.radS, rch(fz - 0.24, yr));
    this.rad = Math.min(1, this.radS / 0.12);
    // motor: ~50 cm para dentro (no 911, atrás)
    this.engS = Math.max(this.engS, this.rearEng ? rch(rz + 0.45, yr + 0.1, 0.7) : rch(fz - 0.5, yr + 0.1, 0.7));
    this.eng = Math.max(this.eng, Math.min(0.85, this.engS / 0.18));
    // capô: a frente afundando mais de ~25 cm dobra o capô e a trava solta
    if (this.crF > 0.25) this.hood = Math.min(0.32, (this.crF - 0.2) * 0.9);
    // rodas: se a batida passou do pneu (caixa de roda), a roda vai junto: a suspensão é empurrada e a roda sai do lugar
    // (fica dentro da carroceria amassada em vez de flutuar). Roda empurrada para trás/frente vira a direção daquele
    // lado (o carro puxa); empurrada para dentro, a cambagem fecha (o topo entra). Mais de ~18 cm: suspensão quebrada.
    let wm = false;
    for (const w of this.wheels) {
      const p = w.p, ext = w.R * Math.abs(nz) + 0.12 * Math.abs(nx);
      const sw = reach(w.x + nx * ext, yr, w.z + nz * ext) - 0.04; if (sw <= 0) continue;
      const cur = -(p.ox * nx + p.oz * nz), push = Math.min(0.36, sw * 0.9); if (push <= cur) continue;
      const ox0 = p.ox; p.ox -= nx * (push - cur); p.oz -= nz * (push - cur);
      const l = Math.hypot(p.ox, p.oz); if (l > 0.36) { p.ox *= 0.36 / l; p.oz *= 0.36 / l; }
      // (de lado: pancada à frente do centro da roda vira a ponta dela para dentro, atrás vira para fora)
      p.tl = Math.max(-0.1, Math.min(0.1, (p.tl || 0) - (p.ox - ox0) * 0.35 * Math.max(-1, Math.min(1, (bz - w.z) / w.R))));
      p.toe = Math.max(-0.12, Math.min(0.12, p.oz * 0.25 * Math.sign(w.x) + p.tl));   // (+ aponta para a esquerda)
      p.bend = Math.max(-0.25, Math.min(0.25, -p.ox * 0.7));
      wm = true;
    }
    if (wm) {
      const F = this.wheels.filter(w => w.p.front), Rr = this.wheels.filter(w => !w.p.front), avg = (L, f) => L.length ? L.reduce((a, w) => a + f(w), 0) / L.length : 0;
      this.ft = avg(F, w => w.p.toe);
      this.car.toe = Math.max(-0.07, Math.min(0.07, this.ft - 0.6 * avg(Rr, w => w.p.toe)));
      const brk = w => Math.hypot(w.p.ox, w.p.oz) > 0.18 ? 1 : 0;
      this.car.dgF = 1 - 0.22 * F.reduce((a, w) => a + brk(w), 0); this.car.dgR = 1 - 0.22 * Rr.reduce((a, w) => a + brk(w), 0);
    }
    // caixa de colisão: a face amassada encolhe (média da face, para um canto batido não cortar a frente toda)
    { const mean = (f, A) => A.reduce((a, q) => a + f(q), 0) / A.length, zs = [-0.45, 0, 0.45].map(k => this.cz + k * this.hl);
      const cf = mean(x => reach(x, yr, fz), xs), cr = mean(x => reach(x, yr, rz), xs), cl = mean(z => reach(-this.hw, yr, z), zs), cR = mean(z => reach(this.hw, yr, z), zs);
      const K = this.cut, c = this.car;
      K[0] = Math.max(K[0], Math.min(0.5, cf * 0.8)); K[1] = Math.max(K[1], Math.min(0.5, cr * 0.8)); K[2] = Math.max(K[2], Math.min(0.25, cl * 0.8)); K[3] = Math.max(K[3], Math.min(0.25, cR * 0.8));
      if (c.crush) c.crush.splice(0, 4, ...K); }
    // amassa: a superfície do que bateu entra d metros; o que passa dela é empurrado de volta (com a forma do objeto)
    const soft = this.kind === 'plastico' ? 0.6 : 0.3;
    for (const m of this.M) {
      const { p0, off, reg } = m; let moved = false;
      for (let i = 0, n = reg.length; i < n; i++) {
        const r = reg[i]; if (r === GONE) continue;
        const i3 = i * 3, x = p0[i3] + off[i3], y = p0[i3 + 1] + off[i3 + 1], z = p0[i3 + 2] + off[i3 + 2];
        const ex = x - bx, ey = y - by, ez = z - bz, en = ex * nx + ey * ny + ez * nz, s = en + d; if (s <= 0) continue;
        const tx = ex - nx * en, tz = ez - nz * en, rh = flat ? Math.hypot(tx, tz) : Math.hypot(tx, ey - ny * en, tz);
        let f;
        if (shape === 'pole') { const R = Rh + d * 0.9; if (rh >= R) continue; f = (1 - rh / R) ** 1.5; }
        else if (shape === 'car') { const R = Rh + d; if (rh >= R) continue; f = 1 - (rh / R) ** 2; }
        else { const R = Rh + d; f = rh < R ? 1 : rh < R + 0.6 ? 1 - (rh - R) / 0.6 : 0; if (!f) continue; }
        if (flat) f *= Math.max(0.12, Math.min(1, 1 - (Math.abs(ey) - 0.3) / 0.7));
        // resistência da região
        const zn = (z - this.cz) / this.hl, yn = (y - this.y0) / this.H;
        // (pontas do carro amassam fácil e fundo; a cabine resiste; a transição é suave, sem vinco na divisa)
        const ke = sst(0.45, 0.65, Math.abs(zn)), kc = sst(0.45, 0.65, yn);
        let k = 0.55 + (0.3 - 0.55) * kc; k += (1 - k) * ke;
        if (r === BF || r === BR) k *= soft;
        let push = Math.min(s, d) * f * k; if (push < 0.002) continue;
        const wr = 1 + 0.35 * noise(x, y, z);   // rugas
        push *= wr;
        off[i3] -= nx * push; off[i3 + 2] -= nz * push; off[i3 + 1] += flat ? noise(z, x, y) * push * 0.18 : -ny * push;
        // limite por região (a cabine aguenta)
        let cap = 0.28 + (0.18 - 0.28) * kc; cap += (0.6 - cap) * ke; const ol = Math.hypot(off[i3], off[i3 + 1], off[i3 + 2]);
        if (ol > cap) { const q = cap / ol; off[i3] *= q; off[i3 + 1] *= q; off[i3 + 2] *= q; }
        moved = true; m.chg[i] = 1;
      }
      if (moved) m.dirty = true;
    }
    // peças
    for (const [r, lim] of [[ML, 1], [MR, 1], [LFL, 1], [LFR, 1], [LRL, 1], [LRR, 1]]) if (!this.gone[r] && this.hp[r] >= lim) this.detach(r, r === ML || r === MR ? 1.2 : 0.4, h);
    for (const r of [BF, BR]) {
      if (this.gone[r]) continue;
      if (this.kind !== 'plastico') { if (this.hp[r] >= 0.65) this.detach(r, 4, h, 3 + (Math.random() * 2 | 0)); }   // fibra/carbono: racha em pedaços
      else if (this.hp[r] >= 1.15) { this.detach(r, 6, h); if (this.hang && this.hang.r === r) this.hang = null; }
      else if (this.hp[r] >= 0.5 && !this.hang) {   // solta de um lado e fica pendurado (do lado que levou a pancada)
        const side = bx >= 0 ? 1 : -1, sz = r === BF ? 1 : -1;
        this.hang = { r, hx: -side * this.hw * 0.8, hz: this.cz + sz * this.hl * 0.92, a: side * sz * 0.22, cur: 0, ph: 0, drop: 0.1 };
      }
    }
  }

  // só os vértices de uma peça (animação: sem refazer as normais)
  writeR(r) {
    for (const m of this.M) {
      const L = (m.lst || (m.lst = {}))[r] || (m.lst[r] = m.reg.reduce((a, q, i) => (q === r && a.push(i), a), [])); if (!L.length) continue;
      const pa = m.g.attributes.position, sa = m.sp && m.sp.mesh.geometry.attributes.position;
      for (const i of L) { if (m.reg[i] !== r) continue; this.pos(m, i, V); if (sa) { V2.copy(V).applyMatrix4(m.Q); sa.setXYZ(m.sp.vo + i, V2.x, V2.y, V2.z); } V.applyMatrix4(m.Mi); pa.setXYZ(i, V.x, V.y, V.z); }
      pa.needsUpdate = true; if (sa) sa.needsUpdate = true;
    }
  }

  // posição final de um vértice (amassado + peça pendurada + capô levantado)
  pos(m, i, out) {
    const i3 = i * 3, r = m.reg[i]; out.set(m.p0[i3] + m.off[i3], m.p0[i3 + 1] + m.off[i3 + 1], m.p0[i3 + 2] + m.off[i3 + 2]);
    const g = this.hang;
    if (g && r === g.r) {   // gira em volta do canto que ficou preso e cai um pouco do lado solto
      const dx = out.x - g.hx, dz = out.z - g.hz, ca = Math.cos(g.cur), sa = Math.sin(g.cur), t = Math.min(1, Math.abs(out.x - g.hx) / (this.hw * 1.6));
      out.x = g.hx + dx * ca - dz * sa; out.z = g.hz + dx * sa + dz * ca; out.y -= g.drop * t;
    } else if (r === HOOD && this.hoodT > 0) {   // capô: dobra a partir da dobradiça (atrás), a frente sobe
      const dz = out.z - this.hz0, a = this.hoodT * Math.min(1, dz / (this.hl * 0.6));
      out.y += Math.sin(a) * dz * 0.5; out.z -= (1 - Math.cos(a)) * dz * 0.5;
    }
    return out;
  }
  // grava só os vértices que mexeram nesta batida e refaz a normal só deles (o resto mantém as quinas do modelo)
  write(m) {
    const pa = m.g.attributes.position, P = pa.array, ch = m.chg, n = m.reg.length, nn = m.g.attributes.normal;
    const sa = m.sp && m.sp.mesh.geometry.attributes.position;
    for (let i = 0; i < n; i++) if (ch[i]) { this.pos(m, i, V); if (sa) { V2.copy(V).applyMatrix4(m.Q); sa.setXYZ(m.sp.vo + i, V2.x, V2.y, V2.z); } V.applyMatrix4(m.Mi); pa.setXYZ(i, V.x, V.y, V.z); }
    pa.needsUpdate = true; if (sa) sa.needsUpdate = true;
    if (nn) {
      const A = m.acc || (m.acc = new Float32Array(n * 3)), I = m.g.index.array, na = nn.array;
      for (let i = 0; i < n; i++) if (ch[i]) A[i * 3] = A[i * 3 + 1] = A[i * 3 + 2] = 0;
      for (let t = 0; t < I.length; t += 3) {
        const a = I[t], b = I[t + 1], c = I[t + 2]; if (!(ch[a] | ch[b] | ch[c])) continue;
        const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2], ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az, wx = P[c * 3] - ax, wy = P[c * 3 + 1] - ay, wz = P[c * 3 + 2] - az;
        const fx = uy * wz - uz * wy, fy = uz * wx - ux * wz, fz = ux * wy - uy * wx;
        for (const q of [a, b, c]) if (ch[q]) { A[q * 3] += fx; A[q * 3 + 1] += fy; A[q * 3 + 2] += fz; }
      }
      for (let i = 0; i < n; i++) if (ch[i]) { const x = A[i * 3], y = A[i * 3 + 1], z = A[i * 3 + 2], l = Math.hypot(x, y, z); if (l > 1e-12) { na[i * 3] = x / l; na[i * 3 + 1] = y / l; na[i * 3 + 2] = z / l; } }
      nn.needsUpdate = true;
    }
    ch.fill(0); m.dirty = false;
  }

  // peça solta: os triângulos da região saem do carro e viram destroço (pedaços: racha em n)
  detach(r, mass, h, pieces = 1) {
    this.gone[r] = 1;
    const c = this.car, v = this.v, out = [], cg = [0, 0, 0, 0];
    for (const m of this.M) if (m.lst) delete m.lst[r];
    v.body.updateMatrixWorld(true);
    for (const m of this.M) {
      const ix = m.g.index, a = ix.array, sel = [];
      for (let t = 0; t < a.length; t += 3) if (m.reg[a[t]] === r && m.reg[a[t + 1]] === r && m.reg[a[t + 2]] === r) sel.push(t);
      if (!sel.length) continue;
      for (const t of sel) { const i3 = a[t] * 3; cg[0] += m.p0[i3]; cg[1] += m.p0[i3 + 1]; cg[2] += m.p0[i3 + 2]; cg[3]++; }
      // em pedaços: corta pela posição de lado (x) de cada triângulo
      const groups = Array.from({ length: pieces }, () => []);
      for (const t of sel) { const xm = (m.p0[a[t] * 3] + m.p0[a[t + 1] * 3] + m.p0[a[t + 2] * 3]) / 3, k = Math.min(pieces - 1, Math.max(0, Math.floor((xm / this.hw + 1) / 2 * pieces + (Math.random() - 0.5) * 0.4))); groups[k].push(t); }
      groups.forEach((G, k) => {
        if (!G.length) return;
        const map = new Map(), P = [], N = [], U = [], uv = m.g.attributes.uv, I = [];
        for (const t of G) for (let q = 0; q < 3; q++) {
          const vi = a[t + q]; let j = map.get(vi);
          if (j === undefined) { map.set(vi, j = P.length / 3); this.pos(m, vi, V).applyMatrix4(m.Mi); P.push(V.x, V.y, V.z); const na = m.g.attributes.normal; if (na) N.push(na.getX(vi), na.getY(vi), na.getZ(vi)); if (uv) U.push(uv.getX(vi), uv.getY(vi)); }
          I.push(j);
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
        if (N.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); if (U.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
        (out[k] || (out[k] = [])).push({ geo: g, mat: m.o.material, m: m.o.matrixWorld.clone() });
      });
      for (const t of sel) { a[t + 1] = a[t]; a[t + 2] = a[t]; }   // some do carro (triângulo sem área)
      ix.needsUpdate = true;
      if (m.sp) {   // e da sombra: some todo triângulo da sombra que usa um vértice da peça
        const sg = m.sp.mesh.geometry, si = sg.index, sa = si.array, mk = new Uint8Array(sg.attributes.position.count);
        for (let i = 0; i < m.reg.length; i++) if (m.reg[i] === r) mk[m.sp.vo + i] = 1;
        for (let t = 0; t < sa.length; t += 3) if (mk[sa[t]] | mk[sa[t + 1]] | mk[sa[t + 2]]) { sa[t + 1] = sa[t]; sa[t + 2] = sa[t]; }
        si.needsUpdate = true;
      }
      for (let i = 0; i < m.reg.length; i++) if (m.reg[i] === r) m.reg[i] = GONE;
    }
    // farol/lanterna quebrado: apaga aquele lado
    if ((r === LFL || r === LFR) && v.heads) { const k = r === LFL ? 0 : 1; if (v.heads[k]) v.heads[k].intensity = 0; v.hlOff = v.hlOff || [0, 0]; v.hlOff[r === LFL ? 1 : 0] = 1; }
    // vidro (farol, lanterna, retrovisor): cacos brilhando no chão
    if (cg[3] && this.sparks && r !== BF && r !== BR && r !== HOOD) {
      V.set(cg[0] / cg[3], cg[1] / cg[3], cg[2] / cg[3]).applyMatrix4(v.body.matrixWorld);
      this.sparks.emit(V.x, V.z, V.y, c.vx * 0.8, c.vy * 0.8, r === ML || r === MR ? 8 : 14, true);
    }
    if (!this.debris) return;
    out.forEach(parts => {
      if (!parts) return;
      const kick = 1.5 + Math.random() * 2, side = (Math.random() - 0.5) * 3;
      this.debris.spawn(parts, { m: mass / out.filter(Boolean).length, kind: 'peca', cmK: 0.5, roll: 2.5, mu: 0.45, e: 0.3, ign: c,
        v: [c.vx * 0.85 - (h && h.nx || 0) * kick + side * -Math.sin(c.h), c.vy * 0.85 - (h && h.ny || 0) * kick + side * Math.cos(c.h), 0.8 + Math.random() * 1.6],
        w: [(Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8] });
    });
  }
}

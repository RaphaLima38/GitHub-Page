// Destroços: o que uma batida arranca do cenário (poste, semáforo, placa, árvore, banco) vira um corpo rígido que
// tomba, quica, rola e para; os carros empurram (e sentem o tranco). Física por pontos de contato com impulsos;
// o que para de mexer dorme (não custa nada) até levar outra pancada. Coordenadas do three (y para cima).
import * as THREE from 'three';

const R = new THREE.Vector3(), N = new THREE.Vector3(), VP = new THREE.Vector3(), T1 = new THREE.Vector3(), T2 = new THREE.Vector3(), V = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0), ZV = new THREE.Vector3(), CV = new THREE.Vector3(), M4 = new THREE.Matrix4(), QI = new THREE.Quaternion(), QW = new THREE.Quaternion();
const DIRS = []; for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) DIRS.push(new THREE.Vector3(x, y, z).normalize());
const MAX = 40, G = 9.81;

export class Debris {
  // ground(x, y, zRef): altura do chão (x, y da física); smoke: poeira quando bate no chão
  constructor(scene, ground, smoke) { Object.assign(this, { S: scene, ground, smoke, list: [], onImpact: null }); }

  // parts: [{ geo, mat, m (matriz no mundo), col }] (o desenho do objeto, igual ao do bloco)
  // o: { m (kg), cmK (altura do centro de massa, fração), mu, e, pv: [vx, vy, vz] velocidade que o ponto p: [x, y, z] ganha (física) }
  spawn(parts, o) {
    if (!parts || !parts.length) return null;
    // pontos da superfície (vértices + sorteados nos triângulos, pela área: a coluna do poste não tem vértice no meio)
    // (sf: ponto de peça macia, a copa da árvore: o carro passa empurrando de leve, sem bater)
    const box = new THREE.Box3(), pts = [], sf = [], tri = [], tsf = [], A = [], P3 = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (const p of parts) {
      const pa = p.geo.attributes.position, ix = p.geo.index, n = ix ? ix.count : pa.count, soft = p.soft ? 1 : 0;
      for (let i = 0; i < pa.count; i++) { V.fromBufferAttribute(pa, i).applyMatrix4(p.m); box.expandByPoint(V); pts.push(V.x, V.y, V.z); sf.push(soft); }
      for (let k = 0; k + 2 < n; k += 3) {
        for (let q = 0; q < 3; q++) P3[q].fromBufferAttribute(pa, ix ? ix.getX(k + q) : k + q).applyMatrix4(p.m);
        const ar = T1.subVectors(P3[1], P3[0]).cross(T2.subVectors(P3[2], P3[0])).length() / 2; if (ar < 1e-5) continue;
        tri.push(P3[0].x, P3[0].y, P3[0].z, P3[1].x, P3[1].y, P3[1].z, P3[2].x, P3[2].y, P3[2].z); tsf.push(soft); A.push((A.length ? A[A.length - 1] : 0) + ar);
      }
    }
    let seed = 7, mx = 0, mz = 0, nm = 0; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, nv = pts.length;
    for (let k = 0, tot = A[A.length - 1] || 0; k < 400 && tot; k++) {
      const u = rnd() * tot; let lo = 0, hi = A.length - 1; while (lo < hi) { const md = (lo + hi) >> 1; if (A[md] < u) lo = md + 1; else hi = md; }
      let a = rnd(), c = rnd(); if (a + c > 1) { a = 1 - a; c = 1 - c; } const t = lo * 9;
      for (let q = 0; q < 3; q++) pts.push(tri[t + q] + (tri[t + 3 + q] - tri[t + q]) * a + (tri[t + 6 + q] - tri[t + q]) * c);
      sf.push(tsf[lo]);
    }
    for (let i = nv; i < pts.length; i += 3) { mx += pts[i]; mz += pts[i + 2]; nm++; }
    // centro de massa: no meio da superfície (o braço do poste quase não pesa), na altura dada (árvore: mais baixo que a copa)
    const sz = box.getSize(new THREE.Vector3()), cm = box.getCenter(new THREE.Vector3()); cm.y = box.min.y + sz.y * (o.cmK ?? 0.5); if (nm) { cm.x = mx / nm; cm.z = mz / nm; }
    // pontos de contato: os extremos em 26 direções e, em fatias ao longo do lado comprido, os extremos de cada fatia
    const cp = [], add = i => { V.set(pts[i] - cm.x, pts[i + 1] - cm.y, pts[i + 2] - cm.z); if (cp.every(q => q.distanceToSquared(V) > 0.04)) { const q = V.clone(); q.soft = sf[i / 3]; cp.push(q); } };
    const sup = (d, f) => { let best = -1e9, bi = -1; for (let i = 0; i < pts.length; i += 3) { if (f && !f(i)) continue; const s = (pts[i] - cm.x) * d.x + (pts[i + 1] - cm.y) * d.y + (pts[i + 2] - cm.z) * d.z; if (s > best) { best = s; bi = i; } } if (bi >= 0) add(bi); };
    for (const d of DIRS) sup(d);
    const ax = sz.x >= sz.y && sz.x >= sz.z ? 0 : sz.y >= sz.z ? 1 : 2, L = [sz.x, sz.y, sz.z][ax], lo = [box.min.x, box.min.y, box.min.z][ax], ns = Math.min(12, Math.ceil(L / 0.7));
    const perp = [0, 1, 2].filter(k => k !== ax).map(k => { const v = new THREE.Vector3(); v.setComponent(k, 1); return v; });
    if (ns > 1) for (let k = 0; k < ns; k++) { const f = i => Math.floor((pts[i + ax] - lo) / L * ns) === k; for (const d of perp) { sup(d, f); sup(d.clone().negate(), f); } }
    const g = new THREE.Group(); g.position.copy(cm);
    for (const p of parts) {
      const m = new THREE.InstancedMesh(p.geo, p.mat, 1); M4.makeTranslation(-cm.x, -cm.y, -cm.z).multiply(p.m); m.setMatrixAt(0, M4);
      if (p.col) m.setColorAt(0, p.col);
      m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); g.add(m);
    }
    this.S.add(g);
    const m = o.m, sx = Math.max(sz.x, 0.2), sy = Math.max(sz.y, 0.2), sz2 = Math.max(sz.z, 0.2);
    const b = {
      g, x: cm, rx: cm.clone(), rq: new THREE.Quaternion(), v: new THREE.Vector3(), w: new THREE.Vector3(), q: new THREE.Quaternion(), m, cp, gh: new Float32Array(cp.length),
      Ii: new THREE.Vector3(12 / (m * (sy * sy + sz2 * sz2)), 12 / (m * (sx * sx + sz2 * sz2)), 12 / (m * (sx * sx + sy * sy))),
      r: Math.hypot(sx, sy, sz2) / 2, sleep: 0, hit: 0, gnd: 0, mu: o.mu ?? 0.6, e: o.e ?? 0.2, roll: o.roll ?? 1.5, kind: o.kind,
    };
    if (o.v) b.v.set(o.v[0], o.v[2], o.v[1]);   // (peça que solta de um carro: sai com a velocidade dele, girando)
    if (o.w) b.w.set(o.w[0], o.w[2], o.w[1]);
    if (o.ign) { b.ign = o.ign; b.ignT = o.ignT ?? 0.5; }
    if (o.pv) {   // pancada: o ponto p sai com a velocidade pv (impulso pela massa efetiva do ponto)
      R.set(o.p[0] - cm.x, o.p[2] - cm.y, o.p[1] - cm.z); N.set(o.pv[0], o.pv[2], o.pv[1]); const sp = N.length(); N.divideScalar(sp || 1);
      const kn = 1 / m + N.dot(T1.crossVectors(this.invI(b, T1.crossVectors(R, N)), R)), j = sp / kn;
      this.impulse(b, o.p, [N.x * j, N.z * j, N.y * j]);
    }
    this.list.push(b);
    if (this.list.length > MAX) { const k = Math.max(0, this.list.findIndex(q => q.sleep > 1)); this.drop(k); }
    return b;
  }
  drop(k) { const b = this.list[k]; this.S.remove(b.g); this.list.splice(k, 1); }
  clear() { while (this.list.length) this.drop(0); }

  // impulso j (física: x, y, altura) no ponto p (física)
  impulse(b, p, j) {
    R.set(p[0] - b.x.x, p[2] - b.x.y, p[1] - b.x.z); N.set(j[0], j[2], j[1]);
    b.v.addScaledVector(N, 1 / b.m); b.w.add(this.invI(b, T1.crossVectors(R, N))); b.sleep = 0;
  }
  invI(b, v) { QI.copy(b.q).invert(); return v.applyQuaternion(QI).multiply(b.Ii).applyQuaternion(b.q); }   // (no lugar)
  // contato no ponto r (relativo ao centro) com normal n contra algo que anda a u: tira a aproximação (com quique e) + atrito
  contact(b, r, n, u, e, mu) {
    VP.crossVectors(b.w, r).add(b.v).sub(u);
    const vn = VP.dot(n); if (vn >= 0) return 0;
    const kn = 1 / b.m + n.dot(T1.crossVectors(this.invI(b, T1.crossVectors(r, n)), r));
    const j = -(1 + (vn < -1.5 ? e : 0)) * vn / kn;
    b.v.addScaledVector(n, j / b.m); b.w.add(this.invI(b, T1.crossVectors(r, n).multiplyScalar(j)));
    VP.crossVectors(b.w, r).add(b.v).sub(u); T2.copy(VP).addScaledVector(n, -VP.dot(n)); const vt = T2.length();
    if (vt > 1e-4) {
      T2.divideScalar(vt); const kt = 1 / b.m + T2.dot(T1.crossVectors(this.invI(b, T1.crossVectors(r, T2)), r)), jt = Math.min(vt / kt, mu * j);
      b.v.addScaledVector(T2, -jt / b.m); b.w.add(this.invI(b, T1.crossVectors(r, T2).multiplyScalar(-jt)));
    }
    this.vn = -vn; return j;
  }

  // cars: carros com física (jogador e trânsito de verdade)
  step(dt, cars) {
    if (!dt) return;
    for (const b of this.list) {
      b.hit -= dt; b.ignT -= dt;
      let touched = false;
      for (const c of cars) if (c && !(c === b.ign && b.ignT > 0) && Math.abs(c.x - b.x.x) < b.r + 3.5 && Math.abs(c.y - b.x.z) < b.r + 3.5 && Math.abs((c.z || 0) - b.x.y) < b.r + 3) touched = this.carHit(b, c) || touched;
      if (b.sleep > 1 && !touched) continue;
      for (let i = 0; i < b.cp.length; i++) { R.copy(b.cp[i]).applyQuaternion(b.q).add(b.x); b.gh[i] = this.ground(R.x, R.z, R.y + 1); }
      const n = 3, h = dt / n; let land = 0, lx = 0, lz = 0;
      for (let s = 0; s < n; s++) {
        b.v.y -= G * h; b.gnd -= h;
        let pen = 0;
        for (let it = 0; it < 2; it++) for (let i = 0; i < b.cp.length; i++) {
          R.copy(b.cp[i]).applyQuaternion(b.q); const d = b.gh[i] - (b.x.y + R.y); if (d < -0.01) continue;
          if (d > pen) pen = d; b.gnd = 0.2;
          if (this.contact(b, R, UP, ZV, b.e, b.mu) && it === 0 && this.vn > land) { land = this.vn; lx = b.x.x + R.x; lz = b.x.z + R.z; }
        }
        if (b.gnd > 0) { b.x.y += pen * 0.6; b.w.multiplyScalar(1 - b.roll * h); }   // (no chão: resistência ao rolar; copa de árvore não rola)
        b.x.addScaledVector(b.v, h);
        QW.set(b.w.x * h / 2, b.w.y * h / 2, b.w.z * h / 2, 0).multiply(b.q); b.q.set(b.q.x + QW.x, b.q.y + QW.y, b.q.z + QW.z, b.q.w + QW.w).normalize();
        b.v.multiplyScalar(1 - 0.05 * h); b.w.multiplyScalar(1 - 0.25 * h);
      }
      if (land > 2.5 && b.hit <= 0) {   // pancada no chão: barulho e poeira
        b.hit = 0.3; if (this.onImpact) this.onImpact(b, land, lx, lz);
        if (this.smoke) { this.smoke.gzNow = b.x.y - b.r; for (let k = 0; k < 4; k++) this.smoke.spawn(lx + (Math.random() - 0.5), lz + (Math.random() - 0.5), 0.2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, 0.6, 0.8 + Math.random(), 0.25, 0, true); }
      }
      // dorme quando quase não sai do lugar por um tempo (tremidinha de contato não conta)
      if (b.gnd > 0 && b.x.distanceToSquared(b.rx) < 0.004 && Math.abs(b.q.dot(b.rq)) > 0.9997) b.sleep += dt; else { b.sleep = 0; b.rx.copy(b.x); b.rq.copy(b.q); }
      if (b.sleep > 1) { b.v.set(0, 0, 0); b.w.set(0, 0, 0); }
      if (b.x.y < -60) b.sleep = 99;   // (caiu no mar/fora do mapa)
      b.g.position.copy(b.x); b.g.quaternion.copy(b.q);
    }
  }
  // carro contra os pontos do destroço. O carro tem o perfil de verdade (capô baixo, teto alto, porta-malas; c.prof vem
  // do modelo 3D, senão um perfil comum): ponto dentro sai pela face mais rasa; por cima ele escorrega (pouco atrito: o
  // poste que cai no teto escorrega para trás em vez de ir junto). Coisa fina e baixa (poste caído) passa embaixo; copa
  // de árvore é macia (o carro atravessa empurrando de leve). O tranco no carro é limitado (sem "agarrar").
  carHit(b, c) {
    const co = Math.cos(c.h), si = Math.sin(c.h), hl = c.s.hl, hw = c.s.hw, cz = c.z || 0, IZ = c.s.iz * 2.5, P = c.prof || PROF;
    let hit = false, jc = 0;
    for (const p of b.cp) {
      R.copy(p).applyQuaternion(b.q); const wx = b.x.x + R.x, wy = b.x.z + R.z, wz = b.x.y + R.y, hz = wz - cz;
      if (hz < 0.28 || hz > P.max) continue;
      const dx = wx - c.x, dy = wy - c.y, lx = dx * co + dy * si, ly = -dx * si + dy * co, ex = hl - Math.abs(lx), ey = hw - Math.abs(ly);
      if (ex <= 0 || ey <= 0) continue;
      const k = Math.max(0, Math.min(P.top.length - 1.001, (lx - P.z0) / P.dz)), k0 = k | 0, top = P.top[k0] + (P.top[k0 + 1] - P.top[k0]) * (k - k0), ez = top - hz;
      if (ez <= 0) continue;
      const [cvx, cvy] = c.pointVel(wx, wy); CV.set(cvx, 0, cvy);
      let pen, up = false;
      if (ez < Math.min(ex, ey) + 0.1 && hz > top * 0.55) { N.set(0, 1, 0); pen = ez; up = true; }
      else if (ex < ey) { const s = Math.sign(lx) || 1; N.set(co * s, 0, si * s); pen = ex; }
      else { const s = Math.sign(ly) || 1; N.set(-si * s, 0, co * s); pen = ey; }
      const soft = p.soft, nx = N.x, nz = N.z;
      if (soft) { CV.lerp(VP.crossVectors(b.w, R).add(b.v), 0.85); }   // (macio: só arrasta um pouco)
      const j = this.contact(b, R, N, CV, soft ? 0 : 0.15, up ? 0.12 : soft ? 0.1 : 0.35);
      const pc = Math.min(0.12, pen * (soft ? 0.1 : 0.45)); b.x.x += nx * pc; b.x.y += N.y * pc; b.x.z += nz * pc;
      if (j > 0) { hit = true; b.sleep = 0; if (!up) jc += j; if (!up && jc < b.m * 5) c.impulse(wx, wy, -j * nx, -j * nz, IZ); }
    }
    return hit;
  }
}
// perfil comum de carro (altura do teto ao longo do comprimento, da traseira à frente, em metros acima do chão)
const PROF = { z0: -2.3, dz: 4.6 / 6, top: [0.95, 1.05, 1.32, 1.36, 1.05, 0.92, 0.72], max: 1.4 };

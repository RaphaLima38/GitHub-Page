// Barreira do som (Uno com escada). Cada carro com foguete (spec.jet) ganha:
//  · jato da escada: chama azulada com "diamantes de choque", do tamanho do empuxo;
//  · transônico (Mach 0,88–1,12): cone de vapor (a umidade condensa onde a pressão cai), tremulando;
//  · ao passar de Mach 1: ESTRONDO: o cone de vapor se solta e fica para trás, anel de choque no chão,
//    cúpula de ar comprimido que se expande, clarão, tranco na câmera (o som fica com quem chama: onBoom);
//  · supersônico: escudo de ar comprimido na frente (onda de choque destacada) e o cone de Mach atrás
//    (fecha conforme a velocidade sobe: ângulo = arco-seno de 1/Mach), levantando poeira onde toca o chão.
import * as THREE from 'three';

export const MACH = 343;   // m/s (ar a ~20 °C)
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const VERT = `
varying vec3 vN; varying vec3 vV; varying vec2 vUv;
void main() {
  vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0);
  vN = normalize(transpose(inverse(mat3(modelMatrix))) * normal); vV = normalize(cameraPosition - w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const NOISE = `
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnp(vec2 p, float per) {   // ruído de valor, periódico em x (fecha a volta do torno sem costura)
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float i0 = mod(i.x, per), i1 = mod(i.x + 1.0, per);
  return mix(mix(h21(vec2(i0, i.y)), h21(vec2(i1, i.y)), f.x), mix(h21(vec2(i0, i.y + 1.0)), h21(vec2(i1, i.y + 1.0)), f.x), f.y);
}`;
const HEAD = 'uniform float uA; uniform float uT; uniform vec3 uC; varying vec3 vN; varying vec3 vV; varying vec2 vUv;' + NOISE;
const FRAG = {
  // nuvem de condensação: densa na borda da frente, some para trás; estrias que correm com o ar
  vapor: HEAD + `
void main() {
  float y = vUv.y, f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float n = vnp(vec2(vUv.x * 28.0, y * 5.0 - uT * 9.0), 28.0) * 0.6 + vnp(vec2(vUv.x * 64.0, y * 12.0 - uT * 17.0), 64.0) * 0.4;
  float a = uA * (0.42 + 0.9 * pow(f, 1.4)) * smoothstep(0.0, 0.1, y) * (1.0 - smoothstep(0.5, 1.0, y)) * (0.35 + 0.9 * n);
  a *= 0.8 + 0.7 * (1.0 - smoothstep(0.06, 0.35, y));
  gl_FragColor = vec4(mix(vec3(0.8, 0.85, 0.92), vec3(1.0), n), clamp(a, 0.0, 0.9));
}`,
  // casca de choque (aditiva): só a silhueta brilha (de cima vira as linhas do "V"), com um tremor fino
  shock: HEAD + `
void main() {
  float y = vUv.y, f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float sh = 0.7 + 0.3 * sin(vUv.x * 75.4 + uT * 31.0 + y * 23.0) * sin(y * 40.0 - uT * 50.0);
  float a = uA * pow(f, 3.2) * smoothstep(0.0, 0.05, y) * (1.0 - smoothstep(0.3, 1.0, y)) * sh;
  gl_FragColor = vec4(uC, a);
}`,
  // escudo de ar comprimido na frente: véu claro com ondas que escorrem para trás e a borda acesa
  shield: HEAD + `
void main() {
  float y = vUv.y, f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float rip = 0.5 + 0.5 * sin(y * 48.0 - uT * 70.0 + vnp(vec2(vUv.x * 20.0, y * 4.0 - uT * 6.0), 20.0) * 4.0);
  float a = uA * (0.1 + 0.25 * rip + 1.1 * pow(f, 2.6)) * (1.0 - smoothstep(0.55, 1.0, y));
  gl_FragColor = vec4(uC, a);
}`,
  // jato da escada: núcleo azulado, ponta laranja, diamantes de choque
  plume: HEAD + `
void main() {
  float y = vUv.y, f = abs(dot(normalize(vN), normalize(vV)));
  float dia = pow(0.5 + 0.5 * cos(y * 6.2832 * 4.5 - uT * 3.0), 8.0) * (1.0 - y);
  float fl = 0.75 + 0.25 * vnp(vec2(vUv.x * 10.0, y * 6.0 - uT * 40.0), 10.0);
  vec3 col = mix(vec3(0.55, 0.75, 1.0), vec3(1.0, 0.5, 0.12), smoothstep(0.15, 0.85, y)) + dia * vec3(0.9, 0.95, 1.0);
  float a = uA * pow(1.0 - y, 1.3) * (0.35 + 0.65 * f) * fl + uA * dia * 0.8;
  gl_FragColor = vec4(col, a);
}`,
  // anel do estrondo no chão (plano 2×2 m, escalado): frente de onda clara e ondulações fracas dentro
  ring: `uniform float uA; uniform float uW; varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0; float r = length(p);
  float band = smoothstep(1.0 - uW, 1.0 - uW * 0.2, r) * (1.0 - smoothstep(0.985, 1.0, r));
  float inner = (1.0 - smoothstep(0.2, 1.0 - uW, r)) * 0.07 * (0.5 + 0.5 * sin(r * 70.0));
  gl_FragColor = vec4(0.86, 0.93, 1.0, uA * (band + inner));
}`,
};
const ringVert = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

function mat(kind, add, col = [0.85, 0.92, 1]) {
  return new THREE.ShaderMaterial({
    uniforms: { uA: { value: 0 }, uT: { value: 0 }, uC: { value: new THREE.Color(...col) }, uW: { value: 0.12 } },
    vertexShader: kind === 'ring' ? ringVert : VERT, fragmentShader: FRAG[kind], transparent: true, depthWrite: false,
    side: THREE.DoubleSide, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}
// torno ao longo de +y (0 = frente) virado para -x (para trás do carro, que anda em +x)
function lathe(P, seg = 40) { const g = new THREE.LatheGeometry(P.map(([r, y]) => new THREE.Vector2(r, y)), seg); g.rotateZ(Math.PI / 2); return g; }
let G = null;
const geos = () => G || (G = {
  vapor: lathe([[0.9, 0], [1.35, 0.35], [1.8, 0.95], [2.3, 1.9], [2.75, 3.1], [3.05, 4.5], [3.2, 6.3]]),
  shield: lathe([[0.001, 0], [0.5, 0.06], [1.0, 0.24], [1.5, 0.56], [2.0, 1.0], [2.5, 1.6], [3.0, 2.35], [3.4, 3.1]]),
  cone: lathe([[0.001, 0], [0.25, 0.25], [0.5, 0.5], [1, 1]], 48),   // unitário: comprimento 1, raio 1 (escala por quadro)
  plume: lathe([[0.001, 0], [0.09, 0.05], [0.13, 0.2], [0.14, 0.45], [0.1, 0.75], [0.001, 1]], 14),
  dome: (() => { const g = new THREE.SphereGeometry(1, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2); return g; })(),
  ring: (() => { const g = new THREE.PlaneGeometry(2, 2); g.rotateX(-Math.PI / 2); return g; })(),
});

// clarão na tela (uma camada por cima do jogo, sem bloquear cliques)
let flashEl = null;
function flash() {
  if (!flashEl) {
    flashEl = document.createElement('div');
    Object.assign(flashEl.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '4', opacity: '0',
      background: 'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.95), rgba(225,238,255,0.45) 38%, rgba(200,220,255,0) 75%)' });
    document.body.appendChild(flashEl);
  }
  return flashEl;
}

class CarSonic {
  constructor(scene, q) {
    const g = geos(); this.q = q; this.scene = scene;
    this.root = new THREE.Group(); scene.add(this.root);
    const add = (geo, m, ro = 6) => { const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.renderOrder = ro; o.visible = false; this.root.add(o); return o; };
    this.vapor = add(g.vapor, mat('vapor', false), 7);
    this.shield = add(g.shield, mat('shield', true, [0.75, 0.86, 1]));
    this.bow = add(g.cone, mat('shock', true, [0.8, 0.9, 1]));
    this.tail = add(g.cone, mat('shock', true, [0.65, 0.78, 1]));
    this.plumes = [0, 1].map(() => add(g.plume, mat('plume', true), 8));
    this.mach = 0; this.t = 0; this.fx = [];   // fx: estrondos soltos no mundo (vapor que fica, anel, cúpula)
  }
  boom(c, M) {
    const g = geos(), ch = Math.cos(c.h), sh = Math.sin(c.h), gz = c.gh ? (c.gh[0] + c.gh[2]) / 2 : c.z || 0;
    const ghost = new THREE.Mesh(g.vapor, mat('vapor', false)); ghost.renderOrder = 7; ghost.frustumCulled = false;
    ghost.position.copy(this.vapor.position); ghost.rotation.copy(this.vapor.rotation); this.scene.add(ghost);
    const ring = new THREE.Mesh(g.ring, mat('ring', true)); ring.position.set(c.x, gz + 0.06, c.y); ring.renderOrder = 5; ring.frustumCulled = false; this.scene.add(ring);
    const dome = new THREE.Mesh(g.dome, mat('shock', true, [0.85, 0.93, 1])); dome.position.set(c.x, gz, c.y); dome.frustumCulled = false; dome.renderOrder = 6; this.scene.add(dome);
    // (o vapor que se solta leva um pouco da velocidade do carro e para no ar)
    this.fx.push({ ghost, ring, dome, t: 0, vx: c.vx * 0.04, vy: c.vy * 0.04, s0: ghost.scale.x, ch, sh });
  }
  update(dt, c, smoke, R) {
    this.t += dt;
    const M = c.speed / MACH, prev = this.mach; this.mach = M;
    const ch = Math.cos(c.h), sh = Math.sin(c.h), z = c.z || 0, S = c.s, yaw = -c.h;
    const at = (lx, ly, h) => [c.x + lx * ch - ly * sh, z + h, c.y + lx * sh + ly * ch];
    let boomed = false;
    if (prev < 1 && M >= 1 && c.speed - (this.lastBoomV || 0) > 3) { this.boom(c, M); boomed = true; }
    if (M < 0.95) this.lastBoomV = 0; else if (boomed) this.lastBoomV = c.speed;
    // jato da escada
    const jet = c.jet || 0;
    this.plumes.forEach((p, i) => {
      const on = jet > 0.02; p.visible = on; if (!on) return;
      const L = (1.4 + 3.2 * jet) * (0.85 + 0.3 * Math.random()), [x, y, zz] = at(-(S.b + 1.35), i ? -0.17 : 0.17, 1.45);
      p.position.set(x, y, zz); p.rotation.set(0, yaw, 0); p.scale.set(L, 0.9 + jet * 0.5, 0.9 + jet * 0.5);
      p.material.uniforms.uA.value = 0.55 + 0.45 * jet; p.material.uniforms.uT.value = this.t;
    });
    // cone de vapor (transônico): máximo em Mach 1, tremendo
    const va = sm(0.86, 0.97, M) * (1 - sm(1.02, 1.16, M)) * (0.72 + 0.28 * Math.sin(this.t * 37) * Math.sin(this.t * 23 + 1));
    this.vapor.visible = va > 0.01;
    if (this.vapor.visible) {
      const [x, y, zz] = at(S.a + 0.2, 0, 0.75); this.vapor.position.set(x, y, zz); this.vapor.rotation.set(0, yaw, 0);
      const k = 0.92 + 0.12 * sm(0.9, 1.05, M); this.vapor.scale.set(1, k, k);
      this.vapor.material.uniforms.uA.value = va; this.vapor.material.uniforms.uT.value = this.t;
    }
    // supersônico: escudo na frente e o cone de Mach (onda da frente e da traseira)
    const sa = sm(1.0, 1.12, M);
    for (const o of [this.shield, this.bow, this.tail]) o.visible = sa > 0.01;
    if (sa > 0.01) {
      const mu = Math.asin(Math.min(1, 1 / Math.max(M, 1.0001))), tm = Math.tan(mu), L = 55, w = 0.8 + 0.2 * Math.sin(this.t * 41);
      const stand = 0.35 + 1.6 / M, [x, y, zz] = at(S.a + 1.1 + stand, 0, 0.7);
      this.shield.position.set(x, y, zz); this.shield.rotation.set(0, yaw, 0);
      const ws = 0.55 + 0.45 / M; this.shield.scale.set(1 + 0.6 / M, ws, ws);   // mais rápido: mais colado e mais fino
      this.shield.material.uniforms.uA.value = sa * 0.42 * w; this.shield.material.uniforms.uT.value = this.t;
      const [bx, by, bz] = at(S.a + 1.0, 0, 0.7), [tx, ty, tz] = at(-S.b - 1.1, 0, 0.7);
      this.bow.position.set(bx, by, bz); this.tail.position.set(tx, ty, tz);
      for (const o of [this.bow, this.tail]) { o.rotation.set(0, yaw, 0); o.scale.set(L, L * tm, L * tm); o.material.uniforms.uT.value = this.t; }
      this.bow.material.uniforms.uA.value = sa * 0.6 * w; this.tail.material.uniforms.uA.value = sa * 0.35 * w;
      // poeira onde o cone toca o chão: sai para fora do "V"
      if (smoke && this.q >= 2) {
        let n = sa * dt * (this.q >= 3 ? 90 : 45); while (n > 0) { if (n < 1 && Math.random() > n) break; n--;
          const d = 4 + Math.random() * 45, r = d * tm, lat = Math.sqrt(Math.max(0.2, r * r - 0.49)), sg = Math.random() < 0.5 ? -1 : 1;
          const lx = S.a + 1.0 - d, ly = sg * lat, out = 5 + Math.random() * 12;
          smoke.gzNow = c.gh ? c.gh[0] : z;
          smoke.spawn(c.x + lx * ch - ly * sh, c.y + lx * sh + ly * ch, 0.15, -sg * out * sh + c.vx * 0.01, sg * out * ch + c.vy * 0.01, 1 + Math.random() * 2.5, 0.9 + Math.random() * 1.2, 0.22, 0, true);
        }
      }
    }
    // estrondos soltos no mundo
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]; f.t += dt; const t = f.t;
      f.ghost.position.x += f.vx * dt; f.ghost.position.z += f.vy * dt; f.vx *= Math.exp(-dt * 2); f.vy *= Math.exp(-dt * 2);
      const gs = 1 + t * 1.6; f.ghost.scale.set(gs, gs, gs);
      f.ghost.material.uniforms.uA.value = (t < 0.06 ? 1.3 : 1.3 * Math.exp(-(t - 0.06) * 2.6)); f.ghost.material.uniforms.uT.value = this.t * 0.4;
      const rr = 6 + t * 210; f.ring.scale.set(rr, 1, rr); f.ring.material.uniforms.uA.value = 0.9 * Math.exp(-t * 1.5); f.ring.material.uniforms.uW.value = Math.min(0.5, 0.08 + 6 / rr);
      const dr = 3 + t * 260; f.dome.scale.set(dr, dr * 0.55, dr); f.dome.material.uniforms.uA.value = 0.75 * Math.exp(-t * 2.2); f.dome.material.uniforms.uT.value = this.t;
      if (t > 2.4) { for (const o of [f.ghost, f.ring, f.dome]) { this.scene.remove(o); o.material.dispose(); } this.fx.splice(i, 1); }
    }
    return boomed;
  }
  dispose() { this.scene.remove(this.root); this.root.traverse(o => o.material && o.material.dispose()); for (const f of this.fx) for (const o of [f.ghost, f.ring, f.dome]) { this.scene.remove(o); o.material.dispose(); } this.fx = []; }
}

// um por carro com foguete; flash e tranco da câmera ficam aqui, o som e a vibração com quem chama (onBoom)
export class Sonic {
  constructor(scene, q) { this.scene = scene; this.q = q; this.map = new Map(); this.fl = 0; this.punch = 0; }
  update(dt, cars, smoke, onBoom) {
    for (const [c, s] of this.map) if (!cars.includes(c)) { s.dispose(); this.map.delete(c); }
    for (const c of cars) {
      if (!c || !c.s || !c.s.jet) continue;
      let s = this.map.get(c); if (!s) this.map.set(c, s = new CarSonic(this.scene, this.q));
      if (s.update(dt, c, smoke)) { if (c.step) { this.fl = 1; this.punch = 1; } if (onBoom) onBoom(c, s.mach); }   // (clarão e tranco só no carro do jogador)
    }
    if (this.fl > 0 || (flashEl && flashEl.style.opacity !== '0')) {
      this.fl = Math.max(0, this.fl - dt * 3.2); const el = flash(), v = this.fl > 0.85 ? (1 - this.fl) / 0.15 : this.fl / 0.85;
      el.style.opacity = this.fl > 0 ? (0.7 * v).toFixed(3) : '0';
    }
    this.punch = Math.max(0, this.punch - dt * 1.8);
  }
  machOf(c) { const s = this.map.get(c); return s ? s.mach : 0; }
  dispose() { for (const s of this.map.values()) s.dispose(); this.map.clear(); if (flashEl) flashEl.style.opacity = '0'; }
}

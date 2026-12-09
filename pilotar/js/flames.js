// Chamas do escape: jato de chama em 3D (núcleo azulado, amarelo, laranja e ponta vermelha) que tremula,
// vem em estouros curtos seguidos (o "pipoco" do combustível queimando no escapamento), solta faíscas que
// caem no chão e, à noite, clareia em volta da traseira.
import * as THREE from 'three';

let geo = null;
function flameGeo() {
  if (geo) return geo;
  // perfil de gota: largo logo depois da ponteira e afinando até a ponta (eixo +y, depois virado para trás)
  const P = [[0.001, 0], [0.55, 0.015], [0.82, 0.07], [0.95, 0.18], [0.85, 0.36], [0.6, 0.58], [0.32, 0.8], [0.1, 0.95], [0.001, 1]];
  geo = new THREE.LatheGeometry(P.map(([r, y]) => new THREE.Vector2(r, y)), 14, 0, Math.PI * 2);
  geo.rotateX(-Math.PI / 2);   // +y vira -z (para trás do carro)
  return geo;
}
const VS = `varying float vT; varying float vA; varying vec3 vN; varying vec3 vV;
void main() { vT = -position.z; vA = atan(position.y, position.x);
  vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv; }`;
const FS = `uniform float uTime; uniform float uI; uniform float uSeed; uniform float uHot;
varying float vT; varying float vA; varying vec3 vN; varying vec3 vV;
void main() {
  float t = clamp(vT, 0.0, 1.0);
  float n1 = sin(t * 17.0 - uTime * 48.0 + vA * 3.0 + uSeed) * 0.5 + 0.5;
  float n2 = sin(t * 29.0 - uTime * 73.0 - vA * 5.0 + uSeed * 2.3) * 0.5 + 0.5;
  float n = n1 * 0.6 + n2 * 0.4;
  float face = pow(abs(dot(normalize(vN), normalize(vV))), 1.3);          // miolo do jato mais forte, bordas somem
  float body = (1.0 - smoothstep(0.5, 1.0, t + (n - 0.5) * 0.45)) * smoothstep(0.0, 0.04, t);   // ponta irregular
  float a = face * body * uI * (0.6 + 0.4 * n);
  vec3 core = vec3(0.45, 0.6, 1.0), hot = vec3(1.0, 0.93, 0.75), mid = vec3(1.0, 0.5, 0.1), tip = vec3(0.85, 0.12, 0.02);
  vec3 c = t < 0.12 ? mix(core, hot, t / 0.12) : t < 0.45 ? mix(hot, mid, (t - 0.12) / 0.33) : mix(mid, tip, (t - 0.45) / 0.55);
  c = mix(c, hot, uHot * (1.0 - t) * 0.5);
  gl_FragColor = vec4(c * a * 2.4, a);
}`;
let dotTex = null;
export function sparkTex() {
  if (dotTex) return dotTex;
  const cv = document.createElement('canvas'); cv.width = cv.height = 32; const x = cv.getContext('2d');
  const g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 32, 32); dotTex = new THREE.CanvasTexture(cv); return dotTex;
}

export class ExhaustFx {
  // outlets: posições locais das saídas (no grupo do carro); scene: onde ficam as faíscas (no mundo)
  constructor(scene, root, outlets, { q = 'medio', n, night = false, size = 1 } = {}) {
    this.root = root; this.size = size; this.t = 0; this.next = 0; this.q = q;
    this.fl = outlets.map((p, i) => {
      const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uI: { value: 0 }, uSeed: { value: i * 2.7 + Math.random() * 6 }, uHot: { value: 0 } } });
      const m = new THREE.Mesh(flameGeo(), mat); m.position.copy(p); m.visible = false; m.frustumCulled = false; m.renderOrder = 5; root.add(m);
      return { m, mat, p: p.clone(), life: 1, dur: 0.1, len: 0, rad: 0, str: 0 };
    });
    // faíscas (no mundo: ficam para trás quando o carro anda)
    this.N = n ?? (q === 'baixo' ? 0 : q === 'alto' ? 64 : 36);
    if (this.N) {
      const g = new THREE.BufferGeometry(); this.pos = new Float32Array(this.N * 3); this.col = new Float32Array(this.N * 3);
      g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
      this.pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.11, map: sparkTex(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
      this.pts.frustumCulled = false; scene.add(this.pts);
      this.sp = Array.from({ length: this.N }, () => ({ x: 0, y: -9, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1 })); this.si = 0;
    }
    // clarão à noite (a luz existe sempre, com intensidade 0, para não recompilar os materiais)
    if (night && this.N) {
      const c = outlets.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / outlets.length);
      this.light = new THREE.PointLight(0xff8a3a, 0, 7, 2); this.light.position.set(c.x, c.y + 0.2, c.z - 0.5); root.add(this.light);
    }
  }
  burst(f, pop) {
    const r = Math.random(), big = pop > 0.33;
    f.life = 0; f.dur = (big ? 0.09 : 0.06) + Math.random() * 0.07;
    f.len = this.size * (big ? 0.7 + r * 0.9 : 0.3 + r * 0.45); f.rad = this.size * (big ? 0.11 : 0.075) * (0.85 + Math.random() * 0.3);
    f.str = big ? 1.1 : 0.75; f.mat.uniforms.uHot.value = big ? 1 : 0.3;
    if (this.N && (big || Math.random() < 0.35)) this.sparks(f, big ? 3 + Math.floor(Math.random() * 6) : 1 + Math.floor(Math.random() * 2));
  }
  sparks(f, n) {
    const c = this.car, th = this.root.rotation.y, cs = Math.cos(th), sn = Math.sin(th);
    const wx = this.root.position.x + f.p.x * cs + f.p.z * sn, wz = this.root.position.z - f.p.x * sn + f.p.z * cs, bx = -sn, bz = -cs;   // ponteira e "para trás" no mundo
    for (let k = 0; k < n; k++) {
      const s = this.sp[this.si = (this.si + 1) % this.N], v = 4 + Math.random() * 6, sd = (Math.random() - 0.5) * 3;
      s.x = wx; s.y = f.p.y; s.z = wz;
      s.vx = c.vx * 0.85 + bx * v + bz * sd; s.vz = c.vy * 0.85 + bz * v - bx * sd; s.vy = 0.6 + Math.random() * 2.2;
      s.life = 0; s.max = 0.25 + Math.random() * 0.4;
    }
  }
  update(dt, c) {
    this.t += dt; this.car = c;
    // estouros: enquanto o motor está "pipocando", vários seguidos em intervalos irregulares
    if (c.pop > 0 && this.t >= this.next) {
      for (const f of this.fl) if (Math.random() < 0.8) this.burst(f, c.pop);
      this.next = this.t + 0.045 + Math.random() * 0.11;
    }
    let glow = 0;
    for (const f of this.fl) {
      f.life += dt; const a = f.life / f.dur;
      if (a >= 1) { f.m.visible = false; continue; }
      const grow = Math.min(1, a / 0.18), I = grow * Math.pow(1 - a, 1.3) * f.str;
      const flick = 1 + 0.18 * Math.sin(this.t * 90 + f.mat.uniforms.uSeed.value);
      f.m.visible = true; f.m.scale.set(f.rad * (0.75 + 0.45 * grow), f.rad * (0.75 + 0.45 * grow), f.len * (0.35 + 0.65 * grow) * flick);
      f.mat.uniforms.uI.value = I; f.mat.uniforms.uTime.value = this.t;
      glow = Math.max(glow, I);
    }
    if (this.light) this.light.intensity = glow * 14;
    if (this.N) {
      for (let k = 0; k < this.N; k++) {
        const s = this.sp[k], i3 = k * 3;
        if (s.life >= s.max) { this.pos[i3 + 1] = -50; continue; }
        s.life += dt; s.vy -= 9.8 * dt; const dr = 1 - 2.5 * dt; s.vx *= dr; s.vz *= dr;
        s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
        if (s.y < 0.02) { s.y = 0.02; s.vy *= -0.3; s.vx *= 0.6; s.vz *= 0.6; }
        const u = s.life / s.max, e = (1 - u) * (1 - u);
        this.pos[i3] = s.x; this.pos[i3 + 1] = s.y; this.pos[i3 + 2] = s.z;
        this.col[i3] = e; this.col[i3 + 1] = e * (0.75 - 0.5 * u); this.col[i3 + 2] = e * 0.3 * (1 - u);
      }
      this.pts.geometry.attributes.position.needsUpdate = true; this.pts.geometry.attributes.color.needsUpdate = true;
    }
  }
}

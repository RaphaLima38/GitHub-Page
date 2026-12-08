// Estrada em 3D: a pista, as muretas e os postes andam junto com a câmera (em passos que não se notam);
// o cenário é gerado em blocos de 100 m a partir do número do bloco, então nunca se repete e volta igual se você der ré.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lowCar, lowCarLights } from './carro3d.js?v=4.5';
import { HW } from './estrada.js?v=4.5';
import { blobTex } from './gfx.js?v=4.5';
import { FleetView } from './frota3d.js?v=4.5';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const SNAP = 48, LEN = 2400, CH = 100, NCH = 9;   // passo da pista; comprimento visível; tamanho do bloco; blocos para cada lado
function rngf(seed) { seed = (seed % 2147483647 + 2147483647) % 2147483647 || 1; return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
const tint = (g, hex) => { g = g.index ? g.toNonIndexed() : g; const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };

export function buildHighway(W, T, { canvasTex, noiseFill, asphaltFill, bumpFrom }) {
  const S = W.scene, th = W.theme, night = !!th.lamps, low = W.Q.r < 2, aniso = W.renderer.capabilities.getMaxAnisotropy();
  const fx = { t: 0, ck: null, ground: W.ground };
  // ---- pista (textura de 24 m de comprimento por 30 m de largura, repetida)
  const road = th.road || [58, 59, 62];
  const tex = canvasTex(512, 640, (x, w, h) => {
    asphaltFill(x, w, h, th.wet ? road.map(v => v * 0.8) : road, 2, 0.4);
    const Y = m => (m + 15) / 30 * h, px = w / 24;
    x.fillStyle = 'rgba(0,0,0,.18)'; x.fillRect(0, Y(-HW.edge), w, Y(-HW.out) - Y(-HW.edge)); x.fillRect(0, Y(HW.out), w, Y(HW.edge) - Y(HW.out));   // acostamento
    x.fillStyle = '#5b5a55'; x.fillRect(0, 0, w, Y(-HW.edge)); x.fillRect(0, Y(HW.edge), w, h - Y(HW.edge));                                     // brita
    x.fillStyle = 'rgba(235,235,228,.92)';
    for (const s of [-1, 1]) {
      for (const m of [HW.in, HW.out]) x.fillRect(0, Y(s * m) - 0.08 * h / 30, w, 0.16 * h / 30);              // bordas contínuas
      for (const m of [HW.in + HW.lane, HW.in + 2 * HW.lane]) for (let k = 0; k < 2; k++) x.fillRect(k * 12 * px, Y(s * m) - 0.07 * h / 30, 4 * px, 0.14 * h / 30);   // tracejadas 4 m / 8 m
    }
    x.fillStyle = 'rgba(0,0,0,.12)'; for (const s of [-1, 1]) for (const m of LANES_C) x.fillRect(0, Y(s * m) - 0.6 * h / 30, w, 1.2 * h / 30);   // trilho dos pneus
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(LEN / 24, 1); tex.anisotropy = aniso;
  const grp = fx.road = new THREE.Group(); S.add(grp);
  const roadM = new THREE.Mesh(new THREE.PlaneGeometry(LEN, 30), new THREE.MeshStandardMaterial({ map: tex, normalMap: W.Q.normal ? bumpFrom(tex, 1.3) : null, roughness: th.wet ? 0.35 : 0.9, metalness: th.wet ? 0.15 : 0 }));
  roadM.rotation.x = -Math.PI / 2; roadM.position.y = 0.02; roadM.receiveShadow = true; grp.add(roadM);
  { const c = new THREE.Color().setRGB(...(th.wet ? road.map(v => v * 0.8) : road).map(v => v / 255), THREE.SRGBColorSpace); roadM.material.userData.albedo = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }   // (ver G.albedoGain)
  // canteiro de concreto (perfil New Jersey simplificado) e defensas metálicas
  const conc = new THREE.MeshStandardMaterial({ color: 0xb8b4aa, roughness: 0.85 }), steel = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, roughness: 0.35, metalness: 0.7 });
  const nj = new THREE.Mesh(mergeGeometries([new THREE.BoxGeometry(LEN, 0.35, 0.8).translate(0, 0.175, 0), new THREE.BoxGeometry(LEN, 0.5, 0.3).translate(0, 0.6, 0)]), conc);
  nj.castShadow = nj.receiveShadow = true; grp.add(nj);
  for (const s of [-1, 1]) { const g = new THREE.Mesh(new THREE.BoxGeometry(LEN, 0.32, 0.06), steel); g.position.set(0, 0.62, s * HW.rail); g.castShadow = true; grp.add(g); }
  const nPost = 2 * LEN / 4, posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.75, 0.12).translate(0, 0.375, 0), steel, nPost), m4 = new THREE.Matrix4();
  for (let i = 0; i < nPost; i++) { m4.makeTranslation(-LEN / 2 + (i >> 1) * 4, 0, (i & 1 ? 1 : -1) * (HW.rail + 0.08)); posts.setMatrixAt(i, m4); }
  grp.add(posts);
  // postes de luz no canteiro a cada 48 m (acesos à noite)
  const nLamp = LEN / 48;
  const poleG = mergeGeometries([tint(new THREE.CylinderGeometry(0.09, 0.12, 9, 6).translate(0, 4.5, 0), 0x8d9096), tint(new THREE.BoxGeometry(0.1, 0.1, 6).translate(0, 9, 0), 0x8d9096)]);
  const poles = new THREE.InstancedMesh(poleG, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.6 }), nLamp);
  const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 0.18, 0.4), new THREE.MeshStandardMaterial({ color: 0x333333, emissive: night ? th.lamps : 0, emissiveIntensity: night ? 2.4 : 0 }), nLamp * 2);
  for (let i = 0; i < nLamp; i++) {
    const x = -LEN / 2 + i * 48; m4.makeTranslation(x, 0, 0); poles.setMatrixAt(i, m4);
    for (const s of [0, 1]) { m4.makeTranslation(x, 8.9, s ? 2.9 : -2.9); heads.setMatrixAt(i * 2 + s, m4); }
  }
  poles.castShadow = true; grp.add(poles, heads);
  // à noite: luz de verdade (ver G.LampSystem); os postes se repetem a cada 48 m, então o mapa de luz também
  if (night) W.lampDef = { list: [[0, 8.8, 2.9, 0, 5.5], [0, 8.8, -2.9, 0, -5.5]], period: 48, color: th.lamps, angle: 1.15, pen: 0.28, cut: 34, E0: 5, decay: 1 };
  for (const o of grp.children) o.frustumCulled = false;

  // ---- cenário (instâncias reaproveitadas; refeito só quando a câmera muda de bloco)
  const mat = (o = {}) => new THREE.MeshStandardMaterial({ roughness: 0.85, ...o });
  const treeG = mergeGeometries([tint(new THREE.CylinderGeometry(0.22, 0.3, 2.2, 6).translate(0, 1.1, 0), 0x6b4a2e), tint(new THREE.IcosahedronGeometry(2.3, 0).translate(0, 3.9, 0), 0xffffff)]);
  const pineG = mergeGeometries([tint(new THREE.CylinderGeometry(0.18, 0.26, 1.6, 6).translate(0, 0.8, 0), 0x6b4a2e), tint(new THREE.ConeGeometry(1.9, 6.5, 7).translate(0, 4.6, 0), 0xffffff)]);
  const cap = low ? 0.5 : 1, mk = (g, m, n, shadow = true) => { const o = new THREE.InstancedMesh(g, m, Math.ceil(n)); o.castShadow = shadow; o.receiveShadow = true; o.frustumCulled = false; o.count = 0; S.add(o); return o; };
  const I = {
    tree: mk(treeG, mat({ vertexColors: true }), 1400 * cap), pine: mk(pineG, mat({ vertexColors: true }), 700 * cap),
    body: mk(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), mat(), 500),
    roof: mk(new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0), mat({ roughness: 0.7 }), 500),
    silo: mk(new THREE.CylinderGeometry(1, 1, 1, 14).translate(0, 0.5, 0), mat({ roughness: 0.4, metalness: 0.6 }), 120),
    field: mk(new THREE.BoxGeometry(1, 0.06, 1).translate(0, 0.03, 0), mat({ roughness: 1 }), 260, false),
    fence: mk(new THREE.BoxGeometry(1, 0.08, 0.08).translate(0, 1, 0), mat({ color: 0x8b6b45 }), 400, false),
  };
  const q = new THREE.Quaternion(), up = V3(0, 1, 0), col = new THREE.Color(), P = V3(0, 0, 0), Sc = V3(1, 1, 1);
  const put = (o, x, y, z, sx, sy, sz, rot, hex) => { if (o.count >= o.instanceMatrix.count) return; q.setFromAxisAngle(up, rot); o.setMatrixAt(o.count, m4.compose(P.set(x, y, z), q, Sc.set(sx, sy, sz))); o.setColorAt(o.count, col.set(hex)); o.count++; };
  const GREENS = [0x3f6b2a, 0x4d7a30, 0x5a8a35, 0x36602a, 0x6b8f3a], CROPS = [0x7a9a3a, 0xc9b35a, 0x8a6a3e, 0x5f8a2e, 0xa8b04a, 0x6e5232], WALLS = [0xe8e2d0, 0xf0d9a8, 0xcfe0d8, 0xe9c9b4, 0xd6d6d6, 0xf3efe6, 0xb9cfe0], ROOFS = [0xa0442c, 0x8c3b26, 0x6b6b6b, 0xb5552f, 0x4a4a52];
  function chunk(i, side, base) {
    const reg = rngf(Math.floor(i / 5) * 7919 + side * 104729 + 17)(), r = rngf(i * 92821 + side * 68917 + 3);
    const kind = reg < 0.3 ? 'fazenda' : reg < 0.55 ? 'vila' : reg < 0.8 ? 'mata' : 'pasto';
    const X = i * CH - base, Z = v => side * v, blocks = [];
    const free = (x, z, rr) => blocks.every(b => Math.abs(b[0] - x) > b[2] + rr || Math.abs(b[1] - z) > b[3] + rr);
    if (kind === 'fazenda') {
      for (let k = 0, z = 22; k < 3; k++) { const d = 40 + r() * 90; put(I.field, X + CH / 2, 0, Z(z + d / 2), CH - 3, 1, d - 3, 0, CROPS[Math.floor(r() * CROPS.length)]); z += d; }
      if (r() < 0.5) {
        const bx = X + 20 + r() * 60, bz = 60 + r() * 120, L = 14 + r() * 8, D = 9 + r() * 4, H = 5 + r() * 2;
        put(I.body, bx, 0, Z(bz), L, H, D, 0, r() < 0.6 ? 0x8f2f22 : 0xd8cfb8); put(I.roof, bx, H, Z(bz), L * 1.1, 3, D * 1.15, 0, 0x5a5a5e);
        put(I.silo, bx + L / 2 + 5, 0, Z(bz), 3, 12 + r() * 4, 3, 0, 0xb9bdc2);
        put(I.body, bx - 4, 0, Z(bz + D + 8), 9, 3, 7, 0, WALLS[Math.floor(r() * WALLS.length)]); put(I.roof, bx - 4, 3, Z(bz + D + 8), 10, 2.2, 8, 0, ROOFS[0]);
      }
      put(I.fence, X + CH / 2, 0, Z(19), CH, 1, 1, 0, 0x8b6b45); put(I.fence, X + CH / 2, -0.45, Z(19), CH, 1, 1, 0, 0x8b6b45);
      for (let k = 0; k < 4; k++) put(r() < 0.5 ? I.tree : I.pine, X + r() * CH, 0, Z(20 + r() * 8), 1, 0.9 + r() * 0.4, 1, r() * 6, GREENS[Math.floor(r() * 5)]);
    } else if (kind === 'vila') {
      for (let x = X + 6; x < X + CH - 8; x += 14 + r() * 10) {
        if (r() < 0.2) continue;
        const L = 8 + r() * 5, D = 7 + r() * 4, H = 3 + r() * (r() < 0.2 ? 3 : 1.2), z = 30 + r() * 10, rot = (r() - 0.5) * 0.1;
        put(I.body, x + L / 2, 0, Z(z), L, H, D, rot, WALLS[Math.floor(r() * WALLS.length)]); put(I.roof, x + L / 2, H, Z(z), L * 1.12, 1.8 + r(), D * 1.15, rot, ROOFS[Math.floor(r() * ROOFS.length)]);
        blocks.push([x + L / 2, z, L / 2 + 2, D / 2 + 2]);
        if (r() < 0.5) put(I.tree, x + L / 2 + (r() - 0.5) * L, 0, Z(z + D / 2 + 4), 0.8, 0.8 + r() * 0.3, 0.8, r() * 6, GREENS[Math.floor(r() * 5)]);
      }
      for (let x = X + 10; x < X + CH - 10; x += 25 + r() * 20) {    // segunda fila, mais para dentro
        if (r() < 0.4) continue;
        const L = 9 + r() * 5, D = 8 + r() * 3, H = 3 + r() * 2, z = 60 + r() * 25;
        put(I.body, x, 0, Z(z), L, H, D, 0, WALLS[Math.floor(r() * WALLS.length)]); put(I.roof, x, H, Z(z), L * 1.12, 2, D * 1.15, 0, ROOFS[Math.floor(r() * ROOFS.length)]);
      }
      for (let k = 0; k < 10; k++) put(I.tree, X + r() * CH, 0, Z(100 + r() * 200), 1, 0.9 + r() * 0.5, 1, r() * 6, GREENS[Math.floor(r() * 5)]);
    } else if (kind === 'mata') {
      for (let k = 0; k < 40 * cap; k++) { const x = X + r() * CH, z = 20 + r() * (k < 25 ? 90 : 280); put(r() < 0.35 ? I.pine : I.tree, x, 0, Z(z), 1, 0.8 + r() * 0.8, 1, r() * 6, GREENS[Math.floor(r() * 5)]); }
    } else {
      for (let k = 0; k < 8; k++) put(I.tree, X + r() * CH, 0, Z(25 + r() * 250), 1.1, 0.9 + r() * 0.6, 1.1, r() * 6, GREENS[Math.floor(r() * 5)]);
      if (r() < 0.6) { const z = 40 + r() * 60; for (let k = 0; k < 2; k++) put(I.fence, X + CH / 2, -0.45 * k, Z(z), CH, 1, 1, 0, 0x8b6b45); }
      if (r() < 0.3) { const bx = X + r() * 80 + 10, bz = 70 + r() * 80; put(I.body, bx, 0, Z(bz), 10, 3.2, 8, 0, WALLS[Math.floor(r() * WALLS.length)]); put(I.roof, bx, 3.2, Z(bz), 11, 2.4, 9, 0, ROOFS[Math.floor(r() * ROOFS.length)]); }
    }
  }
  function rebuild(ci) {
    const base = ci * CH;
    for (const o of Object.values(I)) { o.count = 0; o.position.x = base; }
    for (let i = ci - NCH; i <= ci + NCH; i++) for (const s of [-1, 1]) chunk(i, s, base);
    for (const o of Object.values(I)) { o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true; }
  }

  // ---- trânsito
  const cars = fx.cars = T.hcars || T.lanes.flatMap(L => L.cars);
  if (cars.length && W.fleet) fx.fleet = new FleetView(S, W.fleet, { max: W.Q.r >= 3 ? 48 : 32, shadows: true, paint: !!W.Q.paint, blob: blobTex(), night });
  else if (cars.length) {
    const tm = fx.traffic = new THREE.InstancedMesh(lowCar(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.35 }), cars.length);
    fx.cols = cars.map(a => new THREE.Color(a.col)); tm.castShadow = true; tm.frustumCulled = false; S.add(tm); tm.setColorAt(0, col.set(0xffffff));
    if (night) { fx.lights = new THREE.InstancedMesh(lowCarLights(), new THREE.MeshBasicMaterial({ vertexColors: true }), cars.length); fx.lights.frustumCulled = false; S.add(fx.lights); }
  }
  fx.update = function (dt) {
    this.t += dt;
    const cx = W.camera.position.x, b = Math.round(cx / SNAP) * SNAP;
    grp.position.x = b;
    if (this.ground) this.ground.position.x = Math.round(cx / 240) * 240;
    const ci = Math.round(cx / CH); if (ci !== this.ck) { this.ck = ci; rebuild(ci); }
    if (this.fleet) this.fleet.update(cars, cx, W.camera.position.z, 230, dt, b);
    else if (this.traffic) {
      const tm = this.traffic; tm.position.x = b; if (this.lights) this.lights.position.x = b;
      let n = 0;   // só os perto da câmera
      cars.forEach((a, i) => { if (Math.abs(a.x - cx) > 220) return; m4.compose(P.set(a.x - b, 0, a.y), q.setFromAxisAngle(up, -a.h), Sc.set(1, 1, 1)); tm.setMatrixAt(n, m4); tm.setColorAt(n, this.cols[i]); if (this.lights) this.lights.setMatrixAt(n, m4); n++; });
      tm.count = n; tm.instanceMatrix.needsUpdate = tm.instanceColor.needsUpdate = true; if (this.lights) { this.lights.count = n; this.lights.instanceMatrix.needsUpdate = true; }
    }
  };
  fx.update(0);
  return fx;
}
const LANES_C = [2.8, 6.4, 10];

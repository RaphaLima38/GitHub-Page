// Renderização 3D (three.js): carro do modelo 3D, pistas, fumaça com física, marcas de pneu, luzes.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { rng } from './tracks.js?v=2.6.0';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const THEMES = {
  dia:   { sky: 0xb9c8d6, fog: [0xb9c8d6, 260, 620], ground: [86, 112, 58], groundAmp: 26, road: [62, 63, 66], sun: [0xfff1dc, 3.2], hemi: [0xdfeaff, 0x5a6a3a, 1.1], sunDir: [-0.5, 1, -0.35], smoke: 0xeeeeee, env: 0.55, wall: 'rail', bloom: 0, exposure: 1.0 },
  tarde: { sky: 0xd9b48a, fog: [0xd9b48a, 240, 600], ground: [118, 112, 104], groundAmp: 18, road: [118, 112, 104], sun: [0xffc58a, 3.6], hemi: [0xffe6c8, 0x6b5a48, 0.9], sunDir: [-0.9, 0.55, -0.25], smoke: 0xf2ede6, env: 0.5, wall: 'concrete', bloom: 0, exposure: 1.0 },
  noite: { sky: 0x0b0d14, fog: [0x0b0d14, 140, 420], ground: [30, 31, 35], groundAmp: 10, road: [40, 41, 44], sun: [0x8fa2ff, 0.5], hemi: [0x40507a, 0x0d0d10, 0.5], sunDir: [0.4, 1, 0.3], smoke: 0xa9adb6, env: 0.3, wall: 'concrete', bloom: 0.4, exposure: 1.0, lamps: 0xffa64d },
  tunel: { sky: 0x0d0b09, fog: [0x0d0b09, 160, 460], ground: [34, 29, 24], groundAmp: 12, road: [44, 40, 36], sun: [0xffd9a0, 0.6], hemi: [0x806040, 0x100c08, 0.55], sunDir: [0.3, 1, 0.2], smoke: 0xc9c0b2, env: 0.3, wall: 'concrete', bloom: 0.35, exposure: 1.0, lamps: 0xffb347 },
};

function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function noiseFill(x, w, h, base, amp, seed = 1) {
  const r = rng(seed), d = x.createImageData(w, h);
  for (let i = 0; i < d.data.length; i += 4) {
    const n = (r() - 0.5) * amp;
    d.data[i] = base[0] + n; d.data[i + 1] = base[1] + n * 0.98; d.data[i + 2] = base[2] + n * 0.95; d.data[i + 3] = 255;
  }
  x.putImageData(d, 0, 0);
}

export class World {
  constructor(canvas, quality = 'alto') {
    this.q = quality;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'baixo', powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'alto' ? 2 : quality === 'medio' ? 1.5 : 1));
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.enabled = quality !== 'baixo'; r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 1, 1500);
    this.pmrem = new THREE.PMREMGenerator(r);
    this.envTex = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.cam = { x: 0, y: 0, h: 60, init: false };
    this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.composer) this.composer.setSize(w, h);
  }
  // carrega os modelos de todos os carros (progresso somado)
  async loadCars(defs, onProgress) {
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    const prog = defs.map(() => 0); this.templates = {};
    await Promise.all(defs.map((d, i) => loader.loadAsync(d.model, e => {
      if (e.total) { prog[i] = e.loaded / e.total; onProgress && onProgress(prog.reduce((a, b) => a + b) / defs.length); }
    }).then(g => { this.templates[d.id] = this.prepModel(g.scene, d); })));
  }
  // ajustes de material feitos uma vez por modelo (vidro sem transmissão, luzes)
  prepModel(model, d) {
    const L = d.look, cache = new Map();
    if (L.scale) model.scale.setScalar(L.scale);
    const swap = (m, fn) => { if (!cache.has(m)) { const c = m.clone(); fn(c); cache.set(m, c); } return cache.get(m); };
    model.traverse(o => {
      if (!o.isMesh || !o.material) return;
      o.castShadow = true; o.receiveShadow = false;
      const m = o.material, n = m.name || '';
      if (L.glass(n)) o.material = swap(m, c => { c.color.set(0x14171b); c.transparent = true; c.opacity = L.glassOpacity || 0.88; c.roughness = 0.12; c.metalness = 0.1; if (c.transmission) c.transmission = 0; });
      else if (L.brake.test(n)) o.material = swap(m, c => { c.emissive = new THREE.Color(0xff1a0a); c.emissiveIntensity = 1.5; if (L.brakeSoft && c.map) c.emissiveMap = c.map; if (c.transmission) { c.transmission = 0; c.color.set(0x4a0303); c.opacity = 0.92; } c.userData.brake = true; });
      else if (L.head.test(n)) o.material = swap(m, c => { c.emissive = new THREE.Color(0xffffff); if (L.headSoft && c.map) { c.emissiveMap = c.map; c.emissiveIntensity = 0.35; } else c.emissiveIntensity = 1.5; });
      else if (L.covers && L.covers.test(n)) o.material = swap(m, c => { c.transmission = 0; c.transparent = true; c.opacity = 0.3; c.metalness = 0.2; c.roughness = 0.08; c.depthWrite = false; });   // lentes dos faróis
    });
    return model;
  }
  // clona o modelo com a pintura escolhida e cada carro com sua própria luz de freio
  cloneCar(d, paint) {
    const model = this.templates[d.id].clone(true), brakes = [], cache = new Map();
    model.traverse(o => {
      if (!o.isMesh || !o.material) return;
      const m = o.material;
      if (paint != null && d.look.paint.test(m.name)) { if (!cache.has(m)) { const c = m.clone(); c.color.set(paint); c.metalness = 0.5; c.roughness = 0.28; cache.set(m, c); } o.material = cache.get(m); }
      else if (m.userData.brake) { if (!cache.has(m)) { const c = m.clone(); cache.set(m, c); brakes.push(c); } o.material = cache.get(m); }
    });
    return { model, brakes };
  }

  // ------------------------------------------------------------ pista
  build(T) {
    const th = this.theme = THEMES[T.theme]; const S = this.scene;
    while (S.children.length) S.remove(S.children[0]);
    this.T = T; this.cars = []; this.dynamic = [];
    S.background = new THREE.Color(th.sky); S.fog = new THREE.Fog(th.fog[0], th.fog[1], th.fog[2]);
    S.environment = this.envTex; S.environmentIntensity = th.env;
    this.renderer.toneMappingExposure = th.exposure;
    const hemi = new THREE.HemisphereLight(th.hemi[0], th.hemi[1], th.hemi[2]); S.add(hemi);
    const sun = this.sun = new THREE.DirectionalLight(th.sun[0], th.sun[1]);
    sun.castShadow = this.renderer.shadowMap.enabled;
    const sz = this.q === 'alto' ? 2048 : 1024; sun.shadow.mapSize.set(sz, sz);
    Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    this.sunDir = V3(...th.sunDir).normalize();
    S.add(sun, sun.target);
    const b = T.bounds, W = b.maxX - b.minX, H = b.maxY - b.minY, cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
    // chão
    const gTex = canvasTex(512, 512, (x, w, h) => {
      noiseFill(x, w, h, th.ground, th.groundAmp, 3);
      if (T.theme === 'dia') { const r = rng(5); for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(${40 + r() * 40},${70 + r() * 50},${20 + r() * 20},.5)`; x.fillRect(r() * w, r() * h, 2 + r() * 6, 1 + r() * 3); } }
      if (T.theme === 'tarde') { x.strokeStyle = 'rgba(0,0,0,.18)'; x.lineWidth = 2; for (let k = 0; k <= w; k += 128) { x.beginPath(); x.moveTo(k, 0); x.lineTo(k, h); x.moveTo(0, k); x.lineTo(w, k); x.stroke(); } }
    });
    const tile = T.theme === 'tarde' ? 8 : 24;
    gTex.repeat.set((W + 400) / tile, (H + 400) / tile);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(W + 400, H + 400), new THREE.MeshStandardMaterial({ map: gTex, roughness: 0.95 }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(cx, 0, cy); ground.receiveShadow = true; S.add(ground);
    if (T.arena) this.buildArena(T); else this.buildRoad(T);
    // marcas de pneu e fumaça
    this.skids = new Skids(S, this.q === 'baixo' ? 3000 : 9000);
    this.smoke = new Smoke(S, this.q, th, this.camera, this.renderer.shadowMap.enabled && this.q === 'alto');
    // pós-processamento (brilho das luzes à noite)
    this.composer = null;
    if (th.bloom && this.q === 'alto') {
      const c = this.composer = new EffectComposer(this.renderer);
      c.addPass(new RenderPass(S, this.camera));
      c.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), th.bloom, 0.4, 0.92));
      c.addPass(new OutputPass());
      this.resize();
    }
    this.cam.init = false;
  }

  ribbon(T, o0, o1, y0, y1, { closed = true, vScale = 1, from = 0, to = T.N } = {}) {
    // faixa ao longo da linha central entre os deslocamentos laterais o0 e o1 (altura y0→y1 para muros)
    const pos = [], uv = [], idx = [], nrm = [];
    const n = closed ? T.N + 1 : to - from + 1;
    for (let k = 0; k < n; k++) {
      const i = (from + k) % T.N, nx = -T.TY[i], ny = T.TX[i], s = (k === T.N ? T.L : T.S[i] - (closed ? 0 : T.S[from])) / vScale;
      pos.push(T.X[i] + nx * o0, y0, T.Y[i] + ny * o0, T.X[i] + nx * o1, y1, T.Y[i] + ny * o1);
      uv.push(0, s, 1, s);
      if (y0 === y1) nrm.push(0, 1, 0, 0, 1, 0); else { const sg = Math.sign(o0) || 1; nrm.push(-nx * sg, 0, -ny * sg, -nx * sg, 0, -ny * sg); }
    }
    for (let k = 0; k < n - 1; k++) { const a = 2 * k; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setIndex(idx);
    return g;
  }

  buildRoad(T) {
    const th = this.theme, S = this.scene;
    // asfalto com faixas laterais
    const tTex = canvasTex(256, 512, (x, w, h) => {
      noiseFill(x, w, h, th.road, 26, 9);
      for (const c of [0.27, 0.73]) { const g = x.createLinearGradient(w * (c - 0.08), 0, w * (c + 0.08), 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(0,0,0,.09)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(w * (c - 0.08), 0, w * 0.16, h); }   // trilhos de pneu
      x.fillStyle = 'rgba(235,235,230,.85)'; x.fillRect(w * 0.02, 0, w * 0.018, h); x.fillRect(w * 0.962, 0, w * 0.018, h);
      if (T.id !== 'contribuicoes') { x.fillStyle = 'rgba(235,225,180,.7)'; x.fillRect(w * 0.494, 0, w * 0.012, h * 0.45); }
    });
    tTex.repeat.set(1, 1);
    const road = new THREE.Mesh(this.ribbon(T, -T.halfW, T.halfW, 0.02, 0.02, { vScale: 12 }), new THREE.MeshStandardMaterial({ map: tTex, roughness: 0.82, metalness: 0, side: THREE.DoubleSide }));
    road.receiveShadow = true; S.add(road);
    if (T.offGrip < 1) {   // área de escape (terra/brita)
      const eTex = canvasTex(128, 256, (x, w, h) => noiseFill(x, w, h, T.theme === 'dia' ? [120, 102, 74] : [70, 66, 60], 40, 4));
      for (const sg of [-1, 1]) { const m = new THREE.Mesh(this.ribbon(T, sg < 0 ? -(T.wallD - 0.3) : T.halfW, sg < 0 ? -T.halfW : T.wallD - 0.3, 0.012, 0.012, { vScale: 6 }), new THREE.MeshStandardMaterial({ map: eTex, roughness: 1, side: THREE.DoubleSide })); m.receiveShadow = true; S.add(m); }
    }
    // zebras
    const kTex = canvasTex(64, 128, (x, w, h) => { for (let k = 0; k < 4; k++) { x.fillStyle = k % 2 ? '#e8e6e1' : '#c8231b'; x.fillRect(0, k * h / 4, w, h / 4); } });
    for (const k of T.kerbs) {
      const o0 = k.side < 0 ? T.halfW - 0.15 : -T.halfW - 0.95, o1 = k.side < 0 ? T.halfW + 0.95 : -T.halfW + 0.15;
      const m = new THREE.Mesh(this.ribbon(T, o0, o1, 0.035, 0.035, { closed: false, from: k.i0, to: k.i1, vScale: 2.4 }), new THREE.MeshStandardMaterial({ map: kTex, roughness: 0.7, side: THREE.DoubleSide }));
      m.receiveShadow = true; S.add(m);
    }
    // muros / guard-rail
    const wallMat = th.wall === 'rail'
      ? new THREE.MeshStandardMaterial({ color: 0xb7bcc2, metalness: 0.8, roughness: 0.35, side: THREE.DoubleSide })
      : new THREE.MeshStandardMaterial({ map: canvasTex(256, 64, (x, w, h) => { noiseFill(x, w, h, [150, 146, 140], 20, 11); for (let i = 0; i < w; i += 64) { x.fillStyle = 'rgba(200,30,20,.75)'; x.fillRect(i, h * 0.55, 32, h * 0.3); } }), roughness: 0.9, side: THREE.DoubleSide });
    if (wallMat.map) wallMat.map.repeat.set(1, 1);
    const wh = th.wall === 'rail' ? [0.45, 0.85] : [0, 1.0];
    for (const sg of [-1, 1]) {
      const m = new THREE.Mesh(this.ribbon(T, sg * T.wallD, sg * T.wallD, wh[0], wh[1], { vScale: 4 }), wallMat);
      // muro vertical: ajusta a posição da base/topo
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i += 2) { p.setY(i, wh[0]); p.setY(i + 1, wh[1]); }
      for (let i = 0; i < p.count; i += 2) { p.setX(i + 1, p.getX(i)); p.setZ(i + 1, p.getZ(i)); }
      m.geometry.computeVertexNormals(); m.castShadow = true; m.receiveShadow = true; S.add(m);
      if (th.wall === 'rail') {      // postes do guard-rail
        const post = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.75, 0.14), new THREE.MeshStandardMaterial({ color: 0x6d7278, metalness: 0.6, roughness: 0.5 }), Math.ceil(T.N / 4));
        const mtx = new THREE.Matrix4(); let n = 0;
        for (let i = 0; i < T.N; i += 4) { mtx.makeTranslation(T.X[i] - T.TY[i] * sg * (T.wallD + 0.15), 0.37, T.Y[i] + T.TX[i] * sg * (T.wallD + 0.15)); post.setMatrixAt(n++, mtx); }
        post.count = n; post.castShadow = true; S.add(post);
      }
    }
    // linha de largada
    const sTex = canvasTex(64, 64, (x, w, h) => { for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#eee'; x.fillRect(i * 8, j * 8, 8, 8); } }, true);
    sTex.repeat.set(T.halfW * 2 / 1.2, 1);
    const sl = new THREE.Mesh(new THREE.PlaneGeometry(T.halfW * 2, 1.2), new THREE.MeshStandardMaterial({ map: sTex, roughness: 0.8 }));
    sl.rotation.x = -Math.PI / 2; sl.rotation.z = -Math.atan2(T.TY[0], T.TX[0]) + Math.PI / 2; sl.position.set(T.X[0], 0.03, T.Y[0]); sl.receiveShadow = true; S.add(sl);
    // cenário por tema
    if (T.theme === 'dia') this.trees(T);
    if (T.theme === 'noite') { this.buildings(T); this.lamps(T, 24, T.wallD + 1.2); }
    if (T.theme === 'tunel') { this.lamps(T, 18, T.wallD - 0.05, true); if (T.cells) this.cells(T); }
  }

  trees(T) {
    const r = rng(21), pts = [], b = T.bounds;
    for (let k = 0; k < 2600 && pts.length < 650; k++) {
      const x = b.minX - 40 + r() * (b.maxX - b.minX + 80), y = b.minY - 40 + r() * (b.maxY - b.minY + 80);
      let d = 1e9; for (let i = 0; i < T.N; i += 6) d = Math.min(d, Math.hypot(T.X[i] - x, T.Y[i] - y));
      if (d > T.wallD + 4) pts.push([x, y, 0.7 + r() * 0.8]);
    }
    const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.9, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), pts.length);
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.35, 2.2, 6), new THREE.MeshStandardMaterial({ color: 0x4a3626 }), pts.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    pts.forEach(([x, y, s], i) => {
      m.compose(V3(x, 3.6 * s, y), q.setFromEuler(new THREE.Euler(r(), r() * 6, r())), V3(s, s * 1.25, s)); crown.setMatrixAt(i, m);
      crown.setColorAt(i, c.setHSL(0.24 + r() * 0.08, 0.42 + r() * 0.18, 0.17 + r() * 0.09));
      m.compose(V3(x, 1.1 * s, y), new THREE.Quaternion(), V3(s, s, s)); trunk.setMatrixAt(i, m);
    });
    crown.castShadow = trunk.castShadow = true; this.scene.add(crown, trunk);
  }
  buildings(T) {
    const r = rng(33), b = T.bounds, list = [];
    for (let k = 0; k < 1800 && list.length < 220; k++) {
      const w = 10 + r() * 22, d = 10 + r() * 22, x = b.minX - 60 + r() * (b.maxX - b.minX + 120), y = b.minY - 60 + r() * (b.maxY - b.minY + 120);
      let near = 1e9; for (let i = 0; i < T.N; i += 5) near = Math.min(near, Math.hypot(T.X[i] - x, T.Y[i] - y));
      if (near > T.wallD + Math.max(w, d) / 2 + 6 && !list.some(o => Math.abs(o[0] - x) < (o[2] + w) / 2 + 3 && Math.abs(o[1] - y) < (o[3] + d) / 2 + 3)) list.push([x, y, w, d, 8 + r() * 40]);
    }
    const win = canvasTex(64, 128, (x, w, h) => { x.fillStyle = '#0b0c10'; x.fillRect(0, 0, w, h); const r2 = rng(4); for (let j = 4; j < h; j += 10) for (let i = 4; i < w; i += 10) if (r2() < 0.35) { x.fillStyle = r2() < 0.8 ? '#ffcf8a' : '#bcd8ff'; x.globalAlpha = 0.4 + r2() * 0.6; x.fillRect(i, j, 5, 6); } });
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.8, emissive: 0xffffff, emissiveMap: win, emissiveIntensity: 0.9 }), list.length);
    const m = new THREE.Matrix4();
    list.forEach(([x, y, w, d, hgt], i) => { m.compose(V3(x, hgt / 2, y), new THREE.Quaternion(), V3(w, hgt, d)); mesh.setMatrixAt(i, m); });
    mesh.castShadow = true; mesh.receiveShadow = true; this.scene.add(mesh);
  }
  lamps(T, every, off, both = false) {
    const th = this.theme, heads = [], pools = [];
    for (let i = 0, k = 0; i < T.N; i += every, k++) for (const sg of both ? [-1, 1] : [k % 2 ? -1 : 1]) {
      heads.push([T.X[i] - T.TY[i] * sg * off, T.Y[i] + T.TX[i] * sg * off]);
      pools.push([T.X[i] - T.TY[i] * sg * (off - 3.5), T.Y[i] + T.TX[i] * sg * (off - 3.5)]);
    }
    const head = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, 0.25, 0.6), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: th.lamps, emissiveIntensity: 2.2 }), heads.length);
    const poolTex = canvasTex(128, 128, (x, w, h) => { const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,200,120,.22)'); g.addColorStop(1, 'rgba(255,200,120,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); }, false);
    const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: th.lamps }), pools.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    heads.forEach(([x, y], i) => { m.compose(V3(x, 5.5, y), new THREE.Quaternion(), V3(1, 1, 1)); head.setMatrixAt(i, m); });
    pools.forEach(([x, y], i) => { m.compose(V3(x, 0.05, y), q, V3(16, 16, 16)); pool.setMatrixAt(i, m); });
    pool.renderOrder = 1; this.scene.add(head, pool);
    // poucas luzes reais que acompanham a câmera (iluminam carro e fumaça)
    this.lampPos = pools; this.lampLights = [];
    if (this.q !== 'baixo') for (let i = 0; i < 6; i++) { const L = new THREE.PointLight(th.lamps, 0, 22, 1.6); this.scene.add(L); this.lampLights.push(L); }
  }
  cells(T) {
    const g = T.grid, list = T.cells;
    const mesh = this.cellMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(g.CELL, 0.05, g.CELL), new THREE.MeshBasicMaterial({ color: 0xffffff }), list.length);
    const m = new THREE.Matrix4();
    list.forEach((c, i) => { m.makeTranslation(g.X0 + c.c * g.PITCH + g.CELL / 2, 0.03, g.Y0 + c.r * g.RS); mesh.setMatrixAt(i, m); });
    this.scene.add(mesh); this.paintCells();
  }
  paintCells() {
    const AM = ['#3b342d', '#6b4a1c', '#a56d1d', '#dc9425', '#ffc46b'], P = ['#ffb347', '#ff4a3d'], c = new THREE.Color();
    this.T.cells.forEach((cell, i) => this.cellMesh.setColorAt(i, c.set(cell.owner >= 0 ? P[cell.owner] : AM[cell.lv]).multiplyScalar(cell.owner >= 0 ? 1.4 : 1)));
    this.cellMesh.instanceColor.needsUpdate = true;
  }

  buildArena(T) {
    const S = this.scene, [x0, y0, W, H] = T.rect;
    // faixas pintadas: círculos e linhas do pátio
    const paint = canvasTex(1024, 640, (x, w, h) => {
      x.clearRect(0, 0, w, h); const sx = w / W, sy = h / H;
      x.strokeStyle = 'rgba(245,240,225,.75)'; x.lineWidth = 6;
      for (const [cx, cy, rad] of [[150, 82, 9], [52, 84, 7]]) { x.beginPath(); x.arc(cx * sx, cy * sy, rad * sx, 0, 6.283); x.stroke(); }
      x.setLineDash([30, 20]); x.beginPath(); x.moveTo(30 * sx, 38 * sy); x.lineTo(150 * sx, 38 * sy); x.stroke(); x.setLineDash([]);
      x.fillStyle = 'rgba(245,200,60,.8)'; for (let i = 0; i < 12; i++) x.fillRect((10 + i * 15) * sx, 6 * sy, 8 * sx, 2.5 * sy);
      x.font = `bold ${10 * sx}px sans-serif`; x.fillStyle = 'rgba(245,240,225,.55)'; x.fillText('PILOTAR', 70 * sx, 112 * sy);
    }, false);
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: paint, transparent: true, roughness: 0.8 }));
    decal.rotation.x = -Math.PI / 2; decal.position.set(x0 + W / 2, 0.02, y0 + H / 2); decal.receiveShadow = true; S.add(decal);
    // muros de concreto + contêineres nos cantos
    const mat = new THREE.MeshStandardMaterial({ color: 0x9c968e, roughness: 0.9 });
    for (const [ax, ay, bx, by] of T.walls) {
      const len = Math.hypot(bx - ax, by - ay), m = new THREE.Mesh(new THREE.BoxGeometry(len + 0.6, 1.1, 0.6), mat);
      m.position.set((ax + bx) / 2, 0.55, (ay + by) / 2); m.rotation.y = -Math.atan2(by - ay, bx - ax); m.castShadow = m.receiveShadow = true; S.add(m);
    }
    const cols = [0x2f5d8a, 0xa13b2a, 0x3d6b45, 0xc48a2a];
    let k = 0;
    for (const [cx, cy] of [[-10, -8], [W + 10, -8], [-10, H + 8], [W + 10, H + 8], [W / 2, -9], [W / 2 + 14, -9]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(12, 2.6, 2.5), new THREE.MeshStandardMaterial({ color: cols[k++ % 4], roughness: 0.7, metalness: 0.3 }));
      m.position.set(cx, 1.3, cy); m.castShadow = true; S.add(m);
    }
  }
  cones(list) {
    const geo = new THREE.ConeGeometry(0.28, 0.75, 14), mat = new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.6 });
    const band = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 });
    return list.map(c => {
      const g = new THREE.Group(), cone = new THREE.Mesh(geo, mat); cone.position.y = 0.375; cone.castShadow = true;
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.12, 14), band); ring.position.y = 0.45;
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.05, 0.55), mat); base.position.y = 0.025;
      g.add(cone, ring, base); this.scene.add(g); return g;
    });
  }

  // ------------------------------------------------------------ carros
  addCar(car, d, paint) {
    const root = new THREE.Group(), body = new THREE.Group(), { model, brakes } = this.cloneCar(d, paint), L = d.look;
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const top = pred => { const out = []; if (pred) model.traverse(o => { for (let p = o.parent; p; p = p.parent) if (out.includes(p)) return; if (pred(o)) out.push(o); }); return out; };
    const wheels = top(L.wheel), tires = top(L.tire), discs = top(L.fixed);
    const ctr = o => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
    const wc = wheels.map(ctr), zf = Math.max(...wc.map(c => c.z)), zr = Math.min(...wc.map(c => c.z));
    // ponto da física (centro de massa) fica a `a` metros do eixo dianteiro
    const zcg = zf - car.s.a * (zf - zr) / (car.s.a + car.s.b);
    model.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -zcg);
    body.add(model); root.add(body); this.scene.add(root); root.updateMatrixWorld(true);
    const pivots = wheels.map(w => {
      const c = ctr(w), steer = new THREE.Group(), spin = new THREE.Group();
      root.worldToLocal(c); steer.position.copy(c); steer.add(spin); root.add(steer); root.updateMatrixWorld(true);
      const near = list => list.reduce((a, b) => (ctr(a).distanceTo(ctr(w)) < ctr(b).distanceTo(ctr(w)) ? a : b));
      spin.attach(w); if (tires.length) spin.attach(near(tires)); if (discs.length) steer.attach(near(discs));
      return { steer, spin, front: c.z > 0, driven: (c.z > 0) === car.fwd };
    });
    const v = { root, body, pivots, car, brakeMeshes: brakes, exhaust: null };
    // chamas do escape
    const fTex = canvasTex(64, 64, (x) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,245,210,1)'); g.addColorStop(0.35, 'rgba(255,150,40,.9)'); g.addColorStop(1, 'rgba(255,60,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }, false);
    const fMat = new THREE.SpriteMaterial({ map: fTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    v.flames = (Array.isArray(L.exhaust[0]) ? L.exhaust : [L.exhaust]).map(e => {   // uma chama por saída
      const flame = new THREE.Sprite(fMat); flame.position.set(e[0], e[1], -car.s.b - e[2]); flame.scale.set(1.2, 1.2, 1); flame.visible = false; root.add(flame); return flame;
    });
    // faróis à noite
    if (this.theme.lamps || this.T.theme === 'noite' || this.T.theme === 'tunel') {
      for (const sx of [-0.62, 0.62]) {
        const L = new THREE.SpotLight(0xeef3ff, 22, 50, 0.42, 0.5, 1.2); L.position.set(sx, 0.75, car.s.a + d.look.lights);
        L.target.position.set(sx * 1.3, 0, car.s.a + 18); root.add(L, L.target);
      }
    }
    this.cars.push(v); return v;
  }

  syncCar(v, dt) {
    const c = v.car;
    v.root.position.set(c.x, 0, c.y); v.root.rotation.y = Math.PI / 2 - c.h;
    // balanço da carroceria (inclina na curva, mergulha na freada)
    v.body.rotation.x += (-c.ax * 0.0032 - v.body.rotation.x) * Math.min(1, dt * 8);
    v.body.rotation.z += (-c.ay * 0.0042 - v.body.rotation.z) * Math.min(1, dt * 8);
    for (const p of v.pivots) {
      if (p.front) p.steer.rotation.y = -c.delta;
      p.spin.rotation.x = p.driven ? c.wheelSpin : c.wheelRoll;
    }
    const br = c.input.brake && c.speed > 0.5 || c.input.hb;
    for (const m of v.brakeMeshes) m.emissiveIntensity = br ? 6 : 1.2;
    const fl = c.pop > 0 && Math.random() < 0.6, fs = 0.7 + Math.random() * 0.9;
    for (const f of v.flames) { f.visible = fl && Math.random() < 0.85; if (f.visible) f.scale.set(fs * (v.flames.length > 1 ? 0.75 : 1), fs * (v.flames.length > 1 ? 0.75 : 1), 1); }
  }

  // ------------------------------------------------------------ câmera e quadro
  frame(dt, cars, two) {
    const c0 = cars[0]; if (!c0) return;
    let tx, ty, th;
    if (two && cars[1]) {
      const a = cars[0], b = cars[1];
      tx = (a.x + b.x) / 2; ty = (a.y + b.y) / 2;
      th = Math.max(80, Math.hypot(a.x - b.x, a.y - b.y) * 1.2 + 50);
    } else {
      tx = c0.x + c0.vx * 0.55; ty = c0.y + c0.vy * 0.55;
      th = (62 + Math.min(45, c0.speed * 0.8)) * (this.zoom || 1);
    }
    if (this.menuShift) { const vw = 2 * th * Math.tan(16 * Math.PI / 180) * this.camera.aspect; tx -= vw * 0.2; }
    const cm = this.cam;
    if (!cm.init) { cm.x = tx; cm.y = ty; cm.h = th; cm.init = true; }
    const k = Math.min(1, dt * 3.2);
    cm.x += (tx - cm.x) * k; cm.y += (ty - cm.y) * k; cm.h += (th - cm.h) * Math.min(1, dt * 1.6);
    const shake = this.shake || 0; this.shake = Math.max(0, shake - dt * 3);
    const sx = (Math.random() - 0.5) * shake, sy = (Math.random() - 0.5) * shake;
    this.camera.position.set(cm.x + sx, cm.h, cm.y + cm.h * 0.24 + sy);
    this.camera.lookAt(cm.x + sx, 0, cm.y + sy);
    // sol e sombra acompanham a câmera
    this.sun.target.position.set(cm.x, 0, cm.y); this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 120);
    const s = Math.max(45, cm.h * 0.75); Object.assign(this.sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s }); this.sun.shadow.camera.updateProjectionMatrix();
    // luzes dos postes mais próximas
    if (this.lampLights && this.lampLights.length) {
      const near = this.lampPos.map(p => [p, (p[0] - cm.x) ** 2 + (p[1] - cm.y) ** 2]).sort((a, b) => a[1] - b[1]);
      this.lampLights.forEach((L, i) => { const p = near[i] && near[i][0]; if (p) { L.position.set(p[0], 5, p[1]); L.intensity = 55; } });
    }
  }
  render() { if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera); }

  // ------------------------------------------------------------ garagem: carro girando num showroom
  initShowroom() {
    const S = new THREE.Scene(), sr = this.sr = { scene: S, cam: new THREE.PerspectiveCamera(28, 1, 0.1, 120), vel: 0.3, car: null };
    S.background = canvasTex(4, 256, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#060504'); g.addColorStop(0.55, '#1a140f'); g.addColorStop(1, '#0d0b09'); x.fillStyle = g; x.fillRect(0, 0, w, h); }, false);
    S.fog = new THREE.Fog(0x0d0b09, 14, 34);
    S.environment = this.envTex; S.environmentIntensity = 0.55;
    S.add(new THREE.HemisphereLight(0xfff1e0, 0x15100b, 0.5));
    const spot = (col, I, pos, shadow) => { const L = new THREE.SpotLight(col, I, 40, 0.55, 0.7, 2); L.position.set(...pos); L.target.position.set(0, 0.4, 0); if (shadow && this.renderer.shadowMap.enabled) { L.castShadow = true; L.shadow.mapSize.set(1024, 1024); L.shadow.bias = -0.0005; } S.add(L, L.target); return L; };
    spot(0xffffff, 520, [3, 9, 5], true); spot(0xffb347, 260, [-6, 4, -7]); spot(0xdfe8ff, 140, [-7, 3, 5]);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x15120e, roughness: 0.45, metalness: 0.25 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; S.add(floor);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshBasicMaterial({ map: canvasTex(128, 128, (x) => { const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(245,165,36,.16)'); g.addColorStop(1, 'rgba(245,165,36,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); }, false), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.rotation.x = -Math.PI / 2; glow.position.y = 0.004; S.add(glow);
    const table = sr.table = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.26, 0.08, 96), new THREE.MeshStandardMaterial({ color: 0x1c1814, roughness: 0.3, metalness: 0.7 }));
    disc.position.y = 0.04; disc.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.27, 3.34, 96), new THREE.MeshBasicMaterial({ color: 0xf5a524 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.006;
    table.add(disc); S.add(table, ring);
  }
  showCar(d, paint) {
    if (!this.sr) this.initShowroom();
    const sr = this.sr; if (sr.car) sr.table.remove(sr.car);
    const { model } = this.cloneCar(d, paint);
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model), g = new THREE.Group();
    model.position.set(-(box.min.x + box.max.x) / 2, 0.08 - box.min.y, -(box.min.z + box.max.z) / 2);
    g.add(model); sr.table.add(g); sr.car = g;
    if (sr.id !== d.id) sr.vel = 3.2; sr.id = d.id;
  }
  renderShowroom(dt) {
    const sr = this.sr; if (!sr) return;
    sr.vel += ((sr.drag ? 0 : 0.3) - sr.vel) * Math.min(1, dt * 2.2);
    sr.table.rotation.y += sr.vel * dt;
    const w = innerWidth, h = innerHeight, asp = w / h, wide = w > 760, cam = sr.cam, t = Math.tan(14 * Math.PI / 180);
    const frac = wide ? Math.max(0.45, 1 - 460 / w) : 0.95, r = Math.max(9.5, 2.7 / (t * asp * frac));
    cam.aspect = asp; cam.position.set(0, 1.25 + r * 0.17, r); cam.lookAt(0, 0.62, 0);
    if (wide) cam.setViewOffset(w, h, -w * Math.max(0.21, Math.min(0.27, 230 / w)), 0, w, h); else cam.setViewOffset(w, h, 0, h * 0.2, w, h);
    this.renderer.toneMappingExposure = 1;
    this.renderer.render(sr.scene, cam);
  }
}

// ---------------------------------------------------------------- marcas de pneu (fita no chão, buffer circular)
class Skids {
  constructor(scene, max) {
    this.max = max; this.n = 0;
    const g = this.g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 4 * 3); this.col = new Float32Array(max * 4 * 4);
    const idx = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) { const a = i * 4; idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6); }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide }));
    m.frustumCulled = false; m.renderOrder = 2; scene.add(m);
  }
  add(ax, ay, bx, by, a, w = 0.24) {
    const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy); if (l < 0.02 || l > 4) return;
    const nx = -dy / l * w / 2, ny = dx / l * w / 2, i = this.n % this.max, p = i * 12, c = i * 16;
    this.pos.set([ax + nx, 0.04, ay + ny, ax - nx, 0.04, ay - ny, bx + nx, 0.04, by + ny, bx - nx, 0.04, by - ny], p);
    for (let k = 0; k < 4; k++) this.col.set([0.03, 0.03, 0.03, a], c + k * 4);
    this.n++;
    this.g.attributes.position.needsUpdate = true; this.g.attributes.color.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- fumaça de pneu com física
// Cada partícula é um bocado de fumaça com massa. Nasce pequena e densa no contato do pneu (jato que a banda de
// rodagem joga para trás quando gira em falso, ou de lado quando o carro escorrega) ou acumula dentro da caixa de
// roda e escapa pelas frestas: pelo lado do pneu, por trás e por baixo do carro. Depois é levada pelo ar (vento,
// redemoinhos, a esteira atrás do carro e o ar arrastado colado à lataria), contorna a carroceria sem atravessá-la,
// espalha rente ao chão, sobe devagar enquanto está quente e se dilui enquanto cresce.
// Desenho: quads virados para a câmera com textura de nuvem (densidade + relevo), iluminados pelas luzes reais da
// cena (sol, céu, postes e faróis), com a sombra do carro, autossombreamento da nuvem e brilho contra o sol.
const SMOKE_Q = { baixo: [1100, 30], medio: [2000, 55], alto: [3200, 85] };   // [máx. partículas, partículas/s por roda]
const CAR_FLOOR = 0.16, CAR_BELT = 0.8;                                        // assoalho e linha de cintura (início da cabine)
let SMOKE_TEX = null;
function smokeAtlas() {                 // 4 variações de "couve-flor" de 256 px: RGB = relevo (normal), A = densidade
  const T = 256, S = T * 2, d = new Uint8Array(S * S * 4), r = rng(91), P = new Float32Array(4096);
  for (let i = 0; i < P.length; i++) P[i] = r();
  const vn = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const g = (a, b) => P[((b & 63) << 6) | (a & 63)];
    return (g(xi, yi) * (1 - ux) + g(xi + 1, yi) * ux) * (1 - uy) + (g(xi, yi + 1) * (1 - ux) + g(xi + 1, yi + 1) * ux) * uy;
  };
  const fbm = (x, y) => vn(x, y) * 0.5 + vn(x * 2.1, y * 2.1) * 0.25 + vn(x * 4.3, y * 4.3) * 0.15 + vn(x * 8.7, y * 8.7) * 0.1;
  const h = new Float32Array(T * T), a = new Float32Array(T * T);
  for (let v = 0; v < 4; v++) {
    const bl = [], ox = (v & 1) * T, oy = (v >> 1) * T, so = v * 17.3;
    for (let b = 0; b < 9 + v * 2; b++) {
      const ang = r() * 6.283, dist = Math.pow(r(), 0.8) * 0.2;
      bl.push([0.5 + Math.cos(ang) * dist, 0.5 + Math.sin(ang) * dist * 0.9, 0.1 + r() * 0.12 * (1 - dist * 2)]);
    }
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
      const u = (i + 0.5) / T, w = (j + 0.5) / T, n = fbm(u * 7 + so, w * 7 + so);
      let hh = 0, de = 0;
      for (const [bx, by, br] of bl) {
        const q = ((u - bx) ** 2 + (w - by) ** 2) / (br * br);
        if (q < 1) { const s = Math.sqrt(1 - q) * br; if (s > hh) hh = s; de += (1 - q) * (1 - q); }
      }
      const core = 1 - Math.exp(-1.7 * de), rr = Math.hypot(u - 0.5, w - 0.5);
      h[j * T + i] = hh + (n - 0.5) * 0.03;
      a[j * T + i] = core * Math.min(1, Math.max(0, 0.1 + n * 0.9 + core * 0.3)) * Math.min(1, Math.max(0, (0.49 - rr) / 0.1));
    }
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
      const hx = (h[j * T + Math.min(T - 1, i + 1)] - h[j * T + Math.max(0, i - 1)]) * T * 0.5;
      const hy = (h[Math.min(T - 1, j + 1) * T + i] - h[Math.max(0, j - 1) * T + i]) * T * 0.5;
      const l = Math.hypot(hx, hy, 1), o = ((oy + j) * S + ox + i) * 4;
      d[o] = (-hx / l * 0.5 + 0.5) * 255; d[o + 1] = (-hy / l * 0.5 + 0.5) * 255; d[o + 2] = 255 / l; d[o + 3] = Math.min(1, a[j * T + i]) * 255;
    }
  }
  const tex = new THREE.DataTexture(d, S, S);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.needsUpdate = true;
  return tex;
}
// forma do carro para colisão e esteira (coordenadas da física: x, y no chão; z = altura)
function smokeCar(c) {
  const S = c.s, ch = Math.cos(c.h), sh = Math.sin(c.h), U = Math.hypot(c.vx, c.vy);
  const ex = U > 0.5 ? c.vx / U : ch, ey = U > 0.5 ? c.vy / U : sh, cb = Math.abs(ex * ch + ey * sh), sb = Math.abs(-ex * sh + ey * ch);
  const hl = S.hl || 2.3, hw = S.hw || 0.95, Lw = 2.5 + 0.12 * U;
  return { x: c.x, y: c.y, ch, sh, vx: c.vx, vy: c.vy, r: c.r || 0, U, ex, ey, hl, hw, hh: S.hh || 1.3,
    Lb: hl * cb + hw * sb, Wb: hl * sb + hw * cb, Lw, R2: (hl + 3.5 * Lw + 3) ** 2, N2: (hl + 1.5) ** 2 };
}
// empurra o ponto (lx, ly, z) para fora de uma caixa do carro; devolve a penetração e a normal em SM_N
const SM_N = [0, 0, 0];
function smokeBox(lx, ly, z, cx, hx, hy, z0, z1, r) {
  const px = hx + r - Math.abs(lx - cx), py = hy + r - Math.abs(ly), pt = z1 + r - z, pb = z - z0 + r;
  if (px <= 0 || py <= 0 || pt <= 0 || pb <= 0) return 0;
  let m = px; SM_N[0] = lx > cx ? 1 : -1; SM_N[1] = 0; SM_N[2] = 0;
  if (py < m) { m = py; SM_N[0] = 0; SM_N[1] = ly > 0 ? 1 : -1; }
  if (pt < m) { m = pt; SM_N[0] = 0; SM_N[1] = 0; SM_N[2] = 1; }
  if (pb < m) { m = pb; SM_N[0] = 0; SM_N[1] = 0; SM_N[2] = -1; }
  return m;
}
const smooth01 = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

class Smoke {
  constructor(scene, q, th, camera, shadows) {
    const [max, rate] = SMOKE_Q[q] || SMOKE_Q.medio;
    Object.assign(this, { max, rate, mk: 85 / rate, n: 0, t: 0, cam: camera, wheels: new WeakMap(), grid: new Map(), pool: [], cars: [] });
    this.arrs = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'age', 'life', 's0', 'ent', 'm', 'heat', 'rot', 'spin', 'gk', 'sz', 'al', 'vr'].map(k => (this[k] = new Float32Array(max)));
    this.key = new Uint32Array(max);
    const pg = new THREE.PlaneGeometry(1, 1), g = this.g = new THREE.InstancedBufferGeometry();
    g.index = pg.index; g.setAttribute('position', pg.attributes.position); g.setAttribute('normal', pg.attributes.normal);
    this.iA = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.iB = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iA', this.iA); g.setAttribute('iB', this.iB); g.instanceCount = 0;
    const U = this.U = {
      uTex: { value: SMOKE_TEX || (SMOKE_TEX = smokeAtlas()) }, uNC: { value: 0 },
      uCar: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uCarB: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
      uSun: { value: new THREE.Vector3(...th.sunDir).normalize() },
      uScat: { value: new THREE.Color(th.sun[0]).multiplyScalar(th.sun[1] * 0.35) },
      uAmb: { value: new THREE.Color(0xffffff).multiplyScalar(0.12 + th.env * 0.45) },
    };
    const mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(th.smoke).lerp(new THREE.Color(0xdfe1e4), 0.6), transparent: true, depthWrite: false });
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec4 iA; attribute vec4 iB; varying vec2 vQ; varying vec4 vB; varying vec3 vWp; varying float vSz;`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3( viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2] );')
        .replace('#include <begin_vertex>', `vec3 camR = vec3( viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0] );
vec3 camU = vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] );
vec3 transformed = iA.xyz + ( camR * position.x + camU * position.y ) * iA.w;
vQ = position.xy; vB = iB; vWp = transformed; vSz = iA.w;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
uniform sampler2D uTex; uniform vec4 uCar[4]; uniform vec4 uCarB[4]; uniform int uNC; uniform vec3 uSun; uniform vec3 uScat; uniform vec3 uAmb;
varying vec2 vQ; varying vec4 vB; varying vec3 vWp; varying float vSz;
float smkBox( vec3 p, vec3 b ) { vec3 q = abs( p ) - b; return length( max( q, 0.0 ) ) + min( max( q.x, max( q.y, q.z ) ), 0.0 ); }`)
        .replace('#include <map_fragment>', `float rc = cos( vB.y ), rs = sin( vB.y );
vec2 sq = clamp( mat2( rc, rs, -rs, rc ) * vQ + 0.5, 0.004, 0.996 );
float sv = floor( vB.z + 0.001 ), fresh = fract( vB.z );
vec4 tx = texture2D( uTex, ( vec2( mod( sv, 2.0 ), floor( sv * 0.5 ) ) + sq ) * 0.5 );
// partícula macia: some suavemente encostando no chão, na lataria (e dentro do carro) e muito perto da câmera
float soft = clamp( vWp.y / ( 0.1 + vSz * 0.15 ), 0.0, 1.0 ) * smoothstep( 1.2, 4.5, distance( vWp, cameraPosition ) );
for ( int k = 0; k < 4; k ++ ) {
  if ( k >= uNC ) break;
  vec2 dd = vWp.xz - uCar[ k ].xy; vec4 cb = uCarB[ k ];
  vec3 lp = vec3( dd.x * uCar[ k ].z + dd.y * uCar[ k ].w, vWp.y, - dd.x * uCar[ k ].w + dd.y * uCar[ k ].z );
  float sd = min( smkBox( lp - vec3( 0.0, 0.48, 0.0 ), vec3( cb.x, 0.32, cb.y ) - 0.1 ),
                  smkBox( lp - vec3( -0.15, ( 0.8 + cb.z ) * 0.5, 0.0 ), vec3( cb.x * 0.52, ( cb.z - 0.8 ) * 0.5, cb.y * 0.8 ) - 0.1 ) ) - 0.1;
  soft *= smoothstep( 0.0, 0.3 + vSz * 0.05, sd );
}
diffuseColor.a *= tx.a * vB.x * soft;
if ( diffuseColor.a < 0.003 ) discard;
diffuseColor.rgb *= mix( 1.0, 0.58, fresh );`)
        .replace('#include <normal_fragment_maps>', `vec2 nt = mat2( rc, -rs, rs, rc ) * ( tx.xy * 2.0 - 1.0 );
normal = normalize( vec3( nt * 0.9, max( tx.z, 0.15 ) ) );`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float ph = pow( max( dot( normalize( vWp - cameraPosition ), uSun ), 0.0 ), 6.0 );
totalEmissiveRadiance += diffuseColor.rgb * ( uAmb * mix( 0.5, 1.0, vB.w ) + uScat * ph * ( 1.0 - 0.6 * tx.a ) * vB.w );`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.directDiffuse *= vB.w; reflectedLight.indirectDiffuse *= mix( 0.55, 1.0, vB.w );`);
    };
    const mesh = this.mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.receiveShadow = !!shadows; mesh.matrixAutoUpdate = false; mesh.visible = false;
    scene.add(mesh);
  }
  spawn(x, y, z, vx, vy, vz, s0, m, heat) {
    let i = this.n;
    if (i >= this.max) {              // cheio: troca o bocado mais velho de uma pequena amostra
      let best = -1; i = 0;
      for (let k = 0; k < 6; k++) { const j = (Math.random() * this.max) | 0, v = this.age[j] / this.life[j]; if (v > best) { best = v; i = j; } }
    } else this.n++;
    this.x[i] = x; this.y[i] = y; this.z[i] = z; this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0; this.life[i] = 5 + Math.random() * 6; this.s0[i] = s0; this.ent[i] = 0; this.m[i] = Math.min(0.95, m * this.mk); this.heat[i] = heat;
    this.rot[i] = Math.random() * 6.283; this.spin[i] = (Math.random() - 0.5) * 0.9; this.gk[i] = 0.8 + Math.random() * 0.45; this.vr[i] = (Math.random() * 4) | 0;
    this.sz[i] = s0; this.al[i] = 0;
  }
  kill(i) { const l = --this.n; if (i !== l) for (const a of this.arrs) a[i] = a[l]; }
  // roda i: 0/1 = dianteira esq./dir., 2/3 = traseira esq./dir. (x à frente, y à esquerda)
  wheelFrame(c, i) {
    const S = c.s, sg = i & 1 ? -1 : 1, ch = Math.cos(c.h), sh = Math.sin(c.h), rear = i > 1;
    const lx = rear ? -S.b - 0.05 : S.a, ly = sg * (rear ? 0.8 : 0.82), dx = lx * ch - ly * sh, dy = lx * sh + ly * ch;
    const pvx = c.vx - (c.r || 0) * dy, pvy = c.vy + (c.r || 0) * dx;
    return { sg, ch, sh, lx, ly, pvx, pvy, vl: pvx * ch + pvy * sh, vt: -pvx * sh + pvy * ch, R: S.wheelR || 0.34 };
  }
  // solta um bocado em coordenadas do carro; velocidade = parte da velocidade da roda + (rvx, rvy) nos eixos do carro
  puff(c, f, lx, ly, z, rvx, rvy, vz, carry, s0, m, heat) {
    this.spawn(c.x + lx * f.ch - ly * f.sh, c.y + lx * f.sh + ly * f.ch, z,
      f.pvx * carry + rvx * f.ch - rvy * f.sh, f.pvy * carry + rvx * f.sh + rvy * f.ch, vz, s0, m, heat);
  }
  // pneu escorregando (k = intensidade): parte sai direto do contato, parte vai para a caixa de roda
  tire(c, j, rear, k, dt) {
    let W = this.wheels.get(c);
    if (!W) this.wheels.set(c, W = [0, 1, 2, 3].map(() => ({ res: 0, acc: 0, racc: 0, sp: 0 })));
    const i = (rear ? 2 : 0) + j, w = W[i], f = this.wheelFrame(c, i), driven = rear === !c.fwd;
    // velocidade da banda de rodagem contra o asfalto: girando em falso, travada (freio de mão) ou de lado
    const sp = driven ? (c.spin || 0) * (9 + Math.abs(f.vl) * 0.35) : 0, lock = rear && c.input && c.input.hb ? Math.abs(f.vl) * 0.8 : 0;
    const slip = Math.hypot(Math.max(sp, lock), f.vt), prod = Math.min(1.2, k) * (0.3 + 0.7 * Math.min(1, slip / 9));
    w.res += prod * dt; w.sp = sp;
    w.acc += prod * dt * this.rate * 0.45;
    for (; w.acc >= 1; w.acc--) {
      const u = Math.random();
      // no contato a borracha anda a (-sp) em relação ao chão: o jato sai para trás; de lado, vai junto com o pneu
      const jx = sp > lock ? -sp * (0.2 + 0.25 * u) : f.vl * 0.35, jy = f.vt * 0.45 + (Math.random() - 0.5) * 0.8;
      this.puff(c, f, f.lx - f.R * (0.35 + 0.3 * Math.random()), f.ly + (Math.random() - 0.5) * 0.26, 0.05 + 0.1 * Math.random(),
        jx, jy, 0.3 + 0.6 * Math.random(), 0, 0.26 + 0.18 * Math.random(), 0.8, 1);
    }
  }
  // a caixa de roda vai soltando o que acumulou (continua soltando um pouco depois que o pneu para de patinar)
  arch(c, w, i, dt) {
    if (w.res < 1e-3) { w.res = 0; return; }
    const out = w.res * (1 - Math.exp(-dt / 0.18)); w.res -= out; w.racc += out * this.rate * 0.6;
    if (w.racc < 1) return;
    const f = this.wheelFrame(c, i), R = f.R, sg = f.sg;
    for (; w.racc >= 1; w.racc--) {
      const u = Math.random(), v = Math.random(), p = Math.random();
      if (p < 0.42) {            // fresta entre o pneu e o para-lama: sai de lado, por cima e por trás do pneu
        const a = Math.PI * (0.1 + 0.85 * u);
        this.puff(c, f, f.lx - R * 1.05 * Math.cos(a), f.ly + sg * (0.19 + 0.06 * v), R + R * 0.85 * Math.sin(a),
          -0.3 - 0.06 * w.sp * Math.sin(a), sg * (0.5 + 1.5 * v), 0.15 + 0.4 * u, 0.8, 0.22 + 0.16 * v, 0.6, 0.8);
      } else if (p < 0.75) {     // por trás do pneu, rente ao chão (escapa por baixo do para-choque)
        this.puff(c, f, f.lx - R * (0.9 + 0.35 * u), f.ly + (v - 0.5) * 0.3, 0.06 + 0.1 * u,
          -(0.6 + 0.12 * w.sp) * (0.6 + 0.6 * v), (v - 0.5) * 0.6, 0.15 + 0.3 * u, 0.7, 0.28 + 0.18 * v, 0.7, 0.9);
      } else {                   // pelo lado de dentro, para baixo do carro
        this.puff(c, f, f.lx + (u - 0.6) * R, f.ly - sg * (0.3 + 0.1 * v), 0.05 + 0.06 * u,
          -(0.4 + 0.08 * w.sp) * u, -sg * (0.3 + 0.6 * v), 0.05, 0.75, 0.28 + 0.15 * v, 0.55, 0.7);
      }
    }
  }
  update(dt, cars, wind) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.05); const t = (this.t += dt);
    for (const c of cars) { const W = this.wheels.get(c); if (W) for (let i = 0; i < 4; i++) this.arch(c, W[i], i, dt); }
    const C = this.cars = cars.map(smokeCar);
    const X = this.x, Y = this.y, Z = this.z, VX = this.vx, VY = this.vy, VZ = this.vz, A = this.age, wx0 = wind[0], wy0 = wind[1];
    for (let i = 0; i < this.n; i++) {
      const age = (A[i] += dt), x = X[i], y = Y[i], z = Z[i];
      const sz = this.s0[i] + this.gk[i] * (1.35 * Math.sqrt(age) + 0.22 * age) + this.ent[i];
      // ar neste ponto: vento (mais fraco rente ao chão) + redemoinhos que crescem com o tamanho do bocado
      const gz = Math.min(1, 0.35 + z * 0.6), ta = (0.3 + 0.09 * Math.min(sz, 6)) * gz;
      const p1 = 0.33 * x + 0.4 * t, q1 = 0.29 * y - 0.31 * t, p2 = 0.87 * x - 0.66 * t + 1.3 + z * 0.4, q2 = 0.79 * y + 0.57 * t + 0.7;
      let ax = wx0 * (0.45 + 0.55 * gz) + ta * (Math.sin(p1) * Math.cos(q1) + 0.6 * Math.sin(p2) * Math.cos(q2));
      let ay = wy0 * (0.45 + 0.55 * gz) - ta * (Math.cos(p1) * Math.sin(q1) + 0.6 * Math.cos(p2) * Math.sin(q2));
      let az = 0.22 * ta * Math.sin(0.5 * x + 0.8 * t + 0.3 * y) * Math.cos(0.45 * y - 0.5 * t);
      for (const c of C) {
        const dx = x - c.x, dy = y - c.y; if (dx * dx + dy * dy > c.R2) continue;
        const lx = dx * c.ch + dy * c.sh, ly = -dx * c.sh + dy * c.ch;
        const ox = Math.max(0, Math.abs(lx) - c.hl), oy = Math.max(0, Math.abs(ly) - c.hw), oz = Math.max(0, z - c.hh), dOut = Math.sqrt(ox * ox + oy * oy + oz * oz);
        if (dOut < 1) {          // ar colado à lataria anda junto com o carro (embaixo, entre assoalho e chão, metade)
          const under = z < CAR_FLOOR && ox === 0 && oy === 0, f = (1 - dOut) * (under ? 0.5 : 0.8);
          ax += (c.vx - c.r * dy - ax) * f; ay += (c.vy + c.r * dx - ay) * f;
          if (under) {           // o que fica preso embaixo escapa pelas bordas
            const l = Math.hypot(lx, ly * 2) + 0.1;
            ax += (lx * c.ch - ly * c.sh) / l * 0.9; ay += (lx * c.sh + ly * c.ch) / l * 0.9;
          }
        }
        if (c.U > 2) {           // esteira: atrás do carro (no sentido do movimento) o ar é puxado junto, sobe e gira
          const al = dx * c.ex + dy * c.ey, pp = -dx * c.ey + dy * c.ex, s = -al - c.Lb;
          if (s > 0) {
            const wd = c.Wb + 0.2 * s, f = Math.exp(-s / c.Lw - (pp / wd) ** 2 - z * 0.45), sw = 0.14 * c.U * f, ph = s * 0.8 - t * 2.7, inw = -pp / wd * 0.12 * c.U * f;
            ax += c.vx * 0.42 * f - c.ey * inw + sw * Math.sin(ph + pp * 1.9);
            ay += c.vy * 0.42 * f + c.ex * inw + sw * Math.cos(ph * 0.8 + z * 1.6);
            az += Math.min(1.5, 0.05 * c.U * f) + 0.5 * sw * Math.sin(ph * 1.3 + pp);
          }
        }
      }
      // o bocado segue o ar com atraso (o jato recém-saído do pneu perde a força rápido); cisalhamento o faz crescer
      const kd = 1 - Math.exp(-dt * (1.5 + 4.5 * Math.exp(-age * 2.5))), rvx = ax - VX[i], rvy = ay - VY[i];
      this.ent[i] += 0.035 * Math.sqrt(rvx * rvx + rvy * rvy) * dt;
      VX[i] += rvx * kd; VY[i] += rvy * kd;
      const hz = (this.heat[i] *= Math.exp(-dt / 1.4));
      VZ[i] += (az + 0.1 + 0.75 * hz - VZ[i]) * kd;
      let nx = x + VX[i] * dt, ny = y + VY[i] * dt, nz = z + VZ[i] * dt, floorZ = 0.04 + Math.min(0.5, sz * 0.12);
      // carroceria: não atravessa; embaixo do carro fica presa entre o assoalho e o chão
      const r = Math.min(0.32, 0.06 + sz * 0.05);
      for (const c of C) {
        const dx = nx - c.x, dy = ny - c.y; if (dx * dx + dy * dy > c.N2) continue;
        let lx = dx * c.ch + dy * c.sh, ly = -dx * c.sh + dy * c.ch;
        if (Math.abs(lx) < c.hl && Math.abs(ly) < c.hw && nz < CAR_FLOOR) {
          floorZ = 0.03; if (nz > CAR_FLOOR - 0.03) { nz = CAR_FLOOR - 0.03; if (VZ[i] > 0) VZ[i] = 0; }
          continue;
        }
        for (let b = 0; b < 2; b++) {
          const m = b ? smokeBox(lx, ly, nz, -0.15, c.hl * 0.52, c.hw * 0.8, CAR_BELT - 0.05, c.hh, r) : smokeBox(lx, ly, nz, 0, c.hl, c.hw, CAR_FLOOR, CAR_BELT, r);
          if (!m) continue;
          lx += SM_N[0] * m; ly += SM_N[1] * m; nz += SM_N[2] * m;
          const wnx = SM_N[0] * c.ch - SM_N[1] * c.sh, wny = SM_N[0] * c.sh + SM_N[1] * c.ch;
          const vn = (VX[i] - c.vx + c.r * dy) * wnx + (VY[i] - c.vy - c.r * dx) * wny + VZ[i] * SM_N[2];
          if (vn < 0) { VX[i] -= wnx * vn; VY[i] -= wny * vn; VZ[i] -= SM_N[2] * vn; }
        }
        nx = c.x + lx * c.ch - ly * c.sh; ny = c.y + lx * c.sh + ly * c.ch;
      }
      if (nz < floorZ) {         // no chão: espalha para os lados em vez de entrar
        nz = floorZ;
        if (VZ[i] < 0) { const hv = Math.hypot(VX[i], VY[i]) + 1e-3, sp = -VZ[i] * 0.4; VX[i] += VX[i] / hv * sp; VY[i] += VY[i] / hv * sp; VZ[i] = 0; }
      }
      X[i] = nx; Y[i] = ny; Z[i] = Math.min(12, nz);
      this.rot[i] += this.spin[i] * dt; this.spin[i] *= Math.exp(-dt * 0.3);
      const mm = (this.m[i] *= Math.exp(-dt / 10)), kA = (this.s0[i] + 0.35) / (sz + 0.35);
      const al = Math.min(0.92, mm * kA * kA * Math.min(1, age * 14) * (1 - smooth01(0.65, 1, age / this.life[i])));
      this.sz[i] = sz; this.al[i] = al;
      if (age > this.life[i] || (age > 0.8 && al < 0.0025)) { this.kill(i); i--; }
    }
    this.draw(C);
  }
  draw(C) {
    const n = this.n, X = this.x, Y = this.y, Z = this.z, SZ = this.sz, AL = this.al;
    this.mesh.visible = n > 0; this.g.instanceCount = n;
    const U = this.U; U.uNC.value = Math.min(4, C.length);
    C.slice(0, 4).forEach((c, k) => { U.uCar.value[k].set(c.x, c.y, c.ch, c.sh); U.uCarB.value[k].set(c.hl, c.hw, c.hh, 0); });
    if (!n) return;
    // autossombreamento: quanto mais fumaça acima (para onde está o sol), mais escuro embaixo
    const G = this.grid, CS = 1.6; G.clear(); let pc = 0;
    const bin = z => (z < 0.7 ? 0 : z < 1.8 ? 1 : 2), cellOf = i => Math.floor(X[i] / CS) * 100003 + Math.floor(Y[i] / CS);
    for (let i = 0; i < n; i++) {
      const k = cellOf(i); let cell = G.get(k);
      if (!cell) { cell = this.pool[pc] || (this.pool[pc] = new Float32Array(3)); cell[0] = cell[1] = cell[2] = 0; pc++; G.set(k, cell); }
      cell[bin(Z[i])] += AL[i] * SZ[i] * SZ[i] * 0.6;
    }
    // ordem de desenho: do mais longe para o mais perto da câmera
    const cp = this.cam.position, K = this.key;
    for (let i = 0; i < n; i++) {
      const dx = X[i] - cp.x, dy = Z[i] - cp.y, dz = Y[i] - cp.z;
      K[i] = Math.min(1048575, (Math.sqrt(dx * dx + dy * dy + dz * dz) * 600) | 0) * 4096 + i;
    }
    const ks = K.subarray(0, n).sort(), a = this.iA.array, b = this.iB.array;
    for (let j = 0; j < n; j++) {
      const i = ks[n - 1 - j] & 4095, cell = G.get(cellOf(i)), bz = bin(Z[i]);
      let od = cell[bz] * 0.5; for (let q = bz + 1; q < 3; q++) od += cell[q];
      const o = j * 4;
      a[o] = X[i]; a[o + 1] = Z[i]; a[o + 2] = Y[i]; a[o + 3] = SZ[i];
      b[o] = AL[i]; b[o + 1] = this.rot[i]; b[o + 2] = this.vr[i] + Math.min(0.98, Math.exp(-this.age[i] / 0.7)); b[o + 3] = Math.max(0.32, Math.exp(-od * 0.3 / (CS * CS)));
    }
    for (const at of [this.iA, this.iB]) { at.clearUpdateRanges(); at.addUpdateRange(0, n * 4); at.needsUpdate = true; }
  }
}

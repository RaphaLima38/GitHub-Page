// Renderização 3D (three.js): carro do modelo 3D, pistas, fumaça com física, marcas de pneu, luzes.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { rng } from './tracks.js?v=5.2';
import { buildCity4 } from './cidade3d.js?v=5.2';
import { buildHighway } from './estrada3d.js?v=5.2';
import { ExhaustFx, sparkTex } from './flames.js?v=5.2';
import { qmat } from './capota.js?v=5.2';
import { Sonic } from './sonico.js?v=5.2';
import { Debris } from './destroco.js?v=5.2';
import { CarDamage } from './dano.js?v=5.2';
import * as G from './gfx.js?v=5.2';
import { loadFleet, heroModel, maskPaint } from './frota3d.js?v=5.2';
import { fleetDefs } from './frota.js?v=5.2';
// pintura com verniz dos carros da frota: a mesma máscara (só a lata pinta; o verniz também só nela)
const fleetPaint = m => { const p = maskPaint(G.paintMat(m)); p.metalness = m.metalness; p.roughness = m.roughness; p.clearcoatMap = m.roughnessMap; return p; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const V3 = (x, y, z) => new THREE.Vector3(x, y, z), V2 = new THREE.Vector2();
const RANK = { minimo: 0, baixo: 1, medio: 2, alto: 3, ultra: 4 };
const THEMES = {
  dia:   { sky: 0xb9c8d6, fog: [0xb9c8d6, 260, 620], ground: [86, 112, 58], groundAmp: 26, road: [62, 63, 66], sun: [0xfff1dc, 3.2], hemi: [0xdfeaff, 0x5a6a3a, 1.1], sunDir: [-0.5, 1, -0.35], smoke: 0xeeeeee, env: 0.55, wall: 'rail', bloom: 0, exposure: 1.0 },
  tarde: { sky: 0xd9b48a, fog: [0xd9b48a, 240, 600], ground: [118, 112, 104], groundAmp: 18, road: [118, 112, 104], sun: [0xffc58a, 3.6], hemi: [0xffe6c8, 0x6b5a48, 0.9], sunDir: [-0.9, 0.55, -0.25], smoke: 0xf2ede6, env: 0.5, wall: 'concrete', bloom: 0, exposure: 1.0 },
  noite: { sky: 0x0b0d14, fog: [0x0b0d14, 140, 420], ground: [30, 31, 35], groundAmp: 10, road: [40, 41, 44], sun: [0x8fa2ff, 0.5], hemi: [0x40507a, 0x0d0d10, 0.5], sunDir: [0.4, 1, 0.3], smoke: 0xa9adb6, env: 0.3, wall: 'concrete', bloom: 0.4, exposure: 1.0, lamps: 0xffa64d },
  // cidade: mesmo céu do horário escolhido, chão gramado
  cdia: { sky: 0xaec4d8, fog: [0xaec4d8, 300, 760], ground: [84, 110, 56], groundAmp: 24, road: [58, 59, 62], sun: [0xfff1dc, 3.2], hemi: [0xdfeaff, 0x5a6a3a, 1.1], sunDir: [-0.5, 1, -0.35], smoke: 0xeeeeee, env: 0.6, bloom: 0, exposure: 1.0, grass: true },
  ctarde: { sky: 0xe0a978, fog: [0xd9a57c, 280, 720], ground: [100, 102, 56], groundAmp: 22, road: [68, 65, 63], sun: [0xffb574, 3.4], hemi: [0xffe0c0, 0x5f5a3c, 0.85], sunDir: [-0.9, 0.42, -0.3], smoke: 0xf2ede6, env: 0.5, bloom: 0, exposure: 1.0, grass: true },
  cnoite: { sky: 0x0a0d16, fog: [0x0a0d16, 180, 520], ground: [26, 32, 24], groundAmp: 10, road: [38, 39, 42], sun: [0x8fa2ff, 0.45], hemi: [0x3c4a70, 0x0c0d0c, 0.5], sunDir: [0.4, 1, 0.3], smoke: 0xa9adb6, env: 0.3, bloom: 0.4, exposure: 1.0, lamps: 0xffa64d, grass: true },
  tunel: { sky: 0x0d0b09, fog: [0x0d0b09, 160, 460], ground: [34, 29, 24], groundAmp: 12, road: [44, 40, 36], sun: [0xffd9a0, 0.6], hemi: [0x806040, 0x100c08, 0.55], sunDir: [0.3, 1, 0.2], smoke: 0xc9c0b2, env: 0.3, wall: 'concrete', bloom: 0.35, exposure: 1.0, lamps: 0xffb347 },
};

// clima: nublado, chuva (pista molhada, menos aderência, gotas caindo) e neblina, por cima do tema do horário
const WEATHER = {
  nublado: { sun: 0.32, hemi: 1.05, grey: 0.55, fog: 0.85, fogNear: 0 },
  chuva: { sun: 0.16, hemi: 0.85, grey: 0.75, fog: 0.5, fogNear: 0, wet: true, rain: 1, dark: 0.72 },
  neblina: { sun: 0.45, hemi: 1, grey: 0.85, fog: 0.32, fogNear: 30 },
};
export const __THEMES = THEMES;
export function weatherTheme(base, w) {
  const W = WEATHER[w]; if (!W) return base;
  const th = { ...base }, grey = new THREE.Color(base.lamps ? 0x14171d : 0x9aa2aa);
  const mix = c => new THREE.Color(c).lerp(grey, W.grey).multiplyScalar(W.dark || 1).getHex();
  th.sky = mix(base.sky); th.fog = [mix(base.fog[0]), W.fogNear || base.fog[1] * W.fog, base.fog[2] * W.fog];
  th.sun = [new THREE.Color(base.sun[0]).lerp(new THREE.Color(0xdde3ea), 0.5).getHex(), base.sun[1] * W.sun];
  th.hemi = [new THREE.Color(base.hemi[0]).lerp(grey, 0.3).getHex(), base.hemi[1], base.hemi[2] * W.hemi];
  th.wet = !!W.wet; th.rain = W.rain || 0; th.env = base.env * (W.wet ? 1.1 : 0.9);
  return th;
}
// gotas de chuva: riscos que caem numa caixa em volta da câmera (presas ao mundo, não à tela)
class Rain {
  constructor(scene, n) {
    this.n = n; this.p = new Float32Array(n * 6); this.d = new Float32Array(n * 4); const r = rng(77);
    for (let i = 0; i < n; i++) this.d.set([r() * 200, r() * 200, r() * 34, 19 + r() * 9], i * 4);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    this.g = g; this.mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xc4d0dc, transparent: true, opacity: 0.36, depthWrite: false }));
    this.mesh.frustumCulled = false; scene.add(this.mesh);
  }
  update(dt, cx, cy, h) {
    const P = this.p, D = this.d, wx = 2.6, wz = 1.3, BW = Math.max(90, h * 1.7), BD = Math.max(70, h * 1.2);
    for (let i = 0; i < this.n; i++) {
      const o = i * 4, k = i * 6, v = D[o + 3];
      D[o] += wx * dt; D[o + 1] += wz * dt; D[o + 2] -= v * dt; if (D[o + 2] < 0) D[o + 2] += 34;
      const X = cx + (((D[o] - cx) % BW) + BW) % BW - BW / 2, Z = cy + (((D[o + 1] - cy) % BD) + BD) % BD - BD / 2, Y = D[o + 2];
      P[k] = X; P[k + 1] = Y; P[k + 2] = Z; P[k + 3] = X + wx * 0.04; P[k + 4] = Y - v * 0.04; P[k + 5] = Z + wz * 0.04;
    }
    this.g.attributes.position.needsUpdate = true;
  }
}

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

// alívio automático para PCs fracos: cada passo tira primeiro o que menos aparece
// (s = escala da resolução; soft = sombra suave; shadows/bloom = liga/desliga; smoke = nível da fumaça)
// objetos repetidos espalhados pela pista inteira: um grupo por pedaço de 120 m, para o que está fora da tela (e da
// sombra) ser descartado inteiro; `o` é o InstancedMesh modelo (geometria e material), que não entra na cena
function splitInst(scene, o, mats, cols, cast, recv = false, cell = 120) {
  const B = new Map(), p = new THREE.Vector3();
  mats.forEach((m, i) => { p.setFromMatrixPosition(m); const k = Math.floor(p.x / cell) + ':' + Math.floor(p.z / cell); let b = B.get(k); if (!b) B.set(k, b = []); b.push(i); });
  for (const ids of B.values()) {
    const g = new THREE.InstancedMesh(o.geometry, o.material, ids.length);
    ids.forEach((id, j) => { g.setMatrixAt(j, mats[id]); if (cols) g.setColorAt(j, cols[id]); });
    g.castShadow = !!cast; g.receiveShadow = recv; g.computeBoundingSphere(); scene.add(g);
  }
  o.dispose();
}
export const LADDER = [
  { s: 1, txt: 'qualidade cheia' },
  { s: 0.85, aa: 4, txt: 'resolução 85%' },
  { s: 0.85, aa: 4, soft: false, smoke: 'medio', txt: 'resolução 85%, sombras simples' },
  { s: 0.75, soft: false, bloom: false, smoke: 'medio', txt: 'resolução 75%, sombras simples, sem brilho' },
  { s: 0.75, shadows: false, bloom: false, smoke: 'baixo', txt: 'resolução 75%, sem sombras' },
  { s: 0.62, shadows: false, bloom: false, smoke: 'baixo', txt: 'resolução 62%, sem sombras' },
  { s: 0.5, shadows: false, bloom: false, smoke: 'baixo', txt: 'resolução 50%, sem sombras' },
];
export class World {
  constructor(canvas, quality = 'alto') {
    if (!G.QUALITY[quality]) quality = 'alto';
    const Q = this.Q = G.QUALITY[quality]; this.q = quality;
    // (Alta e Ultra: o antisserrilhado é feito no pós-processamento)
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: Q.aa && !Q.post, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pr));
    // placa de vídeo (e se o navegador está desenhando pelo processador, sem aceleração)
    let gpu = ''; try { const gl = r.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); gpu = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || ''); } catch (e) {}
    this.gpu = gpu.replace(/^ANGLE \((.*)\)$/, '$1').replace(/ Direct3D.*$/, ''); this.soft = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu);
    this.basePR = r.getPixelRatio(); this.lvl = 0;
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.enabled = Q.shadow > 0; r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 1, 1500);
    this.pmrem = new THREE.PMREMGenerator(r); G.shadowPass(r, () => this.shadowHook);
    this.cam = { x: 0, y: 0, h: 60, init: false }; this.cutU = G.cutUniforms();
    if (Q.post) this.post = new G.Post(r, Q.post);
    this.hlU = G.beamUniforms();   // facho dos faróis e lanternas no chão (ver G.HL_FRAG)
    this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.post) { const v = this.renderer.getDrawingBufferSize(V2); this.post.setSize(v.x, v.y); }
  }
  setLevel(l) {
    l = Math.max(0, Math.min(LADDER.length - 1, l | 0)); this.lvl = l;
    const L = LADDER[l], r = this.renderer, sh = this.Q.shadow > 0 && L.shadows !== false, type = L.soft === false ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    r.setPixelRatio(this.basePR * L.s);
    if (sh !== r.shadowMap.enabled || type !== r.shadowMap.type) {
      r.shadowMap.enabled = sh; r.shadowMap.type = type;
      this.scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => { m.needsUpdate = true; }); });
      this.extraShadows();
      if (this.sun) { this.sun.castShadow = sh; this.sun.shadow.mapSize.set(this.shadowSize(), this.shadowSize()); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    }
    this.noBloom = L.bloom === false;
    if (this.post) this.post.setSamples(Math.min(this.Q.post.samples, L.aa || 8));   // (Ultra: 8× → 4× já no primeiro alívio)
    this.resize();
  }
  shadowSize() { return LADDER[this.lvl].soft !== false ? this.Q.shadow : Math.min(1024, this.Q.shadow); }
  // sombras dos postes: ficam enquanto houver sombra (só são refeitas quando passa carro perto); as do farol (refeitas
  // todo quadro) saem junto com a sombra suave
  extraShadows() {
    const on = this.renderer.shadowMap.enabled, hl = on && LADDER[this.lvl].soft !== false;
    if (this.lampSys) this.lampSys.setShadows(on);
    for (const v of this.cars || []) for (const L of v.heads || []) if (L.userData.sh) { L.castShadow = hl; L.map = hl ? G.beamTex() : null; }
  }
  // carrega os modelos de todos os carros (progresso somado)
  // (e a frota do trânsito: um arquivo com os 10 carros comuns, que também viram carros da garagem no modo admin)
  async loadCars(defs, onProgress) {
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    const prog = defs.map(() => 0).concat(0), tell = (i, e) => { if (e.total) { prog[i] = e.loaded / e.total; onProgress && onProgress(prog.reduce((a, b) => a + b) / prog.length); } };
    this.templates = {}; await G.simplifierReady;
    const fleet = loadFleet(loader, 'assets/frota.glb', e => tell(defs.length, e)).then(F => {
      this.fleet = F; this.fleetDefs = fleetDefs(F.cars);
      for (const d of this.fleetDefs) this.templates[d.id] = this.prepModel(heroModel(F, d.fid), d);
      for (const d of defs) if (d.fid) {   // carros da garagem feitos com a frota (Uno): física, luzes e escape vêm dela
        const f = this.fleetDefs.find(x => x.fid === d.fid); d.spec = f.spec; d.look = f.look;
        this.templates[d.id] = this.prepModel(heroModel(F, d.fid), d);
      }
    }).catch(e => { console.warn('frota', e); this.fleet = null; this.fleetDefs = []; for (let i = defs.length - 1; i >= 0; i--) if (defs[i].fid) defs.splice(i, 1); });
    // (rede ruim: tenta cada modelo até 3 vezes; se ainda falhar, o erro sobe e o main.js mostra o aviso com "Tentar de novo")
    const get = (d, n = 3) => loader.loadAsync(d.model, e => tell(defs.indexOf(d), e)).catch(e => { if (--n <= 0) throw new Error(`modelo ${d.model}: ${e && e.message || e}`); return new Promise(r => setTimeout(r, 800)).then(() => get(d, n)); });
    await Promise.all(defs.filter(d => d.model).map(d => get(d).then(g => { this.templates[d.id] = this.prepModel(g.scene, d); })).concat(fleet));
  }
  // ajustes de material feitos uma vez por modelo (vidro sem transmissão, luzes)
  prepModel(model, d) {
    const L = d.look, cache = new Map();
    if (L.scale) model.scale.setScalar(L.scale);
    const swap = (m, fn, nw) => { if (!cache.has(m)) { const c = nw || m.clone(); fn(c); cache.set(m, c); } return cache.get(m); };
    model.traverse(o => {
      if (!o.isMesh || !o.material) return;
      o.castShadow = true; o.receiveShadow = false;
      const m = o.material, n = m.name || '';
      if (L.paint.test(n) && this.Q.paint) o.material = swap(m, c => c, m.userData.mask ? fleetPaint(m) : G.paintMat(m));
      else if (L.glass(n)) o.material = swap(m, c => { c.color.set(0x14171b); c.transparent = true; c.opacity = L.glassOpacity || 0.88; c.roughness = 0.12; c.metalness = 0.1; if (c.transmission) c.transmission = 0; });
      else if (L.brake.test(n)) o.material = swap(m, c => { c.emissive = new THREE.Color(0xff1a0a); c.emissiveIntensity = 1.5; if (L.brakeSoft && c.map) c.emissiveMap = c.map; if (c.transmission) { c.transmission = 0; c.color.set(0x4a0303); c.opacity = 0.92; } c.userData.brake = true; });
      else if (L.head.test(n)) o.material = swap(m, c => { c.emissive = new THREE.Color((L.hl && L.hl.col) || G.HEADLIGHTS[(L.hl && L.hl.type) || 'led'].col); if (L.headSoft && c.map) { c.emissiveMap = c.map; c.emissiveIntensity = 0.35; } else c.emissiveIntensity = 1.5; });
      else if (L.dark && L.dark.test(n)) o.material = swap(m, c => { c.color.set(L.darkColor || 0x141414); c.metalness = 0.55; c.roughness = 0.42; if (c.map) c.map = null; });   // peças pintadas de preto (ex.: ponteiras)
      else if (L.covers && L.covers.test(n)) o.material = swap(m, c => { c.transmission = 0; c.transparent = true; c.opacity = 0.3; c.metalness = 0.2; c.roughness = 0.08; c.depthWrite = false; });   // lentes dos faróis
    });
    return model;
  }
  // clona o modelo com a pintura escolhida e cada carro com sua própria luz de freio
  // paint: cor (número ou '#hex'; null = a original) ou { c: cor, f: acabamento (met, sol, per, fos) }
  cloneCar(d, paint) {
    const model = this.templates[d.id].clone(true), brakes = [], cache = new Map();
    const P = paint != null && typeof paint === 'object' ? paint : { c: paint };
    model.traverse(o => {
      if (!o.isMesh || !o.material) return;
      const m = o.material;
      if ((P.c != null || P.f) && d.look.paint.test(m.name)) {
        if (!cache.has(m)) {
          const c = m.clone(); if (P.c != null) c.color.set(P.c);
          if (m.userData.mask) maskPaint(c); else if (P.c != null) { c.metalness = 0.25; c.roughness = 0.3; }   // menos metal: a cor aparece inteira
          G.finish(c, P.f); cache.set(m, c);
        }
        o.material = cache.get(m);
      }
      else if (m.userData.brake) { if (!cache.has(m)) { const c = m.clone(); cache.set(m, c); brakes.push(c); } o.material = cache.get(m); }
    });
    return { model, brakes };
  }

  // ------------------------------------------------------------ pista
  build(T) {
    const th = this.theme = weatherTheme(THEMES[T.theme], T.weather); const S = this.scene;
    if (this.cityFx && this.cityFx.fleet) this.cityFx.fleet.dispose();
    while (S.children.length) S.remove(S.children[0]);
    this.T = T; this.cars = []; this.dynamic = []; this.lampDef = null; this.cityFx = null; this.shadowHook = null;
    if (this.lampSys) { this.lampSys.dispose(); this.lampSys = null; }
    if (this.deckSys) { this.deckSys.dispose(); this.deckSys = null; }
    this.lampDef = this.deckDef = null; this.patchOpt = null;
    this.night = !!(th.lamps || T.theme === 'noite' || T.theme === 'tunel'); this.hlN = 0; for (const c of this.hlU.uHc.value) c.set(0, 0, 0, 0);
    S.background = new THREE.Color(th.sky); S.fog = new THREE.Fog(th.fog[0], th.fog[1], th.fog[2]);
    // reflexos: o céu do horário (com sol, nuvens e, à noite, os postes) desenhado uma vez
    if (this.skyTex) this.skyTex.dispose();
    this.skyTex = G.skyEnv(this.pmrem, th, T.theme);
    S.environment = this.skyTex; S.environmentIntensity = th.env * (G.ENV_K[T.theme + '/' + (T.weather || 'limpo')] || 1.6);
    this.renderer.toneMappingExposure = th.exposure;
    const hemi = new THREE.HemisphereLight(th.hemi[0], th.hemi[1], th.hemi[2]); S.add(hemi);
    const sun = this.sun = new THREE.DirectionalLight(th.sun[0], th.sun[1]);
    sun.castShadow = this.renderer.shadowMap.enabled;
    const sz = this.shadowSize(); sun.shadow.mapSize.set(sz, sz);
    Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    this.sunDir = V3(...th.sunDir).normalize();
    S.add(sun, sun.target);
    const b = T.bounds, W = b.maxX - b.minX, H = b.maxY - b.minY, cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
    // chão
    const gTex = canvasTex(512, 512, (x, w, h) => {
      noiseFill(x, w, h, th.wet ? th.ground.map(v => v * 0.78) : th.ground, th.groundAmp, 3);
      if (T.theme === 'dia' || th.grass) { const r = rng(5); for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(${40 + r() * 40},${70 + r() * 50},${20 + r() * 20},.5)`; x.fillRect(r() * w, r() * h, 2 + r() * 6, 1 + r() * 3); } }
      if (T.theme === 'tarde') { x.strokeStyle = 'rgba(0,0,0,.18)'; x.lineWidth = 2; for (let k = 0; k <= w; k += 128) { x.beginPath(); x.moveTo(k, 0); x.lineTo(k, h); x.moveTo(0, k); x.lineTo(w, k); x.stroke(); } }
    });
    const tile = T.theme === 'tarde' ? 8 : 24;
    gTex.repeat.set((W + 400) / tile, (H + 400) / tile);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(W + 400, H + 400), new THREE.MeshStandardMaterial({ map: gTex, roughness: 0.95 }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(cx, T.v4 ? -3.6 : -0.01, cy); ground.renderOrder = 2; ground.receiveShadow = true;   // (desenhado por último: só pinta o que nada cobriu)
    ground.userData.ground = true; S.add(ground); this.ground = ground;
    if (T.hwy) this.cityFx = buildHighway(this, T, { canvasTex, noiseFill, asphaltFill: G.asphaltFill, bumpFrom: G.bumpFrom, aoSkirts: G.aoSkirts, crownGeo: G.crownGeo });
    else if (T.v4) this.cityFx = buildCity4(this, T, { canvasTex, noiseFill, asphaltFill: G.asphaltFill, bumpFrom: G.bumpFrom, aoSkirts: G.aoSkirts, crownGeo: G.crownGeo });
    else if (T.arena) this.buildArena(T); else this.buildRoad(T);
    const Q = this.Q;
    // postes: luzes de verdade perto da câmera + mapa de luz de todos no chão
    if (this.lampDef) { this.lampSys = new G.LampSystem(S, this.lampDef, { K: Q.K, KS: Q.KS, map: Q.r >= 4 ? 1024 : 512 }); this.extraShadows(); }
    if (this.deckDef) this.deckSys = new G.LampSystem(S, this.deckDef);   // postes em cima do viaduto: só o mapa de luz da pista de lá
    // variação do chão, poças, cantos escuros, a luz dos postes, os faróis no chão e o recorte (os blocos da cidade
    // que nascem depois passam pelo mesmo remendo: patch(obj))
    this.patchOpt = { full: Q.full, lamps: this.lampSys, deckLamps: this.deckSys, hl: this.night ? this.hlU : null, cut: this.cutU };
    G.patchScenery(S, th.wet, this.patchOpt); this.wet = th.wet;
    this.rain = th.rain ? new Rain(S, Q.rain) : null;
    // marcas de pneu e fumaça
    this.skids = new Skids(S, Q.skids);
    const sq = LADDER[this.lvl].smoke;
    this.smoke = new Smoke(S, sq && RANK[sq] < RANK[Q.smoke] ? sq : Q.smoke, th, this.camera);
    // destroços do cenário (cidade): o que a batida arranca cai e rola
    this.debris = new Debris(S, T.ground ? (x, y, z) => T.ground(x, y, z) : () => 0, this.smoke);   // (também as peças dos carros)
    if (this.debris) this.debris.onImpact = (b, v, x, y) => { if (this.onDebris) this.onDebris(b, v, x, y); };
    this.sparks = new Sparks(S, T.ground ? (x, y, z) => T.ground(x, y, z) : () => 0, Q.r >= 2 ? 220 : 120);   // faíscas da lata raspando
    // pós-processamento (Alta e Ultra): brilho de dia só nos reflexos fortes do sol na lataria e nas poças, à noite nas luzes
    if (this.post) this.post.setGrade(G.gradeKey(T.theme, th), th.bloom || 0.3, th.bloom ? 0.92 : 5);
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
    const hq = this.Q.tex;
    const tTex = canvasTex(256 * hq, 512 * hq, (x, w, h) => {
      G.asphaltFill(x, w, h, th.road, 9);
      for (const c of [0.27, 0.73]) { const g = x.createLinearGradient(w * (c - 0.08), 0, w * (c + 0.08), 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(0,0,0,.09)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(w * (c - 0.08), 0, w * 0.16, h); }   // trilhos de pneu
      x.fillStyle = 'rgba(235,235,230,.85)'; x.fillRect(w * 0.02, 0, w * 0.018, h); x.fillRect(w * 0.962, 0, w * 0.018, h);
      if (T.id !== 'contribuicoes') { x.fillStyle = 'rgba(235,225,180,.7)'; x.fillRect(w * 0.494, 0, w * 0.012, h * 0.45); }
    });
    tTex.repeat.set(1, 1);
    const road = new THREE.Mesh(this.ribbon(T, -T.halfW, T.halfW, 0.02, 0.02, { vScale: 12 }), new THREE.MeshStandardMaterial({ map: tTex, normalMap: this.Q.normal ? G.bumpFrom(tTex, 2.2) : null, roughness: th.wet ? 0.3 : 0.82, metalness: th.wet ? 0.08 : 0, color: th.wet ? 0x8f949a : 0xffffff, side: THREE.DoubleSide }));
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
    const crown = new THREE.InstancedMesh(!this.Q.crown ? new THREE.IcosahedronGeometry(1.9, 1) : G.crownGeo(1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true, vertexColors: !!this.Q.crown }), pts.length);
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.35, 2.2, 6), new THREE.MeshStandardMaterial({ color: 0x4a3626 }), pts.length);
    const q = new THREE.Quaternion(), cm = [], cc = [], tm = [];
    pts.forEach(([x, y, s]) => {
      cm.push(new THREE.Matrix4().compose(V3(x, 3.6 * s, y), q.setFromEuler(new THREE.Euler(r(), r() * 6, r())), V3(s, s * 1.25, s)));
      cc.push(new THREE.Color().setHSL(0.24 + r() * 0.08, 0.42 + r() * 0.18, 0.17 + r() * 0.09));
      tm.push(new THREE.Matrix4().compose(V3(x, 1.1 * s, y), new THREE.Quaternion(), V3(s, s, s)));
    });
    splitInst(this.scene, crown, cm, cc, true); splitInst(this.scene, trunk, tm, null, true);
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
    splitInst(this.scene, mesh, list.map(([x, y, w, d, hgt]) => new THREE.Matrix4().compose(V3(x, hgt / 2, y), new THREE.Quaternion(), V3(w, hgt, d))), null, true, true);
    if (this.Q.full) this.scene.add(G.aoSkirts(list.map(([x, y, w, d]) => [x, y, w, d, 0]), 3, 0.4));
  }
  lamps(T, every, off, both = false) {
    const th = this.theme, heads = [], list = [], at = (i, sg, o) => [T.X[i] - T.TY[i] * sg * o, T.Y[i] + T.TX[i] * sg * o];
    for (let i = 0, k = 0; i < T.N; i += every, k++) for (const sg of both ? [-1, 1] : [k % 2 ? -1 : 1]) {
      heads.push(at(i, sg, off));
      const [hx, hz] = at(i, sg, off - 0.4), [tx, tz] = at(i, sg, off - 3.5);
      list.push([hx, 5.35, hz, tx, tz]);
    }
    const head = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, 0.25, 0.6), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: th.lamps, emissiveIntensity: 2.2 }), heads.length);
    splitInst(this.scene, head, heads.map(([x, y]) => new THREE.Matrix4().makeTranslation(x, 5.5, y)), null, false);
    // a luz em si (ver G.LampSystem): cone largo virado para a pista
    this.lampDef = { list, color: th.lamps, angle: 1.15, pen: 0.3, cut: 24, E0: both ? 2.4 : 4, decay: 1 };   // (túnel: dos dois lados, mais perto)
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
    body.add(model); root.add(body); this.scene.add(root);
    // sombra de contato (fica no chão: não balança com a carroceria) e, à noite, a luz da lanterna no asfalto
    const night = !!(this.theme.lamps || this.T.theme === 'noite' || this.T.theme === 'tunel'), bw = box.max.x - box.min.x, bl = box.max.z - box.min.z, bz = (box.min.z + box.max.z) / 2 - zcg;
    const cs = G.contactShadow(bw + 0.55, bl + 0.7, night ? 0.6 : 0.82); cs.position.set(0, 0.036, bz); root.add(cs);
    root.updateMatrixWorld(true);
    const pivots = wheels.map(w => {
      const c = ctr(w), steer = new THREE.Group(), spin = new THREE.Group();
      root.worldToLocal(c); steer.position.copy(c); steer.add(spin); root.add(steer); root.updateMatrixWorld(true);
      const near = list => list.reduce((a, b) => (ctr(a).distanceTo(ctr(w)) < ctr(b).distanceTo(ctr(w)) ? a : b));
      spin.attach(w); if (tires.length) spin.attach(near(tires)); if (discs.length) steer.attach(near(discs));
      return { steer, spin, front: c.z > 0, left: c.x > 0, x0: c.x, y0: c.y, z0: c.z, driven: car.awd || (c.z > 0) === car.fwd };   // integral: as quatro giram com o motor
    });
    // menos desenhos: na corrida as peças com o mesmo material viram uma só (carroceria e cada roda) e a sombra de
    // cada parte rígida é um desenho só (a garagem continua com o modelo original)
    G.mergeRigid(model); G.shadowProxy(model);
    for (const p of pivots) { const st = new Set([p.spin]); G.mergeRigid(p.spin); G.mergeRigid(p.steer, st); G.shadowProxy(p.spin); G.shadowProxy(p.steer, st); }
    const v = { root, body, pivots, car, brakeMeshes: brakes, exhaust: null, cs };
    v.dmg = new CarDamage(v, d, { debris: this.debris, smoke: this.smoke, sparks: this.sparks });   // amassa, solta peça (dano.js)
    // chamas do escape (jato animado, faíscas e clarão à noite)
    const outs = (Array.isArray(L.exhaust[0]) ? L.exhaust : [L.exhaust]).map(e => new THREE.Vector3(e[0], e[1], -car.s.b - e[2]));
    v.fx = new ExhaustFx(this.scene, root, outs, { q: this.q, n: this.Q.flames, night: !!(this.theme.lamps || this.T.theme === 'noite' || this.T.theme === 'tunel'), size: outs.length > 1 ? 0.85 : 1.15 });
    // faróis à noite: cada carro com o seu (LED, xenônio, halógeno: cor, força, abertura e alcance). No chão, o facho
    // (ver G.HL_FRAG) e o vermelho da lanterna; nos carros e muros, a luz real (da Média para cima); no Ultra o farol
    // do jogador faz sombra e tem o recorte do facho baixo
    if (night) {
      const H = { ...G.HEADLIGHTS[(L.hl && L.hl.type) || 'led'], ...(L.hl || {}) }, sh = this.Q.hlSh && !this.cars.length;
      const xo = Math.min(0.66, bw / 2 - 0.3), zf = car.s.a + L.lights, z = sh ? Math.max(zf, box.max.z - zcg) + 0.2 : zf;
      if (this.hlN + 3 <= G.HL_N) { v.beam = { i: this.hlN, H, xo, zf: Math.max(zf, box.max.z - zcg - 0.1), zr: bz - bl / 2 + 0.1, bw, tl: 0.3, gc: new THREE.Vector4(...new THREE.Color(H.col).toArray(), 0).multiplyScalar(H.G) }; this.hlN += 3; }
      v.heads = [];
      if (this.Q.r >= 2) for (const sx of [-1, 1]) {
        const x = sx * xo, S = new THREE.SpotLight(H.col, H.I, H.dist, H.angle, H.pen, 2);
        S.position.set(x, 0.72, z); S.target.position.set(x * 1.3, 0, z + 20);
        if (sh) { S.userData.sh = true; S.shadow.mapSize.set(1024, 1024); S.shadow.camera.near = 0.2; S.shadow.camera.far = H.dist; S.shadow.bias = -0.0003; S.shadow.normalBias = 0.02; }
        root.add(S, S.target); v.heads.push(S);
      }
    }
    this.cars.push(v);
    if (v.heads && v.heads.length && v.heads[0].userData.sh) this.extraShadows();
    return v;
  }

  syncCar(v, dt) {
    const c = v.car;
    if (v.dmg) v.dmg.update(dt);
    let gy = c.z || 0;
    if (c.tb || c.tq) this.tumbleCar(v, c);   // capotando: o carro inteiro gira (capota.js)
    else {
      if (v.tbw) { v.tbw = false; v.root.rotation.set(0, 0, 0); if (v.cs) v.cs.visible = true; for (const p of v.pivots) p.steer.position.y = p.y0; }
      v.root.position.set(c.x, 0, c.y); v.root.rotation.y = Math.PI / 2 - c.h;
      // relevo: a raiz fica no plano do chão sob o carro (no pulo a sombra fica lá embaixo); a carroceria sobe/desce e
      // inclina com o que sobra da suspensão; cada roda acompanha o seu canto
      let hy = 0, hp = 0, hr = 0; gy = 0;
      if (c.gh && c.wz) {
        const g = c.gh, t = (c.s.tw || 1.6) / 2; gy = (g[0] + g[1] + g[2] + g[3]) / 4;
        v.root.rotation.order = 'YXZ'; v.root.rotation.x = -Math.atan(c.slp); v.root.rotation.z = -Math.atan(c.sll);
        hy = c.z + (c.dz0 || 0) - gy; hp = -Math.atan(c.pit - c.slp); hr = -Math.atan(c.rol - c.sll);
        for (const p of v.pivots) { const i = (p.front ? 0 : 2) + (p.left ? 1 : 0), lx = i < 2 ? c.s.a : -c.s.b, ly = i & 1 ? -t : t;
          p.steer.position.y = p.y0 + clamp(c.wz[i] + c.dzw[i] - (gy + lx * c.slp + ly * c.sll), -0.12, 3); }
      }
      v.root.position.y = gy; v.body.position.y = hy;
      // balanço da carroceria (inclina na curva, mergulha na freada)
      // (graus por g de cada carro, um pouco exagerado para aparecer de cima; ax/ay já vêm da suspensão com mola e amortecedor)
      const su = c.s.susp || [1.8, 0.6, 1.5, 1.0], kd = Math.PI / 180 / 9.81 * 1.6;
      v.sx = (v.sx || 0) + (-clamp(c.ax || 0, -15, 15) * su[3] * kd - (v.sx || 0)) * Math.min(1, dt * 14); v.body.rotation.x = v.sx + hp;
      v.sz = (v.sz || 0) + (-c.ay * su[2] * kd - (v.sz || 0)) * Math.min(1, dt * 14); v.body.rotation.z = v.sz + hr;
    }
    for (const p of v.pivots) {
      // (batida: roda empurrada junto com o amassado, convergência e cambagem tortas: dano.js)
      p.steer.rotation.y = p.front ? -(c.delta + (p.toe || 0) - (v.dmg ? v.dmg.ft : 0)) : -(p.toe || 0);
      if (p.bend) p.steer.rotation.z = p.bend;
      if (p.ox || p.oz) { p.steer.position.x = p.x0 + p.ox; p.steer.position.z = p.z0 + p.oz; }
      p.spin.rotation.x = p.driven ? c.wheelSpin : c.wheelRoll;
    }
    const bv = c.body()[0], br = c.input.brake && bv > 0.5 || c.input.gas && bv < -0.8 || c.input.hb;   // de ré, o acelerador é o freio
    for (const m of v.brakeMeshes) m.emissiveIntensity = br ? 6 : 1.2;
    if (v.beam) {   // facho e lanterna no chão acompanham o carro
      const b = v.beam, U = this.hlU, ch = Math.cos(c.h), sh = Math.sin(c.h), P = U.uHp.value, D = U.uHd.value, C = U.uHc.value;
      for (let k = 0; k < 3; k++) {
        const lx = k < 2 ? (k ? -b.xo : b.xo) : 0, lz = k < 2 ? b.zf : b.zr, x = c.x + lx * sh + lz * ch, z = c.y - lx * ch + lz * sh;
        if (k < 2) { P[b.i + k].set(x, b.H.near, z, b.H.R); D[b.i + k].set(ch, b.H.sp, sh, 0.3); C[b.i + k].copy(b.gc).setW(gy); if (v.hlOff && v.hlOff[k] || v.tbw) C[b.i + k].set(0, 0, 0, gy); }
        else { b.tl += ((br ? 1 : 0.3) - b.tl) * Math.min(1, dt * 14); P[b.i + k].set(x, 0.02, z, 3.4); D[b.i + k].set(-ch, 0.35, -sh, b.bw * 0.45); C[b.i + k].set(3.4 * b.tl, 0.15 * b.tl, 0.05 * b.tl, gy); }
      }
    }
    v.fx.update(dt, c);
  }
  // carro capotando: a raiz vai para a origem do modelo (chão sob o centro de massa, com o carro em pé) girada pelo
  // quatérnio da física (x frente, y esquerda, z cima) passado para o three (x direita, y cima, z frente; y↔z do jogo)
  tumbleCar(v, c) {
    const m = qmat(c.tb ? c.tb.q : c.tq, this._tq || (this._tq = [])), h = c.s.h, cz = c.tb ? c.tb.cz : c.tcz;
    v.root.position.set(c.x - m[2] * h, cz - m[8] * h, c.y - m[5] * h);
    TB.makeBasis(TV[0].set(-m[1], -m[7], -m[4]), TV[1].set(m[2], m[8], m[5]), TV[2].set(m[0], m[6], m[3]));
    v.root.quaternion.setFromRotationMatrix(TB);
    v.body.position.y = c.dz0 || 0; v.body.rotation.set(0, 0, 0); v.sx = v.sz = 0;
    if (!v.tbw) { v.tbw = true; if (v.cs) v.cs.visible = false; for (const p of v.pivots) p.steer.position.y = p.y0 - 0.08; }   // (rodas penduradas)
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
      // rápido: a câmera sobe (vê mais pista) e olha à frente, sem deixar o carro sair do quadro
      const v = c0.speed, ch = Math.cos(c0.h), sh = Math.sin(c0.h);
      th = (62 + Math.min(72, v * 0.85)) * (this.zoom || 1);
      const lead = Math.min(0.24, 0.4 * 0.287 * th / Math.max(v, 1)) + 1 / 3.2;   // (+ o atraso do seguimento da câmera)
      // balanço: acelerando a câmera fica para trás (o carro "foge" para a frente); freando ela avança
      const ax = clamp(c0.ax || 0, -15, 12), cm0 = this.cam;
      cm0.sw = (cm0.sw || 0) + (-ax * 0.32 - (cm0.sw || 0)) * Math.min(1, dt * 2.5);
      tx = c0.x + c0.vx * lead + ch * cm0.sw; ty = c0.y + c0.vy * lead + sh * cm0.sw;
      th += Math.max(0, ax) * 0.7;
      if (this.sonic) th += this.sonic.punch * this.sonic.punch * 30;   // estrondo: a câmera dá um tranco para cima
    }
    if (this.menuShift) { const vw = 2 * th * Math.tan(16 * Math.PI / 180) * this.camera.aspect; tx -= vw * 0.2; }
    const cm = this.cam;
    if (!cm.init) { cm.x = tx; cm.y = ty; cm.h = th; cm.init = true; }
    const k = Math.min(1, dt * 3.2);
    cm.x += (tx - cm.x) * k; cm.y += (ty - cm.y) * k; cm.h += (th - cm.h) * Math.min(1, dt * 1.6);
    // altura do chão (viaduto, serra): a câmera sobe junto, sem copiar o tranco da suspensão
    const gz = two && cars[1] ? ((cars[0].z || 0) + (cars[1].z || 0)) / 2 : c0.z || 0;
    cm.gz = cm.gz == null || Math.abs(gz - cm.gz) > 30 ? gz : cm.gz + (gz - cm.gz) * Math.min(1, dt * 2.2);
    const shake = this.shake || 0; this.shake = Math.max(0, shake - dt * 3);
    // tremor contínuo (suave): alta velocidade, zebra e terra/grama
    const sp = two ? 0 : c0.speed, rum = two ? 0 : Math.max(0, sp - 40) * 0.006 + (c0.kerb ? 0.3 : 0) * Math.min(1, sp / 15) + (c0.offroad || 0) * 0.22 * Math.min(1, sp / 15);
    const tt = this.tt = (this.tt || 0) + dt;
    const sx = (Math.random() - 0.5) * shake + rum * (Math.sin(tt * 37) + Math.sin(tt * 59 + 1.3)) * 0.5;
    const sy = (Math.random() - 0.5) * shake + rum * (Math.sin(tt * 43 + 2.1) + Math.sin(tt * 67)) * 0.5;
    if (!this.lines || this.lines.mesh.parent !== this.scene) { if (this.lines) this.lines.dispose(); this.lines = new SpeedLines(this.scene); }
    this.lines.update(dt, two ? null : c0, cm.x, cm.y, cm.h);
    this.camera.position.set(cm.x + sx, cm.h + cm.gz, cm.y + cm.h * 0.24 + sy);
    this.camera.lookAt(cm.x + sx, cm.gz, cm.y + sy);
    // sol e sombra acompanham a câmera
    this.sun.target.position.set(cm.x, cm.gz, cm.y); this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 120);
    const s = Math.max(45, cm.h * 0.75); Object.assign(this.sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s }); this.sun.shadow.camera.updateProjectionMatrix();
    if (this.cityFx) this.cityFx.update(dt);
    // barreira do som (carros com foguete): efeitos no mundo; o som e a vibração ficam com o main (onBoom)
    const jx = this.sonicExtra && this.sonicExtra.length ? cars.concat(this.sonicExtra) : cars;
    if (jx.some(c => c && c.s && c.s.jet) || this.sonic) {
      if (!this.sonic || this.sonic.scene !== this.scene) { if (this.sonic) this.sonic.dispose(); this.sonic = new Sonic(this.scene, this.Q.r); }
      this.sonic.update(dt, jx, this.smoke, (c, M) => { if (c.step) this.shake = Math.max(this.shake || 0, 1.6); if (this.onBoom) this.onBoom(c, M); });
    }
    if (this.rain) this.rain.update(dt, cm.x, cm.y, cm.h);
    // recorte: viaduto/prédio entre a câmera e o carro (os dois do duelo)
    // embaixo do viaduto o buraco abre mais (a pista de cima fica translúcida em volta do carro)
    const U = this.cutU.uCut.value, Tg = this.T && this.T.ground; this.cutR = this.cutR || [5.5, 5.5];
    for (let k = 0; k < 2; k++) {
      const c = cars[k]; if (!c || c.remote) { U[k].w = 0; continue; }
      const z = c.z || 0, under = Tg && (Tg(c.x, c.y, z + 30) > z + 3 || Tg(c.x + (c.vx || 0) * 0.5, c.y + (c.vy || 0) * 0.5 + 1.5, z + 30) > z + 3), tg = under ? 10 : 5.5;
      this.cutR[k] += (tg - this.cutR[k]) * Math.min(1, dt * 5); U[k].set(c.x, z + 0.4, c.y, this.cutR[k]);
    }
    // postes: os mais próximos viram luz de verdade (a sombra só é refeita quando passa carro por perto)
    if (this.lampSys) this.lampSys.update(dt, cm.x, cm.y, this.cityFx && this.cityFx.cars ? cars.concat(this.cityFx.cars) : cars);
  }
  patch(obj) { if (this.patchOpt) G.patchScenery(obj, this.wet, this.patchOpt); }
  render() { if (this.post) this.post.render(this.scene, this.camera, !this.noBloom); else this.renderer.render(this.scene, this.camera); }

  // ------------------------------------------------------------ garagem: carro girando num showroom
  initShowroom() {
    const S = new THREE.Scene(), sr = this.sr = { scene: S, cam: new THREE.PerspectiveCamera(28, 1, 0.1, 120), vel: 0.3, car: null };
    S.background = canvasTex(4, 256, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#060504'); g.addColorStop(0.55, '#1a140f'); g.addColorStop(1, '#0d0b09'); x.fillStyle = g; x.fillRect(0, 0, w, h); }, false);
    S.fog = new THREE.Fog(0x0d0b09, 14, 34);
    sr.env = G.studioEnv(this.pmrem); S.environment = sr.env; S.environmentIntensity = 1.15;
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
    const cs = G.contactShadow(box.max.x - box.min.x + 0.5, box.max.z - box.min.z + 0.6, 0.85); cs.position.y = 0.083;
    g.add(model, cs); sr.table.add(g); sr.car = g;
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

// ---------------------------------------------------------------- linhas de vento (acima de ~180 km/h)
// riscos finos parados no mundo, esticados na direção do movimento: o carro passa por eles e dá a noção de velocidade
class SpeedLines {
  constructor(scene, n = 70) {
    this.n = n; this.p = Array.from({ length: n }, () => ({ x: 0, y: 0, z: 0, l: 1, a: 0 }));
    this.mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(g, this.mat, n); this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.visible = false;
    this.o = new THREE.Object3D(); this.fresh = true; scene.add(this.mesh);
  }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); if (this.mesh.parent) this.mesh.parent.remove(this.mesh); }
  update(dt, c, cx, cy, ch) {
    const v = c ? c.speed : 0, k = clamp((v - 46) / 22, 0, 1);   // ~165 km/h começa, ~245 km/h no máximo
    this.mat.opacity += (k * 0.32 - this.mat.opacity) * Math.min(1, dt * 3);
    this.mesh.visible = this.mat.opacity > 0.01;
    if (!this.mesh.visible) { this.fresh = true; return; }
    const ux = c.vx / Math.max(v, 1), uy = c.vy / Math.max(v, 1), R = ch * 0.45 + 10, len = 3 + v * 0.09;
    const spawn = (q, ahead) => {   // à frente (fora do quadro) ou em qualquer lugar da área vista
      const f = ahead ? R * (0.9 + Math.random() * 0.5) : (Math.random() * 2 - 1) * R, s = (Math.random() * 2 - 1) * R;
      q.x = cx + ux * f - uy * s; q.y = cy + uy * f + ux * s; q.z = 1.5 + Math.random() * 7; q.a = Math.atan2(uy, ux);
    };
    for (let i = 0; i < this.n; i++) {
      const q = this.p[i];
      if (this.fresh) spawn(q, false);
      const dx = q.x - cx, dy = q.y - cy;
      if (dx * ux + dy * uy < -R * 1.1 || Math.abs(dx * -uy + dy * ux) > R * 1.4) spawn(q, true);   // ficou para trás: renasce à frente
      q.a += Math.atan2(Math.sin(Math.atan2(uy, ux) - q.a), Math.cos(Math.atan2(uy, ux) - q.a)) * Math.min(1, dt * 4);
      this.o.position.set(q.x, q.z, q.y); this.o.rotation.set(0, -q.a, 0); this.o.scale.set(len, 1, 0.07 + q.z * 0.008);
      this.o.updateMatrix(); this.mesh.setMatrixAt(i, this.o.matrix);
    }
    this.fresh = false; this.mesh.instanceMatrix.needsUpdate = true;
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
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    const uv = new Float32Array(max * 8); for (let i = 0; i < max; i++) uv.set([0, 0, 1, 0, 0, 1, 1, 1], i * 8);
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    // perfil da marca: bordas macias, miolo mais forte e riscos da banda de rodagem ao longo
    const prof = canvasTex(64, 4, (x, w, h) => { const img = x.createImageData(w, h), r = rng(12); for (let i = 0; i < w; i++) { const u = (i + 0.5) / w, e = Math.min(1, Math.min(u, 1 - u) / 0.22), v = 255 * e * e * (3 - 2 * e) * (0.7 + 0.3 * r()); for (let j = 0; j < h; j++) img.data.set([v, v, v, 255], (j * w + i) * 4); } x.putImageData(img, 0, 0); }, false);
    prof.colorSpace = THREE.NoColorSpace;
    const m = new THREE.Mesh(g, G.skidMaterial(prof));   // escurece o chão (multiplica): a luz por cima continua
    m.frustumCulled = false; m.renderOrder = 2; scene.add(m);
  }
  add(ax, ay, bx, by, a, w = 0.24, az = 0, bz = 0) {
    const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy); if (l < 0.02 || l > 4 || Math.abs(bz - az) > 0.3) return;
    const nx = -dy / l * w / 2, ny = dx / l * w / 2, i = this.n % this.max, p = i * 12, c = i * 16; az += 0.04; bz += 0.04;
    this.pos.set([ax + nx, az, ay + ny, ax - nx, az, ay - ny, bx + nx, bz, by + ny, bx - nx, bz, by - ny], p);
    for (let k = 0; k < 4; k++) this.col.set([0.03, 0.03, 0.03, a], c + k * 4);
    this.n++;
    this.g.attributes.position.needsUpdate = true; this.g.attributes.aCol.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- fumaça de pneu com física
// Cada partícula é um bocado de fumaça com massa. Nasce pequena e densa no contato do pneu (jato que a banda de
// rodagem joga para trás quando gira em falso, ou de lado quando o carro escorrega) ou acumula dentro da caixa de
// roda e escapa pelas frestas: pelo lado do pneu, por trás e por baixo do carro. Depois é levada pelo ar (vento,
// redemoinhos, a esteira atrás do carro e o ar arrastado colado à lataria), contorna a carroceria sem atravessá-la,
// espalha rente ao chão, sobe devagar enquanto está quente e se dilui enquanto cresce.
// Desenho: quads virados para a câmera; a forma vem de um volume de ruído 3D (rolos de couve-flor que fervem com o
// tempo), a luz de cada bocado é calculada pela densidade da própria nuvem (sombra interna, miolo mais escuro), mais
// céu/chão, postes e faróis, e o contraluz que faz a fumaça brilhar contra o sol. Na terra/grama sai poeira.
const SMOKE_Q = { minimo: [700, 20], baixo: [1300, 34], medio: [2400, 64], alto: [4000, 100], ultra: [4090, 130] };   // (máx. 4096: índice na chave de ordenação)   // [máx. partículas, partículas/s por roda]
const CAR_FLOOR = 0.16, CAR_BELT = 0.8;                                        // assoalho e linha de cintura (início da cabine)
let SMOKE_NOISE = null;
// volume 3D 64³ que se repete nas 3 direções: A = densidade "couve-flor" (Worley invertido em 3 escalas + ruído suave),
// RGB = direção em que a densidade cresce (vira o relevo dos rolos de fumaça na iluminação)
function smokeNoise() {
  const N = 64, r = rng(17), D = new Float32Array(N * N * N), wrap = (v, f) => ((v % f) + f) % f;
  for (const [f, w] of [[4, 0.52], [8, 0.3], [16, 0.18]]) {
    const P = new Float32Array(f * f * f * 3); for (let i = 0; i < P.length; i++) P[i] = r();
    const s = f / N, W = [];
    for (let i = -1; i <= f; i++) W.push(wrap(i, f));
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const px = (x + 0.5) * s, py = (y + 0.5) * s, pz = (z + 0.5) * s, cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
      let m = 9;
      for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const o = ((W[cz + k + 1] * f + W[cy + j + 1]) * f + W[cx + i + 1]) * 3;
        const dx = cx + i + P[o] - px, dy = cy + j + P[o + 1] - py, dz = cz + k + P[o + 2] - pz, d = dx * dx + dy * dy + dz * dz;
        if (d < m) m = d;
      }
      D[(z * N + y) * N + x] += w * (1 - Math.min(1, Math.sqrt(m)));
    }
  }
  let lo = 9, hi = -9; for (const v of D) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const d = new Uint8Array(N * N * N * 4), at = (x, y, z) => D[(wrap(z, N) * N + wrap(y, N)) * N + wrap(x, N)];
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const gx = at(x + 1, y, z) - at(x - 1, y, z), gy = at(x, y + 1, z) - at(x, y - 1, z), gz = at(x, y, z + 1) - at(x, y, z - 1);
    const l = Math.hypot(gx, gy, gz) + 1e-6, o = ((z * N + y) * N + x) * 4, v = Math.min(1, Math.max(0, ((at(x, y, z) - lo) / (hi - lo) - 0.15) / 0.62));
    d[o] = (gx / l * 0.5 + 0.5) * 255; d[o + 1] = (gy / l * 0.5 + 0.5) * 255; d[o + 2] = (gz / l * 0.5 + 0.5) * 255; d[o + 3] = v * 255;
  }
  const tex = new THREE.Data3DTexture(d, N, N, N);
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true; tex.needsUpdate = true;
  return tex;
}
// forma do carro para colisão e esteira (coordenadas da física: x, y no chão; z = altura)
function smokeCar(c) {
  const S = c.s, ch = Math.cos(c.h), sh = Math.sin(c.h), U = Math.hypot(c.vx, c.vy);
  const ex = U > 0.5 ? c.vx / U : ch, ey = U > 0.5 ? c.vy / U : sh, cb = Math.abs(ex * ch + ey * sh), sb = Math.abs(-ex * sh + ey * ch);
  const hl = S.hl || 2.3, hw = S.hw || 0.95, Lw = 2.5 + 0.12 * U;
  const bv = c.vx * ch + c.vy * sh, I = c.input || {}, tl = I.brake && bv > 0.5 || I.gas && bv < -0.8 || I.hb ? 1 : 0;   // luz de freio acesa
  return { x: c.x, y: c.y, gz: c.z || 0, ch, sh, vx: c.vx, vy: c.vy, r: c.r || 0, U, ex, ey, hl, hw, hh: S.hh || 1.3, tl,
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

const TB = new THREE.Matrix4(), TV = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
// faíscas no mundo (lata raspando no chão ou no muro): x, y no chão do jogo, z altura
class Sparks {
  constructor(S, ground, n) {
    this.g = ground; this.N = n; this.i = 0; this.live = 0;
    const g = new THREE.BufferGeometry(); this.pos = new Float32Array(n * 3).fill(-99); this.col = new Float32Array(n * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.13, map: sparkTex(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.pts.frustumCulled = false; S.add(this.pts);
    this.p = Array.from({ length: n }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 1, m: 1, gz: 0 }));
  }
  emit(x, y, z, vx, vy, n, glass = false) {   // (glass: cacos de vidro, brilho branco que fica mais no chão)
    const gz = this.g(x, y, z + 0.5);
    for (let k = 0; k < n; k++) {
      const s = this.p[this.i = (this.i + 1) % this.N], a = Math.random() * 6.283, sp = 1.5 + Math.random() * 4;
      s.x = x; s.y = y; s.z = Math.max(z, gz + 0.03); s.vx = vx + Math.cos(a) * sp; s.vy = vy + Math.sin(a) * sp; s.vz = 1 + Math.random() * 3; s.t = 0; s.m = glass ? 0.8 + Math.random() * 1.2 : 0.25 + Math.random() * 0.45; s.gz = gz; s.gl = glass;
    }
    this.live = 1;
  }
  update(dt) {
    if (!this.live) return;
    let any = 0; const P = this.pos, C = this.col;
    for (let k = 0; k < this.N; k++) {
      const s = this.p[k], i3 = k * 3; if (s.t >= s.m) { P[i3 + 1] = -99; continue; }
      any = 1; s.t += dt; s.vz -= 9.8 * dt; const dr = 1 - 2 * dt; s.vx *= dr; s.vy *= dr;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      if (s.z < s.gz + 0.02) { s.z = s.gz + 0.02; s.vz *= -0.35; s.vx *= 0.6; s.vy *= 0.6; }
      const u = s.t / s.m, e = (1 - u) * (1 - u) * 1.8;
      P[i3] = s.x; P[i3 + 1] = s.z; P[i3 + 2] = s.y;
      if (s.gl) { const f = (0.35 + 0.65 * Math.abs(Math.sin(s.t * 23 + k))) * (1 - u) * 0.9; C[i3] = f; C[i3 + 1] = f; C[i3 + 2] = f * 1.1; }   // (cintila)
      else { C[i3] = e; C[i3 + 1] = e * (0.6 - u * 0.35); C[i3 + 2] = e * 0.18 * (1 - u); }
    }
    const a = this.pts.geometry.attributes; a.position.needsUpdate = a.color.needsUpdate = true; this.live = any;
  }
}
class Smoke {
  constructor(scene, q, th, camera) {
    const [max, rate] = SMOKE_Q[q] || SMOKE_Q.medio;
    Object.assign(this, { max, rate, mk: 85 / rate, n: 0, t: 0, frame: 0, cam: camera, wheels: new WeakMap(), grid: new Map(), cars: [] });
    this.arrs = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'age', 'life', 's0', 'ent', 'm', 'heat', 'rot', 'spin', 'gk', 'sz', 'al', 'seed', 'tr', 'ao', 'dust', 'gz', 'stm']
      .map(k => (this[k] = new Float32Array(max)));
    this.key = new Uint32Array(max);
    const sd = new THREE.Vector3(...th.sunDir).normalize(); this.sun = [sd.x, sd.z, sd.y]; this.dark = !!th.lamps;   // sol em coordenadas da física (x, y, altura)
    const pg = new THREE.PlaneGeometry(1, 1), g = this.g = new THREE.InstancedBufferGeometry();
    g.index = pg.index; g.setAttribute('position', pg.attributes.position);
    this.at = ['iA', 'iB', 'iC'].map(k => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; });
    this.ag = new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage); g.setAttribute('iG', this.ag);   // altura do chão de cada bolinha (viaduto, serra)
    g.instanceCount = 0;
    const gc = new THREE.Color(`rgb(${th.ground.join(',')})`);
    const U = this.U = {
      uNoise: { value: SMOKE_NOISE || (SMOKE_NOISE = smokeNoise()) }, uNC: { value: 0 },
      uCar: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uCarB: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
      uAlb: { value: new THREE.Color(th.smoke).lerp(new THREE.Color(0xe4e6ea), 0.7) },
      uDust: { value: new THREE.Color(0xa88a66).lerp(gc, 0.35) },
      // à noite/no túnel a fumaça espalha a luz da cidade e dos postes: nunca fica preta
      uEnv: { value: new THREE.Color(0xffffff).multiplyScalar(0.1 + th.env * 0.4 + (th.lamps ? 0.16 : 0)) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.lights), THREE.UniformsUtils.clone(THREE.UniformsLib.fog), U),
      defines: RANK[q] < 2 ? {} : { SMOKE_HQ: '' }, lights: true, fog: true, transparent: true, depthWrite: false,
      // luz calculada por partícula (no vértice): sol, céu/chão, postes e faróis; o fragmento só faz forma e relevo
      vertexShader: `#include <common>
#include <fog_pars_vertex>
#include <lights_pars_begin>
attribute vec4 iA; attribute vec4 iB; attribute vec4 iC; attribute float iG; varying float vH;
uniform vec4 uCar[ 4 ]; uniform vec4 uCarB[ 4 ]; uniform int uNC;
varying float vCd;
varying vec2 vQ; varying vec4 vB; varying vec4 vC; varying vec3 vWp; varying float vSz; varying vec3 vVp;
varying vec3 vSun; varying vec3 vL; varying vec3 vSky; varying vec3 vGnd; varying vec3 vLoc;
void main() {
  vec3 camR = vec3( viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0] ), camU = vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] );
  vec3 wp = iA.xyz + ( camR * position.x + camU * position.y ) * iA.w;
  vec4 mvPosition = viewMatrix * vec4( wp, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  vQ = position.xy; vB = iB; vC = iC; vWp = wp; vSz = iA.w; vVp = mvPosition.xyz; vH = wp.y - iG;
  vec3 cv = ( viewMatrix * vec4( iA.xyz, 1.0 ) ).xyz;
  vCd = length( cv ) / max( iA.w, 0.1 );   // câmera dentro do bocado: some (senão cobre a tela toda)
  vSun = vec3( 0.0 ); vL = vec3( 0.0, 1.0, 0.0 ); vSky = ambientLightColor; vGnd = ambientLightColor; vLoc = vec3( 0.0 );
  #if NUM_DIR_LIGHTS > 0
    vSun = directionalLights[ 0 ].color; vL = directionalLights[ 0 ].direction;
  #endif
  #if NUM_HEMI_LIGHTS > 0
    vSky += hemisphereLights[ 0 ].skyColor; vGnd += hemisphereLights[ 0 ].groundColor;
  #endif
  IncidentLight il;
  #if NUM_POINT_LIGHTS > 0
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
    getPointLightInfo( pointLights[ i ], cv, il ); vLoc += il.color;
  }
  #pragma unroll_loop_end
  #endif
  #if NUM_SPOT_LIGHTS > 0
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
    getSpotLightInfo( spotLights[ i ], cv, il ); vLoc += il.color;
  }
  #pragma unroll_loop_end
  #endif
  // lanternas traseiras (vermelho; forte com a luz de freio) iluminando a fumaça logo atrás do carro
  for ( int k = 0; k < 4; k ++ ) {
    if ( k >= uNC ) break;
    vec4 cb = uCarB[ k ];
    if ( cb.w <= 0.0 ) continue;
    vec2 dd = iA.xz - uCar[ k ].xy;
    float lx = dd.x * uCar[ k ].z + dd.y * uCar[ k ].w, ly = - dd.x * uCar[ k ].w + dd.y * uCar[ k ].z;
    vec3 tp = vec3( lx + cb.x + 0.1, max( abs( ly ) - 0.6, 0.0 ), iA.y - iG - 0.8 );
    vLoc += vec3( 1.0, 0.13, 0.05 ) * cb.w * 3.0 / ( 1.0 + dot( tp, tp ) * 1.2 ) * ( lx < 0.3 - cb.x ? 1.0 : 0.15 );
  }
  #include <fog_vertex>
}`,
      fragmentShader: `#include <common>
#include <fog_pars_fragment>
uniform highp sampler3D uNoise; uniform vec3 uAlb; uniform vec3 uDust; uniform vec3 uEnv;
uniform vec4 uCar[ 4 ]; uniform vec4 uCarB[ 4 ]; uniform int uNC;
varying float vCd; varying float vH;
varying vec2 vQ; varying vec4 vB; varying vec4 vC; varying vec3 vWp; varying float vSz; varying vec3 vVp;
varying vec3 vSun; varying vec3 vL; varying vec3 vSky; varying vec3 vGnd; varying vec3 vLoc;
float smkBox( vec3 p, vec3 b ) { vec3 q = abs( p ) - b; return length( max( q, 0.0 ) ) + min( max( q.x, max( q.y, q.z ) ), 0.0 ); }
float hg( float c, float g ) { float g2 = g * g; return ( 1.0 - g2 ) / pow( 1.0 + g2 - 2.0 * g * c, 1.5 ); }
void main() {
  float rr = length( vQ ) * 2.0;
  if ( rr > 1.0 ) discard;
  // forma: bola macia "comida" pelo ruído 3D nas bordas (rolos de couve-flor); o 3º eixo do ruído anda com a idade (a fumaça ferve)
  float rc = cos( vB.y ), rs = sin( vB.y );
  vec2 q = mat2( rc, rs, -rs, rc ) * vQ;
  vec3 nc = vec3( q * ( 0.45 + 0.14 * vSz ), vC.y * 0.06 ) + vC.x * vec3( 0.37, 0.71, 0.13 );
  vec4 nz = texture( uNoise, nc );
  #ifdef SMOKE_HQ
    nz = mix( nz, texture( uNoise, nc * 2.7 + vec3( 0.31, 0.17, vC.y * 0.05 ) ), 0.3 );
  #endif
  float cover = 1.35 * ( 1.0 - smoothstep( 0.05, 1.0, rr ) );
  float d = smoothstep( 0.0, 1.0, ( nz.a - ( 1.0 - cover ) ) / max( cover, 0.12 ) );
  // partícula macia: some encostando no chão, na lataria (e dentro do carro) e muito perto da câmera
  float soft = clamp( vH / ( 0.1 + vSz * 0.15 ), 0.0, 1.0 ) * smoothstep( 1.2, 4.5, length( vVp ) ) * smoothstep( 0.6, 1.5, vCd );
  for ( int k = 0; k < 4; k ++ ) {
    if ( k >= uNC ) break;
    vec2 dd = vWp.xz - uCar[ k ].xy; vec4 cb = uCarB[ k ];
    vec3 lp = vec3( dd.x * uCar[ k ].z + dd.y * uCar[ k ].w, vH, - dd.x * uCar[ k ].w + dd.y * uCar[ k ].z );
    float sd = min( smkBox( lp - vec3( 0.0, 0.48, 0.0 ), vec3( cb.x, 0.32, cb.y ) - 0.1 ),
                    smkBox( lp - vec3( -0.15, ( 0.8 + cb.z ) * 0.5, 0.0 ), vec3( cb.x * 0.52, ( cb.z - 0.8 ) * 0.5, cb.y * 0.8 ) - 0.1 ) ) - 0.1;
    soft *= smoothstep( 0.0, 0.3 + vSz * 0.05, sd );
  }
  float a = d * vB.x * soft;
  if ( ! ( a >= 0.004 ) ) discard;   // (NaN também sai)
  // relevo: esfera do bocado + gradiente do ruído
  vec2 gr = mat2( rc, -rs, rs, rc ) * ( nz.xy * 2.0 - 1.0 );
  vec3 n = vec3( vQ * 2.0, sqrt( max( 0.0, 1.0 - rr * rr ) ) ) * 0.75 - vec3( gr * 0.8, 0.0 );
  n = n * inversesqrt( max( dot( n, n ), 1e-6 ) );
  vec3 L = normalize( vL );
  float T = vB.z, ao = vB.w;
  float wrap = clamp( dot( n, L ) * 0.55 + 0.45, 0.0, 1.0 );
  float ph = mix( hg( dot( L, normalize( vVp ) ), -0.2 ), hg( dot( L, normalize( vVp ) ), 0.7 ), 0.55 );   // contraluz: brilha olhando para o sol
  vec3 sunI = vSun * ( T * ( 0.15 + 0.85 * wrap ) + ( 1.0 - T ) * 0.18 * wrap + T * ph * 0.22 * ( 1.0 - 0.5 * d ) );
  vec3 ambI = mix( vGnd, vSky, clamp( dot( n, normalize( viewMatrix[ 1 ].xyz ) ) * 0.5 + 0.5, 0.0, 1.0 ) ) * ( 0.35 + 0.65 * ao );
  vec3 alb = mix( uAlb, uDust, vC.z ) * ( 1.0 - 0.32 * vC.w );
  vec3 col = max( alb * ( ( sunI + ambI + vLoc ) * RECIPROCAL_PI + uEnv * ( 0.4 + 0.6 * ao ) ), 0.0 );
  if ( any( isnan( col ) ) || any( isinf( col ) ) ) col = uEnv;   // nunca manda NaN para o bloom (vira borrão preto)
  gl_FragColor = vec4( min( col, vec3( 8.0 ) ), clamp( a, 0.0, 1.0 ) );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`,
    });
    const mesh = this.mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.matrixAutoUpdate = false; mesh.visible = false;
    scene.add(mesh);
  }
  spawn(x, y, z, vx, vy, vz, s0, m, heat, dust, steam) {
    let i = this.n;
    if (i >= this.max) {              // cheio: troca o bocado mais velho de uma pequena amostra
      let best = -1; i = 0;
      for (let k = 0; k < 6; k++) { const j = (Math.random() * this.max) | 0, v = this.age[j] / this.life[j]; if (v > best) { best = v; i = j; } }
    } else this.n++;
    this.x[i] = x; this.y[i] = y; this.z[i] = z; this.gz[i] = this.gzNow || 0; this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0; this.life[i] = (8 + Math.random() * 8) * (dust ? 0.6 : 1); this.s0[i] = s0; this.ent[i] = 0; this.m[i] = Math.min(0.95, m * this.mk);
    this.heat[i] = heat; this.rot[i] = Math.random() * 6.283; this.spin[i] = (Math.random() - 0.5) * 0.9; this.gk[i] = 0.8 + Math.random() * 0.45;
    this.seed[i] = Math.random() * 7; this.sz[i] = s0; this.al[i] = 0; this.tr[i] = 1; this.ao[i] = 1; this.dust[i] = dust ? 1 : 0; this.stm[i] = steam ? 1 : 0;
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
  puff(c, f, lx, ly, z, rvx, rvy, vz, carry, s0, m, heat, dust) {
    this.spawn(c.x + lx * f.ch - ly * f.sh, c.y + lx * f.sh + ly * f.ch, z,
      f.pvx * carry + rvx * f.ch - rvy * f.sh, f.pvy * carry + rvx * f.sh + rvy * f.ch, vz, s0, m, heat, dust);
  }
  // pneu escorregando (k = intensidade): parte sai do contato e gira com o pneu, parte vai para a caixa de roda.
  // dust: na terra/grama sai poeira em vez de fumaça
  tire(c, j, rear, k, dt, dust = 0) {
    let W = this.wheels.get(c);
    if (!W) this.wheels.set(c, W = [0, 1, 2, 3].map(() => ({ res: 0, acc: 0, racc: 0, sp: 0, dust: 0 })));
    const i = (rear ? 2 : 0) + j, w = W[i], f = this.wheelFrame(c, i), driven = c.awd || rear === !c.fwd;
    this.gzNow = c.gh ? c.gh[i] : c.z || 0;   // (altura do chão sob a roda: a fumaça vive em altura relativa a ele)
    // velocidade da banda de rodagem contra o chão: girando em falso, travada (freio de mão) ou de lado
    const sp = driven ? (c.awd ? (rear ? c.spinR : c.spinF) : c.spin || 0) * (9 + Math.abs(f.vl) * 0.35) : 0, lock = rear && c.input && c.input.hb ? Math.abs(f.vl) * 0.8 : 0;
    const slip = Math.hypot(Math.max(sp, lock), f.vt), prod = Math.min(2, k) * (0.3 + 0.7 * Math.min(1, slip / 9));
    w.res += prod * dt; w.sp = sp; w.dust = dust;
    w.acc += prod * dt * this.rate * 0.45;
    const om = (f.vl + sp) / f.R;                // rotação da roda (rad/s)
    for (; w.acc >= 1; w.acc--) {
      const u = Math.random();
      if (u < 0.62) {          // jato do contato: a borracha anda a (-sp) contra o chão; de lado, vai junto com o pneu
        const jx = sp > lock ? -sp * (0.2 + 0.25 * Math.random()) : f.vl * 0.35, jy = f.vt * 0.45 + (Math.random() - 0.5) * 0.8;
        this.puff(c, f, f.lx - f.R * (0.35 + 0.3 * Math.random()), f.ly + (Math.random() - 0.5) * 0.26, 0.05 + 0.1 * Math.random(),
          jx, jy, (0.3 + 0.6 * Math.random()) * (dust ? 1.6 : 1), 0, 0.26 + 0.18 * Math.random(), dust ? 0.6 : 0.8, dust ? 0.2 : 1, dust);
      } else {                 // a banda de rodagem carrega a fumaça e arremessa pela tangente (gira em volta do pneu)
        const a = Math.PI * (0.05 + 0.9 * Math.random()), ex = -Math.cos(a), ez = Math.sin(a);   // 0 = atrás, π/2 = em cima
        const vt = Math.min(14, Math.abs(om) * f.R) * 0.3 * Math.sign(om || 1);
        this.puff(c, f, f.lx + ex * f.R * 0.95, f.ly + f.sg * (0.12 + 0.05 * Math.random()), f.R + ez * f.R * 0.95,
          -ez * vt * -1, f.sg * (0.3 + 0.5 * Math.random()), ex * vt * -1 * 0.6 + 0.2, 0.75, 0.2 + 0.12 * Math.random(), 0.55, 0.9, dust);
      }
    }
  }
  // a caixa de roda vai soltando o que acumulou (continua soltando um pouco depois que o pneu para de patinar)
  arch(c, w, i, dt) {
    if (w.res < 1e-3) { w.res = 0; return; }
    const out = w.res * (1 - Math.exp(-dt / 0.18)); w.res -= out; w.racc += out * this.rate * 0.6;
    if (w.racc < 1) return;
    const f = this.wheelFrame(c, i), R = f.R, sg = f.sg, du = w.dust;
    for (; w.racc >= 1; w.racc--) {
      const u = Math.random(), v = Math.random(), p = Math.random();
      if (p < 0.42) {            // fresta entre o pneu e o para-lama: sai de lado, por cima e por trás do pneu
        const a = Math.PI * (0.1 + 0.85 * u);
        this.puff(c, f, f.lx - R * 1.05 * Math.cos(a), f.ly + sg * (0.19 + 0.06 * v), R + R * 0.85 * Math.sin(a),
          -0.3 - 0.06 * w.sp * Math.sin(a), sg * (0.5 + 1.5 * v), 0.15 + 0.4 * u, 0.8, 0.22 + 0.16 * v, 0.6, 0.8, du);
      } else if (p < 0.75) {     // por trás do pneu, rente ao chão (escapa por baixo do para-choque)
        this.puff(c, f, f.lx - R * (0.9 + 0.35 * u), f.ly + (v - 0.5) * 0.3, 0.06 + 0.1 * u,
          -(0.6 + 0.12 * w.sp) * (0.6 + 0.6 * v), (v - 0.5) * 0.6, 0.15 + 0.3 * u, 0.7, 0.28 + 0.18 * v, 0.7, 0.9, du);
      } else {                   // pelo lado de dentro, para baixo do carro
        this.puff(c, f, f.lx + (u - 0.6) * R, f.ly - sg * (0.3 + 0.1 * v), 0.05 + 0.06 * u,
          -(0.4 + 0.08 * w.sp) * u, -sg * (0.3 + 0.6 * v), 0.05, 0.75, 0.28 + 0.15 * v, 0.55, 0.7, du);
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
      const sz = this.s0[i] + this.gk[i] * (1.6 * Math.sqrt(age) + 0.3 * age) + this.ent[i], du = this.dust[i];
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
      const hz = (this.heat[i] *= Math.exp(-dt / 2.5));
      VZ[i] += (az + (0.12 + 0.8 * hz) * (1 - 0.7 * du) - 0.12 * du - VZ[i]) * kd;   // quente sobe; poeira é mais pesada
      let nx = x + VX[i] * dt, ny = y + VY[i] * dt, nz = z + VZ[i] * dt, floorZ = 0.04 + Math.min(0.5, sz * 0.12);
      // carroceria: não atravessa; embaixo do carro fica presa entre o assoalho e o chão
      const r = Math.min(0.32, 0.06 + sz * 0.05);
      for (const c of C) {
        const dx = nx - c.x, dy = ny - c.y; if (dx * dx + dy * dy > c.N2 || Math.abs(c.gz - this.gz[i]) > 2.5) continue;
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
      const mm = (this.m[i] *= Math.exp(-dt / 14)), kA = Math.pow((this.s0[i] + 0.5) / (sz + 0.5), 1.5);
      const al = Math.min(0.95, mm * kA * Math.min(1, age * 14) * (1 - smooth01(0.6, 1, age / this.life[i])));
      this.sz[i] = sz; this.al[i] = al;
      if (age > this.life[i] || (age > 0.8 && al < 0.0025)) { this.kill(i); i--; }
    }
    this.draw(C);
  }
  // luz dentro da nuvem: grade 3D esparsa com a densidade da fumaça; de cada bocado, anda em direção ao sol somando
  // a densidade (sombra própria da nuvem) e para cima (o céu tapado escurece o miolo). Metade dos bocados por quadro.
  light(n) {
    const G = this.grid, X = this.x, Y = this.y, Z = this.z, HC = 1.5, VC = 1;
    const key = (ix, iy, iz) => (((ix + 512) & 1023) * 1024 + ((iy + 512) & 1023)) * 16 + Math.max(0, Math.min(15, iz));
    const add = (k, v) => G.set(k, (G.get(k) || 0) + v);
    G.clear();
    for (let i = 0; i < n; i++) {
      const sz = this.sz[i], L = 0.7 * sz, v = this.al[i] * 0.6 * L * L * 0.52 / (HC * HC * VC);
      if (v < 1e-4 || this.stm[i]) continue;   // (vapor: fino, não faz sombra)
      const ix = Math.floor(X[i] / HC), iy = Math.floor(Y[i] / HC), iz = Math.floor(Z[i] / VC);
      if (sz < 3) add(key(ix, iy, iz), v);
      else { add(key(ix, iy, iz), v * 0.4); for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) add(key(ix + a, iy + b, iz + c), v * 0.1); }
    }
    const [sx, sy, sz] = this.sun, ST = 1.3;
    for (let i = this.frame & 1; i < n; i += 2) {
      if (this.stm[i]) { this.tr[i] = this.ao[i] = 1; continue; }   // (vapor: sempre claro)
      let tau = 0, up = 0;
      for (let k = 0; k < 6; k++) {
        const d = (k + 0.5) * ST;
        tau += (G.get(key(Math.floor((X[i] + sx * d) / HC), Math.floor((Y[i] + sy * d) / HC), Math.floor((Z[i] + sz * d) / VC))) || 0) * ST;
      }
      for (let k = 1; k <= 3; k++) up += G.get(key(Math.floor(X[i] / HC), Math.floor(Y[i] / HC), Math.floor(Z[i] / VC) + k)) || 0;
      this.tr[i] += (Math.exp(-tau * 0.8) - this.tr[i]) * 0.5;
      this.ao[i] += (Math.exp(-up * 0.5) - this.ao[i]) * 0.5;
    }
  }
  draw(C) {
    const n = this.n, X = this.x, Y = this.y, Z = this.z, SZ = this.sz, GZ = this.gz;
    this.mesh.visible = n > 0; this.g.instanceCount = n; this.frame++;
    const U = this.U; U.uNC.value = Math.min(4, C.length);
    C.slice(0, 4).forEach((c, k) => { U.uCar.value[k].set(c.x, c.y, c.ch, c.sh); U.uCarB.value[k].set(c.hl, c.hw, c.hh, (this.dark ? 0.35 : 0) + c.tl * (this.dark ? 1.6 : 0.35)); });   // w: lanternas
    if (!n) return;
    this.light(n);
    // ordem de desenho: do mais longe para o mais perto da câmera
    const cp = this.cam.position, K = this.key;
    for (let i = 0; i < n; i++) {
      const dx = X[i] - cp.x, dy = Z[i] + GZ[i] - cp.y, dz = Y[i] - cp.z;
      K[i] = Math.min(1048575, (Math.sqrt(dx * dx + dy * dy + dz * dz) * 600) | 0) * 4096 + i;
    }
    const ks = K.subarray(0, n).sort(), [A, B, Cc] = this.at.map(t => t.array), AG = this.ag.array;
    for (let j = 0; j < n; j++) {
      const i = ks[n - 1 - j] & 4095, o = j * 4;
      A[o] = X[i]; A[o + 1] = Z[i] + GZ[i]; A[o + 2] = Y[i]; A[o + 3] = SZ[i]; AG[j] = GZ[i];
      B[o] = Number.isFinite(A[o] + A[o + 1] + A[o + 2] + A[o + 3]) ? this.al[i] : 0; B[o + 1] = this.rot[i]; B[o + 2] = this.tr[i]; B[o + 3] = this.ao[i];
      Cc[o] = this.seed[i]; Cc[o + 1] = this.age[i]; Cc[o + 2] = this.dust[i]; Cc[o + 3] = Math.exp(-this.age[i] / 0.7);
    }
    for (const at of this.at) { at.clearUpdateRanges(); at.addUpdateRange(0, n * 4); at.needsUpdate = true; }
    this.ag.clearUpdateRanges(); this.ag.addUpdateRange(0, n); this.ag.needsUpdate = true;
  }
}

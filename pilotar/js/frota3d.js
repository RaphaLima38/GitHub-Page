// PILOTAR — frota em 3D: carrega os 10 carros comuns, desenha o trânsito em lotes e monta o carro da garagem.
import * as THREE from 'three';
import { FROTA, FIDX } from './frota.js?v=5.3';

// ---------------------------------------------------------------- carregar
// pintura: o atlas tem a lata em cinza e a máscara (onde é pintura) no canal R do mapa de rugosidade; a cor vem da
// cor do material (carro da garagem) ou da cor de cada carro no lote (trânsito)
// A textura da lata é um cinza escuro (média ~0,4): só a usamos como detalhe (sombras, frisos), normalizada, para a
// cor escolhida aparecer de verdade (antes o branco virava cinza e as cores ficavam barrentas). Na área pintada,
// brilho e metal vêm do acabamento (paintRM = rugosidade, metal), e não do mapa.
export function maskPaint(m, rm = [0.34, 0.2]) {
  m.userData.mask = true; const U = m.userData.prm = { value: new THREE.Vector2(rm[0], rm[1]) };
  m.onBeforeCompile = s => {
    s.uniforms.paintRM = U;
    s.fragmentShader = 'uniform vec2 paintRM;\n' + s.fragmentShader
      .replace('#include <map_fragment>', `float paintK = texture2D( roughnessMap, vRoughnessMapUv ).r;
        vec4 sampledDiffuseColor = texture2D( map, vMapUv );
        diffuseColor.rgb = mix( sampledDiffuseColor.rgb, diffuseColor.rgb * min( sampledDiffuseColor.rgb * 2.1, vec3( 1.0 ) ), paintK );`)
      .replace('#include <color_fragment>', `#if defined( USE_COLOR )
        diffuseColor.rgb *= mix( vec3( 1.0 ), vColor, paintK );
        #endif`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix( roughnessFactor, paintRM.x, paintK );')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = mix( metalnessFactor, paintRM.y, paintK );');
  };
  m.customProgramCacheKey = () => 'frota-pintura2';
  return m;
}
const toFloat = (geo, M) => {
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv']) {
    const a = geo.attributes[k], n = a.itemSize, f = new Float32Array(a.count * n);
    for (let i = 0; i < a.count; i++) for (let j = 0; j < n; j++) f[i * n + j] = a.getComponent(i, j);
    g.setAttribute(k, new THREE.BufferAttribute(f, n));
  }
  g.setIndex(new THREE.BufferAttribute(Uint32Array.from(geo.index.array), 1));
  g.applyMatrix4(M); g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
};
export async function loadFleet(loader, url, onProgress) {
  const g = await loader.loadAsync(url, onProgress);
  const meta = g.asset.extras.cars, geos = {};
  let body = null, wheel = null;
  g.scene.updateMatrixWorld(true);
  g.scene.traverse(o => {
    if (!o.isMesh) return;
    geos[o.name] = toFloat(o.geometry, o.matrixWorld);
    if (/^body_/.test(o.name)) body = o.material; else if (/^wheel_/.test(o.name)) wheel = o.material;
  });
  const T = { base: body.map, mr: body.roughnessMap, wbase: wheel.map, wmr: wheel.roughnessMap };
  for (const t of Object.values(T)) { t.anisotropy = 4; t.needsUpdate = true; }
  const cars = meta.map((M, i) => ({
    ...M, i, def: FROTA[i],
    body: geos['body_' + M.id], farol: geos['farol_' + M.id], lanterna: geos['lanterna_' + M.id], setaE: geos['setaE_' + M.id], setaD: geos['setaD_' + M.id],
    wheels: M.wheels.map(w => ({ ...w, geo: geos[w.g], front: w.p[2] > 0, left: w.p[0] > 0 })),
  }));
  return { cars, T, geos, defs: null };
}

// ---------------------------------------------------------------- carro da garagem (um modelo comum, com materiais por nome)
export function heroModel(F, id) {
  const C = F.cars[FIDX[id]], g = new THREE.Group(), T = F.T;
  const lata = maskPaint(new THREE.MeshStandardMaterial({ name: 'trf_pint', map: T.base, roughnessMap: T.mr, metalnessMap: T.mr, color: new THREE.Color(C.cor) }));
  const lens = n => new THREE.MeshStandardMaterial({ name: n, map: T.base, roughness: 0.15, metalness: 0 });
  const add = (geo, m, name) => { if (!geo) return; const o = new THREE.Mesh(geo, m); o.name = name; g.add(o); };
  add(C.body, lata, 'lata'); add(C.farol, lens('trf_farol'), 'farol'); add(C.lanterna, lens('trf_lanterna'), 'lanterna');
  const seta = lens('trf_seta'); add(C.setaE, seta, 'setaE'); add(C.setaD, seta, 'setaD');
  const rm = new THREE.MeshStandardMaterial({ name: 'trf_roda', map: T.wbase, roughnessMap: T.wmr, metalnessMap: T.wmr });
  for (const w of C.wheels) {
    const p = new THREE.Group(); p.name = 'wheel_' + (w.front ? 'F' : 'R') + (w.left ? 'L' : 'R'); p.position.set(...w.p);
    p.add(new THREE.Mesh(w.geo, rm)); g.add(p);
  }
  return g;
}

// ---------------------------------------------------------------- desenho do trânsito
// Cada carro do trânsito tem: x, y, z, h (rumo), pt/rl (inclinação), st (esterço), ws (giro das rodas), m (modelo),
// col (THREE.Color), brk (0..1), sig (-1 esquerda, 1 direita), haz (pisca-alerta), rev (ré).
// Lote 1: carrocerias (pintura por carro) · lote 2: rodas · lote 3: lentes (acendem) · brilho: setas, freio e faróis.
const glowTex = (() => { let t = null; return () => {
  if (t) return t;
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.12, 'rgba(255,255,255,.7)'); g.addColorStop(0.35, 'rgba(255,255,255,.12)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}; })();
// luz da lanterna caindo no asfalto atrás do carro (mancha larga e macia, sem centro marcado)
const poolTex = (() => { let t = null; return () => {
  if (t) return t;
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(0.45, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}; })();
// facho do farol no asfalto (à noite): mancha alongada à frente do carro, mais forte perto
const beamTex = (() => { let t = null; return () => {
  if (t) return t;
  const W = 64, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), img = x.createImageData(W, H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const v = (j + 0.5) / H, u = Math.abs((i + 0.5) / W - 0.5) * 2, w = 0.35 + 0.65 * Math.min(1, v * 1.6);
    const a = Math.max(0, 1 - Math.pow(u / w, 2)) * Math.min(1, v * 7) * Math.pow(1 - v, 1.3);
    img.data.set([a * 255, a * 255, a * 255, 255], (j * W + i) * 4);
  }
  x.putImageData(img, 0, 0); t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}; })();
const HLC = { led: [1, 1.02, 1.08], xenon: [0.92, 0.98, 1.1], halogen: [1.1, 0.92, 0.7] };
const _m = new THREE.Matrix4(), _w = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color(), _v = new THREE.Vector3();
const _qs = new THREE.Quaternion(), _qr = new THREE.Quaternion(), AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0);
export class FleetView {
  constructor(scene, F, { max = 56, shadows = true, paint = true, blob = null, night = false } = {}) {
    this.F = F; this.max = max; this.night = night; this.scene = scene;
    const T = F.T, C = F.cars;
    const lata = maskPaint(paint ? new THREE.MeshPhysicalMaterial({ map: T.base, roughnessMap: T.mr, metalnessMap: T.mr, clearcoat: 1, clearcoatMap: T.mr, clearcoatRoughness: 0.08, envMapIntensity: 1.25 })
      : new THREE.MeshStandardMaterial({ map: T.base, roughnessMap: T.mr, metalnessMap: T.mr }));
    const roda = new THREE.MeshStandardMaterial({ map: T.wbase, roughnessMap: T.wmr, metalnessMap: T.wmr });
    const lente = new THREE.MeshBasicMaterial({ map: T.base });
    const mk = (geos, mat, n) => {
      let nv = 0, ni = 0; for (const g of geos) { nv += g.attributes.position.count; ni += g.index.count; }
      const b = new THREE.BatchedMesh(n, nv, ni, mat); b.ids = geos.map(g => b.addGeometry(g)); b.slot = []; b.scol = []; b.sgeo = []; b.n = 0;
      for (let i = 0; i < n; i++) { b.addInstance(b.ids[0]); b.setVisibleAt(i, false); b.sgeo.push(b.ids[0]); }
      b.frustumCulled = false; scene.add(b); return b;
    };
    this.body = mk(C.map(c => c.body), lata, max);
    this.body.castShadow = shadows;
    const wg = [...new Set(C.flatMap(c => c.wheels.map(w => w.geo)))];
    this.wheels = mk(wg, roda, max * 4); this.wheels.castShadow = shadows;
    for (const c of C) for (const w of c.wheels) w.id = this.wheels.ids[wg.indexOf(w.geo)];
    const lg = [], lk = [];
    for (const c of C) { c.lens = {}; for (const k of ['farol', 'lanterna', 'setaE', 'setaD']) if (c[k]) { c.lens[k] = lg.length; lg.push(c[k]); } }
    this.lens = mk(lg, lente, max * 4);
    for (const c of C) for (const k in c.lens) c.lens[k] = this.lens.ids[c.lens[k]];
    // brilho (setas, freio, faróis à noite) e a mancha escura embaixo de cada carro
    const pg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.glow = new THREE.InstancedMesh(pg, new THREE.MeshBasicMaterial({ map: glowTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), max * 6);
    this.glow.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.glow.frustumCulled = false; this.glow.count = 0; this.glow.renderOrder = 3; scene.add(this.glow);
    this.glow.setColorAt(0, _c.set(0));
    if (night) {
      this.beam = new THREE.InstancedMesh(pg, new THREE.MeshBasicMaterial({ map: beamTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), max);
      this.beam.frustumCulled = false; this.beam.count = 0; this.beam.renderOrder = 2; this.beam.setColorAt(0, _c.set(0)); scene.add(this.beam);
      this.pool = new THREE.InstancedMesh(pg, new THREE.MeshBasicMaterial({ map: poolTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), max);
      this.pool.frustumCulled = false; this.pool.count = 0; this.pool.renderOrder = 2; this.pool.setColorAt(0, _c.set(0)); scene.add(this.pool);
    }
    if (blob) {
      this.blob = new THREE.InstancedMesh(pg, new THREE.MeshBasicMaterial({ alphaMap: blob, transparent: true, depthWrite: false, color: 0x000000, opacity: night ? 0.55 : 0.75, polygonOffset: true, polygonOffsetFactor: -3 }), max);
      this.blob.frustumCulled = false; this.blob.count = 0; this.blob.renderOrder = 1; scene.add(this.blob);
    }
    this.cols = new Map(); this.t = 0; this.ox = 0;
  }
  dispose() { for (const o of [this.body, this.wheels, this.lens, this.glow, this.blob, this.beam, this.pool]) if (o) { this.scene.remove(o); o.dispose && o.dispose(); } }
  // list: carros do trânsito; (cx, cy): centro da vista; R: raio
  // ox: origem deslocada em x (a rodovia sem fim anda a origem junto com a câmera)
  update(list, cx, cy, R, dt, ox = 0) {
    if (ox !== this.ox) { this.ox = ox; for (const o of [this.body, this.wheels, this.lens, this.glow, this.blob, this.beam, this.pool]) if (o) o.position.x = ox; }
    this.t += dt; const F = this.F, night = this.night, blink = (this.t % 0.76) < 0.4;
    let n = 0, nw = 0, nl = 0, ng = 0;
    const B = this.body, W = this.wheels, L = this.lens, G = this.glow, R2 = R * R;
    const glow = (x, y, z, s, r, g, b) => { if (ng >= this.max * 6) return; _v.set(x, y, z).applyMatrix4(_m); _w.makeScale(s, 1, s).setPosition(_v); G.setMatrixAt(ng, _w); G.setColorAt(ng, _c.setRGB(r, g, b)); ng++; };
    for (const a of list) {
      if (n >= this.max) break;
      const dx = a.x - cx, dy = a.y - cy; if (dx * dx + dy * dy > R2 || a.hide) continue;
      const C = F.cars[a.m];
      _e.set(-Math.atan(a.pt || 0), Math.PI / 2 - a.h, -Math.atan(a.rl || 0)); _q.setFromEuler(_e);
      _m.compose(_p.set(a.x - ox, (a.z || 0) + (a.lift || 0), a.y), _q, _s);
      if (B.sgeo[n] !== B.ids[a.m]) { B.setGeometryIdAt(n, B.ids[a.m]); B.sgeo[n] = B.ids[a.m]; }
      B.setMatrixAt(n, _m); B.setVisibleAt(n, true);
      if (B.slot[n] !== a || B.scol[n] !== a.col) { B.slot[n] = a; B.scol[n] = a.col; B.setColorAt(n, _c.set(a.col)); }
      // rodas: esterço nas da frente e giro de todas
      _qr.setFromAxisAngle(AX, a.ws || 0);
      for (const w of C.wheels) {
        _qs.setFromAxisAngle(AY, w.front ? -(a.st || 0) : 0).multiply(_qr);
        _w.compose(_v.set(w.p[0], w.p[1], w.p[2]), _qs, _s).premultiply(_m);
        if (W.sgeo[nw] !== w.id) { W.setGeometryIdAt(nw, w.id); W.sgeo[nw] = w.id; }
        W.setMatrixAt(nw, _w); W.setVisibleAt(nw, true); nw++;
      }
      // lentes: farol (aceso à noite; LED também de dia), lanterna (à noite e mais forte no freio), setas piscando
      // (estacionado: desligado, tudo apagado; só o pisca-alerta do alarme)
      const hl = C.def.hl, H = HLC[hl], on = !a.park, lit = night && on, brk = on ? a.brk || 0 : 0, sl = a.haz || a.sig === -1, sr = a.haz || a.sig === 1;
      // (a lente acesa passa do branco: o bloom faz o brilho com o formato da própria lanterna, sem bola por cima)
      const lv = { farol: lit ? 4 : hl === 'led' && on ? 1.8 : 0.8, lanterna: brk > 0.2 ? 5 : lit ? 2.4 : 0.75, setaE: sl && blink ? 4.5 : 0.9, setaD: sr && blink ? 4.5 : 0.9 };
      for (const k in C.lens) {
        const id = C.lens[k], v = lv[k];
        if (L.sgeo[nl] !== id) { L.setGeometryIdAt(nl, id); L.sgeo[nl] = id; }
        L.setMatrixAt(nl, _m); L.setVisibleAt(nl, true);
        if (k === 'farol') L.setColorAt(nl, _c.setRGB(v * H[0], v * H[1], v * H[2])); else L.setColorAt(nl, _c.setRGB(v, v, v)); nl++;
      }
      // brilho: só um núcleo pequeno colado na lente (o halo vem do bloom); a luz que sai vai para o chão (facho e poça)
      const Lt = C.lights;
      if (brk > 0.2 || lit) for (const p of Lt.lanterna) glow(p[0], p[1] + 0.02, p[2] - 0.04, brk > 0.2 ? 0.5 : 0.3, brk > 0.2 ? 1.7 : 0.45, brk > 0.2 ? 0.06 : 0.03, 0.02);
      if (a.rev && on) for (const p of Lt.re) glow(p[0], p[1] + 0.02, p[2] - 0.04, 0.3, 0.7, 0.7, 0.68);
      if ((sl || sr) && blink) {
        const fr = Lt.setaF.length ? Lt.setaF : Lt.farol.map(p => [p[0] * 1.1, p[1] - 0.05, p[2] - 0.05]), bk = Lt.setaT.length ? Lt.setaT : Lt.lanterna;
        for (const p of fr.concat(bk)) if ((p[0] > 0 && sl) || (p[0] < 0 && sr)) glow(p[0], p[1] + 0.02, p[2] + Math.sign(p[2]) * 0.04, 0.34, 1.1, 0.5, 0.05);
      }
      if (this.pool) {   // vermelho das lanternas no asfalto, logo atrás (forte no freio)
        const k = !on ? 0 : brk > 0.2 ? 0.7 : lit ? 0.22 : 0;
        if (k > 0) { _w.compose(_v.set(0, 0.06, C.min[2] - 0.55), _qs.identity(), _p.set(C.size[0] * 1.5, 1, 2.2)).premultiply(_m); this.pool.setMatrixAt(n, _w); this.pool.setColorAt(n, _c.setRGB(k, k * 0.05, k * 0.025)); }
        else this.pool.setMatrixAt(n, _w.makeScale(0, 0, 0));
      }
      if (lit) {
        for (const p of Lt.farol) glow(p[0], p[1] + 0.02, p[2] + 0.05, 0.36, 0.55 * H[0], 0.55 * H[1], 0.55 * H[2]);
        if (this.beam) {   // facho no chão (halógeno amarelado e mais curto; LED e xenônio brancos e mais longos)
          const Lb = hl === 'halogen' ? 11 : 14, k = hl === 'halogen' ? 0.26 : 0.3, zf = C.max[2];
          _w.compose(_v.set(0, 0.07, zf + Lb / 2 - 0.4), _qs.identity(), _p.set(C.size[0] * 2.2, 1, Lb)).premultiply(_m);
          this.beam.setMatrixAt(n, _w); this.beam.setColorAt(n, _c.setRGB(k * H[0], k * H[1], k * H[2]));
        }
      } else if (this.beam) { this.beam.setMatrixAt(n, _w.makeScale(0, 0, 0)); }   // (sem facho)
      if (this.blob) { _w.compose(_v.set(a.x - ox, (a.z || 0) + 0.03, a.y), _q.setFromAxisAngle(AY, Math.PI / 2 - a.h), _p.set(C.size[0] + 0.4, 1, C.size[2] + 0.6)); this.blob.setMatrixAt(n, _w); }
      n++;
    }
    for (let i = n; i < (B.n || 0); i++) B.setVisibleAt(i, false);
    for (let i = nw; i < (W.n || 0); i++) W.setVisibleAt(i, false);
    for (let i = nl; i < (L.n || 0); i++) L.setVisibleAt(i, false);
    B.n = n; W.n = nw; L.n = nl;
    G.count = ng; G.instanceMatrix.needsUpdate = true; if (G.instanceColor) G.instanceColor.needsUpdate = true;
    if (this.blob) { this.blob.count = n; this.blob.instanceMatrix.needsUpdate = true; }
    if (this.beam) { this.beam.count = n; this.beam.instanceMatrix.needsUpdate = true; this.beam.instanceColor.needsUpdate = true; }
    if (this.pool) { this.pool.count = n; this.pool.instanceMatrix.needsUpdate = true; this.pool.instanceColor.needsUpdate = true; }
    return n;
  }
}

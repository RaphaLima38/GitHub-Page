// Gráficos "de graça": o que deixa o jogo bonito sem pesar no celular.
// Quase tudo aqui é calculado uma vez ao montar a pista (céu dos reflexos, texturas) ou custa só nos pixels de
// quem usa (pintura com verniz, poças). Nada de reflexo calculado a cada quadro nem de sombra extra.
import * as THREE from 'three';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

function rngf(seed) { seed = (seed % 2147483647 + 2147483647) % 2147483647 || 1; return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- ruído que se repete sem emenda
// value noise em grade periódica (f células por lado), somado em oitavas
function vnoise(N, f, seed, oct = 4) {
  const out = new Float32Array(N * N); let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++, f *= 2, amp *= 0.5) {
    const r = rngf(seed + o * 101), L = new Float32Array(f * f).map(() => r());
    for (let y = 0; y < N; y++) {
      const fy = y / N * f, y0 = Math.floor(fy), ty = sstep(0, 1, fy - y0), r0 = (y0 % f) * f, r1 = ((y0 + 1) % f) * f;
      for (let x = 0; x < N; x++) {
        const fx = x / N * f, x0 = Math.floor(fx), tx = sstep(0, 1, fx - x0), c0 = x0 % f, c1 = (x0 + 1) % f;
        const a = L[r0 + c0] + (L[r0 + c1] - L[r0 + c0]) * tx, b = L[r1 + c0] + (L[r1 + c1] - L[r1 + c0]) * tx;
        out[y * N + x] += (a + (b - a) * ty) * amp;
      }
    }
    tot += amp;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}
let NOISE = null;   // R: manchas grandes, G: poças, B: grão médio
export function noiseTex() {
  if (NOISE) return NOISE;
  const N = 256, a = vnoise(N, 4, 11), b = vnoise(N, 3, 57, 5), c = vnoise(N, 16, 23, 3), d = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) { d[i * 4] = a[i] * 255; d[i * 4 + 1] = b[i] * 255; d[i * 4 + 2] = c[i] * 255; d[i * 4 + 3] = 255; }
  const t = NOISE = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- asfalto
// brita miúda (grãos claros e escuros), manchas de óleo/remendo em escala média e o tom geral variando devagar
export function asphaltFill(x, w, h, base, seed = 1, k = 1) {
  const r = rngf(seed * 7 + 3), img = x.createImageData(w, h), D = img.data;
  const mid = vnoise(Math.max(w, h), 6, seed * 13 + 1, 4), M = Math.max(w, h);
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
    const i = (y * w + xx) * 4, m = (mid[(y % M) * M + (xx % M)] - 0.5) * 14 * k;
    let n = (r() - 0.5) * 18 * k + m; const q = r();
    if (q < 0.035 * k) n += 26 + r() * 30; else if (q < 0.09) n -= 14 + r() * 12;   // pedrinhas claras e vãos escuros
    D[i] = base[0] + n; D[i + 1] = base[1] + n * 0.98; D[i + 2] = base[2] + n * 0.96; D[i + 3] = 255;
  }
  x.putImageData(img, 0, 0);
}
// relevo a partir do brilho da própria textura (faixa pintada fica um pouco alta, brita dá textura no brilho)
export function bumpFrom(tex, k = 1.5) {
  const src = tex.image, w = src.width, h = src.height, D = src.getContext('2d').getImageData(0, 0, w, h).data;
  const L = new Float32Array(w * h); for (let i = 0; i < w * h; i++) L[i] = (D[i * 4] * 0.3 + D[i * 4 + 1] * 0.59 + D[i * 4 + 2] * 0.11) / 255;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), img = x.createImageData(w, h), O = img.data;
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
    const l = L[y * w + (xx + w - 1) % w], rr = L[y * w + (xx + 1) % w], u = L[((y + h - 1) % h) * w + xx], dn = L[((y + 1) % h) * w + xx];
    let nx = (l - rr) * k, ny = (dn - u) * k; const nz = 1, il = 1 / Math.hypot(nx, ny, nz);
    const i = (y * w + xx) * 4; O[i] = (nx * il * 0.5 + 0.5) * 255; O[i + 1] = (ny * il * 0.5 + 0.5) * 255; O[i + 2] = (nz * il * 0.5 + 0.5) * 255; O[i + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = tex.wrapS; t.wrapT = tex.wrapT; t.repeat.copy(tex.repeat); t.anisotropy = tex.anisotropy; t.colorSpace = THREE.NoColorSpace;
  return t;
}

// ---------------------------------------------------------------- céu dos reflexos
// Um céu desenhado num shader (degradê, sol, nuvens, chão lá embaixo) vira o "ambiente" da cena: é ele que aparece
// refletido na pintura, nos vidros, na água e no chão molhado. Calculado uma vez por pista.
const SKY_VS = 'varying vec3 vD; void main(){ vD = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vD, 1.0); }';
const SKY_FS = `
varying vec3 vD; uniform vec3 uTop, uHor, uGnd, uSun, uSunC, uGlow, uCloudL; uniform float uSunI, uCloud;
float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + 1.0), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n2(p); p *= 2.03; a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(vD); float y = d.y;
  vec3 c = mix(uHor, uTop, pow(clamp(y, 0.0, 1.0), 0.55));
  c += uGlow * exp(-abs(y) * 9.0);
  float sd = max(dot(d, uSun), 0.0);
  c += uSunC * (pow(sd, 900.0) * uSunI + pow(sd, 14.0) * 0.35 + pow(sd, 3.0) * 0.1) * smoothstep(-0.04, 0.02, y);
  if (y > 0.0) { vec2 p = d.xz / (y + 0.12); float cl = smoothstep(0.45, 0.75, fbm(p * 2.2 + 3.0)) * smoothstep(0.0, 0.22, y);
    c = mix(c, uCloudL * (0.75 + 0.5 * pow(sd, 4.0)), cl * uCloud); }
  c = mix(c, uGnd, smoothstep(0.015, -0.1, y));
  gl_FragColor = vec4(c, 1.0);
}`;
// quanto multiplicar o céu para a luz ambiente ficar igual à de antes (medido: chão branco iluminado só pelo céu)
export const ENV_K = {'dia/limpo': 1.43, 'dia/nublado': 1.56, 'dia/chuva': 1.57, 'dia/neblina': 1.57, 'tarde/limpo': 1.76, 'tarde/nublado': 1.82, 'tarde/chuva': 1.76, 'tarde/neblina': 1.82, 'noite/limpo': 7.25, 'noite/nublado': 6.71, 'noite/chuva': 6.77, 'noite/neblina': 6.69, 'cdia/limpo': 1.44, 'cdia/nublado': 1.57, 'cdia/chuva': 1.58, 'cdia/neblina': 1.57, 'ctarde/limpo': 1.84, 'ctarde/nublado': 1.87, 'ctarde/chuva': 1.84, 'ctarde/neblina': 1.88, 'cnoite/limpo': 7.25, 'cnoite/nublado': 6.71, 'cnoite/chuva': 6.77, 'cnoite/neblina': 6.69, 'tunel/limpo': 1.57, 'tunel/nublado': 1.56, 'tunel/chuva': 1.57, 'tunel/neblina': 1.56};
export function skyEnv(pmrem, th, tname) {
  const S = new THREE.Scene(), night = !!th.lamps || tname === 'noite', tunnel = tname === 'tunel', lin = c => new THREE.Color(c);
  const sky = lin(th.sky), dusk = th.sunDir[1] < 0.7, top = night ? sky.clone().multiplyScalar(0.6).lerp(lin(0x05070d), 0.5) : th.rain ? sky.clone() : lin(dusk ? 0x5d74a6 : 0x4f7dbf);   // em cima o céu é azul até no pôr do sol
  const hor = sky.clone().lerp(lin(0xffffff), night ? 0 : 0.25), gnd = new THREE.Color().setRGB(...th.ground.map(v => v / 255)).convertSRGBToLinear().multiplyScalar(night ? 0.4 : 1.4);
  // a luz que vem do céu é mais neutra do que a cor "pintada" do céu (senão o asfalto fica azul de dia e marrom no fim de tarde)
  const desat = (c, k) => { const l = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722; return c.lerp(new THREE.Color(l, l, l), k); };
  desat(top, dusk ? 0.4 : 0.6); desat(hor, 0.5); desat(gnd, 1);   // chão neutro: janelas vistas de cima espelham a rua, não um verde
  const sunC = lin(th.sun[0]), sunDir = new THREE.Vector3(...th.sunDir).normalize();
  const k = night ? 1 : 2.2;   // céu de dia é bem mais claro que o que a tela mostra
  const U = {
    uTop: { value: top.multiplyScalar(k) }, uHor: { value: hor.multiplyScalar(k) }, uGnd: { value: gnd },
    uSun: { value: sunDir }, uSunC: { value: sunC }, uSunI: { value: night ? 0 : 60 * (th.sun[1] / 3.2) },
    uGlow: { value: night ? lin(th.lamps || 0x334466).multiplyScalar(0.05) : lin(0xffffff).multiplyScalar(0.12) },
    uCloud: { value: th.rain ? 0.9 : night ? 0.4 : 0.85 }, uCloudL: { value: night ? lin(0x1a1d26) : th.rain ? hor.clone().multiplyScalar(k * 1.1) : lin(0xffffff).multiplyScalar(k * 1.5) },
  };
  S.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), new THREE.ShaderMaterial({ uniforms: U, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false })));
  // à noite: postes e janelas acesas em volta (é o que brilha na lataria); no túnel, as duas fileiras de luminárias
  const lamp = (x, y, z, s, col, I) => { const m = new THREE.Mesh(new THREE.SphereGeometry(s, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(I) })); m.position.set(x, y, z); S.add(m); };
  if (tunnel) { const c = lin(th.lamps || 0xffb347).lerp(lin(0xffffff), 0.6); for (let i = -8; i <= 8; i++) for (const sx of [-6, 6]) lamp(sx, 9, i * 5, 0.9, c, 30); }
  else if (night) { const r = rngf(9); for (let i = 0; i < 14; i++) { const a = r() * 6.283, e = 0.25 + r() * 0.9, d = 30; lamp(Math.cos(a) * Math.cos(e) * d, Math.sin(e) * d, Math.sin(a) * Math.cos(e) * d, 0.8 + r() * 0.6, th.lamps || 0xffa64d, 40); } }
  const t = pmrem.fromScene(S, 0, 0.1, 100).texture;
  S.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  return t;
}
// garagem: estúdio escuro com uma grande caixa de luz em cima, filetes de luz nos lados e o âmbar no fundo
// (é isso que desenha as faixas de luz correndo pela pintura quando o carro gira)
export function studioEnv(pmrem) {
  const S = new THREE.Scene(); S.background = new THREE.Color(0x030303);
  const box = (w, h, x, y, z, ry, rx, col, I) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(I), side: THREE.DoubleSide })); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); S.add(m); };
  box(11, 5, 0, 7, 0, 0, Math.PI / 2, 0xffffff, 7);                  // caixa de luz em cima
  box(0.6, 6, -9, 3, 2, Math.PI / 2, 0, 0xffffff, 6); box(0.6, 6, 9, 3, -2, Math.PI / 2, 0, 0xdfe8ff, 5);   // filetes laterais
  box(10, 1, 0, 2.2, -12, 0, 0, 0xf5a524, 3.5);                         // âmbar no fundo
  box(4, 0.4, 0, 1.2, 11, 0, 0, 0xffffff, 3);                           // fileira baixa na frente
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: 0x0c0a08 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -1.2; S.add(floor);
  const t = pmrem.fromScene(S, 0.01, 0.1, 100).texture;
  S.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  return t;
}

// ---------------------------------------------------------------- pintura com verniz
// tinta metálica embaixo + camada de verniz lisa em cima (o reflexo nítido do céu, como em carro de verdade)
export function paintMat(m) {
  const p = new THREE.MeshPhysicalMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(p, m);
  p.defines = { STANDARD: '', PHYSICAL: '' };
  p.clearcoat = 1; p.clearcoatRoughness = 0.06; p.metalness = Math.max(p.metalness, 0.45); p.roughness = Math.min(Math.max(p.roughness, 0.3), 0.42);
  p.envMapIntensity = 1.5;   // o verniz espelha o céu com mais vontade (de cima, é o que mostra que o carro brilha)
  return p;
}

// ---------------------------------------------------------------- sombra de contato
// mancha escura e macia sob o carro (o ar embaixo do assoalho não recebe luz do céu): "assenta" o carro no chão
let BLOB = null;
export function blobTex() {
  if (BLOB) return BLOB;
  const W = 64, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), img = x.createImageData(W, H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = Math.abs((i + 0.5) / W - 0.5) * 2, v = Math.abs((j + 0.5) / H - 0.5) * 2;
    const dx = Math.max(0, u - 0.55) / 0.45, dy = Math.max(0, v - 0.72) / 0.28, d = Math.min(1, Math.hypot(dx, dy));
    const a = Math.pow(1 - sstep(0, 1, d), 1.6) * (0.75 + 0.25 * (1 - u * u));
    img.data.set([a * 255, a * 255, a * 255, 255], (j * W + i) * 4);
  }
  x.putImageData(img, 0, 0);
  BLOB = new THREE.CanvasTexture(c); BLOB.colorSpace = THREE.NoColorSpace;
  return BLOB;
}
export function contactShadow(w, l, opacity) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: blobTex(), transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 1;
  return m;
}
// brilho no chão (luz de freio à noite)
let GLOW = null;
export function glowQuad(col, w, l) {
  if (!GLOW) { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); GLOW = new THREE.CanvasTexture(c); }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), new THREE.MeshBasicMaterial({ color: col, map: GLOW, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 1;
  return m;
}

// ---------------------------------------------------------------- cenário: variação, poças e cantos escuros
// Um remendo nos materiais do cenário (uma leitura de textura a mais por pixel):
// - chão e asfalto: o tom varia devagar pelo mundo (some a repetição da textura); na chuva, poças lisas e escuras
//   que espelham o céu, os postes e os faróis;
// - prédios, muros, troncos: escurecem perto do chão (a luz do céu chega menos rente ao solo).
export function sceneryPatch(mat, { flat, wet, scale = 45, amt = 0.12 }) {
  if (mat.userData.gfx) return; mat.userData.gfx = true;
  const puddle = wet && flat && mat.roughness < 0.5;
  mat.onBeforeCompile = sh => {
    sh.uniforms.tGN = { value: noiseTex() };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 gw = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n gw = instanceMatrix * gw;\n#endif\n vWp = (modelMatrix * gw).xyz; }');
    let f = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; uniform sampler2D tGN;');
    if (flat) {
      f = f.replace('#include <map_fragment>', `#include <map_fragment>\n{ vec4 gn = texture2D(tGN, vWp.xz / ${scale.toFixed(1)}); diffuseColor.rgb *= 1.0 + ${amt.toFixed(3)} * (gn.r - 0.5) * 2.0 + ${(amt * 0.5).toFixed(3)} * (gn.b - 0.5); }`);
      // poça: a água enche os vãos da brita (superfície lisa, sem o relevo) e fica mais escura e brilhante
      if (puddle) f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nfloat pd = smoothstep(0.55, 0.66, texture2D(tGN, vWp.xz / 38.0 + 0.37).g); roughnessFactor = mix(roughnessFactor, 0.14, pd); diffuseColor.rgb *= 1.0 - 0.22 * pd;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, pd));');
    } else f = f.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= mix(0.6, 1.0, smoothstep(0.0, 2.6, vWp.y)) * (1.0 + 0.08 * (texture2D(tGN, vWp.xz / 30.0 + vWp.y / 60.0).r - 0.5));');
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => 'gfx' + (flat ? 1 : 0) + (puddle ? 1 : 0) + scale + amt;
  mat.needsUpdate = true;
}
// passa o remendo em tudo do cenário que já está na cena (carros entram depois e ficam de fora)
const BB = new THREE.Box3();
export function patchScenery(scene, wet) {
  scene.traverse(o => {
    if (!o.isMesh || !o.material) return;
    for (const m of [].concat(o.material)) {
      if (!m.isMeshStandardMaterial || m.transparent || m.roughness < 0.2 || m.userData.gfx) continue;   // água e vidro ficam de fora
      const flat = !o.isInstancedMesh && (o.userData.ground || (BB.setFromObject(o), BB.max.y - BB.min.y < 0.25));
      if (!flat && (!o.castShadow || m.metalness > 0.5)) continue;   // detalhes soltos (placas, luminárias) e metal ficam como estão
      sceneryPatch(m, { flat, wet, scale: o.userData.ground ? 70 : 45, amt: o.userData.ground ? 0.14 : 0.06 });
    }
  });
}
// "sombra de ambiente" no chão em volta das bases (prédios, casas): faixa escura que some para fora
export function aoSkirts(rects, w = 2.4, a = 0.34) {
  const P = [], C = [], I = [];
  for (const R of rects) {   // R: [cx, cz, largura, profundidade, rotação]
    const [cx, cz, W, D, rot = 0] = R, co = Math.cos(rot), si = Math.sin(rot);
    const pt = (x, z) => [cx + x * co + z * si, cz - x * si + z * co];
    const hw = W / 2, hd = D / 2, inner = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]], outer = [[-hw - w, -hd - w], [hw + w, -hd - w], [hw + w, hd + w], [-hw - w, hd + w]];
    for (let e = 0; e < 4; e++) {
      const k = P.length / 3, f = (e + 1) % 4;
      for (const [q, al] of [[inner[e], a], [inner[f], a], [outer[f], 0], [outer[e], 0]]) { const [x, z] = pt(q[0], q[1]); P.push(x, 0.045, z); C.push(0, 0, 0, al); }
      I.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 4)); g.setIndex(I);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.renderOrder = 1; return m;
}
// copa de árvore com volume: três bolotas juntas, mais escura embaixo (onde a própria copa faz sombra)
export function crownGeo(detail = 1) {
  const parts = [[0, 0, 0, 1.9], [0.9, -0.35, 0.5, 1.3], [-0.8, -0.2, -0.6, 1.35], [0.2, 0.75, -0.3, 1.15]];
  const geos = parts.map(([x, y, z, r]) => new THREE.IcosahedronGeometry(r, detail).translate(x, y, z));
  const P = [], N = [], C = [];
  for (const g of geos) {
    const gg = g.index ? g.toNonIndexed() : g, p = gg.attributes.position, n = gg.attributes.normal;
    for (let i = 0; i < p.count; i++) { P.push(p.getX(i), p.getY(i), p.getZ(i)); N.push(n.getX(i), n.getY(i), n.getZ(i)); const s = 0.55 + 0.45 * sstep(-1.9, 1.6, p.getY(i)); C.push(s, s, s); }
  }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); out.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  return out;
}

// ---------------------------------------------------------------- acabamento da imagem (uma passada só)
// junto com a conversão de cor final: contraste, saturação, tom do horário, vinheta leve e um pontilhado mínimo que
// tira as "faixas" do degradê do céu e da neblina
const GRADES = {
  dia: { sat: 1.08, con: 1.05, gain: [1.0, 1.0, 0.98], lift: [0, 0, 0], vig: 0.28 },
  tarde: { sat: 1.04, con: 1.05, gain: [1.02, 1.0, 0.96], lift: [0.006, 0.003, 0], vig: 0.32 },
  noite: { sat: 1.06, con: 1.08, gain: [0.98, 1.0, 1.04], lift: [0, 0.004, 0.012], vig: 0.38 },
  tunel: { sat: 0.96, con: 1.06, gain: [1.0, 1.0, 1.0], lift: [0, 0.002, 0.006], vig: 0.4 },
  chuva: { sat: 0.92, con: 1.04, gain: [0.97, 1.0, 1.03], lift: [0, 0.004, 0.01], vig: 0.34 },
  garagem: { sat: 1.04, con: 1.05, gain: [1, 1, 1], lift: [0, 0, 0], vig: 0.45 },
};
export function gradeKey(tname, th) { const t = tname.replace(/^c/, ''); return th.rain ? 'chuva' : GRADES[t] ? t : 'dia'; }
export function gradePass(key) {
  const p = new OutputPass(), G = GRADES[key] || GRADES.dia;
  Object.assign(p.uniforms, { uSat: { value: G.sat }, uCon: { value: G.con }, uGain: { value: new THREE.Vector3(...G.gain) }, uLift: { value: new THREE.Vector3(...G.lift) }, uVig: { value: G.vig } });
  const fs = p.material.fragmentShader, end = fs.lastIndexOf('}');
  p.material.fragmentShader = fs.slice(0, end).replace('varying vec2 vUv;', 'varying vec2 vUv; uniform float uSat, uCon, uVig; uniform vec3 uGain, uLift;') + `
    vec3 gc = gl_FragColor.rgb; float gl = dot(gc, vec3(0.2126, 0.7152, 0.0722));
    gc = mix(vec3(gl), gc, uSat); gc = (gc - 0.5) * uCon + 0.5; gc = gc * uGain + uLift;
    vec2 q = vUv - 0.5; gc *= 1.0 - uVig * dot(q, q) * 1.6;
    gc += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
    gl_FragColor.rgb = clamp(gc, 0.0, 1.0);
  }`;
  p.material.needsUpdate = true;
  return p;
}

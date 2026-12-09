// Gráficos "de graça": o que deixa o jogo bonito sem pesar no celular.
// Quase tudo aqui é calculado uma vez ao montar a pista (céu dos reflexos, texturas) ou custa só nos pixels de
// quem usa (pintura com verniz, poças). Nada de reflexo calculado a cada quadro nem de sombra extra.
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

// normal robusta: lataria amassada dobra triângulos e a normal interpolada pode chegar a zero → normalize(0) = NaN,
// que o bloom espalha em blocos pretos no celular. Nesse caso usa a normal da face (derivadas da posição).
{ const K = THREE.ShaderChunk, a = '\tvec3 normal = normalize( vNormal );';
  if (K.normal_fragment_begin.includes(a)) K.normal_fragment_begin = K.normal_fragment_begin.replace(a,
    '\tfloat nn2 = dot( vNormal, vNormal );\n\tvec3 normal = vNormal * inversesqrt( max( nn2, 1e-4 ) );\n' +
    '\tif ( ! ( nn2 >= 1e-3 ) ) {\n\t\tnormal = vec3( 0.0, 0.0, 1.0 );\n#ifdef STANDARD\n' +
    '\t\tvec3 fn = cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ); float f2 = dot( fn, fn ); if ( f2 > 0.0 && f2 < 1e30 ) normal = fn * inversesqrt( f2 );\n#endif\n\t}'); }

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
    let n = (r() + r() - 1) * 9 * k + m; const q = r();
    if (q < 0.012 * k) n += 8 + r() * 8; else if (q < 0.07) n -= 10 + r() * 10;   // brita fina: poucos grãos um pouco mais claros, vãos escuros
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

// acabamentos da pintura (garagem): metal, rugosidade, verniz e perolado (iridescência)
export const FINISH = { met: ['Metálica', 0.32, 0.3, 1, 0], sol: ['Sólida', 0.02, 0.36, 1, 0], per: ['Perolada', 0.12, 0.28, 1, 0.9], fos: ['Fosca', 0.05, 0.72, 0, 0] };
export function finish(m, f) {
  const F = FINISH[f]; if (!F) return m;
  if (m.userData.mask && m.userData.prm) m.userData.prm.value.set(F[2], F[1]); else { m.metalness = F[1]; m.roughness = F[2]; }
  if (m.isMeshPhysicalMaterial) { m.clearcoat = F[3]; m.iridescence = F[4]; m.iridescenceIOR = 1.35; m.iridescenceThicknessRange = [180, 520]; }
  m.needsUpdate = true; return m;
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

// ---------------------------------------------------------------- cenário: variação, poças, cantos escuros e postes
// Um remendo nos materiais do cenário:
// - chão e asfalto: o tom varia devagar pelo mundo (some a repetição da textura); na chuva, poças lisas e escuras
//   que espelham o céu, os postes e os faróis; à noite, a luz de todos os postes (ver LampSystem);
// - prédios, muros, troncos: escurecem perto do chão (a luz do céu chega menos rente ao solo).
export function sceneryPatch(mat, { flat, wet, scale = 45, amt = 0.12, full = true, lamps = null, hl = null, cut = null }) {
  if (mat.userData.gfx) return; mat.userData.gfx = true; if (!mat.userData.cut) cut = null;
  const puddle = full && wet && flat && mat.roughness < 0.5, lit = flat && lamps, beam = flat && hl, kg = lit || beam ? albedoGain(mat) : 1;
  mat.onBeforeCompile = sh => {
    sh.uniforms.tGN = { value: noiseTex() };
    if (lit) { Object.assign(sh.uniforms, lamps.U); sh.defines = { ...sh.defines, GFX_LAMPS: '', GFX_K: lamps.K }; }
    if (beam) Object.assign(sh.uniforms, hl);
    if (cut) Object.assign(sh.uniforms, cut);
    if (lit || beam) sh.defines = { ...sh.defines, GFX_KG: kg.toFixed(3) };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 gw = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n gw = instanceMatrix * gw;\n#endif\n vWp = (modelMatrix * gw).xyz; }');
    let f = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; uniform sampler2D tGN;\n' + (lit ? LAMP_PARS : '') + (beam ? HL_PARS : '') + (cut ? CUT_PARS : ''));
    if (cut) f = f.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + CUT_FRAG);
    if (flat && full) {
      f = f.replace('#include <map_fragment>', `#include <map_fragment>\n{ vec4 gn = texture2D(tGN, vWp.xz / ${scale.toFixed(1)}); diffuseColor.rgb *= 1.0 + ${amt.toFixed(3)} * (gn.r - 0.5) * 2.0 + ${(amt * 0.5).toFixed(3)} * (gn.b - 0.5); }`);
      // poça: a água enche os vãos da brita (superfície lisa, sem o relevo) e fica mais escura e brilhante
      if (puddle) f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nfloat pd = smoothstep(0.55, 0.66, texture2D(tGN, vWp.xz / 38.0 + 0.37).g); roughnessFactor = mix(roughnessFactor, 0.14, pd); diffuseColor.rgb *= 1.0 - 0.22 * pd;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, pd));');
    } else if (!flat) f = f.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= mix(0.6, 1.0, smoothstep(0.0, 2.6, vWp.y)) * (1.0 + 0.08 * (texture2D(tGN, vWp.xz / 30.0 + vWp.y / 60.0).r - 0.5));');
    if (lit || beam) f = f.replace('#include <lights_fragment_begin>', spotKG())
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + (lit ? LAMP_FRAG : '') + (beam ? HL_FRAG : ''));
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => 'gfx' + (cut ? 'C' : '') + (flat ? 1 : 0) + (puddle ? 1 : 0) + (full ? 1 : 0) + (lit ? 'L' + lamps.K : '') + (beam ? 'H' : '') + kg.toFixed(2) + scale + amt;
  mat.needsUpdate = true;
}
// O asfalto do jogo à noite é bem mais escuro que o de verdade (deixa a noite escura sem apagar o resto). Para a luz
// das lâmpadas (postes, faróis) o chão responde como asfalto real: ganho = refletância de asfalto ÷ a do material.
function albedoGain(m) {
  let l = 0.2126 * m.color.r + 0.7152 * m.color.g + 0.0722 * m.color.b;
  const img = m.map && m.map.image;
  if (m.userData.albedo) l *= m.userData.albedo;   // (textura com faixas e brita: vale a do asfalto)
  else if (img && img.width) try {
    const c = document.createElement('canvas'); c.width = c.height = 8; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 8, 8);
    const d = x.getImageData(0, 0, 8, 8).data, lin = v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; let a = 0;
    for (let i = 0; i < d.length; i += 4) a += 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]);
    l *= a / 64;
  } catch (e) {}
  return Math.min(3.5, Math.max(1, 0.07 / Math.max(l, 1e-3)));
}
// as luzes de cone (postes, faróis) com o ganho do chão só na parte difusa (o brilho do molhado continua o real)
let LFB = null;
function spotKG() {
  if (LFB) return LFB;
  const c = THREE.ShaderChunk.lights_fragment_begin, a = c.indexOf('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )'), e = c.indexOf('#endif', c.indexOf('#pragma unroll_loop_end', a)) + 6;
  return (LFB = a < 0 ? c : c.slice(0, a) + '{ vec3 gDC = material.diffuseColor; material.diffuseColor *= GFX_KG;\n' + c.slice(a, e) + '\nmaterial.diffuseColor = gDC; }\n' + c.slice(e));
}
// passa o remendo em tudo do cenário que já está na cena (carros entram depois e ficam de fora)
const BB = new THREE.Box3();
export function patchScenery(scene, wet, { full = true, lamps = null, hl = null, cut = null, deckLamps = null } = {}) {
  scene.traverse(o => {
    if (!o.isMesh || !o.material) return;
    for (const m of [].concat(o.material)) {
      if (!m.isMeshStandardMaterial || m.transparent || m.roughness < 0.2 || m.userData.gfx) continue;   // água e vidro ficam de fora
      const flat = !o.isInstancedMesh && (o.userData.ground || (BB.setFromObject(o), BB.max.y - BB.min.y < 0.25));
      // pista de viaduto/ponte: luz dos postes de lá de cima (outro mapa de luz); viaduto e prédio alto: recorte em todos os níveis
      const lp = o.userData.deck ? deckLamps : lamps, cu = m.userData.cut ? cut : null;
      if (!cu && !flat && (!full || !o.castShadow || m.metalness > 0.5)) continue;   // detalhes soltos (placas, luminárias) e metal ficam como estão
      if (!cu && flat && !full && !lp && !hl) continue;
      sceneryPatch(m, { flat, wet, full, lamps: lp, hl, cut: cu, scale: o.userData.ground ? 70 : 45, amt: o.userData.ground ? 0.14 : 0.06 });
    }
  });
}

// ---------------------------------------------------------------- postes de luz
// Cada poste é uma luz de verdade apontada para baixo (cone largo, cai com o quadrado da distância, como uma lâmpada).
// Não dá para ter centenas de luzes ligadas ao mesmo tempo, então:
// - os K postes mais perto da câmera viram luzes reais do motor: iluminam e dão brilho no carro, na fumaça e no chão,
//   e os mais próximos fazem sombra (o carro passando embaixo);
// - a luz de TODOS os postes no chão fica gravada num mapa de luz calculado uma vez, com exatamente a mesma conta
//   da luz real; no chão, a parte dos postes que estão "reais" no momento é descontada do mapa (sem somar duas vezes
//   e sem emenda quando um poste troca de um jeito para o outro).
const LAMP_PARS = `
uniform sampler2D tLm; uniform vec4 uLm; uniform float uLmK, uLdk; uniform vec3 uLampCol; uniform vec4 uLs;
#if GFX_K > 0
uniform vec4 uLp[GFX_K]; uniform vec3 uLd[GFX_K];
#endif
`;
// Facho do farol e luz da lanterna no chão. Um farol baixo bate no asfalto quase de raspão: pela conta física quase
// nada chega ao chão visto de cima (e o asfalto à noite é escuro). Então no chão a luz de cada farol tem a forma de um
// facho de verdade (abre em leque, mais longo do lado direito, apaga suave no fim) e ilumina a cor do chão (marcas de
// pneu e poças continuam por baixo dela); os carros e muros recebem a luz real (SpotLight) do mesmo farol.
// uHp: x, início do facho, z, alcance; uHd: direção x, abertura, direção z, meia largura na saída; uHc: cor × força
export const HL_N = 6;
// Recorte: o que está acima do carro e entre ele e a câmera (viaduto, prédio alto) some em pontilhado num círculo
// em volta do carro, para ele nunca ficar escondido. uCut[i] = (x, altura do carro, z, raio); raio 0 = desligado.
const CUT_PARS = `uniform vec4 uCut[2];
float gfxBayer(vec2 p) { ivec2 q = ivec2(mod(p, 4.0)); const float B[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.); return (B[q.x + q.y * 4] + 0.5) / 16.0; }`;
const CUT_FRAG = `
for (int i = 0; i < 2; i++) { vec4 C = uCut[i]; if (C.w > 0.0 && vWp.y > C.y + 0.9) {
  vec3 d = normalize(cameraPosition - C.xyz); vec2 p = vWp.xz - d.xz * (vWp.y - C.y) / max(d.y, 0.2);
  float a = (1.0 - smoothstep(C.w * 0.5, C.w, length(p - C.xz))) * smoothstep(C.y + 0.9, C.y + 2.4, vWp.y) * 0.9;
  if (gfxBayer(gl_FragCoord.xy) < a) discard; } }
`;
export function cutUniforms() { return { uCut: { value: [new THREE.Vector4(), new THREE.Vector4()] } }; }
const HL_PARS = `uniform vec4 uHp[${HL_N}]; uniform vec4 uHd[${HL_N}]; uniform vec4 uHc[${HL_N}];`;
const HL_FRAG = `
{ vec3 hs = vec3(0.0);
  for (int i = 0; i < ${HL_N}; i++) { vec4 C = uHc[i]; if (C.r + C.g + C.b > 0.0) {
    vec4 P = uHp[i], D = uHd[i]; vec2 r = vWp.xz - P.xz; float f = dot(r, D.xz), s = dot(r, vec2(-D.z, D.x));
    float R = P.w * (s > 0.0 ? 1.15 : 1.0), hw = D.w + max(f, 0.0) * D.y;
    hs += C.rgb * (1.0 - smoothstep(1.2, 2.6, abs(vWp.y - C.w))) * (1.0 - smoothstep(0.4, 1.0, abs(s) / hw)) * smoothstep(0.0, P.y, f) * (1.0 - smoothstep(0.3 * R, R, f));
  } }
  reflectedLight.directDiffuse += hs * GFX_KG * BRDF_Lambert(material.diffuseColor); }
`;
export function beamUniforms() {
  return { uHp: { value: Array.from({ length: HL_N }, () => new THREE.Vector4()) }, uHd: { value: Array.from({ length: HL_N }, () => new THREE.Vector4(1, 0, 0, 1)) }, uHc: { value: Array.from({ length: HL_N }, () => new THREE.Vector4()) } };
}
const LAMP_FRAG = `
{ float lb = texture2D(tLm, (vWp.xz - uLm.xy) * uLm.zw).r; lb = lb * lb * uLmK;
#if GFX_K > 0
  for (int i = 0; i < GFX_K; i++) { if (uLp[i].w > 0.5) {
    vec3 Lv = uLp[i].xyz - vWp; float d = length(Lv); vec3 l = Lv / d;
    float at = 1.0 / max(pow(d, uLdk), 0.01) * pow2(saturate(1.0 - pow4(d / uLs.z)));
    lb -= uLs.w * max(l.y, 0.0) * smoothstep(uLs.x, uLs.y, dot(l, uLd[i])) * at;
  } }
#endif
  reflectedLight.directDiffuse += max(lb, 0.0) * GFX_KG * uLampCol * BRDF_Lambert(material.diffuseColor); }
`;
export class LampSystem {
  // def: { list: [[hx, hy, hz, tx, tz, , by], ...] (lâmpada e o ponto do chão para onde aponta; hy acima do chão do poste,
  //        que fica na altura by), period: 0 | período em x,
  //        color, angle, pen, cut (alcance), E0 (luz no chão logo abaixo), decay (queda com a distância; < 2 imita a
  //        luminária de rua, que joga mais luz para os lados e deixa a poça mais uniforme) }
  constructor(scene, def, { K = 0, KS = 0, map = 512 } = {}) {
    this.def = def; this.K = K; this.KS = KS; this.list = def.list; this.period = def.period || 0;
    const h0 = def.list.reduce((a, l) => a + l[1], 0) / def.list.length;
    const dk = def.decay ?? 2, I = this.I = def.E0 * h0 ** dk, cut = def.cut, coneCos = Math.cos(def.angle), penCos = Math.cos(def.angle * (1 - def.pen));
    const col = new THREE.Color(def.color);
    // mapa de luz de todos os postes (raiz quadrada guardada em 8 bits: degradê suave mesmo no escuro)
    let x0, z0, sx, sz, ts;
    if (this.period) { ts = 0.5; x0 = 0; sx = this.period; const zs = def.list.map(l => l[4]); z0 = Math.min(...zs) - cut; sz = Math.max(...zs) + cut - z0; }
    else {
      const xs = def.list.map(l => l[3]), zs = def.list.map(l => l[4]);
      x0 = Math.min(...xs) - cut; z0 = Math.min(...zs) - cut; sx = Math.max(...xs) + cut - x0; sz = Math.max(...zs) + cut - z0;
      ts = Math.max(0.75, Math.max(sx, sz) / 2048);
    }
    const W = Math.max(2, Math.ceil(sx / ts)), H = Math.max(2, Math.ceil(sz / ts)), E = new Float32Array(W * H);
    const lamps = this.period ? [-1, 0, 1, 2].flatMap(k => def.list.map(l => [l[0] + k * this.period, l[1], l[2], l[3] + k * this.period, l[4]])) : def.list;
    // luz de um poste no mapa (fn recebe o índice do pixel e a luz; janela i0..j1 devolvida para quem refaz um pedaço)
    const splat = this.splat = ([hx, hy, hz, tx, tz], fn) => {
      let dx = hx - tx, dy = hy, dz = hz - tz; const dl = Math.hypot(dx, dy, dz); dx /= dl; dy /= dl; dz /= dl;
      const i0 = Math.max(0, Math.floor((hx - cut - x0) / ts)), i1 = Math.min(W - 1, Math.ceil((hx + cut - x0) / ts));
      const j0 = Math.max(0, Math.floor((hz - cut - z0) / ts)), j1 = Math.min(H - 1, Math.ceil((hz + cut - z0) / ts));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const px = x0 + (i + 0.5) * ts, pz = z0 + (j + 0.5) * ts, lx = hx - px, ly = hy, lz = hz - pz, d = Math.hypot(lx, ly, lz);
        if (d >= cut) continue;
        const sp = sstep(coneCos, penCos, (lx * dx + ly * dy + lz * dz) / d); if (sp <= 0) continue;
        const q = 1 - (d / cut) ** 4;
        fn(j * W + i, I * (ly / d) * sp * q * q / Math.max(d ** dk, 0.01));
      }
    };
    for (const l of lamps) splat(l, (k, e) => { E[k] += e; });
    let mx = 1e-6; for (const v of E) mx = Math.max(mx, v);
    const D = this.D = new Uint8Array(W * H); for (let k = 0; k < E.length; k++) D[k] = Math.round(Math.sqrt(E[k] / mx) * 255);
    this.mx = mx;
    const tex = this.tex = new THREE.DataTexture(D, W, H, THREE.RedFormat, THREE.UnsignedByteType);
    tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.wrapS = this.period ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true;
    this.U = {
      tLm: { value: tex }, uLm: { value: new THREE.Vector4(x0, z0, 1 / (W * ts), 1 / (H * ts)) }, uLmK: { value: mx }, uLampCol: { value: col },
      uLs: { value: new THREE.Vector4(coneCos, penCos, cut, I) }, uLdk: { value: dk },
    };
    if (K) { this.U.uLp = { value: Array.from({ length: K }, () => new THREE.Vector4()) }; this.U.uLd = { value: Array.from({ length: K }, () => new THREE.Vector3(0, 1, 0)) }; }
    // as luzes reais (número fixo: trocar a quantidade obrigaria a recompilar os materiais)
    this.lights = []; this.slot = new Array(K).fill(null);
    for (let k = 0; k < K; k++) {
      const L = new THREE.SpotLight(col, 0, cut, def.angle, def.pen, dk);
      if (k < KS) { L.castShadow = true; L.shadow.mapSize.set(map, map); L.shadow.bias = -0.0006; L.shadow.normalBias = 0.04; L.shadow.camera.near = 0.5; L.shadow.camera.far = cut; L.shadow.autoUpdate = false; L.shadow.radius = 2; }
      scene.add(L, L.target); this.lights.push(L);
    }
    this.t = 0;
  }
  // escolhe os postes mais perto do centro da tela; sombra só é refeita quando um carro passa perto
  update(dt, cx, cz, cars) {
    if (!this.K) return;
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 0.12;
      let cand = this.list;
      if (this.period) { const P = this.period, k0 = Math.floor(cx / P) - 2; cand = []; for (let k = k0; k <= k0 + 4; k++) for (const l of this.list) cand.push([l[0] + k * P, l[1], l[2], l[3] + k * P, l[4], 'p' + k + ':' + l[2]]); }
      const best = cand.map((l, i) => [l, (l[3] - cx) ** 2 + (l[4] - cz) ** 2, l[5] || i]).sort((a, b) => a[1] - b[1]).slice(0, this.K);
      // mantém no mesmo "encaixe" o poste que continua na lista (evita refazer sombra à toa)
      const keep = new Set(best.map(b => b[2])), free = [];
      for (let k = 0; k < this.K; k++) if (!this.slot[k] || !keep.has(this.slot[k][2])) { this.slot[k] = null; free.push(k); }
      const used = new Set(this.slot.filter(Boolean).map(s => s[2]));
      for (const b of best) if (!used.has(b[2])) { const k = free.shift(); if (k === undefined) break; this.slot[k] = b; this.assign(k, b[0]); }
      for (const k of free) if (!this.slot[k]) { this.lights[k].intensity = 0; this.U.uLp.value[k].w = 0; }   // (sobrou: poste derrubado)
      // sombras: os mais próximos (encaixes de sombra trocam de poste se outro ficou mais perto)
      if (this.KS) {
        const order = this.slot.map((s, k) => [k, s ? s[1] : 1e12]).sort((a, b) => a[1] - b[1]).slice(0, this.KS).map(a => a[0]);
        for (let k = 0; k < this.KS; k++) if (this.slot[k] && !order.includes(k)) { const kk = order.find(o => o >= this.KS); if (kk !== undefined) { const t = this.slot[k]; this.slot[k] = this.slot[kk]; this.slot[kk] = t; this.assign(k, this.slot[k][0]); this.assign(kk, this.slot[kk][0]); order.splice(order.indexOf(kk), 1, k); } }
      }
    }
    for (let k = 0; k < this.KS; k++) {
      const L = this.lights[k], s = this.slot[k]; if (!s) continue;
      if (cars.some(c => (c.x - s[0][3]) ** 2 + (c.y - s[0][4]) ** 2 < (this.def.cut * 0.8) ** 2)) L.shadow.needsUpdate = true;
    }
  }
  assign(k, l) {
    const L = this.lights[k], [hx, hy, hz, tx, tz] = l, by = l[6] || 0;   // (l[6]: altura do chão do poste, na serra)
    L.position.set(hx, hy + by, hz); L.target.position.set(tx, by, tz); L.target.updateMatrixWorld(); L.updateMatrixWorld();
    L.intensity = this.I; if (L.castShadow) L.shadow.needsUpdate = true;
    this.U.uLp.value[k].set(hx, hy + by, hz, 1); this.U.uLd.value[k].set(hx - tx, hy, hz - tz).normalize();
  }
  // poste derrubado: apaga (sai do mapa de luz e das luzes de verdade)
  kill(l) {
    if (this.period || !this.list.includes(l)) return;
    this.list = this.list.filter(x => x !== l); this.t = 0;
    const D = this.D, mx = this.mx; this.splat(l, (k, e) => { const v = (D[k] / 255) ** 2 * mx - e; D[k] = v > 0 ? Math.round(Math.sqrt(v / mx) * 255) : 0; });
    this.tex.needsUpdate = true;
  }
  setShadows(on) { for (let k = 0; k < this.KS; k++) this.lights[k].castShadow = on; }
  dispose() { this.tex.dispose(); for (const L of this.lights) { if (L.shadow.map) L.shadow.map.dispose(); L.removeFromParent(); L.target.removeFromParent(); } }
}

// ---------------------------------------------------------------- faróis
// Cada carro com o seu tipo de farol: cor (temperatura), força, abertura do facho e alcance.
// I/angle/pen/dist: a luz real (carros, muros); G/R/sp/near: o facho no chão (força, alcance, abertura, onde começa)
export const HEADLIGHTS = {
  led: { col: 0xf3f6ff, I: 60, angle: 0.5, pen: 0.45, dist: 60, G: 1.4, R: 30, sp: 0.42, near: 2.4 },
  xenon: { col: 0xe1eaff, I: 70, angle: 0.48, pen: 0.35, dist: 65, G: 1.7, R: 34, sp: 0.38, near: 2.2 },
  halogen: { col: 0xffd9a8, I: 40, angle: 0.56, pen: 0.6, dist: 45, G: 1.0, R: 24, sp: 0.5, near: 3 },
};
// máscara do facho baixo (só onde o farol faz sombra, no Ultra): corte reto em cima, degrau subindo para o lado da
// calçada, miolo forte logo abaixo do corte e o chão perto do carro mais fraco
let BEAM = null;
export function beamTex() {
  if (BEAM) return BEAM;
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d'), img = x.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = (i + 0.5) / N * 2 - 1, v = 1 - (j + 0.5) / N * 2;          // v: +1 em cima
    const cutY = 0.12 + (u > 0.08 ? Math.min(0.22, (u - 0.08) * 0.9) : 0);  // degrau de 15° para a direita
    const top = sstep(cutY + 0.03, cutY - 0.03, v), hot = Math.exp(-((u * 1.4) ** 2) - ((v - cutY + 0.18) * 2.6) ** 2);
    const near = 0.35 + 0.65 * sstep(-1, cutY - 0.1, v), side = sstep(1, 0.55, Math.abs(u));
    const a = Math.min(1, top * side * (0.25 * near + 0.95 * hot)) * 255;
    img.data.set([a, a, a, 255], (j * N + i) * 4);
  }
  x.putImageData(img, 0, 0);
  BEAM = new THREE.CanvasTexture(c); BEAM.colorSpace = THREE.SRGBColorSpace;
  return BEAM;
}

// ---------------------------------------------------------------- marcas de pneu
// escurecem o que já está no chão (multiplicando): sob a luz do farol, do poste ou do freio a marca continua
// iluminada, só mais escura, em vez de ficar uma tinta preta por cima da luz
export function skidMaterial(prof) {
  return new THREE.ShaderMaterial({
    uniforms: { prof: { value: prof }, fogColor: { value: new THREE.Color() }, fogNear: { value: 1 }, fogFar: { value: 1000 } },
    vertexShader: 'attribute vec4 aCol; varying float vA; varying vec2 vUv; varying float vFd; void main(){ vA = aCol.a; vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vFd = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform sampler2D prof; uniform float fogNear, fogFar; varying float vA; varying vec2 vUv; varying float vFd; void main(){ float a = vA * texture2D(prof, vUv).r * (1.0 - smoothstep(fogNear, fogFar, vFd)); gl_FragColor = vec4(vec3(1.0 - 0.9 * a), 1.0); }',
    fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
  });
}

// ---------------------------------------------------------------- níveis de qualidade
// r: ordem; pr: densidade de pixels máxima; aa: antisserrilhado do próprio canvas; shadow: mapa de sombra do sol;
// post: pós-processamento (amostras MSAA e níveis do brilho); full: remendo completo do cenário; tex: resolução do asfalto;
// K/KS: postes como luz real / com sombra; hlSh: farol do jogador com sombra e facho recortado; tail: luz da lanterna no chão
export const QUALITY = {
  minimo: { r: 0, pr: 0.75, aa: false, shadow: 0, post: null, paint: false, full: false, normal: false, tex: 1, K: 0, KS: 0, hlSh: false, rain: 500, skids: 1500, smoke: 'minimo', flames: 0, crown: 0 },
  baixo: { r: 1, pr: 1, aa: false, shadow: 0, post: null, paint: false, full: false, normal: false, tex: 1, K: 0, KS: 0, hlSh: false, rain: 1000, skids: 3000, smoke: 'baixo', flames: 0, crown: 0 },
  medio: { r: 2, pr: 1.5, aa: true, shadow: 1024, post: null, paint: true, full: true, normal: true, tex: 1, K: 4, KS: 0, hlSh: false, rain: 2000, skids: 9000, smoke: 'medio', flames: 36, crown: 1 },
  alto: { r: 3, pr: 2, aa: true, shadow: 2048, post: { samples: 4, mips: 5 }, paint: true, full: true, normal: true, tex: 2, K: 6, KS: 2, hlSh: false, rain: 3200, skids: 9000, smoke: 'alto', flames: 64, crown: 1 },
  ultra: { r: 4, pr: 3, aa: true, shadow: 4096, post: { samples: 8, mips: 6 }, paint: true, full: true, normal: true, tex: 4, K: 10, KS: 4, hlSh: true, rain: 5200, skids: 16000, smoke: 'ultra', flames: 96, crown: 1 },
};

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
// ---------------------------------------------------------------- pós-processamento (Alta e Ultra)
// 1) a cena com antisserrilhado MSAA numa imagem HDR; 2) o brilho: a imagem é reduzida à metade várias vezes (só o que
// passa do limite) e ampliada de volta somando os níveis (filtro "dual", poucas leituras por pixel, tudo em resolução
// baixa); 3) uma passada final na tela: soma o brilho, aplica a exposição, o tom de filme (ACES), a cor do horário,
// a vinheta e um pontilhado mínimo contra faixas no degradê. Três ou quatro passadas pequenas + uma cheia.
const PVS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const DOWN = `uniform sampler2D t; uniform vec2 tx; uniform float thr; varying vec2 vUv;
vec3 pre(vec3 c){ if (any(isnan(c)) || any(isinf(c))) return vec3(0.0); c = min(c, vec3(64.0)); if (thr < 0.0) return c; float l = max(c.r, max(c.g, c.b)); return c * (max(l - thr, 0.0) / max(l, 1e-4)); }
void main(){ vec3 s = pre(texture2D(t, vUv).rgb) * 4.0 + pre(texture2D(t, vUv + tx * vec2(-1.0, -1.0)).rgb) + pre(texture2D(t, vUv + tx * vec2(1.0, -1.0)).rgb)
  + pre(texture2D(t, vUv + tx * vec2(-1.0, 1.0)).rgb) + pre(texture2D(t, vUv + tx * vec2(1.0, 1.0)).rgb); gl_FragColor = vec4(s / 8.0, 1.0); }`;
const UP = `uniform sampler2D t, tUp; uniform vec2 tx; varying vec2 vUv;
void main(){ vec3 s = texture2D(tUp, vUv + tx * vec2(-2.0, 0.0)).rgb + texture2D(tUp, vUv + tx * vec2(2.0, 0.0)).rgb + texture2D(tUp, vUv + tx * vec2(0.0, -2.0)).rgb + texture2D(tUp, vUv + tx * vec2(0.0, 2.0)).rgb
  + (texture2D(tUp, vUv + tx * vec2(-1.0, -1.0)).rgb + texture2D(tUp, vUv + tx * vec2(1.0, -1.0)).rgb + texture2D(tUp, vUv + tx * vec2(-1.0, 1.0)).rgb + texture2D(tUp, vUv + tx * vec2(1.0, 1.0)).rgb) * 2.0;
  gl_FragColor = vec4(texture2D(t, vUv).rgb + s / 12.0, 1.0); }`;
const FINAL = `uniform sampler2D tScene, tBloom; uniform float uBloom, uExp, uSat, uCon, uVig; uniform vec3 uGain, uLift; varying vec2 vUv;
vec3 gfxRRT(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 gfxACES(vec3 c){ const mat3 I = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 O = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  c *= uExp / 0.6; c = I * c; c = gfxRRT(c); c = O * c; return clamp(c, 0.0, 1.0); }
vec3 gfxSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main(){
  vec3 c = texture2D(tScene, vUv).rgb;
  if (any(isnan(c)) || any(isinf(c))) {   // pixel inválido: usa os vizinhos (nunca vira ponto/bloco preto)
    vec2 e = vec2(dFdx(vUv.x), dFdy(vUv.y)); c = vec3(0.0); float k = 0.0;
    for (int i = 0; i < 4; i++) { vec3 s = texture2D(tScene, vUv + e * vec2(i == 0 ? 1.0 : i == 1 ? -1.0 : 0.0, i == 2 ? 1.0 : i == 3 ? -1.0 : 0.0)).rgb; if (!(any(isnan(s)) || any(isinf(s)))) { c += min(s, vec3(64.0)); k += 1.0; } }
    c /= max(k, 1.0); }
  vec3 b = texture2D(tBloom, vUv).rgb; if (any(isnan(b)) || any(isinf(b))) b = vec3(0.0);
  c += b * uBloom;
  c = gfxSRGB(gfxACES(c));
  float gl = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(vec3(gl), c, uSat); c = (c - 0.5) * uCon + 0.5; c = c * uGain + uLift;
  vec2 q = vUv - 0.5; c *= 1.0 - uVig * dot(q, q) * 1.6;
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0); }`;
export class Post {
  constructor(renderer, { samples = 4, mips = 5 } = {}) {
    this.r = renderer; const ms = Math.min(samples, renderer.capabilities.maxSamples || 4);
    const rt = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: ms });
    this.down = Array.from({ length: mips }, rt); this.up = Array.from({ length: mips }, rt);
    const mat = (fs, u) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: PVS, fragmentShader: fs, depthTest: false, depthWrite: false, toneMapped: false });
    this.mDown = mat(DOWN, { t: { value: null }, tx: { value: new THREE.Vector2() }, thr: { value: 1 } });
    this.mUp = mat(UP, { t: { value: null }, tUp: { value: null }, tx: { value: new THREE.Vector2() } });
    this.mFinal = mat(FINAL, { tScene: { value: null }, tBloom: { value: null }, uBloom: { value: 0.3 }, uExp: { value: 1 }, uSat: { value: 1 }, uCon: { value: 1 }, uVig: { value: 0.3 }, uGain: { value: new THREE.Vector3(1, 1, 1) }, uLift: { value: new THREE.Vector3() } });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false;
    this.qs = new THREE.Scene(); this.qs.add(this.quad); this.qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.bloom = 0.3; this.thr = 5;
  }
  setSize(w, h) {
    this.rt.setSize(w, h);
    for (let i = 0; i < this.down.length; i++) { w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); this.down[i].setSize(w, h); this.up[i].setSize(w, h); }
  }
  setSamples(n) { n = Math.min(n, this.r.capabilities.maxSamples || 4); if (this.rt.samples !== n) { this.rt.samples = n; this.rt.dispose(); } }
  setGrade(key, bloom, thr) {
    const G = GRADES[key] || GRADES.dia, U = this.mFinal.uniforms;
    U.uSat.value = G.sat; U.uCon.value = G.con; U.uVig.value = G.vig; U.uGain.value.set(...G.gain); U.uLift.value.set(...G.lift);
    this.bloom = bloom; this.thr = thr;
  }
  pass(m, target) { this.quad.material = m; this.r.setRenderTarget(target); this.r.render(this.qs, this.qc); }
  render(scene, camera, bloom = true) {
    const r = this.r, D = this.down, Up = this.up, n = D.length, F = this.mFinal.uniforms;
    r.setRenderTarget(this.rt); r.render(scene, camera);
    if (!bloom || this.bloom <= 0) { F.tScene.value = F.tBloom.value = this.rt.texture; F.uBloom.value = 0; F.uExp.value = r.toneMappingExposure; this.pass(this.mFinal, null); return; }
    let src = this.rt;
    for (let i = 0; i < n; i++) {
      const u = this.mDown.uniforms; u.t.value = src.texture; u.tx.value.set(1 / src.width, 1 / src.height); u.thr.value = i ? -1 : this.thr;
      this.pass(this.mDown, D[i]); src = D[i];
    }
    let up = D[n - 1];
    for (let i = n - 2; i >= 0; i--) { const u = this.mUp.uniforms; u.t.value = D[i].texture; u.tUp.value = up.texture; u.tx.value.set(0.5 / up.width, 0.5 / up.height); this.pass(this.mUp, Up[i]); up = Up[i]; }
    F.tScene.value = this.rt.texture; F.tBloom.value = up.texture; F.uBloom.value = this.bloom / n; F.uExp.value = r.toneMappingExposure;
    this.pass(this.mFinal, null);
  }
  dispose() { this.rt.dispose(); for (const t of [...this.down, ...this.up]) t.dispose(); for (const m of [this.mDown, this.mUp, this.mFinal]) m.dispose(); }
}

// ---------------------------------------------------------------- menos desenhos por quadro
// Peças rígidas (que se movem juntas) com o mesmo material viram um desenho só: o visual não muda. As espelhadas
// (escala negativa) têm os triângulos virados para a frente continuar sendo a frente.
const _inv = new THREE.Matrix4(), _rel = new THREE.Matrix4(), _p = new THREE.Vector3();
function rigidMeshes(group, stop) {
  const out = [];
  (function walk(o) { for (const c of o.children) { if (stop && stop.has(c)) continue; if (c.isMesh && !c.isInstancedMesh && !c.isSkinnedMesh) out.push(c); walk(c); } })(group);
  return out;
}
const simple = m => !Array.isArray(m.material) && m.geometry.attributes.position && !(m.geometry.groups.length > 1) && !Object.keys(m.geometry.morphAttributes).length;
export function mergeRigid(group, stop) {
  group.updateMatrixWorld(true); _inv.copy(group.matrixWorld).invert();
  const byKey = new Map();
  for (const m of rigidMeshes(group, stop)) {
    if (!simple(m) || !m.visible) continue;
    const g = m.geometry, M = new THREE.Matrix4().multiplyMatrices(_inv, m.matrixWorld), flip = M.determinant() < 0;
    if (flip && g.attributes.tangent) continue;
    const names = Object.keys(g.attributes).sort(), key = m.material.uuid + '|' + names.map(k => k + g.attributes[k].itemSize).join() + '|' + m.castShadow + m.receiveShadow + m.renderOrder;
    let e = byKey.get(key); if (!e) byKey.set(key, e = { names, parts: [], src: m }); e.parts.push([m, M, flip]);
  }
  let n = 0;
  for (const e of byKey.values()) {
    if (e.parts.length < 2) continue;
    let nv = 0, ni = 0; for (const [m] of e.parts) { const g = m.geometry; nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
    const A = e.names.map(k => new Float32Array(nv * e.src.geometry.attributes[k].itemSize)), I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let vo = 0, io = 0;
    for (const [m, M, flip] of e.parts) {
      const g = m.geometry.clone(), c = g.attributes.position.count;
      for (const k of e.names) { const a = g.attributes[k], s = a.itemSize, f = new Float32Array(c * s); for (let i = 0; i < c; i++) for (let j = 0; j < s; j++) f[i * s + j] = a.getComponent(i, j); g.setAttribute(k, new THREE.BufferAttribute(f, s)); }
      g.applyMatrix4(M);
      e.names.forEach((k, q) => A[q].set(g.attributes[k].array, vo * g.attributes[k].itemSize));
      const ix = m.geometry.index, cnt = ix ? ix.count : c;
      for (let t = 0; t < cnt; t += 3) { const a = ix ? ix.getX(t) : t, b = ix ? ix.getX(t + 1) : t + 1, d = ix ? ix.getX(t + 2) : t + 2; I[io++] = vo + a; I[io++] = vo + (flip ? d : b); I[io++] = vo + (flip ? b : d); }
      vo += c; g.dispose();
    }
    const geo = new THREE.BufferGeometry(); e.names.forEach((k, q) => geo.setAttribute(k, new THREE.BufferAttribute(A[q], e.src.geometry.attributes[k].itemSize)));
    geo.setIndex(new THREE.BufferAttribute(I, 1)); geo.computeBoundingSphere();
    const s = e.src, mesh = new THREE.Mesh(geo, s.material); mesh.castShadow = s.castShadow; mesh.receiveShadow = s.receiveShadow; mesh.renderOrder = s.renderOrder; mesh.name = 'junto:' + (s.material.name || '');
    group.add(mesh); for (const [m] of e.parts) m.removeFromParent(); n++;
  }
  // tira os nós que ficaram vazios
  (function prune(o) { for (const c of [...o.children]) { if (stop && stop.has(c)) continue; prune(c); if ((c.isGroup || c.type === 'Object3D') && !c.children.length) c.removeFromParent(); } })(group);
  return n;
}
// Sombra num desenho só: as posições de todas as peças (um lado / dois lados) num corpo que só existe na passada da
// sombra (o material dele fica invisível no resto: ver shadowPass); as peças param de projetar sombra.
export const SHADOW_MATS = [new THREE.MeshBasicMaterial({ visible: false }), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, visible: false })];
for (const m of SHADOW_MATS) m.userData.gfx = true;
export function shadowPass(renderer, hook) {   // hook(true/false): mostra/esconde o que só existe na sombra
  const sm = renderer.shadowMap, o = sm.render.bind(sm);
  sm.render = (...a) => { for (const m of SHADOW_MATS) m.visible = true; const h = hook(); if (h) h(true); try { o(...a); } finally { for (const m of SHADOW_MATS) m.visible = false; if (h) h(false); } };
}
// (a sombra é um borrão de uns 4 cm por ponto do mapa: a forma dela é simplificada com erro de no máximo `err` metros)
export const simplifierReady = MeshoptSimplifier.ready.catch(() => {});
export function shadowProxy(group, stop, err = 0.008) {
  group.updateMatrixWorld(true); _inv.copy(group.matrixWorld).invert();
  const sc = new THREE.Vector3(); group.matrixWorld.decompose(_p, new THREE.Quaternion(), sc); const k = Math.max(Math.abs(sc.x), Math.abs(sc.y), Math.abs(sc.z)) || 1;
  const P = [[], []], I = [[], []], SRC = [[], []];
  for (const m of rigidMeshes(group, stop)) {
    if (!m.castShadow || !m.visible || !simple(m)) continue;
    const mat = m.material; if (mat.alphaTest > 0 || mat.displacementMap) continue;
    const side = mat.side === THREE.FrontSide ? 0 : 1, M = _rel.multiplyMatrices(_inv, m.matrixWorld), flip = M.determinant() < 0, g = m.geometry, pa = g.attributes.position, ix = g.index, vo = P[side].length / 3;
    for (let i = 0; i < pa.count; i++) { _p.fromBufferAttribute(pa, i).applyMatrix4(M); P[side].push(_p.x, _p.y, _p.z); }
    const cnt = ix ? ix.count : pa.count;
    for (let t = 0; t < cnt; t += 3) { const a = ix ? ix.getX(t) : t, b = ix ? ix.getX(t + 1) : t + 1, d = ix ? ix.getX(t + 2) : t + 2; I[side].push(vo + a, vo + (flip ? d : b), vo + (flip ? b : d)); }
    m.castShadow = false; m.userData.sp = { vo }; SRC[side].push(m);   // vo: onde os vértices desta peça começam na sombra (dano.js amassa a sombra junto)
  }
  const out = [];
  for (let s = 0; s < 2; s++) if (I[s].length) {
    const pos = new Float32Array(P[s]); let idx = new Uint32Array(I[s]);
    if (MeshoptSimplifier.supported && idx.length > 900 && err > 0) try { const [o] = MeshoptSimplifier.simplify(idx, pos, 3, 3, err / k, ['ErrorAbsolute']); if (o.length >= 3) idx = o; } catch (e) {}
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(pos.length / 3 > 65535 ? idx : Uint16Array.from(idx), 1)); geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, SHADOW_MATS[s]); m.castShadow = true; m.receiveShadow = false; m.name = 'sombra'; group.add(m); out.push(m);
    for (const o of SRC[s]) o.userData.sp.mesh = m;
  }
  return out;
}

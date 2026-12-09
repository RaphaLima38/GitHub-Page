// Cidade nova em 3D, em blocos de 200 m montados sob demanda (perto da câmera) e desmontados quando ficam longe.
// Cada bloco junta tudo o que é igual num só desenho (asfalto, calçada, fachadas de cada estilo, telhados...) e os
// objetos repetidos (postes, árvores, semáforos, carros parados) viram instâncias. As texturas são desenhadas aqui.
// Mundo: x para a direita, y para baixo (planta); altura z. No three.js: (x, z, y).
import * as THREE from 'three';
import { lowCar, lowCarLights } from './carro3d.js?v=5.0';
import { KINDS, BEACH, RIVER, CW, CH, coastY, orlaY, riverX, lightOf } from './cidade.js?v=5.0';
import { SHADOW_MATS, blobTex } from './gfx.js?v=5.0';
import { FleetView } from './frota3d.js?v=5.0';

const TILE = 200, NX = Math.ceil(CW / TILE), NY = Math.ceil(CH / TILE);
const rngf = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const tileOf = (x, y) => clamp(Math.floor(x / TILE), 0, NX - 1) + clamp(Math.floor(y / TILE), 0, NY - 1) * NX;
const WHITE = new THREE.Color(1, 1, 1), LENS = [0.33, 0, -0.33];   // vermelho, amarelo, verde (altura na caixa)

// ---------------------------------------------------------------- triângulos de um material
// (o lado da frente é acertado sozinho pela normal informada: não precisa pensar na ordem dos vértices)
class Buf {
  constructor(col = false) { this.p = []; this.n = []; this.u = []; this.c = col ? [] : null; this.i = []; this.v = 0; }
  vert(x, y, z, nx, nz, ny, u = 0, v = 0, c = WHITE) {   // mundo (x, y, z) e normal no mundo (nx, ny para o lado, nz para cima)
    this.p.push(x, z, y); this.n.push(nx, nz, ny); this.u.push(u, v); if (this.c) this.c.push(c.r, c.g, c.b); return this.v++;
  }
  tri(a, b, c) {
    const P = this.p, A = a * 3, B = b * 3, C = c * 3, ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2], vx = P[C] - P[A], vy = P[C + 1] - P[A + 1], vz = P[C + 2] - P[A + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, N = this.n;
    if (nx * (N[A] + N[B] + N[C]) + ny * (N[A + 1] + N[B + 1] + N[C + 1]) + nz * (N[A + 2] + N[B + 2] + N[C + 2]) < 0) this.i.push(a, c, b); else this.i.push(a, b, c);
  }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  // parede vertical de (ax, ay) a (bx, by), do chão z0 ao topo z1 (cada ponta com a sua altura), normal para o lado de fora
  wall(ax, ay, az0, az1, bx, by, bz0, bz1, out = 1, uk = 1, vk = 1, u0 = 0, c = WHITE) {
    const L = Math.hypot(bx - ax, by - ay) || 1, nx = (by - ay) / L * out, ny = -(bx - ax) / L * out;
    const a = this.vert(ax, ay, az0, nx, 0, ny, u0 * uk, az0 * vk, c), b = this.vert(bx, by, bz0, nx, 0, ny, (u0 + L) * uk, bz0 * vk, c);
    const d = this.vert(ax, ay, az1, nx, 0, ny, u0 * uk, az1 * vk, c), e = this.vert(bx, by, bz1, nx, 0, ny, (u0 + L) * uk, bz1 * vk, c);
    this.quad(a, b, e, d);
  }
  // caixa girada (ângulo a na planta), base em z0; uv em metros vezes k
  box(cx, cy, z0, w, d, h, a, c = WHITE, k = 0.5, top = true, bottom = false) {
    const co = Math.cos(a), si = Math.sin(a), hw = w / 2, hd = d / 2, P = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([u, v]) => [cx + u * co - v * si, cy + u * si + v * co]);
    let u0 = 0;
    for (let e = 0; e < 4; e++) { const A = P[e], B = P[(e + 1) % 4]; const L = Math.hypot(B[0] - A[0], B[1] - A[1]); const mx = (A[0] + B[0]) / 2 - cx, my = (A[1] + B[1]) / 2 - cy; this.wallN(A, B, z0, z0 + h, mx, my, k, u0, c); u0 += L; }
    if (top) this.cap(P, z0 + h, 1, k, c);
    if (bottom) this.cap(P, z0, -1, k, c);
  }
  wallN(A, B, z0, z1, ox, oy, k, u0, c) {   // parede com a normal virada para (ox, oy)
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1; let nx = (B[1] - A[1]) / L, ny = -(B[0] - A[0]) / L; if (nx * ox + ny * oy < 0) { nx = -nx; ny = -ny; }
    const a = this.vert(A[0], A[1], z0, nx, 0, ny, u0 * k, z0 * k, c), b = this.vert(B[0], B[1], z0, nx, 0, ny, (u0 + L) * k, z0 * k, c);
    const d = this.vert(A[0], A[1], z1, nx, 0, ny, u0 * k, z1 * k, c), e = this.vert(B[0], B[1], z1, nx, 0, ny, (u0 + L) * k, z1 * k, c);
    this.quad(a, b, e, d);
  }
  cap(P, z, up, k, c) { const ids = P.map(p => this.vert(p[0], p[1], z, 0, up, 0, p[0] * k, p[1] * k, c)); for (let i = 1; i + 1 < ids.length; i++) this.tri(ids[0], ids[i], ids[i + 1]); }
  // polígono plano (com buracos) na altura z, uv no mundo
  poly(P, z, k, c = WHITE, holes = []) {
    const V = P.map(p => new THREE.Vector2(p[0], p[1])), H = holes.map(h => h.map(p => new THREE.Vector2(p[0], p[1])));
    let T; try { T = THREE.ShapeUtils.triangulateShape(V, H); } catch (e) { return; }
    const all = P.concat(...holes), ids = all.map(p => this.vert(p[0], p[1], z, 0, 1, 0, p[0] * k, p[1] * k, c));
    for (const t of T) this.tri(ids[t[0]], ids[t[1]], ids[t[2]]);
  }
  get empty() { return !this.i.length; }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    if (this.c) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.v > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}

// ---------------------------------------------------------------- texturas (desenhadas uma vez por partida)
function textures(W, { canvasTex, noiseFill, asphaltFill, bumpFrom }) {
  const th = W.theme, hq = W.Q.tex, r = rngf(31), X = {}, Q = W.Q, nm = Q.normal;
  const ct = (w, h, f, srgb = true) => { const t = canvasTex(w, h, f); if (!srgb) t.colorSpace = THREE.NoColorSpace; return t; };
  const lit = (w, h, f) => ct(w, h, (x, ww, hh) => { x.fillStyle = '#000'; x.fillRect(0, 0, ww, hh); f(x, ww, hh); });
  const warm = rr => rr() < 0.75 ? `rgba(255,${185 + rr() * 45},${115 + rr() * 60},${0.6 + rr() * 0.4})` : `rgba(195,220,255,${0.55 + rr() * 0.4})`;
  // asfalto (uv: 9 m), concreto do viaduto, paralelepípedo da vila
  X.asph = ct(256 * hq, 256 * hq, (x, w, h) => {
    asphaltFill(x, w, h, th.road, 9);
    const q = rngf(3); for (let i = 0; i < 70; i++) { x.fillStyle = `rgba(0,0,0,${0.03 + q() * 0.06})`; x.beginPath(); x.ellipse(q() * w, q() * h, 4 + q() * 18, 2 + q() * 8, q() * 3, 0, 6.3); x.fill(); }
    x.strokeStyle = 'rgba(0,0,0,.25)'; x.lineWidth = 1; for (let i = 0; i < 5; i++) { x.beginPath(); let px = q() * w, py = q() * h; x.moveTo(px, py); for (let k = 0; k < 6; k++) { px += (q() - 0.5) * 30; py += (q() - 0.5) * 30; x.lineTo(px, py); } x.stroke(); }   // trincas
  });
  X.conc = ct(256 * hq, 256 * hq, (x, w, h) => { const b = th.road.map(v => Math.min(255, v * 1.9 + 34)); asphaltFill(x, w, h, b, 4, 0.55); x.fillStyle = 'rgba(0,0,0,.05)'; for (let i = 0; i < 30; i++) x.fillRect(r() * w, r() * h, 2 + r() * 30, 1 + r() * 3); });
  X.cobble = ct(256 * hq, 256 * hq, (x, w, h) => {   // paralelepípedos de granito em fiadas (uv: 2,4 m)
    x.fillStyle = '#26241f'; x.fillRect(0, 0, w, h); const q = rngf(77), rows = 16, rh = h / rows;
    for (let j = 0; j < rows; j++) { let px = -q() * 20; while (px < w) { const bw = w / 14 * (0.75 + q() * 0.5), g = 88 + q() * 46; x.fillStyle = `rgb(${g},${g * 0.97},${g * 0.92})`; x.beginPath(); x.roundRect ? x.roundRect(px + 1.5, j * rh + 1.5, bw - 3, rh - 3, 3) : x.rect(px + 1.5, j * rh + 1.5, bw - 3, rh - 3); x.fill(); x.fillStyle = 'rgba(255,255,255,.07)'; x.fillRect(px + 2, j * rh + 2, bw - 5, 2); px += bw; } }
  });
  // calçada: placas de concreto (uv: 3 m); orla: pedra portuguesa em ondas; praça: blocos intertravados
  X.walk = ct(256 * hq, 256 * hq, (x, w, h) => { noiseFill(x, w, h, [168, 164, 156], 16, 21); x.strokeStyle = 'rgba(60,55,50,.45)'; x.lineWidth = 2; for (let k = 0; k <= 5; k++) { const p = k * w / 5; x.beginPath(); x.moveTo(p, 0); x.lineTo(p, h); x.moveTo(0, p); x.lineTo(w, p); x.stroke(); } });
  X.wave = ct(256 * hq, 256 * hq, (x, w, h) => {
    x.fillStyle = '#e8e4da'; x.fillRect(0, 0, w, h); x.fillStyle = '#1e1d1b';
    for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { const f = Math.sin(xx / w * Math.PI * 2 * 2) * h * 0.18, yy = (y + f + h) % (h / 2); if (yy < h * 0.16) x.fillRect(xx, y, 1, 1); }
    const q = rngf(5); for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(0,0,0,${q() * 0.14})`; x.fillRect(q() * w, q() * h, 3, 3); }
  });
  X.pave = ct(256 * hq, 256 * hq, (x, w, h) => { noiseFill(x, w, h, [150, 140, 130], 14, 8); const q = rngf(9); for (let j = 0; j < 16; j++) for (let i = 0; i < 8; i++) { const ox = (j % 2) * w / 16; x.fillStyle = `rgba(${q() < 0.5 ? '120,90,80' : '0,0,0'},${0.05 + q() * 0.08})`; x.fillRect(i * w / 8 + ox + 1, j * h / 16 + 1, w / 8 - 2, h / 16 - 2); } x.strokeStyle = 'rgba(40,35,30,.4)'; x.lineWidth = 1; for (let j = 0; j <= 16; j++) { x.beginPath(); x.moveTo(0, j * h / 16); x.lineTo(w, j * h / 16); x.stroke(); } });
  X.grass = ct(256 * hq, 256 * hq, (x, w, h) => { noiseFill(x, w, h, th.ground, th.groundAmp, 3); const q = rngf(5); for (let i = 0; i < 1400; i++) { x.fillStyle = `rgba(${30 + q() * 40},${60 + q() * 55},${18 + q() * 20},.5)`; x.fillRect(q() * w, q() * h, 2 + q() * 5, 1 + q() * 3); } });
  X.sand = ct(256 * hq, 256 * hq, (x, w, h) => { noiseFill(x, w, h, [206, 190, 152], 26, 13); const q = rngf(6); for (let i = 0; i < 500; i++) { x.fillStyle = `rgba(90,70,40,${q() * 0.12})`; x.fillRect(q() * w, q() * h, 2, 2); } });
  X.dirt = ct(128, 128, (x, w, h) => noiseFill(x, w, h, [74, 66, 54], 30, 17));
  X.stone = ct(256, 256, (x, w, h) => { noiseFill(x, w, h, [128, 124, 116], 18, 4); x.strokeStyle = 'rgba(40,38,34,.5)'; x.lineWidth = 2; for (let j = 0; j < 8; j++) { x.beginPath(); x.moveTo(0, j * h / 8); x.lineTo(w, j * h / 8); x.stroke(); for (let i = 0; i < 4; i++) { const px = i * w / 4 + (j % 2) * w / 8; x.beginPath(); x.moveTo(px, j * h / 8); x.lineTo(px, (j + 1) * h / 8); x.stroke(); } } });
  X.patio = ct(256 * hq, 256 * hq, (x, w, h) => { asphaltFill(x, w, h, th.road.map(v => v + 10), 13, 1.2); const q = rngf(2); x.strokeStyle = 'rgba(10,10,10,.35)'; x.lineWidth = 3; for (let i = 0; i < 9; i++) { x.beginPath(); x.arc(q() * w, q() * h, 20 + q() * 70, q() * 6, q() * 6 + 2); x.stroke(); } });
  // ---- fachadas (uv: u = metros / largura do módulo do desenho; v = altura / pé-direito do desenho)
  // vidro: 4 módulos de 3 m x 4 andares de 3,6 m
  const glass = (x, w, h, q) => {
    const mw = w / 4, mh = h / 4;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const g = x.createLinearGradient(i * mw, j * mh, (i + 0.6) * mw, (j + 1) * mh), t = q() * 18; g.addColorStop(0, `rgb(${70 + t},${92 + t},${112 + t})`); g.addColorStop(1, `rgb(${30 + t},${42 + t},${54 + t})`);
      x.fillStyle = g; x.fillRect(i * mw, j * mh, mw, mh);
    }
    x.fillStyle = '#9aa3aa'; for (let i = 0; i <= 4; i++) x.fillRect(i * mw - 2, 0, 4, h); for (let j = 0; j <= 4; j++) x.fillRect(0, j * mh - 5, w, 10);
  };
  X.glass = ct(512, 512, (x, w, h) => glass(x, w, h, rngf(4)));
  X.glassLit = lit(512, 512, (x, w, h) => { const q = rngf(41), mw = w / 8, mh = h / 4; for (let j = 0; j < 4; j++) for (let i = 0; i < 8; ) { const run = 1 + Math.floor(q() * 4); if (q() < 0.32) { const a = 0.3 + q() * 0.35; x.fillStyle = q() < 0.6 ? `rgba(255,238,205,${a})` : `rgba(205,222,255,${a})`; x.fillRect(i * mw + 3, j * mh + 8, Math.min(run, 8 - i) * mw - 6, mh - 16); } i += run; } });
  // concreto com janelas em fita: 4 módulos de 3 m x 4 andares de 3,4 m
  const winGrid = (x, w, h, base, frame, glassC, wx, wy, ww, wh) => { x.fillStyle = base; x.fillRect(0, 0, w, h); const mw = w / 4, mh = h / 4; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { x.fillStyle = frame; x.fillRect(i * mw + wx - 3, j * mh + wy - 3, ww + 6, wh + 6); const g = x.createLinearGradient(0, j * mh + wy, 0, j * mh + wy + wh); g.addColorStop(0, glassC[0]); g.addColorStop(1, glassC[1]); x.fillStyle = g; x.fillRect(i * mw + wx, j * mh + wy, ww, wh); } };
  const winLit = (seed, wx, wy, ww, wh, p = 0.4) => lit(512, 512, (x, w, h) => { const q = rngf(seed), mw = w / 4, mh = h / 4; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) if (q() < p) { x.fillStyle = warm(q); x.fillRect(i * mw + wx, j * mh + wy, ww, wh); } });
  X.conc2 = ct(512, 512, (x, w, h) => { winGrid(x, w, h, '#b9b2a6', '#8e877b', ['#46525c', '#1f262c'], 6, 34, 116, 62); x.fillStyle = 'rgba(0,0,0,.08)'; for (let j = 0; j < 4; j++) x.fillRect(0, j * 128 + 112, w, 6); });
  X.conc2Lit = winLit(51, 6, 34, 116, 62);
  X.brick = ct(512, 512, (x, w, h) => {
    x.fillStyle = '#8a4a36'; x.fillRect(0, 0, w, h); const q = rngf(6);
    for (let j = 0; j < 64; j++) for (let i = 0; i < 16; i++) { const g = 120 + q() * 40; x.fillStyle = `rgb(${g},${g * 0.52},${g * 0.4})`; x.fillRect(i * 32 + (j % 2) * 16 + 1, j * 8 + 1, 30, 6); }
    const mw = w / 4, mh = h / 4; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { x.fillStyle = '#e8e2d6'; x.fillRect(i * mw + 30, j * mh + 26, 68, 76); x.fillStyle = '#2a3036'; x.fillRect(i * mw + 35, j * mh + 31, 58, 66); x.fillStyle = '#e8e2d6'; x.fillRect(i * mw + 62, j * mh + 31, 4, 66); }
  });
  X.brickLit = winLit(61, 35, 31, 58, 66, 0.35);
  // residencial: reboco claro, janela e sacada com guarda-corpo de vidro
  X.resi = ct(512, 512, (x, w, h) => {
    winGrid(x, w, h, '#e6e1d6', '#d4cec2', ['#59646d', '#2a3137'], 14, 20, 100, 84);
    const mw = w / 4, mh = h / 4; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { if ((i + j) % 2) continue; x.fillStyle = '#c9c2b5'; x.fillRect(i * mw + 4, j * mh + 104, mw - 8, 10); x.fillStyle = 'rgba(170,200,210,.55)'; x.fillRect(i * mw + 6, j * mh + 78, mw - 12, 26); x.fillStyle = '#8f99a0'; x.fillRect(i * mw + 6, j * mh + 76, mw - 12, 3); }
  });
  X.resiLit = winLit(71, 14, 20, 100, 84, 0.45);
  // galpão: telha metálica ondulada (vertical), faixa de janelas no alto
  X.metal = ct(256, 256, (x, w, h) => { for (let i = 0; i < w; i++) { const s = 150 + 40 * Math.sin(i / w * Math.PI * 2 * 24); x.fillStyle = `rgb(${s * 0.92},${s * 0.96},${s})`; x.fillRect(i, 0, 1, h); } x.fillStyle = 'rgba(80,60,40,.12)'; const q = rngf(3); for (let k = 0; k < 40; k++) x.fillRect(q() * w, q() * h, 3, 10 + q() * 40); });
  // térreo de loja: vitrines, toldo e letreiro (uv: 12 m x 4,5 m)
  X.shop = ct(512, 256, (x, w, h) => {
    const q = rngf(8), C = ['#b3262a', '#1f5f8a', '#2f7a3b', '#d49a1f', '#6b2f7a', '#333'];
    x.fillStyle = '#3a3a3a'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) { const X0 = i * w / 4; x.fillStyle = C[Math.floor(q() * C.length)]; x.fillRect(X0 + 2, 18, w / 4 - 4, 34); x.fillStyle = 'rgba(255,255,255,.85)'; x.font = 'bold 20px sans-serif'; x.fillText(['PADARIA', 'FARMÁCIA', 'BAR', 'LOJA', 'CAFÉ', 'MODAS'][Math.floor(q() * 6)], X0 + 10, 44);
      const g = x.createLinearGradient(0, 70, 0, h); g.addColorStop(0, '#6d7f8c'); g.addColorStop(1, '#232a30'); x.fillStyle = g; x.fillRect(X0 + 8, 70, w / 4 - 16, h - 74); x.fillStyle = '#777'; x.fillRect(X0 + w / 8 - 2, 70, 4, h - 74); }
    x.fillStyle = '#8d8a84'; x.fillRect(0, 0, w, 14);
  });
  X.shopLit = lit(512, 256, (x, w, h) => { const q = rngf(9); for (let i = 0; i < 4; i++) { const X0 = i * w / 4; x.fillStyle = 'rgba(255,240,210,.9)'; x.fillRect(X0 + 4, 20, w / 4 - 8, 30); if (q() < 0.7) { x.fillStyle = `rgba(255,${200 + q() * 40},${140 + q() * 60},.85)`; x.fillRect(X0 + 8, 70, w / 4 - 16, h - 74); } } });
  // casa: reboco (cor pela malha), janela por módulo de 4 m, 1 andar de 3 m (uv 4 m x 3 m)
  X.house = ct(256, 256, (x, w, h) => { noiseFill(x, w, h, [236, 232, 224], 10, 2); x.fillStyle = '#f7f5f0'; x.fillRect(60, 70, 136, 120); x.fillStyle = '#39434b'; x.fillRect(70, 80, 116, 100); x.fillStyle = '#f7f5f0'; x.fillRect(126, 80, 4, 100); x.fillStyle = 'rgba(0,0,0,.12)'; x.fillRect(0, h - 14, w, 14); });
  X.houseLit = lit(256, 256, (x, w, h) => { x.fillStyle = 'rgba(255,205,140,.8)'; x.fillRect(70, 80, 116, 100); });
  // sobrado da vila: janelas altas com venezianas, 2 andares de 3,4 m num módulo de 3 m (uv 3 m x 6,8 m)
  X.sob = ct(256, 512, (x, w, h) => {
    noiseFill(x, w, h, [238, 234, 226], 12, 6); const win = (y, hh) => { x.fillStyle = '#fff'; x.fillRect(64, y - 8, 128, hh + 16); x.fillStyle = '#2f5f4a'; x.fillRect(70, y, 56, hh); x.fillRect(130, y, 56, hh); x.fillStyle = 'rgba(0,0,0,.25)'; for (let k = y; k < y + hh; k += 10) { x.fillRect(70, k, 56, 3); x.fillRect(130, k, 56, 3); } };
    win(60, 150); win(320, 160); x.fillStyle = 'rgba(0,0,0,.1)'; x.fillRect(0, 250, w, 8); x.fillRect(0, h - 16, w, 16);
  });
  X.sobLit = lit(256, 512, (x) => { x.fillStyle = 'rgba(255,200,130,.55)'; x.fillRect(70, 70, 116, 120); });
  // telhados: laje com brita e telha cerâmica (uv: 4 m)
  X.roof = ct(256, 256, (x, w, h) => { noiseFill(x, w, h, [118, 116, 112], 34, 23); });
  X.tile = ct(256, 256, (x, w, h) => { for (let j = 0; j < 16; j++) for (let i = 0; i < 8; i++) { const g = x.createLinearGradient(0, j * 16, 0, j * 16 + 16); g.addColorStop(0, '#c86a42'); g.addColorStop(1, '#7c3820'); x.fillStyle = g; x.fillRect(i * 32 + (j % 2) * 16, j * 16, 31, 16); } });
  X.pare = ct(128, 128, (x, w, h) => { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.fillStyle = '#c01818'; x.beginPath(); for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * Math.PI * 2; x.lineTo(64 + Math.cos(a) * 60, 64 + Math.sin(a) * 60); } x.fill(); x.fillStyle = '#fff'; x.font = 'bold 38px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('PARE', 64, 66); });
  X.sign = ct(512, 128, (x, w, h) => { x.fillStyle = '#0d0b09'; x.fillRect(0, 0, w, h); x.fillStyle = '#f5a524'; x.font = 'bold 92px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('PILOTAR', w / 2, h / 2 + 4); });
  X.water = ct(256, 256, (x, w, h) => { noiseFill(x, w, h, [40, 90, 110], 14, 3); const q = rngf(4); x.strokeStyle = 'rgba(255,255,255,.08)'; for (let i = 0; i < 60; i++) { x.beginPath(); const y = q() * h, x0 = q() * w; x.moveTo(x0, y); x.quadraticCurveTo(x0 + 10, y - 3, x0 + 20, y); x.stroke(); } });
  if (nm) { X.asphN = bumpFrom(X.asph, 2.2); X.cobbleN = bumpFrom(X.cobble, 3); X.walkN = bumpFrom(X.walk, 1.6); X.brickN = bumpFrom(X.brick, 1.4); X.metalN = bumpFrom(X.metal, 2.5); X.tileN = bumpFrom(X.tile, 2.5); }
  return X;
}

// ---------------------------------------------------------------- materiais (os mesmos para todos os blocos)
function materials(W, X) {
  const th = W.theme, wet = !!th.wet, night = !!th.lamps, M = {};
  const std = (o, ud = {}) => { const m = new THREE.MeshStandardMaterial(o); Object.assign(m.userData, ud); return m; };
  const lw = night ? 1.25 : 0;   // janelas acesas
  M.asph = std({ map: X.asph, normalMap: X.asphN || null, roughness: wet ? 0.3 : 0.88, metalness: wet ? 0.08 : 0, color: wet ? 0x8a8f96 : 0xffffff, vertexColors: true });
  M.cobble = std({ map: X.cobble, normalMap: X.cobbleN || null, roughness: wet ? 0.35 : 0.8, color: wet ? 0x9a9a9a : 0xffffff });
  M.patio = std({ map: X.patio, roughness: wet ? 0.3 : 0.9, color: wet ? 0x8a8f96 : 0xffffff });
  M.deck = std({ map: X.conc, roughness: wet ? 0.35 : 0.85, color: wet ? 0x8e9298 : 0xc4c5c2 }, { cut: true });   // pista do viaduto (fica translúcida sobre o carro que passa embaixo) (luz dos postes de lá)
  M.walk = std({ map: X.walk, normalMap: X.walkN || null, roughness: wet ? 0.4 : 0.92, color: wet ? 0xa0a0a0 : 0xffffff });
  M.wave = std({ map: X.wave, roughness: wet ? 0.4 : 0.9, color: wet ? 0xa0a0a0 : 0xffffff });
  M.curb = std({ map: X.walk, roughness: 0.85, color: 0xd6d2ca });
  M.pave = std({ map: X.pave, roughness: wet ? 0.45 : 0.9, color: wet ? 0xa0a0a0 : 0xffffff });
  M.grass = std({ map: X.grass, roughness: 0.96, vertexColors: true });
  M.sand = std({ map: X.sand, roughness: wet ? 0.6 : 0.98 });
  M.dirt = std({ map: X.dirt, roughness: 0.95 });
  M.stone = std({ map: X.stone, roughness: 0.9 });
  M.paint = std({ vertexColors: true, roughness: wet ? 0.3 : 0.62, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  M.struct = std({ map: X.conc, roughness: 0.82, color: 0xc9c5bd, side: THREE.DoubleSide }, { cut: true });   // pilares, laterais do viaduto, mureta
  M.metal = std({ color: 0x9aa1a8, roughness: 0.45, metalness: 0.6 });
  M.dark = std({ color: 0x2b2d30, roughness: 0.6, metalness: 0.3 });
  // fachadas
  M.glass = std({ map: X.glass, emissiveMap: X.glassLit, emissive: 0xffffff, emissiveIntensity: lw, roughness: 0.22, metalness: 0.55, envMapIntensity: 1.4, vertexColors: true }, { cut: true });
  M.conc2 = std({ map: X.conc2, emissiveMap: X.conc2Lit, emissive: 0xffffff, emissiveIntensity: lw, roughness: 0.85, vertexColors: true }, { cut: true });
  M.brick = std({ map: X.brick, normalMap: X.brickN || null, emissiveMap: X.brickLit, emissive: 0xffffff, emissiveIntensity: lw, roughness: 0.9, vertexColors: true }, { cut: true });
  M.resi = std({ map: X.resi, emissiveMap: X.resiLit, emissive: 0xffffff, emissiveIntensity: lw, roughness: 0.85, vertexColors: true }, { cut: true });
  M.shop = std({ map: X.shop, emissiveMap: X.shopLit, emissive: 0xffffff, emissiveIntensity: night ? 1.4 : 0, roughness: 0.6, vertexColors: true }, { cut: true });
  M.galp = std({ map: X.metal, normalMap: X.metalN || null, roughness: 0.55, metalness: 0.35, vertexColors: true }, { cut: true });
  M.house = std({ map: X.house, emissiveMap: X.houseLit, emissive: 0xffffff, emissiveIntensity: night ? 0.9 : 0, roughness: 0.9, vertexColors: true }, { cut: true });
  M.sob = std({ map: X.sob, emissiveMap: X.sobLit, emissive: 0xffffff, emissiveIntensity: night ? 1 : 0, roughness: 0.9, vertexColors: true }, { cut: true });
  M.roof = std({ map: X.roof, roughness: 0.95, vertexColors: true }, { cut: true });
  M.tile = std({ map: X.tile, normalMap: X.tileN || null, roughness: 0.75, vertexColors: true }, { cut: true });
  M.plain = std({ vertexColors: true, roughness: 0.8 }, { cut: true });   // muros, caixas d'água, detalhes pintados
  for (const t of [X.glassLit, X.conc2Lit, X.brickLit, X.resiLit, X.shopLit, X.houseLit, X.sobLit]) t.colorSpace = THREE.SRGBColorSpace;
  M.paintD = M.paint.clone(); M.paintD.userData.cut = true;   // faixas do viaduto (outro mapa de luz; recortadas junto da pista)
  M.lens = new THREE.MeshBasicMaterial({ color: 0xffffff });
  M.lampHead = std({ color: 0x2a2a2a, emissive: night ? th.lamps : 0x000000, emissiveIntensity: night ? 2.4 : 0, roughness: 0.5 });
  M.pare = std({ map: X.pare, roughness: 0.5, side: THREE.DoubleSide });
  M.crown = std({ color: 0xffffff, roughness: 0.95, flatShading: true, vertexColors: true });
  M.palm = std({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide, vertexColors: true });
  M.bark = std({ color: 0x4a3626, roughness: 0.95 });
  M.car = std({ vertexColors: true, roughness: 0.4, metalness: 0.35 });
  M.wood = std({ color: 0x8a6a48, roughness: 0.8, vertexColors: true });
  M.sign = std({ map: X.sign, emissive: 0xffffff, emissiveMap: X.sign, emissiveIntensity: night ? 1.6 : 0.25, roughness: 0.6, side: THREE.DoubleSide });
  M.water = new THREE.MeshStandardMaterial({ map: X.water, color: night ? 0x1a3542 : 0x5c9fb8, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.93 });
  M.ao = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  return M;
}

// ---------------------------------------------------------------- bordas das quadras: meio-fio, calçada para dentro e o nível de dentro
// Para cada ponto da borda (linha do meio-fio): altura da via ali, largura da calçada e o ponto recuado (fim da calçada).
function rings(T) {
  const E = T.graph.edges, CURB = 0.15;
  for (const e of E) { let m = 0; for (const z of e.z) m = Math.max(m, Math.abs(z)); e.flat = m < 0.005; }
  const zOn = (e, x, y) => {
    if (!e || e.flat) return 0;
    let bd = 1e9, bz = 0;
    for (let k = 0; k + 1 < e.pts.length; k++) {
      const a = e.pts[k], b = e.pts[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l2, 0, 1);
      const d = (x - a[0] - dx * t) ** 2 + (y - a[1] - dy * t) ** 2; if (d < bd) { bd = d; bz = e.z[k] + (e.z[k + 1] - e.z[k]) * t; }
    }
    return bz;
  };
  for (const f of T.faces) {
    const P = f.poly, n = P.length, sw = new Float32Array(n), eid = new Int32Array(n).fill(-1);
    for (let i = 0; i < n; i++) if (P[i].length > 2) { sw[i] = P[i][2]; eid[i] = P[i][3]; } else sw[i] = NaN;
    for (let i = 0; i < n; i++) if (isNaN(sw[i])) {   // arco da esquina: a calçada mais estreita das duas vias
      let j = i, k = i; do j = (j - 1 + n) % n; while (isNaN(sw[j]) && j !== i); do k = (k + 1) % n; while (isNaN(sw[k]) && k !== i);
      sw[i] = Math.min(isNaN(sw[j]) ? 0 : sw[j], isNaN(sw[k]) ? 0 : sw[k]); eid[i] = eid[j] >= 0 ? eid[j] : eid[k];
    }
    const sg = f.area >= 0 ? 1 : -1, R = [];
    for (let i = 0; i < n; i++) {
      const a = P[(i - 1 + n) % n], b = P[i], c = P[(i + 1) % n];
      let ax = b[0] - a[0], ay = b[1] - a[1], la = Math.hypot(ax, ay), bx = c[0] - b[0], by = c[1] - b[1], lb = Math.hypot(bx, by);
      if (la < 1e-4) { ax = bx; ay = by; la = lb; } if (lb < 1e-4) { bx = ax; by = ay; lb = la; }
      const n1x = -ay / la * sg, n1y = ax / la * sg, n2x = -by / lb * sg, n2y = bx / lb * sg;
      let vx = n1x + n2x, vy = n1y + n2y; const vl = Math.hypot(vx, vy) || 1; vx /= vl; vy /= vl;
      const e = E[eid[i]], curb = e && e.K.curb !== false && sw[i] > 0, w = curb ? sw[i] : 0, m = Math.min(2.2, 1 / Math.max(0.35, vx * n1x + vy * n1y));
      const z = zOn(e, b[0], b[1]);
      R.push({ x: b[0], y: b[1], z, top: z + (curb ? CURB : 0), ix: b[0] + vx * w * m, iy: b[1] + vy * w * m, w, curb, orla: !!e && e.kind === 'orla', nx: vx, ny: vy });
    }
    f.ring = R;
  }
}

// ---------------------------------------------------------------- objetos repetidos (geometria uma vez, instâncias em cada bloco)
function protos(low) {
  const g = {}, B = () => new Buf(true);
  const toGeo = b => { const x = b.geo(); x.userData.shared = true; return x; };
  // poste de rua: coluna cônica de 8 m e braço de 1,9 m (a luminária é outro desenho, que acende)
  { const b = B(); cyl(b, 0, 0, 0, 8, 0.13, 0.08, 8); b.box(0.95, 0, 7.85, 1.9, 0.1, 0.1, 0); g.pole = toGeo(b); }
  { const b = B(); b.box(1.85, 0, 7.72, 0.75, 0.32, 0.16, 0, WHITE, 0.5, true, true); g.head = toGeo(b); }
  // poste do viaduto (canteiro): dois braços
  { const b = B(); cyl(b, 0, 0, 0, 8.5, 0.14, 0.09, 8); b.box(0, 0, 8.35, 4, 0.1, 0.1, 0); g.pole2 = toGeo(b); }
  { const b = B(); for (const s of [-1, 1]) b.box(s * 2.05, 0, 8.22, 0.75, 0.32, 0.16, 0, WHITE, 0.5, true, true); g.head2 = toGeo(b); }
  // semáforo: coluna de 6 m (o braço é um tubo de 1 m esticado na instância), caixa preta com três lentes
  { const b = B(); cyl(b, 0, 0, 0, 6, 0.12, 0.1, 8); g.tlPole = toGeo(b); }
  { const b = B(); b.box(0.5, 0, 5.6, 1, 0.12, 0.12, 0); g.tlArm = toGeo(b); }
  { const b = B(); b.box(0, 0, -0.55, 0.3, 0.36, 1.1, 0, WHITE, 0.5, true, true); for (const z of LENS) b.box(0.2, 0, z + 0.13, 0.12, 0.32, 0.03, 0); g.tlBox = toGeo(b); }
  { const b = new Buf(); const k = b.vert(0.156, 0, 0, 1, 0, 0); for (let a = 0; a < 10; a++) { const q = a / 10 * Math.PI * 2; b.vert(0.156, Math.cos(q) * 0.13, Math.sin(q) * 0.13, 1, 0, 0); } for (let a = 0; a < 10; a++) b.tri(k, k + 1 + a, k + 1 + (a + 1) % 10); g.tlLens = toGeo(b); }   // uma lente (três instâncias por caixa)
  // luz no topo da caixa (a câmera vê de cima: mostra a cor atual)
  { const b = new Buf(); const k = b.vert(0, 0, 0.58, 0, 1, 0); for (let a = 0; a < 12; a++) { const q = a / 12 * Math.PI * 2; b.vert(Math.cos(q) * 0.3, Math.sin(q) * 0.3, 0.58, 0, 1, 0); } for (let a = 0; a < 12; a++) b.tri(k, k + 1 + a, k + 1 + (a + 1) % 12); g.tlTop = toGeo(b); }
  // placa PARE: poste e octógono (a textura tem o desenho)
  { const b = B(); cyl(b, 0, 0, 0, 2.5, 0.04, 0.04, 6); g.stopPole = toGeo(b); }
  { const b = new Buf(); const k = b.vert(0.05, 0, 2.3, 1, 0, 0, 0.5, 0.5); for (let a = 0; a <= 8; a++) { const q = (a + 0.5) / 8 * Math.PI * 2; b.vert(0.05, Math.cos(q) * 0.42, 2.3 + Math.sin(q) * 0.42, 1, 0, 0, 0.5 + Math.cos(q) * 0.47, 0.5 + Math.sin(q) * 0.47); } for (let a = 0; a < 8; a++) b.tri(k, k + 1 + a, k + 2 + a); g.stopPlate = toGeo(b); }
  // árvores: copa redonda, pinheiro e palmeira (copa e tronco separados: a copa recebe a cor de cada uma)
  g.crown0 = low ? new THREE.IcosahedronGeometry(1.9, 0) : null;
  if (g.crown0) g.crown0.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.crown0.attributes.position.count * 3).fill(1), 3));   // (sem cor no vértice a copa sai preta)   // (a copa boa vem do gfx.crownGeo)
  { const b = B(); for (const [z, r, h] of [[1.6, 2.1, 3.2], [3.4, 1.6, 2.8], [5, 1.05, 2.4]]) cone(b, 0, 0, z, r, h, low ? 6 : 9); g.crown1 = toGeo(b); }
  { const b = B(); for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2 + 0.3, ca = Math.cos(a), sa = Math.sin(a), L = 3.2;   // folhas caídas
    const pts = [[0, 0, 0], [L * 0.5, 0.45, 0.5], [L, 0, -0.6]], w = 0.55;
    for (let i = 0; i + 1 < pts.length; i++) { const [u0, w0, z0] = pts[i], [u1, w1, z1] = pts[i + 1], A = b.vert(ca * u0 - sa * w0 * w, sa * u0 + ca * w0 * w, z0, 0, 1, 0), C = b.vert(ca * u0 + sa * w0 * w, sa * u0 - ca * w0 * w, z0, 0, 1, 0), D = b.vert(ca * u1 - sa * w1 * w, sa * u1 + ca * w1 * w, z1, 0, 1, 0), E2 = b.vert(ca * u1 + sa * w1 * w, sa * u1 - ca * w1 * w, z1, 0, 1, 0); b.quad(A, C, E2, D); b.quad(A, D, E2, C); } }
    g.crown2 = toGeo(b); }
  { const b = B(); cyl(b, 0, 0, 0, 2.6, 0.32, 0.22, 6); g.trunk = toGeo(b); }
  { const b = B(); cyl(b, 0, 0, 0, 1, 0.24, 0.17, 6); g.palmTrunk = toGeo(b); }
  // banco de praça
  { const b = B(); b.box(0, 0, 0.42, 1.8, 0.45, 0.06, 0); b.box(0, 0.2, 0.5, 1.8, 0.05, 0.4, 0); for (const x of [-0.75, 0.75]) b.box(x, 0, 0, 0.06, 0.4, 0.42, 0); g.bench = toGeo(b); }
  g.car = lowCar(); g.car.userData.shared = true;
  return g;
}
// cilindro (ou tronco de cone) de z0 a z1 no ponto (x, y)
function cyl(b, x, y, z0, z1, r0, r1, seg = 8, c = WHITE, caps = true) {
  const k = b.v;
  for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a); b.vert(x + ca * r0, y + sa * r0, z0, ca, 0, sa, i / seg, 0, c); b.vert(x + ca * r1, y + sa * r1, z1, ca, 0, sa, i / seg, 1, c); }
  for (let i = 0; i < seg; i++) b.quad(k + i * 2, k + i * 2 + 2, k + i * 2 + 3, k + i * 2 + 1);
  if (caps) { const t = b.vert(x, y, z1, 0, 1, 0, 0.5, 0.5, c); const s = b.v; for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; b.vert(x + Math.cos(a) * r1, y + Math.sin(a) * r1, z1, 0, 1, 0, 0, 0, c); } for (let i = 0; i < seg; i++) b.tri(t, s + i, s + i + 1); }
}
function cone(b, x, y, z, r, h, seg = 8, c = WHITE) {
  const top = b.vert(x, y, z + h, 0, 1, 0, 0.5, 1, c), k = b.v, s = r / Math.hypot(r, h);
  for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; b.vert(x + Math.cos(a) * r, y + Math.sin(a) * r, z, Math.cos(a) * (1 - s), s, Math.sin(a) * (1 - s), i / seg, 0, c); }
  for (let i = 0; i < seg; i++) b.tri(top, k + i, k + i + 1);
  const bc = b.vert(x, y, z, 0, -1, 0); for (let i = 0; i < seg; i++) b.tri(bc, k + i + 1, k + i);
}

// ---------------------------------------------------------------- montagem de um bloco (gerador: devolve o controle entre as partes)
const GRIDK = { serra: 1, mata: 1, fora: 1, rio: 1 };
const LOTMAT = { 'Centro': 'pave', 'Bairro Sul': 'pave', 'Bairro do Mar': 'pave', 'Distrito Industrial': 'patio' };
const TINT = { av: 0.9, anel: 0.92, orla: 0.94, beira: 0.95, rua: 1, resid: 1.06, ind: 1.1, serra: 0.97, parque: 1.12, vila: 1 };
const C = (h, k = 1) => new THREE.Color(h).multiplyScalar(k);
const PAINT_W = C(0xf0efe8), PAINT_Y = C(0xf0b62a), DARK = C(0x2c2a27), HOLE = C(0x161412), RIM = C(0x34302a), IRON = C(0x3d3f42);
function makeBuilder(W, T, M, PG, opt) {
  const G = T.graph, E = G.edges, N = G.nodes, F = T.faces, TR = T.terrain, Fi = T.faceAt, outer = F.find(f => f.outer), CURB = 0.15;
  const { TW, TH, TS } = TR, low = W.Q.r < 2;
  const faceAt = (x, y) => { const i = clamp(Math.round(x / TS), 0, TW - 1), j = clamp(Math.round(y / TS), 0, TH - 1), k = Fi[j * TW + i]; return k >= 0 ? F[k] : outer; };
  const gz = (x, y) => T.ground(x, y, 0.6);
  const bump = (e, s) => { let h = 0; for (const f of e.feat) { const u = Math.abs(s - f.s); if (u < f.len / 2 + 1.5) h += f.type === 'lombada' ? (u < f.len / 2 ? f.h * Math.cos(Math.PI * u / f.len) ** 2 : 0) : f.h * sstep(f.len / 2 + 1.5, f.len / 2, u); } return h; };
  const frameAt = (e, s) => {
    const q = T.edgeAt(e, s), a = T.edgeAt(e, Math.max(0, s - 1.5)), b = T.edgeAt(e, Math.min(e.L, s + 1.5)), l = Math.hypot(b.x - a.x, b.y - a.y) || 1, tx = (b.x - a.x) / l, ty = (b.y - a.y) / l;
    return { s, x: q.x, y: q.y, z: q.z + bump(e, s), tx, ty, nx: -ty, ny: tx, g: (b.z - a.z) / l };
  };
  const frames = (e, sa, sb, step = 0) => {
    const S = [sa]; for (const s of e.S) if (s > sa + 0.05 && s < sb - 0.05) S.push(s);
    for (const f of e.feat) { const h = f.len / 2 + 1.6; for (let s = f.s - h; s <= f.s + h; s += 0.4) if (s > sa && s < sb) S.push(s); }
    if (step) for (let s = sa + step; s < sb; s += step) S.push(s);
    S.push(sb); S.sort((a, b) => a - b);
    const out = []; for (const s of S) if (!out.length || s - out[out.length - 1].s > 0.05) out.push(frameAt(e, s));
    return out;
  };
  const lerpF = (a, b, s) => { const t = (s - a.s) / (b.s - a.s || 1); return { ...a, s, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }; };
  // faixa ao longo da via entre os deslocamentos o0 e o1 (direita +), dz acima da via
  const strip = (b, Fr, o0, o1, dz, k, col = WHITE, down = false) => {
    let pa = -1, pc = -1;
    for (const f of Fr) {
      const gx = -f.tx * f.g, gy = -f.ty * f.g, l = Math.hypot(gx, 1, gy), s = down ? -1 : 1;
      const x0 = f.x + f.nx * o0, y0 = f.y + f.ny * o0, x1 = f.x + f.nx * o1, y1 = f.y + f.ny * o1, z = typeof dz === 'function' ? dz(f) : f.z + dz;
      const a = b.vert(x0, y0, z, gx / l * s, s / l, gy / l * s, x0 * k, y0 * k, col), c = b.vert(x1, y1, z, gx / l * s, s / l, gy / l * s, x1 * k, y1 * k, col);
      if (pa >= 0) b.quad(pa, pc, c, a); pa = a; pc = c;
    }
  };
  const side = (b, Fr, o, top, bot, k = 0.25, col = WHITE) => {
    for (let i = 0; i + 1 < Fr.length; i++) {
      const f = Fr[i], g = Fr[i + 1];
      b.wall(f.x + f.nx * o, f.y + f.ny * o, bot(f), top(f), g.x + g.nx * o, g.y + g.ny * o, bot(g), top(g), -Math.sign(o), k, k, f.s, col);
    }
  };
  const line = (b, Fr, o, w, col, dash = 0, gap = 0, dz = 0.022) => {
    if (!dash) return strip(b, Fr, o - w / 2, o + w / 2, dz, 0, col);
    const per = dash + gap;
    for (let i = 0; i + 1 < Fr.length; i++) {
      const f = Fr[i], g = Fr[i + 1];
      for (let k = Math.floor(f.s / per); k * per < g.s; k++) {
        const s0 = Math.max(f.s, k * per), s1 = Math.min(g.s, k * per + dash); if (s1 - s0 < 0.05) continue;
        strip(b, [lerpF(f, g, s0), lerpF(f, g, s1)], o - w / 2, o + w / 2, dz, 0, col);
      }
    }
  };
  // ---- terreno em grade (serra, mata, margem do rio, fora do anel, praia, fundo do canal)
  function* terrain(t, B) {
    const near = Math.abs(t.x0 + TILE / 2 - riverX(t.y0 + TILE / 2)) < TILE / 2 + 90, cs = near ? 2 : 4, n = TILE / cs, n1 = n + 1;
    const type = new Int8Array(n * n), shade = new Float32Array(n * n); let any = false;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const cx = t.x0 + (i + 0.5) * cs, cy = t.y0 + (j + 0.5) * cs, u = Math.abs(cx - riverX(cy)), dc = cy - coastY(cx);
      let ty = 0;
      if (u < 19.2 && dc < BEACH.wall + 2) ty = 4;
      else if (cy > orlaY(cx) + 14.5) ty = dc < BEACH.mur ? 3 : 2;
      else { const f = faceAt(cx, cy); if (GRIDK[f.kind]) { ty = 1; shade[j * n + i] = f.kind === 'mata' || f.kind === 'fora' ? 0.82 : f.kind === 'serra' ? 0.95 : 1; } }
      type[j * n + i] = ty; if (ty) any = true;
    }
    if (!any) return;
    yield;
    const raw = new Float32Array(n1 * n1).fill(NaN), bed = new Uint8Array(n1 * n1), H = new Float32Array(n1 * n1);
    const need = new Uint8Array(n1 * n1);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (type[j * n + i]) for (let b = -1; b <= 2; b++) for (let a = -1; a <= 2; a++) { const I = i + a, J = j + b; if (I >= 0 && J >= 0 && I <= n && J <= n) need[J * n1 + I] = 1; }
    for (let J = 0; J <= n; J++) { for (let I = 0; I <= n; I++) { const v = J * n1 + I; if (!need[v]) continue; const x = t.x0 + I * cs, y = t.y0 + J * cs, u = Math.abs(x - riverX(y)); if (u < 19.2 && y - coastY(x) < BEACH.wall + 2) { raw[v] = RIVER.bed; bed[v] = 1; } else raw[v] = gz(x, y); } if (J % 25 === 24) yield; }
    // cada vértice fica no mais baixo dos vizinhos (nunca aparece por cima da via ou da calçada)
    for (let J = 0; J <= n; J++) for (let I = 0; I <= n; I++) {
      const v = J * n1 + I; if (!need[v]) continue; let h = raw[v];
      if (!bed[v]) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const I2 = I + a, J2 = J + b; if (I2 < 0 || J2 < 0 || I2 > n || J2 > n) continue; const w = J2 * n1 + I2; if (!bed[w] && raw[w] < h) h = raw[w]; }
      H[v] = h - 0.004;
    }
    const names = [null, 'grass', 'sand', 'wave', 'bed'], ids = names.map(() => null), k = [0, 1 / 6, 1 / 5, 1 / 3, 1 / 4];
    const vid = (ty, I, J, col) => {
      const m = ids[ty] || (ids[ty] = new Int32Array(n1 * n1).fill(-1)), v = J * n1 + I; if (m[v] >= 0) return m[v];
      const x = t.x0 + I * cs, y = t.y0 + J * cs, hx = (H[J * n1 + Math.min(n, I + 1)] - H[J * n1 + Math.max(0, I - 1)]) / (cs * 2), hy = (H[Math.min(n, J + 1) * n1 + I] - H[Math.max(0, J - 1) * n1 + I]) / (cs * 2), l = Math.hypot(hx, 1, hy);
      return m[v] = B(names[ty]).vert(x, y, H[v], -hx / l, 1 / l, -hy / l, x * k[ty], y * k[ty], col);
    };
    const col = new THREE.Color();
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const ty = type[j * n + i]; if (!ty) continue;
      if (ty === 1) { const h = H[j * n1 + i], gx = (H[j * n1 + i + 1] - h) / cs, gy = (H[(j + 1) * n1 + i] - h) / cs, hs = clamp(1 + (gx + gy) * 0.9 - Math.hypot(gx, gy) * 0.35, 0.6, 1.25), s = shade[j * n + i] * hs * (1 + Math.sin(i * 0.37 + j * 0.21) * 0.04); col.setRGB(s * (1 + clamp(h / 90, 0, 0.25)), s, s * (1 - clamp(h / 120, 0, 0.2))); } else col.copy(WHITE);
      const a = vid(ty, i, j, col), b = vid(ty, i + 1, j, col), c = vid(ty, i + 1, j + 1, col), d = vid(ty, i, j + 1, col);
      B(names[ty]).quad(a, b, c, d);
    }
  }
  // ---- vias
  const PK = { rua: 1, av: 1, resid: 1 };
  function road(e, sa, sb, B) {
    const K = e.K, Fr = frames(e, sa, sb);
    if (Fr.length < 2) return;
    if (e.elev) {
      const o = K.hw + 0.7, b = B('struct');
      strip(B('deck'), Fr, -o, o, 0.012, 1 / 9);
      for (const sg of [-1, 1]) side(b, Fr, sg * o, f => f.z + 0.012, f => f.z >= 4.2 ? f.z - 1.4 : -0.3);
      const hi = Fr.filter(f => f.z >= 4.2); if (hi.length > 1) strip(b, hi, -o, o, -1.4, 0.25, WHITE, true);
      const p = B('paintD');
      if (e.kind === 'expressa') {
        for (const sg of [-1, 1]) { line(p, Fr, sg * (K.med / 2 + 0.35), 0.15, PAINT_Y); line(p, Fr, sg * (K.med / 2 + K.lanes[0] * K.lw + 0.1), 0.15, PAINT_W); for (let k = 1; k < K.lanes[0]; k++) line(p, Fr, sg * (K.med / 2 + k * K.lw), 0.15, PAINT_W, 4, 8); }
        line(p, Fr, 0, 2 * o, DARK, 0.1, 31.9, 0.016);   // juntas de dilatação
      } else for (const sg of [-1, 1]) line(p, Fr, sg * (K.hw - 0.45), 0.15, PAINT_W);
      return;
    }
    const mat = K.surf === 5 ? 'cobble' : 'asph', tint = C(0xffffff, TINT[e.kind] || 1);
    strip(B(mat), Fr, -K.hw, K.hw, 0.012, mat === 'cobble' ? 1 / 2.4 : 1 / 9, tint);
    // ponte: laterais e fundo por cima do canal
    if (e.bridge) {
      const over = Fr.filter(f => Math.abs(f.x - riverX(f.y)) < 21.5), o = K.hw + K.sw + 0.7;
      if (over.length > 1) { for (const sg of [-1, 1]) side(B('struct'), over, sg * o, f => f.z + CURB, f => f.z - 0.9); strip(B('struct'), over, -o, o, -0.9, 0.25, WHITE, true); }
    }
    // canteiro central (gramado nas avenidas, concreto no anel e na beira-rio)
    if (K.med) {
      const m0 = Math.max(sa, e.tA + 2), m1 = Math.min(sb, e.L - e.tB - 2);
      if (m1 - m0 > 1) {
        const Fm = frames(e, m0, m1), hm = K.med / 2, top = e.kind === 'av' || e.kind === 'orla' ? 'grass' : 'curb';
        strip(B(top), Fm, -hm + 0.15, hm - 0.15, CURB + 0.004, 1 / 3, top === 'grass' ? C(0xffffff, 0.9) : WHITE);
        strip(B('curb'), Fm, -hm, -hm + 0.15, CURB + 0.006, 1 / 3); strip(B('curb'), Fm, hm - 0.15, hm, CURB + 0.006, 1 / 3);
        for (const sg of [-1, 1]) side(B('curb'), Fm, sg * hm, f => f.z + CURB + 0.006, f => f.z, 1 / 3);
      }
    }
    // faixas pintadas
    const p = B('paint'), k = e.kind;
    if (k === 'rua' || k === 'ind' || k === 'serra') { for (const sg of [-1, 1]) line(p, Fr, sg * 0.13, 0.1, PAINT_Y); }
    if (k === 'resid') line(p, Fr, 0, 0.12, PAINT_Y, 3, 4);
    if (k === 'serra') for (const sg of [-1, 1]) line(p, Fr, sg * (K.hw - 0.25), 0.12, PAINT_W);
    if (K.pk) for (const sg of [-1, 1]) {   // faixa de estacionamento: linha contínua e as vagas (6,4 m) marcadas até o meio-fio
      line(p, Fr, sg * (K.hw - K.pk), 0.1, PAINT_W);
      const o0 = sg > 0 ? K.hw - K.pk : -K.hw + 0.15, o1 = sg > 0 ? K.hw - 0.15 : -(K.hw - K.pk);
      for (let s = e.tA + 12 - 3.2; s <= e.L - e.tB - 12 + 3.3; s += 6.4) if (s >= sa && s <= sb) strip(p, [frameAt(e, s - 0.06), frameAt(e, s + 0.06)], o0, o1, 0.02, 0, PAINT_W);
    }
    if (K.med) for (const sg of [-1, 1]) { line(p, Fr, sg * (K.med / 2 + 0.25), 0.1, PAINT_Y); for (let q = 1; q < K.lanes[0]; q++) line(p, Fr, sg * (K.med / 2 + q * K.lw), 0.12, PAINT_W, 3, 6); if (k === 'anel') line(p, Fr, sg * (K.hw - 0.3), 0.12, PAINT_W); }
    // lombada (faixas amarelas por cima) e faixa elevada (zebra em cima)
    for (const f of e.feat) {
      if (f.s < sa || f.s > sb) continue;
      if (f.type === 'lombada') for (const d of [-1.3, -0.45, 0.45, 1.3]) { const a = frameAt(e, f.s + d - 0.18), b = frameAt(e, f.s + d + 0.18); strip(p, [a, b], -K.hw + 0.2, K.hw - 0.2, 0.024, 0, PAINT_Y); }
      else for (let o = -K.hw + 0.5; o < K.hw - 0.5; o += 1) strip(p, frames(e, f.s - f.len / 2, f.s + f.len / 2, 1), o, o + 0.5, 0.024, 0, PAINT_W);
    }
    // bueiros no meio da faixa
    if (PK[k]) for (let s = e.tA + 18 + (e.id % 5) * 7; s < e.L - e.tB - 6; s += 52) {
      if (s < sa || s > sb) continue; const f = frameAt(e, s), o = (Math.round(s) % 2 ? 1 : -1) * (K.med ? K.med / 2 + K.lw / 2 : K.lw / 2), x = f.x + f.nx * o, y = f.y + f.ny * o;
      disc(p, x, y, f.z + 0.02, 0.36, 10, IRON);
    }
  }
  const disc = (b, x, y, z, r, seg, col, jit = 0, rr = null) => { const c = b.vert(x, y, z, 0, 1, 0, 0, 0, col), k = b.v; for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2, R = r * (1 + (rr ? (rr() - 0.5) * jit : 0)); b.vert(x + Math.cos(a) * R, y + Math.sin(a) * R, z, 0, 1, 0, 0, 0, col); } for (let i = 0; i < seg; i++) b.tri(c, k + i, k + (i + 1) % seg); };
  // ---- cruzamento: o asfalto do nó, a faixa de pedestre e a linha de retenção
  function node(n, B) {
    const vila = n.ends.length && n.ends.every(p => p.e.K.surf === 5), b = B(vila ? 'cobble' : 'asph'), k = vila ? 1 / 2.4 : 1 / 9, z = n.z + 0.012;
    if (n.ends.some(p => p.e.elev && p.e.z[p.end ? p.e.z.length - 1 : 0] > 0.5)) return;
    const c = b.vert(n.x, n.y, z, 0, 1, 0, n.x * k, n.y * k), ids = n.poly.map(q => b.vert(q[0], q[1], z, 0, 1, 0, q[0] * k, q[1] * k));
    for (let i = 0; i < ids.length; i++) b.tri(c, ids[i], ids[(i + 1) % ids.length]);
    if (n.ctrl !== 'sinal' && n.ctrl !== 'pare') return;
    const p = B('paint'), zz = n.z + 0.024;
    const quad = (d0, d1, o0, o1, e, col) => { const P = [[d0, o0], [d1, o0], [d1, o1], [d0, o1]].map(([d, o]) => b2(e, d, o)); const ids = P.map(q => p.vert(q[0], q[1], zz, 0, 1, 0, 0, 0, col)); p.quad(ids[0], ids[1], ids[2], ids[3]); };
    const b2 = (e, d, o) => [n.x + e.ux * d + e.nx * o, n.y + e.uy * d + e.ny * o];
    for (const e of n.ends) {
      const hw = e.hw - 0.3, arrive = !(e.e.o.oneway && e.end === 0), oneway = !!e.e.o.oneway, med = e.e.K.med || 0;
      let d = e.trim + 0.6;
      if (n.ctrl === 'sinal' && !e.e.elev) { for (let o = -hw + 0.2; o < hw - 0.3; o += 1) quad(d, d + 3, o, o + 0.5, e, PAINT_W); d += 3.6; }
      if (arrive) quad(d, d + 0.4, oneway ? -hw : -hw, oneway ? hw : -Math.max(0.15, med / 2), e, PAINT_W);
    }
  }
  // ---- borda da quadra: calçada (com o piso dela), meio-fio e muro de arrimo quando a via está mais alta que a quadra
  function edgeSeg(f, i, B, lvl) {
    const R = f.ring, p = R[i], q = R[(i + 1) % R.length];
    if (Math.hypot(q.x - p.x, q.y - p.y) < 0.01) return;
    if (p.w > 0 || q.w > 0) {
      const b = B(p.orla ? 'wave' : 'walk'), k = 1 / 3, t0 = p.top + 0.004, t1 = q.top + 0.004;
      const a = b.vert(p.x, p.y, t0, 0, 1, 0, p.x * k, p.y * k), c = b.vert(q.x, q.y, t1, 0, 1, 0, q.x * k, q.y * k), d = b.vert(q.ix, q.iy, t1, 0, 1, 0, q.ix * k, q.iy * k), e = b.vert(p.ix, p.iy, t0, 0, 1, 0, p.ix * k, p.iy * k);
      b.quad(a, c, d, e);
      if (p.curb || q.curb) {
        const cb = B('curb'), ox = 0.16;
        cb.wall(p.x, p.y, p.z + 0.01, t0 + 0.002, q.x, q.y, q.z + 0.01, t1 + 0.002, wallOut(p, q, f), 1 / 3, 1 / 3);
        const A = cb.vert(p.x, p.y, t0 + 0.002, 0, 1, 0, 0, 0), Bq = cb.vert(q.x, q.y, t1 + 0.002, 0, 1, 0, 0, 0), Cq = cb.vert(q.x + q.nx * ox, q.y + q.ny * ox, t1 + 0.002, 0, 1, 0, 0, 0), Dq = cb.vert(p.x + p.nx * ox, p.y + p.ny * ox, t0 + 0.002, 0, 1, 0, 0, 0);
        cb.quad(A, Bq, Cq, Dq);
      }
    }
    // arrimo: calçada mais alta que o chão de dentro (ponte, anel do lado de fora)
    const lp = lvl(f, p), lq = lvl(f, q);
    if (lp > -1 && lq > -1 && (p.top - lp > 0.03 || q.top - lq > 0.03)) B(p.top - lp > 0.5 || q.top - lq > 0.5 ? 'struct' : 'curb').wall(p.ix, p.iy, lp, p.top + 0.004, q.ix, q.iy, lq, q.top + 0.004, -wallOut(p, q, f), 1 / 3, 1 / 3);
  }
  // lado de fora (para a via) de uma parede ao longo da borda p→q
  const wallOut = (p, q, f) => { const dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy) || 1, nx = dy / l, ny = -dx / l; return nx * p.nx + ny * p.ny > 0 ? -1 : 1; };
  const lvlOf = (f, p) => {
    if (f.kind === 'urb' || f.kind === 'parque' || f.kind === 'ilha' || f.kind === 'patio') return f.curb || 0;
    return gz(p.ix + p.nx * 0.8, p.iy + p.ny * 0.8);
  };
  // ---- miolo da quadra urbana: piso (praça, gramado ou pátio), com o lago do parque vazado
  function lot(f, B) {
    // piso só onde tem prédio no comércio; galpões em pátio de concreto; o resto (quintais, sobras perto do viaduto) é grama
    const lm = f.nb && !f.elevAdj ? LOTMAT[f.dist] : null, mat = f.kind === 'patio' ? 'patio' : f.kind === 'urb' && lm ? lm : 'grass', k = mat === 'pave' ? 1 / 4 : mat === 'patio' ? 1 / 9 : 1 / 6;
    const inner = f.ring.map(p => [p.ix, p.iy]), holes = [];
    if (f.kind === 'parque' && inPoly(f.poly, T.park.lake[0], T.park.lake[1])) { const [lx, ly, rx, ry] = T.park.lake, h = []; for (let i = 0; i < 64; i++) { const a = -i / 64 * Math.PI * 2; h.push([lx + Math.cos(a) * rx, ly + Math.sin(a) * ry]); } holes.push(h); }
    B(mat).poly(inner, (f.curb || 0) + 0.002, k, mat === 'grass' ? (f.dist === 'Vila Antiga' ? C(0xe8dcc0, 0.95) : C(0xffffff, f.kind === 'urb' ? 1.05 : 1)) : WHITE, holes);
  }
  // ---- canal: paredes de pedra e o cais dos dois lados
  function canal(t, B) {
    const b = B('stone'), cb = B('curb');
    for (let y = t.y0; y < t.y0 + TILE; y += 2) {
      const y1 = y + 2, xa = riverX(y), xb = riverX(y1); if (Math.max(xa, xb) + 22 < t.x0 || Math.min(xa, xb) - 22 > t.x0 + TILE) continue;
      if (y > coastY(xa) + BEACH.wall) break;
      for (const sg of [-1, 1]) {
        b.wall(xa + sg * RIVER.wall, y, RIVER.bed, CURB + 0.02, xb + sg * RIVER.wall, y1, RIVER.bed, CURB + 0.02, sg > 0 ? -1 : 1, 1 / 4, 1 / 4, y);
        const a = cb.vert(xa + sg * RIVER.wall, y, CURB + 0.02, 0, 1, 0, 0, 0), c = cb.vert(xb + sg * RIVER.wall, y1, CURB + 0.02, 0, 1, 0, 0, 0), d = cb.vert(xb + sg * 21.3, y1, CURB + 0.02, 0, 1, 0, 0, 0), e = cb.vert(xa + sg * 21.3, y, CURB + 0.02, 0, 1, 0, 0, 0);
        cb.quad(a, c, d, e);
      }
    }
  }
  // ---- muretas, guard-rails e grades (perfil puxado ao longo da linha)
  const JERSEY = [[-0.3, 0], [-0.26, 0.08], [-0.13, 0.3], [-0.1, 0.84], [0.1, 0.84], [0.13, 0.3], [0.26, 0.08], [0.3, 0]];
  function rail(rs, B) {
    const P = rs.pts; if (P.length < 2) return;
    const fr = P.map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { x: p[0], y: p[1], z: p[2], nx: -(b[1] - a[1]) / l, ny: (b[0] - a[0]) / l, s: 0 }; });
    for (let i = 1; i < fr.length; i++) fr[i].s = fr[i - 1].s + Math.hypot(fr[i].x - fr[i - 1].x, fr[i].y - fr[i - 1].y);
    const ext = (b, prof, dz = 0, col = WHITE) => {
      for (let j = 0; j + 1 < prof.length; j++) {
        const [o0, h0] = prof[j], [o1, h1] = prof[j + 1], dx = o1 - o0, dh = h1 - h0, l = Math.hypot(dx, dh) || 1, no = dh / l, nh = -dx / l;
        let pa = -1, pb = -1;
        for (const f of fr) {
          const a = b.vert(f.x + f.nx * o0, f.y + f.ny * o0, f.z + dz + h0, f.nx * no, nh, f.ny * no, f.s * 0.25, h0, col), c = b.vert(f.x + f.nx * o1, f.y + f.ny * o1, f.z + dz + h1, f.nx * no, nh, f.ny * no, f.s * 0.25, h1, col);
          if (pa >= 0) b.quad(pa, pb, c, a); pa = a; pb = c;
        }
      }
    };
    const posts = (b, every, w, h, dz = 0) => { for (let s = 0.5; s < fr[fr.length - 1].s; s += every) { let i = 0; while (i + 2 < fr.length && fr[i + 1].s < s) i++; const f = fr[i], g = fr[i + 1], t = (s - f.s) / (g.s - f.s || 1); b.box(f.x + (g.x - f.x) * t, f.y + (g.y - f.y) * t, f.z + (g.z - f.z) * t + dz - 0.3, w, w, h + 0.3, 0); } };
    if (rs.kind === 'mureta' || rs.kind === 'canteiro') ext(B('struct'), JERSEY, 0.012);
    else if (rs.kind === 'ponte') ext(B('struct'), [[-0.15, 0], [-0.15, 0.95], [0.15, 0.95], [0.15, 0]], CURB);
    else if (rs.kind === 'guard') { const b = B('metal'); ext(b, [[-0.04, 0.45], [-0.09, 0.6], [-0.04, 0.76], [0.02, 0.76], [0.02, 0.45], [-0.04, 0.45]]); if (!low) posts(b, 2, 0.1, 0.72); }
    else { const b = B('metal'); ext(b, [[-0.03, 1.0], [-0.03, 1.06], [0.03, 1.06], [0.03, 1.0], [-0.03, 1.0]], CURB); ext(b, [[-0.02, 0.5], [-0.02, 0.54], [0.02, 0.54], [0.02, 0.5], [-0.02, 0.5]], CURB); if (!low) posts(b, 1.6, 0.05, 1.03, CURB); }
  }
  // ---- pilar com o capitel que segura a laje
  function pillar(p, B) {
    const e = E[p.e], b = B('struct'), top = p.z - 1.4, cap = 1.1, wl = e.kind === 'expressa' ? 2 * e.K.hw - 2 : 2 * e.K.hw - 1;
    cyl(b, p.x, p.y, -0.3, top - cap, p.r, p.r, low ? 8 : 14, WHITE, false);
    b.box(p.x, p.y, top - cap, 1.9, wl, cap, p.a, WHITE, 0.25, false, true);
  }
  return { terrain, road, node, edgeSeg, lot, canal, rail, pillar, lvlOf, frameAt, gz, cyl };
}
// ponto dentro do polígono
function inPoly(P, x, y) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }

// ---------------------------------------------------------------- prédios, casas, sobrados, galpões e muros
const FAC = [0xd8d0c2, 0xbcc3c8, 0xe6e0d4, 0xa8a295, 0xcdb79b, 0x96a3ad, 0xdfd5bc, 0xaab8b4, 0xc8b0a8, 0x8f9a9e];
const GLASS = [0xbfd3e0, 0xa9c4bf, 0xd8c8a8, 0x9fb0c8, 0xc0c0c8];
const HOUSE = [0xf2e8d4, 0xe8d6b8, 0xd2e2e4, 0xf3d8cb, 0xdbe4c9, 0xffffff, 0xeacba2, 0xe2d0e2];
const VILA = [0xe8b04a, 0x5f8fbf, 0xe08a8a, 0x8fbf8a, 0xf2e2a0, 0xf6f2ea, 0xc8743a, 0x9a7fbf];
const ROOFC = [0xb05a34, 0x8f4428, 0x6a6e74, 0x4a4d52, 0xa8643c];
const SHOPD = { 'Centro': 1, 'Bairro Sul': 1, 'Bairro do Mar': 1 };
function makeHouses(T, low) {
  const Z0 = 0.13;
  // parede de fachada com uv por andar: u em metros/uw (a partir de u0), v = (z - vb)/vh
  const fwall = (b, A, Bp, z0, z1, ox, oy, uw, vb, vh, u0, col) => {
    const L = Math.hypot(Bp[0] - A[0], Bp[1] - A[1]) || 1; let nx = (Bp[1] - A[1]) / L, ny = -(Bp[0] - A[0]) / L; if (nx * ox + ny * oy < 0) { nx = -nx; ny = -ny; }
    const a = b.vert(A[0], A[1], z0, nx, 0, ny, u0 / uw, (z0 - vb) / vh, col), c = b.vert(Bp[0], Bp[1], z0, nx, 0, ny, (u0 + L) / uw, (z0 - vb) / vh, col);
    const d = b.vert(A[0], A[1], z1, nx, 0, ny, u0 / uw, (z1 - vb) / vh, col), e = b.vert(Bp[0], Bp[1], z1, nx, 0, ny, (u0 + L) / uw, (z1 - vb) / vh, col);
    b.quad(a, c, e, d); return L;
  };
  const rect = (x, y, w, d, a) => { const co = Math.cos(a), si = Math.sin(a), hw = w / 2, hd = d / 2; return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([u, v]) => [x + u * co - v * si, y + u * si + v * co]); };
  // caixa de fachada: 4 paredes (de z0 a z1) com o mesmo material
  const shell = (b, P, cx, cy, z0, z1, uw, vb, vh, u0, col) => { let u = u0; for (let i = 0; i < 4; i++) { const A = P[i], Bp = P[(i + 1) % 4]; u += fwall(b, A, Bp, z0, z1, (A[0] + Bp[0]) / 2 - cx, (A[1] + Bp[1]) / 2 - cy, uw, vb, vh, u, col); } };
  // telhado de quatro águas (cumeeira no lado comprido), beiral de 0,5 m
  const hip = (b, x, y, w, d, a, z, rise, col) => {
    const long = w >= d, W2 = w / 2 + 0.5, D2 = d / 2 + 0.5, co = Math.cos(a), si = Math.sin(a), P = (u, v, h) => [x + u * co - v * si, y + u * si + v * co, z + h];
    const r = Math.min(W2, D2), ridge = long ? [P(-W2 + r, 0, rise), P(W2 - r, 0, rise)] : [P(0, -D2 + r, rise), P(0, D2 - r, rise)];
    const c = [P(-W2, -D2, 0), P(W2, -D2, 0), P(W2, D2, 0), P(-W2, D2, 0)];
    const face = (pts) => { const [p0, p1, p2] = pts, ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2], vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; } const l = Math.hypot(nx, ny, nz); const ids = pts.map(q => b.vert(q[0], q[1], q[2], nx / l, nz / l, ny / l, q[0] * 0.5 + q[2] * 0.3, q[1] * 0.5 + q[2] * 0.3, col)); for (let i = 1; i + 1 < ids.length; i++) b.tri(ids[0], ids[i], ids[i + 1]); };
    if (long) { face([c[0], c[1], ridge[1], ridge[0]]); face([c[2], c[3], ridge[0], ridge[1]]); face([c[1], c[2], ridge[1]]); face([c[3], c[0], ridge[0]]); }
    else { face([c[1], c[2], ridge[1], ridge[0]]); face([c[3], c[0], ridge[0], ridge[1]]); face([c[0], c[1], ridge[0]]); face([c[2], c[3], ridge[1]]); }
    // forro do beiral (de baixo)
    const ids = c.map(q => b.vert(q[0], q[1], q[2], 0, -1, 0, 0, 0, col)); b.tri(ids[0], ids[2], ids[1]); b.tri(ids[0], ids[3], ids[2]);
  };
  const rooftop = (b, x, y, w, d, a, z, r, many) => {   // casa de máquinas, ar-condicionado, caixa d'água
    const co = Math.cos(a), si = Math.sin(a), n = many ? 2 + Math.floor(r() * 3) : 1 + Math.floor(r() * 2);
    for (let q = 0; q < n; q++) { const bw = 1.6 + r() * 4, bd = 1.6 + r() * 3.5, bh = 1 + r() * 2.4, u = (r() - 0.5) * Math.max(0, w - bw - 3), v = (r() - 0.5) * Math.max(0, d - bd - 3); b.box(x + u * co - v * si, y + u * si + v * co, z, bw, bd, bh, a, C(r() < 0.5 ? 0x8d8f91 : 0x6e7276)); }
  };
  function building(bd, B, r) {
    const { x, y, a, w, d, h, k } = bd;
    if (k === 'casa') return house(bd, B, r);
    if (k === 'sobrado') return sobrado(bd, B, r);
    if (k === 'galpao') return galpao(bd, B, r);
    if (k === 'cont') return container(bd, B, r);
    // torre ou prédio
    const style = k === 'torre' ? (bd.c < 0.55 ? 'glass' : 'conc2') : bd.dist === 'Bairro do Mar' ? (bd.c < 0.7 ? 'resi' : 'conc2') : bd.c < 0.45 ? 'resi' : bd.c < 0.72 ? 'conc2' : 'brick';
    const col = style === 'glass' ? C(GLASS[bd.s % GLASS.length]) : style === 'brick' ? C(0xffffff, 0.9 + (bd.s % 7) * 0.03) : C(FAC[bd.s % FAC.length]);
    const vh = style === 'glass' ? 14.4 : 12.8, shop = SHOPD[bd.dist] && bd.s % 3 !== 0 ? 4.4 : 0, u0 = (bd.s % 4) * 3, P = rect(x, y, w, d, a);
    const set = k === 'torre' && h > 48 && w > 16 && d > 16 && bd.s % 2 === 0, h1 = set ? Math.round(h * 0.62 / 3.6) * 3.6 : h;
    if (shop) shell(B('shop'), P, x, y, Z0, Z0 + shop, 12, Z0, 4.4, u0, C(0xffffff));
    shell(B(style), P, x, y, Z0 + shop, Z0 + h1, 12, Z0 + shop, vh, u0, col);
    const cap = (Q, z, ww, dd) => {   // laje, platibanda e as coisas em cima
      B('roof').cap(Q, z, 1, 0.25, C(0xffffff, 0.85 + (bd.s % 5) * 0.05));
      const pb = B('plain'), pc = C(style === 'glass' ? 0x9aa3aa : FAC[(bd.s + 3) % FAC.length]);
      for (let i = 0; i < 4; i++) { const A = Q[i], Bp = Q[(i + 1) % 4]; pb.wallN(A, Bp, z, z + 0.9, (A[0] + Bp[0]) / 2 - x, (A[1] + Bp[1]) / 2 - y, 0.5, 0, pc); pb.wallN(A, Bp, z, z + 0.9, x - (A[0] + Bp[0]) / 2, y - (A[1] + Bp[1]) / 2, 0.5, 0, pc); }
      if (!low) rooftop(pb, x, y, ww, dd, a, z, r, k === 'torre');
      if (!low && k === 'predio' && bd.s % 2) cyl(pb, x + (ww / 2 - 2.5) * Math.cos(a), y + (ww / 2 - 2.5) * Math.sin(a), z, z + 2.4, 1.1, 1.1, 10, C(0x5b7aa0));
    };
    if (set) { const P2 = rect(x, y, w - 6, d - 6, a); cap(P, Z0 + h1, w, d); shell(B(style), P2, x, y, Z0 + h1, Z0 + h, 12, Z0 + shop, vh, u0, col); cap(P2, Z0 + h, w - 6, d - 6); }
    else cap(P, Z0 + h, w, d);
  }
  function house(bd, B, r) {
    const { x, y, a, w, d, h } = bd, col = C(HOUSE[bd.s % HOUSE.length]), P = rect(x, y, w, d, a), wh = h < 5 ? 3 : 5.8;
    shell(B('house'), P, x, y, Z0, Z0 + wh, 4, Z0, 3, bd.s % 4, col);
    hip(B('tile'), x, y, w, d, a, Z0 + wh, 0.32 * Math.min(w, d) + 0.4, C(ROOFC[(bd.s >> 2) % ROOFC.length]));
    const co = Math.cos(a), si = Math.sin(a), f = (u, v) => [x + u * co - v * si, y + u * si + v * co], pl = B('plain');
    const [dx, dy] = f(-w * 0.25, -d / 2 - 0.04); pl.box(dx, dy, Z0, 1.1, 0.1, 2.15, a, C(0x5b3b25));   // porta
    if (w > 11) { const [gx, gy] = f(w * 0.22, -d / 2 - 0.04); pl.box(gx, gy, Z0, 2.8, 0.1, 2.3, a, C(0xb8bcc0)); }   // garagem
    if (!low && bd.s % 5 === 0) { const [cx, cy] = f(w * 0.3, d * 0.1); pl.box(cx, cy, Z0 + wh, 0.7, 0.7, 0.32 * Math.min(w, d) + 1.6, a, C(0x9c6a52)); }
  }
  function sobrado(bd, B, r) {
    const { x, y, a, w, d, h } = bd, col = C(VILA[bd.s % VILA.length]), P = rect(x, y, w, d, a);
    shell(B('sob'), P, x, y, Z0, Z0 + h, 3, Z0, 6.8, 0, col);
    hip(B('tile'), x, y + 0, w - 1, d - 1, a, Z0 + h, 1.4, C(ROOFC[bd.s % 2]));
    const co = Math.cos(a), si = Math.sin(a), f = (u, v) => [x + u * co - v * si, y + u * si + v * co], pl = B('plain');
    const [px, py] = f(0, -d / 2 + 0.1); pl.box(px, py, Z0 + h - 0.1, w + 0.02, 0.25, 1.2, a, col.clone().multiplyScalar(0.95));   // platibanda
    const [cx2, cy2] = f(0, -d / 2 - 0.05); pl.box(cx2, cy2, Z0 + h - 0.2, w + 0.1, 0.25, 0.14, a, C(0xf4f1ea));   // cornija
    const [dx, dy] = f((bd.s % 2 ? -1 : 1) * w * 0.28, -d / 2 - 0.03); pl.box(dx, dy, Z0, 1.2, 0.08, 2.5, a, C(bd.s % 3 ? 0x3e5e46 : 0x6b3e26));
  }
  // contêineres empilhados (cada um com uma cor; a textura de chapa ondulada é a do galpão)
  const CONT = [0x9c3b2a, 0x2f5f8f, 0x3d7a4a, 0xd8d6cf, 0xd07a2a, 0x6b6f75, 0x8a2d3b, 0x2a7f86];
  function container(bd, B, r) {
    const { x, y, a, w, d } = bd, b = B('galp');
    for (let i = 0; i < bd.n; i++) b.box(x, y, Z0 + i * 2.6, w, d, 2.56, a, C(CONT[(bd.s >> (i * 3)) % CONT.length], 0.85 + r() * 0.2), 0.3, true, false);
  }
  function galpao(bd, B, r) {
    const { x, y, a, w, d, h } = bd, col = C([0xd6dade, 0xb9c4cc, 0xc9cfc4, 0xaab4be][bd.s % 4]), P = rect(x, y, w, d, a);
    shell(B('galp'), P, x, y, Z0, Z0 + h, 6, Z0, 6, 0, col);
    hip(B('galp'), x, y, w + 0.6, d + 0.6, a, Z0 + h, 0.1 * Math.min(w, d), col.clone().multiplyScalar(0.8));
    const co = Math.cos(a), si = Math.sin(a), [px, py] = [x + (w * 0.2) * co + (d / 2 + 0.06) * si, y + (w * 0.2) * si - (d / 2 + 0.06) * co];
    B('plain').box(px, py, Z0, Math.min(7, w * 0.4), 0.12, Math.min(5.2, h - 0.8), a, C(0x4a5058));
  }
  function muro(m, B) {
    const L = Math.hypot(m.x1 - m.x0, m.y1 - m.y0), ux = (m.x1 - m.x0) / L, uy = (m.y1 - m.y0) / L, a = Math.atan2(uy, ux), g0 = L * m.gate - 1.7, g1 = L * m.gate + 1.7, col = C(HOUSE[Math.floor(m.c * HOUSE.length)]).multiplyScalar(0.95);
    for (const [p, q] of [[0, g0], [g1, L]]) if (q - p > 0.3) B('plain').box(m.x0 + ux * (p + q) / 2, m.y0 + uy * (p + q) / 2, Z0, q - p, 0.2, 1.8, a, col);
    B('metal').box(m.x0 + ux * (g0 + g1) / 2, m.y0 + uy * (g0 + g1) / 2, Z0, g1 - g0 - 0.1, 0.06, 1.6, a);
  }
  return { building, muro, rect };
}

// ---------------------------------------------------------------- a cidade: blocos sob demanda, água, chafariz, barcos, postes acesos
export function buildCity4(W, T, helpers) {
  const S = W.scene, th = W.theme, night = !!th.lamps, Q = W.Q, low = Q.r < 2, t0 = performance.now();
  for (const o of T.obstacles) if (o.dead) { o.dead = false; if (o.src) o.src.broken = false; }   // (corrida nova: cenário inteiro de novo)
  const X = textures(W, helpers), M = materials(W, X), PG = protos(low);
  if (!low) PG.crown0 = helpers.crownGeo(Q.r >= 3 ? 1 : 0); PG.crown0.userData.shared = true;   // (copa: 320 triângulos no Alto e Ultra, 80 no Médio, 20 no Baixo)
  if (!T.graph.ringed) { rings(T); T.graph.ringed = true; }
  for (const f of T.faces) if (f.ring && f.ring.some(p => T.ground(p.x - p.nx * 2.5, p.y - p.ny * 2.5, 60) > 3)) f.elevAdj = true;   // quadra encostada no viaduto: grama
  for (const f of T.faces) f.nb = 0;
  { const { TW, TS } = T.terrain; for (const b of T.buildings) { const f = T.faces[T.faceAt[Math.floor(b.y / TS) * TW + Math.floor(b.x / TS)]]; if (f) f.nb = (f.nb || 0) + 1; } }
  const H = makeBuilder(W, T, M, PG), HS = makeHouses(T, low), G = T.graph, E = G.edges, N = G.nodes, P = T.props;
  const MAT = { grass: [M.grass, 'g'], sand: [M.sand, 'g'], wave: [M.wave, 'g'], bed: [M.dirt, 'g'], asph: [M.asph, 'g'], cobble: [M.cobble, 'g'], patio: [M.patio, 'g'], deck: [M.deck, 'd'],
    walk: [M.walk, 'g'], curb: [M.curb, 'g'], pave: [M.pave, 'g'], paint: [M.paint, 'g'], paintD: [M.paintD, 'd'], struct: [M.struct, 's'], stone: [M.stone, 's'], metal: [M.metal, 's'], plain: [M.plain, 's'],
    glass: [M.glass, 's'], conc2: [M.conc2, 's'], brick: [M.brick, 's'], resi: [M.resi, 's'], shop: [M.shop, 's'], galp: [M.galp, 's'], house: [M.house, 's'], sob: [M.sob, 's'], roof: [M.roof, 's'], tile: [M.tile, 's'] };

  // ------------------------------------------------ o que vai em cada bloco
  const tiles = Array.from({ length: NX * NY }, (_, i) => ({ i, x0: (i % NX) * TILE, y0: Math.floor(i / NX) * TILE, edges: [], nodes: [], segs: [], faces: [], rails: [], pil: [], B: [], muros: [], lamps: [], deck: [], lights: [], stops: [], trees: [], parked: [], benches: [], holes: [], group: null, sig: null }));
  const at = (x, y) => tiles[tileOf(x, y)];
  for (const e of E) {
    const s0 = e.tA, s1 = e.L - e.tB; if (s1 - s0 < 0.05) continue;
    const Sx = [s0, ...Array.from(e.S).filter(s => s > s0 && s < s1), s1]; let cur = -1, st = s0;
    for (let k = 0; k + 1 < Sx.length; k++) { const q = T.edgeAt(e, (Sx[k] + Sx[k + 1]) / 2), ti = tileOf(q.x, q.y); if (ti !== cur) { if (cur >= 0) tiles[cur].edges.push([e, st, Sx[k]]); cur = ti; st = Sx[k]; } }
    if (cur >= 0) tiles[cur].edges.push([e, st, s1]);
  }
  for (const n of N) if (n.poly) at(n.x, n.y).nodes.push(n);
  for (const f of T.faces) {
    const R = f.ring; for (let i = 0; i < R.length; i++) { const q = R[(i + 1) % R.length]; at((R[i].x + q.x) / 2, (R[i].y + q.y) / 2).segs.push([f, i]); }
    if (f.kind === 'urb' || f.kind === 'patio' || f.kind === 'parque' || f.kind === 'ilha') at(f.cx, f.cy).faces.push(f);
  }
  for (const rs of T.rails) {   // cada pedaço de muro no bloco do seu meio
    let cur = null, ct = -1;
    for (let i = 0; i + 1 < rs.pts.length; i++) { const a = rs.pts[i], b = rs.pts[i + 1], ti = tileOf((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); if (ti !== ct) { cur = { kind: rs.kind, pts: [a] }; tiles[ti].rails.push(cur); ct = ti; } cur.pts.push(b); }
  }
  for (const p of T.pillars) at(p.x, p.y).pil.push(p);
  for (const b of T.buildings) at(b.x, b.y).B.push(b);
  for (const m of T.muros) at(m.x0, m.y0).muros.push(m);
  for (const l of P.lamps) at(l.x, l.y).lamps.push(l);
  for (const l of P.deckLamps) at(l.x, l.y).deck.push(l);
  for (const l of P.lights) at(l.x, l.y).lights.push(l);
  for (const l of P.stops) at(l.x, l.y).stops.push(l);
  for (const t of P.trees) at(t[0], t[1]).trees.push(t);
  for (const p of P.parked) at(p.x, p.y).parked.push(p);
  for (const b of P.benches) at(b.x, b.y).benches.push(b);
  for (const h of P.holes) at(h[0], h[1]).holes.push(h);

  // ------------------------------------------------ objetos repetidos de um bloco (instâncias)
  const M4 = new THREE.Matrix4(), QQ = new THREE.Quaternion(), V = new THREE.Vector3(), SC = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  const mat4 = (x, y, z, a, sx = 1, sy = 1, sz = 1) => M4.compose(V.set(x, z, y), QQ.setFromAxisAngle(UP, -a), SC.set(sx, sy, sz));
  // (cada objeto guarda onde foi desenhado (_ins: [desenho, índice]) para sumir quando quebra; o quebrado já nasce sumido)
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), srcOf = o => Array.isArray(o) && o[3] && typeof o[3] === 'object' ? o[3] : o;
  const inst = (g, geo, mat, list, fn, shadow = true) => { if (!list.length) return null; const m = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((o, i) => { fn(o, i, m); const q = srcOf(o); if (q._ins) q._ins.push([m, i]); if (q.broken) m.setMatrixAt(i, ZERO); }); m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.castShadow = false; if (shadow && !low && SHI) SHI.push(m); m.receiveShadow = !low; m.computeBoundingSphere(); g.add(m); return m; };
  let SHI = null;   // objetos repetidos do bloco que fazem sombra (vão para a sombra do bloco)
  const LC = [C(0xff2a1a), C(0xffb31a), C(0x22ff77)];
  function props(t, g) {
    const gz = H.gz;
    for (const L of [t.lamps, t.lights, t.stops, t.trees, t.benches]) for (const o of L) o._ins = [];
    inst(g, PG.pole, M.metal, t.lamps, (l, i, m) => m.setMatrixAt(i, mat4(l.x, l.y, l.z, l.a)));
    inst(g, PG.head, M.lampHead, t.lamps, (l, i, m) => m.setMatrixAt(i, mat4(l.x, l.y, l.z, l.a)), false);
    const dm = t.deck.filter(l => l.mid), ds = t.deck.filter(l => !l.mid);
    inst(g, PG.pole2, M.metal, dm, (l, i, m) => m.setMatrixAt(i, mat4(l.x, l.y, l.z + 0.84, l.a + Math.PI / 2)));
    inst(g, PG.head2, M.lampHead, dm, (l, i, m) => m.setMatrixAt(i, mat4(l.x, l.y, l.z + 0.84, l.a + Math.PI / 2)), false);
    inst(g, PG.pole, M.metal, ds, (l, i, m) => m.setMatrixAt(i, mat4(l.x, l.y, l.z + 0.84, l.a)));
    inst(g, PG.head, M.lampHead, ds, (l, i, m) => m.setMatrixAt(i, mat4(l.x, l.y, l.z + 0.84, l.a)), false);
    // semáforos: coluna, braço sobre a pista, uma caixa pendurada no braço e outra na coluna, três lentes em cada
    const L = t.lights;
    if (L.length) {
      inst(g, PG.tlPole, M.dark, L, (l, i, m) => m.setMatrixAt(i, mat4(l.x, l.y, l.z, 0)));
      inst(g, PG.tlArm, M.dark, L, (l, i, m) => m.setMatrixAt(i, mat4(l.x, l.y, l.z, l.a + Math.PI / 2, l.arm, 1, 1)));
      const heads = []; for (const l of L) { const nx = -Math.sin(l.a), ny = Math.cos(l.a); heads.push([l.x + nx * l.arm, l.y + ny * l.arm, l.z + 5.0, l], [l.x + nx * 0.26, l.y + ny * 0.26, l.z + 3.0, l]); }
      inst(g, PG.tlBox, M.dark, heads, (h, i, m) => m.setMatrixAt(i, mat4(h[0], h[1], h[2], h[3].a)));
      const lens = inst(g, PG.tlLens, M.lens, heads.flatMap(h => LENS.map(dz => [h[0], h[1], h[2] + dz, h[3]])), (h, i, m) => { m.setMatrixAt(i, mat4(h[0], h[1], h[2], h[3].a)); m.setColorAt(i, LC[i % 3]); }, false);
      const top = inst(g, PG.tlTop, M.lens, heads, (h, i, m) => { m.setMatrixAt(i, mat4(h[0], h[1], h[2], h[3].a)); m.setColorAt(i, LC[2]); }, false);
      t.sig = { mesh: lens, top, list: heads.map(h => h[3]), st: new Int8Array(heads.length).fill(-1) };
    }
    inst(g, PG.stopPole, M.metal, t.stops, (l, i, m) => m.setMatrixAt(i, mat4(l.x, l.y, l.z, l.a)));
    inst(g, PG.stopPlate, M.pare, t.stops, (l, i, m) => m.setMatrixAt(i, mat4(l.x, l.y, l.z, l.a)), false);
    // árvores (copa com cor de cada uma; no outono algumas amareladas)
    const tr = [[], [], []]; for (const x of t.trees) tr[x[3] || 0].push(x);
    const autumn = T.theme === 'ctarde', rr = rngf(t.i * 97 + 5), rot = new THREE.Euler(), sc = s => (night ? 0.75 : 1);
    const z = tr.map(L => L.map(x => gz(x[0], x[1])));
    inst(g, PG.crown0, M.crown, tr[0], (x, i, m) => { M4.compose(V.set(x[0], z[0][i] + 3.6 * x[2], x[1]), QQ.setFromEuler(rot.set(rr(), rr() * 6, rr())), SC.set(x[2], x[2] * 1.2, x[2])); m.setMatrixAt(i, M4); m.setColorAt(i, autumn && rr() < 0.3 ? col.setHSL(0.07 + rr() * 0.05, 0.55, 0.3) : col.setHSL(0.24 + rr() * 0.08, 0.42 + rr() * 0.18, (0.17 + rr() * 0.09) * sc())); });
    inst(g, PG.trunk, M.bark, tr[0].concat(tr[1]), (x, i, m) => { const zz = i < tr[0].length ? z[0][i] : z[1][i - tr[0].length]; m.setMatrixAt(i, mat4(x[0], x[1], zz, 0, x[2], x[2] * (i < tr[0].length ? 1 : 0.8), x[2])); });
    inst(g, PG.crown1, M.crown, tr[1], (x, i, m) => { m.setMatrixAt(i, mat4(x[0], x[1], z[1][i], rr() * 6, x[2], x[2] * 1.1, x[2])); m.setColorAt(i, col.setHSL(0.3 + rr() * 0.06, 0.35 + rr() * 0.15, (0.13 + rr() * 0.06) * sc())); });
    inst(g, PG.palmTrunk, M.bark, tr[2], (x, i, m) => m.setMatrixAt(i, mat4(x[0], x[1], z[2][i], 0, x[2], 7 * x[2], x[2])));
    inst(g, PG.crown2, M.palm, tr[2], (x, i, m) => { m.setMatrixAt(i, mat4(x[0], x[1], z[2][i] + 7 * x[2], rr() * 6, x[2], x[2], x[2])); m.setColorAt(i, col.setHSL(0.22 + rr() * 0.05, 0.45, (0.24 + rr() * 0.06) * sc())); });
    inst(g, PG.bench, M.wood, t.benches, (b, i, m) => m.setMatrixAt(i, mat4(b.x, b.y, 0.15, b.a)));
  }

  // ------------------------------------------------ um bloco
  function* buildTile(t) {
    const bufs = new Map(), B = name => { let b = bufs.get(name); if (!b) bufs.set(name, b = new Buf(true)); return b; };
    yield* H.terrain(t, B);
    for (const [e, sa, sb] of t.edges) { H.road(e, sa, sb, B); yield; }
    for (const n of t.nodes) H.node(n, B);
    for (const [f, i] of t.segs) H.edgeSeg(f, i, B, H.lvlOf);
    yield;
    for (const f of t.faces) { H.lot(f, B); yield; }
    H.canal(t, B); for (const rs of t.rails) H.rail(rs, B); for (const p of t.pil) H.pillar(p, B);
    for (const h of t.holes) { const p = B('paint'), zz = H.gz(h[0] + h[2] + 0.4, h[1]) + 0.02, rr = rngf(Math.floor(h[0] * 7 + h[1] * 13)); diskJ(p, h[0], h[1], zz, h[2] * 1.15, 9, RIM, 0.35, rr); diskJ(p, h[0], h[1], zz + 0.002, h[2] * 0.85, 9, HOLE, 0.4, rr); }
    yield;
    let c = 0; for (const b of t.B) { HS.building(b, B, rngf(b.s + 1)); if (++c % 6 === 0) yield; }
    for (const m of t.muros) HS.muro(m, B);
    yield;
    const g = new THREE.Group(); g.name = 'bloco' + t.i; const cast = [];
    for (const [name, b] of bufs) {
      if (b.empty) continue; const [mat, fl] = MAT[name], m = new THREE.Mesh(b.geo(), mat);
      m.receiveShadow = true; m.castShadow = false; if (fl !== 's') m.userData.ground = true; if (fl === 'd') m.userData.deck = true;
      m.renderOrder = fl === 'g' ? 1 : 0;   // chão por último: o que fica em cima (prédio, árvore, carro) já tampou
      if ((fl === 's' || fl === 'd') && name !== 'paintD') cast.push([b.p, b.i, mat.side === THREE.FrontSide ? 0 : 1]);
      g.add(m);
    }
    SHI = []; props(t, g); const ins = SHI; SHI = null;
    yield;
    if (!low) shadowChunks(t, g, cast, ins);
    return g;
  }
  // sombra do bloco: tudo o que projeta sombra (prédios, viaduto, postes, árvores, carros parados) junto, em pedaços
  // de 50 m — um desenho por pedaço, só na passada da sombra (antes era um por material e por objeto repetido)
  const CS = 50, CN = TILE / CS, SM4 = new THREE.Matrix4(), SV = new THREE.Vector3();
  function shadowChunks(t, g, cast, ins) {
    const C = new Map(), add = chunkAdd(t, C);
    for (const [p, i, side] of cast) add(p, i, side);
    for (const ch of C.values()) { ch.np = ch.p.length; ch.ni = ch.i.length; }   // (fim da parte fixa: os objetos repetidos podem ser refeitos)
    insChunks(ins, add);
    const sg = new THREE.Group(); sg.visible = false; g.add(sg); g.userData.sg = sg; g.userData.ins = ins;   // só aparece na passada da sombra
    for (const [k, ch] of C) {
      const m = new THREE.Mesh(chunkGeo(ch), SHADOW_MATS[k & 1]); m.castShadow = true; m.receiveShadow = false; m.name = 'sombra'; m.userData.ch = [k, ch.np ?? 0, ch.ni ?? 0]; sg.add(m);
    }
  }
  function chunkAdd(t, C) {
    return (pos, idx, side) => {
      const nv = pos.length / 3, rk = new Int32Array(nv).fill(-1), ri = new Int32Array(nv);
      let ch = null, kc = -1;
      const put = v => { if (rk[v] !== kc) { rk[v] = kc; ri[v] = ch.p.length / 3; ch.p.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); } ch.i.push(ri[v]); };
      for (let q = 0; q < idx.length; q += 3) {
        const a = idx[q], b = idx[q + 1], c = idx[q + 2], cx = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3, cy = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
        const k = (clamp(Math.floor((cx - t.x0) / CS), 0, CN - 1) + clamp(Math.floor((cy - t.y0) / CS), 0, CN - 1) * CN) * 2 + side;
        if (k !== kc) { kc = k; ch = C.get(k); if (!ch) C.set(k, ch = { p: [], i: [] }); }
        put(a); put(b); put(c);
      }
    };
  }
  function chunkGeo(ch) {
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(ch.p, 3));
    geo.setIndex(ch.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(ch.i, 1) : new THREE.Uint16BufferAttribute(ch.i, 1)); geo.computeBoundingSphere(); return geo;
  }
  // sombra refeita (algo quebrou): a parte fixa de cada pedaço fica, os objetos repetidos entram de novo (o quebrado não)
  function reshadow(t) {
    const g = t.group, sg = g && g.userData.sg; if (!sg) return;
    const C = new Map(), byK = new Map();
    for (const m of sg.children) { const [k, np, ni] = m.userData.ch, a = m.geometry; byK.set(k, m); C.set(k, { p: Array.from(a.attributes.position.array.subarray(0, np)), i: Array.from(a.index.array.subarray(0, ni)), np, ni }); }
    insChunks(g.userData.ins, chunkAdd(t, C));
    for (const [k, ch] of C) {
      let m = byK.get(k);
      if (!m) { m = new THREE.Mesh(undefined, SHADOW_MATS[k & 1]); m.castShadow = true; m.name = 'sombra'; m.userData.ch = [k, 0, 0]; m.matrixAutoUpdate = false; sg.add(m); }
      else m.geometry.dispose();
      m.geometry = chunkGeo(ch);
    }
  }
  function insChunks(ins, add) {
    for (const m of ins) {
      const geo = m.geometry, pa = geo.attributes.position, n = pa.count, side = m.material.side === THREE.FrontSide ? 0 : 1, tmp = new Float32Array(n * 3);
      const idx = geo.index ? geo.index.array : Uint32Array.from({ length: n }, (_, k) => k), flip = [];
      for (let k = 0; k < m.count; k++) {
        SM4.fromArray(m.instanceMatrix.array, k * 16); const det = SM4.determinant(); if (det === 0) continue;   // (quebrado)
        for (let v = 0; v < n; v++) { SV.fromBufferAttribute(pa, v).applyMatrix4(SM4); tmp[v * 3] = SV.x; tmp[v * 3 + 1] = SV.y; tmp[v * 3 + 2] = SV.z; }
        if (det < 0) { if (!flip.length) for (let q = 0; q < idx.length; q += 3) flip.push(idx[q], idx[q + 2], idx[q + 1]); add(tmp, flip, side); } else add(tmp, idx, side);
      }
    }
  }
  const diskJ = (b, x, y, z, r, seg, cl, jit, rr) => { const c0 = b.vert(x, y, z, 0, 1, 0, 0, 0, cl), k = b.v; for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2, R = r * (1 + (rr() - 0.5) * jit); b.vert(x + Math.cos(a) * R, y + Math.sin(a) * R, z, 0, 1, 0, 0, 0, cl); } for (let i = 0; i < seg; i++) b.tri(c0, k + i, k + (i + 1) % seg); };

  // ------------------------------------------------ água: mar, canal e lago; chafariz da rotatória; barcos; letreiros
  const fx = { t: 0, jets: [], boats: [], tiles, built: new Set(), gen: null, genT: null, sigT: 0, ms: 0 };
  {
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(CW + 3000, 1500), M.water); sea.rotation.x = -Math.PI / 2; sea.position.set(CW / 2, BEACH.sea, 2200 + 750); S.add(sea);
    X.water.repeat.set(60, 30); fx.water = X.water;
    const cb = new Buf(); for (let y = -60; y < CH; y += 8) { const y1 = y + 8, xa = riverX(y), xb = riverX(y1); const a = cb.vert(xa - 17.05, y, -0.95, 0, 1, 0, (xa - 17) / 24, y / 24), b = cb.vert(xa + 17.05, y, -0.95, 0, 1, 0, (xa + 17) / 24, y / 24), c = cb.vert(xb + 17.05, y1, -0.95, 0, 1, 0, (xb + 17) / 24, y1 / 24), d = cb.vert(xb - 17.05, y1, -0.95, 0, 1, 0, (xb - 17) / 24, y1 / 24); cb.quad(a, b, c, d); if (y > coastY(xa) + BEACH.wall + 20) break; }
    S.add(new THREE.Mesh(cb.geo(), M.water));
    // lago: fundo, margem de pedra e a água
    const [lx, ly, rx, ry] = T.park.lake, lb = new Buf(true), ring = [];
    for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2; ring.push([lx + Math.cos(a) * rx, ly + Math.sin(a) * ry]); }
    lb.poly(ring, -0.9, 0.2, C(0x5a5040));
    const sb = new Buf(true); for (let i = 0; i < 72; i++) { const p = ring[i], q = ring[(i + 1) % 72]; sb.wallN(p, q, -0.9, 0.2, lx - (p[0] + q[0]) / 2, ly - (p[1] + q[1]) / 2, 0.3, i * 9, WHITE); const k2 = 1.06, a = sb.vert(p[0], p[1], 0.2, 0, 1, 0, 0, 0), b = sb.vert(q[0], q[1], 0.2, 0, 1, 0, 0, 0), c = sb.vert(lx + (q[0] - lx) * k2, ly + (q[1] - ly) * k2, 0.2, 0, 1, 0, 0, 0), d = sb.vert(lx + (p[0] - lx) * k2, ly + (p[1] - ly) * k2, 0.2, 0, 1, 0, 0, 0); sb.quad(a, b, c, d); }
    const lbm = new THREE.Mesh(lb.geo(), M.dirt), sbm = new THREE.Mesh(sb.geo(), M.stone); lbm.receiveShadow = sbm.receiveShadow = true; lbm.userData.ground = true;
    const lw = new Buf(); lw.poly(ring, -0.22, 0.05); S.add(lbm, sbm, new THREE.Mesh(lw.geo(), M.water));
    // chafariz no meio da rotatória
    const fb = new Buf(true); cyl(fb, 1000, 1420, 0, 0.7, 10.5, 10.5, 40, C(0xcfc8bb), false); { const K = 40, o = [], q = []; for (let i = 0; i < K; i++) { const a = i / K * Math.PI * 2; o.push(fb.vert(1000 + Math.cos(a) * 10.5, 1420 + Math.sin(a) * 10.5, 0.7, 0, 1, 0, 0, 0, C(0xcfc8bb))); q.push(fb.vert(1000 + Math.cos(a) * 10.05, 1420 + Math.sin(a) * 10.05, 0.7, 0, 1, 0, 0, 0, C(0xcfc8bb))); } for (let i = 0; i < K; i++) fb.quad(o[i], o[(i + 1) % K], q[(i + 1) % K], q[i]); } cyl(fb, 1000, 1420, 0, 2.6, 1.3, 0.9, 16, C(0xcfc8bb)); cyl(fb, 1000, 1420, 2.6, 2.9, 3.2, 3.2, 24, C(0xcfc8bb));
    const fm = new THREE.Mesh(fb.geo(), M.plain); fm.castShadow = fm.receiveShadow = true; S.add(fm);
    const fw = new Buf(); fw.poly(Array.from({ length: 40 }, (_, i) => [1000 + Math.cos(i / 40 * 6.283) * 10.1, 1420 + Math.sin(i / 40 * 6.283) * 10.1]), 0.55, 0.1); S.add(new THREE.Mesh(fw.geo(), M.water));
    const jm = new THREE.MeshStandardMaterial({ color: 0xe8f4ff, transparent: true, opacity: 0.55, roughness: 0.1 });
    for (const [dx, dy, h] of [[0, 0, 5.5], [4.5, 0, 2.2], [-4.5, 0, 2.2], [0, 4.5, 2.2], [0, -4.5, 2.2]]) { const j = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.35, h, 8).translate(0, h / 2, 0), jm); j.position.set(1000 + dx, dx || dy ? 0.6 : 2.9, 1420 + dy); S.add(j); fx.jets.push(j); }
    // barcos no mar
    const r = rngf(9);
    for (let k = 0; k < 6; k++) {
      const gb = new THREE.Group(), L = 6 + r() * 7;
      const hull = new THREE.Mesh(new THREE.BoxGeometry(L, 1, L * 0.34), new THREE.MeshStandardMaterial({ color: [0xf2f2f0, 0x1f4f7a, 0x9c2a1f][k % 3], roughness: 0.5 })); hull.position.y = 0.3;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(L * 0.35, 0.9, L * 0.26), new THREE.MeshStandardMaterial({ color: 0xe8e8e8 })); cab.position.set(-L * 0.1, 1.2, 0);
      gb.add(hull, cab); const x = 150 + k * 430 + r() * 120; gb.position.set(x, BEACH.sea, coastY(x) + 40 + r() * 140); gb.rotation.y = r() * 6; gb.userData.ph = r() * 6; S.add(gb); fx.boats.push(gb);
    }
    // letreiro PILOTAR nas três torres mais altas
    for (const b of [...T.buildings].filter(b => b.k === 'torre').sort((a, c) => c.h - a.h).slice(0, 3)) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(16, 4), M.sign), z = 0.13 + b.h + 0.9 + 2.6, ox = -Math.sin(b.a) * (-b.d / 2 + 1.5), oy = Math.cos(b.a) * (-b.d / 2 + 1.5);
      m.position.set(b.x + ox, z, b.y + oy); m.rotation.y = -b.a; m.rotateX(-0.35); S.add(m);
    }
  }
  // postes acesos (luz de verdade nos mais perto, o resto no mapa de luz do chão); os do viaduto têm o mapa deles
  if (night) {
    const L = [];
    for (const l of P.lamps) { const c = Math.cos(l.a), s = Math.sin(l.a); L.push(l.L = [l.x + c * 1.85, 7.6, l.y + s * 1.85, l.x + c * 4.2, l.y + s * 4.2, undefined, l.z]); }
    W.lampDef = { list: L, color: th.lamps, angle: 1.15, pen: 0.3, cut: 28, E0: 4, decay: 1 };
    const D = [];
    for (const l of P.deckLamps) {
      if (l.mid) for (const sg of [-1, 1]) { const c = Math.cos(l.a + Math.PI / 2) * sg, s = Math.sin(l.a + Math.PI / 2) * sg; D.push([l.x + c * 2.05, 9, l.y + s * 2.05, l.x + c * 5, l.y + s * 5, undefined, l.z]); }
      else { const c = Math.cos(l.a), s = Math.sin(l.a); D.push([l.x + c * 1.85, 8.4, l.y + s * 1.85, l.x + c * 4.2, l.y + s * 4.2, undefined, l.z]); }
    }
    if (D.length) W.deckDef = { list: D, color: th.lamps, angle: 1.15, pen: 0.3, cut: 30, E0: 4, decay: 1 };
  }

  // ------------------------------------------------ trânsito: um desenho repetido para todos os carros (os longe ficam escondidos)
  const TC = T.traffic ? T.traffic.all || T.traffic.cars : [];   // (com os estacionados)
  if (TC.length && W.fleet) {   // os modelos da frota (pintura, rodas que viram, setas, freio, faróis)
    fx.fleet = new FleetView(S, W.fleet, { max: Q.r >= 3 ? 128 : Q.r >= 2 ? 96 : 64, shadows: !low, paint: !!Q.paint, blob: blobTex(), night });
    fx.cars = TC;
  } else if (TC.length) {
    const tm = fx.traffic = new THREE.InstancedMesh(PG.car, M.car, TC.length);
    TC.forEach((a, i) => tm.setColorAt(i, col.set(a.col))); tm.instanceColor.needsUpdate = true;
    tm.castShadow = !low; tm.receiveShadow = !low; tm.frustumCulled = false; S.add(tm);
    if (night) { const tl = fx.trafficLights = new THREE.InstancedMesh(lowCarLights(), new THREE.MeshBasicMaterial({ vertexColors: true }), TC.length); tl.frustumCulled = false; S.add(tl); }
    fx.cars = TC;
  } else fx.cars = [];
  const QP = new THREE.Quaternion(), ZA = new THREE.Vector3(0, 0, 1);
  // só os carros perto da câmera vão para a placa de vídeo (os outros nem entram no desenho nem na sombra)
  const TCOL = TC.map(a => new THREE.Color(a.col));
  fx.drawTraffic = function (dt) {
    if (this.fleet) { const [cx, cy] = center(); this.fleet.update(TC, cx, cy, Q.r >= 2 ? 190 : 150, dt || 0); return; }
    const tm = this.traffic; if (!tm) return; const tl = this.trafficLights, [cx, cy] = center(); let n = 0;
    for (let i = 0; i < TC.length; i++) {
      const a = TC[i], dx = a.x - cx, dy = a.y - cy; if (dx * dx + dy * dy > 170 * 170) continue;
      QQ.setFromAxisAngle(UP, -a.h).multiply(QP.setFromAxisAngle(ZA, Math.atan(a.pt || 0))); M4.compose(V.set(a.x, a.z, a.y), QQ, SC.set(1, 1, 1));
      tm.setMatrixAt(n, M4); tm.setColorAt(n, TCOL[i]); if (tl) tl.setMatrixAt(n, M4); n++;
    }
    tm.count = n; tm.instanceMatrix.needsUpdate = tm.instanceColor.needsUpdate = true; if (tl) { tl.count = n; tl.instanceMatrix.needsUpdate = true; }
  };

  // ------------------------------------------------ gerente dos blocos
  const R_BUILD = 330, R_DROP = 520;
  const dist = (t, x, y) => Math.hypot(Math.max(0, t.x0 - x, x - t.x0 - TILE), Math.max(0, t.y0 - y, y - t.y0 - TILE));
  // bloco pronto: parado (a posição de cada peça não é recalculada todo quadro)
  const finish = (t, g, patch) => { t.group = g; S.add(g); fx.built.add(t); if (patch) W.patch(g); g.updateMatrixWorld(true); g.traverse(o => { o.matrixAutoUpdate = false; }); g.matrixWorldAutoUpdate = false; };
  W.shadowHook = on => { for (const t of fx.built) if (t.group && t.group.visible && t.group.userData.sg) t.group.userData.sg.visible = on; };
  const drop = t => { S.remove(t.group); t.group.traverse(o => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); }); t.group = null; t.sig = null; fx.built.delete(t); };
  const runAll = (t, patch) => { const it = buildTile(t); let r; while (!(r = it.next()).done); finish(t, r.value, patch); };
  const center = () => W.cam && W.cam.init ? [W.cam.x, W.cam.y] : [T.spawn[0][0], T.spawn[0][1]];
  // começo: os blocos em volta da largada prontos antes do primeiro quadro
  { const [x, y] = center(); for (const t of tiles) if (dist(t, x, y) < 240) runAll(t, false); }
  fx.update = function (dt) {
    this.t += dt; if (!T.traffic) T.clock = (T.clock || 0) + dt;
    const [x, y] = center(), t0 = performance.now();
    for (const t of [...this.built]) if (dist(t, x, y) > R_DROP) drop(t);
    // bloco onde está a câmera: na hora; os outros: alguns milissegundos por quadro, do mais perto para o mais longe
    // blocos longe da tela e da sombra que cai nela ficam fora da conta (nem são percorridos)
    const vis = 1.25 * (W.cam && W.cam.h || 80) + 90; for (const t of this.built) t.group.visible = dist(t, x, y) < vis;
    const want = tiles.filter(t => !t.group && dist(t, x, y) < R_BUILD).sort((a, b) => dist(a, x, y) - dist(b, x, y));
    for (const t of want) if (dist(t, x, y) === 0 && t !== this.genT) runAll(t, true);
    const budget = low ? 3 : 5;
    while (performance.now() - t0 < budget) {
      if (!this.gen) { const nx = want.find(t => !t.group); if (!nx) break; this.genT = nx; this.gen = buildTile(nx); }
      const r = this.gen.next();
      if (r.done) { if (!this.genT.group) finish(this.genT, r.value, true); this.gen = null; this.genT = null; }
    }
    // semáforos: troca as cores das lentes conforme o relógio
    if ((this.sigT -= dt) <= 0) {
      this.sigT = 0.1; const on = night ? 1.7 : 1.15;
      for (const t of this.built) {
        const sg = t.sig; if (!sg || !sg.mesh) continue; let ch = false;
        for (let h = 0; h < sg.list.length; h++) {
          const l = sg.list[h], s = lightOf(N[l.n], l.g, T.clock); if (s === sg.st[h]) continue; sg.st[h] = s; ch = true;
          for (let k = 0; k < 3; k++) sg.mesh.setColorAt(h * 3 + k, col.copy(LC[k]).multiplyScalar(k === s ? on : 0.07));
          sg.top.setColorAt(h, col.copy(LC[s]).multiplyScalar(on));
        }
        if (ch) sg.mesh.instanceColor.needsUpdate = sg.top.instanceColor.needsUpdate = true;
      }
    }
    this.drawTraffic(dt);
    if (this.water) { this.water.offset.x = this.t * 0.004; this.water.offset.y = Math.sin(this.t * 0.2) * 0.01; }
    for (const b of this.boats) { b.position.y = BEACH.sea + Math.sin(this.t * 1.3 + b.userData.ph) * 0.15; b.rotation.z = Math.sin(this.t * 0.9 + b.userData.ph) * 0.04; }
    for (const j of this.jets) { const s = 1 + Math.sin(this.t * 6) * 0.05; j.scale.set(s, 1 + Math.sin(this.t * 4.3 + j.position.x) * 0.08, s); }
  };
  // algo do cenário quebrou: some do bloco (o desenho vira destroço: destroco.js) e a sombra do bloco é refeita logo depois
  const resh = new Set(); let reshT = 0;
  fx.breakProp = src => {
    if (src.broken) return null; src.broken = true;
    const t = at(src.x ?? src[0], src.y ?? src[1]), parts = [];
    for (const [m, i] of src._ins || []) {
      if (!t.group || m.parent !== t.group) continue;
      const mm = new THREE.Matrix4(); m.getMatrixAt(i, mm);
      parts.push({ geo: m.geometry, mat: m.material, m: mm, col: m.instanceColor ? new THREE.Color().fromArray(m.instanceColor.array, i * 3) : null, soft: m.material === M.crown || m.material === M.palm });
      m.setMatrixAt(i, ZERO); m.instanceMatrix.needsUpdate = true;
    }
    if (src.L && W.lampSys) W.lampSys.kill(src.L);
    if (t.group) { resh.add(t); reshT = 0.35; }
    return parts;
  };
  const up0 = fx.update;
  fx.update = function (dt) { up0.call(this, dt); if (resh.size && (reshT -= dt) <= 0) { for (const t of resh) reshadow(t); resh.clear(); } };
  fx.update(0);
  fx.ms = performance.now() - t0;
  return fx;
}

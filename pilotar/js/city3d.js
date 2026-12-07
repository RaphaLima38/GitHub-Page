// Cidade em 3D. Poucas chamadas de desenho: geometrias juntadas (asfalto, faixas, calçadas, prédios, casas) e
// instâncias (árvores, postes, carros). O asfalto usa textura nas coordenadas do mundo, então ruas que se cruzam
// não mostram emenda. Prédios com janelas que acendem à noite, orla com mar mexendo e barcos, parque com lago,
// rotatória com chafariz e o trânsito andando.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { coastY, CW, CH, GX, GY } from './city.js?v=3.8';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
// buffer de triângulos no chão (normal para cima), com UV no mundo
class Flat {
  constructor(uvScale = 8) { this.p = []; this.i = []; this.n = 0; this.k = 1 / uvScale; }
  quad(a, b, c, d, y) { const k = this.n; for (const v of [a, b, c, d]) this.p.push(v[0], y, v[1]); this.i.push(k, k + 1, k + 2, k, k + 2, k + 3); this.n += 4; }
  fan(cx, cy, r, y, seg = 48) {
    const k = this.n; this.p.push(cx, y, cy); this.n++;
    for (let s = 0; s <= seg; s++) { const a = s / seg * Math.PI * 2; this.p.push(cx + Math.cos(a) * r, y, cy + Math.sin(a) * r); this.n++; }
    for (let s = 0; s < seg; s++) this.i.push(k, k + 1 + s, k + 2 + s);
  }
  strip(P, o0, o1, y, closed) {   // faixa ao longo da linha entre os deslocamentos laterais o0 e o1
    const N = P.length, L = [];
    for (let i = 0; i < N; i++) {
      const a = closed ? P[(i + 1) % N] : P[Math.min(N - 1, i + 1)], b = closed ? P[(i - 1 + N) % N] : P[Math.max(0, i - 1)];
      const l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, nx = -(a[1] - b[1]) / l, ny = (a[0] - b[0]) / l;
      L.push([[P[i][0] + nx * o0, P[i][1] + ny * o0], [P[i][0] + nx * o1, P[i][1] + ny * o1]]);
    }
    for (let i = 0; i < N - (closed ? 0 : 1); i++) { const A = L[i], B = L[(i + 1) % N]; this.quad(A[0], A[1], B[1], B[0], y); }
  }
  geo() {
    const g = new THREE.BufferGeometry(), uv = [], nr = [];
    for (let j = 0; j < this.p.length; j += 3) { uv.push(this.p[j] * this.k, this.p[j + 2] * this.k); nr.push(0, 1, 0); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(this.i); return g;
  }
}
// pinta uma geometria com uma cor (atributo de cor por vértice) e tira o índice (para juntar com outras)
const paint = (g, col) => { g = g.index ? g.toNonIndexed() : g; const c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); return g; };
const place = (g, x, y, z, rotY = 0) => { g.rotateY(rotY); g.translate(x, y, z); return g; };
// telhado de duas águas (prisma), comprimento no eixo x
function prism(w, d, h) {
  const x = w / 2, z = d / 2, P = [[-x, 0, -z], [x, 0, -z], [x, h, 0], [-x, h, 0], [-x, 0, z], [x, 0, z]];
  const tri = [[0, 2, 1], [0, 3, 2], [4, 5, 2], [4, 2, 3], [0, 4, 3], [1, 2, 5]], pos = [];
  for (const t of tri) for (const k of t) pos.push(...P[k]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}
// carro simples (trânsito e estacionados): frente para +x
export function lowCar() {
  const parts = [
    paint(place(new THREE.BoxGeometry(4.3, 0.62, 1.8), 0, 0.58, 0), 0xffffff),
    paint(place(new THREE.BoxGeometry(2.3, 0.56, 1.6), -0.25, 1.15, 0), 0x2a3138),
    paint(place(new THREE.BoxGeometry(0.06, 0.3, 1.5), 2.16, 0.62, 0), 0x15171a),
  ];
  for (const [x, z] of [[1.35, 0.78], [1.35, -0.78], [-1.35, 0.78], [-1.35, -0.78]]) { const w = new THREE.CylinderGeometry(0.34, 0.34, 0.26, 10); w.rotateX(Math.PI / 2); parts.push(paint(place(w, x, 0.34, z), 0x1a1a1a)); }
  return mergeGeometries(parts);
}
export function lowCarLights() {
  const g = [];
  for (const z of [0.6, -0.6]) { g.push(paint(place(new THREE.BoxGeometry(0.08, 0.16, 0.34), 2.17, 0.72, z), 0xfff4d6)); g.push(paint(place(new THREE.BoxGeometry(0.08, 0.16, 0.38), -2.17, 0.76, z), 0xff2010)); }
  return mergeGeometries(g);
}

export function buildCity(W, T, { canvasTex, noiseFill, asphaltFill, bumpFrom, aoSkirts, crownGeo }) {
  resetFx();
  const before = new Set(W.scene.children);
  const S = W.scene, th = W.theme, night = !!th.lamps, wet = !!th.wet, low = W.q === 'baixo', r = rngf(777);
  // ------------------------------------------------ asfalto (ruas, rotatória, estacionamentos) e marcações
  const asph = new Flat(9);
  const idMap = new Int16Array(T.GW * T.GH).fill(-1);   // qual via passa em cada célula (cruzamentos não levam faixa pintada)
  const markRoad = (P, hw, id, closed) => {
    for (let i = 0; i < P.length - (closed ? 0 : 1); i++) {
      const a = P[i], b = P[(i + 1) % P.length], R = hw + 1.5;
      const x0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - R) / T.CS)), x1 = Math.min(T.GW - 1, Math.floor((Math.max(a[0], b[0]) + R) / T.CS));
      const y0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - R) / T.CS)), y1 = Math.min(T.GH - 1, Math.floor((Math.max(a[1], b[1]) + R) / T.CS));
      for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
        const px = (gx + 0.5) * T.CS, py = (gy + 0.5) * T.CS, dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2));
        if (Math.hypot(px - a[0] - dx * t, py - a[1] - dy * t) > R) continue;
        const k = gy * T.GW + gx, v = idMap[k]; if (v === -1) idMap[k] = id; else if (v !== id) idMap[k] = -3;
      }
    }
  };
  for (const o of T.roads) {
    let P = o.pts;
    if (o.grid || P.length === 2) { const [a, b] = P, l = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / l, ty = (b[1] - a[1]) / l; P = [[a[0] - tx * o.hw, a[1] - ty * o.hw], [b[0] + tx * o.hw, b[1] + ty * o.hw]]; }
    asph.strip(P, -o.hw, o.hw, 0.02, o.closed);
    markRoad(o.pts, o.hw, o.id, o.closed);
  }
  for (const o of T.roundabouts) { asph.fan(o.x, o.y, o.r, 0.021, 64); const R = o.r + 2; for (let gy = Math.floor((o.y - R) / T.CS); gy <= (o.y + R) / T.CS; gy++) for (let gx = Math.floor((o.x - R) / T.CS); gx <= (o.x + R) / T.CS; gx++) if (Math.hypot((gx + 0.5) * T.CS - o.x, (gy + 0.5) * T.CS - o.y) < R) idMap[gy * T.GW + gx] = -3; }
  for (const l of T.lots) asph.quad([l.x0, l.y0], [l.x1, l.y0], [l.x1, l.y1], [l.x0, l.y1], 0.019);
  const isX = (x, y) => { const gx = Math.floor(x / T.CS), gy = Math.floor(y / T.CS); if (gx < 0 || gy < 0 || gx >= T.GW || gy >= T.GH) return true; return idMap[gy * T.GW + gx] === -3; };
  const aTex = canvasTex(W.q === 'alto' ? 512 : 256, W.q === 'alto' ? 512 : 256, (x, w, h) => {
    asphaltFill(x, w, h, th.road, 9);
    const rr = rngf(3); for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(0,0,0,${0.04 + rr() * 0.06})`; x.beginPath(); x.ellipse(rr() * w, rr() * h, 4 + rr() * 16, 2 + rr() * 8, rr() * 3, 0, 6.3); x.fill(); }
  });
  const road = new THREE.Mesh(asph.geo(), new THREE.MeshStandardMaterial({ map: aTex, normalMap: low ? null : bumpFrom(aTex, 2.2), roughness: wet ? 0.32 : 0.86, metalness: wet ? 0.08 : 0, color: wet ? 0x8a8f96 : 0xffffff, side: THREE.DoubleSide }));
  road.receiveShadow = true; S.add(road);

  const white = new Flat(1), yellow = new Flat(1), MY = 0.034;
  const lineOn = (B, P, off, w, dash, gap, closed) => {     // linha (tracejada se gap > 0) ao longo de P, deslocada `off`
    let acc = 0;
    for (let i = 0; i < P.length - (closed ? 0 : 1); i++) {
      const a = P[i], b = P[(i + 1) % P.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-6) continue;
      const tx = (b[0] - a[0]) / l, ty = (b[1] - a[1]) / l, nx = -ty, ny = tx;
      for (let s = 0; s < l;) {
        const per = dash + gap, ph = acc % per, on = gap === 0 || ph < dash, seg = Math.min(l - s, gap === 0 ? l - s : on ? dash - ph : per - ph);
        if (on && seg > 0.05) {
          const x0 = a[0] + tx * s + nx * off, y0 = a[1] + ty * s + ny * off, x1 = x0 + tx * seg, y1 = y0 + ty * seg;
          if (!isX((x0 + x1) / 2, (y0 + y1) / 2)) B.quad([x0 - nx * w, y0 - ny * w], [x0 + nx * w, y0 + ny * w], [x1 + nx * w, y1 + ny * w], [x1 - nx * w, y1 - ny * w], MY);
        }
        s += seg; acc += seg;
      }
    }
  };
  for (const o of T.roads) {
    const P = o.pts, c = o.closed;
    if (o.kind === 'rua') lineOn(white, P, 0, 0.08, 3, 4, c);
    else if (o.kind === 'av') { lineOn(yellow, P, 0.22, 0.08, 1, 0, c); lineOn(yellow, P, -0.22, 0.08, 1, 0, c); for (const s of [-5, 5]) lineOn(white, P, s, 0.08, 3, 5, c); }
    else if (o.kind === 'via') { lineOn(white, P, 0, 0.08, 3, 4, c); for (const s of [-1, 1]) lineOn(white, P, s * (o.hw - 0.5), 0.1, 1, 0, c); }
    else if (o.kind === 'anel') { lineOn(yellow, P, 0.22, 0.08, 1, 0, c); lineOn(yellow, P, -0.22, 0.08, 1, 0, c); for (const s of [-1, 1]) lineOn(white, P, s * (o.hw - 0.5), 0.1, 1, 0, c); }
    else if (o.kind === 'serra') { lineOn(yellow, P, 0, 0.08, 3, 3, c); for (const s of [-1, 1]) lineOn(white, P, s * (o.hw - 0.45), 0.1, 1, 0, c); }
  }
  // faixas de pedestre na chegada de cada cruzamento do centro
  for (const x of GX) for (const y of GY) {
    if (T.roundabouts.some(o => Math.hypot(o.x - x, o.y - y) < 1)) continue;
    const hx = x === 720 ? 10 : 6, hy = y === 600 ? 10 : 6;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ex = x + dx * 30, ey = y + dy * 30; if (ex < 359 || ex > 1201 || ey < 299 || ey > 901) continue;
      if (T.surfAt(x + dx * 14, y + dy * 14) !== 1) continue;
      const d0 = (dx ? hx : hy) + 2.2, half = dx ? hy : hx;
      for (let s = -half + 0.8; s < half - 0.4; s += 1.1) {
        const cx = x + dx * (d0 + 1.5), cy = y + dy * (d0 + 1.5), px = dx ? cx : x + s, py = dx ? y + s : cy;
        white.quad([px - (dx ? 1.5 : 0.25), py - (dx ? 0.25 : 1.5)], [px + (dx ? 1.5 : 0.25), py - (dx ? 0.25 : 1.5)], [px + (dx ? 1.5 : 0.25), py + (dx ? 0.25 : 1.5)], [px - (dx ? 1.5 : 0.25), py + (dx ? 0.25 : 1.5)], MY);
      }
    }
  }
  // vagas do estacionamento e o círculo do pátio
  { const l = T.lots[0]; for (let x = l.x0 + 6; x < l.x1 - 4; x += 2.8) for (const y of [l.y0 + 2, l.y1 - 8]) white.quad([x, y], [x + 0.14, y], [x + 0.14, y + 6], [x, y + 6], MY); }
  { const l = T.lots[1], cx = (l.x0 + l.x1) / 2, cy = (l.y0 + l.y1) / 2 + 20, P = []; for (let k = 0; k < 64; k++) P.push([cx + Math.cos(k / 64 * 6.283) * 11, cy + Math.sin(k / 64 * 6.283) * 11]); lineOn(yellow, P, 0, 0.12, 1, 0, true);
    for (const yy of [l.y0 + 10, l.y1 - 6]) lineOn(white, [[l.x0 + 4, yy], [l.x1 - 4, yy]], 0, 0.1, 2, 2, false); }
  const markMat = c => new THREE.MeshStandardMaterial({ color: c, roughness: wet ? 0.3 : 0.7, emissive: c, emissiveIntensity: night ? 0.06 : 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 });
  for (const [B, c] of [[white, 0xe9e7e0], [yellow, 0xe8b730]]) if (B.n) { const m = new THREE.Mesh(B.geo(), markMat(c)); m.receiveShadow = true; S.add(m); }

  // ------------------------------------------------ calçadas com meio-fio (cantos arredondados)
  const rshape = (x0, y0, x1, y1, R) => {     // retângulo arredondado em coordenadas da forma (x, -y)
    const s = new THREE.Shape(), [a, b, c, d] = R;   // cantos: noroeste, nordeste, sudeste, sudoeste
    s.moveTo(x0 + a, -y0); s.lineTo(x1 - b, -y0); s.quadraticCurveTo(x1, -y0, x1, -(y0 + b));
    s.lineTo(x1, -(y1 - c)); s.quadraticCurveTo(x1, -y1, x1 - c, -y1); s.lineTo(x0 + d, -y1); s.quadraticCurveTo(x0, -y1, x0, -(y1 - d));
    s.lineTo(x0, -(y0 + a)); s.quadraticCurveTo(x0, -y0, x0 + a, -y0); return s;
  };
  const sw = [];
  for (const b of T.blocks) {
    const sh = rshape(b.x0, b.y0, b.x1, b.y1, b.rad);
    if (b.kind === 'parque') sh.holes.push(rshape(b.x0 + 4, b.y0 + 4, b.x1 - 4, b.y1 - 4, [3, 3, 3, 3]));
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.14, bevelEnabled: false, curveSegments: 8 }); g.rotateX(-Math.PI / 2); sw.push(g);
  }
  const cTex = canvasTex(128, 128, (x, w, h) => { noiseFill(x, w, h, night ? [120, 118, 114] : [176, 172, 164], 18, 5); x.strokeStyle = 'rgba(0,0,0,.12)'; x.lineWidth = 2; x.strokeRect(0, 0, w, h); });
  cTex.repeat.set(0.5, 0.5);
  const side = new THREE.Mesh(mergeGeometries(sw), new THREE.MeshStandardMaterial({ map: cTex, roughness: wet ? 0.4 : 0.9, color: wet ? 0xa8a8a8 : 0xffffff }));
  side.receiveShadow = true; S.add(side);

  // ------------------------------------------------ prédios: paredes com janelas (UV no mundo: 3 m por janela, 3,4 m por andar)
  const winTex = canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      const X = i * 64, Y = j * 64; x.fillStyle = '#d9d9d9'; x.fillRect(X, Y + 58, 64, 6);
      const g = x.createLinearGradient(0, Y + 12, 0, Y + 50); g.addColorStop(0, '#3c4a57'); g.addColorStop(1, '#1d252d'); x.fillStyle = g; x.fillRect(X + 9, Y + 12, 46, 38);
      x.fillStyle = 'rgba(255,255,255,.08)'; x.fillRect(X + 9, Y + 12, 46, 6);
    }
  });
  const litTex = canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = '#000'; x.fillRect(0, 0, w, h); const rr = rngf(91);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) if (rr() < 0.42) { const warm = rr() < 0.78; x.fillStyle = warm ? `rgba(255,${190 + rr() * 40},${120 + rr() * 50},${0.55 + rr() * 0.45})` : `rgba(190,215,255,${0.5 + rr() * 0.4})`; x.fillRect(i * 64 + 9, j * 64 + 12, 46, 38); }
  });
  const roughTex = canvasTex(512, 512, (x, w, h) => { x.fillStyle = '#e0e0e0'; x.fillRect(0, 0, w, h); x.fillStyle = '#262626'; for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) x.fillRect(i * 64 + 9, j * 64 + 12, 46, 38); });
  for (const t of [litTex, roughTex]) t.colorSpace = t === litTex ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  const FAC = [0xd2cbbd, 0xb4bcc4, 0xe0dcd2, 0x9c968b, 0xc4ae92, 0x8b98a3, 0xd9cfb6, 0xa3b1ae, 0xbfa7a0, 0x7d8a8f];
  const wp = [], wn = [], wu = [], wc = [], wi = [], rp = [], ri = [];
  const wall = (ax, az, bx, bz, h, nx, nz, col, u0) => {
    const k = wp.length / 3, L = Math.hypot(bx - ax, bz - az);
    wp.push(ax, 0, az, bx, 0, bz, bx, h, bz, ax, h, az); for (let q = 0; q < 4; q++) { wn.push(nx, 0, nz); wc.push(col.r, col.g, col.b); }
    wu.push(u0 / 24, 0, (u0 + L) / 24, 0, (u0 + L) / 24, h / 27.2, u0 / 24, h / 27.2); wi.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const tops = [], rooftop = [];
  for (const b of T.buildings) {
    const col = new THREE.Color(FAC[Math.floor(b.col * FAC.length)]).multiplyScalar(0.92 + 0.16 * r()), { x0, y0, x1, y1, h } = b;
    wall(x0, y0, x1, y0, h, 0, -1, col, x0); wall(x1, y0, x1, y1, h, 1, 0, col, y0); wall(x1, y1, x0, y1, h, 0, 1, col, x1); wall(x0, y1, x0, y0, h, -1, 0, col, y1);
    const k = rp.length / 3; rp.push(x0, h, y0, x1, h, y0, x1, h, y1, x0, h, y1); ri.push(k, k + 1, k + 2, k, k + 2, k + 3);
    tops.push(b);
    // coisas no telhado: caixa d'água, ar-condicionado, casa de máquinas
    const n = 1 + Math.floor(r() * 3);
    for (let q = 0; q < n; q++) {
      const w = 2 + r() * 4, d = 2 + r() * 4, hh = 1 + r() * 2.2, cx = x0 + 3 + w / 2 + r() * Math.max(0, x1 - x0 - 6 - w), cz = y0 + 3 + d / 2 + r() * Math.max(0, y1 - y0 - 6 - d);
      rooftop.push(paint(place(new THREE.BoxGeometry(w, hh, d), cx, h + hh / 2, cz), r() < 0.5 ? 0x8a8c8e : 0x6c6f73));
    }
    // mureta do telhado
    for (const [ax, az, bx, bz] of [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]]) {
      const L = Math.hypot(bx - ax, bz - az), g = new THREE.BoxGeometry(L, 0.8, 0.35); g.rotateY(-Math.atan2(bz - az, bx - ax)); g.translate((ax + bx) / 2, h + 0.4, (az + bz) / 2); rooftop.push(paint(g, col.getHex()));
    }
  }
  {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(wn, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(wu, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(wc, 3)); g.setIndex(wi);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: winTex, emissiveMap: litTex, emissive: 0xffffff, emissiveIntensity: night ? 1.25 : 0, roughnessMap: roughTex, roughness: 1, metalness: 0.15, vertexColors: true, side: THREE.DoubleSide }));
    m.castShadow = m.receiveShadow = true; S.add(m);
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setAttribute('normal', new THREE.Float32BufferAttribute(rp.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); rg.setIndex(ri);
    const rm = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ color: 0x4d5054, roughness: 0.92, side: THREE.DoubleSide })); rm.receiveShadow = true; S.add(rm);
    if (rooftop.length) { const t = new THREE.Mesh(mergeGeometries(rooftop), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })); t.castShadow = true; t.receiveShadow = true; S.add(t); }
  }
  // letreiros PILOTAR no alto dos três prédios mais altos
  {
    const sign = canvasTex(512, 128, (x, w, h) => { x.fillStyle = '#0d0b09'; x.fillRect(0, 0, w, h); x.fillStyle = '#f5a524'; x.font = 'bold 92px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('PILOTAR', w / 2, h / 2 + 4); x.fillStyle = '#e8462f'; x.fillRect(0, h - 10, w, 10); }, false);
    const mat = new THREE.MeshStandardMaterial({ map: sign, emissive: 0xffffff, emissiveMap: sign, emissiveIntensity: night ? 1.6 : 0.25, roughness: 0.6, side: THREE.DoubleSide });
    for (const b of [...tops].sort((a, c) => c.h - a.h).slice(0, 3)) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(16, 4), mat); m.position.set((b.x0 + b.x1) / 2, b.h + 4.5, b.y1 - 2); S.add(m);
      const p = new THREE.Mesh(new THREE.BoxGeometry(15, 2.4, 0.3), new THREE.MeshStandardMaterial({ color: 0x2a2c30 })); p.position.set((b.x0 + b.x1) / 2, b.h + 1.2, b.y1 - 2.3); S.add(p);
    }
  }

  // ------------------------------------------------ casas (telhado de duas águas) e galpões
  {
    const HC = [0xf0e6d2, 0xe4d3b5, 0xcfe0e3, 0xf2d6c9, 0xd9e2c8, 0xffffff, 0xe8c9a0], RC = [0x9b3d26, 0x7d3020, 0x5a5f66, 0x3f4247, 0xa34f2c];
    const parts = [];
    for (const h of T.houses) {
      const rot = -h.a;
      if (h.ind) {
        parts.push(paint(place(new THREE.BoxGeometry(h.w, h.h, h.d), 0, h.h / 2, 0, 0).rotateY(rot).translate(h.x, 0, h.y), [0x9aa3a8, 0x7f8a92, 0xb7b0a2][Math.floor(h.col * 3)]));
        parts.push(paint(new THREE.BoxGeometry(h.w + 0.4, 0.5, h.d + 0.4).translate(0, h.h + 0.25, 0).rotateY(rot).translate(h.x, 0, h.y), 0x5d636a));
      } else {
        parts.push(paint(new THREE.BoxGeometry(h.w, h.h, h.d).translate(0, h.h / 2, 0).rotateY(rot).translate(h.x, 0, h.y), HC[Math.floor(h.col * HC.length)]));
        parts.push(paint(prism(h.w + 0.8, h.d + 0.9, 1.6 + h.d * 0.12).translate(0, h.h, 0).rotateY(rot).translate(h.x, 0, h.y), RC[Math.floor(h.roof * RC.length)]));
        parts.push(paint(new THREE.BoxGeometry(1.1, 2.1, 0.12).translate(h.w * 0.2, 1.05, h.d / 2 + 0.05).rotateY(rot).translate(h.x, 0, h.y), 0x5b3b25));   // porta
      }
    }
    const m = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
    m.castShadow = m.receiveShadow = true; S.add(m);
  }

  // cantos escuros no chão em volta de prédios e casas (onde a luz do céu chega menos)
  if (!low) S.add(aoSkirts([...T.buildings.map(b => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, b.x1 - b.x0, b.y1 - b.y0, 0]), ...T.houses.map(h => [h.x, h.y, h.w, h.d, -h.a])], 2.6, 0.32));

  // ------------------------------------------------ árvores (parque, calçadas das avenidas, bairros e mata)
  {
    const pts = [...T.trees, ...T.planters];
    const crown = new THREE.InstancedMesh(low ? new THREE.IcosahedronGeometry(1.9, 0) : crownGeo(1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true, vertexColors: !low }), pts.length);
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.35, 2.2, 6), new THREE.MeshStandardMaterial({ color: 0x4a3626 }), pts.length);
    const m = new THREE.Matrix4(), qq = new THREE.Quaternion(), c = new THREE.Color(), autumn = T.theme === 'ctarde';
    pts.forEach(([x, y, s], i) => {
      m.compose(V3(x, 3.6 * s, y), qq.setFromEuler(new THREE.Euler(r(), r() * 6, r())), V3(s, s * 1.25, s)); crown.setMatrixAt(i, m);
      crown.setColorAt(i, autumn && r() < 0.3 ? c.setHSL(0.07 + r() * 0.05, 0.55, 0.3) : c.setHSL(0.24 + r() * 0.08, 0.42 + r() * 0.18, (0.17 + r() * 0.09) * (night ? 0.8 : 1)));
      m.compose(V3(x, 1.1 * s, y), new THREE.Quaternion(), V3(s, s, s)); trunk.setMatrixAt(i, m);
    });
    crown.castShadow = trunk.castShadow = true; S.add(crown, trunk);
  }

  // ------------------------------------------------ parque: lago com margem; rotatória: ilha gramada com chafariz
  const waterMat = new THREE.MeshStandardMaterial({ color: night ? 0x0d2230 : 0x2a6f8c, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.94 });
  {
    const [cx, cy] = T.park.c, R = T.park.lake;
    const shore = new THREE.Mesh(new THREE.RingGeometry(R - 0.5, R + 1.6, 64), new THREE.MeshStandardMaterial({ color: 0x8d877b, roughness: 0.95 })); shore.rotation.x = -Math.PI / 2; shore.position.set(cx, 0.03, cy); shore.receiveShadow = true;
    const lake = new THREE.Mesh(new THREE.CircleGeometry(R - 0.4, 64), waterMat); lake.rotation.x = -Math.PI / 2; lake.position.set(cx, 0.04, cy);
    S.add(shore, lake);
    for (const o of T.roundabouts) {
      const isl = new THREE.Mesh(new THREE.CylinderGeometry(o.island, o.island + 0.3, 0.3, 48), new THREE.MeshStandardMaterial({ color: 0x4f7a3a, roughness: 0.95 })); isl.position.set(o.x, 0.15, o.y); isl.receiveShadow = true;
      const curb = new THREE.Mesh(new THREE.TorusGeometry(o.island + 0.15, 0.18, 6, 48), new THREE.MeshStandardMaterial({ color: 0xd0ccc4 })); curb.rotation.x = Math.PI / 2; curb.position.set(o.x, 0.2, o.y);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.6, 0.8, 32), new THREE.MeshStandardMaterial({ color: 0xbcb6aa, roughness: 0.7 })); base.position.set(o.x, 0.7, o.y); base.castShadow = true;
      const pool = new THREE.Mesh(new THREE.CircleGeometry(3.05, 32), waterMat); pool.rotation.x = -Math.PI / 2; pool.position.set(o.x, 1.11, o.y);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 3.2, 12), new THREE.MeshStandardMaterial({ color: 0xbcb6aa })); col.position.set(o.x, 2.3, o.y); col.castShadow = true;
      const jet = new THREE.Mesh(new THREE.ConeGeometry(1.2, 2.2, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0xdfefff, transparent: true, opacity: 0.45, roughness: 0.1, emissive: 0x88aacc, emissiveIntensity: night ? 0.5 : 0.05 })); jet.position.set(o.x, 4.6, o.y); jet.rotation.x = Math.PI;
      S.add(isl, curb, base, pool, col, jet);
      fx.jets.push(jet);
    }
  }

  // ------------------------------------------------ orla: calçadão, mureta e o mar (com ondas e barcos)
  {
    const sea = new THREE.Shape(), prom = new THREE.Shape();
    sea.moveTo(-300, -(coastY(-300))); for (let x = -300; x <= CW + 300; x += 10) sea.lineTo(x, -coastY(x)); sea.lineTo(CW + 300, -(CH + 600)); sea.lineTo(-300, -(CH + 600));
    prom.moveTo(-300, -(coastY(-300) - 14)); for (let x = -300; x <= CW + 300; x += 10) prom.lineTo(x, -(coastY(x) - 14)); for (let x = CW + 300; x >= -300; x -= 10) prom.lineTo(x, -coastY(x));
    const wTex = canvasTex(256, 256, (x, w, h) => { noiseFill(x, w, h, [128, 128, 128], 60, 17); const rr = rngf(8); x.strokeStyle = 'rgba(255,255,255,.18)'; x.lineWidth = 2; for (let i = 0; i < 40; i++) { const yy = rr() * h; x.beginPath(); x.moveTo(rr() * w, yy); x.lineTo(rr() * w, yy + rr() * 4); x.stroke(); } });
    wTex.repeat.set(1 / 24, 1 / 24); fx.waterTex = wTex;
    const seaM = new THREE.Mesh(new THREE.ShapeGeometry(sea, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: night ? 0x0b1c28 : 0x2c6d8e, map: wTex, roughness: 0.1, metalness: 0.05 }));
    seaM.position.y = 0.05; seaM.receiveShadow = true; S.add(seaM);
    const pTex = canvasTex(128, 128, (x, w, h) => { noiseFill(x, w, h, [196, 184, 160], 18, 21); x.fillStyle = 'rgba(120,60,40,.25)'; for (let i = 0; i < w; i += 32) x.fillRect(i, 0, 16, h); }); pTex.repeat.set(1 / 6, 1 / 6);
    const promM = new THREE.Mesh(new THREE.ShapeGeometry(prom, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: pTex, roughness: 0.85 }));
    promM.position.y = 0.025; promM.receiveShadow = true; S.add(promM);
    const wallP = [];
    for (let x = 0; x < CW; x += 6) { const L = Math.hypot(6, coastY(x + 6) - coastY(x)), g = new THREE.BoxGeometry(L + 0.1, 0.9, 0.45); g.rotateY(-Math.atan2(coastY(x + 6) - coastY(x), 6)); g.translate(x + 3, 0.45, (coastY(x) + coastY(x + 6)) / 2 + 0.3); wallP.push(paint(g, 0xcfc8ba)); }
    for (let x = 4; x < CW; x += 24) wallP.push(paint(new THREE.CylinderGeometry(0.08, 0.1, 4.2, 6).translate(x, 2.1, coastY(x) - 1.5), 0x5a5d62), paint(new THREE.BoxGeometry(1.1, 0.18, 0.3).translate(x + 0.4, 4.2, coastY(x) - 1.5), 0x3d4045));
    const wm = new THREE.Mesh(mergeGeometries(wallP), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })); wm.castShadow = true; wm.receiveShadow = true; S.add(wm);
    for (let k = 0; k < 7; k++) {   // barcos
      const g = new THREE.Group(), L = 6 + r() * 6;
      const hull = new THREE.Mesh(new THREE.BoxGeometry(L, 1, L * 0.34), new THREE.MeshStandardMaterial({ color: [0xf2f2f0, 0x1f4f7a, 0x9c2a1f][k % 3], roughness: 0.5 })); hull.position.y = 0.3;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(L * 0.35, 0.9, L * 0.26), new THREE.MeshStandardMaterial({ color: 0xe8e8e8 })); cab.position.set(-L * 0.1, 1.2, 0);
      g.add(hull, cab); const x = 120 + k * 240 + r() * 80; g.position.set(x, 0, coastY(x) + 30 + r() * 90); g.rotation.y = r() * 6; g.userData.ph = r() * 6; S.add(g); fx.boats.push(g);
    }
  }
  // muro da divisa do mapa (quase sempre escondido pela mata)
  { const parts = []; for (const [x, z, w, d] of [[CW / 2, -0.5, CW, 1], [CW + 0.5, CH / 2, 1, CH], [-0.5, CH / 2, 1, CH]]) parts.push(paint(new THREE.BoxGeometry(w, 2.4, d).translate(x, 1.2, z), 0x8f8a80)); const m = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })); S.add(m); }

  // ------------------------------------------------ postes (luz de verdade só nos mais perto da câmera, à noite)
  {
    const poles = [], pools = [];
    const along = (P, off, every, alt, closed, skip) => {
      let acc = every / 2, k = 0;
      for (let i = 0; i < P.length - (closed ? 0 : 1); i++) {
        const a = P[i], b = P[(i + 1) % P.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-6) continue;
        const tx = (b[0] - a[0]) / l, ty = (b[1] - a[1]) / l;
        for (let s = 0; s < l; s++) { if (++acc < every) continue; acc = 0; k++;
          for (const sg of alt ? [k % 2 ? 1 : -1] : [-1, 1]) {
            const x = a[0] + tx * s - ty * sg * off, y = a[1] + ty * s + tx * sg * off;
            if (skip && skip(x, y)) continue;
            if (T.surfAt(x, y) === 1 || T.near(x, y).some(o => (o.r ? Math.hypot(o.x - x, o.y - y) < o.r + 1 : Math.abs((x - o.x) * o.c + (y - o.y) * o.s) < o.hx + 1 && Math.abs(-(x - o.x) * o.s + (y - o.y) * o.c) < o.hy + 1))) continue;
            poles.push([x, y, Math.atan2(tx * sg, ty * sg)]);   // braço da luminária virado para a rua
            pools.push([x + ty * sg * 3.5, y - tx * sg * 3.5]);
          } }
      }
    };
    const nearNode = (x, y) => GX.some(gx => Math.abs(gx - x) < 12) && GY.some(gy => Math.abs(gy - y) < 12);
    for (const o of T.roads) {
      if (o.grid) along(o.pts, o.hw + 1.1, 34, false, false, nearNode);
      else if (o.kind === 'anel' || o.kind === 'via') along(o.pts, o.hw + 1.8, 42, true, o.closed);
      else if (o.kind === 'serra') along(o.pts, o.hw + 1.6, 46, true, false);
      else if (o.kind === 'trilha' && o.closed) along(o.pts, o.hw + 1, 26, true, true);
    }
    const n = poles.length, pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.14, 7, 6).translate(0, 3.5, 0), new THREE.MeshStandardMaterial({ color: 0x55595e, metalness: 0.5, roughness: 0.5 }), n);
    const head = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 0.2, 0.45).translate(0.7, 7, 0), new THREE.MeshStandardMaterial({ color: 0x2a2a2a, emissive: night ? th.lamps : 0x000000, emissiveIntensity: night ? 2.2 : 0 }), n);
    const m = new THREE.Matrix4(), qq = new THREE.Quaternion(), up = V3(0, 1, 0);
    poles.forEach(([x, y, a], i) => { m.compose(V3(x, 0, y), qq.setFromAxisAngle(up, a), V3(1, 1, 1)); pole.setMatrixAt(i, m); head.setMatrixAt(i, m); });
    pole.castShadow = true; S.add(pole, head);
    if (night) {
      const poolTex = canvasTex(128, 128, (x, w, h) => { const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,200,120,.24)'); g.addColorStop(1, 'rgba(255,200,120,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); }, false);
      const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: th.lamps }), pools.length);
      const q2 = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
      pools.forEach(([x, y], i) => { m.compose(V3(x, 0.06, y), q2, V3(17, 17, 17)); pool.setMatrixAt(i, m); });
      pool.renderOrder = 1; S.add(pool);
      W.lampPos = pools; W.lampLights = [];
      if (!low) for (let i = 0; i < 6; i++) { const L = new THREE.PointLight(th.lamps, 0, 24, 1.6); S.add(L); W.lampLights.push(L); }
    }
  }

  // ------------------------------------------------ carros estacionados e o trânsito
  const carGeo = lowCar(), lightGeo = lowCarLights(), carMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.35 });
  {
    const P = T.parked, pm = new THREE.InstancedMesh(carGeo, carMat, Math.max(1, P.length)), m = new THREE.Matrix4(), qq = new THREE.Quaternion(), up = V3(0, 1, 0), c = new THREE.Color();
    P.forEach((p, i) => { m.compose(V3(p.x, 0, p.y), qq.setFromAxisAngle(up, -p.a), V3(1, 1, 1)); pm.setMatrixAt(i, m); pm.setColorAt(i, c.set(p.col)); });
    pm.count = P.length; pm.castShadow = true; S.add(pm);
  }
  const TC = T.lanes.flatMap(L => L.cars);
  if (TC.length) {
    const tm = fx.traffic = new THREE.InstancedMesh(carGeo, carMat, TC.length), c = new THREE.Color();
    TC.forEach((a, i) => tm.setColorAt(i, c.set(a.col)));
    tm.castShadow = true; tm.frustumCulled = false; S.add(tm);
    if (night) { const tl = fx.trafficLights = new THREE.InstancedMesh(lightGeo, new THREE.MeshBasicMaterial({ vertexColors: true }), TC.length); tl.frustumCulled = false; S.add(tl); }
    fx.cars = TC;
  }
  // em blocos de 250 m: a câmera e a sombra só desenham os pedaços da cidade que estão perto (os mesmos triângulos)
  const keep = new Set([fx.traffic, fx.trafficLights, ...fx.boats, ...fx.jets]);
  for (const o of [...S.children]) if (!before.has(o) && !keep.has(o) && o.isMesh) tile(S, o);
  fx.update(0);
  return fx;
}

const TILE = 250, tkey = (x, z) => Math.floor(x / TILE + 8) + Math.floor(z / TILE + 8) * 64;
function plain(o) { return o.position.lengthSq() === 0 && o.quaternion.w === 1 && o.scale.x === 1 && o.scale.y === 1 && o.scale.z === 1; }
function tile(S, o) {
  if (!plain(o) || Array.isArray(o.material) || o.children.length) return;
  const g = o.geometry, A = g.attributes;
  if (!A.position || Object.values(A).some(a => a.isInterleavedBufferAttribute) || Object.keys(g.morphAttributes).length || g.groups.length > 1) return;
  const parts = o.isInstancedMesh ? tileInst(o) : tileGeo(g);
  if (!parts) return;
  S.remove(o);
  for (const p of parts) {
    const m = o.isInstancedMesh ? p : new THREE.Mesh(p, o.material);
    m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow; m.renderOrder = o.renderOrder; m.name = o.name;
    S.add(m);
  }
}
function tileGeo(g) {
  const pos = g.attributes.position.array, idx = g.index ? g.index.array : null, nv = pos.length / 3, nt = (idx ? idx.length : nv) / 3, B = new Map();
  for (let t = 0; t < nt; t++) {
    const a = idx ? idx[t * 3] : t * 3, b = idx ? idx[t * 3 + 1] : t * 3 + 1, c = idx ? idx[t * 3 + 2] : t * 3 + 2;
    const k = tkey((pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3, (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3);
    let L = B.get(k); if (!L) B.set(k, L = []); L.push(a, b, c);
  }
  if (B.size < 2) return null;
  const owner = new Int32Array(nv).fill(-1), at = new Int32Array(nv), out = [];
  let bi = 0;
  for (const L of B.values()) {
    const verts = [], ni = new Uint32Array(L.length);
    for (let i = 0; i < L.length; i++) { const v = L[i]; if (owner[v] !== bi) { owner[v] = bi; at[v] = verts.length; verts.push(v); } ni[i] = at[v]; }
    const ng = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(g.attributes)) {
      const n = a.itemSize, src = a.array, arr = new src.constructor(verts.length * n);
      for (let i = 0; i < verts.length; i++) for (let k = 0; k < n; k++) arr[i * n + k] = src[verts[i] * n + k];
      ng.setAttribute(name, new THREE.BufferAttribute(arr, n, a.normalized));
    }
    ng.setIndex(new THREE.BufferAttribute(verts.length > 65535 ? ni : new Uint16Array(ni), 1));
    out.push(ng); bi++;
  }
  return out;
}
function tileInst(o) {
  const M = o.instanceMatrix.array, C = o.instanceColor ? o.instanceColor.array : null, B = new Map();
  for (let i = 0; i < o.count; i++) { const k = tkey(M[i * 16 + 12], M[i * 16 + 14]); let L = B.get(k); if (!L) B.set(k, L = []); L.push(i); }
  if (B.size < 2) return null;
  const out = [];
  for (const L of B.values()) {
    const m = new THREE.InstancedMesh(o.geometry, o.material, L.length);
    L.forEach((i, j) => { m.instanceMatrix.array.set(M.subarray(i * 16, i * 16 + 16), j * 16); });
    if (C) { m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(L.length * 3), 3); L.forEach((i, j) => m.instanceColor.array.set(C.subarray(i * 3, i * 3 + 3), j * 3)); }
    out.push(m);
  }
  return out;
}

// efeitos que mexem a cada quadro (trânsito, mar, barcos, chafariz)
const fx = {};
function resetFx() { Object.assign(fx, { jets: [], boats: [], traffic: null, trafficLights: null, cars: [], waterTex: null, t: 0 }); }
fx.update = function (dt) {
  this.t += dt;
  if (this.traffic) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V3(0, 1, 0), one = V3(1, 1, 1), p = V3(0, 0, 0);
    this.cars.forEach((a, i) => { m.compose(p.set(a.x, 0, a.y), q.setFromAxisAngle(up, -(a.h || 0)), one); this.traffic.setMatrixAt(i, m); if (this.trafficLights) this.trafficLights.setMatrixAt(i, m); });
    this.traffic.instanceMatrix.needsUpdate = true; if (this.trafficLights) this.trafficLights.instanceMatrix.needsUpdate = true;
  }
  if (this.waterTex) { this.waterTex.offset.x = this.t * 0.004; this.waterTex.offset.y = Math.sin(this.t * 0.2) * 0.01; }
  for (const b of this.boats) { b.position.y = Math.sin(this.t * 1.3 + b.userData.ph) * 0.15; b.rotation.z = Math.sin(this.t * 0.9 + b.userData.ph) * 0.04; }
  for (const j of this.jets) { const s = 1 + Math.sin(this.t * 6) * 0.05; j.scale.set(s, 1 + Math.sin(this.t * 4.3) * 0.08, s); }
};
function rngf(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

// PILOTAR — carro simples (trânsito e estacionados) e as luzes dele: um desenho só, repetido por instância
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
// pinta uma geometria com uma cor (atributo de cor por vértice) e tira o índice (para juntar com outras)
const paint = (g, col) => { g = g.index ? g.toNonIndexed() : g; const c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); return g; };
const place = (g, x, y, z, rotY = 0) => { g.rotateY(rotY); g.translate(x, y, z); return g; };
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


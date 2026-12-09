// PILOTAR — painel de instrumentos de cada carro, desenhado em canvas: ponteiros de verdade (giro, velocidade, turbo),
// marcha, luzes de troca e as telas de cada um. O fundo (mostradores, números, logos) é desenhado uma vez; por quadro só
// os ponteiros e os números que mudam. Coordenadas lógicas 520 × 170.
const PI = Math.PI, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), W = 520, H = 170;
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ------------------------------------------------ peças de desenho
const txt = (g, s, x, y, size, col, { w = 600, al = 'center', f = 'Inter', it = false, base = 'middle' } = {}) => { g.font = `${it ? 'italic ' : ''}${w} ${size}px ${f}, system-ui, sans-serif`; g.fillStyle = col; g.textAlign = al; g.textBaseline = base; g.fillText(s, x, y); };
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
const ang = (o, v) => o.a0 + (o.a1 - o.a0) * clamp((v - o.min) / (o.max - o.min), 0, 1);
// aro cromado / prateado
function bezel(g, x, y, r, w, kind = 'chrome') {
  const gr = g.createLinearGradient(x - r, y - r, x + r, y + r);
  if (kind === 'chrome') { gr.addColorStop(0, '#f4f6f8'); gr.addColorStop(0.35, '#6d7177'); gr.addColorStop(0.55, '#dfe3e7'); gr.addColorStop(1, '#43474c'); }
  else if (kind === 'dark') { gr.addColorStop(0, '#55585c'); gr.addColorStop(0.5, '#1c1d1f'); gr.addColorStop(1, '#3a3c40'); }
  else { gr.addColorStop(0, '#c9ccd0'); gr.addColorStop(0.5, '#7c8086'); gr.addColorStop(1, '#a9adb2'); }
  g.beginPath(); g.arc(x, y, r + w, 0, PI * 2); g.arc(x, y, r, 0, PI * 2, true); g.fillStyle = gr; g.fill();
}
// mostrador: fundo, faixa vermelha, traços e números
function dial(g, x, y, r, o) {
  const face = g.createRadialGradient(x, y - r * 0.3, r * 0.1, x, y, r);
  face.addColorStop(0, o.face2 || '#1b1c1f'); face.addColorStop(1, o.face || '#050506');
  g.beginPath(); g.arc(x, y, r, 0, PI * 2); g.fillStyle = face; g.fill();
  if (o.red) { g.beginPath(); g.arc(x, y, r * (o.redR || 0.9), ang(o, o.red[0]), ang(o, o.red[1])); g.strokeStyle = o.redC || '#e01b1b'; g.lineWidth = r * (o.redW || 0.07); g.stroke(); }
  const tR = o.tickR || 0.95;
  for (let v = o.min; v <= o.max + 1e-6; v += o.minor) {
    const a = ang(o, v), maj = Math.abs(v / o.major - Math.round(v / o.major)) < 1e-6, L = maj ? (o.tl || 0.13) : (o.ts || 0.065);
    const c = o.red && v >= o.red[0] - 1e-6 && o.redTicks !== false ? (o.redC || '#e01b1b') : (o.tick || '#e9e9e9');
    g.beginPath(); g.moveTo(x + Math.cos(a) * r * tR, y + Math.sin(a) * r * tR); g.lineTo(x + Math.cos(a) * r * (tR - L), y + Math.sin(a) * r * (tR - L));
    g.strokeStyle = c; g.lineWidth = maj ? (o.tw || 2.2) : 1.1; g.stroke();
  }
  for (let v = o.min; v <= o.max + 1e-6; v += o.lab) {
    const a = ang(o, v), R = r * (o.numR || 0.68), c = o.red && v >= o.red[0] - 1e-6 && o.redNums ? (o.redC || '#e01b1b') : (o.num || '#f2f2f2');
    txt(g, o.fmt ? o.fmt(v) : String(v), x + Math.cos(a) * R, y + Math.sin(a) * R + 0.5, r * (o.ns || 0.19), c, { w: o.nw || 600, f: o.nf || 'Inter', it: !!o.nit });
  }
}
// ponteiro afinado com brilho e cubo
function needle(g, x, y, r, a, o = {}) {
  const len = r * (o.len || 0.9), tail = r * (o.tail || 0.18), w = o.w || 3.2, c = Math.cos(a), s = Math.sin(a), nx = -s, ny = c;
  g.save(); g.shadowColor = o.glow || o.c || '#ff3b1f'; g.shadowBlur = o.blur ?? 6;
  g.beginPath(); g.moveTo(x - c * tail + nx * w * 0.9, y - s * tail + ny * w * 0.9); g.lineTo(x + c * len + nx * 0.6, y + s * len + ny * 0.6);
  g.lineTo(x + c * len - nx * 0.6, y + s * len - ny * 0.6); g.lineTo(x - c * tail - nx * w * 0.9, y - s * tail - ny * w * 0.9); g.closePath();
  g.fillStyle = o.c || '#ff3b1f'; g.fill(); g.restore();
  const hr = r * (o.hub || 0.1), hg = g.createRadialGradient(x - hr * 0.3, y - hr * 0.3, 1, x, y, hr);
  hg.addColorStop(0, o.hub1 || '#5a5d62'); hg.addColorStop(1, o.hub2 || '#111214');
  g.beginPath(); g.arc(x, y, hr, 0, PI * 2); g.fillStyle = hg; g.fill();
}
// barra em arco (painel digital)
function arcBar(g, x, y, r, w, a0, a1, f, on, off, segs = 0) {
  if (segs) {
    const da = (a1 - a0) / segs;
    for (let i = 0; i < segs; i++) { g.beginPath(); g.arc(x, y, r, a0 + da * i + da * 0.12, a0 + da * (i + 1) - da * 0.12); g.strokeStyle = (i + 0.5) / segs <= f ? (typeof on === 'function' ? on(i / segs) : on) : off; g.lineWidth = w; g.stroke(); }
    return;
  }
  g.beginPath(); g.arc(x, y, r, a0, a1); g.strokeStyle = off; g.lineWidth = w; g.stroke();
  if (f > 0) { g.beginPath(); g.arc(x, y, r, a0, a0 + (a1 - a0) * clamp(f, 0, 1)); g.strokeStyle = on; g.lineWidth = w; g.stroke(); }
}
// tela (TFT): vidro escuro com reflexo leve
function screen(g, x, y, w, h, r = 8, col = '#07080a') {
  rr(g, x, y, w, h, r); g.fillStyle = col; g.fill();
  const gl = g.createLinearGradient(x, y, x, y + h); gl.addColorStop(0, 'rgba(255,255,255,.05)'); gl.addColorStop(0.5, 'rgba(255,255,255,0)'); g.fillStyle = gl; g.fill();
  g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 1; g.stroke();
}
// carcaça do painel (o "capuz" escuro atrás dos mostradores)
function housing(g, kind) {
  g.save(); rr(g, 2, 4, W - 4, H - 6, 34);
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(22,22,24,.94)'); gr.addColorStop(1, 'rgba(6,6,7,.94)'); g.fillStyle = gr; g.fill();
  if (kind === 'carbon') {   // fibra de carbono (GT-R)
    g.clip(); for (let y = 0; y < H; y += 6) for (let x = 0; x < W; x += 6) { g.fillStyle = ((x + y) / 6) % 2 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.25)'; g.fillRect(x, y, 6, 3); g.fillStyle = ((x + y) / 6) % 2 ? 'rgba(0,0,0,.25)' : 'rgba(255,255,255,.035)'; g.fillRect(x, y + 3, 6, 3); }
  }
  g.restore(); rr(g, 2, 4, W - 4, H - 6, 34); g.strokeStyle = 'rgba(255,255,255,.1)'; g.lineWidth = 1.5; g.stroke();
}
const gearTxt = c => c.gear === -1 ? 'R' : c.speed < 0.3 && !c.thr && !c.manual ? 'N' : String(c.gear);
const gc = (c, col) => c.deny > 0 ? '#ff4a3d' : col;   // troca recusada: a marcha fica vermelha
const tireCol = t => t < 60 ? '#4aa8ff' : t < 85 ? '#3ddc6b' : t < 108 ? '#9be35a' : t < 125 ? '#f5a524' : '#ff4a3d';

// ------------------------------------------------ os painéis
// valores de cada quadro (já suavizados): s.rpm, s.kmh, s.psi, s.f (fração do giro até o corte), c = carro
const STYLES = {
  // Fiat Uno Mille Fire: velocímetro grande no meio (sem conta-giros, como o de verdade), combustível e temperatura
  // dos lados, hodômetro no LCD. Ponteiros laranja. Passou de 200 km/h (o da escada), o ponteiro bate no pino e treme.
  uno: {
    V: { min: 0, max: 200, a0: PI * 0.78, a1: PI * 2.22, major: 20, minor: 10, lab: 20, numR: 0.7, ns: 0.15, nw: 500, tick: '#efece4', num: '#efece4' },
    F: { min: 0, max: 1, a0: PI * 1.18, a1: PI * 1.82, major: 0.5, minor: 0.25, lab: 1, fmt: v => v ? 'F' : 'E', numR: 0.6, ns: 0.24, nw: 700, red: [0, 0.12], tick: '#efece4', num: '#efece4' },
    C: { min: 50, max: 130, a0: PI * 1.18, a1: PI * 1.82, major: 40, minor: 20, lab: 80, fmt: v => v < 90 ? 'C' : 'H', numR: 0.6, ns: 0.24, nw: 700, red: [112, 130], tick: '#efece4', num: '#efece4' },
    bg(g) {
      housing(g);
      bezel(g, 260, 90, 74, 3, 'dark'); dial(g, 260, 90, 74, this.V); txt(g, 'km/h', 260, 62, 8, '#a8a59c', { w: 500 });
      bezel(g, 108, 98, 42, 2.5, 'dark'); dial(g, 108, 98, 42, this.F); txt(g, 'COMB.', 108, 118, 7, '#a8a59c', { w: 600 });
      bezel(g, 412, 98, 42, 2.5, 'dark'); dial(g, 412, 98, 42, this.C); txt(g, '°C', 412, 118, 7, '#a8a59c', { w: 600 });
      txt(g, 'FIAT', 260, 26, 9, '#6f6c66', { w: 800 });
      screen(g, 226, 124, 68, 22, 4, '#0f120c');
    },
    fg(g, s, c, t) {
      const over = s.kmh > this.V.max, mach = s.kmh / 1235;   // passou do fim do velocímetro: o LCD mostra a velocidade (e o Mach)
      txt(g, over ? (mach >= 0.8 ? `${Math.round(s.kmh)} M${mach.toFixed(1)}` : `${gearTxt(c)}  ${Math.round(s.kmh)} km/h`) : `${gearTxt(c)}  ${String(Math.round(s.odo || 0)).padStart(6, '0')}`, 260, 135.5, 9, over && mach >= 1 && t % 0.5 < 0.25 ? '#fff1d6' : gc(c, '#ffb35c'), { w: 600, f: 'JetBrains Mono' });
      needle(g, 108, 98, 42, ang(this.F, s.fuel), { c: '#ff7a1a', len: 0.8, w: 2.2 });
      needle(g, 412, 98, 42, ang(this.C, s.cool), { c: '#ff7a1a', len: 0.8, w: 2.2 });
      needle(g, 260, 90, 74, ang(this.V, s.kmh) + (over ? Math.sin(t * 55) * 0.025 + Math.sin(t * 23) * 0.015 : 0), { c: '#ff7a1a', len: 0.88 });
      if (c.input && c.input.hb) { g.beginPath(); g.arc(178, 140, 7, 0, PI * 2); g.strokeStyle = '#ff3b2f'; g.lineWidth = 2; g.stroke(); txt(g, '!', 178, 140.5, 9, '#ff3b2f', { w: 800 }); }
    },
  },
  // carro comum (frota do trânsito, modo admin): dois mostradores analógicos de fundo preto, marcha e hodômetro no LCD
  comum: {
    T: { min: 0, max: 8, a0: PI * 0.75, a1: PI * 2.25, major: 1, minor: 0.5, lab: 1, red: [6.5, 8], numR: 0.68, ns: 0.2, nw: 500 },
    V: { min: 0, max: 220, a0: PI * 0.75, a1: PI * 2.25, major: 20, minor: 10, lab: 40, numR: 0.66, ns: 0.17, nw: 500 },
    bg(g) {
      housing(g);
      bezel(g, 150, 88, 70, 3, 'dark'); dial(g, 150, 88, 70, this.T);
      bezel(g, 370, 88, 70, 3, 'dark'); dial(g, 370, 88, 70, this.V);
      txt(g, 'x1000 rpm', 150, 122, 8, '#9a9a9a', { w: 500 }); txt(g, 'km/h', 370, 122, 8, '#9a9a9a', { w: 500 });
      screen(g, 236, 66, 48, 44, 5, '#0b0f0c');
    },
    fg(g, s, c) {
      txt(g, gearTxt(c), 260, 82, 20, gc(c, '#9ff0b0'), { w: 700, f: 'JetBrains Mono' });
      txt(g, `${String(Math.round(s.odo || 0)).padStart(6, '0')}`, 260, 101, 8, '#7fcf92', { f: 'JetBrains Mono' });
      needle(g, 150, 88, 70, ang(this.T, s.rpm / 1000), { c: '#ff5a1f', len: 0.86 });
      needle(g, 370, 88, 70, ang(this.V, s.kmh), { c: '#ff5a1f', len: 0.86 });
      if (c.input && c.input.hb) { g.beginPath(); g.arc(260, 132, 7, 0, PI * 2); g.strokeStyle = '#ff3b2f'; g.lineWidth = 2; g.stroke(); txt(g, '!', 260, 132.5, 9, '#ff3b2f', { w: 800 }); }
    },
  },
  // Porsche 911 GT3 RS (992): conta-giros analógico no centro até 10 mil (faixa vermelha em 9), marcha e velocidade
  // digitais dentro dele, luzes de troca à esquerda e à direita e duas telas de 7" (tela de pista: pneus e forças G)
  gt3rs: {
    T: { min: 0, max: 10, a0: PI * 0.72, a1: PI * 2.28, major: 1, minor: 0.25, lab: 1, red: [9, 10], numR: 0.7, ns: 0.2, nw: 500 },
    bg(g) {
      housing(g);
      screen(g, 18, 26, 150, 124, 12); screen(g, 352, 26, 150, 124, 12);
      bezel(g, 260, 90, 74, 4, 'silver'); dial(g, 260, 90, 74, this.T);
      txt(g, 'x1000/min', 260, 52, 8, '#9a9a9a', { w: 500 }); txt(g, 'GT3 RS', 260, 63, 10, '#e9e9e9', { w: 800, it: true });
      rr(g, 236, 106, 48, 34, 5); g.fillStyle = '#0d0e10'; g.fill(); g.strokeStyle = 'rgba(255,255,255,.12)'; g.stroke();
      txt(g, 'PNEUS', 93, 40, 9, '#9a9a9a', { w: 700 }); txt(g, 'FORÇA G', 427, 40, 9, '#9a9a9a', { w: 700 });
      g.strokeStyle = 'rgba(255,255,255,.15)'; g.lineWidth = 1; g.beginPath(); g.arc(427, 94, 40, 0, PI * 2); g.stroke(); g.beginPath(); g.arc(427, 94, 20, 0, PI * 2); g.stroke();
      g.beginPath(); g.moveTo(387, 94); g.lineTo(467, 94); g.moveTo(427, 54); g.lineTo(427, 134); g.stroke();
    },
    fg(g, s, c, t) {
      // luzes de troca (verde, amarelo, vermelho; no corte piscam)
      const n = 5, cols = ['#3ddc6b', '#3ddc6b', '#ffcc1a', '#ffcc1a', '#ff2a1a'], on = clamp((s.f - 0.72) / 0.26, 0, 1) * n, blink = s.f > 0.985 && (t * 12 | 0) % 2;
      for (const x of [171, 343]) for (let i = 0; i < n; i++) { const lit = blink ? 0 : i < on; rr(g, x, 120 - i * 15, 6, 11, 2); g.fillStyle = lit ? cols[i] : 'rgba(255,255,255,.07)'; if (lit) { g.shadowColor = cols[i]; g.shadowBlur = 8; } g.fill(); g.shadowBlur = 0; }
      txt(g, gearTxt(c), 260, 118, 22, gc(c, '#ffffff'), { w: 700, f: 'JetBrains Mono' });
      txt(g, `${Math.round(s.kmh)}`, 260, 134, 10, '#d0d0d0', { w: 600, f: 'JetBrains Mono' });
      needle(g, 260, 90, 74, ang(this.T, s.rpm / 1000), { c: '#f4f4f4', glow: '#ffffff', blur: 4, len: 0.92, w: 2.6, hub: 0.13 });
      // pneus: temperatura de cada um
      c.tires.forEach((w, i) => { const x = 62 + (i % 2) * 40, y = 52 + (i >> 1) * 46; rr(g, x, y, 22, 34, 6); g.fillStyle = tireCol(w.tc); g.fill(); txt(g, `${Math.round(w.tc)}°`, x + 11 + (i % 2 ? 26 : -26), y + 17, 10, '#e9e9e9', { f: 'JetBrains Mono' }); });
      txt(g, `FREIO ${Math.round(Math.max(...(c.bT || [0])))}°`, 93, 140, 9, '#bdbdbd', { f: 'JetBrains Mono' });
      const gx = clamp((c.ay || 0) / 9.81 / 1.6, -1, 1), gy = clamp(-(c.ax || 0) / 9.81 / 1.6, -1, 1);
      g.beginPath(); g.arc(427 + gx * 40, 94 + gy * 40, 5, 0, PI * 2); g.fillStyle = '#ffcc1a'; g.shadowColor = '#ffcc1a'; g.shadowBlur = 8; g.fill(); g.shadowBlur = 0;
      txt(g, `${Math.hypot(c.ax || 0, c.ay || 0) / 9.81 > 0.05 ? (Math.hypot(c.ax || 0, c.ay || 0) / 9.81).toFixed(2) : '0.00'} g`, 427, 144, 10, '#e9e9e9', { f: 'JetBrains Mono' });
    },
  },
  // Honda Civic Type R (FL5): painel digital de 10,2" no modo +R — conta-giros em arco vermelho, luzes de troca em cima,
  // marcha grande no meio, pressão do turbo à esquerda e medidor de G à direita
  typer: {
    bg(g) {
      housing(g); screen(g, 14, 12, 492, 148, 22, '#050506');
      txt(g, '+R', 470, 140, 18, '#e4002b', { w: 900, it: true });
      txt(g, 'TURBO', 92, 46, 9, '#9a9a9a', { w: 700 }); txt(g, 'psi', 92, 118, 9, '#9a9a9a', { w: 600 });
      txt(g, 'G', 428, 46, 9, '#9a9a9a', { w: 700 });
      g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 1; g.beginPath(); g.arc(428, 96, 34, 0, PI * 2); g.stroke(); g.beginPath(); g.moveTo(394, 96); g.lineTo(462, 96); g.moveTo(428, 62); g.lineTo(428, 130); g.stroke();
      // números do conta-giros por fora do arco
      for (let v = 0; v <= 8; v++) { const a = PI * 0.9 + PI * 1.2 * v / 8; txt(g, String(v), 260 + Math.cos(a) * 104, 128 + Math.sin(a) * 104, 11, v >= 7 ? '#e4002b' : '#d8d8d8', { w: 700 }); }
      txt(g, 'x1000 r/min', 260, 66, 7, '#8a8a8a', { w: 600 });
    },
    fg(g, s, c, t) {
      const f = clamp(s.rpm / 8000, 0, 1);
      arcBar(g, 260, 128, 88, 14, PI * 0.9, PI * 2.1, f, x => x > 0.86 ? '#ff2a3a' : '#e4002b', 'rgba(255,255,255,.07)', 48);
      // luzes de troca: 3 verdes, 3 âmbar, 3 vermelhas e piscam no corte
      const on = clamp((s.f - 0.7) / 0.27, 0, 1) * 9, blink = s.f > 0.985 && (t * 12 | 0) % 2;
      for (let i = 0; i < 9; i++) { const col = i < 3 ? '#3ddc6b' : i < 6 ? '#ffb31a' : '#ff2a1a', lit = !blink && i < on; rr(g, 196 + i * 14.5, 10, 10, 6, 2); g.fillStyle = lit ? col : 'rgba(255,255,255,.06)'; if (lit) { g.shadowColor = col; g.shadowBlur = 8; } g.fill(); g.shadowBlur = 0; }
      txt(g, gearTxt(c), 260, 106, 50, gc(c, '#ffffff'), { w: 800, it: true });
      txt(g, `${Math.round(s.kmh)}`, 260, 144, 20, '#ffffff', { w: 700, f: 'JetBrains Mono' }); txt(g, 'km/h', 300, 147, 8, '#9a9a9a', { al: 'left' });
      arcBar(g, 92, 96, 30, 7, PI * 0.75, PI * 2.25, clamp(s.psi / 30, 0, 1), '#e4002b', 'rgba(255,255,255,.08)');
      txt(g, `${s.psi >= 0 ? s.psi.toFixed(1) : (-s.psi).toFixed(1)}`, 92, 98, 15, '#ffffff', { w: 700, f: 'JetBrains Mono' });
      const gx = clamp((c.ay || 0) / 9.81 / 1.4, -1, 1), gy = clamp(-(c.ax || 0) / 9.81 / 1.4, -1, 1);
      g.beginPath(); g.arc(428 + gx * 34, 96 + gy * 34, 4.5, 0, PI * 2); g.fillStyle = '#e4002b'; g.shadowColor = '#e4002b'; g.shadowBlur = 8; g.fill(); g.shadowBlur = 0;
    },
  },
  // Mercedes C63 AMG (W204): três tubos com aro cromado — conta-giros (vermelho a partir de 7.200) à esquerda,
  // velocímetro até 320 km/h no centro com a tela (marcha do SPEEDSHIFT), combustível e temperatura à direita
  c63: {
    T: { min: 0, max: 8, a0: PI * 0.75, a1: PI * 2.25, major: 1, minor: 0.25, lab: 1, red: [7.2, 8], numR: 0.66, ns: 0.21, nw: 500 },
    V: { min: 0, max: 320, a0: PI * 0.75, a1: PI * 2.25, major: 20, minor: 10, lab: 40, numR: 0.7, ns: 0.15, nw: 500 },
    F: { min: 0, max: 1, a0: PI * 0.8, a1: PI * 1.2, major: 0.5, minor: 0.25, lab: 0.5, fmt: v => v === 0 ? '0' : v === 1 ? '1/1' : '½', numR: 0.62, ns: 0.15 },
    C: { min: 40, max: 120, a0: PI * 1.8, a1: PI * 2.2, major: 40, minor: 20, lab: 40, red: [110, 120], numR: 0.62, ns: 0.15 },
    bg(g) {
      housing(g);
      bezel(g, 112, 92, 62, 6, 'chrome'); dial(g, 112, 92, 62, this.T);
      bezel(g, 408, 92, 62, 6, 'chrome'); dial(g, 408, 92, 62, { ...this.F, red: null }); dial(g, 408, 92, 62, { ...this.C, face: 'rgba(0,0,0,0)', face2: 'rgba(0,0,0,0)' });
      bezel(g, 260, 86, 78, 7, 'chrome'); dial(g, 260, 86, 78, this.V);
      txt(g, 'AMG', 112, 128, 12, '#e9e9e9', { w: 900, it: true }); txt(g, '1/min x1000', 112, 116, 6.5, '#9a9a9a');
      txt(g, 'km/h', 260, 52, 8, '#9a9a9a'); txt(g, '⛽', 394, 134, 10, '#d0d0d0'); txt(g, '°C', 422, 134, 9, '#d0d0d0');
      rr(g, 232, 96, 56, 40, 4); g.fillStyle = '#0b0c0d'; g.fill(); g.strokeStyle = 'rgba(255,255,255,.12)'; g.stroke();
    },
    fg(g, s, c) {
      const gt = gearTxt(c); txt(g, gt === 'R' || gt === 'N' ? gt : (c.manual ? 'M' : 'D') + gt, 260, 108, 15, gc(c, '#e8ecf0'), { w: 700, f: 'JetBrains Mono' });
      txt(g, c.manual ? 'M' : 'S+', 260, 126, 9, '#9fb8c8', { w: 700, f: 'JetBrains Mono' });
      needle(g, 112, 92, 62, ang(this.T, s.rpm / 1000), { c: '#ff3b1f', len: 0.88 });
      needle(g, 408, 92, 62, ang(this.F, s.fuel), { c: '#ff3b1f', len: 0.62, w: 2.4, hub: 0.12 });
      needle(g, 408, 92, 62, ang(this.C, s.cool), { c: '#ff3b1f', len: 0.62, w: 2.4, hub: 0.12 });
      needle(g, 260, 86, 78, ang(this.V, s.kmh), { c: '#ff3b1f', len: 0.9 });
    },
  },
  // Nissan GT-R (R35, 2017): fundo de fibra de carbono, velocímetro até 340 km/h à esquerda, conta-giros grande no centro
  // com a luz de troca, e à direita a tela da marcha com combustível e temperatura
  gtr: {
    T: { min: 0, max: 9, a0: PI * 0.75, a1: PI * 2.25, major: 1, minor: 0.25, lab: 1, red: [7, 9], numR: 0.68, ns: 0.2, nw: 600, redNums: true },
    V: { min: 0, max: 340, a0: PI * 0.75, a1: PI * 2.25, major: 20, minor: 10, lab: 40, numR: 0.7, ns: 0.15, nw: 600 },
    bg(g) {
      housing(g, 'carbon');
      bezel(g, 112, 94, 60, 4, 'dark'); dial(g, 112, 94, 60, { ...this.V, face: '#0b0b0d', face2: '#1d1e22' });
      bezel(g, 262, 86, 78, 5, 'dark'); dial(g, 262, 86, 78, { ...this.T, face: '#0b0b0d', face2: '#202126' });
      txt(g, 'km/h', 112, 122, 7, '#9a9a9a'); txt(g, 'x1000 r/min', 262, 120, 7, '#9a9a9a'); txt(g, 'GT-R', 262, 135, 13, '#e9e9e9', { w: 900, it: true });
      screen(g, 352, 26, 150, 124, 14, '#08080a'); txt(g, 'MARCHA', 427, 40, 8, '#9a9a9a', { w: 700 });
      txt(g, 'COMB.', 370, 118, 7, '#9a9a9a', { al: 'left' }); txt(g, 'ÁGUA', 370, 134, 7, '#9a9a9a', { al: 'left' });
    },
    fg(g, s, c, t) {
      const up = s.f > 0.93 && c.gear > 0 && c.gear < (c.s.box.r.length);
      g.beginPath(); g.arc(262, 56, 5, 0, PI * 2); g.fillStyle = up && (t * 10 | 0) % 2 ? '#ffb31a' : 'rgba(255,179,26,.12)'; if (up) { g.shadowColor = '#ffb31a'; g.shadowBlur = 10; } g.fill(); g.shadowBlur = 0;
      txt(g, gearTxt(c), 427, 82, 52, gc(c, '#ff6a1a'), { w: 800, f: 'JetBrains Mono' });
      txt(g, c.manual ? 'M' : 'A', 470, 50, 10, '#ffb88a', { w: 700, f: 'JetBrains Mono' }); txt(g, 'R', 384, 50, 10, '#ff6a1a', { w: 800 });
      for (let i = 0; i < 10; i++) { rr(g, 402 + i * 9, 113, 7, 7, 1.5); g.fillStyle = i < s.fuel * 10 ? '#ff6a1a' : 'rgba(255,255,255,.08)'; g.fill(); rr(g, 402 + i * 9, 129, 7, 7, 1.5); g.fillStyle = i < (s.cool - 40) / 80 * 10 ? '#ff6a1a' : 'rgba(255,255,255,.08)'; g.fill(); }
      needle(g, 112, 94, 60, ang(this.V, s.kmh), { c: '#ff2a1a', len: 0.88 });
      needle(g, 262, 86, 78, ang(this.T, s.rpm / 1000), { c: '#ff2a1a', len: 0.9 });
    },
  },
  // Ferrari 812 Superfast: conta-giros analógico amarelo no centro (até 10.000, faixa vermelha a partir de 9.000) com a
  // marcha numa janela embaixo, duas telas TFT de 7" dos lados (velocidade e modo do manettino à esquerda; pneus,
  // água e combustível à direita) e as luzes vermelhas de troca (no aro do volante, no carro de verdade)
  f812: {
    T: { min: 0, max: 10, a0: PI * 0.72, a1: PI * 2.28, major: 1, minor: 0.5, lab: 1, red: [9, 10], numR: 0.68, ns: 0.21, nw: 700, face: '#d9a40c', face2: '#ffd43b', tick: '#141414', num: '#141414', redC: '#d01414', redNums: true, redW: 0.09 },
    bg(g) {
      housing(g);
      screen(g, 18, 26, 150, 124, 12); screen(g, 352, 26, 150, 124, 12);
      bezel(g, 260, 90, 74, 4, 'dark'); dial(g, 260, 90, 74, this.T);
      txt(g, 'x1000 giri/min', 260, 69, 7, '#3a2c00', { w: 700 });
      rr(g, 242, 108, 36, 30, 5); g.fillStyle = '#0b0b0c'; g.fill(); g.strokeStyle = 'rgba(0,0,0,.5)'; g.stroke();
      txt(g, 'km/h', 93, 104, 9, '#9a9a9a', { w: 600 });
      txt(g, 'PNEUS', 400, 38, 8, '#9a9a9a', { w: 700 }); txt(g, 'ÁGUA', 456, 38, 8, '#9a9a9a', { w: 700 }); txt(g, 'COMB.', 456, 88, 8, '#9a9a9a', { w: 700 });
    },
    fg(g, s, c, t) {
      // luzes de troca: vermelhas acendendo de fora para dentro; no corte piscam
      const n = 5, on = clamp((s.f - 0.78) / 0.2, 0, 1) * n, blink = s.f > 0.985 && (t * 12 | 0) % 2;
      for (const x of [171, 343]) for (let i = 0; i < n; i++) { const lit = !blink && i < on; rr(g, x, 120 - i * 15, 6, 11, 2); g.fillStyle = lit ? '#ff2418' : 'rgba(255,255,255,.07)'; if (lit) { g.shadowColor = '#ff2418'; g.shadowBlur = 9; } g.fill(); g.shadowBlur = 0; }
      txt(g, gearTxt(c), 260, 124, 22, gc(c, '#ffffff'), { w: 700, f: 'JetBrains Mono' });
      needle(g, 260, 90, 74, ang(this.T, s.rpm / 1000), { c: '#e3170f', glow: '#ff3b1f', blur: 3, len: 0.93, w: 2.8, hub: 0.14, hub1: '#2a2a2c', hub2: '#050506' });
      // tela esquerda: velocidade e o manettino
      txt(g, `${Math.round(s.kmh)}`, 93, 76, 40, '#ffffff', { w: 600, f: 'JetBrains Mono' });
      const man = { conforto: 'SPORT', esporte: 'RACE', drift: 'CT OFF', off: 'ESC OFF' }[c.aid && c.aid.id] || 'SPORT';
      rr(g, 48, 118, 90, 20, 5); g.fillStyle = man === 'ESC OFF' ? '#d01414' : man === 'CT OFF' ? '#e8a10c' : '#1b1c20'; g.fill();
      txt(g, man, 93, 128.5, 10, man === 'SPORT' || man === 'RACE' ? '#ffd43b' : '#0b0b0c', { w: 800 });
      txt(g, c.manual ? 'M' : 'AUTO', 34, 40, 8, '#ffd43b', { al: 'left', w: 700 });
      // tela direita: temperatura dos pneus, água e combustível
      c.tires.forEach((w, i) => { const x = 381 + (i % 2) * 24, y = 50 + (i >> 1) * 46; rr(g, x, y, 14, 32, 4); g.fillStyle = tireCol(w.tc); g.fill(); txt(g, `${Math.round(w.tc)}`, x + 7, y + 40, 8, '#d0d0d0', { f: 'JetBrains Mono' }); });
      txt(g, `${Math.round(s.cool)}°`, 456, 60, 15, s.cool > 112 ? '#ff4a3d' : '#ffffff', { w: 600, f: 'JetBrains Mono' });
      for (let i = 0; i < 8; i++) { rr(g, 436 + (i % 4) * 11, 100 + (i >> 2) * 13, 9, 9, 2); g.fillStyle = i < Math.round(s.fuel * 8) ? '#ffd43b' : 'rgba(255,255,255,.08)'; g.fill(); }
    },
  },
  // Dodge Challenger SRT Demon 170: dois mostradores grandes (conta-giros à esquerda, velocímetro à direita) com aro
  // prateado e, no meio, a tela de 7" com a pressão do compressor (páginas de desempenho SRT) e a marcha
  demon: {
    T: { min: 0, max: 8, a0: PI * 0.75, a1: PI * 2.25, major: 1, minor: 0.5, lab: 1, red: [6.5, 8], numR: 0.68, ns: 0.2, nw: 700 },
    V: { min: 0, max: 340, a0: PI * 0.75, a1: PI * 2.25, major: 20, minor: 10, lab: 40, numR: 0.7, ns: 0.14, nw: 700 },
    bg(g) {
      housing(g);
      bezel(g, 108, 88, 72, 6, 'silver'); dial(g, 108, 88, 72, this.T);
      bezel(g, 412, 88, 72, 6, 'silver'); dial(g, 412, 88, 72, this.V);
      txt(g, 'SRT', 108, 122, 12, '#e9e9e9', { w: 900, it: true }); txt(g, 'RPM x1000', 108, 136, 6.5, '#9a9a9a');
      txt(g, 'km/h', 412, 124, 8, '#9a9a9a');
      screen(g, 196, 24, 128, 126, 10, '#060607'); txt(g, 'DEMON 170', 260, 36, 9, '#e01b1b', { w: 900, it: true }); txt(g, 'COMPRESSOR', 260, 118, 7, '#9a9a9a', { w: 700 });
    },
    fg(g, s, c) {
      txt(g, gearTxt(c), 260, 64, 30, gc(c, '#ffffff'), { w: 800, f: 'JetBrains Mono' });
      arcBar(g, 260, 108, 32, 7, PI * 1.05, PI * 1.95, clamp(s.psi / 22, 0, 1), '#e01b1b', 'rgba(255,255,255,.08)');
      txt(g, `${Math.max(0, s.psi).toFixed(1)} psi`, 260, 136, 12, '#ffffff', { w: 700, f: 'JetBrains Mono' });
      needle(g, 108, 88, 72, ang(this.T, s.rpm / 1000), { c: '#ff2a1a', len: 0.9 });
      needle(g, 412, 88, 72, ang(this.V, s.kmh), { c: '#ff2a1a', len: 0.9 });
    },
  },
};
const PSI = 14.504;

export class Painel {
  constructor(cv) { this.cv = cv; this.g = cv.getContext('2d'); this.bg = document.createElement('canvas'); this.id = null; this.px = 0; this.s = { rpm: 0, kmh: 0, psi: 0, f: 0, fuel: 0.82, cool: 45 }; this.t = 0; this.sweep = 0; }
  // carro novo: escolhe o painel e faz a varredura dos ponteiros (como ao dar a partida)
  set(def) {
    const id = STYLES[def.id] ? def.id : def.fid === 'unoesc' || def.fid === 'uno' ? 'uno' : def.fleet ? 'comum:' + def.id : 'gt3rs';
    if (id !== this.id) {
      this.id = id; this.px = 0;
      if (def.fleet && id !== 'uno') { const hi = Math.ceil((def.spec.rpmHi + 600) / 1000); this.st = { ...STYLES.comum, T: { ...STYLES.comum.T, max: hi, red: [Math.round(def.spec.rpmHi / 500) / 2, hi] } }; }   // conta-giros do motor de cada um
      else this.st = STYLES[id];
    }
    this.sweep = 1.3; this.s.fuel = 0.82; this.s.cool = 48; this.s.odo = this.s.odo || 30000 + Math.random() * 90000;
  }
  draw(c, dt = 1 / 60) {
    const cv = this.cv, dpr = Math.min(2, window.devicePixelRatio || 1), wpx = Math.round(cv.clientWidth * dpr), hpx = Math.round(wpx * H / W);
    if (!wpx) return;
    if (cv.width !== wpx || cv.height !== hpx) { cv.width = wpx; cv.height = hpx; }
    if (this.px !== wpx) {   // fundo (mostradores) desenhado de novo só quando muda o tamanho ou o carro
      this.px = wpx; const b = this.bg; b.width = wpx; b.height = hpx; const g = b.getContext('2d'); g.setTransform(wpx / W, 0, 0, wpx / W, 0, 0); this.st.bg(g);
    }
    this.t += dt; const s = this.s, S = c.s, k = Math.min(1, dt * 16);
    // ponteiros com um pouco de inércia; varredura na partida
    let rpm = c.rpm, kmh = c.speed * 3.6;
    if (this.sweep > 0) { this.sweep -= dt; const p = Math.sin(clamp(1 - this.sweep / 1.3, 0, 1) * PI); rpm = Math.max(rpm, p * (this.st.T ? this.st.T.max * 1000 : 8000)); kmh = Math.max(kmh, p * (this.st.V ? this.st.V.max : 300)); }
    s.rpm += (rpm - s.rpm) * k; s.kmh += (kmh - s.kmh) * Math.min(1, dt * 10);
    // turbo: pressão real; compressor (Demon): pressão de deslocamento positivo (sobe com o giro e o acelerador)
    const psi = S.turbo ? (c.boost || 0) * PSI : this.id === 'demon' ? 21.3 * Math.pow(clamp(c.thr || 0, 0, 1), 0.8) * sm(900, 4500, c.rpm) : 0;
    s.psi += (psi - s.psi) * Math.min(1, dt * 8);
    s.f = clamp(c.rpm / S.rpmHi, 0, 1);
    s.odo = (s.odo || 0) + c.speed * dt / 1000; s.cool = c.water != null ? s.cool + (c.water - s.cool) * Math.min(1, dt * 2) : s.cool + (92 - s.cool) * dt * 0.02 * (1 + (c.thr || 0));   // água: dano.js (radiador/motor)
    s.fuel = Math.max(0.05, s.fuel - dt * (0.00002 + 0.00012 * (c.thr || 0)));
    const g = this.g; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, wpx, hpx); g.drawImage(this.bg, 0, 0);
    g.setTransform(wpx / W, 0, 0, wpx / W, 0, 0); this.st.fg(g, s, c, this.t);
  }
}

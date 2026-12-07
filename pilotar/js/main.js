import { Car, DriftScore, clamp, withTires, AIDS, AID_ORDER, tireSmoke } from './physics.js?v=2.8.0';
import { buildTrack, spawnPoints, nearest, nearestGlobal, TRACKS } from './tracks.js?v=2.8.0';
import { World } from './render.js?v=2.8.0';
import { Snd } from './audio.js?v=2.8.0';
import { CARS, carById } from './cars.js?v=2.8.0';

const $ = id => document.getElementById(id);
const DATA_URL = 'https://raw.githubusercontent.com/RaphaLima38/RaphaLima38/main/assets/contributions.json';
const PCOL = ['#ffb347', '#ff4a3d'];
const MOBILE = matchMedia('(pointer: coarse)').matches;
const store = { get: (k, d) => { try { const v = localStorage.getItem('pilotar2_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem('pilotar2_' + k, JSON.stringify(v)); } catch (e) {} } };

// ---------------------------------------------------------------- opções
const opt = { track: store.get('track', 'serra'), mode: store.get('mode', 'drift'), phys: store.get('phys', 'drift'), assist: store.get('assist', 'media'), quality: store.get('quality', MOBILE ? 'baixo' : 'alto'), sound: store.get('sound', true),
  car: store.get('car', 'gt3rs'), car2: store.get('car2', 'gt3rs'), paints: store.get('paints', {}), cam: store.get('cam', 'normal'), vol: Object.assign({ master: 1, music: 0.7, engine: 1, fx: 1 }, store.get('vol', {})) };
const ASSIST = { forte: 0.85, media: 0.6, desligada: 0.15 };
// assistências (por tipo de pneu: no modo drift o padrão é sem controle de tração), pneus na largada e desgaste
const aidOf = phys => store.get('aid_' + phys, phys === 'drift' ? 'drift' : 'esporte');
opt.aid = aidOf(opt.phys); opt.tt = store.get('tt', 'ideal'); opt.wear = store.get('wear', false);

// ---------------------------------------------------------------- dados de contribuições
async function loadData() {
  try { const r = await fetch(DATA_URL, { cache: 'no-store' }); if (!r.ok) throw 0; const j = await r.json(); if (j.days && j.days.length) return j; } catch (e) {}
  const out = [], end = new Date(); end.setHours(12); const st = new Date(end); st.setDate(st.getDate() - 364 - st.getDay());
  let s = 38; for (let d = new Date(st); d <= end; d.setDate(d.getDate() + 1)) { s = (s * 16807) % 2147483647; out.push([d.toISOString().slice(0, 10), [0, 0, 0, 1, 1, 2, 3, 4][s % 8]]); }
  return { days: out, total: null, demo: true };
}

// ---------------------------------------------------------------- entrada: teclado, controle e toque
const keys = {};
const KEYS = [
  { gas: ['KeyW'], brake: ['KeyS'], left: ['KeyA'], right: ['KeyD'], hb: ['Space'] },
  { gas: ['ArrowUp'], brake: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], hb: ['ShiftRight'] },
];
const GAME_CODES = new Set(KEYS.flatMap(k => Object.values(k).flat()));
addEventListener('keydown', e => {
  document.body.classList.add('kb');
  if (state.phase === 'menu') { if (world && world.T) menuKey(e); return; }
  if (GAME_CODES.has(e.code)) e.preventDefault();
  if (e.repeat) return; keys[e.code] = 1;
  if (e.code === 'Escape' || e.code === 'KeyP') togglePause();
  if (e.code === 'KeyM') toggleSound();
  if (e.code === 'KeyT' && (state.phase === 'race' || state.phase === 'count')) cycleAid();
  if (e.code === 'KeyR' && (state.phase === 'race' || state.phase === 'paused')) start();
});
addEventListener('keyup', e => { keys[e.code] = 0; });
addEventListener('blur', () => { for (const k in keys) keys[k] = 0; if (state.phase === 'race') togglePause(true); });
const touch = { steer: 0, gas: 0, brake: 0, hb: 0, l: 0, r: 0, wheel: 0, tilt: 0 };
opt.touch = store.get('touch', 'botoes'); opt.autoGas = store.get('autoGas', false);
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let tiltZero = 0, tiltRaw = 0, tiltOn = false;
function enableTilt() {
  const go = () => { if (tiltOn) return; tiltOn = true;
    addEventListener('devicemotion', e => {
      const g = e.accelerationIncludingGravity; if (!g || g.x == null) return;
      const sg = IOS ? -1 : 1, ux = g.x * sg, uy = g.y * sg;
      const th = (screen.orientation ? screen.orientation.angle : (window.orientation || 0)) || 0;
      let d = Math.atan2(-ux, uy) * 180 / Math.PI + th; while (d > 180) d -= 360; while (d < -180) d += 360;
      tiltRaw = d;
    });
  };
  if (window.DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === 'function') DeviceMotionEvent.requestPermission().then(r => { if (r === 'granted') go(); else msg('Permita o sensor de movimento para inclinar', 2); }).catch(() => {});
  else go();
}
function tiltSteer() { let d = tiltRaw - tiltZero; while (d > 180) d -= 360; while (d < -180) d += 360; return clamp(d / 32, -1, 1); }
function setTouchMode(m) {
  opt.touch = m; store.set('touch', m); document.body.dataset.touch = m;
  document.querySelectorAll('[data-touch]').forEach(b => b.classList.toggle('sel', b.dataset.touch === m));
  if (m === 'inclinar') enableTilt();
}
function readInput(p, n) {
  const k = KEYS[p], dz = v => Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88;
  const on = list => list.some(c => keys[c]) ? 1 : 0;
  let inp = { gas: on(k.gas), brake: on(k.brake), steer: on(k.right) - on(k.left), hb: on(k.hb) };
  if (n === 1) {   // 1 jogador: setas também controlam
    const k2 = KEYS[1];
    inp = { gas: Math.max(inp.gas, on(k2.gas)), brake: Math.max(inp.brake, on(k2.brake)), steer: clamp(inp.steer + on(k2.right) - on(k2.left), -1, 1), hb: Math.max(inp.hb, on(k2.hb)) };
  }
  const pad = pads()[n === 1 ? 0 : p];
  if (pad) {
    const sx = dz(pad.axes[0] || 0), bt = i => (pad.buttons[i] ? pad.buttons[i].value : 0);
    if (Math.abs(sx) > 0) inp.steer = Math.sign(sx) * Math.pow(Math.abs(sx), 1.4);
    if (bt(14) || bt(15)) inp.steer = bt(15) - bt(14);
    inp.gas = Math.max(inp.gas, bt(7)); inp.brake = Math.max(inp.brake, bt(6));
    inp.hb = Math.max(inp.hb, bt(0), bt(2), bt(5));
  }
  if (p === 0 && MOBILE && !pad) {
    const st = opt.touch === 'deslizar' ? touch.steer : opt.touch === 'volante' ? touch.wheel : opt.touch === 'inclinar' ? tiltSteer() : touch.r - touch.l;
    inp.steer = st || inp.steer;
    inp.gas = Math.max(inp.gas, touch.gas, opt.autoGas && !touch.brake ? 1 : 0); inp.brake = Math.max(inp.brake, touch.brake); inp.hb = Math.max(inp.hb, touch.hb);
  }
  return inp;
}
const pads = () => navigator.getGamepads ? [...navigator.getGamepads()].filter(p => p && p.connected) : [];
addEventListener('gamepadconnected', e => { document.body.classList.add('pad'); msg(`CONTROLE CONECTADO`, 1.6); hints(); });
addEventListener('gamepaddisconnected', () => { if (!pads().length) document.body.classList.remove('pad'); hints(); });
// menus pelo controle: direcional/analógico navegam, A confirma, B volta, LB/RB trocam pista/carro/aba, Start pausa
const padPrev = {}, padNav = { k: '', t: 0 };
function padMenu() {
  const pad = pads()[0]; if (!pad) return;
  const pressed = i => pad.buttons[i] && pad.buttons[i].pressed, edge = i => { const p = pressed(i), was = padPrev[i]; padPrev[i] = p; return p && !was; };
  const A = edge(0), B = edge(1), L = edge(4), R = edge(5), S = edge(9);
  if (S && (state.phase === 'race' || state.phase === 'count' || state.phase === 'paused')) togglePause();
  if (state.phase === 'menu') {
    const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
    let dx = (pressed(15) || ax > 0.6 ? 1 : 0) - (pressed(14) || ax < -0.6 ? 1 : 0), dy = (pressed(13) || ay > 0.6 ? 1 : 0) - (pressed(12) || ay < -0.6 ? 1 : 0);
    if (dx && dy) { if (Math.abs(ax) > Math.abs(ay)) dy = 0; else dx = 0; }
    const k = dx + ',' + dy, now = performance.now();
    if ((dx || dy) && (k !== padNav.k || now > padNav.t)) { padNav.t = now + (k !== padNav.k ? 380 : 140); document.body.classList.add('kb'); menuDir(dx, dy, true); }
    padNav.k = k;
    if (A || (S && ui.scr === 'title')) menuOk(); else if (S && ui.scr === 'play') start();
    if (B) back();
    if (L || R) menuBumper(R ? 1 : -1);
  } else if (state.phase === 'paused') { if (A) togglePause(); if (B) toMenu(); }
  else if (state.phase === 'results') { if (A) start(); if (B) toMenu(); }
}
if (MOBILE) {
  document.body.classList.add('mobile'); setTouchMode(opt.touch);
  const press = (el, fn) => {
    el.addEventListener('pointerdown', e => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (_) {} fn(1, e); el.classList.add('on'); Snd.init(); });
    const off = e => { fn(0, e); el.classList.remove('on'); };
    el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('lostpointercapture', off);
  };
  // deslizar
  const zone = $('steerZone'), knob = $('steerKnob'); let sid = null, x0 = 0;
  const set = v => { touch.steer = v; knob.style.transform = `translateX(${v * 80}px)`; };
  zone.addEventListener('pointerdown', e => { e.preventDefault(); sid = e.pointerId; x0 = e.clientX; try { zone.setPointerCapture(sid); } catch (_) {} set(0); Snd.init(); });
  zone.addEventListener('pointermove', e => { if (e.pointerId === sid) set(clamp((e.clientX - x0) / 75, -1, 1)); });
  const end = e => { if (e.pointerId === sid) { sid = null; set(0); } };
  zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
  // botões
  press($('btnL'), v => { touch.l = v; }); press($('btnR'), v => { touch.r = v; });
  // volante: gire o dedo em volta do centro
  const wh = $('wheel'); let wid = null, a0 = 0, base = 0;
  const ang = e => { const r = wh.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180 / Math.PI; };
  const setW = d => { touch.wheel = clamp(d / 100, -1, 1); wh.style.transform = `rotate(${clamp(d, -130, 130)}deg)`; };
  wh.addEventListener('pointerdown', e => { e.preventDefault(); wid = e.pointerId; try { wh.setPointerCapture(wid); } catch (_) {} a0 = ang(e); base = touch.wheel * 100; wh.classList.add('on'); Snd.init(); });
  wh.addEventListener('pointermove', e => { if (e.pointerId !== wid) return; let d = ang(e) - a0; while (d > 180) d -= 360; while (d < -180) d += 360; setW(base + d); });
  const wEnd = e => { if (e.pointerId !== wid) return; wid = null; wh.classList.remove('on'); setW(0); };
  wh.addEventListener('pointerup', wEnd); wh.addEventListener('pointercancel', wEnd);
  // pedais
  document.querySelectorAll('.pedal').forEach(el => press(el, v => { touch[el.dataset.k] = v; }));
  $('pauseBtn').addEventListener('click', () => togglePause());
  $('recal').addEventListener('click', () => { tiltZero = tiltRaw; msg('VOLANTE CENTRALIZADO', 1); });
  document.querySelectorAll('[data-touch]').forEach(b => b.onclick = () => setTouchMode(b.dataset.touch));
  const ag = $('autoGas'); ag.classList.toggle('sel', opt.autoGas); ag.onclick = () => { opt.autoGas = !opt.autoGas; store.set('autoGas', opt.autoGas); ag.classList.toggle('sel', opt.autoGas); };
}

// ---------------------------------------------------------------- som
Snd.muted = !opt.sound; Snd.vol = opt.vol;
function toggleSound() { Snd.init(); opt.sound = !opt.sound; store.set('sound', opt.sound); Snd.setMuted(!opt.sound); $('optSound').textContent = opt.sound ? 'Som ligado' : 'Som desligado'; }

// ---------------------------------------------------------------- estado do jogo
const state = { phase: 'menu', cars: [], scores: [], views: [], T: null, raceT: 0, count: 0, two: false, msgT: 0 };
let world, data, cones = [];
const WIND = [1.1, -0.6];

function msg(text, dur = 1.4, big = false) { const m = $('msg'); m.textContent = text; m.classList.toggle('big', big); m.style.opacity = 1; state.msgT = dur; }
const fmt = t => { if (t == null) return '—'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; };

function start() {
  Snd.init();
  const T = state.T = buildTrack(opt.track, data);
  const two = state.two = opt.mode === 'duelo' && !MOBILE;
  world.build(T); Snd.setTheme(T.theme);
  const sp = spawnPoints(T), defs = two ? [carById(opt.car), carById(opt.car2)] : [carById(opt.car)];
  const p1 = paintIdx(defs[0]), paints = [paintOf(defs[0]), two && (defs[1].id === defs[0].id ? paintOf(defs[1], p1 === 1 ? 0 : 1) : paintOf(defs[1]))];
  Snd.setCars(defs); Snd.music(opt.mode === 'tempo' ? 'volta' : 'drift');
  state.cars = defs.map((d, i) => { const c = new Car(i, sp[i][0], sp[i][1], sp[i][2], withTires(d.spec, opt.phys)); c.def = d; c.assist = ASSIST[opt.assist];
    c.aid = AIDS[opt.aid]; c.wearOn = opt.wear; c.warm(opt.tt === 'ideal'); return c; });
  state.views = state.cars.map((c, i) => world.addCar(c, c.def, paints[i]));
  state.scores = state.cars.map(() => new DriftScore());
  state.cars.forEach(c => { c.si = T.arena ? 0 : nearestGlobal(T, c.x, c.y).i; c.lap = 0; c.half = false; c.lapStart = 0; c.best = null; c.laps = []; c.done = false; c.prevS = 0; c.stuck = 0; c.rw = [null, null]; c.wrong = 0; });
  cones = [];
  if (T.arena) { const meshes = world.cones(T.cones); cones = T.cones.map(([x, y], i) => ({ x, y, vx: 0, vy: 0, tilt: 0, ta: Math.random() * 6, hit: false, mesh: meshes[i] })); }
  state.raceT = 0; state.count = 0; state.phase = 'count'; state.hits = 0; state.knocked = 0;
  state.limit = opt.mode === 'drift' || T.arena ? 120 : 0;
  state.laps = T.arena ? 0 : (opt.mode === 'tempo' || opt.mode === 'duelo' ? 3 : 0);
  ['menu', 'pause', 'results'].forEach(id => $(id).classList.add('hidden'));
  document.body.classList.add('playing');
  $('hud').className = two ? 'two' : 'one';
  $('lights').style.display = 'flex'; document.querySelectorAll('#lights i').forEach(i => i.classList.remove('on'));
  drawMinimap(true);
  if (MOBILE && opt.touch === 'inclinar') { enableTilt(); setTimeout(() => { tiltZero = tiltRaw; }, 400); }
  if (MOBILE && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {})).catch(() => {});
}
function togglePause(force) {
  if (state.phase === 'race' || state.phase === 'count') { state.prev = state.phase; state.phase = 'paused'; $('pause').classList.remove('hidden'); }
  else if (state.phase === 'paused' && !force) { state.phase = state.prev; $('pause').classList.add('hidden'); }
}
function toMenu() { Snd.update([], false, 0); Snd.music('menu'); state.phase = 'menu'; document.body.classList.remove('playing'); ['pause', 'results'].forEach(id => $(id).classList.add('hidden')); $('menu').classList.remove('hidden'); demoStart(); go('main'); }

// ---------------------------------------------------------------- colisões
function hitWall(c, px, py, nx, ny, pen, sc) {
  c.x -= nx * pen; c.y -= ny * pen;
  const [vpx, vpy] = c.pointVel(px, py), vn = vpx * nx + vpy * ny; if (vn <= 0) return;
  const IZ = c.s.iz * 2.5, rx = px - c.x, ry = py - c.y, rn = rx * ny - ry * nx;
  const j = 1.12 * vn / (1 / c.s.m + rn * rn / IZ); c.impulse(px, py, -j * nx, -j * ny, IZ);
  const tx = -ny, ty = nx, vt = vpx * tx + vpy * ty, rt = rx * ty - ry * tx;
  const jt = clamp(vt / (1 / c.s.m + rt * rt / IZ), -0.3 * j, 0.3 * j); c.impulse(px, py, -jt * tx, -jt * ty, IZ);
  if (vn > 3) { world.shake = Math.min(1.6, vn * 0.12); Snd.hit(vn, 'wall'); if (sc) sc.crash(); if (MOBILE && navigator.vibrate) navigator.vibrate(Math.min(80, vn * 6)); }
}
function collide(c, sc) {
  const T = state.T;
  if (T.arena) {
    for (const [px, py] of c.points()) for (const [ax, ay, bx, by] of T.walls) {
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
      const qx = ax + dx * t, qy = ay + dy * t, nx = -dy / Math.sqrt(l2), ny = dx / Math.sqrt(l2);  // normal para dentro (paredes em sentido horário)
      const side = (px - qx) * nx + (py - qy) * ny;
      if (side < 0.3 && t > 0 && t < 1) hitWall(c, px, py, -nx, -ny, 0.3 - side, sc);
    }
    const [rx, ry, rw, rh] = T.rect; c.wallDist = Math.min(c.x - rx, rx + rw - c.x, c.y - ry, ry + rh - c.y);
    c.surface = 1; c.offroad = 0;
    return;
  }
  let worst = null;
  for (const [px, py] of c.points()) {
    const n = nearest(T, px, py, c.si, 18), pen = n.d - T.wallD;
    if (pen > 0 && (!worst || pen > worst.pen)) worst = { px, py, pen, nx: (px - n.x) / n.d, ny: (py - n.y) / n.d };
  }
  if (worst) hitWall(c, worst.px, worst.py, worst.nx, worst.ny, worst.pen, sc);
  const n = nearest(T, c.x, c.y, c.si, 12); c.si = n.i; c.wallDist = T.wallD - n.d;
  const off = n.d > T.halfW + 0.3;
  c.surface = off ? T.offGrip : 1; c.offroad = off && T.offGrip < 1 ? 1 : 0;
}
function carCar(a, b) {
  if (Math.hypot(a.x - b.x, a.y - b.y) > 6) return;
  const box = c => { const co = Math.cos(c.h), si = Math.sin(c.h), { hl, hw } = c.s; return { ax: [[co, si], [-si, co]], pts: [[hl, hw], [hl, -hw], [-hl, -hw], [-hl, hw]].map(([p, q]) => [c.x + p * co - q * si, c.y + p * si + q * co]) }; };
  const A = box(a), B = box(b); let min = 1e9, n = null;
  for (const ax of [...A.ax, ...B.ax]) {
    const pa = A.pts.map(p => p[0] * ax[0] + p[1] * ax[1]), pb = B.pts.map(p => p[0] * ax[0] + p[1] * ax[1]);
    const o = Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb)); if (o <= 0) return;
    if (o < min) { min = o; n = ax; }
  }
  let [nx, ny] = n; if ((b.x - a.x) * nx + (b.y - a.y) * ny < 0) { nx = -nx; ny = -ny; }
  a.x -= nx * min / 2; a.y -= ny * min / 2; b.x += nx * min / 2; b.y += ny * min / 2;
  const pa = A.pts.reduce((p, q) => (q[0] * nx + q[1] * ny > p[0] * nx + p[1] * ny ? q : p)), pb = B.pts.reduce((p, q) => (q[0] * nx + q[1] * ny < p[0] * nx + p[1] * ny ? q : p));
  const cp = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2], va = a.pointVel(...cp), vb = b.pointVel(...cp);
  const vn = (vb[0] - va[0]) * nx + (vb[1] - va[1]) * ny; if (vn >= 0) return;
  const IH = a.s.iz * 2.2, ra = (cp[0] - a.x) * ny - (cp[1] - a.y) * nx, rb = (cp[0] - b.x) * ny - (cp[1] - b.y) * nx;
  const j = -1.2 * vn / (2 / a.s.m + ra * ra / IH + rb * rb / IH);
  a.impulse(cp[0], cp[1], -j * nx, -j * ny, IH); b.impulse(cp[0], cp[1], j * nx, j * ny, IH);
  if (-vn > 2.5) { world.shake = Math.min(1.4, -vn * 0.12); Snd.hit(-vn, 'car'); state.scores.forEach(s => s.crash()); }
}
function coneHits(c) {
  for (const k of cones) {
    const dx = k.x - c.x, dy = k.y - c.y; if (dx * dx + dy * dy > 9) continue;
    const co = Math.cos(c.h), si = Math.sin(c.h), lx = dx * co + dy * si, ly = -dx * si + dy * co;
    if (Math.abs(lx) < c.s.hl + 0.3 && Math.abs(ly) < c.s.hw + 0.3) {
      const sp = c.speed; k.vx = c.vx * 1.15 + (Math.random() - 0.5) * 3 + dx * 2; k.vy = c.vy * 1.15 + (Math.random() - 0.5) * 3 + dy * 2;
      if (!k.hit) { k.hit = true; state.knocked++; Snd.hit(4, 'cone'); }
      k.tilt = Math.min(1.57, k.tilt + 0.8); c.vx *= 0.995; c.vy *= 0.995; if (sp > 10) k.vz = 3;
    }
  }
}

// ---------------------------------------------------------------- loop
const STEP = 1 / 240;
let acc = 0, last = performance.now();
function update(dt) {
  const cs = state.cars, T = state.T, locked = state.phase === 'count';
  if (state.phase === 'count') {
    state.count += dt; const n = Math.min(5, Math.floor(state.count / 0.7));
    document.querySelectorAll('#lights i').forEach((el, i) => el.classList.toggle('on', i < n));
    if (n > (state.lastN || 0)) Snd.beep(440, 0.12); state.lastN = n;
    if (state.count > 3.5 + 0.4) { state.phase = 'race'; state.lastN = 0; Snd.beep(880, 0.35); msg('VAI!', 0.9, true); $('lights').style.display = 'none'; }
  } else if (state.phase === 'race') state.raceT += dt;
  cs.forEach((c, i) => { c.input = readInput(i, cs.length); });
  acc += dt;
  while (acc >= STEP) {
    acc -= STEP;
    cs.forEach((c, i) => { c.step(STEP, locked || c.done); collide(c, state.scores[i]); if (cones.length) coneHits(c); });
    if (cs.length === 2) carCar(cs[0], cs[1]);
  }
  cs.forEach((c, i) => {
    const sc = state.scores[i];
    if (state.phase === 'race' && !c.done) sc.update(c, dt);
    if (!T.arena) laps(c, dt);
    tireFx(c, dt, false);
    // preso: volta para a pista
    c.stuck = c.speed < 0.8 && c.input.gas && state.phase === 'race' ? c.stuck + dt : 0;
    if (c.stuck > 2.5 && !T.arena) { const n = c.si; c.x = T.X[n]; c.y = T.Y[n]; c.h = Math.atan2(T.TY[n], T.TX[n]); c.vx = c.vy = c.r = 0; c.stuck = 0; msg('DE VOLTA À PISTA', 1); }
  });
  // cones
  for (const k of cones) {
    k.x += k.vx * dt; k.y += k.vy * dt; k.vx *= Math.pow(0.12, dt); k.vy *= Math.pow(0.12, dt);
    k.mesh.position.set(k.x, 0, k.y); k.mesh.rotation.set(k.tilt * Math.cos(k.ta), k.ta, k.tilt * Math.sin(k.ta));
  }
  world.smoke.update(dt, cs, WIND);
  cs.forEach((c, i) => world.syncCar(state.views[i], dt));
  // fim de prova
  if (state.phase === 'race') {
    if (state.limit && state.raceT >= state.limit) finish();
    else if (state.laps && cs.every(c => c.done)) finish();
    else if (state.laps && state.two && cs.some(c => c.done) && state.raceT - Math.min(...cs.filter(c => c.done).map(c => c.finish)) > 12) finish();
  }
  state.msgT -= dt; if (state.msgT <= 0) $('msg').style.opacity = 0;
  const cm = world.cam, halfW = cm.h * Math.tan(16 * Math.PI / 180) * world.camera.aspect;
  Snd.update(cs, state.two, dt, { x: cm.x, y: cm.y, halfW });
}
// fumaça e marcas de pneu: traseira no drift/freio de mão, rodas de tração quando patinam
// (a patinação curtinha que o controle de tração deixa passar não marca o asfalto)
function tireFx(c, dt, demo) {
  const sp = clamp(c.speed / 6, 0, 1), burn = c.spin > 0.4 && c.speed < 6 ? c.spin * 0.8 : 0;
  const kr = clamp(Math.max(0, Math.abs(c.slipR) - 0.12) * 2.2 + (c.fwd ? 0 : Math.max(0, c.spin - 0.15) * 1.1) + (c.input.hb && c.speed > 3 ? 0.7 : 0) + (c.lockR ? 0.8 : 0), 0, 1.2) * sp + (c.fwd ? 0 : burn);
  const kf = clamp((c.fwd ? Math.max(0, c.spin - 0.15) * 1.1 : 0) + Math.max(0, Math.abs(c.slipF) - 0.2) * 1.5 + (c.lockF ? 0.8 : 0), 0, 1.2) * sp + (c.fwd ? burn : 0);
  marks(c, c.rearWheels(), kr, 'rw', dt, demo); marks(c, c.frontWheels(), kf, 'fw', dt, demo);
  if (c.offroad && c.speed > 3) {   // rodando na terra/grama: as rodas levantam poeira mesmo sem patinar
    const kd = clamp((c.speed - 3) / 14, 0, 1) * 0.6;
    for (const j of [0, 1]) { world.smoke.tire(c, j, true, kd, dt, 1); world.smoke.tire(c, j, false, kd * 0.6, dt, 1); }
  }
}
function marks(c, ws, k, key, dt, demo) {
  const prev = c[key] || (c[key] = [null, null]), rear = key === 'rw';
  ws.forEach((w, j) => {
    // fumaça vem da superfície quente do pneu: frio só deixa marca; muito quente fumega até sem escorregar (na terra é poeira)
    const hs = tireSmoke(c.tires[(rear ? 2 : 0) + j]), ks = c.offroad ? k : Math.max(k * hs * 1.9, (hs - 0.5) * 0.55);
    if (ks > 0.04) world.smoke.tire(c, j, rear, demo ? ks * 0.8 : ks, dt, c.offroad ? 1 : 0);
    if (k > (demo ? 0.1 : 0.08)) {
      const p = prev[j]; if (p) world.skids.add(p[0], p[1], w[0], w[1], demo ? 0.4 : Math.min(0.75, 0.25 + k * 0.45));
      prev[j] = w;
    } else prev[j] = null;
  });
}
const recKey = (kind, T, c) => kind + '_' + T.id + (c.def && c.def.id !== 'gt3rs' ? '_' + c.def.id : '') + (opt.phys === 'normal' && c.s.drive === 'rwd' ? '_n' : '');   // recorde separado com pneus normais
function laps(c, dt) {
  const T = state.T, prev = c.prevSi ?? c.si; c.prevSi = c.si;
  if (prev > T.N * 0.8 && c.si < T.N * 0.2 && c.half) {
    const lt = state.raceT - c.lapStart; c.lapStart = state.raceT; c.lap++; c.half = false; c.laps.push(lt);
    const key = recKey('lap', T, c), rec = store.get(key, null);
    if (c.best == null || lt < c.best) c.best = lt;
    if (rec == null || lt < rec) { store.set(key, lt); msg(`RECORDE DA PISTA ${fmt(lt)}`, 2); } else msg(`VOLTA ${fmt(lt)}`, 1.4);
    if (state.laps && c.lap >= state.laps && !c.done) { c.done = true; c.finish = state.raceT; state.scores[c.id].bank(); }
  }
  if (c.si > T.N * 0.45 && c.si < T.N * 0.55) c.half = true;
  const ds = T.S[c.si] - (c.prevS || 0); c.prevS = T.S[c.si];
  if (Math.abs(ds) < 5) c.wrong = ds < -0.02 ? c.wrong + dt : Math.max(0, c.wrong - dt * 2);
  if (c.wrong > 1.5) msg('CONTRAMÃO', 0.3);
  // células do circuito de contribuições acendem na cor de quem passa
  if (T.cells && state.phase === 'race') {
    const g = T.grid; let changed = false;
    for (const cell of T.cells) {
      if (cell.owner === c.id) continue;
      const cx = g.X0 + cell.c * g.PITCH + g.CELL / 2, cy = g.Y0 + cell.r * g.RS;
      if (Math.abs(cx - c.x) < 2 && Math.abs(cy - c.y) < 2) { cell.owner = c.id; changed = true; }
    }
    if (changed) world.paintCells();
  }
}
function finish() {
  state.phase = 'results'; state.scores.forEach(s => s.bank());
  const T = state.T, cs = state.cars, rows = [];
  let title = 'FIM DE PROVA';
  if (state.two) {
    const byScore = state.laps ? [...cs].sort((a, b) => (b.done - a.done) || (a.finish - b.finish)) : [...cs].sort((a, b) => state.scores[b.id].total - state.scores[a.id].total);
    title = `JOGADOR ${byScore[0].id + 1} VENCE`;
    byScore.forEach((c, i) => rows.push([`${i + 1}º · J${c.id + 1} · ${c.def.short}`, state.laps ? (c.done ? fmt(c.finish) : 'não terminou') : '', `${state.scores[c.id].total.toLocaleString('pt-BR')} pts`]));
  } else {
    const c = cs[0], sc = state.scores[0], key = recKey('drift', T, c), rec = store.get(key, 0);
    if (state.laps) { c.laps.forEach((t, i) => rows.push([`Volta ${i + 1}`, fmt(t), t === c.best ? 'melhor' : ''])); rows.push([`Recorde da pista (${c.def.short})`, fmt(store.get(recKey('lap', T, c), null)), '']); }
    rows.push(['Pontos de drift', sc.total.toLocaleString('pt-BR'), sc.total > rec ? 'novo recorde!' : `recorde ${rec.toLocaleString('pt-BR')}`]);
    rows.push(['Maior combo', sc.best.toLocaleString('pt-BR'), '']);
    if (cones.length) rows.push(['Cones derrubados', state.knocked, '']);
    if (sc.total > rec) store.set(key, sc.total);
  }
  $('resTitle').textContent = title;
  $('resTable').innerHTML = rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('');
  setTimeout(() => $('results').classList.remove('hidden'), 900);
}

// ---------------------------------------------------------------- HUD e minimapa
function hud() {
  if (state.phase === 'menu') return;
  const cs = state.cars;
  $('timer').textContent = state.limit ? fmt(Math.max(0, state.limit - state.raceT)) : fmt(state.raceT);
  cs.forEach((c, i) => {
    const sc = state.scores[i], k = i + 1;
    $('spd' + k).textContent = Math.round(c.speed * 3.6);
    $('gear' + k).textContent = c.gear === -1 ? 'R' : c.speed < 0.3 && !c.thr ? 'N' : c.gear;
    $('rpm' + k).style.width = `${clamp((c.rpm - 900) / (c.s.rpmHi - 800), 0, 1) * 100}%`;
    $('rpm' + k).classList.toggle('red', c.rpm > c.s.rpmHi - 600);
    $('score' + k).textContent = Math.round(sc.total).toLocaleString('pt-BR') + ' pts';
    $('lap' + k).textContent = state.laps ? `Volta ${Math.min(c.lap + 1, state.laps)}/${state.laps}` : state.T.arena ? `Cones ${state.knocked}` : `Volta ${c.lap + 1}`;
    const box = $('combo' + k);
    box.classList.toggle('on', sc.combo > 0);
    if (sc.combo > 0) { $('comboPts' + k).textContent = Math.round(sc.combo).toLocaleString('pt-BR'); $('comboMul' + k).textContent = 'x' + sc.mult; $('comboAng' + k).textContent = `${Math.round(sc.angle)}°`; }
    if (sc.last && performance.now() - sc.last.t < 1600) { $('bank' + k).textContent = sc.last.lost ? `perdeu ${sc.last.lost.toLocaleString('pt-BR')}` : `+${sc.last.pts.toLocaleString('pt-BR')}`; $('bank' + k).className = 'bank show' + (sc.last.lost ? ' lost' : ''); }
    else $('bank' + k).className = 'bank';
    const now = performance.now(), on = c.hudOn || (c.hudOn = [0, 0, 0]);
    [c.tcAct, c.espAct, c.absAct || c.lockF || c.lockR].forEach((a, q) => { if (a) on[q] = now; });
    $('lamps' + k).querySelectorAll('b').forEach((b, q) => b.classList.toggle('on', now - on[q] < 260));
    $('lamps' + k).querySelectorAll('b')[2].classList.toggle('lock', !!(c.lockF || c.lockR));
    $('aid' + k).textContent = c.aid.name.toUpperCase();
    $('tyre' + k).querySelectorAll('i').forEach((el, q) => {
      const w = c.tires[q], hue = w.tc < 85 ? 210 - 90 * clamp((w.tc - 28) / 57, 0, 1) : 120 - 120 * clamp((w.tc - 108) / 52, 0, 1), left = c.wearOn ? 100 - w.wear * 100 : 100;
      el.style.background = `linear-gradient(to top, hsl(${hue} 80% 52%) ${left}%, #2a231b ${left}%)`;
      el.classList.toggle('smk', tireSmoke(w) > 0.25);
    });
    $('tyreT' + k).textContent = `${Math.round(Math.max(...c.tires.map(w => w.tc)))}°` + (c.wearOn ? ` ${Math.round(100 - Math.max(...c.tires.map(w => w.wear)) * 100)}%` : '');
  });
  drawMinimap();
}
let mm = null;
function drawMinimap(rebuild) {
  const T = state.T, cv = $('minimap'), x = cv.getContext('2d'), W = cv.width, H = cv.height;
  if (rebuild || !mm) {
    const b = T.bounds, s = Math.min((W - 16) / (b.maxX - b.minX), (H - 16) / (b.maxY - b.minY));
    mm = { s, ox: (W - (b.maxX - b.minX) * s) / 2 - b.minX * s, oy: (H - (b.maxY - b.minY) * s) / 2 - b.minY * s };
    const bg = document.createElement('canvas'); bg.width = W; bg.height = H; const g = bg.getContext('2d');
    g.lineJoin = g.lineCap = 'round';
    if (T.arena) { g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2; const [x0, y0, w, h] = T.rect; g.strokeRect(x0 * s + mm.ox, y0 * s + mm.oy, w * s, h * s); }
    else { g.beginPath(); for (let i = 0; i <= T.N; i++) { const j = i % T.N; g[i ? 'lineTo' : 'moveTo'](T.X[j] * s + mm.ox, T.Y[j] * s + mm.oy); } g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = Math.max(3, T.halfW * 2 * s); g.stroke(); g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 1.5; g.stroke(); }
    mm.bg = bg;
  }
  x.clearRect(0, 0, W, H); x.drawImage(mm.bg, 0, 0);
  state.cars.forEach(c => { x.fillStyle = PCOL[c.id]; x.beginPath(); x.arc(c.x * mm.s + mm.ox, c.y * mm.s + mm.oy, 4, 0, 6.283); x.fill(); });
}

// ---------------------------------------------------------------- menu (com carro dando voltas ao fundo)
function demoStart() {
  const T = state.T = buildTrack(opt.track, data); world.build(T);
  const d = carById(opt.car), sp = spawnPoints(T), c = new Car(0, sp[0][0], sp[0][1], sp[0][2], withTires(d.spec, opt.phys)); c.def = d; c.warm(true); c.si = T.arena ? 0 : nearestGlobal(T, c.x, c.y).i;
  state.cars = [c]; state.views = [world.addCar(c, d, paintOf(d))]; state.scores = [new DriftScore()]; cones = [];
  if (T.arena) { const meshes = world.cones(T.cones); cones = T.cones.map(([x, y], i) => ({ x, y, vx: 0, vy: 0, tilt: 0, ta: 0, hit: false, mesh: meshes[i] })); }
  drawMinimap(true);
}
function demoDrive(dt) {
  const c = state.cars[0], T = state.T;
  if (T.arena) { c.input = { gas: 0.7, brake: 0, steer: 0.85, hb: 0 }; }
  else {
    const ah = (c.si + 14) % T.N; let d = Math.atan2(T.Y[ah] - c.y, T.X[ah] - c.x) - c.h; while (d > Math.PI) d -= 6.283; while (d < -Math.PI) d += 6.283;
    const kA = Math.abs(T.K[(c.si + 25) % T.N]) + Math.abs(T.K[(c.si + 12) % T.N]);
    const lim = kA > 0.12 ? 13 : kA > 0.05 ? 20 : 32;
    c.input = { gas: c.speed < lim ? 1 : 0, brake: c.speed > lim + 4 ? 1 : 0, steer: clamp(d * 2.2, -1, 1), hb: 0 };
  }
  for (let t = 0; t < dt; t += STEP) { c.step(STEP); collide(c, null); }
  tireFx(c, dt, true);
  world.smoke.update(dt, [c], WIND); world.syncCar(state.views[0], dt);
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  padMenu();
  if (world && state.T && state.phase === 'menu' && ui.scr === 'garage') world.renderShowroom(dt);
  else if (world && state.T) {
    world.menuShift = state.phase === 'menu' && ui.scr !== 'title' && innerWidth > 760;
    if (state.phase === 'menu') demoDrive(dt);
    else if (state.phase !== 'paused') update(dt);
    world.frame(dt, state.cars, state.two);
    world.render(); hud();
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- menu: telas
const ui = { scr: 'title', gi: 0, tab: 'audio', drag: null };
const SCR = { title: 'scrTitle', main: 'scrMain', play: 'scrPlay', garage: 'scrGarage', options: 'scrOptions', credits: 'scrCredits' };
const MODES = { drift: 'Drift', tempo: 'Contra o relógio', duelo: '2 jogadores' }, trackNames = {};
const isPad = () => document.body.classList.contains('pad');
function go(scr) {
  ui.scr = scr; $('menu').dataset.scr = scr;
  for (const k in SCR) $(SCR[k]).classList.toggle('on', k === scr);
  if (scr === 'garage') { ui.gi = Math.max(0, CARS.findIndex(c => c.id === opt.car)); garageShow(); }
  if (scr === 'play') syncModes();
  if (scr === 'main') syncMain();
  if (scr === 'options') syncOptions();
  hints();
  if (document.body.classList.contains('kb')) { const el = $(SCR[scr]).querySelector('.sel:not(:disabled)') || focusables()[0]; if (el) el.focus(); }
}
function back() { if (ui.scr === 'title') return; go(ui.scr === 'main' ? 'title' : 'main'); }
function pressStart() { if (ui.scr !== 'title') return; Snd.init(); Snd.music('menu'); go('main'); }
function hints() {
  const p = isPad(), ok = p ? 'A' : 'Enter', bk = p ? 'B' : 'Esc', bump = p ? 'LB/RB' : 'Q/E';
  const H = { title: '', main: `↑↓ escolher · ${ok} confirmar`, play: `setas navegar · ${bump} pista · ${ok} confirmar · ${bk} voltar`,
    garage: `←→ carro · ↑↓ pintura · ${ok} selecionar · ${bk} voltar`, options: `${bump} aba · ←→ ajustar · ${bk} voltar`, credits: `${bk} voltar` };
  $('hints').textContent = H[ui.scr] || '';
  $('press').textContent = MOBILE ? 'TOQUE PARA COMEÇAR' : p ? 'PRESSIONE A' : 'PRESSIONE ENTER';
}
function focusables() { return [...$(SCR[ui.scr]).querySelectorAll('button:not(:disabled),input,a[href]')].filter(e => e.getClientRects().length); }
function spatial(dx, dy) {
  const els = focusables(), cur = els.includes(document.activeElement) ? document.activeElement : null;
  if (!cur) { const el = $(SCR[ui.scr]).querySelector('.sel:not(:disabled)') || els[0]; if (el) el.focus(); return; }
  const r = cur.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bd = 1e9;
  for (const e of els) {
    if (e === cur) continue;
    const q = e.getBoundingClientRect(), vx = q.left + q.width / 2 - cx, vy = q.top + q.height / 2 - cy, along = vx * dx + vy * dy;
    if (along <= 4) continue;
    const d = along + Math.abs(vx * dy - vy * dx) * 2.5; if (d < bd) { bd = d; best = e; }
  }
  if (best) { best.focus(); best.scrollIntoView({ block: 'nearest' }); }
}
function menuDir(dx, dy, pad) {
  if (ui.scr === 'title') return;
  if (ui.scr === 'garage') { if (dx) garageStep(dx); else paintStep(dy); return; }
  const a = document.activeElement;
  if (a && a.type === 'range' && dx) { if (pad) { a.value = +a.value + dx * 5; a.dispatchEvent(new Event('input', { bubbles: true })); } return; }
  spatial(dx, dy);
}
function menuBumper(d) {
  if (ui.scr === 'play') { const ids = TRACKS.map(t => t.id), i = (ids.indexOf(opt.track) + d + ids.length) % ids.length; document.querySelector(`.track[data-id="${ids[i]}"]`).click(); }
  if (ui.scr === 'garage') garageStep(d);
  if (ui.scr === 'options') { const t = ['audio', 'jogo', 'video', 'ctrl'], i = (t.indexOf(ui.tab) + d + 4) % 4; setTab(t[i]); }
}
function menuOk() {
  const a = document.activeElement;
  if (a && a.closest('.scr.on') && a.tagName === 'BUTTON') { a.click(); return; }
  if (ui.scr === 'title') pressStart(); else if (ui.scr === 'play') start(); else if (ui.scr === 'garage') $('gPick').click(); else spatial(0, 1);
}
function menuKey(e) {
  const c = e.code, a = document.activeElement;
  if (ui.scr === 'title') { if (!e.repeat) pressStart(); e.preventDefault(); return; }
  if (c === 'KeyM' && !e.repeat) { toggleSound(); return; }
  if (c === 'Escape' || c === 'Backspace') { e.preventDefault(); back(); return; }
  if ((c === 'KeyQ' || c === 'KeyE') && !e.repeat) { menuBumper(c === 'KeyE' ? 1 : -1); return; }
  const dir = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[c];
  if (dir) { if (a && a.type === 'range' && dir[0]) return; e.preventDefault(); menuDir(...dir); return; }
  if (c === 'Enter' && !(a && a.closest('.scr.on') && a.tagName === 'BUTTON')) { e.preventDefault(); menuOk(); }
}
function syncMain() {
  const d = carById(opt.car);
  $('mainCar').textContent = `${d.name} · ${d.paints[opt.paints[d.id] || 0][0]}`;
  $('mainPlay').textContent = `${MODES[opt.mode]} · ${trackNames[opt.track] || ''}`;
}

// ---------------------------------------------------------------- garagem
const paintIdx = d => Math.min(opt.paints[d.id] || 0, d.paints.length - 1);
const paintOf = (d, i = paintIdx(d)) => d.paints[i][1];
function garageShow() { const d = CARS[ui.gi]; world.showCar(d, paintOf(d)); garageFill(); }
function garageFill() {
  const d = CARS[ui.gi], pi = paintIdx(d);
  $('gCount').textContent = `${ui.gi + 1}/${CARS.length}`;
  $('gBrand').textContent = `${d.brand} · ${d.year}`;
  $('gModel').innerHTML = d.name.replace(d.brand + ' ', '') + (d.id === opt.car ? '<span class="badge">SEU</span>' : '');
  $('gTag').textContent = d.tag;
  $('gBars').innerHTML = Object.entries(d.bars).map(([k, v]) => `<div>${k}<i style="--v:${Math.round(v * 100)}%"></i></div>`).join('');
  $('gSheet').innerHTML = d.sheet.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('');
  $('gPaints').innerHTML = d.paints.map(([n, c, sw], i) => `<button class="sw${i === pi ? ' sel' : ''}" data-i="${i}" title="${n}" aria-label="${n}" style="background:${sw || '#' + c.toString(16).padStart(6, '0')}"></button>`).join('');
  $('gPaints').querySelectorAll('.sw').forEach(b => b.onclick = () => setPaint(+b.dataset.i));
  $('gPaint').textContent = d.paints[pi][0];
  $('gPick').textContent = d.id === opt.car ? 'SELECIONADO ✓' : 'SELECIONAR';
}
function garageStep(d) { ui.gi = (ui.gi + d + CARS.length) % CARS.length; garageShow(); }
function paintStep(d) { const c = CARS[ui.gi]; setPaint((paintIdx(c) + d + c.paints.length) % c.paints.length); }
function setPaint(i) {
  const d = CARS[ui.gi]; opt.paints[d.id] = i; store.set('paints', opt.paints);
  world.showCar(d, paintOf(d)); garageFill();
  if (d.id === opt.car) demoStart();
}
$('gPrev').onclick = () => garageStep(-1); $('gNext').onclick = () => garageStep(1);
$('gPick').onclick = () => { const d = CARS[ui.gi], changed = d.id !== opt.car; opt.car = d.id; store.set('car', d.id); if (changed) demoStart(); go('main'); };
{ // arrastar para girar o carro
  const g = $('scrGarage');
  g.addEventListener('pointerdown', e => { if (e.target !== g && e.target.id !== 'gHint') return; ui.drag = { x: e.clientX, t: performance.now(), v: 0 }; if (world.sr) world.sr.drag = true; try { g.setPointerCapture(e.pointerId); } catch (_) {} });
  g.addEventListener('pointermove', e => {
    if (!ui.drag || !world.sr) return; const now = performance.now(), dx = e.clientX - ui.drag.x, a = dx * 0.009;
    world.sr.table.rotation.y += a; ui.drag.v = a / Math.max(0.008, (now - ui.drag.t) / 1000); ui.drag.x = e.clientX; ui.drag.t = now;
  });
  const up = () => { if (!ui.drag) return; if (world.sr) { world.sr.drag = false; world.sr.vel = clamp(ui.drag.v, -6, 6); } ui.drag = null; };
  g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
}

// ---------------------------------------------------------------- jogar
function buildTracks() {
  const wrap = $('tracks'); wrap.innerHTML = '';
  for (const { id } of TRACKS) {
    const T = buildTrack(id, data), b = document.createElement('button'); trackNames[id] = T.name;
    b.className = 'track' + (id === opt.track ? ' sel' : ''); b.dataset.id = id;
    const cv = document.createElement('canvas'); cv.width = 220; cv.height = 120; const g = cv.getContext('2d');
    const bb = T.bounds, s = Math.min(200 / (bb.maxX - bb.minX), 104 / (bb.maxY - bb.minY)), ox = (220 - (bb.maxX - bb.minX) * s) / 2 - bb.minX * s, oy = (120 - (bb.maxY - bb.minY) * s) / 2 - bb.minY * s;
    g.lineJoin = g.lineCap = 'round'; g.strokeStyle = '#f5a524'; g.lineWidth = 3;
    if (T.arena) { const [x0, y0, w, h] = T.rect; g.strokeRect(x0 * s + ox, y0 * s + oy, w * s, h * s); g.fillStyle = '#ff6a1a'; T.cones.forEach(([x, y]) => g.fillRect(x * s + ox - 1, y * s + oy - 1, 2, 2)); }
    else { g.beginPath(); for (let i = 0; i <= T.N; i += 2) { const j = i % T.N; g[i ? 'lineTo' : 'moveTo'](T.X[j] * s + ox, T.Y[j] * s + oy); } g.closePath(); g.stroke(); }
    const len = T.arena ? 'livre' : `${(T.L / 1000).toFixed(2).replace('.', ',')} km`;
    b.append(cv); b.insertAdjacentHTML('beforeend', `<b>${T.name}</b><small>${len}</small><span>${T.desc}</span>`);
    b.onclick = () => { opt.track = id; store.set('track', id); document.querySelectorAll('.track').forEach(x => x.classList.toggle('sel', x === b)); syncModes(); demoStart(); };
    wrap.append(b);
  }
  $('p2cars').innerHTML = CARS.map(c => `<button data-car2="${c.id}">${c.short}</button>`).join('');
  $('p2cars').querySelectorAll('button').forEach(b => b.onclick = () => { opt.car2 = b.dataset.car2; store.set('car2', opt.car2); syncModes(); });
  syncModes();
}
function setAid(id) {
  opt.aid = id; store.set('aid_' + opt.phys, id);
  if (state.cars) state.cars.forEach(c => { c.aid = AIDS[id]; });
  document.querySelectorAll('[data-aid]').forEach(b => b.classList.toggle('sel', b.dataset.aid === id));
}
function cycleAid() {
  setAid(AID_ORDER[(AID_ORDER.indexOf(opt.aid) + 1) % AID_ORDER.length]);
  msg(`ASSISTÊNCIA: ${AIDS[opt.aid].name.toUpperCase()}`, 1.2);
}
function syncModes() {
  const arena = opt.track === 'patio';
  document.querySelectorAll('[data-mode]').forEach(b => {
    const m = b.dataset.mode; b.disabled = (arena && m === 'tempo') || (MOBILE && m === 'duelo');
    b.classList.toggle('sel', m === opt.mode);
    if (m === 'duelo') b.querySelector('small').textContent = arena ? 'quem fizer mais pontos em 2 min' : 'corrida de 3 voltas, mesma tela';
  });
  if ((arena && opt.mode === 'tempo') || (MOBILE && opt.mode === 'duelo')) { opt.mode = 'drift'; syncModes(); return; }
  $('p2box').classList.toggle('hidden', opt.mode !== 'duelo');
  document.querySelectorAll('[data-car2]').forEach(b => b.classList.toggle('sel', b.dataset.car2 === opt.car2));
  document.querySelectorAll('[data-phys]').forEach(b => b.classList.toggle('sel', b.dataset.phys === opt.phys));
  document.querySelectorAll('[data-aid]').forEach(b => b.classList.toggle('sel', b.dataset.aid === opt.aid));
  document.querySelectorAll('[data-tt]').forEach(b => b.classList.toggle('sel', b.dataset.tt === opt.tt));
  document.querySelectorAll('[data-wear]').forEach(b => b.classList.toggle('sel', (b.dataset.wear === '1') === opt.wear));
  $('playCar').textContent = carById(opt.car).name;
}
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { opt.mode = b.dataset.mode; store.set('mode', opt.mode); syncModes(); });
document.querySelectorAll('[data-phys]').forEach(b => b.onclick = () => { opt.phys = b.dataset.phys; store.set('phys', opt.phys); opt.aid = aidOf(opt.phys); syncModes(); demoStart(); });
document.querySelectorAll('[data-aid]').forEach(b => b.onclick = () => setAid(b.dataset.aid));
document.querySelectorAll('[data-tt]').forEach(b => b.onclick = () => { opt.tt = b.dataset.tt; store.set('tt', opt.tt); syncModes(); });
document.querySelectorAll('[data-wear]').forEach(b => b.onclick = () => { opt.wear = b.dataset.wear === '1'; store.set('wear', opt.wear); syncModes(); });
['aid1', 'aid2'].forEach(id => { $(id).onclick = e => { e.stopPropagation(); cycleAid(); }; });
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
$('scrTitle').onclick = pressStart;

// ---------------------------------------------------------------- opções
function setTab(t) { ui.tab = t; document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('sel', b.dataset.tab === t)); document.querySelectorAll('[data-pane]').forEach(p => p.classList.toggle('hidden', p.dataset.pane !== t)); }
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => setTab(b.dataset.tab));
document.querySelectorAll('[data-vol]').forEach(r => {
  const k = r.dataset.vol, show = () => { r.style.setProperty('--p', r.value + '%'); r.nextElementSibling.textContent = r.value; };
  r.value = Math.round(opt.vol[k] * 100); show();
  r.addEventListener('input', () => { opt.vol[k] = r.value / 100; store.set('vol', opt.vol); Snd.setVol(k, opt.vol[k]); show(); });
});
function syncOptions() {
  setTab(ui.tab);
  $('musicInfo').textContent = Snd.missing.menu ? 'A trilha sonora original chega numa próxima versão.' : 'Trilha original do PILOTAR: uma faixa para o menu, uma para o drift e outra para o contra o relógio.';
}
document.querySelectorAll('[data-assist]').forEach(b => { b.classList.toggle('sel', b.dataset.assist === opt.assist); b.onclick = () => { opt.assist = b.dataset.assist; store.set('assist', opt.assist); document.querySelectorAll('[data-assist]').forEach(x => x.classList.toggle('sel', x === b)); }; });
document.querySelectorAll('[data-quality]').forEach(b => { b.classList.toggle('sel', b.dataset.quality === opt.quality); b.onclick = () => { if (b.dataset.quality === opt.quality) return; store.set('quality', b.dataset.quality); location.reload(); }; });
document.querySelectorAll('[data-cam]').forEach(b => { b.classList.toggle('sel', b.dataset.cam === opt.cam); b.onclick = () => { opt.cam = b.dataset.cam; store.set('cam', opt.cam); setZoom(); document.querySelectorAll('[data-cam]').forEach(x => x.classList.toggle('sel', x === b)); }; });
const setZoom = () => { if (world) world.zoom = (MOBILE ? 0.72 : 1) * ({ perto: 0.8, normal: 1, longe: 1.22 }[opt.cam] || 1); };
$('optSound').onclick = toggleSound; $('optSound').textContent = opt.sound ? 'Som ligado' : 'Som desligado';
$('credits').innerHTML = [
  ...CARS.map(c => ['Modelo 3D · ' + c.short, c.credit]),
  ['Som do motor e dos pneus', 'Sintetizados em tempo real por modelo físico (pulsos de cada cilindro, escape, admissão e turbo), sem gravações.'],
  ['Trilha sonora', 'Composta para o PILOTAR por @RaphaLima38 com a Suno.'],
  ['Circuito Contribuições', 'Desenhado a partir das contribuições de @RaphaLima38 no GitHub.'],
  ['Tecnologia', 'three.js (licença MIT) · fontes Inter e JetBrains Mono (SIL Open Font License).'],
  ['Jogo', 'PILOTAR, de @RaphaLima38. Versão 2.8.'],
].map(([t, d]) => `<li><b>${t}</b>${d}</li>`).join('');
$('play').onclick = start; $('resume').onclick = () => togglePause(); $('restart').onclick = start; $('tomenu').onclick = toMenu; $('again').onclick = start; $('resMenu').onclick = toMenu;
addEventListener('resize', () => world && world.resize());
addEventListener('visibilitychange', () => { if (document.hidden && state.phase === 'race') togglePause(true); });
addEventListener('pointerdown', () => document.body.classList.remove('kb'));

// ---------------------------------------------------------------- início
(async () => {
  try {
    world = new World($('game'), opt.quality); setZoom();
  } catch (e) { $('loading').innerHTML = '<b>Seu navegador não conseguiu iniciar o WebGL.</b><br>Tente atualizar o navegador ou ativar a aceleração de hardware.'; return; }
  const [d] = await Promise.all([loadData(), world.loadCars(CARS, p => { $('loadBar').style.width = `${Math.round(p * 100)}%`; })]);
  data = d;
  $('dataInfo').textContent = data.demo ? 'Circuito Contribuições com dados de exemplo.' : `Circuito Contribuições com ${data.total ?? ''} contribuições reais de @RaphaLima38.`;
  buildTracks(); demoStart(); world.initShowroom();
  $('loading').classList.add('hidden'); $('menu').classList.remove('hidden'); go('title');
  window.__pilotar = { state, world, opt, ui, go, Car, CARS, Snd, version: '2.8.0' };
  console.info('PILOTAR v2.8.0');
  requestAnimationFrame(frame);
})();

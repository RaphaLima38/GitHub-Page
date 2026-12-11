import { Car, DriftScore, clamp, withTires, withCompound, TIRES, TIRE_ORDER, AIDS, AID_ORDER, tireSmoke } from './physics.js?v=5.2';
import { buildTrack, spawnPoints, nearest, nearestGlobal, TRACKS } from './tracks.js?v=5.2';
import { World, LADDER } from './render.js?v=5.2';
import { Snd } from './audio.js?v=5.2';
import { CARS, carById } from './cars.js?v=5.2';
import { GRIP, coastY, riverX } from './cidade.js?v=5.2';
import { Net } from './net.js?v=5.2';
import { Painel } from './painel.js?v=5.2';
import { FINISH } from './gfx.js?v=5.2';
import { CREDIT as FLEET_CREDIT } from './frota.js?v=5.2';
import { knock, unflip } from './capota.js?v=5.2';
const VER = '5.2';

const $ = id => document.getElementById(id);
const DATA_URL = 'https://raw.githubusercontent.com/RaphaLima38/RaphaLima38/main/assets/contributions.json';
const PCOL = ['#ffb347', '#ff4a3d'];
const MOBILE = matchMedia('(pointer: coarse)').matches;
const store = { get: (k, d) => { try { const v = localStorage.getItem('pilotar2_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem('pilotar2_' + k, JSON.stringify(v)); } catch (e) {} } };

// ---------------------------------------------------------------- opções
const opt = { track: store.get('track', 'serra'), mode: store.get('mode', 'drift'), phys: store.get('phys', 'drift'), assist: store.get('assist', 'media'), quality: store.get('quality', MOBILE ? 'baixo' : 'alto'), sound: store.get('sound', true),
  car: store.get('car', 'gt3rs'), car2: store.get('car2', 'gt3rs'), paints: store.get('paints', {}), custom: store.get('custom', {}), fin: store.get('fin', {}), cam: store.get('cam', 'normal'), vol: Object.assign({ master: 1, music: 0.7, engine: 1, fx: 1 }, store.get('vol', {})) };
const ASSIST = { forte: 0.85, media: 0.6, desligada: 0.15 };
// assistências (por tipo de pneu: no modo drift o padrão é sem controle de tração), pneus na largada e desgaste
const aidOf = phys => store.get('aid_' + phys, phys === 'drift' ? 'drift' : 'esporte');
opt.aid = aidOf(opt.phys); opt.tt = store.get('tt', 'ideal'); opt.wear = store.get('wear', false); opt.box = store.get('box', 'auto'); opt.tires = store.get('tires', {}); opt.bias = store.get('bias', {});
const tireOf = d => opt.tires[d.id] || 'orig';
const carSpec = d => { const s = withCompound(withTires(d.spec, opt.phys), d.spec, tireOf(d)), b = opt.bias[d.id] || 0; return b ? { ...s, bbAdj: b } : s; };   // acerto (drift/normal) + pneu escolhido na garagem
// cidade e clima; online: modo da partida
Object.assign(opt, { hour: store.get('hour', 'dia'), traffic: store.get('traffic', true), weather: store.get('weather', 'limpo'), omode: store.get('omode', 'livre') });
const curCfg = () => ({ track: opt.track, omode: opt.omode, hour: opt.hour, weather: opt.weather, traffic: opt.traffic });
const NOIN = { gas: 0, brake: 0, steer: 0, hb: 0 };
// modo admin (escondido): libera os carros do trânsito na garagem e ajusta o trânsito
const admin = Object.assign({ on: false, fleet: false, ai: null, dens: null, dbg: false }, store.get('admin', {}));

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
  { gas: ['KeyW'], brake: ['KeyS'], left: ['KeyA'], right: ['KeyD'], hb: ['Space'], up: ['KeyE'], dn: ['KeyQ'] },
  { gas: ['ArrowUp'], brake: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], hb: ['ShiftRight'], up: ['Period'], dn: ['Comma'] },
];
const GAME_CODES = new Set(KEYS.flatMap(k => Object.values(k).flat()));
addEventListener('keydown', e => {
  document.body.classList.add('kb');
  if (state.phase === 'menu') { if (world && world.T) menuKey(e); return; }
  if (GAME_CODES.has(e.code)) e.preventDefault();
  if (e.repeat) return; keys[e.code] = 1;
  if (e.code === 'Escape' || e.code === 'KeyP') togglePause();
  if (e.code === 'KeyM') toggleSound();
  if (e.code === 'KeyF') showFps(!perf.show);
  if (e.code === 'KeyV') flipNow();   // desvirar o carro capotado
  if (e.code === 'KeyT' && (state.phase === 'race' || state.phase === 'count')) cycleAid();
  if (e.code === 'KeyG' && (state.phase === 'race' || state.phase === 'count')) { setBox(opt.box === 'manual' ? 'auto' : 'manual'); msg(`CÂMBIO ${opt.box === 'manual' ? 'MANUAL' : 'AUTOMÁTICO'}`, 1.2); }
  if (e.code === 'KeyR' && (state.phase === 'race' || state.phase === 'paused')) start();
});
addEventListener('keyup', e => { keys[e.code] = 0; if (e.code === 'KeyW' || e.code === 'Space') rev.key = 0; });
addEventListener('blur', () => { for (const k in keys) keys[k] = 0; if (state.phase === 'race') togglePause(true); });
const touch = { steer: 0, gas: 0, brake: 0, hb: 0, up: 0, dn: 0, l: 0, r: 0, wheel: 0, tilt: 0 };
opt.touch = store.get('touch', 'botoes'); opt.autoGas = store.get('autoGas', false); opt.vibe = store.get('vibe', true);
// vibração do celular (só Android: o iPhone não deixa a página vibrar); no máximo uma a cada 60 ms
let buzzT = 0; const buzz = ms => { if (!MOBILE || !opt.vibe || !navigator.vibrate) return; const t = performance.now(); if (t - buzzT < 60) return; buzzT = t; navigator.vibrate(Math.round(ms)); };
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
const shPrev = [{}, {}];
function readInput(p, n) {
  const k = KEYS[p], dz = v => Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88;
  let up = 0, dn = 0;
  const on = list => list.some(c => keys[c]) ? 1 : 0;
  let inp = { gas: on(k.gas), brake: on(k.brake), steer: on(k.right) - on(k.left), hb: on(k.hb) };
  if (n === 1) {   // 1 jogador: setas também controlam
    const k2 = KEYS[1];
    inp = { gas: Math.max(inp.gas, on(k2.gas)), brake: Math.max(inp.brake, on(k2.brake)), steer: clamp(inp.steer + on(k2.right) - on(k2.left), -1, 1), hb: Math.max(inp.hb, on(k2.hb)) };
    up = on(k2.up); dn = on(k2.dn);
  }
  up = up || on(k.up); dn = dn || on(k.dn);
  const pad = pads()[n === 1 ? 0 : p];
  if (pad) {
    const sx = dz(pad.axes[0] || 0), bt = i => (pad.buttons[i] ? pad.buttons[i].value : 0);
    if (Math.abs(sx) > 0) inp.steer = Math.sign(sx) * Math.pow(Math.abs(sx), 1.4);
    if (bt(14) || bt(15)) inp.steer = bt(15) - bt(14);
    inp.gas = Math.max(inp.gas, bt(7)); inp.brake = Math.max(inp.brake, bt(6));
    inp.hb = Math.max(inp.hb, bt(0), bt(2), bt(5));
    up = up || bt(3) > 0.5; dn = dn || bt(1) > 0.5;   // Y sobe, B reduz
  }
  if (p === 0 && MOBILE && !pad) {
    const st = opt.touch === 'deslizar' ? touch.steer : opt.touch === 'volante' ? touch.wheel : opt.touch === 'inclinar' ? tiltSteer() : touch.r - touch.l;
    inp.steer = st || inp.steer;
    inp.gas = Math.max(inp.gas, touch.gas, opt.autoGas && !touch.brake ? 1 : 0); inp.brake = Math.max(inp.brake, touch.brake); inp.hb = Math.max(inp.hb, touch.hb);
    up = up || touch.up; dn = dn || touch.dn;
  }
  const P = shPrev[p]; inp.up = up && !P.up; inp.dn = dn && !P.dn; P.up = up; P.dn = dn;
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
  if (edge(3) && state.phase === 'race') flipNow();   // Y: desvirar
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
  } else if (state.phase === 'paused' || state.ovl) { if (A) togglePause(); if (B) toMenu(); }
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
  const vb = $('vibe'); if (vb) { vb.classList.toggle('sel', opt.vibe); vb.onclick = () => { opt.vibe = !opt.vibe; store.set('vibe', opt.vibe); vb.classList.toggle('sel', opt.vibe); if (opt.vibe) buzz(40); }; }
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

// pista do jeito escolhido: horário/trânsito (cidade) e clima
const carDef = id => CARS.find(c => c.id === id) || (world && world.fleetDefs || []).find(c => c.id === id) || CARS[0];   // (o outro jogador pode estar com um carro do trânsito)
function makeTrack(cfg) {
  if (admin.on && admin.dens && cfg.traffic && opt.mode !== 'online') cfg = { ...cfg, traffic: admin.dens };   // admin: mais ou menos trânsito
  const T = buildTrack(cfg.track, data, cfg);
  T.weather = T.theme === 'tunel' ? 'limpo' : cfg.weather; state.wet = T.weather === 'chuva';
  return T;
}
function start(fromNet) {
  Snd.init(); if (fromNet) opt.mode = 'online';
  // online: só quem criou a sala dá a largada (e reinicia); a largada vale para os dois
  if (opt.mode === 'online' && !fromNet) {
    if (state.phase === 'menu' && !Net.live) {
      if (Net.host && Net.code) onStatus(`A sala ${Net.code} está aberta. Assim que o outro jogador entrar com o código, é só acelerar.`, 'wait');
      else onStatus(Net.peer ? 'Ainda conectando…' : 'Crie uma sala ou entre com o código de alguém primeiro.', Net.peer ? 'wait' : 'err');
      return;
    }
    if (Net.live && !Net.host) { if (state.phase === 'menu') onStatus('Quem criou a sala é que dá a largada.', 'wait'); else msg('SÓ QUEM CRIOU A SALA REINICIA', 1.6); return; }
    if (Net.live && !state.peer) { onStatus('Esperando o outro jogador terminar de entrar…', 'wait'); return; }
  }
  const on = state.online = opt.mode === 'online' && Net.live && !!state.peer;
  const cfg = on && !Net.host ? state.netCfg : curCfg();
  if (on && Net.host) Net.send({ t: 'start', cfg });
  const mode = on ? { livre: 'livre', drift: 'drift', corrida: 'tempo' }[cfg.omode] || 'livre' : opt.mode === 'online' ? 'livre' : opt.mode;
  const T = state.T = makeTrack(cfg);
  const two = state.two = mode === 'duelo' && !MOBILE;
  world.build(T); Snd.setTheme(T.theme); perf.warm = 4; setupTraffic(T, false);
  let sp = spawnPoints(T); if (on && !Net.host) sp = [sp[1], sp[0]];
  const rdef = on ? carDef(state.peer.car) : null;
  const defs = two ? [carById(opt.car), carById(opt.car2)] : on ? [carById(opt.car), rdef] : [carById(opt.car)];
  const p1 = paintIdx(defs[0]), paints = [paintOf(defs[0]), two && (defs[1].id === defs[0].id ? paintOf(defs[1], p1 === 1 ? 0 : 1) : paintOf(defs[1]))];
  if (on) paints[1] = state.peer.col || paintOf(rdef, Math.min(state.peer.paint || 0, rdef.paints.length - 1));
  Snd.setCars(defs); Snd.music(mode === 'tempo' ? 'volta' : 'drift');
  state.cars = defs.map((d, i) => { const c = new Car(i, sp[i][0], sp[i][1], sp[i][2], carSpec(d)); c.def = d; c.assist = ASSIST[opt.assist];
    c.aid = AIDS[opt.aid]; c.wearOn = opt.wear; c.manual = opt.box === 'manual'; c.canRoll = true; c.warm(opt.tt === 'ideal'); if (T.ground) { c.ground = T.ground; c.settle(sp[i][3] || 0); } return c; });
  state.views = state.cars.map((c, i) => world.addCar(c, c.def, paints[i]));
  state.scores = state.cars.map(() => new DriftScore());
  state.cars.forEach(c => { c.si = T.arena ? 0 : nearestGlobal(T, c.x, c.y).i; c.lap = 0; c.half = false; c.lapStart = 0; c.best = null; c.laps = []; c.done = false; c.prevS = 0; c.stuck = 0; c.rw = [null, null]; c.wrong = 0; });
  if (on) { const r = state.cars[1]; r.remote = true; r.input = { ...NOIN }; state.rem = { buf: [], gone: false, sendT: 0, n: 0 }; }
  makeCones(T);
  state.raceT = 0; state.count = 0; state.phase = 'count'; state.hits = 0; state.knocked = 0; state.ovl = false; state.mode = mode;
  state.limit = mode === 'drift' || (mode === 'duelo' && (T.arena || T.city)) ? 120 : 0;
  state.laps = T.arena || T.city ? 0 : (mode === 'tempo' || mode === 'duelo' ? 3 : 0);
  ['menu', 'pause', 'results'].forEach(id => $(id).classList.add('hidden'));
  document.body.classList.add('playing');
  $('hud').className = two ? 'two' : 'one'; $('rival').classList.toggle('hidden', !on);
  $('lights').style.display = 'flex'; document.querySelectorAll('#lights i').forEach(i => i.classList.remove('on'));
  drawMinimap(true);
  if (MOBILE && opt.touch === 'inclinar') { enableTilt(); setTimeout(() => { tiltZero = tiltRaw; }, 400); }
  if (MOBILE && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {})).catch(() => {});
}
function togglePause(force) {
  if (state.online && (state.phase === 'race' || state.phase === 'count')) {   // online não para o jogo: só abre o menu (o carro fica sem comando)
    const show = $('pause').classList.contains('hidden'); if (force === true && !show) return;
    $('pause').classList.toggle('hidden', !show); state.ovl = show; return;
  }
  if (state.phase === 'race' || state.phase === 'count') { state.prev = state.phase; state.phase = 'paused'; $('pause').classList.remove('hidden'); }
  else if (state.phase === 'paused' && !force) { state.phase = state.prev; $('pause').classList.add('hidden'); }
}
function toMenu() { if (state.online) { Net.send({ t: 'menu' }); state.online = false; } state.ovl = false; $('rival').classList.add('hidden'); Snd.update([], false, 0); Snd.music('menu'); state.phase = 'menu'; document.body.classList.remove('playing'); ['pause', 'results'].forEach(id => $(id).classList.add('hidden')); $('menu').classList.remove('hidden'); demoStart(); go('main'); }

// ---------------------------------------------------------------- colisões
// n aponta para dentro do obstáculo; (ovx, ovy) = velocidade do obstáculo (carro do trânsito)
function hitWall(c, px, py, nx, ny, pen, sc, ovx = 0, ovy = 0, shape = 'wall') {
  c.x -= nx * pen; c.y -= ny * pen;
  let [vpx, vpy] = c.pointVel(px, py); vpx -= ovx; vpy -= ovy; const vn = vpx * nx + vpy * ny; if (vn <= 0) return 0;
  if (vn > 2 && c.onHit) c.onHit(px, py, nx, ny, vn, shape);   // amassa (dano.js)
  const IZ = c.s.iz * 2.5, rx = px - c.x, ry = py - c.y, rn = rx * ny - ry * nx;
  const e = shape === 'pole' ? 0.05 : 0.14 - 0.11 * clamp((vn - 4) / 14, 0, 1);   // (batida forte amassa e gruda; leve quica um pouco)
  const j = (1 + e) * vn / (1 / c.s.m + rn * rn / IZ); c.impulse(px, py, -j * nx, -j * ny, IZ);
  knock(c, -j * nx, -j * ny, shape === 'car' ? 'car' : 'wall');   // pancada grande: tomba/capota (capota.js)
  const tx = -ny, ty = nx, vt = vpx * tx + vpy * ty, rt = rx * ty - ry * tx;
  if (sc !== false && world.sparks && shape !== 'pole' && Math.abs(vt) > 6 && Math.random() < 0.5) world.sparks.emit(px, py, (c.z || 0) + 0.35, vpx * 0.6, vpy * 0.6, 2 + (Math.abs(vt) / 6 | 0));   // raspando no muro: faísca
  const jt = clamp(vt / (1 / c.s.m + rt * rt / IZ), -0.3 * j, 0.3 * j); c.impulse(px, py, -jt * tx, -jt * ty, IZ);
  if (vn > 3 && sc !== false) { world.shake = Math.min(1.6, vn * 0.12); Snd.hit(vn, 'wall'); if (sc) sc.crash(); buzz(Math.min(80, vn * 6)); }
  return vn;
}
// muros em segmentos (sentido horário: a normal (-dy, dx) aponta para dentro da área livre)
function wallSegs(c, walls, sc) {
  for (const [px, py] of c.points()) for (const w of walls) {
    const [ax, ay, bx, by] = w; if (w.length > 4 && (c.z < w[4] - 0.6 || c.z > w[5])) continue;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
    const qx = ax + dx * t, qy = ay + dy * t, nx = -dy / Math.sqrt(l2), ny = dx / Math.sqrt(l2);
    const side = (px - qx) * nx + (py - qy) * ny;
    if (side < 0.3 && side > -(w[6] || 6) && t > 0 && t < 1) hitWall(c, px, py, -nx, -ny, 0.3 - side, sc);
  }
}
// carro (caixa orientada) contra caixa orientada: eixo de menor sobreposição (SAT)
function boxHit(c, o, sc, ovx, ovy) {
  const co = Math.cos(c.h), si = Math.sin(c.h), B = c.box(), hl = B.hl, hw = B.hw, dx = o.x - B.cx, dy = o.y - B.cy;
  let min = 1e9, nx = 0, ny = 0, mine = false;
  const test = (ux, uy, own) => {
    const ra = hl * Math.abs(co * ux + si * uy) + hw * Math.abs(-si * ux + co * uy), rb = o.hx * Math.abs(o.c * ux + o.s * uy) + o.hy * Math.abs(-o.s * ux + o.c * uy);
    const d = dx * ux + dy * uy, ov = ra + rb - Math.abs(d); if (ov <= 0) return false;
    if (ov < min) { min = ov; const g = d < 0 ? -1 : 1; nx = ux * g; ny = uy * g; mine = own; }
    return true;
  };
  if (!test(co, si, true) || !test(-si, co, true) || !test(o.c, o.s, false) || !test(-o.s, o.c, false)) return 0;
  let px = 0, py = 0, bd = mine ? 1e9 : -1e9;
  if (mine) {   // face do carro bateu: o canto do obstáculo mais enfiado no carro
    for (const [p, q] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) { const x = o.x + p * o.hx * o.c - q * o.hy * o.s, y = o.y + p * o.hx * o.s + q * o.hy * o.c, d = x * nx + y * ny; if (d < bd) { bd = d; px = x; py = y; } }
  } else for (const [x, y] of c.points()) { const d = x * nx + y * ny; if (d > bd) { bd = d; px = x; py = y; } }
  if (o.brk) { const [vx, vy] = c.pointVel(px, py); if (smash(c, o, px, py, nx, ny, vx * nx + vy * ny, sc)) return 0; }
  return hitWall(c, px, py, nx, ny, min, sc, ovx, ovy, ovx || ovy || o.car ? 'car' : 'wall');
}
function circleHit(c, o, sc) {
  const co = Math.cos(c.h), si = Math.sin(c.h), B = c.box(), hl = B.hl, hw = B.hw, dx = o.x - B.cx, dy = o.y - B.cy;
  const lx = dx * co + dy * si, ly = -dx * si + dy * co, qx = clamp(lx, -hl, hl), qy = clamp(ly, -hw, hw), ex = lx - qx, ey = ly - qy, d2 = ex * ex + ey * ey;
  if (d2 > o.r * o.r) return;
  let nlx, nly, pen, plx = qx, ply = qy;
  if (d2 > 1e-6) { const d = Math.sqrt(d2); nlx = ex / d; nly = ey / d; pen = o.r - d; }
  else { const fx = hl - Math.abs(lx), fy = hw - Math.abs(ly); if (fx < fy) { nlx = Math.sign(lx) || 1; nly = 0; pen = fx + o.r; plx = nlx * hl; } else { nlx = 0; nly = Math.sign(ly) || 1; pen = fy + o.r; ply = nly * hw; } }
  const px = B.cx + plx * co - ply * si, py = B.cy + plx * si + ply * co, nx = nlx * co - nly * si, ny = nlx * si + nly * co;
  if (o.brk) { const [vx, vy] = c.pointVel(px, py); if (smash(c, o, px, py, nx, ny, vx * nx + vy * ny, sc)) return; }
  hitWall(c, px, py, nx, ny, pen, sc, 0, 0, o.r < 0.6 ? 'pole' : 'wall');
}
// o que quebra (poste, semáforo, placa, árvore, banco): acima da velocidade de quebra arranca e vira destroço (destroco.js);
// o carro perde só o que passou para o objeto (mais a energia de arrancar) e segue
const SMASH = { peca: [0.5, 'cone', 2], poste: [0.45, 'wall', 1.5], semaforo: [0.45, 'wall', 1.5], placa: [0.5, 'cone', 2], arvore: [0.4, 'wood', 5], banco: [0.5, 'wood', 3] };
function smash(c, o, px, py, nx, ny, vn, sc) {
  if (vn < o.brk || o.dead) return false;
  o.dead = true;
  const M = c.s.m, m = o.m, dv = Math.min(vn, vn * m / (m + M) + o.brk * 0.25);
  c.impulse(px, py, -dv * M * nx, -dv * M * ny, c.s.iz * 2.5);
  if (c.onHit) c.onHit(px, py, nx, ny, Math.min(vn, dv * 2.5 + 2), o.kind === 'banco' ? 'wall' : 'pole');   // (o poste cedeu: amassa menos que parede)
  const fx = world.cityFx, parts = fx && fx.breakProp && o.src ? fx.breakProp(o.src) : null, [cmK, snd, roll] = SMASH[o.kind] || [0.5, 'wall', 1.5];
  // (o pé sai bem mais rápido que o carro, como numa batida quase elástica de coisa leve; o carro que bateu não esbarra
  // nele de novo no primeiro instante)
  if (world.sparks && (o.kind === 'poste' || o.kind === 'semaforo')) world.sparks.emit(px, py, (c.z || 0) + 0.5, c.vx * 0.5, c.vy * 0.5, 5 + (vn / 3 | 0));   // (metal: faísca)
  if (parts && world.debris) { const vo = (vn - dv) * 1.5 + 1.5; world.debris.spawn(parts, { m, kind: o.kind, cmK, roll, p: [px, py, (c.z || 0) + 0.55], pv: [nx * vo, ny * vo, vo * 0.05], ign: c, ignT: 0.18 }); }
  const p0 = state.cars[0], d = p0 ? Math.hypot(p0.x - px, p0.y - py) : 0, k = sc === false ? Math.max(0, 1 - d / 60) : 1;
  if (k > 0) Snd.hit(Math.min(14, vn) * k, snd);
  if (sc !== false) { world.shake = Math.min(1.2, vn * 0.05); buzz(Math.min(60, vn * 4)); if (sc) sc.crash(); }
  return true;
}
function collideCity(c, sc) {
  const T = state.T;
  wallSegs(c, T.wallsFor ? T.wallsFor(c) : T.walls, sc);
  let wd = 99;
  for (const o of T.near(c.x, c.y)) {
    if (o.dead) continue;
    if (o.z1 != null && (c.z < o.z0 - 0.6 || c.z > o.z1)) continue;
    const dx = o.x - c.x, dy = o.y - c.y, R = o.r != null ? o.r : (o.R || (o.R = Math.hypot(o.hx, o.hy)));
    const dd = Math.sqrt(dx * dx + dy * dy) - R; if (dd < wd) wd = dd;
    if (dd > 2.8) continue;
    if (o.r != null) circleHit(c, o, sc); else boxHit(c, o, sc, 0, 0);
  }
  for (const L of T.lanes) for (const a of L.cars) {
    if (a.c) continue;   // (carro comum de verdade: bate pela física, em aiHook)
    const dx = a.x - c.x, dy = a.y - c.y; if (dx * dx + dy * dy > 42 || Math.abs((a.z || 0) - c.z) > 2) continue;
    const vn = boxHit(c, { x: a.x, y: a.y, hx: (a.len || 4.4) / 2, hy: 0.92, c: a.co, s: a.si, car: 1 }, sc, a.v * a.co, a.v * a.si);
    if (vn > 1.5) { a.stun = Math.max(a.stun, 2.5 + vn * 0.15); a.v *= 0.4; }
  }
  if (T.traffic) for (const p of T.traffic.parked) {   // estacionado dormindo (sem física ainda): bate como caixa
    if (p.c) continue; const dx = p.x - c.x, dy = p.y - c.y; if (dx * dx + dy * dy > 42 || Math.abs((p.z || 0) - c.z) > 2) continue;
    boxHit(c, { x: p.x, y: p.y, hx: (p.len || 4.4) / 2, hy: 0.92, c: p.co, s: p.si, car: 1 }, sc, 0, 0);
  }
  const sf = T.surfAt(c.x, c.y, c.z);
  c.surface = GRIP[sf] * (state.wet ? (sf === 1 || sf === 2 ? 0.8 : 0.9) : 1); c.offroad = sf === 0 || sf === 4 ? 1 : 0;
  c.wallDist = Math.max(0.5, wd + 1.2);
  if (state.phase === 'menu') c.si = nearest(T, c.x, c.y, c.si, 12).i;
}
function collide(c, sc) {
  const T = state.T;
  if (T.city) { collideCity(c, sc); return; }
  if (T.arena) {
    wallSegs(c, T.walls, sc);
    const [rx, ry, rw, rh] = T.rect; c.wallDist = Math.min(c.x - rx, rx + rw - c.x, c.y - ry, ry + rh - c.y);
    c.surface = state.wet ? 0.8 : 1; c.offroad = 0;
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
  c.surface = (off ? T.offGrip : 1) * (state.wet ? 0.8 : 1); c.offroad = off && T.offGrip < 1 ? 1 : 0;
  c.kerb = T.kerbAt && T.kerbAt[n.i] && n.d > T.halfW - 0.5 && n.d < T.halfW + 1.1 ? 1 : 0;   // em cima da zebra (a câmera treme)
}
// carros comuns de verdade (perto dos jogadores): batem nos jogadores, uns nos outros e, quando saem da faixa, em muros,
// postes e árvores (roda dentro dos passos da física deles, a 120 Hz)
function aiHook(P, h) {
  const cs = state.cars, nl = state.online ? 1 : cs.length;
  for (const a of P) {
    const c = a.c;
    for (let i = 0; i < nl; i++) { const p = cs[i]; if (Math.abs(p.x - c.x) < 6 && Math.abs(p.y - c.y) < 6 && Math.abs((p.z || 0) - a.z) < 2) carCar(p, c, false, i); }
    if (a.lost || Math.abs(a.off - a.dl - a.bl) > 1.2) aiWorld(c);
  }
  for (let i = 0; i < P.length; i++) for (let k = i + 1; k < P.length; k++) {
    const A = P[i].c, B = P[k].c; if (Math.abs(A.x - B.x) < 6 && Math.abs(A.y - B.y) < 6 && Math.abs(A.z - B.z) < 2) carCar(A, B, false, -1);
  }
}
function aiWorld(c) {
  const T = state.T; wallSegs(c, T.wallsFor ? T.wallsFor(c) : T.walls, false);
  for (const o of T.near(c.x, c.y)) {
    if (o.dead) continue;
    if (o.z1 != null && (c.z < o.z0 - 0.6 || c.z > o.z1)) continue;
    const dx = o.x - c.x, dy = o.y - c.y, R = o.r != null ? o.r : (o.R || (o.R = Math.hypot(o.hx, o.hy)));
    if (Math.sqrt(dx * dx + dy * dy) - R > 2.8) continue;
    if (o.r != null) circleHit(c, o, false); else boxHit(c, o, false, 0, 0);
  }
}
const AI_MAX = [6, 10, 16, 20, 24];   // carros comuns de verdade ao mesmo tempo, por nível gráfico (Mínimo..Ultra)
function setupTraffic(T, menu) {
  const tr = T.traffic; if (!tr) return;
  if (world.fleetDefs && world.fleetDefs.length) tr.setSpecs(world.fleetDefs.map(d => d.spec));
  tr.setMax(admin.ai != null ? admin.ai : menu ? 6 : AI_MAX[world.Q.r] ?? 16); tr.R.hook = aiHook;
}
// onlyA (online): cada aparelho resolve só o próprio carro; o outro lado faz o espelho
function carCar(a, b, onlyA, who) {
  if (Math.hypot(a.x - b.x, a.y - b.y) > 6) return;
  const box = c => { const co = Math.cos(c.h), si = Math.sin(c.h), B = c.box ? c.box() : { cx: c.x, cy: c.y, hl: c.s.hl, hw: c.s.hw }, hl = B.hl, hw = B.hw; return { ax: [[co, si], [-si, co]], pts: [[hl, hw], [hl, -hw], [-hl, -hw], [-hl, hw]].map(([p, q]) => [B.cx + p * co - q * si, B.cy + p * si + q * co]) }; };
  const A = box(a), B = box(b); let min = 1e9, n = null;
  for (const ax of [...A.ax, ...B.ax]) {
    const pa = A.pts.map(p => p[0] * ax[0] + p[1] * ax[1]), pb = B.pts.map(p => p[0] * ax[0] + p[1] * ax[1]);
    const o = Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb)); if (o <= 0) return;
    if (o < min) { min = o; n = ax; }
  }
  let [nx, ny] = n; if ((b.x - a.x) * nx + (b.y - a.y) * ny < 0) { nx = -nx; ny = -ny; }
  a.x -= nx * min / 2; a.y -= ny * min / 2; if (!onlyA) { b.x += nx * min / 2; b.y += ny * min / 2; }
  const pa = A.pts.reduce((p, q) => (q[0] * nx + q[1] * ny > p[0] * nx + p[1] * ny ? q : p)), pb = B.pts.reduce((p, q) => (q[0] * nx + q[1] * ny < p[0] * nx + p[1] * ny ? q : p));
  const cp = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2], va = a.pointVel(...cp), vb = b.pointVel(...cp);
  const vn = (vb[0] - va[0]) * nx + (vb[1] - va[1]) * ny; if (vn >= 0) return;
  const IH = a.s.iz * 2.2, ra = (cp[0] - a.x) * ny - (cp[1] - a.y) * nx, rb = (cp[0] - b.x) * ny - (cp[1] - b.y) * nx;
  const j = -(1.2 - 0.15 * clamp((-vn - 4) / 14, 0, 1)) * vn / (2 / a.s.m + ra * ra / IH + rb * rb / IH);
  a.impulse(cp[0], cp[1], -j * nx, -j * ny, IH); if (!onlyA) b.impulse(cp[0], cp[1], j * nx, j * ny, IH);
  knock(a, -j * nx, -j * ny, 'car'); if (!onlyA) knock(b, j * nx, j * ny, 'car');
  if (-vn > 2) { if (a.onHit) a.onHit(cp[0], cp[1], nx, ny, -vn, 'car'); if (b.onHit && !onlyA) b.onHit(cp[0], cp[1], -nx, -ny, -vn, 'car'); }   // amassa (dano.js)
  if (-vn > 2.5) {
    if (who === -1) { const d = Math.hypot(a.x - world.cam.x, a.y - world.cam.y); if (d < 90) Snd.hit(-vn * clamp(1.4 - d / 70, 0.15, 1), 'car'); return; }   // dois carros comuns
    if (who == null || who === 0 || !state.two) world.shake = Math.min(1.4, -vn * 0.12);
    Snd.hit(-vn, 'car'); if (who >= 0) state.scores[who].crash(); else state.scores.forEach(s => s.crash());
  }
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
  const on = state.online, nl = on ? 1 : cs.length, rem = on && !state.rem.gone;
  for (let i = 0; i < nl; i++) {
    const inp = cs[i].input = state.ovl ? NOIN : readInput(i, nl);
    if (inp.up || inp.dn) {   // trocar no automático passa para o manual
      if (!cs[i].manual) { setBox('manual'); msg('CÂMBIO MANUAL · G volta ao automático', 1.6); }
      cs[i].req = inp.up ? 1 : -1;
    }
  }
  if (on) netRemote(dt);
  acc += dt;
  while (acc >= STEP) {
    acc -= STEP;
    for (let i = 0; i < nl; i++) {   // muito rápido (Uno com escada), passos menores: no máximo ~0,6 m por passo, sem atravessar parede
      const c = cs[i], k = c.speed > 60 ? Math.min(20, Math.ceil(c.speed * STEP / 0.6)) : 1;
      for (let j = 0; j < k; j++) { c.step(STEP / k, locked || c.done); collide(c, state.scores[i]); }
      if (cones.length) coneHits(c);
    }
    if (cs.length === 2 && (!on || rem)) carCar(cs[0], cs[1], on);
  }
  if (rem && cones.length) coneHits(cs[1]);
  if (T.city) T.step(T, dt, cs);
  if (world.debris && world.debris.list.length) {   // destroços: batem nos carros com física (jogadores e trânsito de verdade)
    const dc = cs.slice(0, nl), R = T.traffic && T.traffic.R; if (R) { for (const a of R.phys) dc.push(a.c); for (const a of R.pphys) dc.push(a.c); }
    world.debris.step(dt, dc);
  }
  cs.forEach((c, i) => {
    if (i >= nl) { if (rem) tireFx(c, dt, false); return; }
    const sc = state.scores[i];
    if (c.dmgMsg) { msg((nl > 1 ? `J${i + 1} · ` : '') + c.dmgMsg, 2.2); c.dmgMsg = null; }   // radiador, motor (dano.js)
    if (c.tb) tumbleFx(c, i, sc, dt);
    else if (state.phase === 'race' && !c.done) sc.update(c, dt);
    if (!T.arena && !T.city) laps(c, dt);
    if (!c.tb) tireFx(c, dt, false); else c.rw = c.fw = null;
    if (c.ground && !c.tb) bumps(c, i);
    // preso: volta para a pista (na cidade, para a rua mais próxima)
    c.stuck = c.speed < 0.8 && c.input.gas && state.phase === 'race' && !c.tb ? c.stuck + dt : 0;
    if (c.stuck > 2.5 && !T.arena) {
      if (T.city) { const r = T.resetAt(c.x, c.y, c.h, c.z); [c.x, c.y, c.h] = r; if (c.ground) c.settle(r[3] || 0); msg('DE VOLTA À RUA', 1); }
      else { const n = c.si; c.x = T.X[n]; c.y = T.Y[n]; c.h = Math.atan2(T.TY[n], T.TX[n]); msg('DE VOLTA À PISTA', 1); }
      c.vx = c.vy = c.r = 0; c.stuck = 0; c.wF = c.wR = c.inF = c.inR = 0; c.tb = null; c.flipped = false;
    }
  });
  flipUI();
  if (on) netSend(dt);
  // cones
  for (const k of cones) {
    k.x += k.vx * dt; k.y += k.vy * dt; k.vx *= Math.pow(0.12, dt); k.vy *= Math.pow(0.12, dt);
    k.mesh.position.set(k.x, 0, k.y); k.mesh.rotation.set(k.tilt * Math.cos(k.ta), k.ta, k.tilt * Math.sin(k.ta));
  }
  world.smoke.update(dt, cs, WIND);
  if (world.sparks) world.sparks.update(dt);
  cs.forEach((c, i) => world.syncCar(state.views[i], dt));
  // fim de prova
  if (state.phase === 'race') {
    const multi = state.two || on, act = on && state.rem.gone ? [cs[0]] : cs;
    if (state.limit && state.raceT >= state.limit) finish();
    else if (state.laps && act.every(c => c.done)) finish();
    else if (state.laps && multi && act.some(c => c.done) && state.raceT - Math.min(...act.filter(c => c.done).map(c => c.finish)) > 12) finish();
  }
  state.msgT -= dt; if (state.msgT <= 0) $('msg').style.opacity = 0;
  sound(cs, dt);
}
// som: posição da câmera e quanto ela anda (efeito Doppler de quem passa)
const camPrev = { x: 0, y: 0, ok: false };
function sound(cs, dt) {
  const cm = world.cam, halfW = cm.h * Math.tan(16 * Math.PI / 180) * world.camera.aspect;
  const vx = camPrev.ok && dt > 0 ? (cm.x - camPrev.x) / dt : 0, vy = camPrev.ok && dt > 0 ? (cm.y - camPrev.y) / dt : 0;
  camPrev.x = cm.x; camPrev.y = cm.y; camPrev.ok = true;
  const T = state.T, tr = T && T.traffic, horns = tr ? tr.R.horns : T && T.horns;
  Snd.update(cs, state.two, dt, { x: cm.x, y: cm.y, halfW, vx, vy, rain: state.wet, city: !!(T && T.city), main: state.online ? 0 : -1, traffic: tr ? tr.R.phys : null, tN: world.Q.r >= 3 ? 3 : world.Q.r >= 1 ? 2 : 1 });
  if (horns && horns.length) for (const h of horns) Snd.horn(h, cm.x, cm.y, halfW);
}
// fumaça e marcas de pneu: traseira no drift/freio de mão, rodas de tração quando patinam
// (a patinação curtinha que o controle de tração deixa passar não marca o asfalto)
// capotando: pancadas da lata no chão (som, tremida, vibração, perde o combo), faísca raspando e o botão de desvirar
function tumbleFx(c, i, sc, dt) {
  const T = c.tb, b = T.bang; T.bang = 0;
  if (b > 3) {
    Snd.hit(b * 1.5, 'car'); sc.crash();
    if (i === 0 || !state.two) world.shake = Math.max(world.shake || 0, Math.min(1.6, b * 0.16));
    if (i === 0) buzz(Math.min(120, b * 14));
  }
  if (T.sp && world.sparks) { const [x, y, z, vx, vy, s] = T.sp; world.sparks.emit(x, y, z, vx * 0.7, vy * 0.7, 2 + (s / 4 | 0)); T.sp = null; }
}
function flipUI() {
  const nl = state.online ? 1 : state.cars.length, any = state.phase !== 'menu' && state.cars.slice(0, nl).some(c => c.flipped);
  const el = $('flip'); if (el && el.classList.contains('hidden') === any) el.classList.toggle('hidden', !any);
}
function flipNow() { const nl = state.online ? 1 : state.cars.length; for (const c of state.cars.slice(0, nl)) if (c.flipped) unflip(c); }
function tireFx(c, dt, demo) {
  const sp = clamp(c.speed / 6, 0, 1), burn = c.spin > 0.4 && c.speed < 6 ? c.spin * 0.8 : 0;
  const sR = c.awd ? c.spinR : c.fwd ? 0 : c.spin, sF = c.awd ? c.spinF : c.fwd ? c.spin : 0;   // patinação de cada eixo (integral: os dois)
  const kr = clamp(Math.max(0, Math.abs(c.slipR) - 0.12) * 2.2 + Math.max(0, sR - 0.15) * 1.1 + (c.input.hb && c.speed > 3 ? 0.7 : 0) + (c.lockR ? 0.8 : 0), 0, 1.2) * sp + (c.fwd ? 0 : c.awd ? burn * sR / Math.max(c.spin, 0.01) : burn);
  const kf = clamp(Math.max(0, sF - 0.15) * 1.1 + Math.max(0, Math.abs(c.slipF) - 0.2) * 1.5 + (c.lockF ? 0.8 : 0), 0, 1.2) * sp + (c.fwd ? burn : c.awd ? burn * sF / Math.max(c.spin, 0.01) : 0);
  marks(c, c.rearWheels(), kr, 'rw', dt, demo); marks(c, c.frontWheels(), kf, 'fw', dt, demo);
  if (state.wet && !c.offroad && c.speed > 9) {   // chuva: as rodas levantam spray de água
    const kw = clamp((c.speed - 9) / 30, 0, 1) * 0.35;
    for (const j of [0, 1]) world.smoke.tire(c, j, true, kw, dt, 0);
  }
  if (c.offroad && c.speed > 3 && !state.wet) {   // rodando na terra/grama: as rodas levantam poeira mesmo sem patinar
    const kd = clamp((c.speed - 3) / 14, 0, 1) * 0.6;
    for (const j of [0, 1]) { world.smoke.tire(c, j, true, kd, dt, 1); world.smoke.tire(c, j, false, kd * 0.6, dt, 1); }
  }
}
function bumps(c, i) {
  if (c.land > 0) { const v = c.land; c.land = 0; if (v > 3) { Snd.hit(v * 1.4, 'land'); if (i === 0 || !state.two) world.shake = Math.max(world.shake || 0, Math.min(1.2, v * 0.1)); } if (i === 0) buzz(Math.min(120, 20 + v * 10)); }
  const j = c.jolt || 0; if (j > 1 && j > (c.jb || 0) + 0.5 && i === 0) buzz(Math.min(45, 8 + j * 5));
  c.jb = j;
}
function marks(c, ws, k, key, dt, demo) {
  const prev = c[key] || (c[key] = [null, null]), rear = key === 'rw';
  ws.forEach((w, j) => {
    // roda no ar (lombada, pulo): sem marca e sem fumaça; no chão, a marca fica na altura dele (viaduto, ladeira)
    const wi = (rear ? 2 : 0) + j, gz = c.gh ? c.gh[wi] : 0;
    if (c.wz && c.gh[wi] - c.wz[wi] < -0.01) { prev[j] = null; return; }
    // fumaça vem da superfície quente do pneu: frio só deixa marca; muito quente fumega até sem escorregar (na terra é poeira)
    const hs = tireSmoke(c.tires[wi]), ks = c.offroad ? k : Math.max(k * hs * 1.9, (hs - 0.5) * 0.55);
    if (ks > 0.04) world.smoke.tire(c, j, rear, (demo ? ks * 0.8 : ks) * (state.wet && !c.offroad ? 0.35 : 1), dt, c.offroad ? 1 : 0);
    if (k > (demo ? 0.1 : 0.08)) {
      const p = prev[j]; if (p) world.skids.add(p[0], p[1], w[0], w[1], demo ? 0.4 : Math.min(0.75, 0.25 + k * 0.45), undefined, p[2], gz);
      prev[j] = [w[0], w[1], gz];
    } else prev[j] = null;
  });
}
const recKey = (kind, T, c) => kind + '_' + T.id + (c.def && c.def.id !== 'gt3rs' ? '_' + c.def.id : '') + (opt.phys === 'normal' && c.s.drive !== 'fwd' ? '_n' : '') + (c.def && tireOf(c.def) !== 'orig' ? '_' + tireOf(c.def) : '');   // recorde separado com pneus normais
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
  state.phase = 'results'; state.ovl = false; $('pause').classList.add('hidden'); state.scores.forEach((s, i) => { if (!state.cars[i].remote) s.bank(); });
  if (state.online) { const c = state.cars[0]; Net.send({ t: 'res', total: Math.round(state.scores[0].total), done: c.done ? 1 : 0, fin: c.finish || 0 }); }
  results(true);
}
function results(first) {
  const T = state.T, cs = state.cars, rows = [], on = state.online;
  let title = 'FIM DE PROVA';
  if (state.two || on) {
    const byScore = state.laps ? [...cs].sort((a, b) => (b.done - a.done) || (a.finish - b.finish)) : [...cs].sort((a, b) => state.scores[b.id].total - state.scores[a.id].total);
    const who = c => on ? (c.remote ? 'Rival' : 'Você') : `J${c.id + 1}`;
    title = on ? (state.rem.gone ? 'FIM DE PROVA' : byScore[0].remote ? 'O RIVAL VENCEU' : 'VOCÊ VENCEU') : `JOGADOR ${byScore[0].id + 1} VENCE`;
    byScore.forEach((c, i) => rows.push([`${i + 1}º · ${who(c)} · ${c.def.short}`, state.laps ? (c.done ? fmt(c.finish) : 'não terminou') : '', `${Math.round(state.scores[c.id].total).toLocaleString('pt-BR')} pts`]));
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
  if (first) setTimeout(() => { if (state.phase === 'results') $('results').classList.remove('hidden'); }, 900);
}

// ---------------------------------------------------------------- HUD e minimapa
// (o HTML só é mexido quando o valor muda: escrever todo quadro obriga o navegador a refazer estilo e layout)
const PAINEL = [], EL = {}, el = id => EL[id] || (EL[id] = $(id));
const tx = (id, v) => { const e = el(id); v = String(v); if (e._t !== v) { e._t = v; e.textContent = v; } return e; };
const cls = (id, v) => { const e = el(id); if (e._c !== v) { e._c = v; e.className = v; } return e; };
const sty = (e, k, v) => { const c = '_s' + k; if (e[c] !== v) { e[c] = v; e.style[k] = v; } };
const tog = (e, k, on) => { on = !!on; const c = '_k' + k; if (e[c] !== on) { e[c] = on; e.classList.toggle(k, on); } };
function hud() {
  const c0 = state.cars && state.cars[0];   // vinheta leve em alta velocidade
  sty(el('speedFx'), 'opacity', String(state.phase === 'menu' || state.two || !c0 ? 0 : (clamp((c0.speed - 46) / 30, 0, 1) * 0.75).toFixed(2)));
  if (state.phase === 'menu') return;
  const cs = state.cars;
  tx('timer', state.limit ? fmt(Math.max(0, state.limit - state.raceT)) : fmt(state.raceT));
  if (state.online) {
    const r = cs[1], g = state.rem;
    tx('rival', g.gone ? 'RIVAL SAIU' : `RIVAL · ${r.def.short} · ${Math.round(state.scores[1].total).toLocaleString('pt-BR')} pts · ${Math.round(Math.hypot(r.x - cs[0].x, r.y - cs[0].y))} m · ${Math.round(Net.rtt)} ms ${Net.direct ? 'direto' : 'via servidor'}`);
  }
  const now0 = performance.now(), hdt = Math.min(0.1, (now0 - (hud.t || now0)) / 1000); hud.t = now0; hud.n = (hud.n || 0) + 1;
  cs.slice(0, state.online ? 1 : cs.length).forEach((c, i) => {
    const sc = state.scores[i], k = i + 1;
    // painel de instrumentos do carro (some um pouco quando o carro passa atrás dele na tela); a posição dele na
    // tela é lida de vez em quando (ler todo quadro obrigaria o navegador a refazer o layout)
    const P = PAINEL[i] || (PAINEL[i] = new Painel($('cluster' + k)));
    if (P.car !== c) { P.car = c; P.set(c.def); P.rect = null; }
    P.draw(c, hdt);
    if (!P.rect || (P.rk = (P.rk || 0) + 1) % 30 === 0) P.rect = P.cv.getBoundingClientRect();
    if (!(hud.v)) hud.v = world.camera.position.clone();
    const v = hud.v.set(c.x, c.z || 0, c.y).project(world.camera), r = P.rect, px = (v.x + 1) / 2 * innerWidth, py = (1 - v.y) / 2 * innerHeight;
    tog(P.cv, 'dim', px > r.left - 30 && px < r.right + 30 && py > r.top - 40 && py < r.bottom + 10);
    tx('spd' + k, Math.round(c.speed * 3.6));
    const ge = tx('gear' + k, c.gear === -1 ? 'R' : c.speed < 0.3 && !c.thr && !c.manual ? 'N' : c.gear), rb = el('rpm' + k);
    tog(ge, 'man', c.manual); tog(ge, 'deny', c.deny > 0);
    sty(rb, 'width', `${Math.round(clamp((c.rpm - 900) / (c.s.rpmHi - 800), 0, 1) * 200) / 2}%`);
    tog(rb, 'red', c.rpm > c.s.rpmHi - 600); tog(rb, 'shift', c.gear > 0 && c.rpm > c.s.rpmHi - 280);
    if (c.s.turbo) { const v = (c.boost || 0) * 14.504; tog(tx('psi' + k, `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(v > -1 && v < 10 ? 1 : 0)} psi`), 'on', v > 2); } else tx('psi' + k, '');
    tx('score' + k, Math.round(sc.total).toLocaleString('pt-BR') + ' pts');
    if (hud.n % 6 === 0 || !el('lap' + k)._t)   // (o bairro é procurado 10 vezes por segundo)
      tx('lap' + k, state.laps ? `Volta ${Math.min(c.lap + 1, state.laps)}/${state.laps}` : state.T.city ? state.T.district(c.x, c.y, c.z || 0) + (state.knocked ? ` · cones ${state.knocked}` : '') : state.T.arena ? `Cones ${state.knocked}` : `Volta ${c.lap + 1}` + (c.best != null ? ` · melhor ${fmt(c.best)}` : ''));
    tog(el('combo' + k), 'on', sc.combo > 0);
    if (sc.combo > 0) { tx('comboPts' + k, Math.round(sc.combo).toLocaleString('pt-BR')); tx('comboMul' + k, 'x' + sc.mult); tx('comboAng' + k, `${Math.round(sc.angle)}°`); }
    if (sc.last && performance.now() - sc.last.t < 1600) { tx('bank' + k, sc.last.lost ? `perdeu ${sc.last.lost.toLocaleString('pt-BR')}` : `+${sc.last.pts.toLocaleString('pt-BR')}`); cls('bank' + k, 'bank show' + (sc.last.lost ? ' lost' : '')); }
    else cls('bank' + k, 'bank');
    const now = performance.now(), on = c.hudOn || (c.hudOn = [0, 0, 0]);
    [c.tcAct, c.espAct, c.absAct || c.lockF || c.lockR].forEach((a, q) => { if (a) on[q] = now; });
    const lb = EL['lb' + k] || (EL['lb' + k] = [...$('lamps' + k).querySelectorAll('b')]);
    lb.forEach((b, q) => tog(b, 'on', now - on[q] < 260));
    tog(lb[2], 'lock', c.lockF || c.lockR);
    tx('aid' + k, c.aid.name.toUpperCase());
    // freio superaquecido (fadiga): avisa uma vez e de novo só depois de esfriar
    const bHot = c.bT && Math.max(c.bT[0], c.bT[1]) > (c.s.bFade || 600) - 30;
    if (bHot && !c.bWarn && !state.two) { c.bWarn = true; msg('FREIOS SUPERAQUECIDOS · PERDENDO FORÇA', 1.6); } else if (c.bT && Math.max(c.bT[0], c.bT[1]) < (c.s.bFade || 600) - 150) c.bWarn = false;
    const ti = EL['ti' + k] || (EL['ti' + k] = [...$('tyre' + k).querySelectorAll('i')]);
    ti.forEach((e, q) => {
      const w = c.tires[q], hue = Math.round(w.tc < 85 ? 210 - 90 * clamp((w.tc - 28) / 57, 0, 1) : 120 - 120 * clamp((w.tc - 108) / 52, 0, 1)), left = c.wearOn ? Math.round(1000 - w.wear * 1000) / 10 : 100;
      sty(e, 'background', `linear-gradient(to top, hsl(${hue} 80% 52%) ${left}%, #2a231b ${left}%)`);
      tog(e, 'smk', tireSmoke(w) > 0.25);
    });
    tx('tyreT' + k, `${Math.round(Math.max(...c.tires.map(w => w.tc)))}°` + (c.wearOn ? ` ${Math.round(100 - Math.max(...c.tires.map(w => w.wear)) * 100)}%` : ''));
  });
  drawMinimap();
}
let mm = null;
function drawMinimap(rebuild) {
  const T = state.T, cv = $('minimap'), x = cv.getContext('2d'), W = cv.width, H = cv.height;
  if (T.hwy) { hwyMap(x, W, H); return; }
  if (T.city) { cityMap(x, W, H, rebuild); return; }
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
  state.cars.forEach(c => { if (c.x < -1e4) return; x.fillStyle = PCOL[c.id]; x.beginPath(); x.arc(c.x * mm.s + mm.ox, c.y * mm.s + mm.oy, 4, 0, 6.283); x.fill(); });
}
// desenho das ruas da cidade (minimapa e prévia da pista)
function hwyMap(x, W, H) {   // estrada: faixa reta centrada no carro, trânsito em pontos
  const T = state.T, c = state.cars[0], s = W / 420, cx = W / 2, cy = H / 2, R = (gx, gy) => [cx + (gx - c.x) * s, cy + (gy - c.y) * s];
  x.clearRect(0, 0, W, H); x.fillStyle = 'rgba(16,13,10,.55)'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#4a4946'; x.fillRect(0, cy + (-14.5 - c.y) * s, W, 29 * s); x.fillStyle = '#9a968c'; x.fillRect(0, cy + (-0.4 - c.y) * s, W, Math.max(1, 0.8 * s));
  x.fillStyle = '#e8e4da'; for (const L of T.lanes) for (const a of L.cars) { const [px, py] = R(a.x, a.y); if (px > -4 && px < W + 4) x.fillRect(px - 2, py - 1, 4, 2); }
  state.cars.forEach((k, i) => { const [px, py] = R(k.x, k.y); x.fillStyle = i ? '#4cc3ff' : '#f5a524'; x.beginPath(); x.arc(px, py, 3.2, 0, 7); x.fill(); });
}
const RCOL = { expressa: '#f0a040', rampa: '#f0a040', anel: 'rgba(255,214,140,.85)', av: 'rgba(255,214,140,.85)', orla: 'rgba(255,214,140,.85)', beira: 'rgba(255,230,190,.75)', vila: 'rgba(225,205,175,.6)', serra: 'rgba(230,220,200,.6)', parque: 'rgba(200,225,190,.5)' };
function drawCity(g, T, s, ox, oy, full) {
  g.lineJoin = g.lineCap = 'round';
  const P = (x, y) => [x * s + ox, y * s + oy], E = T.graph.edges;
  if (full) {
    // mar, verde (parque, mata, serra), rio, lago e os prédios
    g.fillStyle = 'rgba(60,120,180,.55)'; g.beginPath(); g.moveTo(...P(0, T.bounds.maxY + 400)); for (let x = 0; x <= T.bounds.maxX; x += 20) g.lineTo(...P(x, coastY(x) + 12)); g.lineTo(...P(T.bounds.maxX, T.bounds.maxY + 400)); g.fill();
    g.fillStyle = 'rgba(225,205,150,.35)'; g.beginPath(); for (let x = 0; x <= T.bounds.maxX; x += 20) g.lineTo(...P(x, coastY(x) - 20)); for (let x = T.bounds.maxX; x >= 0; x -= 20) g.lineTo(...P(x, coastY(x) + 12)); g.fill();
    const GREEN = { parque: 'rgba(90,150,80,.38)', mata: 'rgba(60,110,55,.4)', serra: 'rgba(80,115,60,.4)', ilha: 'rgba(90,150,80,.38)' };
    for (const f of T.faces) { const c = GREEN[f.kind]; if (!c) continue; g.fillStyle = c; g.beginPath(); f.poly.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...P(p[0], p[1]))); g.fill(); }
    g.strokeStyle = 'rgba(60,120,180,.7)'; g.lineWidth = 34 * s; g.beginPath(); for (let y = -40; y < T.bounds.maxY; y += 20) { if (y > coastY(riverX(y)) + 12) break; g.lineTo(...P(riverX(y), y)); } g.stroke();
    const [lx, ly, rx, ry] = T.park.lake; g.fillStyle = 'rgba(60,120,180,.7)'; g.beginPath(); g.ellipse(...P(lx, ly), rx * s, ry * s, 0, 0, 6.283); g.fill();
    g.fillStyle = 'rgba(255,255,255,.13)';
    for (const b of T.buildings) { const c = Math.cos(b.a), si = Math.sin(b.a), hw = b.w / 2, hd = b.d / 2; g.beginPath(); for (const [u, v] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) g.lineTo(...P(b.x + u * c - v * si, b.y + u * si + v * c)); g.fill(); }
  }
  // ruas (contorno escuro e a cor por tipo); viaduto e alças por cima
  const order = E.filter(e => !e.elev).concat(E.filter(e => e.elev));
  for (const pass of [0, 1]) for (const e of order) {
    if (!full && !pass && !e.elev) continue;
    g.beginPath(); e.pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](...P(x, y)));
    g.strokeStyle = pass ? (RCOL[e.kind] || 'rgba(255,255,255,.6)') : 'rgba(0,0,0,.45)';
    g.lineWidth = full ? Math.max(pass ? 1.1 : 2.2, e.K.hw * 2 * s * (pass ? 0.8 : 1.15)) : (e.elev ? 2.4 : e.K.lanes[0] + e.K.lanes[1] > 2 ? 1.6 : 0.7);
    g.stroke();
  }
  // nomes dos bairros (no meio das quadras de cada um)
  if (full) {
    const D = new Map(); for (const f of T.faces) { if (!f.dist || f.dist === 'Rio' || f.dist === 'Mata do Rio') continue; const a = Math.abs(f.area) || 1, o = D.get(f.dist) || [0, 0, 0]; o[0] += f.cx * a; o[1] += f.cy * a; o[2] += a; D.set(f.dist, o); }
    g.font = `600 ${Math.round(Math.max(10, 26 * s))}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const [n, o] of D) { const [x, y] = P(o[0] / o[2], o[1] / o[2]); g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.6)'; g.strokeText(n.toUpperCase(), x, y); g.fillStyle = 'rgba(255,255,255,.85)'; g.fillText(n.toUpperCase(), x, y); }
  }
}
// minimapa da cidade: janela de ~520 m que acompanha o seu carro
function cityMap(x, W, H, rebuild) {
  const T = state.T, S = 0.5;
  if (rebuild || !mm || !mm.city) {
    const bg = document.createElement('canvas'); bg.width = T.bounds.maxX * S; bg.height = T.bounds.maxY * S;
    const g = bg.getContext('2d'); g.fillStyle = 'rgba(16,13,10,.55)'; g.fillRect(0, 0, bg.width, bg.height); drawCity(g, T, S, 0, 0, true);
    mm = { city: true, bg };
  }
  const c0 = state.cars[0], span = 520, k = W / (span * S), sw = span * S, sh = sw * H / W;
  const sx = c0.x * S - sw / 2, sy = c0.y * S - sh / 2;
  x.clearRect(0, 0, W, H); x.save(); x.beginPath(); x.roundRect ? x.roundRect(0, 0, W, H, 14) : x.rect(0, 0, W, H); x.clip();
  x.fillStyle = 'rgba(16,13,10,.55)'; x.fillRect(0, 0, W, H);
  x.drawImage(mm.bg, sx, sy, sw, sh, 0, 0, W, H);
  if (admin.on && admin.dbg && T.traffic) for (const a of T.traffic.cars) {   // admin: a IA no minimapa
    const px = (a.x * S - sx) * k, py = (a.y * S - sy) * k; if (px < 0 || py < 0 || px > W || py > H) continue;
    x.fillStyle = a.haz ? '#ff3b2f' : a.byp ? '#e040fb' : a.sig && (performance.now() % 600 < 300) ? '#ffb02e' : a.c ? '#ffe14d' : 'rgba(230,230,230,.75)';
    x.fillRect(px - (a.c ? 2.5 : 1.5), py - (a.c ? 2.5 : 1.5), a.c ? 5 : 3, a.c ? 5 : 3);
  }
  state.cars.forEach(c => {
    if (c.x < -1e4) return;
    let px = (c.x * S - sx) * k, py = (c.y * S - sy) * k; const out = px < 6 || py < 6 || px > W - 6 || py > H - 6;
    px = clamp(px, 6, W - 6); py = clamp(py, 6, H - 6);
    x.fillStyle = PCOL[c.id]; x.save(); x.translate(px, py); x.rotate(c.h);
    x.beginPath(); if (out) x.arc(0, 0, 4, 0, 6.283); else { x.moveTo(7, 0); x.lineTo(-5, 4.5); x.lineTo(-3, 0); x.lineTo(-5, -4.5); x.closePath(); } x.fill(); x.restore();
  });
  x.restore();
}

// ---------------------------------------------------------------- menu (com carro dando voltas ao fundo)
function makeCones(T) {
  cones = [];
  if (T.cones && T.cones.length) { const meshes = world.cones(T.cones); cones = T.cones.map(([x, y], i) => ({ x, y, vx: 0, vy: 0, tilt: 0, ta: Math.random() * 6, hit: false, mesh: meshes[i] })); }
}
function demoStart() {
  const T = state.T = makeTrack(opt.mode === 'online' && Net.live && !Net.host && state.netCfg ? state.netCfg : curCfg()); world.build(T); Snd.setTheme(T.theme); perf.warm = 4; setupTraffic(T, true);
  const d = carById(opt.car), sp = T.demo0 ? [T.demo0] : spawnPoints(T), c = new Car(0, sp[0][0], sp[0][1], sp[0][2], carSpec(d)); c.def = d; c.aid = AIDS.conforto; c.warm(true); c.si = T.arena ? 0 : nearestGlobal(T, c.x, c.y).i; if (T.ground) { c.ground = T.ground; c.settle(sp[0][3] || 0); }
  state.cars = [c]; state.views = [world.addCar(c, d, paintOf(d))]; state.scores = [new DriftScore()];
  makeCones(T);
  drawMinimap(true);
}
function demoDrive(dt) {
  const c = state.cars[0], T = state.T;
  if (T.arena) { c.input = { gas: 0.7, brake: 0, steer: 0.85, hb: 0 }; }
  else {
    const ah = (c.si + 14) % T.N; let d = Math.atan2(T.Y[ah] - c.y, T.X[ah] - c.x) - c.h; while (d > Math.PI) d -= 6.283; while (d < -Math.PI) d += 6.283;
    const kA = Math.abs(T.K[(c.si + 25) % T.N]) + Math.abs(T.K[(c.si + 12) % T.N]);
    let lim = kA > 0.12 ? 13 : kA > 0.05 ? 20 : 32;
    if (T.city) for (const L of T.lanes) for (const a of L.cars) {   // na cidade: segue o carro da frente
      const dx = a.x - c.x, dy = a.y - c.y; if (dx * dx + dy * dy > 1600) continue;
      const lx = dx * Math.cos(c.h) + dy * Math.sin(c.h), ly = -dx * Math.sin(c.h) + dy * Math.cos(c.h);
      if (lx > 0 && lx < 40 && Math.abs(ly) < 3) lim = Math.min(lim, Math.max(0, a.v + (lx - 14) * 0.4));
    }
    c.input = { gas: c.speed < lim ? 1 : 0, brake: c.speed > lim + 4 ? 1 : 0, steer: clamp(d * 2.2, -1, 1), hb: 0 };
  }
  for (let t = 0; t < dt; t += STEP) { c.step(STEP); collide(c, false); }
  if (T.city) T.step(T, dt, [c]);
  tireFx(c, dt, true);
  world.smoke.update(dt, [c], WIND); world.syncCar(state.views[0], dt);
}

// ---------------------------------------------------------------- desempenho: alivia sozinho se o PC não der conta
// Mede em janelas de 3 s; abaixo de 46 fps desce um degrau (primeiro o que menos aparece). Se dois degraus
// seguidos não melhorarem nada (tela travada em 30 Hz, economia de energia, processador), volta e para de mexer.
const perf = { acc: 0, n: 0, warm: 4, fps: 0, show: false, fa: 0, fn: 0, last: null, flat: 0, good: 0, stop: false };
const lvlKey = () => 'lvl_' + opt.quality;
const liteCss = () => document.body.classList.toggle('lite', world.lvl >= 2 || world.soft);
function perfTick(raw) {
  if (perf.show) { perf.fa += raw; perf.fn++; if (perf.fa >= 0.5) { $('fps').textContent = `${Math.round(perf.fn / perf.fa)} fps · ${(perf.fa / perf.fn * 1000).toFixed(1)} ms`; perf.fa = perf.fn = 0; } }
  if (document.hidden || state.phase === 'paused' || (state.phase === 'menu' && ui.scr === 'garage')) { perf.acc = perf.n = 0; return; }
  if (perf.warm > 0) { perf.warm -= raw; perf.acc = perf.n = 0; return; }
  if (raw > 0.25) return;
  perf.acc += raw; perf.n++; if (perf.acc < 3) return;
  perf.fps = perf.n / perf.acc; perf.acc = perf.n = 0;
  if (perf.stop || perf.fps >= 46) { perf.last = null; perf.flat = 0; return; }
  if (perf.last == null) perf.good = world.lvl;
  else if (perf.fps < perf.last * 1.08) perf.flat++; else { perf.flat = 0; perf.good = world.lvl; }
  if (perf.flat >= 2 || world.lvl >= LADDER.length - 1) {
    if (perf.flat >= 2) world.setLevel(perf.good);
    perf.stop = true; store.set(lvlKey(), { l: world.lvl, stop: true }); liteCss(); return;
  }
  perf.last = perf.fps;
  world.setLevel(world.lvl + (perf.fps < 24 ? 2 : 1)); store.set(lvlKey(), { l: world.lvl, stop: false }); liteCss(); perf.warm = 1.5;
  if (state.phase === 'race' || state.phase === 'free') msg('QUALIDADE ALIVIADA · ' + LADDER[world.lvl].txt.toUpperCase(), 1.6);
}
function perfText() {
  return `Placa de vídeo: ${world.gpu || 'desconhecida'}${world.soft ? ' (sem aceleração)' : ''} · ${perf.fps ? Math.round(perf.fps) + ' fps · ' : ''}ajuste automático: ${LADDER[world.lvl].txt}. Tecla F mostra o fps na pista.`;
}
function frame(now) {
  const raw = (now - last) / 1000, dt = Math.min(0.05, raw); last = now;
  if (world) perfTick(raw);
  padMenu();
  if (world && state.T && state.phase === 'menu' && ui.scr === 'garage') { world.renderShowroom(dt); revTick(dt); }
  else if (world && state.T) {
    world.menuShift = state.phase === 'menu' && ui.scr !== 'title' && innerWidth > 760;
    if (state.phase === 'menu') demoDrive(dt);
    else if (state.phase !== 'paused') update(dt);
    world.sonicExtra = state.T ? state.T.jets || (state.T.traffic && state.T.traffic.R.jets) : null;
    world.frame(dt, state.cars, state.two);
    world.render(); hud();
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- menu: telas
const ui = { scr: 'title', gi: 0, tab: 'audio', drag: null };
const SCR = { title: 'scrTitle', main: 'scrMain', play: 'scrPlay', garage: 'scrGarage', options: 'scrOptions', credits: 'scrCredits' };
const MODES = { drift: 'Drift', tempo: 'Contra o relógio', duelo: '2 jogadores', livre: 'Livre', online: 'Online' }, trackNames = {};
const isPad = () => document.body.classList.contains('pad');
function go(scr) {
  if (scr !== 'garage' && rev.on) revSet(false);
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
    garage: `←→ carro · ↑↓ pintura · ${p ? 'RT' : 'W'} acelerar${p ? '' : ' · L motor'} · ${ok} selecionar · ${bk} voltar`, options: `${bump} aba · ←→ ajustar · ${bk} voltar`, credits: `${bk} voltar` };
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
  if (a && a.tagName === 'INPUT' && a.type === 'text') {   // digitando o código da sala
    if (c === 'Enter') { e.preventDefault(); $('onJoin').click(); } else if (c === 'Escape') a.blur();
    return;
  }
  if (ui.scr === 'title') { if (!e.repeat) pressStart(); e.preventDefault(); return; }
  if (c === 'KeyM' && !e.repeat) { toggleSound(); return; }
  if (ui.scr === 'garage' && (c === 'KeyW' || c === 'Space')) { e.preventDefault(); if (!e.repeat) { if (!rev.on) revSet(true); rev.key = 1; } return; }
  if (ui.scr === 'garage' && c === 'KeyL' && !e.repeat) { revSet(!rev.on); return; }
  if (c === 'Escape' || c === 'Backspace') { e.preventDefault(); back(); return; }
  if ((c === 'KeyQ' || c === 'KeyE') && !e.repeat) { menuBumper(c === 'KeyE' ? 1 : -1); return; }
  const dir = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[c];
  if (dir) { if (a && a.type === 'range' && dir[0]) return; e.preventDefault(); menuDir(...dir); return; }
  if (c === 'Enter' && !(a && a.closest('.scr.on') && a.tagName === 'BUTTON')) { e.preventDefault(); menuOk(); }
}
function syncMain() {
  const d = carById(opt.car);
  $('mainCar').textContent = `${d.name} · ${paintName(d)}`;
  $('mainPlay').textContent = `${MODES[opt.mode]} · ${trackNames[opt.track] || ''}`;
}

// ---------------------------------------------------------------- garagem
// pintura: uma das cores de fábrica (índice) ou a personalizada (-1, cor livre), com o acabamento escolhido
const paintIdx = d => { const v = opt.paints[d.id] || 0; return v === -1 ? -1 : Math.min(v, d.paints.length - 1); };
const paintOf = (d, i = paintIdx(d)) => ({ c: i === -1 ? (opt.custom[d.id] || '#2f6fd6') : d.paints[i][1], f: opt.fin[d.id] || null });
const paintName = d => { const i = paintIdx(d), f = FINISH[opt.fin[d.id]]; return (i === -1 ? 'Personalizada ' + (opt.custom[d.id] || '#2f6fd6') : d.paints[i][0]) + (f ? ' · ' + f[0].toLowerCase() : ''); };
const PAL = ['#f4f4f2', '#c9ccd0', '#8a8f96', '#4a4e55', '#16171a', '#e3c79a', '#7a5233', '#b0121b', '#e8361f', '#ff7a1a', '#f2c200', '#d9e021', '#6fbf2a', '#1e7a3c', '#1f9e8f', '#2ec4e6', '#2f6fd6', '#16307a', '#5a2ca0', '#b23aa8', '#ff5c9a', '#8c1d3a', '#c4b28a', '#3d4a2c'];
const okCol = c => typeof c === 'number' ? (Number.isFinite(c) ? c : null) : typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : null;
function garageShow() { const d = CARS[ui.gi]; world.showCar(d, paintOf(d)); garageFill(); }
function garageFill() {
  const d = CARS[ui.gi], pi = paintIdx(d);
  $('gCount').textContent = `${ui.gi + 1}/${CARS.length}`;
  $('gBrand').textContent = `${d.brand} · ${d.year}`;
  $('gModel').innerHTML = d.name.replace(d.brand + ' ', '') + (d.id === opt.car ? '<span class="badge">SEU</span>' : '');
  $('gTag').textContent = d.tag;
  $('gBars').innerHTML = Object.entries(d.bars).map(([k, v]) => `<div>${k}<i style="--v:${Math.round(v * 100)}%"></i></div>`).join('');
  $('gSheet').innerHTML = d.sheet.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('');
  const css = c => typeof c === 'number' ? '#' + c.toString(16).padStart(6, '0') : c;
  $('gPaints').innerHTML = d.paints.map(([n, c, sw], i) => `<button class="sw${i === pi ? ' sel' : ''}" data-i="${i}" title="${n}" aria-label="${n}" style="background:${sw || css(c)}"></button>`).join('')
    + `<button class="sw cus${pi === -1 ? ' sel' : ''}" data-i="-1" title="Cor personalizada" aria-label="Cor personalizada"></button>`;
  $('gPaints').querySelectorAll('.sw').forEach(b => b.onclick = () => setPaint(+b.dataset.i));
  $('gPaint').textContent = paintName(d);
  const cc = opt.custom[d.id] || '#2f6fd6'; $('gCust').hidden = pi !== -1; $('gColor').value = cc;
  $('gPal').innerHTML = PAL.map(c => `<button class="sw${c === cc ? ' sel' : ''}" data-c="${c}" title="${c}" aria-label="${c}" style="background:${c}"></button>`).join('');
  $('gPal').querySelectorAll('.sw').forEach(b => b.onclick = () => setCustom(b.dataset.c));
  const fi = opt.fin[d.id] || '';
  $('gFin').innerHTML = [['', 'Original'], ...Object.entries(FINISH).map(([k, v]) => [k, v[0]])].map(([k, n]) => `<button data-f="${k}" class="${k === fi ? 'sel' : ''}">${n}</button>`).join('');
  $('gFin').querySelectorAll('button').forEach(b => b.onclick = () => { if (b.dataset.f) opt.fin[d.id] = b.dataset.f; else delete opt.fin[d.id]; store.set('fin', opt.fin); paintChanged(d); });
  const ti = tireOf(d), tn = id => id === 'orig' ? `Original (${TIRES[d.spec.tire].name})` : TIRES[id].name;
  $('gTire').textContent = ti === 'orig' ? `original de fábrica (${TIRES[d.spec.tire].name.toLowerCase()})` : TIRES[ti].txt;
  $('gTires').innerHTML = TIRE_ORDER.map(id => `<button data-t="${id}" class="${id === ti ? 'sel' : ''}">${tn(id)}</button>`).join('');
  $('gTires').querySelectorAll('button').forEach(b => b.onclick = () => { opt.tires[d.id] = b.dataset.t; store.set('tires', opt.tires); garageFill(); if (d.id === opt.car) demoStart(); });
  const BIAS = [-0.06, -0.03, 0, 0.03, 0.06], bi = opt.bias[d.id] || 0, bb0 = withTires(d.spec, opt.phys).bb || 0.66;
  $('gBias').textContent = `${Math.round((bb0 + bi) * 100)}% na frente / ${Math.round((1 - bb0 - bi) * 100)}% atrás` + (bi ? ` (original ${Math.round(bb0 * 100)}%)` : ' (original)');
  $('gBiasB').innerHTML = BIAS.map(v => `<button data-b="${v}" class="${v === bi ? 'sel' : ''}">${v ? (v > 0 ? '+' : '−') + Math.abs(v * 100) + '% frente' : 'Original'}</button>`).join('');
  $('gBiasB').querySelectorAll('button').forEach(b => b.onclick = () => { opt.bias[d.id] = +b.dataset.b; store.set('bias', opt.bias); garageFill(); if (d.id === opt.car) demoStart(); });
  $('gPick').textContent = d.id === opt.car ? 'SELECIONADO ✓' : 'SELECIONAR';
}
function garageStep(d) { ui.gi = (ui.gi + d + CARS.length) % CARS.length; garageShow(); }
function paintStep(d) { const c = CARS[ui.gi], n = c.paints.length + 1, i = paintIdx(c), j = ((i === -1 ? n - 1 : i) + d + n) % n; setPaint(j === n - 1 ? -1 : j); }
function setPaint(i) { const d = CARS[ui.gi]; opt.paints[d.id] = i; store.set('paints', opt.paints); paintChanged(d); }
function setCustom(c) { const d = CARS[ui.gi]; opt.custom[d.id] = c; opt.paints[d.id] = -1; store.set('custom', opt.custom); store.set('paints', opt.paints); paintChanged(d); }
let paintT = 0;
function paintChanged(d) {
  world.showCar(d, paintOf(d)); garageFill();
  if (d.id === opt.car) { clearTimeout(paintT); paintT = setTimeout(() => { demoStart(); hello(); }, 250); }
}
$('gColor').oninput = e => { const d = CARS[ui.gi]; opt.custom[d.id] = e.target.value; opt.paints[d.id] = -1; world.showCar(d, paintOf(d)); $('gPaint').textContent = paintName(d); };
$('gColor').onchange = e => setCustom(e.target.value);
$('gPrev').onclick = () => garageStep(-1); $('gNext').onclick = () => garageStep(1);
// ronco na garagem: liga o motor (partida), acelera no pedal (fundo do pedal = mais fundo), corta no limite de giro
const rev = { on: false, ped: 0, key: 0, kv: 0, thr: 0, rpm: 0, st: 0, cut: 0, car: null };
function revSet(on) {
  Object.assign(rev, { on, ped: 0, kv: 0, thr: 0, rpm: 0, st: 0, cut: 0, car: null, lift: 0, popT: 0 });
  if (on) Snd.init(); else Snd.garage(null);
  $('gIgn').textContent = on ? 'Desligar' : 'Ligar motor'; $('gIgn').classList.toggle('sel', on);
  $('gRev').classList.toggle('on', on); revUi(CARS[ui.gi]);
}
function revTick(dt) {
  let rt = 0; try { const gp = navigator.getGamepads && [...navigator.getGamepads()].find(p => p); if (gp && gp.buttons[7]) rt = gp.buttons[7].value; } catch (_) {}
  if (!rev.on) { if (rt > 0.3) revSet(true); else return; }
  const d = CARS[ui.gi];
  if (rev.car !== d) { if (!Snd.ready) return; Snd.garage(d); Object.assign(rev, { car: d, rpm: 0, st: 0, thr: 0, cut: 0, lift: 0, popT: 0 }); }
  const s = d.spec || {}, idle = s.idle || 800, hi = s.rpmHi || 7000, k = Math.min(1.3, hi / 7000);
  rev.kv = rev.key ? Math.min(1, rev.kv + dt * 1.2) : 0;   // teclado: segurar W/espaço afunda o pedal aos poucos
  const want = Math.max(rev.ped, rev.kv, rt);
  rev.thr += (want - rev.thr) * Math.min(1, dt * (want > rev.thr ? 7 : 12));
  rev.st += dt; rev.cut -= dt;
  let load;
  if (rev.st < 0.45) { rev.rpm = 150 + 250 * rev.st / 0.45; load = 0.1; }   // motor de partida girando
  else {
    const th = Math.pow(rev.thr, 1.15), fl = Math.max(0, 1 - (rev.st - 0.45) / 0.7);   // pega e dá aquela subida antes de assentar na lenta
    let T = Math.max(idle + th * (hi + 700 - idle), idle * (1 + 0.8 * fl));
    if (rev.rpm >= hi && rev.cut <= 0) rev.cut = 0.07;   // corte de giro
    if (rev.cut > 0) T = idle;
    const up = (2500 + 10000 * th + 4000 * fl) * k, dn = 1400 + 0.5 * rev.rpm;
    rev.rpm += clamp((T - rev.rpm) * 10 * dt, -dn * dt, up * dt);
    load = rev.cut > 0 ? 0 : clamp(Math.max(th, 0.5 * fl) * (0.3 + 0.7 * clamp((T - rev.rpm) / 1500, 0, 1)), 0, 1);
  }
  if (rev.thr > 0.6) rev.lift = 0.8; else rev.lift = (rev.lift || 0) - dt;   // tirou o pé em giro alto: estalos no escape
  if (rev.lift > 0 && rev.thr < 0.25 && rev.rpm > 0.45 * hi && rev.st > (rev.popT || 0)) { rev.popT = rev.st + 0.08 + Math.random() * 0.14; Snd.garagePop(0.35 + 0.5 * Math.random() * rev.lift); }
  Snd.garageRev(rev.rpm, load); revUi(d);
}
function revUi(d) {
  const hi = (d.spec && d.spec.rpmHi) || 7000, top = Math.ceil((hi + 500) / 1000) * 1000;
  $('gTach').style.setProperty('--p', (rev.rpm / top).toFixed(3)); $('gTach').style.setProperty('--r', (hi / top).toFixed(3));
  $('gRpm').textContent = rev.on ? `${(Math.round(rev.rpm / 50) * 50).toLocaleString('pt-BR')} rpm` : '';
  $('gPedal').style.setProperty('--p', rev.thr.toFixed(3));
}
$('gIgn').onclick = () => revSet(!rev.on);
(() => {   // pedal: aperta e arrasta para baixo para afundar
  const p = $('gPedal'); let id = null;
  const at = e => { const r = p.getBoundingClientRect(); rev.ped = clamp(0.15 + 0.85 * (e.clientY - r.top) / r.height, 0.15, 1); };
  p.addEventListener('pointerdown', e => { e.preventDefault(); if (!rev.on) revSet(true); id = e.pointerId; try { p.setPointerCapture(id); } catch (_) {} at(e); p.classList.add('on'); });
  p.addEventListener('pointermove', e => { if (e.pointerId === id) at(e); });
  const up = e => { if (e.pointerId !== id) return; id = null; rev.ped = 0; p.classList.remove('on'); };
  p.addEventListener('pointerup', up); p.addEventListener('pointercancel', up);
})();
document.addEventListener('visibilitychange', () => { if (document.hidden && rev.on) revSet(false); });
$('gPick').onclick = () => { const d = CARS[ui.gi], changed = d.id !== opt.car; opt.car = d.id; store.set('car', d.id); if (changed) demoStart(); hello(); go('main'); };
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
    else if (T.hwy) { g.fillStyle = '#4a4946'; g.fillRect(0, 44, 220, 32); g.fillStyle = '#9a968c'; g.fillRect(0, 59, 220, 2); g.fillStyle = '#e8e4da'; for (const y of [50, 55, 65, 70]) for (let x = 0; x < 220; x += 16) g.fillRect(x, y, 7, 1); g.fillStyle = '#3f6b2a'; const rr = (z => () => (z = z * 16807 % 2147483647) / 2147483647)(3); for (let k = 0; k < 40; k++) { g.beginPath(); g.arc(rr() * 220, rr() < 0.5 ? 6 + rr() * 34 : 82 + rr() * 34, 2 + rr() * 3, 0, 7); g.fill(); } g.fillStyle = '#c9b35a'; g.fillRect(150, 86, 50, 22); g.fillStyle = '#e8e2d0'; for (let x = 20; x < 120; x += 18) g.fillRect(x, 28, 10, 8); }
    else if (T.city) drawCity(g, T, s, ox, oy, false);
    else { g.beginPath(); for (let i = 0; i <= T.N; i += 2) { const j = i % T.N; g[i ? 'lineTo' : 'moveTo'](T.X[j] * s + ox, T.Y[j] * s + oy); } g.closePath(); g.stroke(); }
    const len = T.hwy ? 'reta sem fim · 3 faixas por sentido' : T.city ? `mapa aberto · ${(T.bounds.maxX / 1000).toFixed(1).replace('.', ',')} × ${(T.bounds.maxY / 1000).toFixed(1).replace('.', ',')} km` : T.arena ? 'livre' : `${(T.L / 1000).toFixed(2).replace('.', ',')} km`;
    b.append(cv); b.insertAdjacentHTML('beforeend', `<b>${T.name}</b><small>${len}</small><span>${T.desc}</span>`);
    b.onclick = () => { if (guest()) { onStatus('Quem criou a sala escolhe a pista.', 'wait'); return; } opt.track = id; store.set('track', id); document.querySelectorAll('.track').forEach(x => x.classList.toggle('sel', x === b)); syncModes(); demoStart(); };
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
function setBox(m) {
  opt.box = m; store.set('box', m);
  if (state.cars) state.cars.forEach((c, i) => { if (!state.online || i === 0) c.manual = m === 'manual'; });
  document.body.classList.toggle('man', m === 'manual');
  document.querySelectorAll('[data-box]').forEach(b => b.classList.toggle('sel', b.dataset.box === m));
}
function cycleAid() {
  setAid(AID_ORDER[(AID_ORDER.indexOf(opt.aid) + 1) % AID_ORDER.length]);
  msg(`ASSISTÊNCIA: ${AIDS[opt.aid].name.toUpperCase()}`, 1.2);
}
const guest = () => opt.mode === 'online' && Net.live && !Net.host;
function syncModes() {
  const city = opt.track === 'cidade' || opt.track === 'estrada', arena = opt.track === 'patio' || city;
  document.querySelectorAll('[data-mode]').forEach(b => {
    const m = b.dataset.mode; b.disabled = (arena && m === 'tempo') || (MOBILE && m === 'duelo');
    b.classList.toggle('sel', m === opt.mode);
    if (m === 'duelo') b.querySelector('small').textContent = arena ? 'quem fizer mais pontos em 2 min' : 'corrida de 3 voltas, mesma tela';
  });
  if ((arena && opt.mode === 'tempo') || (MOBILE && opt.mode === 'duelo')) { opt.mode = 'drift'; syncModes(); return; }
  if (arena && opt.omode === 'corrida') opt.omode = 'livre';
  const g = guest(), sel = (q, f) => document.querySelectorAll(q).forEach(b => { b.classList.toggle('sel', f(b)); });
  $('p2box').classList.toggle('hidden', opt.mode !== 'duelo');
  $('onBox').classList.toggle('hidden', opt.mode !== 'online');
  $('cityBox').classList.toggle('hidden', !city);
  $('wxBox').classList.toggle('hidden', opt.track === 'contribuicoes');
  sel('[data-hour]', b => b.dataset.hour === opt.hour); sel('[data-traffic]', b => (b.dataset.traffic === '1') === opt.traffic);
  sel('[data-weather]', b => b.dataset.weather === opt.weather); sel('[data-omode]', b => b.dataset.omode === opt.omode);
  document.querySelectorAll('[data-omode]').forEach(b => { b.disabled = g || (arena && b.dataset.omode === 'corrida'); });
  ['[data-hour]', '[data-traffic]', '[data-weather]'].forEach(q => document.querySelectorAll(q).forEach(b => { b.disabled = g; }));
  $('onLeave').classList.toggle('hidden', !Net.peer); $('onCreate').classList.toggle('hidden', !!Net.peer); $('onJoin').classList.toggle('hidden', !!Net.peer); $('onCode').classList.toggle('hidden', !!Net.peer && Net.host && !Net.code);
  $('onCode').disabled = !!Net.peer;
  if (Net.host && Net.code) $('onCode').value = Net.code;
  $('play').textContent = opt.mode !== 'online' ? 'ACELERAR' : !Net.live ? (Net.host && Net.code ? 'ESPERANDO O OUTRO JOGADOR' : 'CRIE OU ENTRE NUMA SALA') : g ? 'ESPERANDO A LARGADA' : 'ACELERAR (OS DOIS)';
  if (Net.live && Net.host) Net.send({ t: 'cfg', cfg: curCfg() });
  document.querySelectorAll('[data-car2]').forEach(b => b.classList.toggle('sel', b.dataset.car2 === opt.car2));
  document.querySelectorAll('[data-phys]').forEach(b => b.classList.toggle('sel', b.dataset.phys === opt.phys));
  document.querySelectorAll('[data-aid]').forEach(b => b.classList.toggle('sel', b.dataset.aid === opt.aid));
  document.querySelectorAll('[data-tt]').forEach(b => b.classList.toggle('sel', b.dataset.tt === opt.tt));
  document.querySelectorAll('[data-wear]').forEach(b => b.classList.toggle('sel', (b.dataset.wear === '1') === opt.wear));
  document.querySelectorAll('[data-box]').forEach(b => b.classList.toggle('sel', b.dataset.box === opt.box)); document.body.classList.toggle('man', opt.box === 'manual');
  $('playCar').textContent = carById(opt.car).name;
}
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { opt.mode = b.dataset.mode; store.set('mode', opt.mode); syncModes(); });
// cidade, clima e online
const pick = (attr, key, val, rebuild) => document.querySelectorAll(`[data-${attr}]`).forEach(b => b.onclick = () => {
  if (guest()) return; const v = val(b.dataset[attr]); if (opt[key] === v) return;
  opt[key] = v; store.set(key, v); syncModes(); if (rebuild) demoStart();
});
pick('hour', 'hour', v => v, true); pick('traffic', 'traffic', v => v === '1', true); pick('weather', 'weather', v => v, true); pick('omode', 'omode', v => v, false);
function onStatus(t, k = '') { const el = $('onStatus'); el.textContent = t || 'Crie uma sala e passe o código, ou digite o código de quem criou.'; el.className = 'onStatus ' + k; }
const hello = () => Net.send({ t: 'hello', car: opt.car, paint: Math.max(0, paintIdx(carById(opt.car))), col: paintOf(carById(opt.car)), ver: VER });
$('onCreate').onclick = () => { Net.create(); syncModes(); };
$('onJoin').onclick = () => { Net.join($('onCode').value); syncModes(); };
$('onLeave').onclick = () => { Net.leave(); state.peer = null; state.netCfg = null; syncModes(); };
$('onCode').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); });
Net.on.status = (t, k) => { onStatus(t, k); if (ui.scr === 'play') syncModes(); };
Net.on.open = () => { hello(); syncModes(); };
Net.on.close = () => { state.peer = null; if (state.online && state.rem) hideRemote(state.phase === 'race' || state.phase === 'count' ? 'CONEXÃO PERDIDA' : ''); syncModes(); };
// o servidor do online é público: qualquer um pode mandar mensagem na sala, então só aceita números de verdade e dentro do razoável
const fin = v => typeof v === 'number' && Number.isFinite(v);
const num = (v, lo, hi, d = 0) => fin(v) ? Math.min(hi, Math.max(lo, v)) : d;
const nums = (a, n) => Array.isArray(a) && (n == null || a.length === n) && a.every(fin);
const S_NUM = { r: 50, d: 2, rpm: 20000, g: 12, th: 1, sp: 1, sr: 10, sf: 10, pop: 10, su: 2, ax: 200, ay: 200, sc: 1e9, lap: 999, fin: 1e6, hb: 1, lk: 3, n: 1, ds: 9, bl: 1, of: 1, dn: 1 };
function okS(m) {   // pacote do carro do outro (20x por segundo)
  if (!fin(m.ts) || ![m.x, m.y, m.h, m.vx, m.vy].every(fin) || Math.abs(m.x) > 1e5 || Math.abs(m.y) > 1e5 || Math.hypot(m.vx, m.vy) > 400) return false;
  for (const k in S_NUM) m[k] = num(m[k], -S_NUM[k], S_NUM[k]);
  if (!nums(m.tt, 4)) m.tt = [20, 20, 20, 20];
  if (m.z != null && ![m.z, m.pp, m.pr].every(fin)) delete m.z;
  if (m.tq != null && !(nums(m.tq, 4) && fin(m.tz))) delete m.tq;
  if (m.tr != null && !(Array.isArray(m.tr) ? m.tr.every(q => nums(q)) : m.tr && fin(m.tr.c) && nums(m.tr.t) && (m.tr.n === 7 || m.tr.n === 8))) delete m.tr;
  return true;
}
const OK_CFG = { omode: ['corrida', 'drift', 'livre'], hour: ['dia', 'tarde', 'noite'], weather: ['limpo', 'nublado', 'chuva', 'neblina'] };
const okCfg = c => !!c && typeof c === 'object' && Object.keys(OK_CFG).every(k => OK_CFG[k].includes(c[k])) && typeof c.traffic === 'boolean';
Net.on.message = m => {
  if (!m || typeof m !== 'object') return;
  if ((m.t === 'cfg' || m.t === 'start') && !okCfg(m.cfg)) return;
  if (m.t === 's' && !okS(m)) return;
  if (m.t === 'res') { m.total = num(m.total, -1e9, 1e9); m.fin = num(m.fin, 0, 1e6); }
  if (m.t === 'hello') {
    const first = !state.peer; state.peer = { car: carDef(m.car).id, paint: Math.max(0, m.paint | 0), col: m.col && okCol(m.col.c) != null ? { c: okCol(m.col.c), f: FINISH[m.col.f] ? m.col.f : null } : null };
    if (m.ver !== VER) onStatus(`Versões diferentes (você ${VER}, o outro ${m.ver}). Atualizem a página (Ctrl+F5).`, 'err');
    else if (first) onStatus(Net.host ? `${carDef(m.car).name} entrou na sala ${Net.code}. É só acelerar!` : `Na sala ${Net.code}. Esperando a largada…`, 'ok');
    if (first) hello();
    if (Net.host) Net.send({ t: 'cfg', cfg: curCfg() });
  } else if (m.t === 'cfg' && !Net.host) applyCfg(m.cfg);
  else if (m.t === 'start' && !Net.host) { applyCfg(m.cfg); if (state.phase === 'menu') go('play'); start(true); }
  else if (m.t === 's') netRecv(m);
  else if (m.t === 'res' && state.online && state.rem) { const r = state.cars[1]; state.scores[1].total = m.total; r.done = !!m.done; r.finish = m.fin; if (state.phase === 'results') results(false); }
  else if (m.t === 'menu' && state.online && state.rem) hideRemote('O RIVAL VOLTOU AO MENU');
};
// convidado: segue a configuração de quem criou a sala
function applyCfg(cfg) {
  if (!cfg || !TRACKS.some(t => t.id === cfg.track)) return;
  const old = JSON.stringify(state.netCfg); state.netCfg = cfg;
  if (old === JSON.stringify(cfg)) return;
  Object.assign(opt, { track: cfg.track, omode: cfg.omode, hour: cfg.hour, weather: cfg.weather, traffic: cfg.traffic });
  document.querySelectorAll('.track').forEach(x => x.classList.toggle('sel', x.dataset.id === cfg.track));
  syncModes(); if (state.phase === 'menu') demoStart();
}
function hideRemote(text) {
  const r = state.cars[1]; if (!r || !r.remote || state.rem.gone) return;
  state.rem.gone = true; r.x = r.y = -1e5; r.vx = r.vy = r.r = 0; r.thr = 0; r.rpm = 900;
  if (text) msg(text, 2.5);
}
// rede: manda o próprio carro 20x por segundo (quem criou a sala manda também o trânsito, 5x por segundo)
const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
function netSend(dt) {
  const g = state.rem; g.sendT += dt; if (g.sendT < 0.05) return; g.sendT = 0; g.n++;
  const c = state.cars[0], sc = state.scores[0];
  const m = { t: 's', ts: Math.round(performance.now()), x: r2(c.x), y: r2(c.y), h: r3(c.h), vx: r2(c.vx), vy: r2(c.vy), r: r3(c.r), d: r3(c.delta), rpm: Math.round(c.rpm), g: c.gear,
    th: r2(c.thr), sp: r2(c.spin), sr: r3(c.slipR), sf: r3(c.slipF), hb: c.input.hb ? 1 : 0, lk: (c.lockF ? 1 : 0) | (c.lockR ? 2 : 0), tt: c.tires.map(w => Math.round(w.ts)),
    pop: r2(c.pop), n: c.neutral ? 1 : 0, ds: c.downshift || 0, bl: c.blipT > 0 ? 1 : 0, of: c.offroad ? 1 : 0, su: r2(c.surface), ax: r2(c.ax || 0), ay: r2(c.ay || 0),
    sc: Math.round(sc.total + (sc.combo || 0)), lap: c.lap, dn: c.done ? 1 : 0, fin: c.finish || 0 };
  if (c.ground) { m.z = r2(c.z); m.pp = r3(c.pit); m.pr = r3(c.rol); }
  if (c.tb) { m.tq = c.tb.q.map(r3); m.tz = r2(c.tb.cz); }   // capotando: orientação inteira
  if (Net.host && state.T.city && g.n % 4 === 0) m.tr = state.T.traffic ? state.T.traffic.pack(state.cars) : (state.T.hcars || []).map(a => [Math.round(a.d * 10) / 10, r2(a.v), a.stun > 0 ? Math.round(a.stun * 10) / 10 : 0, a.lane.k, Math.round(a.r * 10) / 10]);
  Net.send(m);
}
function netRecv(m) {
  if (!state.online || !state.rem || state.rem.gone) return;
  const B = state.rem.buf; if (B.length && m.ts <= B[B.length - 1].ts) return;   // pacote atrasado (o caminho direto não garante ordem)
  const o = performance.now() - m.ts; Net.off = Net.off == null ? o : Math.min(o, Net.off + 0.4);
  Net.jit += ((o - Net.off) - Net.jit) * 0.05;   // variação do atraso: o carro do outro é mostrado um pouco mais atrás se a rede oscila
  m.lt = m.ts + Net.off; B.push(m); if (B.length > 40) B.shift();
  const r = state.cars[1]; state.scores[1].total = m.sc; r.lap = m.lap; r.done = !!m.dn; r.finish = m.fin;
  if (m.tr && !Net.host && state.T.traffic) state.T.traffic.apply(m.tr, Net.rtt / 2000);   // trânsito e semáforos iguais nos dois aparelhos
  else if (m.tr && !Net.host && state.T.hcars) {   // estrada: posição, faixa e troca de faixa vêm do anfitrião
    const T = state.T, lat = Net.rtt / 2000; T.client = true;
    T.hcars.forEach((a, i) => {
      const q = m.tr[i]; if (!q) return; const tgt = q[0] + q[1] * lat, e = tgt - a.d;
      a.d = Math.abs(e) > 30 ? tgt : a.d + e * 0.5; a.x = a.d * a.dir; a.v = q[1]; a.stun = q[2];
      if (q[3] != null && a.lane.k !== q[3]) { const L2 = T.laneOf(a.dir, q[3]); if (L2) { const o = a.lane; o.cars.splice(o.cars.indexOf(a), 1); L2.cars.push(a); a.r += (o.y - L2.y) * a.dir; a.lane = L2; a.lc = null; } }
      if (q[4] != null && Math.abs(q[4] - a.r) > 0.6) a.r += (q[4] - a.r) * 0.3;
    });
  }

}
// carro do outro: interpolado 100 ms atrás (ou projetado pela velocidade, se o pacote atrasar)
const wrapA = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
function netRemote(dt) {
  const g = state.rem, c = state.cars[1], B = g.buf; if (g.gone || !B.length) return;
  const rt = performance.now() - Net.delay;
  while (B.length > 2 && B[1].lt <= rt) B.shift();
  let a = B[0], b = B[1], k = 0, e = 0;
  if (b && rt <= b.lt) k = clamp((rt - a.lt) / Math.max(1, b.lt - a.lt), 0, 1);
  else { a = b || a; b = a; e = clamp((rt - a.lt) / 1000, 0, 0.25); }
  const L = (p, q) => p + (q - p) * k;
  c.x = L(a.x, b.x) + L(a.vx, b.vx) * e; c.y = L(a.y, b.y) + L(a.vy, b.vy) * e; c.h = a.h + wrapA(b.h - a.h) * k + a.r * e;
  c.vx = L(a.vx, b.vx); c.vy = L(a.vy, b.vy); c.r = L(a.r, b.r); c.delta = L(a.d, b.d); c.rpm = L(a.rpm, b.rpm); c.gear = b.g;
  c.thr = L(a.th, b.th); c.spin = L(a.sp, b.sp); if (c.awd) c.spinF = c.spinR = c.spin; c.slipR = L(a.sr, b.sr); c.slipF = L(a.sf, b.sf); c.ax = L(a.ax, b.ax); c.ay = L(a.ay, b.ay);
  c.input.hb = b.hb; c.input.gas = b.th; c.lockF = !!(b.lk & 1); c.lockR = !!(b.lk & 2); c.neutral = !!b.n; c.offroad = b.of; c.surface = b.su;
  c.tires.forEach((w, q) => { w.ts = b.tt[q]; });
  if (b.pop > c.pop) c.pop = b.pop; else c.pop = Math.max(0, c.pop - dt);
  c.downshift = b.ds; c.blipT = b.bl ? 0.1 : 0;
  if (b.z != null) { c.z = L(a.z ?? b.z, b.z); c.pit = L(a.pp ?? b.pp, b.pp); c.rol = L(a.pr ?? b.pr, b.pr); }
  c.tq = b.tq || null; if (b.tq) c.tcz = b.tz;
  const co = Math.cos(c.h), si = Math.sin(c.h), fx = c.vx * co + c.vy * si, fy = -c.vx * si + c.vy * co;
  c.beta = Math.hypot(c.vx, c.vy) > 2 ? Math.atan2(fy, Math.abs(fx)) : 0;
  c.wheelRoll += fx / c.s.wheelR * dt; c.wheelSpin += (fx + c.spin * 25) / c.s.wheelR * dt;
  c.wallDist = state.T.city ? 6 : 99;
}
document.querySelectorAll('[data-phys]').forEach(b => b.onclick = () => { opt.phys = b.dataset.phys; store.set('phys', opt.phys); opt.aid = aidOf(opt.phys); syncModes(); demoStart(); });
document.querySelectorAll('[data-aid]').forEach(b => b.onclick = () => setAid(b.dataset.aid));
document.querySelectorAll('[data-tt]').forEach(b => b.onclick = () => { opt.tt = b.dataset.tt; store.set('tt', opt.tt); syncModes(); });
document.querySelectorAll('[data-wear]').forEach(b => b.onclick = () => { opt.wear = b.dataset.wear === '1'; store.set('wear', opt.wear); syncModes(); });
document.querySelectorAll('[data-box]').forEach(b => b.onclick = () => setBox(b.dataset.box));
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
// ---------------------------------------------------------------- modo admin (escondido: 5 toques na versão)
function fleetSync() {   // carros do trânsito na garagem (com o modo admin e a opção ligados)
  const F = world && world.fleetDefs || [], want = admin.on && admin.fleet;
  for (const d of F) { const i = CARS.indexOf(d); if (want && !d.hide && i < 0) CARS.push(d); else if ((!want || d.hide) && i >= 0) CARS.splice(i, 1); }
  if (F.length && !CARS.some(c => c.id === opt.car)) { opt.car = CARS[0].id; store.set('car', opt.car); }
}
const adminSave = () => store.set('admin', admin);
function adminSync() {
  $('tabAdmin').classList.toggle('hidden', !admin.on);
  $('admFleet').textContent = admin.fleet ? 'Liberados' : 'Escondidos'; $('admFleet').classList.toggle('sel', admin.fleet);
  $('admAi').value = admin.ai == null ? 40 : admin.ai; $('admAiOut').textContent = admin.ai == null ? 'auto' : admin.ai;
  document.querySelectorAll('[data-dens]').forEach(b => b.classList.toggle('sel', String(admin.dens || '') === b.dataset.dens));
  $('admDbg').classList.toggle('sel', admin.dbg);
  fleetSync();
}
function adminToggle(on) {
  admin.on = on; adminSave(); adminSync();
  if (!on && ui.tab === 'admin') setTab('audio');
  if (state.T && state.T.traffic) setupTraffic(state.T, state.phase === 'menu');
  const v = document.querySelector('#scrMain .ver'); if (v) { v.textContent = on ? `v${VER} · admin` : `v${VER}`; }
}
{ let n = 0, t0 = 0; document.querySelectorAll('.ver').forEach(v => v.addEventListener('click', () => { const t = performance.now(); if (t - t0 > 3000) n = 0; t0 = t; if (++n >= 5) { n = 0; adminToggle(!admin.on); } })); }
$('admFleet').onclick = () => { admin.fleet = !admin.fleet; adminSave(); adminSync(); };
$('admAi').oninput = () => { const v = +$('admAi').value; admin.ai = v >= 40 ? null : v; adminSave(); $('admAiOut').textContent = admin.ai == null ? 'auto' : admin.ai; if (state.T && state.T.traffic) setupTraffic(state.T, state.phase === 'menu'); };
document.querySelectorAll('[data-dens]').forEach(b => b.onclick = () => { admin.dens = b.dataset.dens ? +b.dataset.dens : null; adminSave(); adminSync(); });
$('admDbg').onclick = () => { admin.dbg = !admin.dbg; adminSave(); adminSync(); };
$('admOff').onclick = () => adminToggle(false);
function syncOptions() {
  setTab(ui.tab); $('perfInfo').textContent = perfText();
  $('musicInfo').textContent = Snd.missing.menu ? 'A trilha sonora original chega numa próxima versão.' : 'Trilha original do PILOTAR: uma faixa para o menu, uma para o drift e outra para o contra o relógio.';
}
document.querySelectorAll('[data-assist]').forEach(b => { b.classList.toggle('sel', b.dataset.assist === opt.assist); b.onclick = () => { opt.assist = b.dataset.assist; store.set('assist', opt.assist); document.querySelectorAll('[data-assist]').forEach(x => x.classList.toggle('sel', x === b)); }; });
document.querySelectorAll('[data-quality]').forEach(b => { b.classList.toggle('sel', b.dataset.quality === opt.quality); b.onclick = () => { if (b.dataset.quality === opt.quality) return; store.set('quality', b.dataset.quality); location.reload(); }; });
// contador de quadros na tela (para medir no celular: quadros por segundo e milissegundos por quadro)
function showFps(on) { perf.show = on; store.set('showFps', on); $('fps').classList.toggle('hidden', !on); $('perfFps').classList.toggle('sel', on); }
$('perfFps').onclick = () => showFps(!perf.show); showFps(store.get('showFps', false));
$('perfReset').onclick = () => { store.set(lvlKey(), { l: 0, stop: false }); Object.assign(perf, { last: null, flat: 0, stop: false, warm: 2 }); world.setLevel(0); liteCss(); $('perfInfo').textContent = perfText(); };
document.querySelectorAll('[data-cam]').forEach(b => { b.classList.toggle('sel', b.dataset.cam === opt.cam); b.onclick = () => { opt.cam = b.dataset.cam; store.set('cam', opt.cam); setZoom(); document.querySelectorAll('[data-cam]').forEach(x => x.classList.toggle('sel', x === b)); }; });
const setZoom = () => { if (world) world.zoom = (MOBILE ? 0.72 : 1) * ({ perto: 0.8, normal: 1, longe: 1.22 }[opt.cam] || 1); };
$('optSound').onclick = toggleSound; $('optSound').textContent = opt.sound ? 'Som ligado' : 'Som desligado';
$('credits').innerHTML = [
  ...CARS.filter(c => c.id !== 'unoesc').map(c => ['Modelo 3D · ' + (c.id === 'uno' ? 'Uno (e o Uno com escada)' : c.short), c.credit]),
  ['Carros do trânsito', FLEET_CREDIT],
  ['Som do motor e dos pneus', 'Sintetizados em tempo real por modelo físico (pulsos de cada cilindro, escape, admissão e turbo), sem gravações.'],
  ['Trilha sonora', 'Composta para o PILOTAR por @RaphaLima38 com a Suno.'],
  ['Circuito Contribuições', 'Desenhado a partir das contribuições de @RaphaLima38 no GitHub.'],
  ['Tecnologia', 'three.js (licença MIT) · fontes Inter e JetBrains Mono (SIL Open Font License).'],
  ['Jogo', 'PILOTAR, de @RaphaLima38. Versão 5.2.'],
].map(([t, d]) => `<li><b>${t}</b>${d}</li>`).join('');
$('flip').onclick = flipNow; $('play').onclick = () => start(); $('resume').onclick = () => togglePause(); $('restart').onclick = () => start(); $('tomenu').onclick = toMenu; $('again').onclick = () => start(); $('resMenu').onclick = toMenu;
addEventListener('resize', () => world && world.resize());
addEventListener('visibilitychange', () => { if (document.hidden && state.phase === 'race') togglePause(true); });
addEventListener('pagehide', () => Net.leave(true));
addEventListener('pointerdown', () => document.body.classList.remove('kb'));

// ---------------------------------------------------------------- início
(async () => {
  try {
    world = new World($('game'), opt.quality); setZoom();
    world.onDebris = (b, v, x, y) => { const p = state.cars[0], k = p ? Math.max(0, 1 - Math.hypot(p.x - x, p.y - y) / 50) : 1; if (k > 0) Snd.hit(Math.min(10, v * Math.min(1, b.m / 150)) * k, SMASH[b.kind] ? SMASH[b.kind][1] : 'wall'); };   // destroço batendo no chão
    world.onBoom = (c, M) => {   // estrondo: do jogador na hora; do Uno com escada do trânsito, chega com o atraso do som (343 m/s)
      const i = state.cars.indexOf(c), p = state.cars[0];
      if (i >= 0) { Snd.boom(1, state.two ? (i ? 0.5 : -0.5) : 0); buzz(400); if (i === 0 || !state.two) msg('BARREIRA DO SOM!', 1.6, true); return; }
      if (!p) return; const d = Math.hypot(c.x - p.x, c.y - p.y);
      Snd.boom(Math.max(0.25, Math.min(1, 1.3 - d / 700)), Math.max(-1, Math.min(1, (c.x - p.x) / 150)), Math.min(2.5, d / 343));
      setTimeout(() => { buzz(200); msg('O Uno com escada quebrou a barreira do som!', 2); }, Math.min(2500, d / 0.343));
    };
    const lv = store.get(lvlKey(), { l: 0, stop: false });
    world.setLevel(world.soft ? Math.max(lv.l, LADDER.length - 1) : lv.l); perf.stop = !!lv.stop; liteCss();
    if (world.soft) {   // sem aceleração: avisa e, uma vez, recarrega já na qualidade baixa (sem antisserrilhado)
      $('gpuWarn').classList.remove('hidden');
      if (opt.quality !== 'minimo' && opt.quality !== 'baixo' && !store.get('softTried', false)) { store.set('softTried', true); store.set('quality', 'minimo'); location.reload(); return; }
    }
  } catch (e) { $('loading').innerHTML = '<b>Seu navegador não conseguiu iniciar o WebGL.</b><br>Tente atualizar o navegador ou ativar a aceleração de hardware.'; return; }
  let d;
  try { [d] = await Promise.all([loadData(), world.loadCars(CARS, p => { $('loadBar').style.width = `${Math.round(p * 100)}%`; })]); }
  catch (e) {   // algum arquivo não baixou (internet caiu ou oscilou): avisa em vez de deixar a barra parada
    console.error('PILOTAR: falha ao carregar', e);
    $('loading').innerHTML = '<b>Não deu para baixar os carros.</b><br>Confira a internet e tente de novo.<br><button id="loadRetry" style="margin-top:12px;padding:10px 18px;border-radius:10px;border:1px solid var(--amber);background:transparent;color:var(--amber);font-weight:700">Tentar de novo</button>';
    $('loadRetry').onclick = () => location.reload();
    return;
  }
  data = d;
  $('dataInfo').textContent = data.demo ? 'Circuito Contribuições com dados de exemplo.' : `Circuito Contribuições com ${data.total ?? ''} contribuições reais de @RaphaLima38.`;
  adminSync(); buildTracks(); demoStart(); world.initShowroom();
  $('loading').classList.add('hidden'); $('menu').classList.remove('hidden'); go('title');
  window.__pilotar = { state, world, opt, ui, go, Car, CARS, Snd, Net, version: VER };
  console.info('PILOTAR v5.2');
  requestAnimationFrame(frame);
})();

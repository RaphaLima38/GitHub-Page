// Som do jogo: motor por síntese física (AudioWorklet), pneus, vento, rolagem, cascalho,
// batidas e ambiente (eco do túnel/cidade). Tudo gerado em tempo real, sem arquivos de áudio.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const REVERB = { tunel: [2.6, 0.32], noite: [1.2, 0.14], tarde: [0.6, 0.06], dia: [0.5, 0.05], cdia: [0.9, 0.08], ctarde: [0.9, 0.08], cnoite: [1.3, 0.13] };
// trilha: arquivos opcionais em assets/music (se faltar algum, o jogo segue sem aquela faixa)
const MUSIC = { menu: 'assets/music/garagem.mp3', drift: 'assets/music/drift.mp3', volta: 'assets/music/volta.mp3' };
const MUSIC_ALT = { volta: 'drift', drift: 'volta' };
const XF = 4;   // segundos de crossfade (troca de faixa e volta ao início sem emenda)

export const Snd = {
  ctx: null, ready: false, muted: false, chans: [], t: 0,
  vol: { master: 1, music: 0.7, engine: 1, fx: 1 }, carDefs: [], missing: {}, decks: [], musicKey: null,
  async init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    let ctx; try { ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); } catch (e) { return; }
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.9 * this.vol.master;
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = this.musicLevel(); this.musicBus.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.dry = ctx.createGain(); this.dry.connect(this.master);
    this.verb = ctx.createConvolver(); this.wet = ctx.createGain(); this.wet.gain.value = 0.05;
    this.verb.connect(this.wet); this.wet.connect(this.master);
    this.bus = ctx.createGain(); this.bus.connect(this.dry); this.bus.connect(this.verb);
    // ruído branco compartilhado
    const len = ctx.sampleRate * 3, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    this.setTheme(this.theme || 'dia');
    try { await ctx.audioWorklet.addModule(new URL('./engine-worklet.js?v=5.3', import.meta.url)); this.worklet = true; } catch (e) { this.worklet = false; }
    for (let k = 0; k < 2; k++) this.chans.push(this.makeChannel(k));
    // ambiente: chuva (chiado largo) e o burburinho do trânsito da cidade ao longe
    const nr = this.noiseSrc(), rb = this.filter('bandpass', 2600, 0.35), rl = this.filter('lowpass', 7000, 0.5);
    this.rainG = ctx.createGain(); this.rainG.gain.value = 0; nr.connect(rb); rb.connect(rl); rl.connect(this.rainG); this.rainG.connect(this.dry);
    const nh = this.noiseSrc(), hl = this.filter('lowpass', 260, 0.6), hb = this.filter('peaking', 110, 1.2); hb.gain.value = 6;
    this.humG = ctx.createGain(); this.humG.gain.value = 0; nh.connect(hl); hl.connect(hb); hb.connect(this.humG); this.humG.connect(this.bus);
    this.ready = true;
    this.setCars(this.carDefs);
    if (this.musicKey) { const k = this.musicKey; this.musicKey = null; this.music(k); }
    document.addEventListener('visibilitychange', () => this.decks.forEach(d => { if (document.hidden) d.el.pause(); else d.el.play().catch(() => {}); }));
  },
  // ---------------------------------------------------------------- volumes
  musicLevel() { return this.muted ? 0 : 0.6 * this.vol.master * this.vol.music * (this.gar ? 0.3 : 1); },
  setVol(k, v) {
    this.vol[k] = v; if (!this.ctx) return; const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.9 * this.vol.master, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.musicLevel(), t, 0.05);
  },
  // ---------------------------------------------------------------- motor de cada carro
  setCars(defs) {
    this.carDefs = defs; if (!this.ready || !this.worklet) return;
    defs.forEach((d, k) => {
      const ch = this.chans[k]; if (!ch || ch.profile === d.sound) return;
      if (ch.engine) { ch.engine.disconnect(); ch.engine.port.postMessage({ stop: 1 }); }
      ch.engine = new AudioWorkletNode(this.ctx, ['c63', 'demon'].includes(d.sound) ? 'v8-cross' : 'boxer-six', { numberOfInputs: 0, outputChannelCount: [1], processorOptions: { seed: 3 + k * 11, profile: d.sound } });
      ch.engine.connect(ch.eg); ch.profile = d.sound; ch.whineK = d.whine; this.feedSom(ch.engine, d.sound);
    });
  },
  // som próprio gerado por modelo de ciclo (812): parâmetros medidos, baixados uma vez e mandados ao motor
  somData(sound) {
    const url = { f812: '../assets/f812-som.json?v=5.3' }[sound]; if (!url) return null;
    const P = this.somP || (this.somP = {});
    return P[sound] || (P[sound] = fetch(new URL(url, import.meta.url)).then(r => r.json()).then(J => ({ bands: J.bands, q: J.q, seg: J.seg,
      bins: J.bins.map(b => { const s = atob(b.w), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
        const v = new Int16Array(u.buffer), w = new Float32Array(v.length); for (let i = 0; i < v.length; i++) w[i] = v[i] / 32767 * b.ws;
        return { r: b.r, c: b.c, sig: b.sig, P: b.P, w }; }) })).catch(() => null));
  },
  feedSom(node, sound) { const p = this.somData(sound); if (p) p.then(o => { if (o) node.port.postMessage({ ocm: o }); }); },
  // ---------------------------------------------------------------- ronco na garagem (motor solto, sem carga do câmbio)
  garage(def) {
    if (!this.ready || !this.worklet) return false;
    const t = this.ctx.currentTime;
    if (this.gar) {
      const g = this.gar; g.n.parameters.get('rpm').setTargetAtTime(0, t, 0.12); g.g.gain.setTargetAtTime(0, t, 0.12);
      setTimeout(() => { g.n.port.postMessage({ stop: 1 }); g.n.disconnect(); g.g.disconnect(); }, 900); this.gar = null;
    }
    if (def) {
      const n = new AudioWorkletNode(this.ctx, ['c63', 'demon'].includes(def.sound) ? 'v8-cross' : 'boxer-six', { numberOfInputs: 0, outputChannelCount: [1], processorOptions: { seed: 5, profile: def.sound } });
      const g = this.ctx.createGain(); g.gain.value = 0.9 * this.vol.engine; n.parameters.get('rpm').value = 0; n.parameters.get('load').value = 0;
      n.connect(g); g.connect(this.bus); this.gar = { n, g }; this.feedSom(n, def.sound);
    }
    this.musicBus.gain.setTargetAtTime(this.musicLevel(), t, 0.4);
    return true;
  },
  garagePop(a) { if (this.gar) this.gar.n.port.postMessage({ pop: a }); },
  garageRev(rpm, load) {
    if (!this.gar) return; const p = this.gar.n.parameters, t = this.ctx.currentTime;
    p.get('rpm').setTargetAtTime(rpm, t, 0.012); p.get('load').setTargetAtTime(load, t, 0.02);
  },
  // ---------------------------------------------------------------- música (crossfade entre faixas e no loop)
  music(key) {
    if (key && this.missing[key] && MUSIC_ALT[key] && !this.missing[MUSIC_ALT[key]]) key = MUSIC_ALT[key];
    if (!this.ready) { this.musicKey = key; return; }
    if (key === this.musicKey) return;
    this.musicKey = key;
    this.decks.forEach(d => this.fadeDeck(d, 1.2));
    if (key && !this.missing[key]) this.deck(key, 1.5);
  },
  deck(key, fadeIn) {
    const ctx = this.ctx, el = new Audio(MUSIC[key]), g = ctx.createGain(), d = { el, g, key, next: false };
    el.preload = 'auto'; g.gain.value = 0;
    try { ctx.createMediaElementSource(el).connect(g); } catch (e) { return; }
    g.connect(this.musicBus); this.decks.push(d);
    el.addEventListener('error', () => { this.missing[key] = true; this.kill(d); if (this.musicKey === key && MUSIC_ALT[key] && !this.missing[MUSIC_ALT[key]]) { this.musicKey = null; this.music(MUSIC_ALT[key]); } });
    el.addEventListener('timeupdate', () => {   // perto do fim: começa de novo por cima e cruza
      if (!d.next && el.duration && el.currentTime > el.duration - XF && this.musicKey === key) { d.next = true; this.deck(key, XF * 0.6); this.fadeDeck(d, XF); }
    });
    el.addEventListener('ended', () => this.kill(d));
    el.play().then(() => g.gain.setTargetAtTime(1, ctx.currentTime, fadeIn / 3)).catch(() => {});
  },
  fadeDeck(d, dur) { if (d.fading) return; d.fading = true; d.g.gain.setTargetAtTime(0, this.ctx.currentTime, dur / 4); setTimeout(() => this.kill(d), dur * 1000 + 300); },
  kill(d) { d.el.pause(); d.el.removeAttribute('src'); try { d.g.disconnect(); } catch (e) {} this.decks = this.decks.filter(x => x !== d); },
  noiseSrc() { const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; s.loopStart = Math.random(); s.start(0, Math.random() * 2); return s; },
  filter(type, f, q) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; },
  makeChannel(k) {
    const ctx = this.ctx, pan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    pan.connect(this.bus);
    const ch = { pan, gear: 1, popT: 0 };
    // motor
    ch.eg = ctx.createGain(); ch.eg.gain.value = 0; ch.eg.connect(pan);
    if (!this.worklet) {      // reserva para navegadores sem AudioWorklet (com worklet, o motor nasce em setCars)
      const lp = this.filter('lowpass', 1200, 3); ch.lp = lp; lp.connect(ch.eg);
      ch.osc = [ctx.createOscillator(), ctx.createOscillator()]; ch.osc[0].type = 'sawtooth'; ch.osc[1].type = 'square';
      ch.osc.forEach(o => { o.connect(lp); o.start(); });
    }
    // pneus: guincho por stick-slip (worklet), arrasto, rolagem, vento, cascalho
    ch.sqG = ctx.createGain(); ch.sqG.gain.value = 0; ch.sqG.connect(pan);
    if (this.worklet) {
      ch.tire = new AudioWorkletNode(ctx, 'tire-screech', { numberOfInputs: 0, outputChannelCount: [1], processorOptions: { seed: 5 + k * 7 } });
      ch.tire.connect(ch.sqG);
    } else {      // reserva: ruído filtrado com Q baixo
      const n1 = this.noiseSrc(); ch.sq = [this.filter('bandpass', 700, 4), this.filter('bandpass', 1200, 5)];
      ch.sq.forEach(f => { n1.connect(f); f.connect(ch.sqG); });
    }
    const n2 = this.noiseSrc();
    ch.scrub = this.filter('bandpass', 420, 0.9); ch.scrubG = ctx.createGain(); ch.scrubG.gain.value = 0; n2.connect(ch.scrub); ch.scrub.connect(ch.scrubG); ch.scrubG.connect(pan);
    ch.roll = this.filter('lowpass', 240, 0.7); ch.rollG = ctx.createGain(); ch.rollG.gain.value = 0; n2.connect(ch.roll); ch.roll.connect(ch.rollG); ch.rollG.connect(pan);
    const n3 = this.noiseSrc();
    ch.wind = this.filter('highpass', 700, 0.5); ch.windG = ctx.createGain(); ch.windG.gain.value = 0; n3.connect(ch.wind); ch.wind.connect(ch.windG); ch.windG.connect(pan);
    // assobio do vento nos degraus da escada (Uno com escada): tom de Strouhal, f ≈ 0,2·v/d com degrau de 3 cm
    ch.lad = this.filter('bandpass', 300, 18); ch.ladG = ctx.createGain(); ch.ladG.gain.value = 0; n3.connect(ch.lad); ch.lad.connect(ch.ladG); ch.ladG.connect(pan);
    // foguete da escada (rugido grave + chiado) e o tremor do ar em volta de Mach 1 (só em carro com jet)
    ch.jet = this.filter('lowpass', 600, 0.8); ch.jetH = this.filter('bandpass', 2400, 0.7); ch.jetG = ctx.createGain(); ch.jetG.gain.value = 0;
    n2.connect(ch.jet); n3.connect(ch.jetH); ch.jet.connect(ch.jetG); ch.jetH.connect(ch.jetG); ch.jetG.connect(pan);
    ch.buf = this.filter('lowpass', 90, 0.9); ch.bufG = ctx.createGain(); ch.bufG.gain.value = 0; n2.connect(ch.buf); ch.buf.connect(ch.bufG); ch.bufG.connect(pan);
    ch.grav = this.filter('bandpass', 2600, 0.6); ch.gravG = ctx.createGain(); ch.gravG.gain.value = 0; n3.connect(ch.grav); ch.grav.connect(ch.gravG); ch.gravG.connect(pan);
    // assobio das engrenagens de corrida (dentes retos)
    ch.whine = [ctx.createOscillator(), ctx.createOscillator()]; ch.whine[1].type = 'triangle';
    ch.whineG = ctx.createGain(); ch.whineG.gain.value = 0; const wl = this.filter('lowpass', 5000, 0.7);
    ch.whine.forEach(o => { o.connect(wl); o.start(); }); wl.connect(ch.whineG); ch.whineG.connect(pan);
    // eco do muro mais próximo (reflexão curta)
    ch.refl = ctx.createDelay(0.12); ch.reflFb = ctx.createGain(); ch.reflFb.gain.value = 0.22; ch.reflG = ctx.createGain(); ch.reflG.gain.value = 0;
    pan.connect(ch.refl); ch.refl.connect(ch.reflFb); ch.reflFb.connect(ch.refl); ch.refl.connect(ch.reflG); ch.reflG.connect(this.bus);
    // distância: volume e agudos caem com os metros (o ar abafa o som de longe)
    ch.att = ctx.createGain(); ch.dl = this.filter('lowpass', 20000, 0.5); pan.disconnect(); pan.connect(ch.dl); ch.dl.connect(ch.att); ch.att.connect(this.bus); ch.att.connect(ch.refl);
    ch.sqPeak = 0; ch.lastChirp = 0; ch.down = 0;
    return ch;
  },
  setTheme(theme) {
    this.theme = theme; if (!this.ctx) return;
    const [dur, wet] = REVERB[theme] || REVERB.dia, ctx = this.ctx, len = Math.round(ctx.sampleRate * dur), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < ctx.sampleRate * 0.012 ? 0.3 : 1); }
    this.verb.buffer = ir; this.wet.gain.setTargetAtTime(wet, ctx.currentTime, 0.1);
  },
  setMuted(m) { this.muted = m; if (this.master) this.setVol('master', this.vol.master); },
  update(cars, two, dt, view) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime, E = this.vol.engine, F = this.vol.fx; this.t += dt;
    this.rainG.gain.setTargetAtTime(view && view.rain ? 0.07 * F : 0, t, 0.6);
    this.humG.gain.setTargetAtTime(view && view.city ? 0.05 * F : 0, t, 0.8);
    this.chans.forEach((ch, k) => {
      const c = cars[k];
      if (!c) { ch.eg.gain.setTargetAtTime(0, t, 0.08); [ch.sqG, ch.scrubG, ch.rollG, ch.windG, ch.gravG, ch.whineG, ch.reflG, ch.ladG, ch.jetG, ch.bufG].forEach(g => g.gain.setTargetAtTime(0, t, 0.08)); return; }
      // posição: lado na tela (esquerda/direita), distância em metros e Doppler de quem passa perto
      let pn = two ? (k ? 0.5 : -0.5) : 0, att = 1, lpf = 20000, dop = 1;
      if (view && view.halfW) {
        const dx = c.x - view.x, dy = c.y - view.y, d = Math.hypot(dx, dy);
        if (two) { const ux = dx / view.halfW, uy = dy / view.halfW; pn = clamp(ux * 0.75, -0.85, 0.85); att = 1 / (1 + (ux * ux + uy * uy) * 0.35); }
        else {
          pn = clamp(dx / (view.halfW * 1.15), -0.9, 0.9);
          att = clamp((700 - d) / 200, 0, 1) / (1 + Math.max(0, d - 25) / 25);
          lpf = clamp(20000 * Math.exp(-Math.max(0, d - 20) / 110), 700, 20000);
          if (d > 2) { const vr = ((c.vx || 0) - (view.vx || 0)) * dx / d + ((c.vy || 0) - (view.vy || 0)) * dy / d; dop = clamp(343 / (343 + vr), 0.8, 1.25); }
        }
      }
      if (ch.pan.pan) ch.pan.pan.setTargetAtTime(pn, t, 0.06);
      ch.att.gain.setTargetAtTime(att, t, 0.08); ch.dl.frequency.setTargetAtTime(lpf, t, 0.1);
      const rain = view && view.rain;
      const spd = c.speed, load = clamp(c.thr * (c.gear === -1 ? 0.7 : 1) + c.spin * 0.15, 0, 1);
      // motor
      ch.eg.gain.setTargetAtTime((two ? 0.75 : 1) * E, t, 0.1);
      if (ch.engine) {
        ch.engine.parameters.get('rpm').setTargetAtTime(c.rpm * dop, t, 0.012);
        ch.engine.parameters.get('load').setTargetAtTime(load, t, 0.02);
        if (!!c.neutral !== !!ch.neutral) { ch.neutral = !!c.neutral; ch.engine.port.postMessage({ neutral: ch.neutral }); }   // V8: corte de ponto morto
        if (c.gear > ch.gear && c.gear > 1 && c.thr > 0.3) ch.engine.port.postMessage({ shift: 1 });
        if ((c.downshift || 0) > ch.down) { if (c.blipT > 0) ch.engine.port.postMessage({ blip: 1 }); }
        ch.down = c.downshift || 0;
        if (c.pop > 0 && this.t > ch.popT) { ch.popT = this.t + 0.09 + Math.random() * 0.12; ch.engine.port.postMessage({ pop: Math.min(1, c.pop * 2.2) }); }
      } else if (ch.osc) {
        const f = c.rpm * dop / 20; ch.osc[0].frequency.setTargetAtTime(f, t, 0.02); ch.osc[1].frequency.setTargetAtTime(f * 0.5, t, 0.02);
        ch.lp.frequency.setTargetAtTime(500 + load * 2500, t, 0.03); ch.eg.gain.setTargetAtTime(0.08 + load * 0.1, t, 0.05);
      }
      ch.gear = c.gear;
      // pneus
      const slipR = Math.max(0, Math.abs(c.slipR) - 0.1), slipF = Math.max(0, Math.abs(c.slipF) - 0.13);
      const hb = c.input.hb && spd > 3;
      const squeal = clamp(slipR * 1.5 + slipF * 1.1 + c.spin * 0.45 + (hb ? 0.35 : 0), 0, 1) * clamp(spd / 9, 0, 1) * (c.offroad ? 0.25 : 1) * (rain ? 0.6 : 1);
      const surf = this.theme === 'tarde' ? 0.78 : this.theme === 'tunel' ? 1.08 : 1;   // concreto do pátio chia mais grave
      const wob = Math.sin(this.t * 7.1 + k) * 0.5 + Math.sin(this.t * 13.7 + k * 2) * 0.3;
      if (ch.tire) {
        const P = ch.tire.parameters;
        P.get('slip').setTargetAtTime(squeal, t, 0.03); P.get('speed').setTargetAtTime(spd, t, 0.05);
        P.get('lock').setTargetAtTime(hb ? 1 : 0, t, 0.05); P.get('surface').setTargetAtTime(surf, t, 0.1);
      } else ch.sq.forEach((f, i) => f.frequency.setTargetAtTime([700, 1200][i] * surf * (1 + wob * 0.06), t, 0.05));
      // "chirp": o pneu volta a agarrar no fim do drift
      ch.sqPeak = Math.max(squeal, ch.sqPeak - dt * 0.9);
      if (ch.sqPeak > 0.45 && squeal < 0.12 && this.t - ch.lastChirp > 0.5 && spd > 6) { ch.lastChirp = this.t; ch.sqPeak = 0; this.chirp(ch, surf); }
      // câmbio: assobio proporcional à rotação, mais forte em carga
      const wf = c.rpm * dop / 60 * 23; ch.whine[0].frequency.setTargetAtTime(wf, t, 0.03); ch.whine[1].frequency.setTargetAtTime(wf * 2.02, t, 0.03);
      ch.whineG.gain.setTargetAtTime(c.gear > 0 ? clamp(spd / 45, 0, 1) * (0.006 + load * 0.016) * (ch.whineK ?? 1) * F : 0, t, 0.08);
      // eco do muro: quanto mais perto, mais forte e mais curto
      const wd = c.wallDist == null ? 99 : c.wallDist;
      ch.refl.delayTime.setTargetAtTime(clamp(2 * wd / 343, 0.004, 0.11), t, 0.05);
      ch.reflG.gain.setTargetAtTime(clamp(1 - wd / 9, 0, 1) * (this.theme === 'tunel' ? 0.5 : this.theme === 'noite' || this.theme === 'cnoite' ? 0.38 : 0.25), t, 0.08);
      ch.sqG.gain.setTargetAtTime((ch.tire ? 0.9 : squeal * squeal * 0.4) * F, t, 0.04);
      ch.scrubG.gain.setTargetAtTime((clamp(Math.abs(c.beta) * spd / 25, 0, 1) * 0.1 + (hb ? 0.06 : 0)) * F, t, 0.05);
      ch.rollG.gain.setTargetAtTime(clamp(spd / 55, 0, 1) * (rain ? 0.4 : 0.22) * F, t, 0.1);   // na chuva: chiado da água no pneu
      ch.roll.frequency.setTargetAtTime(rain ? 1100 : 240, t, 0.3);
      ch.windG.gain.setTargetAtTime(Math.pow(clamp(spd / 70, 0, 1), 2) * 0.12 * F, t, 0.15);
      if (c.s && c.s.jet) {   // jato: cresce com o empuxo; perto de Mach 1 o ar sacode (rajadas graves), depois ronca contínuo
        const j = c.jet || 0, M = spd / 343, bz = Math.exp(-Math.pow((M - 0.97) / 0.07, 2)), sup = clamp((M - 1) / 0.3, 0, 1);
        ch.jet.frequency.setTargetAtTime(300 + 700 * j, t, 0.1); ch.jetG.gain.setTargetAtTime(j * (0.32 + 0.18 * Math.random()) * F, t, 0.04);
        ch.bufG.gain.setTargetAtTime((bz * (0.4 + 0.9 * Math.random()) + sup * 0.45) * F, t, bz > 0.3 ? 0.02 : 0.2);
      } else if (ch.jetG.gain.value > 0) { ch.jetG.gain.setTargetAtTime(0, t, 0.1); ch.bufG.gain.setTargetAtTime(0, t, 0.1); }
      if (ch.profile === 'uno_esc') { ch.lad.frequency.setTargetAtTime(clamp(6.7 * spd, 60, 900), t, 0.1); ch.ladG.gain.setTargetAtTime(Math.pow(clamp(spd / 60, 0, 1.5), 2) * 0.9 * F, t, 0.15); }
      ch.gravG.gain.setTargetAtTime(c.offroad && spd > 2 ? clamp(spd / 20, 0, 1) * 0.25 * (0.6 + Math.random() * 0.8) * F : 0, t, 0.03);
    });
    this.traffic(view && view.traffic, view);
  },
  // motores dos carros comuns de verdade: os mais perto da câmera, cada um com o som do seu modelo (baixo e abafado)
  traffic(list, view) {
    if (!this.worklet) return;
    const ctx = this.ctx, t = ctx.currentTime, E = this.vol.engine, N = view && view.tN != null ? view.tN : 3;
    if (!list || !N) { if (this.tch) for (const ch of this.tch) { if (ch.node) { ch.node.disconnect(); ch.node.port.postMessage({ stop: 1 }); ch.node = null; ch.prof = null; } ch.car = null; ch.g.gain.value = 0; } return; }
    if (!this.tch) this.tch = [0, 1, 2].map(() => {
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain(), lp = this.filter('lowpass', 4000, 0.5), g = ctx.createGain();
      g.gain.value = 0; pan.connect(lp); lp.connect(g); g.connect(this.bus);
      // rodagem dos pneus no asfalto (no trânsito da cidade, acima de ~40 km/h, é o que mais se ouve)
      const ns = ctx.createBufferSource(), tb = this.filter('bandpass', 800, 0.7), tg = ctx.createGain(); ns.buffer = this.noise; ns.loop = true; tg.gain.value = 0;
      ns.connect(tb); tb.connect(tg); tg.connect(pan); ns.start(0, Math.random() * 1.5);
      return { pan, lp, g, tb, tg, node: null, prof: null, car: null, swapT: 0, gear: 1 };
    });
    const near = []; for (const a of list) { const d = Math.hypot(a.x - view.x, a.y - view.y); if (d < 70) near.push([d, a]); }
    near.sort((p, q) => p[0] - q[0]); const pick = near.slice(0, N).map(p => p[1]);
    for (const ch of this.tch) if (ch.car && !pick.includes(ch.car)) ch.car = null;
    for (const a of pick) if (!this.tch.some(ch => ch.car === a)) { const ch = this.tch.find(q => !q.car); if (ch) ch.car = a; }
    for (const ch of this.tch) {
      const a = ch.car;
      if (!a || !a.c) { ch.g.gain.setTargetAtTime(0, t, 0.15); ch.tg.gain.setTargetAtTime(0, t, 0.15); continue; }
      if (ch.prof !== a.snd && this.t > ch.swapT) {   // outro modelo: outro motor (no máx. uma troca a cada 0,3 s)
        if (ch.node) { ch.node.disconnect(); ch.node.port.postMessage({ stop: 1 }); }
        ch.node = new AudioWorkletNode(ctx, 'boxer-six', { numberOfInputs: 0, outputChannelCount: [1], processorOptions: { seed: 40 + (a.id % 50), profile: a.snd } });
        ch.node.connect(ch.pan); ch.prof = a.snd; ch.swapT = this.t + 0.3;
      }
      if (!ch.node || ch.prof !== a.snd) { ch.g.gain.setTargetAtTime(0, t, 0.1); continue; }
      const c = a.c, dx = a.x - view.x, dy = a.y - view.y, d = Math.max(0.5, Math.hypot(dx, dy)), v = Math.hypot(c.vx || 0, c.vy || 0);
      // Doppler: quem vem chegando soa mais agudo, quem vai embora mais grave
      const vr = ((c.vx || 0) - (view.vx || 0)) * dx / d + ((c.vy || 0) - (view.vy || 0)) * dy / d, dop = d > 2 ? clamp(343 / (343 + vr), 0.85, 1.18) : 1;
      // o escape fica atrás: por trás o som é mais aberto e um pouco mais alto; pela frente, mais abafado (a carroceria tampa)
      const fr = -(dx * Math.cos(c.h) + dy * Math.sin(c.h)) / d;   // 1 = você está na frente do carro, -1 = atrás
      const att = clamp((70 - d) / 30, 0, 1) / (1 + Math.max(0, d - 8) / 12);
      ch.g.gain.setTargetAtTime(0.42 * att * E * (1 - 0.18 * fr), t, 0.1);
      ch.lp.frequency.setTargetAtTime(clamp(9000 * Math.exp(-d / 30) * (1 - 0.3 * Math.max(0, fr)), 500, 9000), t, 0.1);
      if (ch.pan.pan) ch.pan.pan.setTargetAtTime(clamp(dx / ((view.halfW || 30) * 1.15), -0.9, 0.9), t, 0.08);
      ch.node.parameters.get('rpm').setTargetAtTime(c.rpm * dop, t, 0.05);
      ch.node.parameters.get('load').setTargetAtTime(clamp(c.thr, 0, 1), t, 0.18);   // motorista segura o pé (sem tremer o som)
      ch.tg.gain.setTargetAtTime(v > 1.5 ? Math.min(0.5, 0.25 * Math.pow(v / 14, 1.5)) : 0, t, 0.15);
      ch.tb.frequency.setTargetAtTime((550 + v * 22) * dop, t, 0.2);
      if (c.gear > ch.gear && c.gear > 1 && c.thr > 0.3) ch.node.port.postMessage({ shift: 1 });
      ch.gear = c.gear;
    }
  },
  // buzina de um carro comum: duas notas (terça), timbre de corneta; curta = dois toques
  horn(h, x, y, halfW) {
    if (!this.ready) return;
    const d = Math.hypot(h.x - x, h.y - y); if (d > 170) return;
    const ctx = this.ctx, t = ctx.currentTime, v = this.vol.fx * clamp((170 - d) / 60, 0, 1) / (1 + Math.max(0, d - 10) / 20);
    if (v < 0.01) return;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain(); if (pan.pan) pan.pan.value = clamp((h.x - x) / ((halfW || 30) * 1.15), -0.9, 0.9);
    const bp = this.filter('bandpass', 1500, 1.1), lp = this.filter('lowpass', clamp(8000 * Math.exp(-d / 60), 900, 8000), 0.7), g = ctx.createGain();
    g.gain.value = 0; pan.connect(bp); bp.connect(lp); lp.connect(g); g.connect(this.bus);
    const f0 = [415, 392, 440, 349, 311, 330, 370, 466, 330, 392][(h.m || 0) % 10], taps = h.d < 0.45 ? [[0, 0.14], [0.24, 0.16]] : [[0, h.d]];
    const os = [f0, f0 * 1.26].map(f => { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f * (0.99 + Math.random() * 0.02); o.connect(pan); o.start(t); return o; });
    let end = 0;
    for (const [a, b] of taps) { g.gain.setTargetAtTime(0.11 * v, t + a, 0.008); g.gain.setTargetAtTime(0, t + a + b, 0.02); end = a + b; }
    os.forEach(o => o.stop(t + end + 0.2));
  },
  chirp(ch, surf) {
    const ctx = this.ctx, t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(), f = this.filter('bandpass', 1400 * surf, 6);
    o.type = 'sawtooth'; o.frequency.setValueAtTime(1150 * surf, t); o.frequency.exponentialRampToValueAtTime(1700 * surf, t + 0.08);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.0001 + 0.09 * this.vol.fx, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    o.connect(f); f.connect(g); g.connect(ch.att); o.start(t); o.stop(t + 0.13);
  },
  // batida: baque grave + ruído + "clang" metálico, proporcional à força
  // estrondo sônico: onda N (dois estalos secos ~0,13 s um do outro), o baque grave de cada um, o trovão que rola
  // depois, janelas chacoalhando e os ecos dos prédios (cada vez mais abafados, espalhados nos dois lados)
  boomBuf() {
    if (this._boom) return this._boom;
    const sr = this.ctx.sampleRate, N = Math.floor(sr * 3.6), B = this.ctx.createBuffer(2, N, sr), L = B.getChannelData(0), R = B.getChannelData(1);
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const dry = new Float32Array(Math.floor(sr * 1.2)), Tn = 0.13, rise = 0.0003, hp = Math.exp(-2 * Math.PI * 45 / sr);
    let x1 = 0, y1 = 0, nz = 0;
    for (let i = 0; i < dry.length; i++) {
      const t = i / sr; let v = 0, c = 0;
      if (t < Tn) v = (t < rise ? t / rise : 1) * (1 - 2 * t / Tn) * 0.8;             // a onda N (sobe de estalo, desce em rampa, volta de estalo)
      else if (t < Tn + rise) v = -0.8 * (1 - (t - Tn) / rise);
      const h = y1 = hp * (y1 + v - x1); x1 = v;                                   // (sem o grave que caixa nenhuma toca: sobram os dois estalos)
      for (const t0 of [0, Tn]) if (t >= t0) {
        const u = t - t0; nz = rnd() * 2 - 1;
        c += nz * Math.exp(-u / 0.0016) * 0.55;                                    // estalo seco (todas as frequências)
        c += Math.tanh(1.7 * Math.sin(2 * Math.PI * (90 * u - 60 * u * u))) * Math.exp(-u / 0.16) * 0.55;   // baque (com harmônicos: aparece até em celular)
      }
      dry[i] = h + c;
    }
    let lp = 0, lp2 = 0, br = 0;
    for (let i = 0; i < N; i++) {
      const t = i / sr, w = rnd() * 2 - 1; br = br * 0.995 + w * 0.06; lp += (br - lp) * 0.02; lp2 += (w - lp2) * 0.07;   // trovão: grave que rola + médio que estala
      const env = (1 - Math.exp(-t / 0.03)) * Math.exp(-t / 0.95), mid = (lp2 - lp * 0.5) * 2.4 * (1 - Math.exp(-t / 0.08)) * Math.exp(-t / 0.6) * (0.6 + 0.4 * Math.sin(t * 23) * Math.sin(t * 7.3));
      const rat = (rnd() < 0.002 * Math.exp(-t / 0.5) ? (rnd() * 2 - 1) * 0.35 : 0), rum = lp * 2.4 * env;
      L[i] += rum + mid + rat; R[i] += rum * 0.9 - mid * 0.8 - rat * 0.7;
    }
    const echo = [[0, 1, 1, 0], [0.19, 0.5, 0.35, -0.6], [0.33, 0.38, 0.22, 0.7], [0.55, 0.26, 0.14, -0.3], [0.86, 0.17, 0.08, 0.5], [1.3, 0.1, 0.05, -0.8], [1.9, 0.06, 0.03, 0.2]];
    for (const [d, gn, k, pan] of echo) {   // (k: quanto deixa passar de agudo; pan: de que lado volta)
      const o = Math.floor(d * sr); let y = 0;
      for (let i = 0; i < dry.length && o + i < N; i++) { y += (dry[i] - y) * (d ? k : 1); const v = y * gn; L[o + i] += v * (1 - Math.max(0, pan)); R[o + i] += v * (1 + Math.min(0, pan)); }
    }
    const kl = 1 - Math.exp(-2 * Math.PI * 70 / sr);   // tira parte do subgrave (sobra volume para o estalo e o trovão médio)
    for (const X of [L, R]) { let q = 0; for (let i = 0; i < N; i++) { q += (X[i] - q) * kl; X[i] -= 0.6 * q; } }
    let pk = 0; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
    for (let i = 0; i < N; i++) { L[i] *= 0.95 / pk; R[i] *= 0.95 / pk; }
    return (this._boom = B);
  },
  boom(g = 1, pan = 0, delay = 0) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime, s = ctx.createBufferSource(), o = ctx.createGain(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    s.buffer = this.boomBuf(); o.gain.value = clamp(g, 0, 1) * 1.25 * this.vol.fx; s.connect(o);
    if (p) { p.pan.value = clamp(pan, -1, 1); o.connect(p); p.connect(this.bus); } else o.connect(this.bus);
    s.start(t + delay);
  },
  hit(force, kind = 'wall') {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime, v = clamp(force / 14, 0.05, 1), out = ctx.createGain(); out.gain.value = this.vol.fx; out.connect(this.bus);
    const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.25);
    og.gain.setValueAtTime(0.9 * v, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.3); o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.32);
    const s = ctx.createBufferSource(); s.buffer = this.noise; const f = this.filter('lowpass', kind === 'cone' ? 1800 : 1100 + v * 2500, 0.8), g = ctx.createGain();
    g.gain.setValueAtTime((kind === 'cone' ? 0.25 : 0.7) * v, t); g.gain.exponentialRampToValueAtTime(0.001, t + (kind === 'cone' ? 0.08 : 0.22));
    s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + 0.3);
    if (kind === 'wood') for (const dt of [0, 0.035 + Math.random() * 0.03, 0.09 + Math.random() * 0.05]) {   // madeira: estalos (lascas)
      const n = ctx.createBufferSource(); n.buffer = this.noise; const bp = this.filter('bandpass', 1800 + Math.random() * 1600, 1.4), ng = ctx.createGain();
      ng.gain.setValueAtTime(0.55 * v * (dt ? 0.6 : 1), t + dt); ng.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.05); n.connect(bp); bp.connect(ng); ng.connect(out); n.start(t + dt, Math.random()); n.stop(t + dt + 0.07);
    }
    if (kind !== 'cone' && kind !== 'wood' && v > 0.25) for (const [fr, d] of [[523, 0.5], [1187, 0.35], [1994, 0.25], [2870, 0.18]]) {
      const m = ctx.createOscillator(), mg = ctx.createGain(); m.type = 'triangle'; m.frequency.value = fr * (0.97 + Math.random() * 0.06);
      mg.gain.setValueAtTime(0.06 * v, t); mg.gain.exponentialRampToValueAtTime(0.0005, t + d); m.connect(mg); mg.connect(out); m.start(t); m.stop(t + d + 0.02);
    }
  },
  beep(f, d) {
    if (!this.ready) return; const o = this.ctx.createOscillator(), g = this.ctx.createGain(), t = this.ctx.currentTime;
    o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(0.0001 + 0.1 * this.vol.fx, t); g.gain.exponentialRampToValueAtTime(0.001, t + d); o.connect(g); g.connect(this.dry); o.start(t); o.stop(t + d);
  },
};

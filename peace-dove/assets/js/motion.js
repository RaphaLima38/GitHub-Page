/* Peace Dove Vistos · camada de movimento
   Painel de embarque, passaporte 3D preso à rolagem, globo em WebGL e microinterações.
   Cada bloco é independente: se um falhar, os outros (e o main.js) seguem funcionando. */
(() => {
  'use strict';

  const d = document;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches || (function () { try { return !!JSON.parse(localStorage.getItem('pd-a11y')).still; } catch (e) { return false; } })(); // sistema ou painel de acessibilidade
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const hasIO = 'IntersectionObserver' in window;
  const $ = (s, r = d) => r.querySelector(s);
  const $$ = (s, r = d) => Array.from(r.querySelectorAll(s));
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const seg = (p, a, b) => clamp((p - a) / (b - a));
  const ease = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const safe = (name, fn) => { try { fn(); } catch (e) { if (window.console) console.warn('[motion] ' + name, e); } };

  // um único requestAnimationFrame para tudo o que depende da rolagem
  const frames = [];
  let queued = false;
  const run = () => { queued = false; const y = window.scrollY, vh = window.innerHeight; frames.forEach(f => f(y, vh)); };
  const request = () => { if (!queued) { queued = true; requestAnimationFrame(run); } };
  addEventListener('scroll', request, { passive: true });
  addEventListener('resize', request);
  addEventListener('load', request);

  /* ---------- linha de progresso com o avião ---------- */
  safe('progresso', () => {
    const el = $('#sprog'); if (!el) return;
    const bar = el.firstElementChild, plane = el.lastElementChild;
    let max = 1, w = 1;
    const measure = () => { max = d.documentElement.scrollHeight - window.innerHeight; w = el.offsetWidth; };
    measure();
    addEventListener('resize', measure); addEventListener('load', measure);
    if ('ResizeObserver' in window) new ResizeObserver(() => { measure(); request(); }).observe(d.body);
    frames.push(y => {
      const p = max > 0 ? clamp(y / max) : 0;
      bar.style.transform = 'scaleX(' + p.toFixed(4) + ')';
      plane.style.transform = 'translateX(' + (p * w).toFixed(1) + 'px)';
      el.classList.toggle('on', p > .004);
    });
  });

  /* ---------- início: profundidade com o mouse e saída suave ao rolar ---------- */
  safe('inicio', () => {
    const hero = $('#inicio'), grid = $('.hero__grid'); if (!hero || !grid || reduce) return;
    if (fine) {
      let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0;
      const loop = () => {
        cx += (tx - cx) * .08; cy += (ty - cy) * .08;
        hero.style.setProperty('--px', cx.toFixed(3)); hero.style.setProperty('--py', cy.toFixed(3));
        raf = Math.abs(tx - cx) + Math.abs(ty - cy) > .002 ? requestAnimationFrame(loop) : 0;
      };
      const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };
      hero.addEventListener('pointermove', e => { const r = hero.getBoundingClientRect(); tx = (e.clientX - r.left) / r.width - .5; ty = (e.clientY - r.top) / r.height - .5; kick(); });
      hero.addEventListener('pointerleave', () => { tx = ty = 0; kick(); });
    }
    let h = hero.offsetHeight;
    addEventListener('resize', () => { h = hero.offsetHeight; });
    frames.push(y => {
      if (y > h) return;
      const t = y / h;
      grid.style.translate = '0 ' + (y * .12).toFixed(1) + 'px';
      grid.style.opacity = clamp(1 - t * t * 1.15).toFixed(3);
    });
  });

  /* ---------- títulos: palavra por palavra ---------- */
  safe('titulos', () => {
    if (reduce) return;
    $$('main .h2, main .h3').forEach(el => {
      let i = 0;
      const walk = node => Array.from(node.childNodes).forEach(n => {
        if (n.nodeType === 3) {
          const frag = d.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach(part => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.append(' '); return; }
            const o = d.createElement('span'), inn = d.createElement('span');
            o.className = 'wd'; inn.textContent = part; inn.style.setProperty('--i', i++);
            o.append(inn); frag.append(o);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1) walk(n);
      });
      walk(el); el.classList.add('split');
      if (!el.closest('[data-reveal]')) el.classList.add('in');
    });
  });

  /* ---------- números que contam ---------- */
  safe('numeros', () => {
    if (reduce || !hasIO) return;
    const io = new IntersectionObserver(en => en.forEach(x => {
      if (!x.isIntersecting) return;
      io.unobserve(x.target);
      const el = x.target, m = el.textContent.trim().match(/^(\D*)(\d+)(\D*)$/); if (!m) return;
      const to = +m[2], from = to > 1000 ? to - 24 : 0, t0 = performance.now();
      const step = now => {
        const t = clamp((now - t0) / 1500);
        el.textContent = m[1] + Math.round(lerp(from, to, 1 - Math.pow(1 - t, 3))) + m[3];
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }), { threshold: .6 });
    $$('.facts b').forEach(el => io.observe(el));
  });

  /* ---------- botões magnéticos e luz nos cartões ---------- */
  safe('mouse', () => {
    if (!fine || reduce) return;
    $$('.btn--gold, .btn--navy').forEach(b => {
      let r = null;
      b.addEventListener('pointerenter', () => { b.style.translate = ''; r = b.getBoundingClientRect(); });
      b.addEventListener('pointermove', e => {
        if (!r) r = b.getBoundingClientRect();
        b.classList.add('mag');
        b.style.translate = ((e.clientX - r.left - r.width / 2) * .22).toFixed(1) + 'px ' + ((e.clientY - r.top - r.height / 2) * .3).toFixed(1) + 'px';
      });
      b.addEventListener('pointerleave', () => { b.classList.remove('mag'); b.style.translate = ''; r = null; });
    });
    $$('.svc__card').forEach(c => c.addEventListener('pointermove', e => {
      const r = c.getBoundingClientRect();
      c.style.setProperty('--sx', (e.clientX - r.left).toFixed(0) + 'px');
      c.style.setProperty('--sy', (e.clientY - r.top).toFixed(0) + 'px');
    }));
  });

  /* =========================================================
     PAINEL DE EMBARQUE
     Cada letra é uma plaquinha que gira pelo alfabeto até parar na letra certa.
     ========================================================= */
  safe('painel', () => {
    const board = $('#board'); if (!board) return;
    const ABC = ' ABCDEFGHIJKLMNOPQRSTUVWXYZÁÃÇÉÍÓÚ0123456789:/·-';
    const SEASON = ['Inverno', 'Primavera', 'Verão', 'Outono'];
    const part = (tz, opt) => { try { return new Intl.DateTimeFormat('pt-BR', Object.assign({ timeZone: tz }, opt)).format(new Date()); } catch (e) { return ''; } };
    const timeIn = tz => part(tz, { hour: '2-digit', minute: '2-digit', hour12: false }) || '--:--';
    const seasonIn = (tz, hemi) => {
      const m = parseInt(part(tz, { month: 'numeric' }), 10) || (new Date().getMonth() + 1);
      let i = m === 12 || m < 3 ? 0 : m < 6 ? 1 : m < 9 ? 2 : 3;
      if (hemi === 'S') i = (i + 2) % 4;
      return SEASON[i];
    };

    const flipTo = (c, ch, delay) => {
      const tk = c.tk = (c.tk || 0) + 1;
      if (c.cur === ch) return;
      if (reduce || !c.b.animate) { c.b.textContent = c.cur = ch; return; }
      const j = ABC.indexOf(ch);
      let i = Math.max(0, ABC.indexOf(c.cur));
      let steps = j < 0 ? 1 : (j - i + ABC.length) % ABC.length;
      if (steps > 8) { steps = 8; i = (j - 8 + ABC.length) % ABC.length; }
      const next = () => {
        if (c.tk !== tk) return;
        steps--; i = (i + 1) % ABC.length;
        const sym = steps <= 0 ? ch : ABC[i];
        c.b.animate([{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(-90deg)' }], { duration: 44, easing: 'ease-in' }).onfinish = () => {
          c.b.textContent = c.cur = sym;
          c.b.animate([{ transform: 'rotateX(90deg)' }, { transform: 'rotateX(0deg)' }], { duration: 44, easing: 'ease-out' }).onfinish = () => { if (steps > 0) next(); };
        };
      };
      setTimeout(next, delay);
    };

    const build = el => {
      const text = el.textContent.trim(), len = +el.dataset.len || text.length, cells = [];
      el.textContent = '';
      for (let i = 0; i < len; i++) {
        const c = d.createElement('span'), b = d.createElement('b');
        c.className = 'fc'; b.textContent = ' '; c.append(b); el.append(c);
        cells.push({ b, cur: ' ' });
      }
      return {
        text, cells,
        set(v, delay) { const s = v.toUpperCase().padEnd(len).slice(0, len); cells.forEach((c, i) => flipTo(c, s[i], (delay || 0) + i * 36)); },
        shuffle() { cells.forEach((c, i) => { if (c.cur === ' ') return; const to = c.cur, k = ABC.indexOf(to); c.cur = ABC[(k - 4 + ABC.length) % ABC.length]; flipTo(c, to, i * 22); }); }
      };
    };

    const rows = $$('.brow', board).map(row => {
      const f = $$('.flap', row).map(build), note = $('.brow__note', row);
      if (note) { const sm = d.createElement('small'); sm.textContent = f[1].text; note.textContent = f[4].text; note.append(sm); }
      if (fine && !reduce) row.addEventListener('pointerenter', () => f[0].shuffle());
      return { f, tz: row.dataset.tz, hemi: row.dataset.hemi };
    });
    const clock = $('#board-clock');
    let shown = false;
    const paint = stagger => rows.forEach((r, ri) => {
      [r.f[0].text, r.f[1].text, timeIn(r.tz), seasonIn(r.tz, r.hemi), r.f[4].text].forEach((v, ci) => r.f[ci].set(v, stagger ? 150 + ri * 130 + ci * 110 : 0));
    });
    const tick = () => { if (clock) clock.textContent = timeIn('America/Sao_Paulo'); if (shown) paint(false); };
    const show = () => { if (shown) return; shown = true; paint(true); };
    tick(); setInterval(tick, 15000);
    if (hasIO) {
      const io = new IntersectionObserver(en => { if (en[0].isIntersecting) { io.disconnect(); show(); } }, { threshold: .2 });
      io.observe(board);
    } else show();
  });

  /* =========================================================
     COMO FUNCIONA · passaporte 3D preso à rolagem
     A rolagem da seção vira um número de 0 a 1 que abre a capa, vira a página,
     bate os carimbos e solta o cartão de embarque.
     ========================================================= */
  safe('passaporte', () => {
    const trip = $('#trip'); if (!trip || reduce || window.innerHeight < 520) return;
    if (!(window.CSS && CSS.supports && CSS.supports('position', 'sticky'))) return;
    const pin = $('.trip__pin', trip), list = $('.steps', trip), steps = $$('.step', trip), stage = $('.trip__stage', trip);
    const book = $('#pp-book'), cover = $('#pp-cover'), leaf = $('#pp-leaf'), shadow = $('#pp-shadow'), ticket = $('#pp-ticket'), front = $('.pp__front', trip);
    if (!pin || !book || !cover || !leaf) return;
    const stamps = $$('.pp__leaf .st', trip).concat($$('.pp__base .st', trip));
    const AT = [.2, .4, .68, .85]; // em que ponto da rolagem cada carimbo bate

    // se a pessoa já fez o check-in, o passaporte leva o nome e o destino dela
    try {
      const saved = JSON.parse(localStorage.getItem('pd-checkin')), S = saved && saved.S;
      if (S && S.nome) $('#pp-name').textContent = String(S.nome).split(' ')[0];
      const code = S && { EUA: 'EUA', CANADA: 'CAN', JAPAO: 'JPN', AUSTRALIA: 'AUS', CHINA: 'CHN' }[S.dest];
      if (code) $('#pp-dest').textContent = code;
    } catch (e) {}

    // aqui quem mostra e esconde os passos é a rolagem, não o "revelar ao rolar" do main.js
    $$('[data-reveal]', trip).forEach(el => el.removeAttribute('data-reveal'));
    trip.classList.add('story');
    let W = book.offsetWidth, top = parseFloat(getComputedStyle(pin).top) || 0;
    addEventListener('resize', () => { W = book.offsetWidth; top = parseFloat(getComputedStyle(pin).top) || 0; });

    let target = 0, cur = 0, raf = 0, on = -1, mx = 0, my = 0, cmx = 0, cmy = 0, primed = false;
    const hit = () => { if (!primed) return; book.classList.remove('hit'); void book.offsetWidth; book.classList.add('hit'); };
    const render = () => {
      const p = cur, open = ease(seg(p, .03, .17)), turn = ease(seg(p, .5, .64)), out = ease(seg(p, .88, .98));
      book.style.transform = 'translateX(' + (open * W * .5).toFixed(1) + 'px) rotateX(' + (lerp(8, 30, open) - out * 8 - cmy * 7).toFixed(2) + 'deg) rotateY(' + (lerp(-24, 0, open) + cmx * 9).toFixed(2) + 'deg) rotateZ(' + (lerp(-6, -3, open) + out * 3).toFixed(2) + 'deg)';
      cover.style.transform = 'translateZ(2px) rotateY(' + (-180 * open).toFixed(2) + 'deg)';
      leaf.style.transform = 'translateZ(' + (1 + 2 * turn).toFixed(2) + 'px) rotateY(' + (-180 * turn).toFixed(2) + 'deg)';
      shadow.style.transform = 'scaleX(' + (1 + open).toFixed(3) + ')';
      ticket.style.opacity = out > 0 ? 1 : 0;
      ticket.style.transform = 'translateZ(-1px) translateY(' + (-out * 4.3).toFixed(2) + 'em) rotate(' + (out * 5).toFixed(2) + 'deg)';
      front.style.setProperty('--sh', open.toFixed(3));
      stamps.forEach((s, i) => { const o = p >= AT[i]; if (o !== s.classList.contains('on')) { s.classList.toggle('on', o); if (o) hit(); } });
      const idx = p < .3 ? 0 : p < .52 ? 1 : p < .76 ? 2 : 3;
      if (idx !== on) { on = idx; steps.forEach((s, i) => { s.classList.toggle('is-on', i === idx); s.classList.toggle('is-done', i < idx); }); }
    };
    const loop = () => {
      cur += (target - cur) * .14; if (Math.abs(target - cur) < .0004) cur = target;
      cmx += (mx - cmx) * .08; cmy += (my - cmy) * .08;
      render();
      raf = cur !== target || Math.abs(mx - cmx) + Math.abs(my - cmy) > .002 ? requestAnimationFrame(loop) : 0;
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };
    frames.push(() => {
      const r = trip.getBoundingClientRect(), total = r.height - pin.offsetHeight;
      target = total > 0 ? clamp((top - r.top) / total) : 0;
      if (!primed) { cur = target; render(); primed = true; } // na primeira vez, sem animar nem bater carimbo
      kick();
    });
    if (fine && stage) {
      stage.addEventListener('pointermove', e => { const r = stage.getBoundingClientRect(); mx = (e.clientX - r.left) / r.width - .5; my = (e.clientY - r.top) / r.height - .5; kick(); });
      stage.addEventListener('pointerleave', () => { mx = my = 0; kick(); });
    }
  });

  /* ---------- quem somos: a foto desliza dentro da moldura ---------- */
  safe('foto', () => {
    const fr = $('.about__frame'); if (!fr || reduce) return;
    const img = $('img', fr);
    frames.push((y, vh) => {
      const r = fr.getBoundingClientRect(); if (r.bottom < 0 || r.top > vh) return;
      const t = clamp((r.top + r.height / 2 - vh / 2) / vh, -.65, .65);
      img.style.setProperty('--iy', (t * -r.height * .1).toFixed(1) + 'px');
    });
  });

  /* =========================================================
     CONTATO · globo em WebGL
     Os pontos de terra vêm do land.js (carregado só quando a seção se aproxima).
     Um avião dá a volta ao mundo pelos destinos; a câmera segue o avião,
     então é o planeta que gira por baixo dele.
     ========================================================= */
  safe('globo', () => {
    const sec = $('#contato'), earth = $('#earth'), cv = $('#globe'), orb = $('#orb'), fl = $('#flight'), tag = $('#flight-tag');
    if (!sec || !earth || !cv || !orb || !hasIO) return;

    const D2R = Math.PI / 180;
    const vec = (lat, lon) => { const a = lat * D2R, b = lon * D2R; return [Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b)]; };
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
    const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

    // a assessoria atende o Brasil inteiro: cada viagem sai de uma capital diferente e volta para outra
    const CITY = [
      { n: 'São Paulo', p: vec(-23.55, -46.633), br: 1 },
      { n: 'Nova York', p: vec(40.713, -74.006), tz: 'America/New_York', k: 'EUA', pais: 'Estados Unidos', v: 'Visto B1/B2' },
      { n: 'Manaus', p: vec(-3.119, -60.022), br: 1 },
      { n: 'Toronto', p: vec(43.653, -79.383), tz: 'America/Toronto', k: 'CANADA', pais: 'Canadá', v: 'Visto ou eTA' },
      { n: 'Recife', p: vec(-8.054, -34.881), br: 1 },
      { n: 'Tóquio', p: vec(35.676, 139.65), tz: 'Asia/Tokyo', k: 'JAPAO', pais: 'Japão', v: 'Turismo sem visto' },
      { n: 'Porto Alegre', p: vec(-30.033, -51.23), br: 1 },
      { n: 'Sydney', p: vec(-33.869, 151.209), tz: 'Australia/Sydney', k: 'AUSTRALIA', pais: 'Austrália', v: 'Visto online' },
      { n: 'Brasília', p: vec(-15.794, -47.882), br: 1 },
      { n: 'Pequim', p: vec(39.904, 116.407), tz: 'Asia/Shanghai', k: 'CHINA', pais: 'China', v: 'Entrada a conferir' }
    ];
    // bandeiras desenhadas aqui mesmo (emoji de bandeira não aparece no Windows)
    const FLAG = {
      EUA: '<rect width="21" height="14" fill="#fff"/><path d="M0 .54h21M0 2.69h21M0 4.85h21M0 7h21M0 9.15h21M0 11.31h21M0 13.46h21" stroke="#B22234" stroke-width="1.08"/><rect width="9.2" height="7.54" fill="#3C3B6E"/><path d="M1.6 1.5h.01M4.6 1.5h.01M7.6 1.5h.01M3.1 3.7h.01M6.1 3.7h.01M1.6 5.9h.01M4.6 5.9h.01M7.6 5.9h.01" stroke="#fff" stroke-width="1.1" stroke-linecap="round"/>',
      CANADA: '<rect width="21" height="14" fill="#fff"/><path d="M0 0h5.25v14H0zM15.75 0H21v14h-5.25z" fill="#D52B1E"/><path d="M10.5 2.5l.9 1.800 1.200-.4-.4 2.500 1.400-.8.3 1.200 1.100-.1-.7 1.900L12 10l.3 1-1.500-.3V12h-.6v-1.300L8.700 11 9 10 6.700 8.600 6 6.700l1.100.1.300-1.200 1.400.8-.4-2.500 1.200.4Z" fill="#D52B1E"/>',
      JAPAO: '<rect width="21" height="14" fill="#fff"/><circle cx="10.5" cy="7" r="4.200" fill="#BC002D"/>',
      AUSTRALIA: '<rect width="21" height="14" fill="#00247D"/><path d="M0 0l10.500 7M10.500 0L0 7" stroke="#fff" stroke-width="1.400"/><path d="M5.250 0v7M0 3.500h10.500" stroke="#fff" stroke-width="2.300"/><path d="M5.250 0v7M0 3.500h10.500" stroke="#CF142B" stroke-width="1.200"/><path d="M5.250 10.600h.01M15.800 2.800h.01M18.200 5.800h.01M15.800 11.300h.01M13.300 7.200h.01" stroke="#fff" stroke-width="1.700" stroke-linecap="round"/>',
      CHINA: '<rect width="21" height="14" fill="#DE2910"/><path d="M3.800 1.500l.7 2.100h2.200L4.900 4.900l.7 2.100-1.800-1.300L2 7l.7-2.100L.9 3.600h2.200Z" fill="#FFDE00"/><path d="M8 1.400h.01M9.600 3h.01M9.600 5.300h.01M8 6.900h.01" stroke="#FFDE00" stroke-width="1.100" stroke-linecap="round"/>'
    };
    const flag = k => '<svg class="fl" viewBox="0 0 21 14" aria-hidden="true">' + FLAG[k] + '</svg>';
    // Rota contínua: o avião nunca para nem gira no lugar. A rota inteira é calculada uma vez,
    // "pilotando" um ponto sobre a esfera: ele voa reto até a cidade, entra numa volta suave
    // em torno dela (raio R0) e só sai quando o nariz já aponta para o próximo destino.
    // Guarda, a cada passo, a posição (P), o rumo (T) e a velocidade (V); EV marca chegadas e partidas.
    const STEP = .002, R0 = .07;
    const PATH = (() => {
      const P = [], T = [], V = [], EV = [], n = CITY.length;
      const toward = (p, c) => { const k = dot(c, p); return norm([c[0] - p[0] * k, c[1] - p[1] * k, c[2] - p[2] * k]); };
      const ang = (a, b) => Math.acos(clamp(dot(a, b), -1, 1));
      const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
      let p = CITY[n - 1].p.slice(), t = toward(p, CITY[0].p), tgt = 0, rec = false, orbit = 0, arrived = false, kap = 0;
      for (let guard = 0; guard < 80000; guard++) {
        const C = CITY[tgt].p, dist = ang(p, C), g = dist > 1e-4 ? toward(p, C) : t, c = cross(p, g), w = clamp((dist - R0) / R0, -1, 12);
        let want = norm([c[0] + g[0] * w, c[1] + g[1] * w, c[2] + g[2] * w]);
        // quanto virar neste passo: limitado pela curva mais fechada possível e, principalmente,
        // sem mudar de repente (kap só varia um pouco por passo), como um avião inclinando aos poucos
        const max = STEP / (R0 * .7), side = dot(cross(t, want), p) >= 0 ? 1 : -1, goal = side * Math.min(ang(t, want), max);
        kap += clamp(goal - kap, -max / 16, max / 16);
        const ck = Math.cos(kap), sk = Math.sin(kap), l = cross(p, t);
        want = norm([t[0] * ck + l[0] * sk, t[1] * ck + l[1] * sk, t[2] * ck + l[2] * sk]);
        p = norm([p[0] + want[0] * STEP, p[1] + want[1] * STEP, p[2] + want[2] * STEP]);
        t = toward(p, [p[0] + want[0], p[1] + want[1], p[2] + want[2]]);
        if (dist < R0 * 1.6) {
          if (!arrived) { arrived = true; if (rec) EV.push({ i: P.length / 3, c: tgt }); }
          orbit += STEP;
          const nx = (tgt + 1) % n;
          if (orbit > R0 * 2 * Math.PI * .8 && dot(t, toward(p, CITY[nx].p)) > .97) {
            if (rec && tgt === 0) break; // deu a volta ao mundo: fecha o circuito
            if (tgt === 0) rec = true;
            if (rec) EV.push({ i: P.length / 3, c: tgt, to: nx });
            tgt = nx; orbit = 0; arrived = false;
          }
        }
        if (rec) {
          const near = Math.min(ang(p, CITY[tgt].p), ang(p, CITY[(tgt - 1 + n) % n].p));
          P.push(p[0], p[1], p[2]); T.push(t[0], t[1], t[2]); V.push(lerp(.1, .36, smooth(R0 * 1.3, R0 * 7, near))); // devagar perto das cidades
        }
      }
      // Rumo da câmera (S): o rumo do avião passado duas vezes por uma média móvel. Ao entrar e sair
      // da volta, a curva do avião muda de repente; se a câmera copiasse isso, o planeta daria um tranco.
      // Com a média, o planeta acelera e freia o giro aos poucos, e é o avião que inclina na tela.
      const m = V.length, blur = (A, W) => {
        const B = new Float32Array(A.length);
        for (let k = 0; k < 3; k++) {
          let sum = 0;
          for (let j = -W; j <= W; j++) sum += A[((j + m) % m) * 3 + k];
          for (let i = 0; i < m; i++) { B[i * 3 + k] = sum; sum += A[((i + W + 1) % m) * 3 + k] - A[((i - W + m) % m) * 3 + k]; }
        }
        return B;
      };
      return { P, T: blur(T, 12), S: blur(blur(T, 70), 70), V, EV, n: m };
    })();
    const total = PATH.n * STEP;
    const sample = (A, s) => { const x = s / STEP, i = Math.floor(x) % PATH.n, j = (i + 1) % PATH.n, f = x - Math.floor(x); return norm([lerp(A[i * 3], A[j * 3], f), lerp(A[i * 3 + 1], A[j * 3 + 1], f), lerp(A[i * 3 + 2], A[j * 3 + 2], f)]); };
    const timeIn = tz => { try { return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(new Date()); } catch (e) { return ''; } };
    // key: quando a etiqueta fala de um destino, ela vira um atalho para o check-in daquele país
    const say = (html, key) => {
      if (!tag) return;
      tag.innerHTML = html;
      if (key) tag.dataset.checkin = key; else delete tag.dataset.checkin;
      tag.classList.toggle('is-link', !!key);
      tag.classList.remove('swap'); void tag.offsetWidth; tag.classList.add('swap');
    };
    // Um botão sobre cada destino no globo: nome e bandeira sempre, tipo de visto ao passar o mouse.
    // Ficam fora do #earth (que é decorativo e escondido dos leitores de tela) para serem alcançáveis pelo teclado.
    const pinBox = d.createElement('div'); pinBox.className = 'finale__pins'; earth.after(pinBox);
    const pins = CITY.filter(c => c.k).map(c => {
      const b = d.createElement('button'); b.type = 'button'; b.className = 'pin'; b.dataset.checkin = c.k;
      b.setAttribute('aria-label', c.n + ', ' + c.pais + ': ' + c.v.toLowerCase() + '. Começar o check-in');
      b.innerHTML = '<span class="pin__lab">' + flag(c.k) + '<b>' + c.n + '</b><small>' + c.v + ' · check-in</small></span>';
      pinBox.append(b);
      return { c, b, on: false };
    });
    let focus = -1; // destino onde o avião está agora: a etiqueta do avião já fala dele

    const VS = [
      'attribute vec3 aPos; attribute float aS;',
      'uniform mat3 uM; uniform vec2 uC; uniform vec2 uRes; uniform float uR, uPx, uHead, uTotal; uniform mediump float uMode, uTime;',
      'varying float vA; varying float vK;',
      'void main() {',
      '  vec3 p = uM * aPos;',
      '  vec2 px = uC + vec2(p.x, -p.y) * uR;',
      '  gl_Position = vec4(px.x / uRes.x * 2.0 - 1.0, 1.0 - px.y / uRes.y * 2.0, 0.0, 1.0);',
      '  float vis = smoothstep(0.02, 0.24, p.z), size;',
      '  if (uMode < .5) { float tw = step(.87, aS); vK = tw; vA = vis * mix(.5, .78 + .22 * sin(uTime * 1.6 + aS * 60.0), tw); size = mix(1.8, 2.6, tw); }',
      '  else if (uMode < 1.5) { float ds = mod(uHead - aS + uTotal, uTotal); float tail = exp(-ds / .5); vK = tail; vA = vis * (.34 + .66 * tail); size = 1.7 + 2.6 * tail; }',
      '  else { vK = aS; vA = vis; size = 20.0; }',
      '  gl_PointSize = size * uPx;',
      '}'
    ].join('\n');
    const FS = [
      'precision mediump float;',
      'uniform float uMode, uTime; varying float vA; varying float vK;',
      'void main() {',
      '  float r = length(gl_PointCoord - .5) * 2.0, a; vec3 col;',
      '  if (uMode < .5) { a = smoothstep(1.0, .5, r) * vA; col = mix(vec3(.6, .72, .93), vec3(1.0, .86, .55), vK); }',
      '  else if (uMode < 1.5) { a = smoothstep(1.0, .25, r) * vA; col = mix(vec3(1.0, .93, .76), vec3(1.0), vK); }',
      '  else { float ring = fract(uTime * .45 + vK); a = (smoothstep(.26, .14, r) + (1.0 - ring) * smoothstep(.07, 0.0, abs(r - ring * .92))) * vA; col = vec3(1.0, .87, .58); }',
      '  gl_FragColor = vec4(col * a, a);',
      '}'
    ].join('\n');

    const init = () => {
      const gl = cv.getContext('webgl', { antialias: true, alpha: true }) || cv.getContext('experimental-webgl'); if (!gl) return;
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
      const prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      gl.useProgram(prog);
      const U = {}; ['uM', 'uC', 'uRes', 'uR', 'uPx', 'uMode', 'uHead', 'uTotal', 'uTime'].forEach(n => { U[n] = gl.getUniformLocation(prog, n); });
      const aPos = gl.getAttribLocation(prog, 'aPos'), aS = gl.getAttribLocation(prog, 'aS');
      const mesh = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return { b, n: data.length / 4 }; };
      const use = m => { gl.bindBuffer(gl.ARRAY_BUFFER, m.b); gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 16, 0); gl.enableVertexAttribArray(aS); gl.vertexAttribPointer(aS, 1, gl.FLOAT, false, 16, 12); };

      // Planeta com a foto real (Blue Marble, NASA, domínio público): um retângulo cobre o canvas e,
      // para cada pixel dentro do disco, o shader descobre que ponto da esfera está ali, gira esse
      // ponto de volta para latitude/longitude e busca a cor na imagem. Depois vêm a luz do sol,
      // a névoa azul da atmosfera na borda e um leve tom marinho para casar com o site.
      const hi = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT).precision > 0 ? 'highp' : 'mediump';
      const prog2 = gl.createProgram();
      gl.attachShader(prog2, sh(gl.VERTEX_SHADER, 'attribute vec2 aQ; void main() { gl_Position = vec4(aQ, 0.0, 1.0); }'));
      gl.attachShader(prog2, sh(gl.FRAGMENT_SHADER, [
        'precision ' + hi + ' float;',
        'uniform sampler2D uTex, uNight, uCloud, uElev; uniform mat3 uM; uniform vec2 uC; uniform vec3 uSun; uniform float uR, uDpr, uH, uT, uTx;',
        'void main() {',
        '  vec2 q = (vec2(gl_FragCoord.x, uH - gl_FragCoord.y) / uDpr - uC) / uR; q.y = -q.y;',
        '  float r2 = dot(q, q); if (r2 > 1.0) discard;',
        '  float z = sqrt(1.0 - r2); vec3 v = vec3(q, z), w = v * uM;',
        '  vec2 uv = vec2(atan(w.x, w.z) / 6.2831853 + .5, .5 - asin(clamp(w.y, -1.0, 1.0)) / 3.14159265);',
        '  vec3 day = texture2D(uTex, uv).rgb;',
        '  float lum = dot(day, vec3(.3, .59, .11));',
        '  day = mix(vec3(lum), day, 1.18);',
        // relevo: a inclinação do terreno (diferença de altitude para o vizinho a leste e ao sul) entorta a normal
        '  vec3 east = normalize(vec3(w.z, 0.0, -w.x) + vec3(1e-5, 0.0, 0.0)), north = cross(w, east);',
        '  float h0 = texture2D(uElev, uv).r, hx = texture2D(uElev, uv + vec2(uTx, 0.0)).r, hy = texture2D(uElev, uv + vec2(0.0, uTx * 2.0)).r;',
        '  vec3 nW = normalize(w - 24.0 * ((hx - h0) * east + (h0 - hy) * north));',
        '  float dS = dot(w, uSun), dayF = smoothstep(-.1, .2, dS);',
        '  float relief = clamp(1.0 + (dot(nW, uSun) - dS) * 2.4, .4, 1.7);',
        '  float water = (1.0 - smoothstep(.004, .02, h0)) * smoothstep(-.02, .05, day.b - day.r);',
        // nuvens andando devagar para leste, e a sombra delas deslocada para o lado oposto ao sol
        '  vec2 cuv = uv + vec2(uT * .0009, 0.0);',
        '  float c = texture2D(uCloud, cuv).r, cs = texture2D(uCloud, cuv + vec2(dot(uSun, east), -dot(uSun, north)) * .0035).r;',
        '  float sunL = dayF * (.42 + .8 * clamp(dS, 0.0, 1.0)), tw = exp(-dS * dS / .022);',
        '  vec3 col = day * sunL * mix(relief, 1.0, water) * (1.0 - .5 * cs * dayF);',
        '  col += day * vec3(.45, .6, 1.0) * .17;', // luar no lado da noite
        // reflexo do sol no mar
        '  float sp = max(dot(v, normalize(uM * uSun + vec3(0.0, 0.0, 1.0))), 0.0);',
        '  col += vec3(1.0, .92, .78) * (pow(sp, 90.0) * .85 + pow(sp, 10.0) * .16) * water * dayF * (1.0 - c);',
        // luzes das cidades
        '  col += vec3(1.0, .76, .42) * texture2D(uNight, uv).r * (1.0 - dayF) * (1.0 - c * .85) * 1.6;',
        '  vec3 cc = mix(vec3(.05, .07, .12), vec3(1.0), dayF * (.5 + .5 * clamp(dS, 0.0, 1.0)));',
        '  cc = mix(cc, vec3(1.0, .6, .36), tw * .45 * dayF);', // nuvens alaranjadas no pôr do sol
        '  col = mix(col, cc, c * .92);',
        '  vec3 atm = mix(mix(vec3(.07, .13, .3), vec3(.36, .62, 1.0), dayF), vec3(1.0, .56, .32), tw * .3);',
        '  col = mix(col, atm, pow(1.0 - z, 2.4) * mix(.5, .8, dayF));',
        '  col = mix(col, vec3(.03, .09, .18), .1);',
        '  float edge = smoothstep(1.0, 1.0 - 2.5 / uR, sqrt(r2));',
        '  gl_FragColor = vec4(col * edge, edge);',
        '}'
      ].join('\n')));
      gl.linkProgram(prog2);
      if (!gl.getProgramParameter(prog2, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog2));
      const U2 = {}; ['uTex', 'uNight', 'uCloud', 'uElev', 'uM', 'uC', 'uR', 'uDpr', 'uH', 'uSun', 'uT', 'uTx'].forEach(n => { U2[n] = gl.getUniformLocation(prog2, n); });
      const aQ = gl.getAttribLocation(prog2, 'aQ'), quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      let tex = null, mLand = null;
      // plano B, se a foto não carregar: os pontinhos de terra do land.js (pares lat*10, lon*10)
      const dots = () => {
        const raw = window.PD_LAND; if (!raw) return;
        const N = raw.length / 2, land = new Float32Array(N * 4);
        for (let i = 0; i < N; i++) { const v = vec(raw[2 * i] / 10, raw[2 * i + 1] / 10); land.set(v, i * 4); land[i * 4 + 3] = ((i * 9301 + 49297) % 233280) / 233280; }
        mLand = mesh(land); draw();
      };
      const big = gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 8192 && window.innerWidth >= 1100 && (navigator.deviceMemory || 8) >= 8;
      const img = new Image();
      img.onload = () => {
        tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
        // aberto direto do disco (file://), o navegador não deixa usar a foto no WebGL: cai no plano B
        try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img); } catch (e) { gl.deleteTexture(tex); tex = null; img.onerror(); return; }
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (gl.getError() !== gl.NO_ERROR) { gl.deleteTexture(tex); tex = null; img.onerror(); return; }
        draw();
        extras();
      };
      // Camadas extras, em tons de cinza, que entram quando chegam: luzes das cidades à noite
      // (Black Marble, NASA), nuvens (geradas por código) e altitude do terreno (GEBCO, via NASA).
      // Enquanto não chegam, cada uma é um pixel preto: sem luzes, sem nuvens, sem relevo.
      const ex = [0, 0, 0].map(() => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, 1, 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, new Uint8Array([0])); return t; });
      const xk = gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 4096 && window.innerWidth >= 900 ? 4 : 2;
      const extras = () => ['noite', 'nuvens', 'relevo'].forEach((name, i) => {
        const im = new Image();
        im.onload = () => {
          const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
          try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, im); } catch (e) { gl.deleteTexture(t); return; }
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          if (gl.getError() !== gl.NO_ERROR) { gl.deleteTexture(t); return; }
          ex[i] = t; draw();
        };
        im.src = 'assets/img/terra-' + name + '-' + xk + 'k.webp';
      });
      // Sol na posição real de agora: longitude pela hora (UTC), latitude pela época do ano.
      // Por isso é noite no globo onde é noite de verdade, e o avião cruza a linha do anoitecer.
      const SUN = (() => {
        const t = new Date(), doy = (Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()) - Date.UTC(t.getUTCFullYear(), 0, 0)) / 864e5;
        return vec(-23.44 * Math.cos(2 * Math.PI * (doy + 10) / 365), (12 - (t.getUTCHours() + t.getUTCMinutes() / 60)) * 15);
      })();
      img.onerror = () => { if (window.PD_LAND) { dots(); return; } const sc = d.createElement('script'); sc.src = 'assets/js/land.js'; sc.onload = dots; d.head.append(sc); };
      img.src = 'assets/img/terra-' + (big ? '8k' : '4k') + '.webp';

      // Avião em 3D (assets/img/aviao.bin: posições int16, normais int8 + número da peça, índices uint16).
      // A pintura é feita aqui no shader, nas cores do site, a partir da posição no próprio avião:
      // fuselagem branca com friso dourado, barriga cinza, cauda e motores azul-marinho.
      // O mesmo modelo é desenhado duas vezes: achatado no chão (sombra) e depois iluminado.
      const prog3 = gl.createProgram();
      gl.attachShader(prog3, sh(gl.VERTEX_SHADER, [
        'attribute vec3 aP; attribute vec4 aN;',
        'uniform mat3 uB; uniform vec2 uO, uRes; uniform vec3 uUp; uniform mediump vec3 uL; uniform float uS, uAlt; uniform mediump float uShadow;',
        'varying vec3 vN; varying vec3 vP; varying float vPart;',
        'void main() {',
        '  vec3 v = uB * aP;',
        '  if (uShadow > .5) v -= uL * ((dot(v, uUp) + uAlt) / dot(uL, uUp));',
        '  vec2 px = uO + vec2(v.x, -v.y) * uS;',
        '  gl_Position = vec4(px.x / uRes.x * 2.0 - 1.0, 1.0 - px.y / uRes.y * 2.0, uShadow > .5 ? .95 : clamp(-v.z * .4, -.9, .9), 1.0);',
        '  vN = uB * aN.xyz; vP = aP; vPart = aN.w * 127.0;',
        '}'
      ].join('\n')));
      gl.attachShader(prog3, sh(gl.FRAGMENT_SHADER, [
        'precision mediump float;',
        'uniform vec3 uL; uniform float uShadow, uDay; varying vec3 vN; varying vec3 vP; varying float vPart;',
        'void main() {',
        '  if (uShadow > .5) { gl_FragColor = vec4(0.0, 0.0, 0.0, .36 * uDay); return; }',
        '  vec3 navy = vec3(.06, .15, .29), gold = vec3(.86, .68, .3), base;',
        '  if (vPart < .5) {',
        '    base = vP.z < -.045 ? vec3(.78, .82, .89) : vec3(.97, .98, 1.0);',
        '    base = mix(base, gold, step(abs(vP.z + .012), .008) * step(-.84, vP.x) * step(vP.x, .9));',
        '    if (vP.z > .1 && vP.x < -.5) base = mix(navy, gold, step(abs(vP.z - .165), .016));',
        '    if (vP.x > .925 && vP.z > .012 && vP.z < .046) base = vec3(.05, .09, .16);',
        '  } else if (vPart < 1.5) base = vec3(.84, .87, .93);',
        '  else base = navy;',
        '  vec3 n = normalize(vN); if (n.z < 0.0) n = -n;',
        '  float dif = max(dot(n, uL), 0.0), spec = pow(max(dot(n, normalize(uL + vec3(0.0, 0.0, 1.0))), 0.0), 28.0);',
        '  gl_FragColor = vec4((base * (.5 + .62 * dif) + spec * .16) * mix(vec3(.5, .56, .72), vec3(1.0), uDay), 1.0);',
        '}'
      ].join('\n')));
      gl.linkProgram(prog3);
      if (!gl.getProgramParameter(prog3, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog3));
      const U3 = {}; ['uB', 'uO', 'uRes', 'uUp', 'uL', 'uS', 'uAlt', 'uShadow', 'uDay'].forEach(n => { U3[n] = gl.getUniformLocation(prog3, n); });
      const aP3 = gl.getAttribLocation(prog3, 'aP'), aN3 = gl.getAttribLocation(prog3, 'aN');
      let plane = null;
      if (window.fetch) fetch('assets/img/aviao.bin').then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(buf => {
        const head = new Uint32Array(buf, 0, 2), nv = head[0], ni = head[1];
        if (nv > 65535) return;
        const pb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, new Int16Array(buf, 8, nv * 3), gl.STATIC_DRAW);
        const nb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.bufferData(gl.ARRAY_BUFFER, new Int8Array(buf, 8 + nv * 6, nv * 4), gl.STATIC_DRAW);
        const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(buf, Math.ceil((8 + nv * 10) / 4) * 4, ni), gl.STATIC_DRAW);
        plane = { pb, nb, ib, ni };
        if (fl) fl.classList.add('is-3d');
        draw();
      }).catch(() => {}); // sem o modelo, fica o avião ilustrado
      // rota: um ponto a cada quatro passos, guardando a distância desde a partida
      const pts = [];
      for (let i = 0; i < PATH.n; i += 4) pts.push(PATH.P[i * 3], PATH.P[i * 3 + 1], PATH.P[i * 3 + 2], i * STEP);
      const cities = [];
      CITY.forEach((c, i) => cities.push(c.p[0], c.p[1], c.p[2], i / CITY.length));
      const mTrail = mesh(new Float32Array(pts)), mCity = mesh(new Float32Array(cities));

      gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.clearColor(0, 0, 0, 0);
      gl.useProgram(prog); gl.uniform1f(U.uTotal, total);

      let cx = 0, cy = 0, R = 1, cw = 1, ch = 1, dpr = 1;
      const size = () => {
        const c = earth.getBoundingClientRect(), o = orb.getBoundingClientRect();
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        cw = c.width; ch = c.height; R = o.width / 2; cx = o.left + R - c.left; cy = o.top + R - c.top;
        cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
        gl.viewport(0, 0, cv.width, cv.height);
      };

      // a câmera olha para o ponto h (onde está o avião), com o rumo d apontando para a direita
      const CA = Math.cos(28 * D2R), SA = Math.sin(28 * D2R), M = new Float32Array(9);
      let s = 0, ev = 0, hS = sample(PATH.P, 0), dS = sample(PATH.S, 0), tA = sample(PATH.T, 0), time = 0;
      const planeEl = fl && fl.querySelector('.flight__plane');
      const draw = () => {
        const h = norm(hS), k = dot(dS, h), dd = norm([dS[0] - h[0] * k, dS[1] - h[1] * k, dS[2] - h[2] * k]), n = cross(dd, h);
        for (let j = 0; j < 3; j++) { M[j * 3] = dd[j]; M[j * 3 + 1] = h[j] * CA - n[j] * SA; M[j * 3 + 2] = h[j] * SA + n[j] * CA; }
        // o avião aponta para onde o traço segue, que pode diferir um pouco do rumo (suavizado) da câmera
        if (planeEl) planeEl.style.transform = 'rotate(' + (-Math.atan2(-SA * dot(tA, n), dot(tA, dd)) * 180 / Math.PI).toFixed(2) + 'deg)';
        pins.forEach(o => {
          const p = o.c.p, x = cx + (M[0] * p[0] + M[3] * p[1] + M[6] * p[2]) * R, y = cy - (M[1] * p[0] + M[4] * p[1] + M[7] * p[2]) * R, z = M[2] * p[0] + M[5] * p[1] + M[8] * p[2];
          // some perto da borda, atrás do planeta e onde cobriria a etiqueta do avião
          const py = cy - R * CA, clash = Math.abs(x + 60 - cx) < 210 && y > py - 96 && y < py + 6;
          const on = z > .12 && y > 14 && y < ch * .7 && x > 20 && x < cw - 20 && CITY[focus] !== o.c && !clash;
          if (z > 0) o.b.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
          if (on !== o.on) { o.on = on; o.b.classList.toggle('on', on); }
        });
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (tex) {
          gl.useProgram(prog2);
          gl.disableVertexAttribArray(aPos); gl.disableVertexAttribArray(aS);
          gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(aQ); gl.vertexAttribPointer(aQ, 2, gl.FLOAT, false, 0, 0);
          [U2.uNight, U2.uCloud, U2.uElev].forEach((u, i) => { gl.activeTexture(gl.TEXTURE1 + i); gl.bindTexture(gl.TEXTURE_2D, ex[i]); gl.uniform1i(u, i + 1); });
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(U2.uTex, 0);
          gl.uniform3f(U2.uSun, SUN[0], SUN[1], SUN[2]); gl.uniform1f(U2.uT, time); gl.uniform1f(U2.uTx, 1 / (xk * 1024));
          gl.uniformMatrix3fv(U2.uM, false, M); gl.uniform2f(U2.uC, cx, cy); gl.uniform1f(U2.uR, R); gl.uniform1f(U2.uDpr, cv.width / cw); gl.uniform1f(U2.uH, cv.height);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          gl.disableVertexAttribArray(aQ);
        }
        gl.useProgram(prog);
        gl.uniformMatrix3fv(U.uM, false, M);
        gl.uniform2f(U.uC, cx, cy); gl.uniform2f(U.uRes, cw, ch); gl.uniform1f(U.uR, R);
        gl.uniform1f(U.uPx, dpr * clamp(R / 900, .8, 1.25)); gl.uniform1f(U.uTime, time); gl.uniform1f(U.uHead, s);
        if (mLand) { gl.uniform1f(U.uMode, 0); use(mLand); gl.drawArrays(gl.POINTS, 0, mLand.n); }
        gl.uniform1f(U.uMode, 1); use(mTrail); gl.drawArrays(gl.POINTS, 0, mTrail.n);
        gl.uniform1f(U.uMode, 2); use(mCity); gl.drawArrays(gl.POINTS, 0, mCity.n);
        if (plane) {
          // eixos do avião na tela: frente = rumo, cima = para fora do planeta, e inclina para dentro da curva
          const tn = dot(tA, n), f = norm([dot(tA, dd), -SA * tn, CA * tn]), up = [0, CA, SA], left = cross(up, f);
          const ahead = sample(PATH.T, s + .03), bank = clamp(dot(cross(tA, ahead), h) / .03 * R0 * .55, -.6, .6), cb = Math.cos(bank), sb = Math.sin(bank);
          const B = new Float32Array([f[0], f[1], f[2], left[0] * cb - up[0] * sb, left[1] * cb - up[1] * sb, left[2] * cb - up[2] * sb, up[0] * cb + left[0] * sb, up[1] * cb + left[1] * sb, up[2] * cb + left[2] * sb]);
          const S = clamp(R * .046, 30, 50), ALT = .55;
          gl.useProgram(prog3);
          gl.disableVertexAttribArray(aPos); gl.disableVertexAttribArray(aS);
          gl.bindBuffer(gl.ARRAY_BUFFER, plane.pb); gl.enableVertexAttribArray(aP3); gl.vertexAttribPointer(aP3, 3, gl.SHORT, true, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, plane.nb); gl.enableVertexAttribArray(aN3); gl.vertexAttribPointer(aN3, 4, gl.BYTE, true, 0, 0);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, plane.ib);
          gl.uniformMatrix3fv(U3.uB, false, B); gl.uniform2f(U3.uRes, cw, ch); gl.uniform2f(U3.uO, cx, cy - R * CA - CA * ALT * S);
          gl.uniform3f(U3.uUp, 0, CA, SA); gl.uniform3f(U3.uL, -.3482, .5397, .5919 + .1); gl.uniform1f(U3.uS, S); gl.uniform1f(U3.uAlt, ALT);
          gl.uniform1f(U3.uDay, tex ? clamp((dot(h, SUN) + .1) / .3) : 1);
          gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT);
          gl.uniform1f(U3.uShadow, 1); gl.drawElements(gl.TRIANGLES, plane.ni, gl.UNSIGNED_SHORT, 0);
          gl.uniform1f(U3.uShadow, 0); gl.drawElements(gl.TRIANGLES, plane.ni, gl.UNSIGNED_SHORT, 0);
          gl.disable(gl.DEPTH_TEST); gl.disableVertexAttribArray(aP3); gl.disableVertexAttribArray(aN3);
        }
      };

      size(); draw();
      if (fl) fl.classList.add('on');
      if ('ResizeObserver' in window) new ResizeObserver(() => { size(); draw(); }).observe(earth);
      else addEventListener('resize', () => { size(); draw(); });
      if (reduce) return; // movimento reduzido: fica o planeta parado sobre o Brasil

      say('Do Brasil inteiro para o mundo');
      let visible = false, raf = 0, last = 0;
      // A câmera fica exatamente sobre o avião, então ele está sempre na ponta do traço.
      // Posição e rumo vêm da rota já calculada; aqui só se avança por ela, mais devagar perto das cidades.
      const frame = now => {
        raf = 0;
        const dt = Math.min(.05, (now - last) / 1000 || 0); last = now; time += dt;
        s += dt * PATH.V[Math.floor(s / STEP) % PATH.n];
        if (s >= total) { s -= total; ev = 0; focus = -1; }
        while (ev < PATH.EV.length && PATH.EV[ev].i * STEP <= s) {
          const e = PATH.EV[ev++], c = CITY[e.c];
          focus = e.to == null && !c.br ? e.c : -1;
          if (e.to == null) { const tm = c.br ? '' : timeIn(c.tz); if (c.br) say('<b>' + c.n + '</b> · próximo embarque'); else say(flag(c.k) + '<b>' + c.n + '</b> · ' + c.v + (tm ? ' · ' + tm + ' por lá' : '') + ' <i aria-hidden="true">→</i>', c.k); }
          else say(c.br ? 'De <b>' + c.n + '</b> para <b>' + CITY[e.to].n + '</b>' : 'De volta ao Brasil: <b>' + CITY[e.to].n + '</b>');
        }
        hS = sample(PATH.P, s); dS = sample(PATH.S, s); tA = sample(PATH.T, s);
        draw();
        if (visible && !d.hidden) raf = requestAnimationFrame(frame);
      };
      const play = () => { if (!raf && visible && !d.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } };
      new IntersectionObserver(en => { visible = en[0].isIntersecting; play(); }).observe(earth);
      d.addEventListener('visibilitychange', play);
    };

    const near = new IntersectionObserver(en => {
      if (!en[0].isIntersecting) return;
      near.disconnect();
      safe('globo-init', init);
    }, { rootMargin: '120% 0px' });
    near.observe(sec);
  });

  request();
})();

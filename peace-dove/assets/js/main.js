/* Peace Dove Vistos · interações do site */
(function () {
  'use strict';

  var WA = '5561998639059';
  var $ = function (id) { return document.getElementById(id); };
  // movimento reduzido: pelo sistema ou pelo painel de acessibilidade (a11y.js)
  var reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) || (function () { try { return !!JSON.parse(localStorage.getItem('pd-a11y')).still; } catch (e) { return false; } })();
  var MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

  var store = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  };
  var ico = function (id) { return '<svg class="ico" aria-hidden="true"><use href="#' + id + '"/></svg>'; };
  var waLink = function (txt) { return 'https://wa.me/' + WA + '?text=' + encodeURIComponent(txt); };

  var toastT;
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 2600);
  }

  /* ---------- topo e menu ---------- */
  var topbar = $('topo'), burger = $('burger'), menu = $('menu');
  var onScroll = function () { topbar.classList.toggle('scrolled', window.scrollY > 10); };
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
  var setMenu = function (open) { menu.classList.toggle('open', open); burger.setAttribute('aria-expanded', String(open)); burger.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu'); };
  burger.addEventListener('click', function () { setMenu(!menu.classList.contains('open')); });
  menu.addEventListener('click', function (e) { if (e.target.closest('a')) setMenu(false); });

  var hasIO = 'IntersectionObserver' in window;
  if (hasIO) {
    var links = {};
    menu.querySelectorAll('a[href^="#"]').forEach(function (a) { links[a.getAttribute('href').slice(1)] = a; });
    var navIO = new IntersectionObserver(function (en) {
      en.forEach(function (x) {
        var a = links[x.target.id]; if (!a) return;
        if (x.isIntersecting) { menu.querySelectorAll('a.on').forEach(function (o) { o.classList.remove('on'); }); a.classList.add('on'); }
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    Object.keys(links).forEach(function (id) { var s = $(id); if (s) navIO.observe(s); });
  }

  /* ---------- revelar ao rolar ---------- */
  var reveals = document.querySelectorAll('[data-reveal]');
  if (hasIO && !reduce) {
    var rio = new IntersectionObserver(function (en) {
      en.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add('in'); rio.unobserve(x.target); } });
    }, { threshold: .12, rootMargin: '0px 0px -40px 0px' });
    reveals.forEach(function (el) { rio.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add('in'); });
  }

  $('ano').textContent = new Date().getFullYear();

  /* =========================================================
     TEMAS E PARTÍCULAS
     ========================================================= */
  // cor de fundo, destaque, cidade/fuso, hemisfério e partícula de cada destino.
  // Frases na língua local: [frase, tradução, idioma, código lang, como se lê]
  //   hi: ao escolher o destino · go: na reta final · bye: no plano pronto
  var THEME = {
    _: { bg: '#0F2747', a: '#E2C47A', fx: 'dot', ink: ['#E2C47A', '#FFFFFF'] },
    EUA: { bg: '#0B1F3F', a: '#FF7B7B', city: 'Nova York', tz: 'America/New_York', hemi: 'N', fx: 'star', ink: ['#FFFFFF', '#FF6B6B', '#8FB3FF'],
      hi: ['Welcome!', 'Boas-vindas!', 'Inglês', 'en'], go: ['Let\'s go!', 'Vamos nessa!', 'Inglês', 'en'], bye: ['Have a great trip!', 'Faça uma ótima viagem!', 'Inglês', 'en'] },
    CANADA: { bg: '#3B0F12', a: '#FF8A7A', city: 'Toronto', tz: 'America/Toronto', hemi: 'N', fx: 'maple', ink: ['#E2392F', '#FF7A6B', '#FFFFFF'],
      hi: ['Welcome · Bienvenue!', 'Boas-vindas!', 'Inglês e francês', 'en'], go: ['Allons-y!', 'Vamos lá!', 'Francês', 'fr'], bye: ['Bon voyage!', 'Boa viagem!', 'Francês', 'fr'] },
    JAPAO: { bg: '#1B1636', a: '#F7A8C8', city: 'Tóquio', tz: 'Asia/Tokyo', hemi: 'N', fx: 'petal', ink: ['#F7B7CF', '#F28DB2', '#FFE3EE'],
      hi: ['ようこそ!', 'Boas-vindas!', 'Japonês', 'ja', 'yōkoso'], go: ['行こう!', 'Vamos!', 'Japonês', 'ja', 'ikō'], bye: ['良い旅を!', 'Boa viagem!', 'Japonês', 'ja', 'yoi tabi o'] },
    AUSTRALIA: { bg: '#073B4C', a: '#FFC15E', city: 'Sydney', tz: 'Australia/Sydney', hemi: 'S', fx: 'sun', ink: ['#FFD27A', '#FFC15E', '#FFFFFF'],
      hi: ['G\'day, mate!', 'Olá, parceiro!', 'Inglês australiano', 'en-AU'], go: ['No worries, mate!', 'Relaxa, parceiro!', 'Inglês australiano', 'en-AU'], bye: ['Have a ripper trip!', 'Tenha uma viagem incrível!', 'Gíria australiana', 'en-AU'] },
    CHINA: { bg: '#3A0B0B', a: '#F5C451', city: 'Pequim', tz: 'Asia/Shanghai', hemi: 'N', fx: 'lantern', ink: ['#E23B2E', '#F5C451', '#FF7A45'],
      hi: ['欢迎!', 'Boas-vindas!', 'Mandarim', 'zh-Hans', 'huānyíng'], go: ['出发吧!', 'Partiu!', 'Mandarim', 'zh-Hans', 'chūfā ba'], bye: ['一路平安!', 'Boa viagem! Ao pé da letra, “paz por todo o caminho”.', 'Mandarim', 'zh-Hans', 'yílù píng’ān'] }
  };
  var SCOL = ['#3E6FD8', '#D94F8A', '#D98A00', '#C9522B']; // cor do ícone de cada estação
  var SEASONS = [
    { n: 'Inverno', fx: 'snow', ico: 'i-snow', ink: ['#FFFFFF', '#DCE8F8'], tip: 'Leve casaco: costuma fazer frio por lá.' },
    { n: 'Primavera', fx: 'petal', ico: 'i-flower', ink: ['#F7C6D9', '#FFFFFF', '#F9E0EA'], tip: 'Clima ameno e flores pela cidade.' },
    { n: 'Verão', fx: 'sun', ico: 'i-sun', ink: ['#FFD27A', '#FFE9B0', '#FFFFFF'], tip: 'Calor: roupas leves e protetor solar.' },
    { n: 'Outono', fx: 'leaf', ico: 'i-leaf', ink: ['#E0803A', '#C9522B', '#E8B04A'], tip: 'Dias frescos e folhas coloridas.' }
  ];
  function seasonOf(dest, ym) {
    if (!THEME[dest] || !ym || ym === 'nd') return null;
    var m = +ym.split('-')[1] - 1, i = m === 11 || m < 2 ? 0 : m < 5 ? 1 : m < 8 ? 2 : 3;
    if (THEME[dest].hemi === 'S') i = (i + 2) % 4;
    return SEASONS[i];
  }
  var rgb = function (hex) { var n = parseInt(hex.slice(1), 16); return (n >> 16) + ', ' + (n >> 8 & 255) + ', ' + (n & 255); };

  // partículas desenhadas num canvas: estrela, brilho, neve, pétala, folha, bordo, lanterna e confete
  var MAPLE = [[0, -1], [.18, -.6], [.42, -.74], [.36, -.32], [.84, -.46], [.7, -.14], [.96, .04], [.5, .2], [.56, .44], [.12, .3], [.06, .66], [.04, 1]];
  function FX(canvas) {
    var self = this;
    this.cv = canvas; this.g = canvas.getContext('2d'); this.p = []; this.bits = [];
    this.kind = 'dot'; this.ink = ['#fff']; this.on = false; this.raf = 0; this.dirty = true;
    this.loop = function () {
      self.frame();
      if (self.on || self.bits.length) self.raf = requestAnimationFrame(self.loop);
      else { self.raf = 0; self.g.clearRect(0, 0, self.w, self.h); }
    };
  }
  FX.prototype.size = function () {
    var r = this.cv.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2);
    this.w = r.width; this.h = r.height;
    this.cv.width = Math.round(r.width * d); this.cv.height = Math.round(r.height * d);
    this.g.setTransform(d, 0, 0, d, 0, 0);
  };
  FX.prototype.set = function (kind, ink) {
    if (kind === this.kind && ink === this.ink) return;
    this.kind = kind; this.ink = ink; this.dirty = true;
  };
  FX.prototype.spawn = function (p, anywhere) {
    var k = this.kind, up = k === 'sun' || k === 'lantern' || k === 'dot';
    p.k = k; p.c = this.ink[Math.random() * this.ink.length | 0];
    p.s = (k === 'lantern' ? 11 : k === 'snow' ? 3.2 : k === 'star' || k === 'sun' || k === 'dot' ? 6.5 : 10) * (.6 + Math.random() * .8);
    p.x = Math.random() * this.w;
    p.y = anywhere ? Math.random() * this.h : (up ? this.h + 24 : -24);
    p.vy = (up ? -1 : 1) * (k === 'lantern' ? .25 + Math.random() * .35 : k === 'star' || k === 'dot' ? .15 + Math.random() * .3 : k === 'snow' ? .45 + Math.random() * .6 : .5 + Math.random() * .7);
    p.vx = (Math.random() - .5) * .3;
    p.r = k === 'lantern' ? 0 : Math.random() * 6.28; p.vr = k === 'lantern' ? 0 : (Math.random() - .5) * .035;
    p.ph = Math.random() * 6.28; p.a = 0;
  };
  FX.prototype.frame = function () {
    var g = this.g, self = this;
    if (this.dirty) {
      var n = this.w < 600 ? 22 : 40; if (this.kind === 'lantern') n = Math.round(n * .45);
      this.p.length = 0; for (var i = 0; i < n; i++) { var q = {}; this.spawn(q, true); this.p.push(q); }
      this.dirty = false;
    }
    g.clearRect(0, 0, this.w, this.h);
    if (this.on) this.p.forEach(function (p) {
      var sway = p.k === 'petal' || p.k === 'leaf' || p.k === 'maple' ? .7 : .2;
      p.ph += .02; p.x += p.vx + Math.sin(p.ph) * sway; p.y += p.vy; p.r += p.vr; p.a = Math.min(1, p.a + .015);
      if (p.y > self.h + 30 || p.y < -30 || p.x < -40 || p.x > self.w + 40) self.spawn(p, false);
      var tw = p.k === 'star' || p.k === 'sun' || p.k === 'dot' ? .4 + .6 * Math.abs(Math.sin(p.ph * 1.5)) : 1;
      g.globalAlpha = p.a * tw * (p.k === 'lantern' ? .95 : .85);
      self.draw(p);
    });
    for (var j = this.bits.length - 1; j >= 0; j--) {
      var b = this.bits[j];
      b.vy += .2; b.vx *= .985; b.x += b.vx; b.y += b.vy; b.r += b.vr; b.life--;
      if (b.life <= 0 || b.y > this.h + 20) { this.bits.splice(j, 1); continue; }
      g.globalAlpha = Math.min(1, b.life / 40); this.draw(b);
    }
    g.globalAlpha = 1;
  };
  FX.prototype.draw = function (p) {
    var g = this.g, s = p.s, i;
    g.save(); g.translate(p.x, p.y); g.rotate(p.k === 'lantern' ? Math.sin(p.ph) * .12 : p.r); g.fillStyle = p.c; g.beginPath();
    switch (p.k) {
      case 'star':
        for (i = 0; i < 10; i++) { var rr = i % 2 ? s * .45 : s, an = i * Math.PI / 5 - Math.PI / 2; g.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); }
        g.closePath(); g.fill(); break;
      case 'sun': case 'dot':
        g.moveTo(0, -s); g.quadraticCurveTo(0, 0, s, 0); g.quadraticCurveTo(0, 0, 0, s); g.quadraticCurveTo(0, 0, -s, 0); g.quadraticCurveTo(0, 0, 0, -s); g.fill(); break;
      case 'snow':
        g.arc(0, 0, s, 0, 6.283); g.fill(); break;
      case 'petal':
        g.moveTo(0, -s); g.bezierCurveTo(s * .9, -s * .7, s * .7, s * .6, 0, s); g.bezierCurveTo(-s * .7, s * .6, -s * .9, -s * .7, 0, -s); g.fill(); break;
      case 'leaf':
        g.ellipse(0, 0, s * .45, s, 0, 0, 6.283); g.fill();
        g.strokeStyle = 'rgba(0,0,0,.2)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, -s); g.lineTo(0, s); g.stroke(); break;
      case 'maple':
        MAPLE.forEach(function (pt) { g.lineTo(pt[0] * s, pt[1] * s); });
        for (i = MAPLE.length - 1; i >= 0; i--) g.lineTo(-MAPLE[i][0] * s, MAPLE[i][1] * s);
        g.closePath(); g.fill(); break;
      case 'lantern':
        var gl = g.createRadialGradient(0, 0, 0, 0, 0, s * 2.6);
        gl.addColorStop(0, 'rgba(255,170,80,.45)'); gl.addColorStop(1, 'rgba(255,170,80,0)');
        g.fillStyle = gl; g.fillRect(-s * 2.6, -s * 2.6, s * 5.2, s * 5.2);
        g.fillStyle = p.c; g.beginPath(); g.ellipse(0, 0, s * .8, s, 0, 0, 6.283); g.fill();
        g.fillStyle = '#F5C451'; g.fillRect(-s * .45, -s * 1.12, s * .9, s * .24); g.fillRect(-s * .45, s * .88, s * .9, s * .24); break;
      case 'confetti':
        g.fillRect(-s / 2, -s / 4, s, s / 2); break;
    }
    g.restore();
  };
  FX.prototype.start = function () {
    if (reduce) return;
    this.size(); this.on = true;
    if (!this.raf) this.raf = requestAnimationFrame(this.loop);
  };
  FX.prototype.stop = function () { this.on = false; };
  FX.prototype.confetti = function (ink) {
    if (reduce) return;
    this.size();
    for (var i = 0; i < 110; i++) this.bits.push({ k: 'confetti', c: ink[i % ink.length], s: 7 + Math.random() * 6, x: this.w / 2 + (Math.random() - .5) * 80, y: this.h * .3, vx: (Math.random() - .5) * 16, vy: -5 - Math.random() * 9, r: Math.random() * 6, vr: (Math.random() - .5) * .3, life: 120 + Math.random() * 60, ph: 0 });
    if (!this.raf) this.raf = requestAnimationFrame(this.loop);
  };
  // estouro pequeno no ponto do clique, com a partícula do tema
  FX.prototype.burst = function (x, y) {
    if (reduce) return;
    if (!this.w) this.size();
    var k = this.kind === 'lantern' || this.kind === 'dot' ? 'sun' : this.kind;
    for (var i = 0; i < 18; i++) {
      var an = Math.random() * 6.28, sp = 2 + Math.random() * 5;
      this.bits.push({ k: k, c: this.ink[i % this.ink.length], s: 4 + Math.random() * 4, x: x, y: y, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp - 2.5, r: Math.random() * 6, vr: (Math.random() - .5) * .3, life: 45 + Math.random() * 30, ph: 0 });
    }
    if (!this.raf) this.raf = requestAnimationFrame(this.loop);
  };

  // texto letra a letra (cada letra entra com atraso); o leitor de tela lê a frase inteira
  function letters(txt) {
    var i = 0;
    return '<span class="sr">' + esc(txt) + '</span><span aria-hidden="true">' + txt.split(' ').map(function (w) {
      return '<span class="w">' + Array.from(w).map(function (c) { return '<span class="ch" style="--i:' + (i++) + '">' + esc(c) + '</span>'; }).join('') + '</span>';
    }).join(' ') + '</span>';
  }
  // caixinha de tradução de uma frase local
  function trHTML(ph) {
    return '<span class="tr__lang">' + ico('i-globe') + esc(ph[2]) + '</span><span class="tr__pt">' + esc(ph[1]) + '</span>' +
      (ph[4] ? '<span class="tr__read">lê-se <i>' + esc(ph[4]) + '</i></span>' : '');
  }
  // letreiro de aeroporto: as letras giram até parar no código
  var AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  function flap(el, txt) {
    if (el.dataset.v === txt) return;
    el.dataset.v = txt; clearInterval(el._f);
    if (reduce || txt === '???') { el.textContent = txt; return; }
    var n = 0, end = 4 + txt.length * 3;
    el._f = setInterval(function () {
      n++; var out = '';
      for (var i = 0; i < txt.length; i++) out += n > 4 + i * 3 ? txt[i] : AZ[Math.random() * 26 | 0];
      el.textContent = out;
      if (n >= end) clearInterval(el._f);
    }, 45);
  }
  // inclinação 3D que segue o mouse (só com mouse de verdade)
  var canHover = !!(window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches);
  function tilt(el, max) {
    if (!canHover || reduce) return;
    el.addEventListener('pointermove', function (e) {
      var r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      el.style.setProperty('--rx', ((.5 - y) * max).toFixed(2) + 'deg');
      el.style.setProperty('--ry', ((x - .5) * max).toFixed(2) + 'deg');
      el.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
      el.style.setProperty('--my', (y * 100).toFixed(1) + '%');
      el.classList.add('tilt');
    });
    el.addEventListener('pointerleave', function () {
      el.classList.remove('tilt');
      ['--rx', '--ry', '--mx', '--my'].forEach(function (p) { el.style.removeProperty(p); });
    });
  }

  // aplica cor, foto e partículas de um destino num elemento com .scene
  function paint(el, photo, fx, key, kind, ink) {
    var t = THEME[key] || THEME._;
    el.style.setProperty('--t-bg', t.bg); el.style.setProperty('--t-rgb', rgb(t.bg)); el.style.setProperty('--t-a', t.a);
    var k = THEME[key] ? key : '';
    if (photo.dataset.k !== k) {
      photo.dataset.k = k; photo.classList.remove('on');
      if (k) {
        var url = 'assets/img/destinos/' + k.toLowerCase() + '.webp', im = new Image();
        im.onload = function () { if (photo.dataset.k === k) { photo.style.backgroundImage = 'url(' + url + ')'; photo.classList.add('on'); } };
        im.src = url;
      }
    }
    fx.set(kind || t.fx, ink || t.ink);
  }
  var cityTime = function (t) { try { return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: t.tz }).format(new Date()); } catch (e) { return ''; } };

  /* =========================================================
     CHECK-IN
     ========================================================= */
  var DEST = {
    EUA: { n: 'Estados Unidos', c: 'EUA' },
    CANADA: { n: 'Canadá', c: 'CAN' },
    JAPAO: { n: 'Japão', c: 'JPN' },
    AUSTRALIA: { n: 'Austrália', c: 'AUS' },
    CHINA: { n: 'China', c: 'CHN' }
  };
  var NA = { EUA: 'nos', CANADA: 'no', JAPAO: 'no', AUSTRALIA: 'na', CHINA: 'na' };
  // [valor, rótulo, detalhe, ícone]
  var OPTS = {
    dest: [
      ['EUA', 'Estados Unidos', 'Nossa especialidade', 'i-globe'],
      ['CANADA', 'Canadá', 'Visto ou eTA', 'i-globe'],
      ['JAPAO', 'Japão', 'Turismo sem visto', 'i-globe'],
      ['AUSTRALIA', 'Austrália', 'Visto de visitante', 'i-globe'],
      ['CHINA', 'China', 'Viagens curtas e vistos', 'i-globe']
    ],
    motivo: [
      ['tur', 'Turismo, negócios ou família', 'Férias, reuniões, eventos, visitas', 'i-sun'],
      ['est', 'Estudo', 'Curso, intercâmbio, faculdade', 'i-cap'],
      ['trab', 'Trabalho', 'Emprego ou contrato', 'i-tool']
    ],
    hist: [
      ['nunca', 'Nunca tive', 'Vai ser o meu primeiro visto', 'i-new'],
      ['valido', 'Tenho e está válido', 'Ainda dentro da validade', 'i-ok'],
      ['vencido', 'Tive, mas venceu', 'Quero renovar', 'i-refresh'],
      ['negado', 'Já tive um pedido negado', 'Quero tentar de novo', 'i-no']
    ],
    venc: [
      ['menos', 'Há menos de 12 meses', 'Venceu recentemente', 'i-cal'],
      ['mais', 'Há mais de 12 meses', 'Faz um tempo', 'i-cal'],
      ['nl', 'Não lembro', 'A gente confere com você', 'i-q']
    ],
    eta: [
      ['sim', 'Sim', 'Tenho um desses vistos', 'i-ok'],
      ['nao', 'Não', 'Nenhum dos dois', 'i-no']
    ],
    pass: [
      ['valido', 'Está válido', 'Sem previsão de vencer', 'i-ok'],
      ['vence', 'Vence nos próximos meses', 'Perto do vencimento', 'i-cal'],
      ['vencido', 'Venceu ou não tenho', 'Preciso tirar um novo', 'i-no'],
      ['ns', 'Não sei', 'Vou conferir depois', 'i-q']
    ],
    grupo: [
      ['so', 'Só eu', 'Viagem individual', 'i-user'],
      ['casal', 'Em casal', 'Duas pessoas', 'i-couple'],
      ['fam', 'Em família', 'Com crianças ou parentes', 'i-family'],
      ['grupo', 'Em grupo ou empresa', 'Amigos ou colegas', 'i-group']
    ]
  };
  var label = function (key, v) {
    var o = (OPTS[key] || []).filter(function (x) { return x[0] === v; })[0];
    return o ? o[1] : '';
  };
  var cat = function () { return S.motivo === 'est' ? 'est' : S.motivo === 'trab' ? 'trab' : 'tur'; };
  var mesTxt = function (v) {
    if (!v) return '';
    if (v === 'nd') return 'Data em aberto';
    var p = v.split('-'); return MES[+p[1] - 1] + ' de ' + p[0];
  };

  var S = {}, idx = 0, ci = $('checkin'), stage = $('ci-stage');

  function flow() {
    var f = ['dest', 'motivo'];
    if (S.dest === 'EUA') { f.push('hist'); if (S.hist === 'vencido') f.push('venc'); }
    if (S.dest === 'CANADA' && cat() === 'tur') f.push('eta');
    f.push('pass', 'grupo', 'quando', 'contato');
    return f;
  }
  var answered = function (id) {
    if (id === 'contato') return !!S.nome;
    return S[id] !== undefined;
  };

  function stepDef(id) {
    var d = DEST[S.dest] ? DEST[S.dest].n : '';
    switch (id) {
      case 'dest': return { t: 'Para onde você quer ir?', s: 'Escolha o destino da viagem.' };
      case 'motivo': return { t: 'O que você vai fazer ' + NA[S.dest] + ' ' + d + '?', s: S.dest === 'EUA' ? 'Turismo, negócios e visita à família usam o mesmo visto, o B1/B2.' : 'O tipo de visto depende do motivo da viagem.' };
      case 'hist': return { t: 'Você já teve visto americano?', s: 'Isso define se é primeiro visto, renovação ou um novo pedido.' };
      case 'venc': return { t: 'Seu visto venceu há quanto tempo?', s: 'Vistos vencidos há pouco tempo podem ter dispensa de entrevista.' };
      case 'eta': return { t: 'Você tem visto americano válido ou teve visto canadense nos últimos 10 anos?', s: 'Se tiver, pode ser que você só precise da eTA, uma autorização eletrônica.' };
      case 'pass': return { t: 'E o seu passaporte?', s: 'Sem passaporte válido, o processo do visto não anda.' };
      case 'grupo': return { t: 'Quem vai viajar?', s: 'Cada viajante precisa dos próprios documentos, inclusive as crianças.' };
      case 'quando': return { t: 'Quando você quer embarcar?', s: 'Com a data, montamos um cronograma até o embarque.' };
      case 'contato': return { t: 'Por último: como podemos te chamar?', s: 'Seu plano fica pronto na próxima tela.' };
    }
  }

  function optsHTML(key) {
    return '<div class="opts">' + OPTS[key].map(function (o, i) {
      return '<button class="opt' + (S[key] === o[0] ? ' on' : '') + '" type="button" data-k="' + key + '" data-v="' + o[0] + '" style="--i:' + i + '"><span class="opt__ico">' + ico(o[3]) + '</span><span><b>' + o[1] + '</b><small>' + o[2] + '</small></span></button>';
    }).join('') + '</div>';
  }
  // embarque: abas de ano (deste ano até daqui a 3) e os 12 meses com a estação no destino
  var ANOS = 3, moYear = 0;
  function monthsHTML() {
    var y0 = new Date().getFullYear(), h = '<div class="years" role="group" aria-label="Ano da viagem">';
    if (!moYear) moYear = S.quando && S.quando !== 'nd' ? +S.quando.split('-')[0] : y0;
    for (var y = y0; y <= y0 + ANOS; y++) h += '<button class="yr' + (y === moYear ? ' on' : '') + '" type="button" data-y="' + y + '" aria-pressed="' + (y === moYear) + '">' + y + '</button>';
    h += '</div><div class="months" id="months">' + monthGrid() + '</div>';
    h += '<button class="mo mo--nd' + (S.quando === 'nd' ? ' on' : '') + '" type="button" data-k="quando" data-v="nd">' + ico('i-q') + '<b>Ainda não sei</b></button>';
    if (THEME[S.dest]) h += '<p class="mo__legend">' + SEASONS.map(function (s, i) { return '<span style="--c:' + SCOL[i] + '">' + ico(s.ico) + s.n + '</span>'; }).join('') + '<em>estação em ' + THEME[S.dest].city + '</em></p>';
    return h;
  }
  function monthGrid() {
    var now = new Date(), h = '';
    for (var m = 0; m < 12; m++) {
      var v = moYear + '-' + String(m + 1).padStart(2, '0');
      var past = moYear === now.getFullYear() && m < now.getMonth(), se = seasonOf(S.dest, v), si = SEASONS.indexOf(se);
      h += '<button class="mo' + (S.quando === v ? ' on' : '') + '" type="button" data-k="quando" data-v="' + v + '" style="--i:' + m + (se ? ';--c:' + SCOL[si] : '') + '"' + (past ? ' disabled' : '') + ' aria-label="' + MES[m] + ' de ' + moYear + (se ? ', ' + se.n.toLowerCase() + ' no destino' : '') + '">' +
        '<b>' + MES[m].slice(0, 3) + '</b><small>' + (past ? 'Já passou' : se ? se.n : moYear) + '</small>' + (se && !past ? ico(se.ico) : '') + '</button>';
    }
    return h;
  }

  function render() {
    var f = flow();
    if (idx >= f.length) return showResult();
    var id = f[idx], def = stepDef(id), body = '';
    ci.classList.remove('is-result');
    scene(); vibe(); paxAndWhen();
    if (OPTS[id] && id !== 'dest') body = optsHTML(id);
    if (id === 'dest') body = optsHTML('dest');
    if (id === 'quando') { moYear = 0; body = monthsHTML(); }
    if (id === 'grupo' && (S.grupo === 'fam' || S.grupo === 'grupo')) body += countHTML();
    if (id === 'contato') body = '<form class="form" data-form="contato" novalidate><div class="field"><label for="f-nome">Seu nome</label><input id="f-nome" name="nome" type="text" autocomplete="name" required placeholder="Nome e sobrenome" value="' + esc(S.nome || '') + '"></div><div class="field"><label for="f-cidade">Sua cidade <small>(opcional)</small></label><input id="f-cidade" name="cidade" type="text" autocomplete="address-level2" placeholder="Onde você mora" value="' + esc(S.cidade || '') + '"></div><p class="form__err" id="f-err" role="alert" hidden>Conta pra gente o seu nome para montarmos o plano.</p><button class="btn btn--gold" type="submit">Ver meu plano de viagem ' + ico('i-arrow') + '</button><p class="privacy">Seus dados ficam só neste aparelho até você decidir enviar pelo WhatsApp. <a href="privacidade.html" target="_blank" rel="noopener">Política de privacidade</a></p></form>';

    stage.dataset.dir = dir;
    stage.innerHTML = '<div class="qs"><p class="qs__n">Passo ' + (idx + 1) + ' de ' + f.length + '</p><h2 id="ci-title" tabindex="-1">' + esc(def.t) + '</h2><p class="qs__sub">' + esc(def.s) + '</p>' + body + '</div>';
    $('ci-count').textContent = 'Passo ' + (idx + 1) + ' de ' + f.length;
    progress(idx / f.length);
    $('ci-back').disabled = idx === 0;
    stage.closest('.ci__body').scrollTop = 0;
    var first = stage.querySelector('input');
    if (first && window.innerWidth > 960) first.focus(); else $('ci-title').focus({ preventScroll: true });
  }

  function countHTML() {
    if (!S.qtd || S.qtd < 2) S.qtd = S.grupo === 'fam' ? 3 : 4;
    return '<div class="count"><span class="count__lbl">Quantas pessoas?</span><div class="count__ctl"><button type="button" data-c="-1" aria-label="Menos uma pessoa">−</button><output id="f-qtd">' + S.qtd + '</output><button type="button" data-c="1" aria-label="Mais uma pessoa">+</button></div><button class="btn btn--navy btn--sm" type="button" data-next>Continuar ' + ico('i-arrow') + '</button></div>';
  }

  function progress(p) {
    $('ci-fill').style.width = (p * 100) + '%';
    var track = document.querySelector('.ci__track');
    $('ci-plane').style.left = (20 + track.offsetWidth * p) + 'px';
  }

  var dir = 1;
  function next() { idx++; dir = 1; render(); }

  stage.addEventListener('click', function (e) {
    var yb = e.target.closest('[data-y]');
    if (yb) {
      moYear = +yb.dataset.y;
      stage.querySelectorAll('[data-y]').forEach(function (x) { x.classList.toggle('on', x === yb); x.setAttribute('aria-pressed', String(x === yb)); });
      $('months').innerHTML = monthGrid();
      return;
    }
    var b = e.target.closest('[data-k]');
    if (b) {
      var k = b.dataset.k, v = b.dataset.v, prev = S[k];
      S[k] = v;
      if (k === 'dest' && prev !== v) { delete S.motivo; delete S.hist; delete S.venc; delete S.eta; }
      if (k === 'hist' && v !== 'vencido') delete S.venc;
      if (k === 'motivo' && cat() !== 'tur') delete S.eta;
      if (k === 'grupo') { S.qtd = v === 'so' ? 1 : v === 'casal' ? 2 : (prev === v ? S.qtd : 0); }
      stage.querySelectorAll('[data-k="' + k + '"]').forEach(function (x) { x.classList.toggle('on', x === b); });
      b.classList.add('pick');
      var askCount = k === 'grupo' && (v === 'fam' || v === 'grupo');
      updatePass(k);
      onAnswer(k, v);
      var br = b.getBoundingClientRect(), cr = ciFX.cv.getBoundingClientRect();
      var bx = e.clientX || br.left + br.width / 2, by = e.clientY || br.top + br.height / 2;
      ciFX.burst(bx - cr.left, by - cr.top);
      if (!askCount) addStamp(k);
      if (askCount) {
        var old = stage.querySelector('.count'); if (old) old.remove();
        stage.querySelector('.qs').insertAdjacentHTML('beforeend', countHTML());
        updatePass('grupo');
        return;
      }
      setTimeout(next, reduce ? 0 : 320);
      return;
    }
    var c = e.target.closest('[data-c]');
    if (c) { S.qtd = Math.max(2, Math.min(30, (S.qtd || 2) + +c.dataset.c)); $('f-qtd').textContent = S.qtd; updatePass('grupo'); vibe(); paxAndWhen(); return; }
    if (e.target.closest('[data-next]')) { addStamp('grupo'); next(); }
  });

  stage.addEventListener('submit', function (e) {
    e.preventDefault();
    var form = e.target, kind = form.dataset.form;
    if (kind === 'contato') {
      var nome = form.nome.value.trim();
      if (!nome) { form.nome.setAttribute('aria-invalid', 'true'); $('f-err').hidden = false; form.nome.focus(); return; }
      S.nome = nome; S.cidade = form.cidade.value.trim();
      updatePass('nome'); updatePass('cidade');
      next();
    }
  });
  stage.addEventListener('input', function (e) {
    if (e.target.name === 'nome') { e.target.removeAttribute('aria-invalid'); $('f-err').hidden = true; S.nome = e.target.value.trim(); updatePass('nome'); }
    if (e.target.name === 'cidade') { S.cidade = e.target.value.trim(); updatePass('cidade'); }
  });

  $('ci-back').addEventListener('click', function () {
    if (ci.classList.contains('is-result')) { idx = flow().length - 1; render(); return; }
    if (idx > 0) { idx--; dir = -1; render(); }
  });

  /* ---------- cartão de embarque ---------- */
  var ROWS = [['nome', 'Passageiro'], ['motivo', 'Motivo'], ['visto', 'Visto'], ['pass', 'Passaporte'], ['grupo', 'Viajantes'], ['quando', 'Embarque']];
  function rowVal(k) {
    if (k === 'nome') return S.nome || '';
    if (k === 'motivo') return label('motivo', S.motivo);
    if (k === 'visto') {
      if (S.dest === 'EUA' && S.hist) return label('hist', S.hist) + (S.venc ? ' · ' + label('venc', S.venc).toLowerCase() : '');
      if (S.dest === 'CANADA' && S.eta) return S.eta === 'sim' ? 'Tem visto que vale para a eTA' : 'Sem visto americano ou canadense';
      return '';
    }
    if (k === 'pass') return label('pass', S.pass);
    if (k === 'grupo') return S.grupo ? label('grupo', S.grupo) + (S.qtd > 1 ? ' · ' + S.qtd + ' pessoas' : '') : '';
    if (k === 'quando') { var m = mesTxt(S.quando); return m ? m.charAt(0).toUpperCase() + m.slice(1) : ''; }
    return '';
  }
  function buildPass() {
    $('pass-rows').innerHTML = ROWS.map(function (r) {
      var v = rowVal(r[0]);
      return '<div><dt>' + r[1] + '</dt><dd id="pr-' + r[0] + '"' + (v ? '' : ' class="empty"') + '>' + (v ? esc(v) : '—') + '</dd></div>';
    }).join('');
    var d = DEST[S.dest];
    flap($('pass-to'), d ? d.c : '???');
    $('pass-dest').textContent = d ? d.n : 'Destino';
    $('pass-city').textContent = S.cidade || 'Sua cidade';
  }
  function updatePass(k) {
    if (k === 'dest' || k === 'cidade') { buildPass(); return; }
    var map = { hist: 'visto', venc: 'visto', eta: 'visto' };
    var row = map[k] || k, dd = $('pr-' + row);
    if (!dd) return;
    var v = rowVal(row);
    dd.textContent = v || '—'; dd.classList.toggle('empty', !v);
    dd.classList.remove('fresh'); void dd.offsetWidth; dd.classList.add('fresh');
  }

  var STAMP = {
    dest: function () { return [DEST[S.dest].c, 'Destino']; },
    motivo: function () { return [{ tur: 'Viagem', est: 'Estudo', trab: 'Trabalho' }[S.motivo], 'Motivo']; },
    hist: function () { return [S.hist === 'nunca' ? '1º visto' : S.hist === 'valido' ? 'Válido' : S.hist === 'vencido' ? 'Renovar' : 'Novo pedido', 'Visto']; },
    eta: function () { return [S.eta === 'sim' ? 'eTA' : 'Visto', 'Canadá']; },
    pass: function () { return ['Passaporte', S.pass === 'valido' ? 'OK' : 'Conferir']; },
    grupo: function () { return [S.qtd > 1 ? S.qtd + ' pax' : '1 pax', 'Viajantes']; },
    quando: function () { var p = S.quando.split('-'); return S.quando === 'nd' ? ['Em aberto', 'Embarque'] : [MES[+p[1] - 1].slice(0, 3) + ' ' + p[0], 'Embarque']; }
  };
  var INKS = ['#1F7A4F', '#24508A', '#B4483A', '#9A7420'];
  var SLOTS = [[0, 6, -10], [88, 0, 7], [176, 10, -4]];
  var stampN = 0;
  function addStamp(k, big) {
    if (!STAMP[k] && !big) return;
    var box = $('pass-stamps'), txt = big || STAMP[k]();
    var el = document.createElement('span');
    var slot = SLOTS[stampN % SLOTS.length];
    el.className = 'pstamp' + (stampN % 2 ? ' pstamp--rect' : '');
    el.style.cssText = 'left:' + slot[0] + 'px;top:' + slot[1] + 'px;--r:' + slot[2] + 'deg;color:' + INKS[stampN % INKS.length];
    el.innerHTML = esc(txt[0]) + '<br>' + esc(txt[1]);
    var olds = box.querySelectorAll('.pstamp');
    if (olds.length >= SLOTS.length) olds[0].remove();
    box.appendChild(el); stampN++;
  }
  function resetStamps() { $('pass-stamps').innerHTML = ''; stampN = 0; }

  /* ---------- cena do check-in: muda com cada resposta ---------- */
  var ciFX = new FX($('ci-fx'));
  var MODE = { tur: ['i-sun', 'Modo férias'], est: ['i-cap', 'Modo intercâmbio'], trab: ['i-tool', 'Modo carreira'] };
  var REACT = {
    motivo: { tur: 'Modo férias ativado!', est: 'Bora estudar fora!', trab: 'Nova carreira à vista!' },
    hist: { nunca: 'Primeiro visto, que emoção!', valido: 'Meio caminho andado!', vencido: 'Bora renovar!', negado: 'Dessa vez vai!' },
    venc: { menos: 'Boa notícia à vista!', mais: 'Anotado!', nl: 'A gente confere!' },
    eta: { sim: 'Pode ser só a eTA!', nao: 'Sem problema!' },
    pass: { valido: 'Passaporte em dia!', vence: 'De olho nele!', vencido: 'A gente resolve!', ns: 'Depois a gente vê!' },
    grupo: { so: 'Viagem solo!', casal: 'A dois é melhor!', fam: 'Viagem em família!', grupo: 'Quanto mais, melhor!' }
  };
  function scene() {
    var t = THEME[S.dest], se = seasonOf(S.dest, S.quando), kind, ink;
    if (t && se) {
      kind = se.fx; ink = se.ink;
      if (se.fx === 'leaf' && S.dest === 'CANADA') { kind = 'maple'; ink = t.ink; }
      if (se.fx === 'petal' && S.dest === 'JAPAO') ink = t.ink;
    }
    paint(ci, $('ci-photo'), ciFX, S.dest, kind, ink);
    $('ci-motif').querySelector('use').setAttribute('href', '#' + (MODE[S.motivo] ? MODE[S.motivo][0] : 'i-plane'));
  }
  var chipsHTML = '';
  function vibe(final) {
    var t = THEME[S.dest], se = seasonOf(S.dest, S.quando), hi = $('vibe-hi'), tr = $('vibe-tr');
    var step = flow()[idx], ph = t ? (final ? t.bye : step === 'quando' || step === 'contato' ? t.go : t.hi) : null;
    var txt = ph ? ph[0] : 'Bora viajar?';
    if (hi.dataset.t !== txt) {
      hi.dataset.t = txt; hi.innerHTML = letters(txt);
      if (ph) hi.setAttribute('lang', ph[3]); else hi.removeAttribute('lang');
      tr.hidden = !ph; tr.innerHTML = ph ? trHTML(ph) : '';
    }
    var c = [];
    if (t) c.push(ico('i-clock') + esc(cityTime(t)) + ' agora em ' + t.city);
    if (MODE[S.motivo]) c.push(ico(MODE[S.motivo][0]) + MODE[S.motivo][1]);
    if (S.grupo) { var g = OPTS.grupo.filter(function (o) { return o[0] === S.grupo; })[0]; c.push(ico(g[3]) + g[1] + (S.qtd > 2 ? ' · ' + S.qtd : '')); }
    if (se) c.push(ico(se.ico) + se.n + ' em ' + t.city);
    var h = c.map(function (x) { return '<span>' + x + '</span>'; }).join('');
    if (h !== chipsHTML) { $('vibe-chips').innerHTML = h; chipsHTML = h; }
    $('vibe-tip').hidden = !se; if (se) $('vibe-tip').textContent = se.tip;
  }
  function react(k, v) {
    var txt, h;
    if (k === 'dest') { var ph = THEME[v] && THEME[v].hi; if (ph) { txt = ph[0]; h = '<span lang="' + ph[3] + '">' + esc(ph[0]) + '</span><small>' + esc(ph[1]) + '</small>'; } }
    else if (k === 'quando') { var se = seasonOf(S.dest, v); txt = se ? se.n + ' em ' + THEME[S.dest].city + '!' : 'Sem pressa!'; }
    else txt = REACT[k] && REACT[k][v];
    if (!txt) return;
    var r = $('ci-react'), w = document.querySelector('.ci__progress').offsetWidth;
    if (h) r.innerHTML = h; else r.textContent = txt;
    r.style.left = Math.max(90, Math.min(w - 90, parseFloat($('ci-plane').style.left) || 20)) + 'px';
    r.classList.remove('on'); void r.offsetWidth; r.classList.add('on');
  }
  function whoosh() { var el = $('ci-whoosh'); el.classList.remove('go'); void el.getBoundingClientRect(); if (!reduce) el.classList.add('go'); }
  function paxAndWhen() {
    var n = S.grupo ? (S.qtd || 1) : 0, box = $('pass-pax'), h = '';
    for (var i = 0; i < Math.min(n, 6); i++) h += '<i style="--i:' + i + '">' + ico('i-user') + '</i>';
    if (n > 6) h += '<b>+' + (n - 6) + '</b>';
    if (box.dataset.n !== String(n)) { box.innerHTML = h; box.dataset.n = n; }
    var when = 'Peace Dove';
    if (S.quando && S.quando !== 'nd') {
      var p = S.quando.split('-'), days = Math.round((new Date(+p[0], +p[1] - 1, 15) - new Date()) / 864e5);
      when = days > 120 ? 'Em ' + Math.round(days / 30.4) + ' meses' : days > 1 ? 'Em ' + days + ' dias' : 'Embarque já!';
    }
    $('pass-when').textContent = when;
  }
  function onAnswer(k, v) {
    scene(); vibe(); paxAndWhen(); react(k, v);
    if (k === 'dest') { whoosh(); shine(); }
  }
  function shine() { var p = $('pass'); p.classList.remove('shine'); void p.offsetWidth; if (!reduce) p.classList.add('shine'); }
  tilt($('pass'), 7);

  /* ---------- resultado ---------- */
  var TXT = {
    EUA: {
      est: ['info', 'Visto F-1', 'Estudante', 'Você precisa do visto de estudante.', 'Para estudar nos EUA é preciso o visto de estudante, como o F-1, depois de ser aceito pela escola e receber o formulário I-20.', 'Visto de estudante (F-1)', 'visa'],
      trab: ['info', 'Visto de trabalho', 'Específico', 'Você precisa de um visto de trabalho.', 'Trabalhar nos EUA exige um visto específico, que depende do tipo de trabalho e, em geral, de um empregador americano. Avaliamos o seu caso.', 'Visto de trabalho', 'visa']
    },
    CANADA: {
      tur_sim: ['ok', 'eTA', 'Autorização eletrônica', 'Você pode viajar só com a eTA.', 'Como você tem visto americano válido ou teve visto canadense nos últimos 10 anos, para ir de avião basta a eTA, uma autorização eletrônica feita online. A gente faz o pedido com você.', 'eTA do Canadá', 'eta'],
      tur_nao: ['info', 'Visto', 'De visitante', 'Você precisa do visto de visitante.', 'Sem visto americano válido e sem visto canadense nos últimos 10 anos, é preciso pedir o visto de visitante do Canadá, com formulário online e coleta de biometria.', 'Visto de visitante do Canadá', 'other'],
      est: ['info', 'Study permit', 'Estudo', 'Você precisa da permissão de estudo.', 'Para estudar no Canadá por mais de seis meses é preciso a permissão de estudo, depois de ser aceito por uma instituição. Cursos curtos podem ter regras diferentes.', 'Permissão de estudo do Canadá', 'other'],
      trab: ['info', 'Work permit', 'Trabalho', 'Você precisa da permissão de trabalho.', 'Trabalhar no Canadá exige uma permissão de trabalho, que normalmente depende de uma oferta de emprego. Avaliamos as opções para o seu perfil.', 'Permissão de trabalho do Canadá', 'other']
    },
    AUSTRALIA: {
      tur: ['info', 'Visto', 'De visitante', 'Você precisa do visto de visitante.', 'Para turismo, negócios ou visita à família, o brasileiro precisa do visto de visitante da Austrália (subclasse 600), pedido online, com documentos financeiros e, em alguns casos, coleta de biometria. A gente monta o pedido com você.', 'Visto de visitante da Austrália', 'other'],
      est: ['info', 'Visto', 'De estudante', 'Você precisa do visto de estudante.', 'Para estudar na Austrália é preciso o visto de estudante (subclasse 500), depois de ser aceito por uma instituição registrada. Ajudamos com o pedido e os documentos.', 'Visto de estudante da Austrália', 'other'],
      trab: ['info', 'Visto', 'De trabalho', 'Você precisa de um visto de trabalho.', 'Trabalhar na Austrália exige um visto específico, que normalmente depende de uma oferta de emprego ou de uma avaliação de qualificação. Avaliamos as opções para o seu perfil.', 'Visto de trabalho da Austrália', 'other']
    },
    CHINA: {
      tur: ['ok', 'Sem visto', 'Até 30 dias', 'Para viagens de até 30 dias, você pode ir sem visto.', 'Brasileiros podem entrar na China sem visto por até 30 dias, para turismo, negócios, visita a família ou amigos, intercâmbio e trânsito. A liberação é temporária e vale até 31 de dezembro de 2026. Para ficar mais de 30 dias, é preciso visto.', 'Orientação de viagem para a China', 'free'],
      est: ['info', 'Visto', 'De estudante', 'Você precisa de visto para estudar.', 'Para estudar na China é preciso o visto de estudante (X1 ou X2, conforme a duração do curso), com a carta de admissão da instituição.', 'Visto de estudante da China', 'other'],
      trab: ['info', 'Visto', 'De trabalho', 'Você precisa de visto para trabalhar.', 'Trabalhar na China exige o visto de trabalho (Z), que depende de uma autorização emitida a pedido do empregador.', 'Visto de trabalho da China', 'other']
    },
    JAPAO: {
      tur: ['ok', 'Sem visto', 'Até 90 dias', 'Para esta viagem, você não precisa de visto.', 'Brasileiros podem visitar o Japão a turismo por até 90 dias sem visto, e a isenção foi prorrogada até 2029. Ajudamos a organizar os documentos da viagem.', 'Orientação de viagem para o Japão', 'free'],
      est: ['info', 'Visto', 'De estudante', 'Você precisa de visto para estudar.', 'Para estudar no Japão é preciso visto, que normalmente depende de um Certificado de Elegibilidade emitido no Japão a pedido da escola.', 'Visto de estudante do Japão', 'other'],
      trab: ['info', 'Visto', 'De trabalho', 'Você precisa de visto para trabalhar.', 'Trabalhar no Japão exige visto, que normalmente depende de um Certificado de Elegibilidade emitido a pedido do empregador.', 'Visto de trabalho do Japão', 'other']
    }
  };
  var EUA_TUR = {
    nunca: ['info', 'B1/B2', 'Necessário', 'Você precisa do visto americano B1/B2.', 'Para turismo, negócios ou visita à família nos EUA, o brasileiro precisa do visto B1/B2, com o formulário DS-160 e entrevista no consulado. Primeiro visto sempre passa por entrevista. Essa é a nossa especialidade.', 'Primeiro visto americano', 'visa'],
    valido: ['ok', 'Visto', 'Válido', 'Seu visto americano ainda vale.', 'Com o visto B1/B2 válido você não precisa de um novo pedido. Confira se ele continua válido até a data da viagem e se o passaporte está em dia. Se ele vencer antes do embarque, já dá para planejar a renovação.', 'Conferência de visto e passaporte', 'valid'],
    menos: ['ok', 'Renovação', 'Pode ser sem entrevista', 'Você pode ter direito a renovar sem entrevista.', 'Pelas suas respostas, você pode se enquadrar na dispensa de entrevista. Ainda conferimos critérios de idade e o histórico completo antes de qualquer pagamento. A decisão final é do consulado, que pode chamar qualquer pessoa para entrevista.', 'Renovação sem entrevista', 'renov'],
    mais: ['info', 'Renovação', 'Com entrevista', 'Sua renovação vai precisar de entrevista.', 'Vistos vencidos há mais de 12 meses exigem entrevista. Sem problema: a gente prepara você para a entrevista do começo ao fim.', 'Renovação de visto', 'visa'],
    nl: ['info', 'Renovação', 'A confirmar', 'Vamos descobrir o melhor caminho para renovar.', 'Se o visto venceu há menos de 12 meses, você pode ter direito à dispensa de entrevista. Se faz mais tempo, a entrevista é obrigatória. A gente confere a data com você.', 'Renovação de visto', 'visa'],
    negado: ['warn', 'Novo pedido', 'Com entrevista', 'Uma negativa não fecha a porta.', 'Quem já teve visto negado precisa passar por entrevista. Primeiro entendemos o que pode ter pesado na negativa e só então preparamos um novo pedido, com documentos e respostas mais bem fundamentados.', 'Visto negado antes', 'visa']
  };

  function verdict() {
    var c = cat(), r;
    if (S.dest === 'EUA') {
      if (c === 'tur') r = EUA_TUR[S.hist === 'vencido' ? (S.venc || 'nl') : (S.hist || 'nunca')];
      else r = TXT.EUA[c];
    } else if (S.dest === 'CANADA') r = TXT.CANADA[c === 'tur' ? 'tur_' + (S.eta || 'nao') : c];
    else r = TXT[S.dest][c];
    return { tone: r[0], sb: r[1], ss: r[2], title: r[3], text: r[4], service: r[5], kind: r[6] };
  }

  function checklist(v) {
    var c = cat(), L;
    if (S.dest === 'EUA') {
      if (c === 'est') L = ['Carta de aceite e formulário I-20 da escola', 'Passaporte válido', 'Comprovação financeira para o curso e a estadia', 'Comprovante da taxa SEVIS'];
      else if (c === 'trab') L = ['Oferta ou contrato de trabalho', 'Passaporte válido', 'Diplomas e histórico profissional', 'Documentos pedidos pelo empregador'];
      else if (v.kind === 'valid') L = ['Visto válido até depois da volta', 'Passaporte válido', 'Passagem de volta e reserva de hospedagem'];
      else if (v.kind === 'renov') L = ['Passaporte válido', 'Passaporte com o visto anterior', 'Foto digital recente', 'Confirmação do DS-160 (preenchemos com você)'];
      else {
        L = ['Passaporte válido', 'Foto digital recente', 'Comprovante de trabalho ou estudo', 'Comprovante de renda (holerite, extrato ou IR)', 'Viagens internacionais anteriores, se tiver'];
        if (S.hist === 'vencido') L.splice(1, 0, 'Passaporte com o visto anterior');
        if (S.hist === 'negado') L.push('O que mudou na sua vida desde a negativa');
      }
    } else if (S.dest === 'CANADA') {
      if (v.kind === 'eta') L = ['Passaporte válido', 'Visto americano válido ou visto canadense dos últimos 10 anos', 'Cartão de crédito para a taxa online', 'Um e-mail que você acesse com facilidade'];
      else if (c === 'est') L = ['Carta de aceite da instituição', 'Comprovação financeira', 'Passaporte válido'];
      else if (c === 'trab') L = ['Oferta de emprego', 'Passaporte válido', 'Diplomas e experiência profissional'];
      else L = ['Passaporte válido', 'Comprovante de renda e extratos bancários', 'Comprovante de trabalho ou estudo', 'Roteiro e reservas da viagem', 'Agendamento da biometria'];
    } else if (S.dest === 'JAPAO') {
      L = c === 'tur' ? ['Passaporte válido', 'Passagem de volta', 'Reserva de hospedagem', 'Roteiro da viagem'] : ['Certificado de Elegibilidade (pedido pela escola ou empregador)', 'Passaporte válido', 'Foto e formulário do visto'];
    } else if (S.dest === 'AUSTRALIA') {
      if (c === 'est') L = ['Confirmação de matrícula (CoE) da instituição', 'Passaporte válido', 'Comprovação financeira para o curso e a estadia', 'Seguro-saúde de estudante (OSHC)'];
      else if (c === 'trab') L = ['Oferta de emprego ou avaliação de qualificação', 'Passaporte válido', 'Diplomas e experiência profissional'];
      else L = ['Passaporte válido', 'Extratos bancários e comprovante de renda', 'Comprovante de trabalho ou estudo', 'Roteiro e reservas da viagem', 'Seguro-viagem'];
    } else {
      if (c === 'est') L = ['Carta de admissão da instituição', 'Formulário JW201 ou JW202', 'Passaporte válido'];
      else if (c === 'trab') L = ['Autorização de trabalho pedida pelo empregador', 'Passaporte válido', 'Diplomas e experiência profissional'];
      else L = ['Passaporte válido', 'Passagem de ida e volta', 'Reserva de hospedagem', 'Roteiro da viagem'];
    }
    if (S.qtd > 1) L.push('Documentos de cada viajante' + (S.grupo === 'fam' ? ', inclusive das crianças' : ''));
    return L;
  }

  // fim da isenção de visto da China para brasileiros (AAAA-MM); atualizar se for renovada
  var CHINA_ISENCAO_ATE = '2026-12';

  function alerts(v) {
    var A = [];
    if (S.dest === 'CHINA' && cat() === 'tur' && (S.quando === 'nd' || S.quando > CHINA_ISENCAO_ATE)) A.push('A isenção atual da China vale até 31 de dezembro de 2026. Para viagens depois disso, conferimos com você se ela foi renovada ou se será preciso visto.');
    if (S.pass === 'vencido') A.push('Comece pelo passaporte: sem passaporte válido, o processo do visto não anda. A gente ajuda com isso também.');
    if (S.pass === 'vence') A.push('Seu passaporte vence em breve. Confira se ele cobre toda a viagem; em muitos casos vale renovar antes de pedir o visto.');
    if (S.pass === 'ns') A.push('Confira a validade do passaporte antes de começar. É a primeira coisa que olhamos.');
    if (S.grupo === 'fam') A.push('Menores de idade e famílias têm regras próprias de documentação. Conferimos tudo com você antes de agendar.');
    return A;
  }

  function timeline(v) {
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var hasDate = S.quando && S.quando !== 'nd', trip, days = 999;
    if (hasDate) { var p = S.quando.split('-'); trip = new Date(+p[0], +p[1] - 1, 15); days = Math.round((trip - today) / 864e5); }
    var plus = function (n) { if (!hasDate) return n === 0 ? 'Hoje' : 'Em ' + (n < 7 ? n + ' dias' : Math.round(n / 7) + ' semana' + (n >= 14 ? 's' : '')); var d = new Date(today); d.setDate(d.getDate() + n); return d.getDate() + ' de ' + MES[d.getMonth()]; };
    var embarque = hasDate ? MES[trip.getMonth()].charAt(0).toUpperCase() + MES[trip.getMonth()].slice(1) + ' de ' + trip.getFullYear() : 'Sua data';
    var inHand = hasDate ? (function () { var d = new Date(trip); d.setDate(d.getDate() - 30); return 'Até ' + d.getDate() + ' de ' + MES[d.getMonth()]; })() : 'Antes da viagem';
    var consular = v.kind === 'visa' || v.kind === 'renov' || v.kind === 'other';
    var it;
    if (v.kind === 'visa') it = [[plus(0), 'Conversa inicial', 'Analisamos seu caso pelo WhatsApp.'], [plus(7), 'Formulário DS-160', 'Preenchido junto com você e revisado.'], [plus(14), 'Taxa e agendamento', 'Pagamento da taxa e escolha das datas.'], ['Conforme a agenda', 'CASV e entrevista', 'Treinamos a entrevista antes do dia.'], [inHand, 'Passaporte com o visto', 'Folga de segurança antes da viagem.', 1], [embarque, 'Embarque', 'Boa viagem!']];
    else if (v.kind === 'renov') it = [[plus(0), 'Conversa inicial', 'Conferimos os critérios da dispensa.'], [plus(7), 'Formulário DS-160', 'Preenchido junto com você e revisado.'], [plus(14), 'Taxa e agendamento', 'Pagamento da taxa e data de entrega.'], ['Conforme a agenda', 'Entrega dos documentos', 'Sem entrevista, se a dispensa for confirmada.'], [inHand, 'Passaporte com o visto', 'Folga de segurança antes da viagem.', 1], [embarque, 'Embarque', 'Boa viagem!']];
    else if (v.kind === 'other') it = [[plus(0), 'Conversa inicial', 'Analisamos seu caso pelo WhatsApp.'], [plus(7), 'Formulários e documentos', 'Organizamos tudo o que o consulado pede.'], [plus(14), 'Taxas e agendamento', 'Pagamento e escolha das datas.'], ['Conforme a agenda', 'Biometria ou consulado', 'Acompanhamos cada etapa.'], [embarque, 'Embarque', 'Boa viagem!']];
    else if (v.kind === 'eta') it = [[plus(0), 'Conversa inicial', 'Confirmamos que a eTA vale para você.'], [plus(3), 'Pedido da eTA', 'Feito online, junto com você.'], ['Em seguida', 'Aprovação por e-mail', 'A eTA fica ligada ao seu passaporte.'], [embarque, 'Embarque', 'Boa viagem!']];
    else if (v.kind === 'valid') it = [[plus(0), 'Conferência', 'Validade do visto e do passaporte.'], [embarque, 'Embarque', 'Boa viagem!']];
    else it = [[plus(0), 'Conversa inicial', 'Tiramos as suas dúvidas.'], ['Antes de comprar', 'Documentos conferidos', 'Passaporte, reservas e comprovantes.'], ['Na viagem', 'Tudo à mão', 'Documentos organizados para a imigração.'], [embarque, 'Embarque', 'Boa viagem!']];
    if (days < 75) it = it.filter(function (x) { return !x[3]; });

    var badge, cls = '', msg, mt = mesTxt(S.quando);
    if (!hasDate) { badge = 'Data em aberto'; msg = consular ? 'Quando definir a data, avise a gente. Para vistos com consulado, quanto antes começar, melhor.' : 'Quando definir a data, a gente ajuda a deixar tudo pronto.'; }
    else if (consular) {
      if (days < 60) { badge = 'Prazo apertado'; cls = 'urgent'; msg = 'Viagem em ' + mt + ' é logo. Fale com a gente hoje para verificarmos as datas disponíveis e as alternativas para o seu caso.'; }
      else if (days < 150) { badge = 'Comece agora'; cls = 'warn'; msg = 'Dá tempo para ' + mt + ', mas a agenda do consulado pode apertar. O ideal é começar esta semana.'; }
      else { badge = 'Tempo confortável'; msg = 'Até ' + mt + ' há tempo para fazer tudo com calma. Começar cedo garante as melhores datas.'; }
    } else {
      if (days < 30) { badge = 'Embarque próximo'; cls = 'warn'; msg = 'Viagem logo: vamos conferir tudo ainda esta semana.'; }
      else { badge = 'Tudo tranquilo'; msg = 'Dá tempo de organizar tudo com calma até ' + mt + '.'; }
    }
    return { items: it, badge: badge, cls: cls, msg: msg };
  }

  function summary(v) {
    var L = ['Olá! Fiz o check-in no site da Peace Dove.', ''];
    L.push('Nome: ' + S.nome);
    if (S.cidade) L.push('Cidade: ' + S.cidade);
    L.push('Destino: ' + DEST[S.dest].n);
    L.push('Motivo: ' + label('motivo', S.motivo));
    var vis = rowVal('visto'); if (vis) L.push('Visto: ' + vis);
    L.push('Passaporte: ' + label('pass', S.pass));
    L.push('Quem vai: ' + rowVal('grupo'));
    L.push('Quando: ' + mesTxt(S.quando));
    L.push('', 'Resultado do site: ' + v.sb + ' · ' + v.ss, 'Serviço indicado: ' + v.service, '', 'Podem me ajudar?');
    return L.join('\n');
  }

  function showResult() {
    var v = verdict(), tl = timeline(v), ck = checklist(v), al = alerts(v), txt = summary(v);
    ci.classList.add('is-result');
    $('ci-count').textContent = 'Seu plano de viagem';
    progress(1);
    $('ci-back').disabled = false;
    buildPass();
    resetStamps();
    addStamp(null, [DEST[S.dest].c, 'Check-in']); addStamp(null, [v.sb, 'Resultado']); addStamp(null, ['Plano', 'Pronto']);
    scene(); vibe(true); paxAndWhen();
    setTimeout(function () { if (ci.open) ciFX.confetti(THEME[S.dest].ink.concat(['#E2C47A', '#FFFFFF'])); }, 300);
    stage.innerHTML =
      '<div class="res">' +
        '<div class="verdict"><div class="vstamp ' + v.tone + '"><b>' + esc(v.sb) + '</b><small>' + esc(v.ss) + '</small></div>' +
        '<div><p class="qs__n">Seu plano · ' + esc(DEST[S.dest].n) + '</p><h2 id="ci-title" tabindex="-1">' + esc(v.title) + '</h2><p>' + esc(v.text) + '</p>' +
        '<span class="svc-tag">' + ico('i-stamp') + 'Serviço indicado: ' + esc(v.service) + '</span></div></div>' +
        al.map(function (a) { return '<p class="alert">' + ico('i-q') + '<span>' + esc(a) + '</span></p>'; }).join('') +
        '<div class="res__grid">' +
          '<div class="box"><h3>' + ico('i-cal') + 'Seu cronograma</h3><span class="badge ' + tl.cls + '">' + esc(tl.badge) + '</span><p class="box__msg">' + esc(tl.msg) + '</p>' +
          '<ol class="tl">' + tl.items.map(function (x, i) { return '<li style="--i:' + i + '"><small>' + esc(x[0]) + '</small><b>' + esc(x[1]) + '</b><span>' + esc(x[2]) + '</span></li>'; }).join('') + '</ol></div>' +
          '<div class="box"><h3>' + ico('i-doc') + 'O que separar</h3><ul class="check">' + ck.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' +
        '</div>' +
        '<div class="res__cta"><p><b>Pronto, ' + esc(S.nome.split(' ')[0]) + '!</b>Envie seu plano e um especialista continua com você pelo WhatsApp.</p>' +
        '<a class="btn btn--gold" href="' + waLink(txt) + '" target="_blank" rel="noopener">' + ico('i-wa') + 'Enviar meu plano</a></div>' +
        '<div class="res__more"><button class="btn btn--line btn--sm" type="button" id="res-copy">' + ico('i-copy') + 'Copiar resumo</button><button class="btn btn--line btn--sm" type="button" id="res-redo">' + ico('i-refresh') + 'Refazer o check-in</button></div>' +
      '</div>';
    stage.closest('.ci__body').scrollTop = 0;
    $('ci-title').focus({ preventScroll: true });
    $('res-copy').addEventListener('click', function () { copy(txt); });
    $('res-redo').addEventListener('click', function () { var keep = { nome: S.nome, cidade: S.cidade }; start(null, keep); });
    store.set('pd-checkin', { S: S, at: Date.now() });
    showResume();
  }

  function copy(t) {
    var done = function () { toast('Resumo copiado'); };
    if (navigator.clipboard && window.isSecureContext) { navigator.clipboard.writeText(t).then(done, fallback); } else fallback();
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      ci.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('Não deu para copiar'); }
      ta.remove();
    }
  }

  /* ---------- abrir e fechar ---------- */
  var clockIv;
  function openDialog() {
    if (!ci.open) { if (ci.showModal) ci.showModal(); else ci.setAttribute('open', ''); }
    document.body.classList.add('ci-open');
    requestAnimationFrame(function () { progress(ci.classList.contains('is-result') ? 1 : idx / flow().length); ciFX.start(); });
    clearInterval(clockIv); clockIv = setInterval(function () { vibe(ci.classList.contains('is-result')); }, 30000);
    heroFX.stop();
  }
  function closeDialog() {
    if (ci.open) { if (ci.close) ci.close(); else ci.removeAttribute('open'); }
    document.body.classList.remove('ci-open');
    if (location.hash === '#checkin') history.replaceState(null, '', location.pathname + location.search);
    ciFX.stop(); clearInterval(clockIv);
    heroTheme(); if (heroVisible) heroFX.start();
  }
  function start(preset, keep) {
    S = {};
    var saved = store.get('pd-checkin');
    if (saved && saved.S) { S.nome = saved.S.nome; S.cidade = saved.S.cidade; }
    if (keep) { S.nome = keep.nome; S.cidade = keep.cidade; }
    if (preset) Object.keys(preset).forEach(function (k) { if (preset[k]) S[k] = preset[k]; });
    var f = flow(); idx = 0;
    while (idx < f.length - 1 && answered(f[idx]) && f[idx] !== 'contato') idx++;
    resetStamps(); buildPass();
    if (S.dest) addStamp('dest');
    render(); openDialog();
    if (S.dest) setTimeout(function () { whoosh(); react('dest', S.dest); }, 350);
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-checkin]');
    if (!t) return;
    e.preventDefault();
    start({ dest: t.dataset.checkin || null, hist: t.dataset.hist || null });
  });
  $('ci-close').addEventListener('click', closeDialog);
  ci.addEventListener('cancel', function (e) { e.preventDefault(); closeDialog(); });
  ci.addEventListener('close', function () { document.body.classList.remove('ci-open'); });
  window.addEventListener('resize', function () { if (ci.open) progress(ci.classList.contains('is-result') ? 1 : idx / flow().length); });

  function showResume() {
    var saved = store.get('pd-checkin'), box = $('resume');
    if (!saved || !saved.S || !saved.S.dest || !DEST[saved.S.dest]) { box.hidden = true; return; }
    $('resume-dest').textContent = DEST[saved.S.dest].n;
    box.hidden = false;
  }
  $('resume-open').addEventListener('click', function () {
    var saved = store.get('pd-checkin'); if (!saved) return;
    S = saved.S;
    if (S.motivo === 'neg' || S.motivo === 'fam') S.motivo = 'tur'; // planos salvos antes de juntar as opções
    resetStamps(); buildPass(); showResult(); openDialog();
  });

  /* ---------- início com o tema da viagem ---------- */
  var hero = $('inicio'), heroFX = new FX($('hero-fx')), heroVisible = true;
  var heroTitle0 = $('hero-title').innerHTML, heroEye0 = $('hero-eyebrow').textContent;
  function heroText(el, k, html) {
    if (el.dataset.k === k) return;
    el.dataset.k = k; el.innerHTML = html;
    el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap');
  }
  // preview: destino sob o mouse; sem preview, vale o plano salvo (ou o tema padrão)
  function heroTheme(preview) {
    var saved = store.get('pd-checkin'), sd = saved && saved.S && DEST[saved.S.dest] ? saved.S : null;
    var key = preview || (sd ? sd.dest : '');
    paint(hero, $('hero-photo'), heroFX, key);
    hero.classList.toggle('themed', !!key);
    if (key) heroText($('hero-title'), key, 'Partiu<br><em>' + letters(DEST[key].n + '?') + '</em>');
    else heroText($('hero-title'), '', heroTitle0);
    if (preview) {
      var ph = THEME[preview].hi;
      heroText($('hero-eyebrow'), 'p' + preview, '<b lang="' + ph[3] + '">' + esc(ph[0]) + '</b><span class="eyebrow__tr">' + esc(ph[1]) + (ph[4] ? ' <i>' + esc(ph[4]) + '</i>' : '') + '</span>');
    } else if (sd) heroText($('hero-eyebrow'), 's', esc(sd.nome ? 'Olá, ' + sd.nome.split(' ')[0] + '! Seu plano está salvo' : 'Seu plano está salvo'));
    else heroText($('hero-eyebrow'), '', esc(heroEye0));
  }
  var destsBox = document.querySelector('.dests');
  destsBox.querySelectorAll('.dest').forEach(function (d) { tilt(d, 10); });
  if (canHover) {
    var previewDest = function (e) { var d = e.target.closest('.dest'); if (d) heroTheme(d.dataset.checkin); };
    destsBox.addEventListener('mouseover', previewDest);
    destsBox.addEventListener('focusin', previewDest);
    destsBox.addEventListener('mouseleave', function () { heroTheme(); });
    destsBox.addEventListener('focusout', function (e) { if (!destsBox.contains(e.relatedTarget)) heroTheme(); });
  }
  if (hasIO) {
    new IntersectionObserver(function (en) {
      heroVisible = en[0].isIntersecting;
      if (heroVisible && !ci.open) heroFX.start(); else heroFX.stop();
    }).observe(hero);
  } else heroFX.start();
  window.addEventListener('resize', function () { if (ci.open) ciFX.size(); if (heroVisible) heroFX.size(); });
  heroTheme();

  showResume();
  if (location.hash === '#checkin') start();

  /* =========================================================
     SIMULADOR DE ENTREVISTA
     ========================================================= */
  var BANK = {
    b1b2: [
      { q: 'Qual é o motivo da sua viagem?', ok: 'Seja direto e específico: turismo, visita a parentes, negócios, um evento.', no: 'Respostas vagas como “só passear” ou longas explicações que ninguém pediu.', ex: 'Vou passar 15 dias de férias em Orlando com minha esposa e meus filhos.' },
      { q: 'Quanto tempo você pretende ficar?', ok: 'Diga um período claro, coerente com o que você informou no DS-160.', no: 'Datas indefinidas ou estadias longas sem uma razão clara.', ex: 'Duas semanas. Saio no dia 10 de julho e volto no dia 24.' },
      { q: 'Onde você vai se hospedar?', ok: 'Informe o hotel, o apartamento alugado ou a casa de quem vai receber você.', no: 'Dizer que ainda não sabe ou dar uma informação diferente do formulário.', ex: 'Em um hotel perto dos parques, já reservado para o período.' },
      { q: 'O que você faz no Brasil?', ok: 'Fale da sua profissão, onde trabalha ou estuda e há quanto tempo. Isso mostra seus vínculos aqui.', no: 'Exagerar cargos ou esconder uma situação que aparece nos seus documentos.', ex: 'Sou enfermeira em um hospital de Goiânia há seis anos.' },
      { q: 'Quem vai pagar a viagem?', ok: 'Diga a verdade: você, sua família ou a empresa, de forma compatível com a renda.', no: 'Valores que não combinam com a sua renda ou insegurança ao responder.', ex: 'Eu mesmo. Venho guardando dinheiro para essa viagem desde o ano passado.' },
      { q: 'Você já viajou para outro país?', ok: 'Cite as viagens que fez. Se nunca viajou, tudo bem: diga com naturalidade.', no: 'Inventar viagens ou ficar nervoso por ser a primeira vez.', ex: 'Fui para a Argentina em 2023 e para o Chile no ano passado.' },
      { q: 'Você tem parentes nos Estados Unidos?', ok: 'Responda com sinceridade e diga quem é e onde mora, se perguntarem.', no: 'Omitir parentes. Uma informação escondida pesa mais do que a verdade.', ex: 'Tenho uma prima que mora em Boston. Vou encontrá-la por dois dias.' },
      { q: 'Vai viajar sozinho ou acompanhado?', ok: 'Diga com quem vai e qual a relação: família, amigos, colegas de trabalho.', no: 'Respostas que contradizem os pedidos de visto de quem viaja com você.', ex: 'Com meu marido. Ele já tem visto válido.' },
      { q: 'Você é casado? Tem filhos?', ok: 'Responda com naturalidade. A família no Brasil também mostra os seus vínculos aqui.', no: 'Esconder ou exagerar a sua situação familiar.', ex: 'Sou casada e tenho dois filhos, de 8 e 12 anos.' },
      { q: 'Quanto você ganha por mês?', ok: 'Diga um valor aproximado e verdadeiro, coerente com o DS-160 e com seus documentos.', no: 'Aumentar a renda ou não saber responder.', ex: 'Em torno de 7 mil reais por mês.' },
      { q: 'Há quanto tempo você trabalha nessa empresa?', ok: 'Diga o tempo com segurança. Estabilidade é um ponto a seu favor.', no: 'Hesitar ou dar uma data diferente da do formulário.', ex: 'Há quatro anos, desde 2022.' },
      { q: 'Você já teve algum visto negado?', ok: 'Seja honesto. O oficial tem acesso ao seu histórico.', no: 'Negar uma recusa anterior. Isso pode gerar um problema maior que a própria negativa.', ex: 'Sim, em 2021. Hoje a minha situação profissional é outra.' },
      { q: 'Quais cidades você vai visitar?', ok: 'Cite o roteiro principal, sem precisar detalhar dia a dia.', no: '“Ainda não sei” ou um roteiro confuso e sem lógica.', ex: 'Nova York e depois Washington, uns cinco dias em cada.' },
      { q: 'Você já esteve nos Estados Unidos antes?', ok: 'Diga quando foi e quanto tempo ficou. Viagens anteriores bem-feitas contam a favor.', no: 'Esquecer viagens que já constam no sistema.', ex: 'Sim, em 2019, por dez dias em Miami.' },
      { q: 'Por que você quer viajar nessa data?', ok: 'Explique o motivo: férias, um evento, uma comemoração.', no: 'Uma data que não combina com o seu trabalho ou com a sua rotina.', ex: 'Tirei férias em julho e vamos comemorar 10 anos de casados.' },
      { q: 'Você tem imóvel ou empresa no Brasil?', ok: 'Se tiver, mencione. Se não tiver, fale de outros vínculos, como trabalho e família.', no: 'Inventar bens ou ficar sem graça por não ter.', ex: 'Tenho um apartamento financiado em Curitiba.' },
      { q: 'Quem cuida das suas responsabilidades enquanto você viaja?', ok: 'Mostre que a sua vida no Brasil continua: trabalho, filhos, estudos.', no: 'Dar a entender que vai largar tudo por aqui.', ex: 'Meus filhos ficam com a avó, e as férias já estão combinadas na empresa.' },
      { q: 'Você estuda atualmente?', ok: 'Diga o curso, a instituição e o semestre.', no: 'Falar em estudar nos EUA usando visto de turista.', ex: 'Sim, faço Administração e estou no 5º semestre.' },
      { q: 'O que você vai fazer na viagem de negócios?', ok: 'Explique a reunião, a feira ou o congresso e quem representa.', no: 'Dizer que vai trabalhar ou receber pagamento nos Estados Unidos.', ex: 'Vou a uma feira de tecnologia em Las Vegas, representando a empresa.' },
      { q: 'Quando você pretende voltar?', ok: 'Dê uma data clara e coerente com o tempo de viagem.', no: '“Depende” ou “ainda vou ver”.', ex: 'Pretendo voltar no dia 24 de julho.' }
    ],
    f1: [
      { q: 'Por que você escolheu essa escola?', ok: 'Fale do curso, da reputação e de como ele se encaixa nos seus planos.', no: '“Foi a mais barata” ou não saber nada sobre a escola.', ex: 'Pelo programa de inglês acadêmico e pela estrutura para alunos internacionais.' },
      { q: 'O que você vai estudar e por quanto tempo?', ok: 'Diga o nome do curso e a duração, como está no seu I-20.', no: 'Respostas vagas ou diferentes do documento.', ex: 'Inglês intensivo, por seis meses.' },
      { q: 'Como você vai pagar os estudos?', ok: 'Mostre uma fonte clara: recursos próprios, família ou bolsa, com comprovantes.', no: 'Valores que não fecham com a renda de quem paga.', ex: 'Meus pais vão custear o curso, e tenho uma reserva para as despesas.' },
      { q: 'Quais são seus planos depois do curso?', ok: 'Mostre como o curso ajuda a sua vida e a sua carreira no Brasil.', no: 'Dizer que pretende ficar e trabalhar por lá.', ex: 'Voltar e usar o inglês para crescer na empresa onde trabalho.' },
      { q: 'Por que estudar nos Estados Unidos e não no Brasil?', ok: 'Fale do diferencial: imersão no idioma, o programa, a experiência.', no: 'Críticas exageradas ao Brasil.', ex: 'Para estudar inglês em imersão, o que não consigo fazer aqui.' },
      { q: 'Você trouxe o seu I-20?', ok: 'Leve o I-20 assinado e saiba o nome da escola e do programa.', no: 'Não saber o que é o I-20 ou esquecer o documento.', ex: 'Sim, está aqui, emitido pela escola em Boston.' },
      { q: 'Onde você vai morar durante o curso?', ok: 'Casa de família, residência estudantil ou apartamento, com o endereço se tiver.', no: '“Ainda não sei.”', ex: 'Em uma casa de família indicada pela escola.' },
      { q: 'Qual é o seu nível de inglês?', ok: 'Seja realista. O oficial pode perceber na hora.', no: 'Exagerar o nível.', ex: 'Intermediário. Quero chegar ao avançado.' },
      { q: 'O que você faz hoje no Brasil?', ok: 'Conte do seu trabalho ou estudo e como vai ficar durante o curso.', no: 'Esconder que pediu demissão ou trancou a faculdade.', ex: 'Trabalho com marketing e negociei uma licença de seis meses.' },
      { q: 'Alguém da sua família mora nos Estados Unidos?', ok: 'Responda com sinceridade.', no: 'Omitir parentes.', ex: 'Não, ninguém.' }
    ]
  };
  var ivType = 'b1b2', QS = [], bi = 0, typeIv = null;
  var sStart = $('booth-start'), sQ = $('booth-q'), sEnd = $('booth-end'), dots = $('booth-dots'), bText = $('booth-text'), tips = $('booth-tips'), revealB = $('booth-reveal'), nextB = $('booth-next'), bCount = $('booth-count');
  function drawQs() {
    var bank = BANK[ivType], rest = bank.slice(1);
    for (var i = rest.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = rest[i]; rest[i] = rest[j]; rest[j] = t; }
    QS = [bank[0]].concat(rest.slice(0, 7));
    dots.innerHTML = QS.map(function () { return '<i></i>'; }).join('');
  }
  function showScreen(el) { [sStart, sQ, sEnd].forEach(function (x) { x.hidden = x !== el; }); }
  function typeText(s) {
    clearInterval(typeIv); bText.textContent = '';
    if (reduce) { bText.textContent = s; return; }
    var i = 0; typeIv = setInterval(function () { i++; bText.textContent = s.slice(0, i); if (i >= s.length) clearInterval(typeIv); }, 26);
  }
  function ask() {
    var q = QS[bi];
    bCount.textContent = 'Pergunta ' + (bi + 1) + ' de ' + QS.length;
    $('tip-ok').textContent = q.ok; $('tip-no').textContent = q.no; $('tip-ex').textContent = '“' + q.ex + '”';
    tips.hidden = true; revealB.hidden = false;
    nextB.textContent = bi === QS.length - 1 ? 'Finalizar' : 'Próxima pergunta';
    dots.querySelectorAll('i').forEach(function (d, i) { d.classList.toggle('on', i <= bi); });
    showScreen(sQ); typeText(q.q);
  }
  document.querySelectorAll('.seg [data-t]').forEach(function (b) {
    b.addEventListener('click', function () {
      ivType = b.dataset.t;
      document.querySelectorAll('.seg [data-t]').forEach(function (x) { x.classList.toggle('on', x === b); });
    });
  });
  $('booth-go').addEventListener('click', function () { drawQs(); bi = 0; ask(); });
  revealB.addEventListener('click', function () { tips.hidden = false; revealB.hidden = true; });
  nextB.addEventListener('click', function () {
    if (bi < QS.length - 1) { bi++; ask(); return; }
    clearInterval(typeIv); bCount.textContent = 'Concluído'; showScreen(sEnd);
  });
  $('booth-again').addEventListener('click', function () { bCount.textContent = ''; dots.innerHTML = ''; showScreen(sStart); });
})();

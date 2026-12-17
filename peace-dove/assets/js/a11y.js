/* Peace Dove Vistos · painel de acessibilidade
   Botão fixo (acima do WhatsApp) que abre perfis por necessidade e ajustes individuais.
   As escolhas ficam salvas no aparelho (localStorage 'pd-a11y') e viram classes a11y-* no <html>;
   o visual de cada ajuste está no a11y.css. Um trecho no <head> de cada página reaplica as classes
   antes de a página aparecer, para não piscar. */
(() => {
  'use strict';
  const KEY = 'pd-a11y', d = document, root = d.documentElement;
  const canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

  // [chave, nome, explicação]
  const FLAGS = [
    ['contrast', 'Contraste reforçado', 'Texto mais forte, bordas visíveis e fundos lisos'],
    ['links', 'Destacar links', 'Sublinha os links e contorna os botões'],
    ['font', 'Fonte mais legível', 'Letras simples, sem itálico nem serifa'],
    ['space', 'Mais espaço no texto', 'Entre letras, palavras e linhas'],
    ['still', 'Parar animações', 'Sem movimento, 3D ou brilhos. A página recarrega'],
    ['mono', 'Preto e branco', 'Tira todas as cores da página (tons de cinza)'],
    ['targets', 'Botões e foco maiores', 'Áreas de toque amplas e foco do teclado bem visível'],
    ['cursor', 'Cursor grande', 'Seta do mouse maior e com contorno'],
    ['guide', 'Guia de leitura', 'Uma régua acompanha o mouse ou o dedo'],
    ['speak', 'Ler em voz alta', 'Clique num texto, ou navegue com Tab, para ouvir']
  ].filter(f => f[0] !== 'speak' || canSpeak);

  // [chave, nome, para quem, ajustes ligados, tamanho do texto]
  const PROFILES = [
    ['visao', 'Baixa visão', 'Texto maior e contraste forte', ['contrast', 'links', 'cursor', 'targets'], 2],
    ['cores', 'Daltonismo', 'Preto e branco, com contraste forte', ['mono', 'contrast', 'links'], 0],
    ['dislexia', 'Dislexia', 'Fonte simples e texto arejado', ['font', 'space', 'guide'], 1],
    ['foco', 'TDAH e atenção', 'Sem distrações, com guia de leitura', ['still', 'guide'], 0],
    ['movimento', 'Epilepsia e tontura', 'Nada se move nem pisca', ['still'], 0],
    ['motora', 'Mobilidade reduzida', 'Alvos grandes e uso pelo teclado', ['targets', 'cursor', 'links'], 0],
    ['leitor', 'Cegueira', 'Leitura em voz alta e sem animações', ['still', 'links'].concat(canSpeak ? ['speak'] : []), 0]
  ];
  const SIZES = [100, 112.5, 125, 137.5, 150];

  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
  let st = load();
  const stillAtLoad = !!st.still; // as animações em JS só mudam ao recarregar

  /* ---------- aplicar ---------- */
  let guide = null;
  const moveGuide = e => { const y = e.touches ? e.touches[0].clientY : e.clientY; if (guide) guide.style.transform = 'translateY(' + Math.round(y) + 'px)'; };
  const apply = () => {
    FLAGS.forEach(f => root.classList.toggle('a11y-' + f[0], !!st[f[0]]));
    root.style.fontSize = st.size ? SIZES[st.size] + '%' : '';
    if (st.guide && !guide) {
      guide = d.createElement('div'); guide.className = 'a11y-ruler'; guide.setAttribute('aria-hidden', 'true'); d.body.append(guide);
      addEventListener('mousemove', moveGuide, { passive: true }); addEventListener('touchmove', moveGuide, { passive: true });
    } else if (!st.guide && guide) {
      guide.remove(); guide = null;
      removeEventListener('mousemove', moveGuide); removeEventListener('touchmove', moveGuide);
    }
    if (!st.speak) hush();
  };

  /* ---------- leitura em voz alta ---------- */
  let spoken = null;
  const hush = () => { if (canSpeak) speechSynthesis.cancel(); if (spoken) { spoken.classList.remove('a11y-speaking'); spoken = null; } };
  const say = el => {
    if (!canSpeak || !el) return;
    const txt = (el.getAttribute('aria-label') || el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!txt) return;
    hush();
    const u = new SpeechSynthesisUtterance(txt);
    u.lang = 'pt-BR';
    const v = speechSynthesis.getVoices().filter(x => /^pt[-_]BR/i.test(x.lang))[0]; if (v) u.voice = v;
    u.onend = u.onerror = () => { if (spoken === el) { el.classList.remove('a11y-speaking'); spoken = null; } };
    spoken = el; el.classList.add('a11y-speaking');
    speechSynthesis.speak(u);
  };
  const READ = 'h1,h2,h3,p,li,summary,dd,dt,label,figcaption,blockquote';
  d.addEventListener('click', e => {
    if (!st.speak || e.target.closest('.a11y-panel,.a11y-fab')) return;
    if (e.target.closest('a,button,input,select,textarea')) return; // esses falam ao receber o foco
    say(e.target.closest(READ));
  });
  d.addEventListener('focusin', e => {
    if (!st.speak || e.target.closest('.a11y-panel,.a11y-fab')) return;
    if (e.target.matches('a,button,input,select,textarea,summary')) say(e.target);
  });

  /* ---------- painel ---------- */
  const h = (tag, attrs, html) => { const el = d.createElement(tag); Object.keys(attrs || {}).forEach(k => el.setAttribute(k, attrs[k])); if (html != null) el.innerHTML = html; return el; };
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="4.6" r="2.1" fill="currentColor"/><path d="M4.5 8.6c2.6.9 5 1.3 7.500 1.300s4.900-.4 7.500-1.300M12 9.900v5.200m0 0-3.300 6.200M12 15.100l3.300 6.200" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  const fab = h('button', { class: 'a11y-fab', type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'a11y-panel', 'aria-label': 'Acessibilidade: abrir opções' }, ICON);
  const panel = h('div', { class: 'a11y-panel', id: 'a11y-panel', role: 'dialog', 'aria-labelledby': 'a11y-title', hidden: '' });
  panel.innerHTML =
    '<div class="a11y-head"><h2 id="a11y-title" tabindex="-1">Acessibilidade</h2><button type="button" class="a11y-x" aria-label="Fechar acessibilidade"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button></div>' +
    '<p class="a11y-intro">Escolha um perfil ou ligue só os ajustes que ajudam você. Fica salvo neste aparelho.</p>' +
    '<h3 id="a11y-h-prof">Perfis</h3><div class="a11y-profiles" role="group" aria-labelledby="a11y-h-prof">' +
    PROFILES.map(p => '<button type="button" class="a11y-prof" data-prof="' + p[0] + '" aria-pressed="false"><b>' + p[1] + '</b><span>' + p[2] + '</span></button>').join('') + '</div>' +
    '<h3 id="a11y-h-size">Tamanho do texto</h3><div class="a11y-size" role="group" aria-labelledby="a11y-h-size">' +
    '<button type="button" data-size="-1" aria-label="Diminuir o texto">A−</button><output id="a11y-size-out" aria-live="polite">100%</output><button type="button" data-size="1" aria-label="Aumentar o texto">A+</button></div>' +
    '<h3 id="a11y-h-adj">Ajustes</h3><div class="a11y-flags" role="group" aria-labelledby="a11y-h-adj">' +
    FLAGS.map(f => '<button type="button" class="a11y-flag" role="switch" aria-checked="false" data-flag="' + f[0] + '"><span><b>' + f[1] + '</b><small>' + f[2] + '</small></span><i aria-hidden="true"></i></button>').join('') + '</div>' +
    '<p class="a11y-note"><b>Surdez:</b> o site não usa áudio, e o atendimento é todo por texto, no WhatsApp.</p>' +
    '<button type="button" class="a11y-reset">Voltar ao padrão</button>' +
    '<p class="a11y-status" role="status" aria-live="polite"></p>';

  const status = panel.querySelector('.a11y-status'), out = panel.querySelector('#a11y-size-out');
  const sameSet = (a, b) => a.length === b.length && a.every(x => b.indexOf(x) >= 0);
  const activeProfile = () => {
    const on = FLAGS.map(f => f[0]).filter(k => st[k]);
    const p = PROFILES.filter(x => sameSet(x[3], on) && (st.size || 0) === x[4])[0];
    return p ? p[0] : '';
  };
  const paint = () => {
    const act = activeProfile();
    panel.querySelectorAll('.a11y-prof').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.prof === act)));
    panel.querySelectorAll('.a11y-flag').forEach(b => b.setAttribute('aria-checked', String(!!st[b.dataset.flag])));
    out.textContent = SIZES[st.size || 0] + '%';
    panel.querySelector('[data-size="-1"]').disabled = !(st.size > 0);
    panel.querySelector('[data-size="1"]').disabled = (st.size || 0) >= SIZES.length - 1;
    fab.classList.toggle('is-on', FLAGS.some(f => st[f[0]]) || !!st.size);
  };
  const commit = msg => {
    save();
    if (!!st.still !== stillAtLoad) { // precisa recarregar para as animações em JS pararem (ou voltarem)
      try { sessionStorage.setItem('pd-a11y-open', '1'); } catch (e) {}
      location.reload(); return;
    }
    apply(); paint(); status.textContent = msg || '';
  };

  panel.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.classList.contains('a11y-x')) { close(true); return; }
    if (b.classList.contains('a11y-reset')) { st = {}; commit('Ajustes desligados.'); return; }
    if (b.dataset.prof) {
      const p = PROFILES.filter(x => x[0] === b.dataset.prof)[0], off = activeProfile() === p[0];
      st = {};
      if (!off) { p[3].forEach(k => { st[k] = true; }); if (p[4]) st.size = p[4]; }
      commit(off ? 'Perfil ' + p[1] + ' desligado.' : 'Perfil ' + p[1] + ' ligado.'); return;
    }
    if (b.dataset.flag) {
      const k = b.dataset.flag, f = FLAGS.filter(x => x[0] === k)[0];
      if (st[k]) delete st[k]; else st[k] = true;
      commit(f[1] + (st[k] ? ': ligado.' : ': desligado.')); return;
    }
    if (b.dataset.size) {
      const n = clampSize((st.size || 0) + (+b.dataset.size));
      if (n) st.size = n; else delete st.size;
      commit('Texto em ' + SIZES[n] + '%.');
    }
  });
  const clampSize = n => Math.max(0, Math.min(SIZES.length - 1, n));

  const open = () => {
    panel.hidden = false; fab.setAttribute('aria-expanded', 'true'); fab.setAttribute('aria-label', 'Acessibilidade: fechar opções');
    panel.querySelector('#a11y-title').focus();
  };
  const close = focusBack => {
    if (panel.hidden) return;
    panel.hidden = true; fab.setAttribute('aria-expanded', 'false'); fab.setAttribute('aria-label', 'Acessibilidade: abrir opções');
    if (focusBack) fab.focus();
  };
  fab.addEventListener('click', () => { if (panel.hidden) open(); else close(true); });
  d.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (st.speak) hush();
    if (!panel.hidden) { e.stopPropagation(); close(true); }
  });
  d.addEventListener('pointerdown', e => { if (!panel.hidden && !e.target.closest('.a11y-panel,.a11y-fab')) close(false); });

  const mount = () => {
    if (!d.querySelector('.wa-float')) root.classList.add('a11y-solo'); // páginas sem o botão do WhatsApp
    d.body.append(fab, panel);
    apply(); paint();
    let reopen = false;
    try { reopen = sessionStorage.getItem('pd-a11y-open') === '1'; sessionStorage.removeItem('pd-a11y-open'); } catch (e) {}
    if (reopen) { open(); status.textContent = st.still ? 'Animações paradas.' : 'Animações de volta.'; }
  };
  if (d.body) mount(); else d.addEventListener('DOMContentLoaded', mount);
})();

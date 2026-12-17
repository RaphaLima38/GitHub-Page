/* Prévia: desativa contatos reais (WhatsApp e e-mail) e avisa o visitante. */
(function () {
  var bloqueado = /(^|\/\/)(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com)\/|^mailto:|^tel:/i;
  var box;

  function montar() {
    var css = document.createElement('style');
    css.textContent =
      '#pv-aviso{position:fixed;inset:0;z-index:2147483100;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(5,14,28,.66);backdrop-filter:blur(4px);opacity:0;transition:opacity .2s}' +
      '#pv-aviso.on{opacity:1}' +
      '#pv-aviso .pv-card{max-width:380px;width:100%;background:#0F2747;border:1px solid #C9A24C;border-radius:18px;padding:26px 24px 22px;color:#F3E7C9;text-align:center;font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;box-shadow:0 20px 60px rgba(0,0,0,.45);transform:translateY(8px);transition:transform .2s}' +
      '#pv-aviso.on .pv-card{transform:none}' +
      '#pv-aviso .pv-ico{width:46px;height:46px;margin:0 auto 12px;border-radius:50%;background:rgba(201,162,76,.16);color:#C9A24C;display:flex;align-items:center;justify-content:center;font-size:22px}' +
      '#pv-aviso h2{margin:0 0 8px;font:700 19px/1.25 Georgia,serif;color:#fff}' +
      '#pv-aviso p{margin:0 0 18px;color:#D6DCE6}' +
      '#pv-aviso button{border:0;border-radius:999px;padding:10px 26px;background:#C9A24C;color:#0A1C34;font:700 14px system-ui,sans-serif;cursor:pointer}' +
      '#pv-aviso button:focus-visible{outline:2px solid #fff;outline-offset:3px}';
    document.head.appendChild(css);
    box = document.createElement('div');
    box.id = 'pv-aviso';
    box.hidden = true;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'pv-titulo');
    box.innerHTML =
      '<div class="pv-card"><div class="pv-ico" aria-hidden="true">🕊️</div>' +
      '<h2 id="pv-titulo">Esta é apenas uma prévia</h2>' +
      '<p>O novo site da Peace Dove Vistos ainda está em desenvolvimento, por isso o contato por WhatsApp e e-mail está desativado nesta versão.</p>' +
      '<button type="button">Entendi</button></div>';
    document.body.appendChild(box);
    box.querySelector('button').addEventListener('click', fechar);
    box.addEventListener('click', function (e) { if (e.target === box) fechar(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !box.hidden) fechar(); });
  }

  var voltar;
  function abrir() {
    if (!box) montar();
    voltar = document.activeElement;
    box.hidden = false;
    requestAnimationFrame(function () { box.classList.add('on'); });
    box.querySelector('button').focus();
  }
  function fechar() {
    box.classList.remove('on');
    setTimeout(function () { box.hidden = true; }, 200);
    if (voltar && voltar.focus) voltar.focus();
  }

  function interceptar(e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a || !bloqueado.test(a.getAttribute('href'))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type === 'click') abrir();
  }
  document.addEventListener('click', interceptar, true);
  document.addEventListener('auxclick', interceptar, true);

  /* Por garantia, nada abre o WhatsApp por script. */
  var abrirOriginal = window.open;
  window.open = function (url) {
    if (url && bloqueado.test(String(url))) { abrir(); return null; }
    return abrirOriginal.apply(window, arguments);
  };
})();

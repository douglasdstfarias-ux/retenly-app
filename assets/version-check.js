// Retenly — aviso de versão nova.
//
// Por que existe: o GitHub Pages serve o app com cache do navegador/PWA.
// Sem isto, depois de uma publicação o comerciante continua vendo a tela
// antiga (foi o que aconteceu em 16/12/2026: card já removido do site
// continuava aparecendo no celular) e só resolve fechando/limpando cache
// na mão — trabalho que não é dele.
//
// Como funciona: cada publicação sobe a versão em DOIS lugares iguais:
//   1. window.RETENLY_VERSION no index.html
//   2. version.json na raiz
// A página aberta busca version.json sem cache (ao abrir, ao voltar para
// a aba e a cada 10 min). Se a versão publicada for mais nova que a da
// tela, aparece um aviso fixo com botão "Atualizar agora", que recarrega
// com ?v=<versão> (fura o cache) preservando parâmetros e hash — link de
// captação/convite/recuperação não se perde na atualização.
//
// Módulo puro na lógica (roda nos testes Node); o bootstrap de navegador
// só roda quando há window/document.
(function (global) {
  'use strict';

  // Compara versões "20261216.1", "20261216.2", "20261217.1":
  // parte a parte, número a número. Retorna true só se remote > current.
  function isNewerVersion(current, remote) {
    var a = String(current || '').trim().split('.');
    var b = String(remote || '').trim().split('.');
    if (!a[0] || !b[0]) return false;
    var len = Math.max(a.length, b.length);
    for (var i = 0; i < len; i++) {
      var na = parseInt(a[i], 10);
      var nb = parseInt(b[i], 10);
      if (isNaN(na) || isNaN(nb)) return String(remote) !== String(current);
      if (nb !== na) return nb > na;
    }
    return false;
  }

  // URL de atualização: mesmo caminho, mesmos parâmetros (só troca o v=)
  // e mesmo hash. href é a URL atual completa.
  function updateUrl(href, version) {
    var url = new URL(href);
    url.searchParams.set('v', String(version));
    return url.toString();
  }

  function versionJsonUrl(href, now) {
    var url = new URL('version.json', href);
    url.searchParams.set('t', String(now));
    return url.toString();
  }

  var api = {
    isNewerVersion: isNewerVersion,
    updateUrl: updateUrl,
    versionJsonUrl: versionJsonUrl
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.RetenlyVersionCheck = api;

  // ---- Bootstrap no navegador -------------------------------------------
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var DISMISS_KEY = 'retenly-update-dismissed';
  var shownFor = '';

  function showBanner(version) {
    if (shownFor === version) return;
    try {
      if (window.sessionStorage.getItem(DISMISS_KEY) === version) return;
    } catch (err) { /* sem sessionStorage: mostra mesmo assim */ }
    shownFor = version;

    var bar = document.createElement('div');
    bar.id = 'retenlyUpdateBanner';
    bar.setAttribute('role', 'alert');
    bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:200;' +
      'display:flex;gap:10px;align-items:center;flex-wrap:wrap;' +
      'background:#0a4630;color:#f2f8f2;border-radius:14px;padding:12px 14px;' +
      'box-shadow:0 12px 32px rgba(0,0,0,.28);font-family:inherit';

    var text = document.createElement('span');
    text.textContent = 'Tem uma versão nova do Retenly.';
    text.style.cssText = 'flex:1 1 160px;font-weight:700';

    var update = document.createElement('button');
    update.type = 'button';
    update.textContent = 'Atualizar agora';
    update.style.cssText = 'min-height:48px;padding:10px 16px;border:0;border-radius:10px;' +
      'background:#c8f169;color:#20350a;font-weight:800;cursor:pointer';
    update.addEventListener('click', function () {
      window.location.replace(updateUrl(window.location.href, version));
    });

    var later = document.createElement('button');
    later.type = 'button';
    later.textContent = 'Agora não';
    later.style.cssText = 'min-height:48px;padding:10px 14px;border:1px solid rgba(255,255,255,.45);' +
      'border-radius:10px;background:transparent;color:#f2f8f2;font-weight:700;cursor:pointer';
    later.addEventListener('click', function () {
      try { window.sessionStorage.setItem(DISMISS_KEY, version); } catch (err) {}
      bar.remove();
      shownFor = '';
    });

    bar.appendChild(text);
    bar.appendChild(update);
    bar.appendChild(later);
    document.body.appendChild(bar);
  }

  function check() {
    var current = window.RETENLY_VERSION;
    if (!current || typeof fetch !== 'function') return;
    fetch(versionJsonUrl(window.location.href, Date.now()), {
      cache: 'no-store',
      credentials: 'same-origin'
    })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (data && isNewerVersion(current, data.version)) showBanner(String(data.version));
      })
      .catch(function () { /* offline/erro: silêncio, tenta na próxima */ });
  }

  global.RetenlyVersionCheck.start = function () {
    check();
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') check();
    });
    window.setInterval(check, 10 * 60 * 1000);
  };
})(typeof window !== 'undefined' ? window : globalThis);

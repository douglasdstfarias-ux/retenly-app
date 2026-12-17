// Retenly — atualização automática segura.
//
// Por que existe: GitHub Pages/navegador servem o app com cache
// (max-age=600). Sem isto, depois de publicar o comerciante continua
// na tela antiga no celular — erro que não pode existir no aparelho
// do cliente (Bio, 17/12/2026). Banner esperando toque não basta:
// quem não toca fica na versão velha.
//
// Como funciona: cada publicação sobe a versão em DOIS lugares iguais:
//   1. window.RETENLY_VERSION no index.html
//   2. version.json na raiz
// A página busca version.json sem cache ao abrir, ao voltar para a
// aba/app, ao focar, ao voltar a internet e a cada 60s. Achou versão
// nova: recarrega SOZINHA com ?v=<versão>&r=<agora> (fura o cache da
// página; assets levam ?v=<versão> no index.html), preservando os
// demais parâmetros e o hash.
//
// Segurança — nunca perde digitação: se o comerciante está digitando
// (campo editável focado), alterou algum campo ainda na tela ou tem
// diálogo aberto, a recarga ADIA e retesta a cada 10s, mostrando
// aviso discreto com botão "Atualizar agora" para quem quiser já.
// Campo alterado que sai da tela (salvou/fechou e a tela redesenhou)
// libera a atualização sozinho.
//
// Anti-loop: se recarregou para a versão X e o servidor ainda entregou
// HTML antigo (cache teimoso), não recarrega de novo por 5 minutos;
// mostra o aviso com botão em vez de girar em loop no celular.
//
// Módulo puro na lógica (testes Node); bootstrap só com window/document.
(function (global) {
  'use strict';

  var CHECK_MS = 60 * 1000;
  var RETRY_MS = 10 * 1000;
  var LOOP_GUARD_MS = 5 * 60 * 1000;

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

  // URL de atualização: mesmo caminho/parâmetros/hash, v=<versão> e
  // r=<instante> para furar qualquer cache da página.
  function updateUrl(href, version, now) {
    var url = new URL(href);
    url.searchParams.set('v', String(version));
    if (now) url.searchParams.set('r', String(now));
    return url.toString();
  }

  function versionJsonUrl(href, now) {
    var url = new URL('version.json', href);
    url.searchParams.set('t', String(now));
    return url.toString();
  }

  // Campo onde a pessoa digita/escolhe: recarregar com ele focado
  // pode perder o que está sendo escrito.
  function isEditableField(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    var tag = String(el.tagName || '').toUpperCase();
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag !== 'INPUT') return false;
    var type = String(el.type || 'text').toLowerCase();
    return ['hidden', 'button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image'].indexOf(type) === -1;
  }

  // Decisão pura: só recarrega sozinho quando nada pode se perder e
  // não é repetição de tentativa que o cache já frustrou.
  function shouldAutoReload(state) {
    state = state || {};
    if (state.focusedEditable) return false;
    if (state.dirtyFields > 0) return false;
    if (state.dialogOpen) return false;
    if (state.workInProgress) return false;
    if (state.attemptedRecently) return false;
    return true;
  }

  var api = {
    isNewerVersion: isNewerVersion,
    updateUrl: updateUrl,
    versionJsonUrl: versionJsonUrl,
    isEditableField: isEditableField,
    shouldAutoReload: shouldAutoReload,
    CHECK_MS: CHECK_MS,
    RETRY_MS: RETRY_MS
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.RetenlyVersionCheck = api;

  // ---- Bootstrap no navegador -------------------------------------------
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var ATTEMPT_KEY = 'retenly-update-attempt';
  var pendingVersion = '';
  var retryTimer = null;
  var checking = false;

  // Marca campo alterado pela pessoa; enquanto ele estiver na tela,
  // a atualização espera. Salvou/fechou -> tela redesenha -> some.
  document.addEventListener('input', markDirty, true);
  document.addEventListener('change', markDirty, true);
  function markDirty(event) {
    var el = event && event.target;
    var tag = el && String(el.tagName || '').toUpperCase();
    if (isEditableField(el) || tag === 'SELECT' || (tag === 'INPUT' && ['checkbox', 'radio', 'file'].indexOf(String(el.type || '').toLowerCase()) !== -1)) {
      try { el.setAttribute('data-retenly-dirty', '1'); } catch (err) {}
    }
  }

  function dirtyCount() {
    return document.querySelectorAll('[data-retenly-dirty="1"]').length;
  }

  function dialogOpen() {
    return Boolean(document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]'));
  }

  // Trabalho em andamento que a recarga apagaria: prévia de importação
  // conferida linha a linha, formulário marcado para preservar e
  // qualquer campo alterado (dirty). Atualização espera terminar.
  function workInProgress() {
    return Boolean(document.querySelector('#importPreview, [data-preserve-update="1"]'));
  }

  function attemptedRecently(version) {
    try {
      var raw = window.sessionStorage.getItem(ATTEMPT_KEY);
      if (!raw) return false;
      var attempt = JSON.parse(raw);
      return attempt.version === version && (Date.now() - attempt.at) < LOOP_GUARD_MS;
    } catch (err) { return false; }
  }

  function rememberAttempt(version) {
    try {
      window.sessionStorage.setItem(ATTEMPT_KEY, JSON.stringify({ version: version, at: Date.now() }));
    } catch (err) {}
  }

  function reloadNow(version) {
    rememberAttempt(version);
    window.location.replace(updateUrl(window.location.href, version, Date.now()));
  }

  function showWaitingBanner(version) {
    if (document.getElementById('retenlyUpdateBanner')) return;
    var bar = document.createElement('div');
    bar.id = 'retenlyUpdateBanner';
    bar.setAttribute('role', 'status');
    bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:200;' +
      'display:flex;gap:10px;align-items:center;flex-wrap:wrap;' +
      'background:#0a4630;color:#f2f8f2;border-radius:14px;padding:12px 14px;' +
      'box-shadow:0 12px 32px rgba(0,0,0,.28);font-family:inherit';
    var text = document.createElement('span');
    text.textContent = 'Versão nova pronta. Atualiza sozinho quando você terminar.';
    text.style.cssText = 'flex:1 1 160px;font-weight:700';
    var update = document.createElement('button');
    update.type = 'button';
    update.textContent = 'Atualizar agora';
    update.style.cssText = 'min-height:48px;padding:10px 16px;border:0;border-radius:10px;' +
      'background:#c8f169;color:#20350a;font-weight:800;cursor:pointer';
    update.addEventListener('click', function () { reloadNow(version); });
    bar.appendChild(text);
    bar.appendChild(update);
    document.body.appendChild(bar);
  }

  function hideWaitingBanner() {
    var bar = document.getElementById('retenlyUpdateBanner');
    if (bar) bar.remove();
  }

  function tryApplyPending() {
    if (!pendingVersion) return;
    var safe = shouldAutoReload({
      focusedEditable: isEditableField(document.activeElement),
      dirtyFields: dirtyCount(),
      dialogOpen: dialogOpen(),
      workInProgress: workInProgress(),
      attemptedRecently: attemptedRecently(pendingVersion)
    });
    if (safe) {
      hideWaitingBanner();
      reloadNow(pendingVersion);
      return;
    }
    showWaitingBanner(pendingVersion);
    if (!retryTimer) {
      retryTimer = window.setInterval(function () {
        if (!pendingVersion) {
          window.clearInterval(retryTimer);
          retryTimer = null;
          return;
        }
        tryApplyPending();
      }, RETRY_MS);
    }
  }

  function check() {
    var current = window.RETENLY_VERSION;
    if (!current || typeof fetch !== 'function' || checking) return;
    checking = true;
    fetch(versionJsonUrl(window.location.href, Date.now()), {
      cache: 'no-store',
      credentials: 'same-origin'
    })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        checking = false;
        if (data && isNewerVersion(current, data.version)) {
          pendingVersion = String(data.version);
          tryApplyPending();
        }
      })
      .catch(function () { checking = false; /* offline: tenta na próxima */ });
  }

  global.RetenlyVersionCheck.start = function () {
    check();
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') check();
    });
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    window.addEventListener('online', check);
    window.setInterval(check, CHECK_MS);
  };
})(typeof window !== 'undefined' ? window : globalThis);

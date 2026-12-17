// Retenly — service worker mínimo para notificação push (cliente quente
// com o app fechado). Sem cache de páginas: o app continua sempre buscando
// a versão nova; aqui só tratamos push e o toque na notificação.
self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Fetch passthrough: ajuda o Chrome a oferecer a instalação do app
// (beforeinstallprompt) sem cachear nada — página sempre da rede.
self.addEventListener('fetch', () => {});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || '🔥 Cliente quer agendar';
  const replyId = data.reply_id || data.replyId || '';
  const url = data.url || (replyId ? './?resposta=' + encodeURIComponent(replyId) : './');
  const icon = new URL('icon-192.png', self.registration.scope).href;
  const options = {
    body: data.body || 'Cliente quente esperando. Toque para responder agora.',
    icon,
    badge: icon,
    // Tag única por resposta: cada cliente quente aparece na barra,
    // sem substituir/esconder o aviso anterior.
    tag: data.tag || (replyId ? 'retenly-quente-' + replyId : 'retenly-quente-' + Date.now()),
    renotify: true,
    requireInteraction: true,
    silent: false,
    timestamp: Date.now(),
    vibrate: [300, 120, 300, 120, 500],
    actions: [
      { action: 'responder', title: 'Responder agora' },
      { action: 'abrir', title: 'Abrir Retenly' },
    ],
    data: { url, reply_id: replyId },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || './';
  const url = new URL(target, self.registration.scope).href;
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (clients) => {
        // Nunca cair na aba do convite: ela não abre resposta. Prefere
        // aba do app; se só houver convite, navega ela para o app.
        const appClient = clients.find((c) => !/\/convite\.html/.test(new URL(c.url).pathname));
        if (appClient && 'focus' in appClient) {
          appClient.postMessage({ type: 'retenly-open-reply', url });
          return appClient.focus();
        }
        const anyClient = clients[0];
        if (anyClient && 'navigate' in anyClient) {
          const navigated = await anyClient.navigate(url).catch(() => null);
          if (navigated && 'focus' in navigated) return navigated.focus();
        }
        return self.clients.openWindow(url);
      }),
  );
});

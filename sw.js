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
  const title = data.title || '🔥 Cliente quente no Retenly';
  const options = {
    body: data.body || 'Um cliente quer agendar. Responda agora para não perder a venda.',
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    tag: data.tag || 'retenly-cliente-quente',
    renotify: true,
    requireInteraction: true,
    vibrate: [220, 110, 220, 110, 340],
    data: { url: data.url || './?resposta=' },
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
      .then((clients) => {
        for (const client of clients) {
          if ('focus' in client) {
            client.postMessage({ type: 'retenly-open-reply', url });
            return client.focus();
          }
        }
        return self.clients.openWindow(url);
      }),
  );
});

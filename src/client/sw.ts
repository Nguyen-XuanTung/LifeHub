/// <reference lib="webworker" />

declare const self: ServiceWorkerGlobalScope;
declare const __APP_BUILD_ID__: string | undefined;

const APP_VERSION =
  typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__ ? __APP_BUILD_ID__ : 'dev';
const CACHE_PREFIX = 'lifehub-shell-';
const CACHE_VERSION = `${CACHE_PREFIX}${APP_VERSION}`;
const HANDOFF_CACHE = 'lifehub-handoff-v1';

const SHELL_URLS = [
  '/',
  '/manifest.webmanifest',
  '/icons/logo.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
];

async function precacheShell(): Promise<void> {
  const cache = await caches.open(CACHE_VERSION);
  await Promise.all(
    SHELL_URLS.map(async (shellPath) => {
      try {
        const res = await fetch(
          new Request(shellPath, { cache: 'reload', credentials: 'same-origin' }),
        );
        if (res.ok) {
          await cache.put(shellPath, res);
        }
      } catch {
        // Ignore single-asset failure during install so offline resume stays resilient
      }
    }),
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheShell());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_VERSION)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data as { type?: string } | null | undefined;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
    return;
  }

  if (data.type === 'GET_VERSION') {
    event.ports[0]?.postMessage({ version: APP_VERSION });
    return;
  }

  if (data.type === 'CLEAR_PRIVATE_CACHE') {
    event.waitUntil(caches.delete(HANDOFF_CACHE));
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API responses, build version manifest, or Service Worker script
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname === '/version.json' ||
    url.pathname === '/sw.js'
  ) {
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            void caches.open(CACHE_VERSION).then((c) => c.put('/', copy));
          }
          return res;
        })
        .catch(async () => {
          const currentCache = await caches.open(CACHE_VERSION);
          const cachedCurrent = await currentCache.match('/');
          if (cachedCurrent) return cachedCurrent;
          const cachedAny = await caches.match('/');
          return cachedAny ?? new Response('Offline', { status: 503 });
        }),
    );
    return;
  }

  // Vite content-hashed static bundles are safe for cache-first within the versioned cache
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(CACHE_VERSION).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        if (res.ok) {
          void cache.put(req, res.clone());
        }
        return res;
      }),
    );
    return;
  }

  // Icons and manifest use network-first so updated icons/manifest take effect promptly
  if (url.pathname.startsWith('/icons/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            void caches.open(CACHE_VERSION).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(async () => {
          const currentCache = await caches.open(CACHE_VERSION);
          const cached = (await currentCache.match(req)) ?? (await caches.match(req));
          return cached ?? new Response('Offline', { status: 503 });
        }),
    );
  }
});

interface PushPayloadData {
  title?: string;
  body?: string;
  tag?: string;
  handoffPath?: string;
  occurrenceId?: string;
  appId?: string | null;
}

self.addEventListener('push', (event) => {
  let payload: PushPayloadData = {};
  if (event.data) {
    try {
      payload = event.data.json() as PushPayloadData;
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = payload.title || 'Nhắc nhở LifeHub';
  const body = payload.body || 'Chạm để mở hoạt động của bạn.';
  const handoffPath =
    payload.handoffPath && payload.handoffPath.startsWith('/') ? payload.handoffPath : '/';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: payload.tag || 'lifehub-reminder',
      data: {
        handoffPath,
        occurrenceId: payload.occurrenceId ?? null,
        appId: payload.appId ?? null,
      },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification.data ?? {}) as {
    handoffPath?: string;
    occurrenceId?: string | null;
  };
  const targetPath =
    typeof data.handoffPath === 'string' && data.handoffPath.startsWith('/')
      ? data.handoffPath
      : '/';
  const targetUrl = new URL(targetPath, self.location.origin).toString();

  event.waitUntil(
    (async () => {
      // Persist last clicked handoff so a cold-launched iOS PWA falling back to start_url still opens it
      try {
        const cache = await caches.open(HANDOFF_CACHE);
        await cache.put(
          '/handoff-pending',
          new Response(
            JSON.stringify({
              handoffPath: targetPath,
              occurrenceId: data.occurrenceId ?? null,
              clickedAt: Date.now(),
            }),
            { headers: { 'Content-Type': 'application/json' } },
          ),
        );
      } catch {
        // Ignore storage errors
      }

      const clientsList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of clientsList) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          await client.focus();
          if ('navigate' in client) {
            await client.navigate(targetUrl);
          }
          return;
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })(),
  );
});

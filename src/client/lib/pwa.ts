export interface PwaCapabilities {
  isStandalone: boolean;
  isIosDevice: boolean;
  serviceWorkerSupported: boolean;
  pushSupported: boolean;
  notificationSupported: boolean;
  permission: NotificationPermission | 'unsupported';
}

export const AUTO_UPDATE_STORAGE_KEY = 'lh_auto_update_when_safe';
export const AUTO_RELOAD_GUARD_KEY = 'lh_last_update_reload';

export function detectPwaCapabilities(): PwaCapabilities {
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    Boolean(nav.standalone) || window.matchMedia('(display-mode: standalone)').matches;
  const ua = nav.userAgent || '';
  const isIosDevice = /iPhone|iPad|iPod/i.test(ua);
  const serviceWorkerSupported = 'serviceWorker' in navigator;
  const notificationSupported = 'Notification' in window;
  const pushSupported = serviceWorkerSupported && 'PushManager' in window && notificationSupported;

  return {
    isStandalone,
    isIosDevice,
    serviceWorkerSupported,
    pushSupported,
    notificationSupported,
    permission: notificationSupported ? Notification.permission : 'unsupported',
  };
}

export function isSafeToAutoApplyUpdate(params: {
  isOnline: boolean;
  pendingOutboxCount: number;
  hasOpenDialog: boolean;
  hasActiveFormInput: boolean;
}): boolean {
  return (
    params.isOnline &&
    params.pendingOutboxCount === 0 &&
    !params.hasOpenDialog &&
    !params.hasActiveFormInput
  );
}

export function canTriggerAutoReload(
  targetVersion: string,
  storage: Pick<Storage, 'getItem'> | null,
  nowMs = Date.now(),
): boolean {
  if (!storage || !targetVersion) return true;
  try {
    const raw = storage.getItem(AUTO_RELOAD_GUARD_KEY);
    if (!raw) return true;
    const parsed = JSON.parse(raw) as { version?: string; at?: number };
    if (parsed.version === targetVersion) return false;
    if (typeof parsed.at === 'number' && nowMs - parsed.at < 15_000) return false;
    return true;
  } catch {
    return true;
  }
}

export function markAutoReloadAttempt(
  targetVersion: string,
  storage: Pick<Storage, 'setItem'> | null,
  nowMs = Date.now(),
): void {
  if (!storage || !targetVersion) return;
  try {
    storage.setItem(AUTO_RELOAD_GUARD_KEY, JSON.stringify({ version: targetVersion, at: nowMs }));
  } catch {
    // Ignore storage restriction
  }
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

export async function registerLifeHubServiceWorker(
  onUpdateAvailable: (waitingWorker: ServiceWorker) => void,
): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });

    const trackInstalling = (worker: ServiceWorker | null) => {
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          onUpdateAvailable(worker);
        }
      });
    };

    if (reg.waiting) {
      onUpdateAvailable(reg.waiting);
    }
    if (reg.installing) {
      trackInstalling(reg.installing);
    }
    reg.addEventListener('updatefound', () => {
      trackInstalling(reg.installing);
    });

    if (navigator.storage && navigator.storage.persist) {
      void navigator.storage.persist().catch(() => undefined);
    }
    return reg;
  } catch {
    return null;
  }
}

export async function subscribePushFromUserGesture(vapidPublicKey: string): Promise<{
  endpoint: string;
  keys: { p256dh: string; auth: string };
}> {
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('Trình duyệt hiện tại không hỗ trợ Web Push.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Quyền thông báo đã bị từ chối. Mở Cài đặt thiết bị để cấp lại quyền.'
        : 'Bạn chưa cấp quyền thông báo.',
    );
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const keyBytes = urlBase64ToUint8Array(vapidPublicKey);
    const applicationServerKey = new Uint8Array(keyBytes).buffer as ArrayBuffer;
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });
  }

  const json = sub.toJSON();
  const endpoint = sub.endpoint;
  const p256dh = json.keys?.['p256dh'];
  const auth = json.keys?.['auth'];
  if (!endpoint || !p256dh || !auth) {
    throw new Error('Không lấy được khóa PushSubscription hợp lệ từ trình duyệt.');
  }

  return {
    endpoint,
    keys: { p256dh, auth },
  };
}

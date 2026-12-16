import { api, assertAccountContext, captureAccountContext } from './api';

const CACHE = 'brokeriq-browser-push';
const marker = () => new URL('/_browser-push-owner', window.location.origin).href;
export const browserPushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && 'caches' in window;

export async function browserPushOwner(userId?: string) {
  if (!browserPushSupported()) return;
  const cache = await caches.open(CACHE);
  if (userId) await cache.put(marker(), new Response(userId));
  else {
    await cache.delete(marker());
    const registration = await navigator.serviceWorker.getRegistration('/');
    const notices = await registration?.getNotifications();
    notices?.forEach((notice) => notice.close());
  }
}

export async function enableBrowserPush() {
  const context = captureAccountContext();
  if (!context.userId) throw new Error('Sign in again to enable browser notifications.');
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Browser notification permission was not granted.');
  assertAccountContext(context);
  await navigator.serviceWorker.register('/sw.js');
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await api<{ publicKey: string }>('/public/webpush-key', { auth: false });
  const chars = atob((publicKey + '='.repeat((4 - (publicKey.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  const serverKey = Uint8Array.from(chars, (char) => char.charCodeAt(0));
  let subscription = await reg.pushManager.getSubscription();
  if (subscription) {
    const existing = subscription.options.applicationServerKey;
    if (!existing || new Uint8Array(existing).some((value, index) => value !== serverKey[index])) {
      await subscription.unsubscribe();
      subscription = null;
    }
  }
  if (!subscription) subscription = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey });
  assertAccountContext(context);
  await api('/me/push-tokens', { method: 'POST', body: { platform: 'web', token: JSON.stringify(subscription.toJSON()) }, ownerContext: context });
  assertAccountContext(context);
  await browserPushOwner(context.userId);
}

export async function disableBrowserPush() {
  const context = captureAccountContext();
  await browserPushOwner();
  await api('/me/push-tokens/web-state', { method: 'DELETE', ownerContext: context });
  assertAccountContext(context);
  const registration = await navigator.serviceWorker.getRegistration('/');
  await (await registration?.pushManager.getSubscription())?.unsubscribe();
}

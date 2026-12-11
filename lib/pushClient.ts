/**
 * Browser glue for Web Push opt-in, shared by the notifications bell panel
 * and the installed-app opt-in card. Server side already exists:
 * GET /api/notifications/vapid-public-key, POST/DELETE
 * /api/notifications/subscribe. All user-facing errors are Arabic.
 */
import {
  decidePushOptInState,
  urlBase64ToUint8Array,
  type PushOptInState,
} from './notifications';
import { detectPwaEnvironment, isPwaStandaloneMode } from './pwaInstall';

export function isPushSupported(): boolean {
  return typeof window !== 'undefined'
    && 'Notification' in window
    && 'serviceWorker' in navigator
    && 'PushManager' in window;
}

export function isStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false;
  const legacyStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const displayModeStandalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
  return isPwaStandaloneMode(displayModeStandalone, legacyStandalone);
}

export function isIosDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string; brands?: Array<{ brand: string }> };
  };
  return detectPwaEnvironment({
    userAgent: nav.userAgent || '',
    platform: nav.platform,
    maxTouchPoints: nav.maxTouchPoints,
    userAgentDataPlatform: nav.userAgentData?.platform,
    userAgentDataBrands: nav.userAgentData?.brands?.map(({ brand }) => brand),
  }).platform === 'ios';
}

/**
 * The active service worker registration, or null. serviceWorker.ready can
 * hang forever if registration failed, so it is raced with a timeout.
 */
async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (existing) return existing;
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => { window.setTimeout(() => resolve(null), 4000); }),
    ]);
  } catch {
    return null;
  }
}

async function getExistingSubscription(): Promise<PushSubscription | null> {
  const registration = await getRegistration();
  if (!registration) return null;
  try {
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

/** Current opt-in state for UI rendering. Never throws. */
export async function getPushOptInState(): Promise<PushOptInState> {
  const supported = isPushSupported();
  const subscribed = supported ? Boolean(await getExistingSubscription()) : false;
  return decidePushOptInState({
    supported,
    isIos: isIosDevice(),
    standalone: isStandaloneApp(),
    permission: supported ? Notification.permission : 'unsupported',
    subscribed,
  });
}

export type PushActionResult = { ok: true } | { ok: false; error: string };

/** This device's current push endpoint, or null when not subscribed. */
export async function getCurrentPushEndpoint(): Promise<string | null> {
  if (!isPushSupported()) return null;
  const subscription = await getExistingSubscription();
  return subscription?.endpoint ?? null;
}

/**
 * Link this device's existing subscription to a booking so confirmation /
 * cancellation / transfer / reminder pushes reach it. The server validates
 * reference + phone; failures are reported, never thrown.
 */
export async function linkCurrentSubscriptionToBooking(
  referenceNumber: string,
  phoneNumber: string
): Promise<PushActionResult> {
  try {
    const endpoint = await getCurrentPushEndpoint();
    if (!endpoint) {
      return { ok: false, error: 'الإشعارات غير مفعّلة على هذا الجهاز بعد.' };
    }
    const response = await fetch('/api/notifications/link-booking', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ referenceNumber, phoneNumber, endpoint }),
    });
    if (!response.ok) {
      return { ok: false, error: await readServerError(response, 'تعذر ربط الإشعارات بالحجز الآن. حاول مرة أخرى.') };
    }
    return { ok: true };
  } catch (error) {
    console.warn('Booking push link failed:', error);
    return { ok: false, error: 'تعذر ربط الإشعارات بالحجز الآن. حاول مرة أخرى.' };
  }
}

async function readServerError(response: Response, fallback: string): Promise<string> {
  try {
    const data = await response.json();
    if (data && typeof data.error === 'string' && data.error) return data.error;
  } catch {
    // Non-JSON error body: use the fallback message.
  }
  return fallback;
}

/**
 * Full subscribe flow: permission → VAPID key → pushManager.subscribe →
 * save on the server. If saving fails, the browser subscription is rolled
 * back so the UI never claims notifications are on when they are not.
 */
export async function subscribeToPush(): Promise<PushActionResult> {
  if (!isPushSupported()) {
    return { ok: false, error: 'هذا المتصفح لا يدعم إشعارات الموقع.' };
  }
  try {
    const permission = await Notification.requestPermission();
    if (permission === 'denied') {
      return { ok: false, error: 'تم رفض إذن الإشعارات. يمكنك تفعيله من إعدادات المتصفح لهذا الموقع.' };
    }
    if (permission !== 'granted') {
      return { ok: false, error: 'لم يتم منح إذن الإشعارات بعد. حاول مرة أخرى ووافق على الطلب.' };
    }

    const keyResponse = await fetch('/api/notifications/vapid-public-key', { cache: 'no-store' });
    if (!keyResponse.ok) {
      return { ok: false, error: await readServerError(keyResponse, 'خدمة الإشعارات غير مهيأة بعد.') };
    }
    const { publicKey } = await keyResponse.json();
    if (typeof publicKey !== 'string' || !publicKey) {
      return { ok: false, error: 'خدمة الإشعارات غير مهيأة بعد.' };
    }

    const registration = await getRegistration();
    if (!registration) {
      return { ok: false, error: 'تعذر تجهيز خدمة الإشعارات على هذا الجهاز. حدّث الصفحة وحاول مرة أخرى.' };
    }

    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });

    const saveResponse = await fetch('/api/notifications/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(subscription.toJSON()),
    });
    if (!saveResponse.ok) {
      const error = await readServerError(saveResponse, 'تعذر حفظ الاشتراك الآن. حاول مرة أخرى.');
      await subscription.unsubscribe().catch(() => false);
      return { ok: false, error };
    }

    return { ok: true };
  } catch (error) {
    console.warn('Push subscribe failed:', error);
    return { ok: false, error: 'تعذر تفعيل الإشعارات الآن. حاول مرة أخرى.' };
  }
}

/** Unsubscribe this device in the browser and remove it from the server. */
export async function unsubscribeFromPush(): Promise<PushActionResult> {
  if (!isPushSupported()) return { ok: true };
  try {
    const subscription = await getExistingSubscription();
    if (!subscription) return { ok: true };
    const endpoint = subscription.endpoint;
    await subscription.unsubscribe();
    // Best effort: a leftover server row is cleaned by the send route when
    // the push service reports the endpoint gone (404/410).
    await fetch('/api/notifications/subscribe', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint }),
    }).catch(() => null);
    return { ok: true };
  } catch (error) {
    console.warn('Push unsubscribe failed:', error);
    return { ok: false, error: 'تعذر إيقاف الإشعارات الآن. حاول مرة أخرى.' };
  }
}

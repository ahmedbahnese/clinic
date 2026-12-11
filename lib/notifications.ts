/**
 * Pure logic for the notifications bell + push opt-in (Ahmed 2026-12-11).
 *
 * Announcements are public hospital announcements stored by the staff send
 * route. Read/deleted state is per device (visitors have no accounts), kept
 * in localStorage as id lists. Everything here is side-effect free so it can
 * be unit-tested; browser glue lives in lib/pushClient.ts and the components.
 */

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  image_url: string | null;
  url: string;
  created_at: string;
}

export const NOTIF_READ_IDS_KEY = 'bsch_notif_read_ids';
export const NOTIF_DELETED_IDS_KEY = 'bsch_notif_deleted_ids';
export const NOTIF_OPTIN_DISMISSED_KEY = 'bsch_notif_optin_dismissed';

/** Parse a stored id list, tolerating missing/corrupt storage. */
export function parseStoredIds(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((v): v is string => typeof v === 'string' && v.length > 0))];
  } catch {
    return [];
  }
}

export function serializeIds(ids: readonly string[]): string {
  return JSON.stringify([...new Set(ids)]);
}

/** Announcements still shown on this device (deleted ones removed), order kept. */
export function visibleAnnouncements(
  items: readonly AnnouncementItem[],
  deletedIds: readonly string[],
): AnnouncementItem[] {
  const deleted = new Set(deletedIds);
  return items.filter((item) => !deleted.has(item.id));
}

/** Badge count: visible announcements not yet marked read on this device. */
export function unreadCount(
  items: readonly AnnouncementItem[],
  readIds: readonly string[],
  deletedIds: readonly string[],
): number {
  const read = new Set(readIds);
  return visibleAnnouncements(items, deletedIds).filter((item) => !read.has(item.id)).length;
}

/** Badge label: empty when nothing is unread, capped at 9+. */
export function badgeLabel(count: number): string {
  if (count <= 0) return '';
  return count > 9 ? '9+' : String(count);
}

export function markRead(readIds: readonly string[], id: string): string[] {
  return readIds.includes(id) ? [...readIds] : [...readIds, id];
}

export function markAllRead(
  readIds: readonly string[],
  items: readonly AnnouncementItem[],
): string[] {
  return [...new Set([...readIds, ...items.map((item) => item.id)])];
}

export function markDeleted(deletedIds: readonly string[], id: string): string[] {
  return deletedIds.includes(id) ? [...deletedIds] : [...deletedIds, id];
}

/**
 * Drop stored ids that no longer appear in the fetched list, so localStorage
 * does not grow forever as announcements age out of the latest-20 window.
 */
export function pruneIds(ids: readonly string[], items: readonly AnnouncementItem[]): string[] {
  const present = new Set(items.map((item) => item.id));
  return ids.filter((id) => present.has(id));
}

/** Only same-origin paths may be linked from an announcement item. */
export function safeAnnouncementPath(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) return null;
  return trimmed;
}

function arabicUnit(count: number, one: string, two: string, few: string, many: string): string {
  if (count === 1) return one;
  if (count === 2) return two;
  if (count >= 3 && count <= 10) return `${count} ${few}`;
  return `${count} ${many}`;
}

/** Short Arabic relative time for announcement timestamps. */
export function formatRelativeTimeAr(createdAtIso: string, nowMs: number): string {
  const createdMs = Date.parse(createdAtIso);
  if (Number.isNaN(createdMs)) return '';
  const diffSeconds = Math.floor((nowMs - createdMs) / 1000);
  if (diffSeconds < 60) return 'الآن';

  const minutes = Math.floor(diffSeconds / 60);
  if (minutes < 60) return `منذ ${arabicUnit(minutes, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة')}`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `منذ ${arabicUnit(hours, 'ساعة', 'ساعتين', 'ساعات', 'ساعة')}`;

  const days = Math.floor(hours / 24);
  if (days < 30) return `منذ ${arabicUnit(days, 'يوم', 'يومين', 'أيام', 'يوم')}`;

  try {
    return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' })
      .format(new Date(createdMs));
  } catch {
    return new Date(createdMs).toISOString().slice(0, 10);
  }
}

/** Convert a base64url VAPID public key to the Uint8Array pushManager expects. */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

export type PushOptInState =
  | 'unsupported'
  | 'ios-install-required'
  | 'denied'
  | 'subscribed'
  | 'not-subscribed';

export interface PushOptInInputs {
  /** Notification + serviceWorker + PushManager all present. */
  supported: boolean;
  isIos: boolean;
  standalone: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
}

/**
 * Decide which opt-in UI to show. On iOS, push APIs only exist inside the
 * installed app, so an unsupported iOS browser tab means "install first",
 * not "unsupported device".
 */
export function decidePushOptInState(inputs: PushOptInInputs): PushOptInState {
  if (!inputs.supported) {
    return inputs.isIos && !inputs.standalone ? 'ios-install-required' : 'unsupported';
  }
  if (inputs.permission === 'denied') return 'denied';
  if (inputs.subscribed) return 'subscribed';
  return 'not-subscribed';
}

/**
 * The installed-app opt-in card shows once: only in standalone mode, only
 * when subscribing is actually possible and not already done, and never
 * after the visitor dismissed it or denied permission.
 */
export function shouldShowOptInCard(inputs: {
  standalone: boolean;
  state: PushOptInState;
  dismissed: boolean;
}): boolean {
  return inputs.standalone && inputs.state === 'not-subscribed' && !inputs.dismissed;
}

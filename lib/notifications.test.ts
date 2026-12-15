import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  badgeLabel,
  decidePushOptInState,
  formatRelativeTimeAr,
  markAllRead,
  markDeleted,
  markRead,
  parseStoredIds,
  pruneIds,
  safeAnnouncementPath,
  serializeIds,
  shouldShowOptInCard,
  unreadCount,
  urlBase64ToUint8Array,
  visibleAnnouncements,
  type AnnouncementItem,
} from './notifications.ts';

// Notifications bell + push opt-in (Ahmed 2026-12-11): bell in the header
// opening the latest announcements with per-device mark-as-read/delete, plus
// notification opt-in inside the panel and as a one-time card in the
// installed app. Announcements are stored by the staff send route BEFORE the
// broadcast so they reach the bell even with zero push subscribers.

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

const item = (id: string): AnnouncementItem => ({
  id,
  title: `إعلان ${id}`,
  body: 'نص الإعلان',
  image_url: null,
  url: '/',
  created_at: '2026-12-11T04:00:00.000Z',
});

test('parseStoredIds tolerates missing/corrupt storage and dedupes', () => {
  assert.deepEqual(parseStoredIds(null), []);
  assert.deepEqual(parseStoredIds(undefined), []);
  assert.deepEqual(parseStoredIds(''), []);
  assert.deepEqual(parseStoredIds('not json'), []);
  assert.deepEqual(parseStoredIds('{"a":1}'), []);
  assert.deepEqual(parseStoredIds('["a","b","a",3,""]'), ['a', 'b']);
  assert.equal(serializeIds(['a', 'a', 'b']), '["a","b"]');
});

test('visibleAnnouncements hides deleted items and keeps order', () => {
  const items = [item('1'), item('2'), item('3')];
  assert.deepEqual(visibleAnnouncements(items, ['2']).map((i) => i.id), ['1', '3']);
  assert.deepEqual(visibleAnnouncements(items, []).map((i) => i.id), ['1', '2', '3']);
  assert.deepEqual(visibleAnnouncements(items, ['1', '2', '3']), []);
});

test('unreadCount counts visible items not marked read', () => {
  const items = [item('1'), item('2'), item('3'), item('4')];
  assert.equal(unreadCount(items, [], []), 4);
  assert.equal(unreadCount(items, ['1', '3'], []), 2);
  // Deleted items never count, read or not.
  assert.equal(unreadCount(items, [], ['2', '4']), 2);
  assert.equal(unreadCount(items, ['1'], ['1']), 3);
  assert.equal(unreadCount([], [], []), 0);
});

test('badgeLabel hides zero and caps at 9+', () => {
  assert.equal(badgeLabel(0), '');
  assert.equal(badgeLabel(-1), '');
  assert.equal(badgeLabel(1), '1');
  assert.equal(badgeLabel(9), '9');
  assert.equal(badgeLabel(10), '9+');
  assert.equal(badgeLabel(20), '9+');
});

test('markRead/markAllRead/markDeleted are pure and dedupe', () => {
  const read = ['1'];
  assert.deepEqual(markRead(read, '2'), ['1', '2']);
  assert.deepEqual(markRead(read, '1'), ['1']);
  assert.deepEqual(read, ['1'], 'input array must not be mutated');

  assert.deepEqual(markAllRead(['1'], [item('1'), item('2')]), ['1', '2']);
  assert.deepEqual(markDeleted([], '3'), ['3']);
  assert.deepEqual(markDeleted(['3'], '3'), ['3']);
});

test('pruneIds drops ids that aged out of the fetched window', () => {
  const items = [item('2'), item('3')];
  assert.deepEqual(pruneIds(['1', '2', '3', '4'], items), ['2', '3']);
  assert.deepEqual(pruneIds([], items), []);
  assert.deepEqual(pruneIds(['1'], []), []);
});

test('safeAnnouncementPath only allows same-origin paths', () => {
  assert.equal(safeAnnouncementPath('/'), '/');
  assert.equal(safeAnnouncementPath('/appointments/new'), '/appointments/new');
  assert.equal(safeAnnouncementPath('//evil.example'), null);
  assert.equal(safeAnnouncementPath('https://evil.example'), null);
  assert.equal(safeAnnouncementPath('/\\evil'), null);
  assert.equal(safeAnnouncementPath(''), null);
  assert.equal(safeAnnouncementPath(null), null);
  assert.equal(safeAnnouncementPath(undefined), null);
});

test('formatRelativeTimeAr renders Arabic relative times', () => {
  const now = Date.parse('2026-12-11T12:00:00.000Z');
  const ago = (ms: number) => new Date(now - ms).toISOString();
  assert.equal(formatRelativeTimeAr(ago(10_000), now), 'الآن');
  assert.equal(formatRelativeTimeAr(ago(60_000), now), 'منذ دقيقة');
  assert.equal(formatRelativeTimeAr(ago(2 * 60_000), now), 'منذ دقيقتين');
  assert.equal(formatRelativeTimeAr(ago(5 * 60_000), now), 'منذ 5 دقائق');
  assert.equal(formatRelativeTimeAr(ago(15 * 60_000), now), 'منذ 15 دقيقة');
  assert.equal(formatRelativeTimeAr(ago(60 * 60_000), now), 'منذ ساعة');
  assert.equal(formatRelativeTimeAr(ago(2 * 60 * 60_000), now), 'منذ ساعتين');
  assert.equal(formatRelativeTimeAr(ago(5 * 60 * 60_000), now), 'منذ 5 ساعات');
  assert.equal(formatRelativeTimeAr(ago(24 * 60 * 60_000), now), 'منذ يوم');
  assert.equal(formatRelativeTimeAr(ago(2 * 24 * 60 * 60_000), now), 'منذ يومين');
  assert.equal(formatRelativeTimeAr(ago(5 * 24 * 60 * 60_000), now), 'منذ 5 أيام');
  assert.match(formatRelativeTimeAr(ago(90 * 24 * 60 * 60_000), now), /2026/);
  assert.equal(formatRelativeTimeAr('not-a-date', now), '');
  // Clock skew: a slightly future timestamp reads as now, not negative.
  assert.equal(formatRelativeTimeAr(ago(-30_000), now), 'الآن');
});

test('urlBase64ToUint8Array decodes base64url VAPID keys', () => {
  assert.deepEqual([...urlBase64ToUint8Array('AQID')], [1, 2, 3]);
  // '-' and '_' are the base64url alphabet (0xfb 0xff -> '-_8').
  assert.deepEqual([...urlBase64ToUint8Array('-_8')], [251, 255]);
  // Unpadded input of length % 4 == 2 or 3 still decodes.
  assert.deepEqual([...urlBase64ToUint8Array('AQI')], [1, 2]);
  assert.deepEqual([...urlBase64ToUint8Array('AQ')], [1]);
});

test('decidePushOptInState covers unsupported/iOS/denied/subscribed', () => {
  const base = { supported: true, isIos: false, standalone: false, permission: 'default' as const, subscribed: false };
  assert.equal(decidePushOptInState(base), 'not-subscribed');
  assert.equal(decidePushOptInState({ ...base, subscribed: true, permission: 'granted' }), 'subscribed');
  assert.equal(decidePushOptInState({ ...base, permission: 'denied' }), 'denied');
  // iOS browser tab: no push APIs, but the fix is installing, not a new device.
  assert.equal(
    decidePushOptInState({ supported: false, isIos: true, standalone: false, permission: 'unsupported', subscribed: false }),
    'ios-install-required',
  );
  // Old iOS installed app without push APIs is genuinely unsupported.
  assert.equal(
    decidePushOptInState({ supported: false, isIos: true, standalone: true, permission: 'unsupported', subscribed: false }),
    'unsupported',
  );
  assert.equal(
    decidePushOptInState({ supported: false, isIos: false, standalone: false, permission: 'unsupported', subscribed: false }),
    'unsupported',
  );
});

test('shouldShowOptInCard only in the installed app, once, when subscribable', () => {
  assert.equal(shouldShowOptInCard({ standalone: true, state: 'not-subscribed', dismissed: false }), true);
  assert.equal(shouldShowOptInCard({ standalone: false, state: 'not-subscribed', dismissed: false }), false);
  assert.equal(shouldShowOptInCard({ standalone: true, state: 'not-subscribed', dismissed: true }), false);
  assert.equal(shouldShowOptInCard({ standalone: true, state: 'subscribed', dismissed: false }), false);
  assert.equal(shouldShowOptInCard({ standalone: true, state: 'denied', dismissed: false }), false);
  assert.equal(shouldShowOptInCard({ standalone: true, state: 'unsupported', dismissed: false }), false);
});

test('send route stores the announcement BEFORE reading subscriptions', () => {
  const src = read('app/api/staff/notifications/send/route.ts');
  const insertAt = src.indexOf(".from('announcements')");
  const subscriptionsAt = src.indexOf(".from('web_push_subscriptions')");
  assert.ok(insertAt > -1, 'send route must insert into announcements');
  assert.ok(subscriptionsAt > -1, 'send route must still read subscriptions');
  assert.ok(
    insertAt < subscriptionsAt,
    'announcement must be stored before the subscriber check so it reaches the bell with 0 subscribers',
  );
  // Insert failure sends nothing (fail closed with an Arabic 500).
  assert.match(src, /announcementError/);
  assert.match(src, /تعذر حفظ الإعلان الآن، ولم يتم إرسال أي إشعار/);
  // Both success paths report the stored announcement id.
  assert.equal((src.match(/announcementId/g) || []).length >= 3, true);
  // Existing guards stay: identifier block + admin-only + rate limit.
  assert.match(src, /containsLikelyIdentifier/);
  assert.match(src, /staffUser\.role !== 'ADMIN'/);
  assert.match(src, /webpush_broadcast_/);
});

test('announcements endpoint returns latest 20, newest first, publicly cacheable', () => {
  const src = read('app/api/notifications/announcements/route.ts');
  assert.match(src, /\.from\('announcements'\)/);
  assert.match(src, /\.order\('created_at', \{ ascending: false \}\)/);
  assert.match(src, /\.limit\(20\)/);
  assert.match(src, /Cache-Control': 'public, max-age=60'/);
  // Unconfigured Supabase degrades to an empty bell, not an error page.
  assert.match(src, /isSupabaseAdminConfigured\(\)/);
  assert.match(src, /announcements: \[\]/);
});

test('announcements migration mirrors web_push_subscriptions RLS', () => {
  const sql = read('supabase/migrations/20261211000000_announcements.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.announcements/);
  assert.match(sql, /id UUID PRIMARY KEY DEFAULT gen_random_uuid\(\)/);
  assert.match(sql, /created_at TIMESTAMPTZ NOT NULL DEFAULT timezone\('utc'::text, now\(\)\)/);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_announcements_created_at/);
  assert.match(sql, /ALTER TABLE public\.announcements ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON TABLE public\.announcements FROM anon, authenticated/);
  assert.match(sql, /GRANT ALL ON TABLE public\.announcements TO service_role/);
});

test('bell is mounted in the public header and opt-in card in the layout', () => {
  const header = read('components/SiteHeader.tsx');
  assert.match(header, /import \{ NotificationsBell \} from '@\/components\/NotificationsBell'/);
  assert.equal((header.match(/<NotificationsBell \/>/g) || []).length, 2, 'desktop + mobile controls');
  const layout = read('app/layout.tsx');
  assert.match(layout, /<NotificationsOptInCard \/>/);
});

test('push client runs the full subscribe/unsubscribe flow', () => {
  const src = read('lib/pushClient.ts');
  assert.match(src, /Notification\.requestPermission\(\)/);
  assert.match(src, /\/api\/notifications\/vapid-public-key/);
  assert.match(src, /pushManager\.subscribe\(\{\s*userVisibleOnly: true/);
  assert.match(src, /applicationServerKey: urlBase64ToUint8Array\(publicKey\)/);
  assert.match(src, /fetch\('\/api\/notifications\/subscribe', \{\s*method: 'POST'/);
  assert.match(src, /method: 'DELETE'/);
});

test('bell opt-in section disappears once subscribed, with no disable button', () => {
  const src = read('components/NotificationsBell.tsx');
  assert.match(src, /optInState === 'subscribed'\) return null/);
  assert.doesNotMatch(src, /الإشعارات مفعّلة على هذا الجهاز/);
  assert.doesNotMatch(src, /unsubscribeFromPush/);
  assert.doesNotMatch(src, /جارٍ الإيقاف/);
  // Enable path and failure feedback stay for not-subscribed / denied states.
  assert.match(src, /فعّل الإشعارات على جهازك/);
  assert.match(src, /optInState === 'denied'/);
});

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell, BellOff, BellRing, Check, CheckCheck, Trash2, X } from 'lucide-react';
import {
  badgeLabel,
  formatRelativeTimeAr,
  markAllRead,
  markDeleted,
  markRead,
  NOTIF_DELETED_IDS_KEY,
  NOTIF_READ_IDS_KEY,
  parseStoredIds,
  pruneIds,
  safeAnnouncementPath,
  serializeIds,
  unreadCount,
  visibleAnnouncements,
  type AnnouncementItem,
  type PushOptInState,
} from '@/lib/notifications';
import { getPushOptInState, subscribeToPush, unsubscribeFromPush } from '@/lib/pushClient';

// The header renders the bell twice (desktop + mobile controls); this event
// keeps both instances' badges in sync after read/delete changes.
const NOTIF_STATE_EVENT = 'bsch:notif-state-change';

function readStoredIds(key: string): string[] {
  try {
    return parseStoredIds(window.localStorage.getItem(key));
  } catch {
    return [];
  }
}

function writeStoredIds(key: string, ids: readonly string[]): void {
  try {
    window.localStorage.setItem(key, serializeIds(ids));
  } catch {
    // Storage unavailable (private mode): state still works for this session.
  }
}

export function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [readIds, setReadIds] = useState<string[]>([]);
  const [deletedIds, setDeletedIds] = useState<string[]>([]);
  const [optInState, setOptInState] = useState<PushOptInState | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const panelRef = useRef<HTMLDivElement>(null);

  const syncIdsFromStorage = useCallback(() => {
    setReadIds(readStoredIds(NOTIF_READ_IDS_KEY));
    setDeletedIds(readStoredIds(NOTIF_DELETED_IDS_KEY));
  }, []);

  const fetchAnnouncements = useCallback(async (fresh: boolean) => {
    try {
      const response = await fetch('/api/notifications/announcements', {
        cache: fresh ? 'no-store' : 'default',
      });
      if (!response.ok) return;
      const data = await response.json();
      const items: AnnouncementItem[] = Array.isArray(data?.announcements) ? data.announcements : [];
      setAnnouncements(items);
      setLoaded(true);
      // Prune ids for announcements that aged out of the latest-20 window.
      setReadIds((prev) => {
        const pruned = pruneIds(prev, items);
        if (pruned.length !== prev.length) writeStoredIds(NOTIF_READ_IDS_KEY, pruned);
        return pruned;
      });
      setDeletedIds((prev) => {
        const pruned = pruneIds(prev, items);
        if (pruned.length !== prev.length) writeStoredIds(NOTIF_DELETED_IDS_KEY, pruned);
        return pruned;
      });
    } catch {
      // Offline or transient failure: keep whatever is already shown.
    }
  }, []);

  const refreshOptInState = useCallback(async () => {
    setOptInState(await getPushOptInState());
  }, []);

  useEffect(() => {
    syncIdsFromStorage();
    void fetchAnnouncements(false);
    void refreshOptInState();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncIdsFromStorage();
        void fetchAnnouncements(false);
      }
    };
    const onStateChange = () => syncIdsFromStorage();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(NOTIF_STATE_EVENT, onStateChange);
    window.addEventListener('storage', onStateChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(NOTIF_STATE_EVENT, onStateChange);
      window.removeEventListener('storage', onStateChange);
    };
  }, [fetchAnnouncements, refreshOptInState, syncIdsFromStorage]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      setFeedback('');
      syncIdsFromStorage();
      void fetchAnnouncements(true);
      void refreshOptInState();
    }
  };

  const persistRead = (ids: string[]) => {
    setReadIds(ids);
    writeStoredIds(NOTIF_READ_IDS_KEY, ids);
    window.dispatchEvent(new Event(NOTIF_STATE_EVENT));
  };

  const persistDeleted = (ids: string[]) => {
    setDeletedIds(ids);
    writeStoredIds(NOTIF_DELETED_IDS_KEY, ids);
    window.dispatchEvent(new Event(NOTIF_STATE_EVENT));
  };

  const handleSubscribe = async () => {
    setBusy(true);
    setFeedback('');
    try {
      const result = await subscribeToPush();
      if (!result.ok) setFeedback(result.error);
      await refreshOptInState();
    } finally {
      setBusy(false);
    }
  };

  const handleUnsubscribe = async () => {
    setBusy(true);
    setFeedback('');
    try {
      const result = await unsubscribeFromPush();
      if (!result.ok) setFeedback(result.error);
      await refreshOptInState();
    } finally {
      setBusy(false);
    }
  };

  const visible = visibleAnnouncements(announcements, deletedIds);
  const unread = unreadCount(announcements, readIds, deletedIds);
  const label = badgeLabel(unread);
  const readSet = new Set(readIds);

  const renderOptInSection = () => {
    if (optInState === null) return null;
    return (
      <div className="border-b border-[#E2E8EE] bg-[#F0F7F6] px-4 py-3">
        {optInState === 'subscribed' && (
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-xs font-bold text-[#087F78]">
              <BellRing className="h-4 w-4 shrink-0" aria-hidden="true" />
              الإشعارات مفعّلة على هذا الجهاز
            </p>
            <button
              type="button"
              onClick={() => void handleUnsubscribe()}
              disabled={busy}
              className="shrink-0 rounded-full border border-[#79C7C1] bg-white px-3 py-1.5 text-xs font-bold text-[#087F78] transition hover:bg-[#087F78] hover:text-white disabled:opacity-60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#087F78]"
            >
              {busy ? 'جارٍ الإيقاف…' : 'إيقاف'}
            </button>
          </div>
        )}
        {optInState === 'not-subscribed' && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs leading-5 text-[#294B49]">
              فعّل الإشعارات ليصلك جديد العيادات والإعلانات فورًا على جهازك.
            </p>
            <button
              type="button"
              onClick={() => void handleSubscribe()}
              disabled={busy}
              className="shrink-0 rounded-full bg-[#087F78] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#066B66] disabled:opacity-60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#087F78] focus-visible:ring-offset-2"
            >
              {busy ? 'جارٍ التفعيل…' : 'فعّل الإشعارات على جهازك'}
            </button>
          </div>
        )}
        {optInState === 'ios-install-required' && (
          <p className="text-xs leading-5 text-[#294B49]">
            ثبّت التطبيق على الشاشة الرئيسية لتفعيل الإشعارات على iPhone، ثم افتحه من الأيقونة وفعّلها من هنا.
          </p>
        )}
        {optInState === 'denied' && (
          <p className="text-xs leading-5 text-[#294B49]">
            إذن الإشعارات مرفوض لهذا الموقع. لتفعيلها، اسمح بالإشعارات من إعدادات المتصفح أو إعدادات الموقع، ثم حدّث الصفحة.
          </p>
        )}
        {optInState === 'unsupported' && (
          <p className="text-xs leading-5 text-[#294B49]">
            هذا المتصفح لا يدعم إشعارات الموقع، لكن يمكنك متابعة الإعلانات من هذا الجرس.
          </p>
        )}
        {feedback && (
          <p className="mt-2 text-xs font-semibold leading-5 text-red-700" role="status" aria-live="polite">
            {feedback}
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={toggleOpen}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread > 0 ? `الإشعارات، ${unread} غير مقروء` : 'الإشعارات'}
        title="الإشعارات"
        className="relative inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-[#79C7C1]/60 bg-white/80 text-[#087F78] shadow-2xs transition hover:bg-[#F0F7F6] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#087F78] focus-visible:ring-offset-2"
      >
        <Bell className="h-5 w-5" aria-hidden="true" />
        {label && (
          <span
            aria-hidden="true"
            className="absolute -left-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-extrabold leading-none text-white shadow-sm"
          >
            {label}
          </span>
        )}
      </button>

      {open && (
        <>
          <button
            type="button"
            aria-label="إغلاق الإشعارات"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 cursor-default bg-slate-950/25 sm:bg-transparent"
          />
          <div
            ref={panelRef}
            role="dialog"
            aria-label="قائمة الإشعارات"
            dir="rtl"
            className="fixed inset-x-3 top-[5.25rem] z-50 flex max-h-[calc(100dvh-6.5rem)] flex-col overflow-hidden rounded-3xl border border-[#B7DCD7] bg-white shadow-[0_20px_60px_rgba(18,78,74,0.25)] sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:mt-3 sm:max-h-[32rem] sm:w-[380px] sm:max-w-[calc(100vw-2rem)]"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#E2E8EE] px-4 py-3">
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#163C3A]">
                <Bell className="h-4 w-4 text-[#087F78]" aria-hidden="true" />
                الإشعارات
                {unread > 0 && (
                  <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                    {unread} جديد
                  </span>
                )}
              </h2>
              <div className="flex items-center gap-1.5">
                {unread > 0 && (
                  <button
                    type="button"
                    onClick={() => persistRead(markAllRead(readIds, visible))}
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-bold text-[#087F78] transition hover:bg-[#F0F7F6] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#087F78]"
                  >
                    <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    تحديد الكل كمقروء
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="إغلاق"
                  title="إغلاق"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5A6B82] transition hover:bg-[#F0F7F6] hover:text-[#087F78] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#087F78]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {renderOptInSection()}

            <div className="min-h-0 flex-1 overflow-y-auto">
              {!loaded && visible.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-[#5A6B82]">جارٍ تحميل الإشعارات…</p>
              ) : visible.length === 0 ? (
                <div className="px-4 py-8 text-center">
                  <BellOff className="mx-auto h-8 w-8 text-[#B7DCD7]" aria-hidden="true" />
                  <p className="mt-2 text-sm font-semibold text-[#5A6B82]">لا توجد إشعارات بعد</p>
                </div>
              ) : (
                <ul className="divide-y divide-[#EEF3F5]">
                  {visible.map((item) => {
                    const isRead = readSet.has(item.id);
                    const path = safeAnnouncementPath(item.url);
                    const title = (
                      <span className={`text-sm leading-6 text-[#163C3A] ${isRead ? 'font-semibold' : 'font-extrabold'}`}>
                        {item.title}
                      </span>
                    );
                    return (
                      <li key={item.id} className={`px-4 py-3 ${isRead ? 'bg-white' : 'bg-[#F0F7F6]/70'}`}>
                        <div className="flex items-start gap-3">
                          {!isRead && (
                            <span aria-hidden="true" className="mt-2 h-2 w-2 shrink-0 rounded-full bg-red-600" />
                          )}
                          <div className="min-w-0 flex-1">
                            {path && path !== '/' ? (
                              <Link
                                href={path}
                                onClick={() => {
                                  persistRead(markRead(readIds, item.id));
                                  setOpen(false);
                                }}
                                className="hover:text-[#087F78] hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#087F78] rounded"
                              >
                                {title}
                              </Link>
                            ) : (
                              title
                            )}
                            <p className="mt-0.5 text-sm leading-6 text-[#294B49]">{item.body}</p>
                            {item.image_url && (
                              // Plain <img>: announcement images may be absolute
                              // own-host URLs, which next/image remotePatterns
                              // does not cover.
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={item.image_url}
                                alt=""
                                loading="lazy"
                                className="mt-2 max-h-40 w-full rounded-2xl border border-[#E2E8EE] object-cover"
                              />
                            )}
                            <div className="mt-1.5 flex items-center justify-between gap-2">
                              <span className="text-xs text-[#8493A6]">
                                {formatRelativeTimeAr(item.created_at, Date.now())}
                              </span>
                              <span className="flex items-center gap-1">
                                {!isRead && (
                                  <button
                                    type="button"
                                    onClick={() => persistRead(markRead(readIds, item.id))}
                                    className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold text-[#087F78] transition hover:bg-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#087F78]"
                                  >
                                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                    تحديد كمقروء
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => persistDeleted(markDeleted(deletedIds, item.id))}
                                  aria-label="حذف الإشعار"
                                  title="حذف الإشعار"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#8493A6] transition hover:bg-red-50 hover:text-red-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-red-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </span>
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

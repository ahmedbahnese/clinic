'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { BellRing, X } from 'lucide-react';
import { NOTIF_OPTIN_DISMISSED_KEY, shouldShowOptInCard } from '@/lib/notifications';
import { getPushOptInState, isStandaloneApp, subscribeToPush } from '@/lib/pushClient';

/**
 * One-time opt-in card shown inside the installed app (standalone mode),
 * tying notification permission to the install experience: install → open
 * the app → one tap to enable. Never shown in a browser tab (the bell panel
 * covers that), never after dismissal/denial, and never over the staff area.
 * In standalone mode the install prompt is already hidden, so the two never
 * compete.
 */
export function NotificationsOptInCard() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  const evaluate = useCallback(async () => {
    let dismissed = false;
    try {
      dismissed = window.localStorage.getItem(NOTIF_OPTIN_DISMISSED_KEY) === '1';
    } catch {
      dismissed = false;
    }
    const state = await getPushOptInState();
    setVisible(shouldShowOptInCard({ standalone: isStandaloneApp(), state, dismissed }));
  }, []);

  useEffect(() => {
    void evaluate();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void evaluate();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [evaluate]);

  if (!visible || pathname.startsWith('/staff')) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(NOTIF_OPTIN_DISMISSED_KEY, '1');
    } catch {
      // Storage unavailable: hide for this session at least.
    }
    setVisible(false);
  };

  const enable = async () => {
    setBusy(true);
    setFeedback('');
    try {
      const result = await subscribeToPush();
      if (result.ok) {
        setVisible(false);
      } else {
        setFeedback(result.error);
        // Permission may now be denied; re-evaluate so the card does not
        // keep asking for something the browser will not grant.
        void evaluate();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      dir="rtl"
      role="region"
      aria-label="تفعيل الإشعارات"
      className="no-print fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-md rounded-3xl border border-[#B7DCD7] bg-white p-4 shadow-[0_20px_60px_rgba(18,78,74,0.25)] sm:inset-x-auto sm:bottom-5 sm:left-5 sm:mx-0 sm:w-[380px]"
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label="إغلاق بطاقة تفعيل الإشعارات"
        title="إغلاق"
        className="absolute left-2.5 top-2.5 inline-flex h-9 w-9 items-center justify-center rounded-full text-[#5A6B82] transition hover:bg-[#F0F7F6] hover:text-[#087F78] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#087F78]"
      >
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
      <div className="flex items-start gap-3 pl-8">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#087F78]/10 text-[#087F78]">
          <BellRing className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-extrabold text-[#163C3A]">فعّل الإشعارات</h2>
          <p className="mt-1 text-sm leading-6 text-[#5A6B82]">
            فعّل الإشعارات ليصلك جديد العيادات والإعلانات فورًا على جهازك.
          </p>
        </div>
      </div>
      {feedback && (
        <p className="mt-3 text-xs font-semibold leading-5 text-red-700" role="status" aria-live="polite">
          {feedback}
        </p>
      )}
      <div className="mt-4 flex items-center gap-2">
        <button
          type="button"
          onClick={() => void enable()}
          disabled={busy}
          className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-[#087F78] px-4 text-sm font-bold text-white transition hover:bg-[#066B66] disabled:opacity-60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#087F78] focus-visible:ring-offset-2"
        >
          {busy ? 'جارٍ التفعيل…' : 'تفعيل'}
        </button>
        <button
          type="button"
          onClick={dismiss}
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[#79C7C1] px-4 text-sm font-bold text-[#087F78] transition hover:bg-[#F0F7F6] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#087F78]"
        >
          ليس الآن
        </button>
      </div>
    </div>
  );
}

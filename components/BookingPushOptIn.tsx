'use client';

import { useEffect, useRef, useState } from 'react';
import { BellRing } from 'lucide-react';
import type { PushOptInState } from '@/lib/notifications';
import {
  getPushOptInState,
  linkCurrentSubscriptionToBooking,
  subscribeToPush,
} from '@/lib/pushClient';

/**
 * Booking push opt-in on the receipt screen (Ahmed 2026-12-11).
 *
 * If notifications are already enabled on this device, the subscription is
 * linked to the booking automatically and silently — no extra step for the
 * patient. Otherwise a one-tap card subscribes and links in one go, so
 * confirmation / cancellation / transfer / day-before reminder pushes
 * reach this device. The printed receipt itself is unchanged (no-print).
 */
export function BookingPushOptIn({
  referenceNumber,
  phoneNumber,
}: {
  referenceNumber: string;
  phoneNumber: string;
}) {
  const [state, setState] = useState<PushOptInState | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [linked, setLinked] = useState(false);
  const attemptedRef = useRef<string>('');

  useEffect(() => {
    if (!referenceNumber || attemptedRef.current === referenceNumber) return;
    attemptedRef.current = referenceNumber;
    let cancelled = false;
    void (async () => {
      const current = await getPushOptInState();
      if (cancelled) return;
      setState(current);
      if (current === 'subscribed') {
        // Already enabled on this device: link silently, no UI, and a
        // failure here must never disturb the receipt screen.
        const result = await linkCurrentSubscriptionToBooking(referenceNumber, phoneNumber);
        if (!result.ok) console.warn('Automatic booking push link failed:', result.error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [referenceNumber, phoneNumber]);

  if (!state || state === 'unsupported' || state === 'subscribed') return null;

  const enable = async () => {
    setBusy(true);
    setFeedback('');
    try {
      const subscribed = await subscribeToPush();
      if (!subscribed.ok) {
        setFeedback(subscribed.error);
        setState(await getPushOptInState());
        return;
      }
      const result = await linkCurrentSubscriptionToBooking(referenceNumber, phoneNumber);
      if (result.ok) {
        setLinked(true);
      } else {
        setFeedback(result.error);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      dir="rtl"
      role="region"
      aria-label="إشعارات الحجز"
      className="no-print mx-auto mt-6 max-w-xl rounded-3xl border border-[#B7DCD7] bg-[#F0F7F6] p-4 text-right sm:p-5"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#087F78]/10 text-[#087F78]">
          <BellRing className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-extrabold text-[#163C3A]">
            فعّل الإشعارات ليصلك تأكيد الحجز
          </h2>
          <p className="mt-1 text-sm leading-6 text-[#5A6B82]">
            {state === 'ios-install-required'
              ? 'ثبّت التطبيق على الشاشة الرئيسية لتفعيل الإشعارات على iPhone، ثم افتحه من الأيقونة وفعّلها من هنا.'
              : state === 'denied'
                ? 'إذن الإشعارات مرفوض لهذا الموقع. لتفعيلها، اسمح بالإشعارات من إعدادات المتصفح أو إعدادات الموقع، ثم حدّث الصفحة.'
                : 'سنرسل لك إشعارًا عند تأكيد الحجز أو إلغائه أو تحويله، وتذكيرًا قبل الموعد بيوم.'}
          </p>
        </div>
      </div>
      {feedback && (
        <p className="mt-3 text-xs font-semibold leading-5 text-red-700" role="status" aria-live="polite">
          {feedback}
        </p>
      )}
      {linked && (
        <p className="mt-3 text-xs font-semibold leading-5 text-[#087F78]" role="status" aria-live="polite">
          تم تفعيل الإشعارات وربطها بحجزك.
        </p>
      )}
      {state === 'not-subscribed' && !linked && (
        <button
          type="button"
          onClick={() => void enable()}
          disabled={busy}
          className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-[#087F78] px-4 text-sm font-bold text-white transition hover:bg-[#066B66] disabled:opacity-60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#087F78] focus-visible:ring-offset-2"
        >
          {busy ? 'جارٍ التفعيل…' : 'فعّل الإشعارات على جهازك'}
        </button>
      )}
    </div>
  );
}

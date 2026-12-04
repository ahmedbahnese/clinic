'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { handleTurnstileExpired } from '@/lib/turnstileWidget';

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: Record<string, unknown>) => string;
      reset: (widgetId: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

export interface TurnstileWidgetHandle {
  /** Force a fresh challenge (tokens are single-use: call after a
   * submission attempt so a retry gets a new token). */
  reset: () => void;
}

/**
 * Cloudflare Turnstile widget (Managed challenge).
 *
 * Renders nothing when NEXT_PUBLIC_TURNSTILE_SITE_KEY is not configured, so
 * no token is ever produced and server-side verification stays off: booking
 * keeps working exactly as today. Once BOTH keys are set in Vercel
 * (NEXT_PUBLIC_TURNSTILE_SITE_KEY + TURNSTILE_SECRET_KEY), the widget
 * renders here and the server verifies the token (see lib/turnstile.ts).
 *
 * `action` is the stable per-surface action sent with the token
 * ('booking' | 'track' | 'cancel-request'); the server requires the
 * returned action to match, so a token from one surface cannot be reused
 * on another.
 *
 * `appearance: 'always'` — the widget (checkbox) is ALWAYS visible from
 * page load. This is deliberate, and it is the state that worked on
 * 2026-12-04 10:14/10:48 EET (checkmark shown, booking went through).
 * PR #35 briefly used `appearance: 'interaction-only'` (hidden unless
 * Cloudflare requires interaction); on 2026-12-04 18:03 EET Ahmed reported
 * booking DEAD on Android Chrome — the verification never appeared and no
 * booking went through. Root cause, reproduced live: with
 * interaction-only, when Cloudflare's managed-mode background challenge
 * stalls (challenge iframe loads, background checks run ~2-5 s, then
 * silence — no token, no checkbox, no error), the visitor has NO clickable
 * affordance at all, and the submit — which is not disabled on an empty
 * token — fails with a server 403 telling them to complete a verification
 * they cannot see. With 'always' the checkbox is there from the start, so
 * a stalled visitor can click it and complete the interactive challenge.
 * Same managed protection and same server-side validation; only the
 * presentation changes. Never go back to 'interaction-only' without a
 * real-phone proof that a stalled visitor can still complete it.
 *
 * Token expiry is handled silently: tokens expire after 300 s and
 * `expired-callback` does not reset the widget, so on expiry the widget
 * resets itself (see lib/turnstileWidget.ts) and a fresh token arrives via
 * `callback` — a slow form-filler never has to press the checkbox again.
 *
 * Widget mode (Cloudflare dashboard, NOT code): switched to
 * NON-INTERACTIVE on 2026-12-04 19:17 EET (Ahmed approved) — the challenge
 * now runs invisibly in the background and the token arrives via
 * `callback`, with no checkbox to press or show state. `appearance:
 * 'always'` below is ignored in non-interactive mode and is kept
 * deliberately: it documents the intended fallback if the mode is ever
 * switched back to Managed. Because there is no visible widget state any
 * more, the submit guard in the forms (disabled submit + waiting message
 * until the token arrives) is the ONLY signal the user gets — see
 * lib/turnstileWidget.ts `isTurnstileConfigured`.
 *
 * No npm dependency: the official Cloudflare script is loaded lazily and
 * only when a site key is configured, so there is no bundle or bandwidth
 * cost at all until the keys exist.
 */
const TurnstileWidget = forwardRef<
  TurnstileWidgetHandle,
  {
    onToken: (token: string) => void;
    onExpire?: () => void;
    /** Stable action for this surface (validated server-side). */
    action?: string;
    /** Called when the widget script fails to load (or loads without the
     * API object), so the caller can explain the stuck state instead of
     * leaving a permanently disabled submit with no explanation. */
    onLoadError?: () => void;
  }
>(function TurnstileWidget({ onToken, onExpire, action, onLoadError }, ref) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const callbacksRef = useRef({ onToken, onExpire, onLoadError });
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    callbacksRef.current = { onToken, onExpire, onLoadError };
  }, [onToken, onExpire, onLoadError]);

  // Reset the rendered widget so Cloudflare issues a fresh token.
  // Guarded: safe to call before render, after removal, or on unmount.
  const resetWidget = () => {
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // Ignore reset errors (e.g. widget already removed).
      }
    }
  };

  useImperativeHandle(ref, () => ({
    reset: resetWidget,
  }));

  useEffect(() => {
    if (!SITE_KEY || !containerRef.current) return;
    let cancelled = false;
    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current) return;
        if (!window.turnstile) {
          // Script loaded but the API object is missing: treat as a load
          // failure (same as a script error) so the caller can explain
          // the stuck state instead of waiting for a token that never comes.
          console.warn('Turnstile script loaded but window.turnstile is missing');
          if (!cancelled) {
            setLoadFailed(true);
            callbacksRef.current.onLoadError?.();
          }
          return;
        }
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: SITE_KEY,
          ...(action ? { action } : {}),
          // ALWAYS visible: the checkbox is shown from page load so a
          // visitor can always complete the challenge by clicking it.
          // interaction-only (PR #35) hid the widget and dead-ended booking
          // when Cloudflare's background challenge stalled — see header.
          appearance: 'always',
          callback: (token: string) => callbacksRef.current.onToken(token),
          // Tokens expire after 300 s and expired-callback does not reset
          // the widget: reset silently so a fresh token arrives via
          // callback, then tell the caller the old token is gone.
          'expired-callback': handleTurnstileExpired(resetWidget, () =>
            callbacksRef.current.onExpire?.()
          ),
          'error-callback': () => callbacksRef.current.onExpire?.(),
        });
      })
      .catch((err) => {
        // Widget failed to load (e.g. script blocked): show it, do not
        // silently continue — the server requires a token once the site
        // key is configured, so a retry without a challenge would fail.
        console.warn('Turnstile failed to load; continuing without bot verification:', err);
        if (!cancelled) {
          setLoadFailed(true);
          callbacksRef.current.onLoadError?.();
        }
      });
    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore cleanup errors on unmount.
        }
        widgetIdRef.current = null;
      }
    };
    // Render once: the widget owns its own DOM after render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // No site key configured yet: render nothing (see header comment).
  if (!SITE_KEY) return null;

  return (
    <div className="flex flex-col items-center gap-2">
      <div ref={containerRef} />
      {loadFailed ? (
        <p className="text-[11px] text-red-600 text-center">
          تعذّر تحميل التحقق الأمني — يرجى تحديث الصفحة وإعادة المحاولة
        </p>
      ) : (
        <p className="text-[11px] text-slate-400 text-center">
          تحقق أمني لمكافحة الروبوتات لحماية الحجوزات
        </p>
      )}
    </div>
  );
});

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(
      'script[src*="challenges.cloudflare.com/turnstile"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () =>
        reject(new Error('Failed to load Turnstile script'))
      );
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Turnstile script'));
    document.head.appendChild(script);
  });
}

export default TurnstileWidget;

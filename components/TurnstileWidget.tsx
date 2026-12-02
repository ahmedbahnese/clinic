'use client';

import { useEffect, useRef } from 'react';

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: Record<string, unknown>) => string;
      remove: (widgetId: string) => void;
    };
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

/**
 * Cloudflare Turnstile widget (Managed challenge) for the booking form.
 *
 * STAGED — inert until the widget exists. The component renders nothing
 * when NEXT_PUBLIC_TURNSTILE_SITE_KEY is not configured, so no token is
 * ever produced and server-side verification stays off: booking keeps
 * working exactly as today. Once the Turnstile widget is created in
 * Cloudflare (free, by the domain owner) and BOTH keys are set in Vercel
 * (NEXT_PUBLIC_TURNSTILE_SITE_KEY + TURNSTILE_SECRET_KEY), the widget
 * renders here and submitBooking verifies the token server-side.
 *
 * No npm dependency: the official Cloudflare script is loaded lazily and
 * only when a site key is configured, so there is no bundle or bandwidth
 * cost at all until the keys exist.
 */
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

export default function TurnstileWidget({
  onToken,
  onExpire,
}: {
  onToken: (token: string) => void;
  onExpire?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const callbacksRef = useRef({ onToken, onExpire });

  useEffect(() => {
    callbacksRef.current = { onToken, onExpire };
  }, [onToken, onExpire]);

  useEffect(() => {
    if (!SITE_KEY || !containerRef.current) return;
    let cancelled = false;
    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: SITE_KEY,
          callback: (token: string) => callbacksRef.current.onToken(token),
          'expired-callback': () => callbacksRef.current.onExpire?.(),
          'error-callback': () => callbacksRef.current.onExpire?.(),
        });
      })
      .catch((err) => {
        // Widget failed to load (e.g. script blocked): do not block booking.
        // Server-side verification only runs when a token is actually sent,
        // so the form still submits — this is the staged behaviour until
        // Turnstile is fully enabled.
        console.warn('Turnstile failed to load; continuing without bot verification:', err);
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
      <p className="text-[11px] text-slate-400 text-center">
        تحقق أمني لمكافحة الروبوتات لحماية الحجوزات
      </p>
    </div>
  );
}

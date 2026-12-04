/**
 * Client-side Turnstile widget helpers.
 *
 * No secrets in this module — it is bundled into the browser. Server-side
 * verification lives in lib/turnstile.ts and must never be imported here.
 */

/**
 * Whether the Turnstile widget is configured for this build (the public
 * site key is baked into the client bundle at build time).
 *
 * The submit guard in the booking / track / cancel forms uses this: when
 * the key is configured the server requires a token, so the submit must
 * stay disabled until one arrives; when it is NOT configured the widget
 * renders nothing, no token is ever produced, the server gate is off, and
 * the forms must submit exactly as before (never trap the user behind a
 * verification that does not exist).
 */
export function isTurnstileConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
}

/**
 * Build the widget's expired-callback.
 *
 * Cloudflare tokens are single-use and expire after 300 s (five minutes),
 * and `expired-callback` "does not reset the widget" (Cloudflare docs).
 * So when a token expires the widget must be reset explicitly: the reset
 * silently re-solves and the fresh token arrives via the widget's callback.
 *
 * The caller is notified AFTER the reset, so its "token is gone" state is
 * never observed while the widget is still dead: callers clear their stored
 * token and the fresh one replaces it when it arrives. The reset is guarded
 * so a failure (e.g. widget already removed) still notifies the caller
 * instead of leaving a stale token in place.
 */
export function handleTurnstileExpired(
  reset: () => void,
  onExpire?: () => void
): () => void {
  return () => {
    try {
      reset();
    } catch {
      // Ignore reset errors (e.g. widget already removed) — the caller
      // must still be told the token is gone.
    }
    onExpire?.();
  };
}

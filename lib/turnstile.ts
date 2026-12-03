/**
 * Cloudflare Turnstile Server-Side Verification Helper
 *
 * Canonical siteverify, adapted from the Cloudflare Turnstile Spin
 * existing-widget flow (developers.cloudflare.com/turnstile/spin/prompt.md):
 * POST https://challenges.cloudflare.com/turnstile/v0/siteverify with
 * secret + response token + remoteip, 10s timeout. Require success === true
 * AND (when an action is expected) action === expected action AND hostname
 * in the allowlist. Fail closed (403-equivalent `success: false`) on any
 * failure or timeout. Never call siteverify from the browser — the browser
 * only renders the widget; this helper runs server-side.
 *
 * Env vars (names kept from Wave 1 — do not rename):
 * - TURNSTILE_SECRET_KEY: server secret from the Cloudflare dashboard
 *   (Devwhite's account). Never exposed to the client.
 * - NEXT_PUBLIC_TURNSTILE_SITE_KEY: public site key; its presence is the
 *   "widget is live" signal for the server gates in actions.ts / API routes.
 * - TURNSTILE_HOSTNAMES (optional, comma-separated): frontend hostnames
 *   accepted from siteverify. Defaults in production to bsch-clinic.com +
 *   www.bsch-clinic.com. NEVER include localhost / 127.0.0.1 in production.
 *   In non-production the hostname check is skipped (preview URLs vary).
 *
 * Security Invariants:
 * 1. In production, if TURNSTILE_SECRET_KEY is unconfigured, fail securely (fail-closed).
 * 2. In production, if token is missing, too long, or invalid, reject the request.
 * 3. In non-production environments without TURNSTILE_SECRET_KEY configured, allow bypass for testing.
 * 4. Tokens are single-use: callers must reset the widget after a submission
 *    attempt so a retry gets a fresh token (see TurnstileWidget reset()).
 */

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const MAX_TOKEN_LENGTH = 2048;
const SITEVERIFY_TIMEOUT_MS = 10_000;

// Production frontend hostnames. The widget is registered for bsch-clinic.com
// and the apex redirects to www, so both hostnames are accepted.
const PRODUCTION_HOSTNAMES = ['bsch-clinic.com', 'www.bsch-clinic.com'];

export interface TurnstileVerifyOptions {
  /** Stable action assigned to the protected surface (e.g. 'booking'). */
  action?: string;
}

function expectedHostnames(): Set<string> | null {
  const fromEnv = (process.env.TURNSTILE_HOSTNAMES ?? '')
    .split(',')
    .map((hostname) => hostname.trim())
    .filter(Boolean);
  if (fromEnv.length > 0) return new Set(fromEnv);
  if (process.env.NODE_ENV === 'production') return new Set(PRODUCTION_HOSTNAMES);
  // Non-production without an explicit list: skip the hostname check
  // (Vercel preview deployments have varying hostnames).
  return null;
}

export async function verifyTurnstileToken(
  token?: string | null,
  clientIp?: string,
  options?: TurnstileVerifyOptions
): Promise<{ success: boolean; error?: string }> {
  const isProd = process.env.NODE_ENV === 'production';
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY;

  if (isProd && !turnstileSecret) {
    console.error('CRITICAL: TURNSTILE_SECRET_KEY is not configured in production. Rejecting request to fail closed.');
    return {
      success: false,
      error: 'التحقق الأمني لمكافحة الروبوتات غير مهيأ في بيئة الإنتاج. يرجى مراجعة إدارة النظام.',
    };
  }

  // If secret is not set in non-production, permit test/dev bypass
  if (!turnstileSecret) {
    return { success: true };
  }

  if (!token || typeof token !== 'string' || token.trim().length === 0) {
    return {
      success: false,
      error: 'يرجى إكمال التحقق الأمني من مكافحة الروبوتات (Turnstile) للمتابعة.',
    };
  }

  const cleanToken = token.trim();
  if (cleanToken.length > MAX_TOKEN_LENGTH) {
    console.warn('Turnstile verification failed: token exceeds maximum length');
    return {
      success: false,
      error: 'فشل التحقق الأمني لمكافحة الروبوتات. يرجى إعادة المحاولة.',
    };
  }

  try {
    const params = new URLSearchParams({
      secret: turnstileSecret,
      response: cleanToken,
    });
    if (clientIp) {
      params.append('remoteip', clientIp);
    }

    const verifyRes = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params,
      signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
    });

    if (!verifyRes.ok) {
      throw new Error(`siteverify ${verifyRes.status}`);
    }

    const outcome = await verifyRes.json();
    if (!outcome.success) {
      console.warn('Turnstile verification failed:', outcome['error-codes']);
      return {
        success: false,
        error: 'فشل التحقق الأمني لمكافحة الروبوتات. يرجى إعادة المحاولة.',
      };
    }

    // Canonical action check: the token must belong to the surface that
    // produced it (e.g. a 'track' token cannot book an appointment).
    if (options?.action && outcome.action !== options.action) {
      console.warn('Turnstile verification failed: action mismatch', {
        expected: options.action,
        received: outcome.action,
      });
      return {
        success: false,
        error: 'فشل التحقق الأمني لمكافحة الروبوتات. يرجى إعادة المحاولة.',
      };
    }

    // Canonical hostname check: the token must come from our frontend.
    const allowedHostnames = expectedHostnames();
    if (allowedHostnames && (!outcome.hostname || !allowedHostnames.has(outcome.hostname))) {
      console.warn('Turnstile verification failed: hostname not allowed', {
        received: outcome.hostname,
      });
      return {
        success: false,
        error: 'فشل التحقق الأمني لمكافحة الروبوتات. يرجى إعادة المحاولة.',
      };
    }

    return { success: true };
  } catch (err) {
    console.error('Turnstile verification network error:', err);
    return {
      success: false,
      error: 'تعذر الاتصال بخدمة التحقق الأمني لمكافحة الروبوتات، يرجى المحاولة لاحقاً.',
    };
  }
}

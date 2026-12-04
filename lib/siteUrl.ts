// Canonical public URL of the site.
//
// Google selected https://www.bsch-clinic.com as the canonical (Search
// Console, 2026-12-04) while the site declared the apex
// https://bsch-clinic.com — the CMS canonical_url, the
// NEXT_PUBLIC_SITE_URL default, and the sitemap/robots URLs — and the
// apex redirects to www. Every public URL the site emits (canonical,
// sitemap locs, robots.txt Sitemap line, Open Graph URLs via
// metadataBase) must be the www form so crawlers and AI systems see one
// consistent address.
//
// resolveSiteUrl() is the single place that enforces this: any
// bsch-clinic.com value (apex or www, http or https, with or without a
// trailing slash) becomes the www canonical. Any other host (preview
// deployments, the legacy hospital URL) passes through untouched, and an
// empty or invalid value falls back to the canonical.
export const CANONICAL_SITE_URL = 'https://www.bsch-clinic.com';

const APEX_HOST = 'bsch-clinic.com';
const WWW_HOST = 'www.bsch-clinic.com';

export function resolveSiteUrl(raw?: string | null): string {
  const candidate = (raw ?? '').trim();
  if (!candidate) return CANONICAL_SITE_URL;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return CANONICAL_SITE_URL;
  }
  // Either bsch-clinic.com host (apex or www, http or https) is this
  // site — the canonical is always the https www form.
  if (parsed.hostname === APEX_HOST || parsed.hostname === WWW_HOST) return CANONICAL_SITE_URL;
  return parsed.toString().replace(/\/+$/, '') || CANONICAL_SITE_URL;
}

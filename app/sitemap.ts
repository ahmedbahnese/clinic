import type { MetadataRoute } from 'next';
import { resolveSiteUrl } from '@/lib/siteUrl';
import { CLINIC_PAGES } from '@/lib/clinicPages';

// Public, indexable pages only. /book is a redirect to /appointments/new
// and /staff/* + /api/* are intentionally excluded (see app/robots.ts).
// All locs must be www: Google selected the www URL as canonical and
// the apex redirects to www, so apex locs would just redirect.
const SITE_URL = resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL);

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    {
      url: `${SITE_URL}/`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 1,
    },
    {
      url: `${SITE_URL}/appointments/new`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${SITE_URL}/appointments/track`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    // One content page per clinic (2026-12-09): the generic-search
    // pages — each clinic gets its own indexable page so Google has a
    // relevant page for generic clinic queries.
    ...CLINIC_PAGES.map((clinic) => ({
      url: `${SITE_URL}/clinics/${clinic.id}`,
      lastModified: now,
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    })),
  ];
}

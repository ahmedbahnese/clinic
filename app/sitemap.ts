import type { MetadataRoute } from 'next';

// Public, indexable pages only. /book is a redirect to /appointments/new
// and /staff/* + /api/* are intentionally excluded (see app/robots.ts).
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://bsch-clinic.com';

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
  ];
}

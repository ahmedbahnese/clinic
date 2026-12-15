// Serves the 1200×630 Open Graph preview image from the site's own
// domain (https://www.bsch-clinic.com/og-image.jpg). The JPEG bytes
// live in lib/ogImageData.ts; see that file for why. Long-lived
// immutable caching: WhatsApp/Facebook crawlers and Cloudflare can
// keep it, so repeat shares get the preview image immediately.
import { OG_IMAGE_BASE64 } from '@/lib/ogImageData';

export const dynamic = 'force-static';

export function GET() {
  return new Response(Buffer.from(OG_IMAGE_BASE64, 'base64'), {
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}

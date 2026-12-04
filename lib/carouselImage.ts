// Carousel images through the Next.js image optimizer (perf fix 2026-12-04).
//
// The carousel used to render every slide `unoptimized`, so the browser
// downloaded the full-size originals from Supabase Storage — 359 KB +
// 147 KB = 506 KB on every cold homepage load, even on a 390 px phone
// that displays them ~430 px wide. The optimizer (`/_next/image`) is
// proven working on this site (the circular logo already goes through
// it), and `next.config.ts` `images.remotePatterns` allows exactly the
// hosts below, so dropping `unoptimized` for those URLs serves a
// ~640 px WebP instead (~100 KB total).
//
// The CMS image field is free text, so an admin CAN paste a URL on any
// other host — the optimizer would answer 400 for it and the slide
// would fall back to the gradient placeholder. Those URLs keep
// `unoptimized` exactly as before, so nothing that works today can
// break. Keep this list in sync with `next.config.ts` remotePatterns
// (pinned by lib/perfTop3.test.ts).
const OPTIMIZABLE_HOSTS = new Set([
  'xqgjggvydcheqpjmrmgq.supabase.co', // Supabase Storage — every CMS upload
  'picsum.photos', // placeholder host allowed in next.config.ts
]);

export const CAROUSEL_OPTIMIZABLE_HOSTS: readonly string[] = [
  ...OPTIMIZABLE_HOSTS,
];

/** True when next/image can optimize this carousel image URL. */
export function isCarouselImageOptimizable(src: string | null | undefined): boolean {
  if (!src) return false;
  const url = src.trim();
  if (!url) return false;
  // Same-origin files are served by the optimizer.
  if (url.startsWith('/')) return true;
  // The optimizer cannot handle data: URLs (or other schemes).
  if (url.startsWith('data:')) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  return OPTIMIZABLE_HOSTS.has(parsed.hostname.toLowerCase());
}

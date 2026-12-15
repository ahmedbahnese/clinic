import { OG_IMAGE_URL, OG_IMAGE_WIDTH, OG_IMAGE_HEIGHT } from '@/lib/ogImage';
import type { Metadata, Viewport } from 'next';
import { Cairo } from 'next/font/google';
import Script from 'next/script';
import { PwaRuntime } from '@/components/PwaRuntime';
import { PwaInstallPrompt } from '@/components/PwaInstallPrompt';
import { NotificationsOptInCard } from '@/components/NotificationsOptInCard';
import { iosStartupImages, PWA_EARLY_BACKGROUND_CSS } from '@/lib/pwaLaunch';
import { resolveSiteUrl } from '@/lib/siteUrl';
import './globals.css';

const cairo = Cairo({
  subsets: ['arabic', 'latin'],
  display: 'swap',
  variable: '--font-cairo',
});

const themeInitScript = `(() => {
  let saved = null;
  try { saved = localStorage.getItem('bsch-clinic-theme'); } catch {}
  const theme = saved === 'dark' || saved === 'light'
    ? saved
    : (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = theme;
})();`;

export const metadata: Metadata = {
  applicationName: 'عيادات مستشفى الأطفال التخصصي',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'عيادات مستشفى الأطفال التخصصي',
    // iOS launch screens: without these, a home-screen web app opens on a
    // blank canvas (black on a dark-mode device) while the web view boots.
    startupImage: iosStartupImages(),
  },
  // metadataBase resolves every relative metadata URL (Open Graph
  // images, canonical) — it must be the www canonical Google selected,
  // never the apex. resolveSiteUrl() rewrites an apex value from the
  // env var to www; any other host passes through.
  metadataBase: new URL(resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL)),
  title: 'BSCH Clinics — العيادات الخارجية لمستشفى الأطفال التخصصي بالبحيرة',
  description: 'منصة حجز المواعيد والاستعلام للعيادات الخارجية بمستشفى الأطفال التخصصي بالبحيرة — احجز موعدك بالاسم ورقم الهاتف فقط وتابع حالة حجزك وتعليمات الحضور.',
  icons: {
    icon: [
      { url: '/logo-main.png', type: 'image/png' },
      { url: '/icon.png', type: 'image/png' },
      { url: '/favicon.ico' },
    ],
    shortcut: '/logo-main.png',
    // iOS home-screen icon: the full hospital logo itself, 512x512
    // (Ahmed's own 1254x1254 image, resized — eagle + children + Arabic
    // + English + tagline). Ahmed explicitly rejected the previous
    // emblem-only crop on a brand-teal tile (PR #26): «من غير بلاطة خضرا
    // ولا حاجه هي الصورة فقط» — no tile, no card, no added background of
    // any kind; the image's own light background stays as it is. See
    // scripts/generate_apple_touch_icon.py (the PNG is binary: upload it
    // via the GitHub web UI, like the splash PNGs).
    apple: [{ url: '/pwa/apple-touch-icon.png', sizes: '512x512', type: 'image/png' }],
  },
  openGraph: {
    title: 'BSCH Clinics — العيادات الخارجية لمستشفى الأطفال التخصصي بالبحيرة',
    description: 'منصة حجز المواعيد والاستعلام للعيادات الخارجية بمستشفى الأطفال التخصصي بالبحيرة — احجز موعدك بالاسم ورقم الهاتف فقط وتابع حالة حجزك وتعليمات الحضور.',
    images: [{ url: OG_IMAGE_URL, width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT, alt: 'العيادات الخارجية لمستشفى الأطفال التخصصي بالبحيرة' }],
    type: 'website',
    locale: 'ar_EG',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'BSCH Clinics — العيادات الخارجية لمستشفى الأطفال التخصصي بالبحيرة',
    description: 'منصة حجز المواعيد والاستعلام للعيادات الخارجية بمستشفى الأطفال التخصصي بالبحيرة — احجز موعدك بالاسم ورقم الهاتف فقط وتابع حالة حجزك وتعليمات الحضور.',
    images: [OG_IMAGE_URL],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#087F78',
  // Tell WebKit the page handles both schemes so it never paints its own
  // dark-mode default canvas before our CSS arrives.
  colorScheme: 'light dark',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={cairo.variable} suppressHydrationWarning>
      <head>
        <Script id="bsch-theme-init" strategy="beforeInteractive" dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        {/*
          Early paint background: this inline style is parsed before the
          Tailwind stylesheet arrives, so the canvas is the brand page
          background (per theme) from the very first moment — never the
          browser's unstyled default, which is black on a dark-mode iPhone.
          The theme script above runs first and sets data-theme, so the
          data-theme rules below already match the saved theme.
        */}
        <style dangerouslySetInnerHTML={{ __html: PWA_EARLY_BACKGROUND_CSS }} />
        {/*
          The announcement images (hero of the homepage) live on Supabase
          Storage; preconnect saves a DNS+TLS round trip on 4G so they
          appear sooner after first paint.
        */}
        <link rel="preconnect" href="https://xqgjggvydcheqpjmrmgq.supabase.co" />
        {/*
          The Turnstile challenge script + API live on
          challenges.cloudflare.com; preconnect saves a DNS+TLS round trip
          on 4G before the widget mounts on the booking/track pages.
        */}
        <link rel="preconnect" href="https://challenges.cloudflare.com" />
      </head>
      <body className={`${cairo.className} antialiased min-h-screen`}>
        <PwaRuntime />
        <PwaInstallPrompt />
        <NotificationsOptInCard />
        {children}
      </body>
    </html>
  );
}

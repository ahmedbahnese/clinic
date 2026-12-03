import type { Metadata, Viewport } from 'next';
import { Cairo } from 'next/font/google';
import Script from 'next/script';
import { PwaRuntime } from '@/components/PwaRuntime';
import { PwaInstallPrompt } from '@/components/PwaInstallPrompt';
import { iosStartupImages, PWA_EARLY_BACKGROUND_CSS } from '@/lib/pwaLaunch';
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
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://bsch-clinic.com'),
  title: 'BSCH Clinics — العيادات الخارجية لمستشفى الأطفال التخصصي بالبحيرة',
  description: 'منصة حجز المواعيد والاستعلام للعيادات الخارجية بمستشفى الأطفال التخصصي بالبحيرة — احجز موعدك بالاسم ورقم الهاتف فقط وتابع حالة حجزك وتعليمات الحضور.',
  icons: {
    icon: [
      { url: '/logo-main.png', type: 'image/png' },
      { url: '/icon.png', type: 'image/png' },
      { url: '/favicon.ico' },
    ],
    shortcut: '/logo-main.png',
    apple: '/logo-main.png',
  },
  openGraph: {
    title: 'BSCH Clinics — العيادات الخارجية لمستشفى الأطفال التخصصي بالبحيرة',
    description: 'منصة حجز المواعيد والاستعلام للعيادات الخارجية بمستشفى الأطفال التخصصي بالبحيرة — احجز موعدك بالاسم ورقم الهاتف فقط وتابع حالة حجزك وتعليمات الحضور.',
    images: [{ url: '/logo-main.png', width: 800, height: 800, alt: 'شعار مستشفى الأطفال التخصصي بالبحيرة' }],
    type: 'website',
    locale: 'ar_EG',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'BSCH Clinics — العيادات الخارجية لمستشفى الأطفال التخصصي بالبحيرة',
    description: 'منصة حجز المواعيد والاستعلام للعيادات الخارجية بمستشفى الأطفال التخصصي بالبحيرة — احجز موعدك بالاسم ورقم الهاتف فقط وتابع حالة حجزك وتعليمات الحضور.',
    images: ['/logo-main.png'],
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
      </head>
      <body className={`${cairo.className} antialiased min-h-screen`}>
        <PwaRuntime />
        <PwaInstallPrompt />
        {children}
      </body>
    </html>
  );
}

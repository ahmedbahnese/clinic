import React from 'react';
import type { Metadata } from 'next';
import type { NoticeBarDisplayConfig } from '@/types/cms';
import { cmsService } from '@/services/cmsService';
import { resolveSiteUrl } from '@/lib/siteUrl';
import { OG_IMAGE_URL, OG_IMAGE_WIDTH, OG_IMAGE_HEIGHT } from '@/lib/ogImage';
import { buildHospitalJsonLd } from '@/lib/hospitalSchema';
import { NoticeBar } from '@/components/NoticeBar';
import AnnouncementCarousel from '@/components/AnnouncementCarousel';
import { SiteHeader } from '@/components/SiteHeader';
import { HeroBanner } from '@/components/HeroBanner';
import { TrustStatsBar } from '@/components/TrustStatsBar';
import { PrimaryActionCards } from '@/components/PrimaryActionCards';
import { ClinicsShowcase } from '@/components/ClinicsShowcase';
import { HowItWorks } from '@/components/HowItWorks';
import { HospitalBanner } from '@/components/HospitalBanner';
import { TrustAndInfo } from '@/components/TrustAndInfo';
import { FaqSection } from '@/components/FaqSection';
import { SiteFooter } from '@/components/SiteFooter';
import { HospitalMapCard } from '@/components/HospitalMapCard';

export const revalidate = 60; // ISR cache revalidation every 60s or upon admin mutation

export async function generateMetadata(): Promise<Metadata> {
  const content = await cmsService.getPublishedContent();
  const { settings } = content;
  const iconUrl = settings.favicon_url || '/logo-main.png';
  return {
    title: settings.meta_title,
    description: settings.meta_description,
    icons: {
      icon: [
        { url: iconUrl, type: 'image/png' },
        { url: '/favicon.ico' },
      ],
      shortcut: iconUrl,
      // iOS home-screen icon: MUST be the dedicated 512x512 full-logo
      // icon, never the CMS favicon (iconUrl). The favicon is the
      // low-res 330x330 version of the same artwork with no sizes, and
      // because this generateMetadata runs on the homepage, it overrides
      // the root layout's apple entry on the exact page users
      // Share -> Add to Home Screen from — which is why the logo never
      // appeared as a proper app icon until PR #26. If the logo changes,
      // regenerate public/pwa/apple-touch-icon.png (see
      // scripts/generate_apple_touch_icon.py) instead of pointing `apple`
      // back at iconUrl. Per Ahmed's instruction (2026-12-03): the icon is
      // the full logo image itself — no tile, no card, no added background.
      apple: [{ url: '/pwa/apple-touch-icon.png', sizes: '512x512', type: 'image/png' }],
    },
    openGraph: {
      title: settings.meta_title,
      description: settings.meta_description,
      // Open Graph completion (2026-12-05, Ahmed approved): the og
      // image is 1200×630 (og-image-1200x630.jpg). Since 2026-12-15
      // the same file is served from the site's own domain
      // (/og-image.jpg, see lib/ogImageData.ts) instead of Supabase
      // storage — the cross-domain fetch was slow enough that
      // WhatsApp previews often never appeared. If the artwork ever
      // changes size, update width/height below — the Sharing
      // Debugger and WhatsApp trust the declared numbers.
      url: resolveSiteUrl(settings.canonical_url),
      type: 'website',
      images: [
        {
          url: OG_IMAGE_URL,
          width: OG_IMAGE_WIDTH,
          height: OG_IMAGE_HEIGHT,
          alt: settings.meta_title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: settings.meta_title,
      description: settings.meta_description,
      images: [OG_IMAGE_URL],
    },
    alternates: {
      // The CMS canonical_url is the apex https://bsch-clinic.com, but
      // Google selected the www URL as canonical and the apex redirects
      // to www — declare www so crawlers see one consistent address.
      canonical: resolveSiteUrl(settings.canonical_url),
    },
  };
}

export default async function HomePage() {
  const cmsContent = await cmsService.getPublishedContent();
  const { settings, sections, navigation, clinics } = cmsContent;
  const getSection = (id: string) => sections.find((s) => s.id === id);
  const renderAnnouncementAt = (target: NoticeBarDisplayConfig['placement']) => {
    if (!target) return null;
    return <AnnouncementCarousel config={settings.notice_bar} slot={target} />;
  };

  return (
    <div
      dir="rtl"
      className="flex flex-col min-h-screen bg-[#F6F9FB] selection:bg-[#087F78] selection:text-white font-sans antialiased"
    >
      {/*
        Structured data (schema.org Hospital + its six clinics) so
        Google and AI systems can identify the hospital and answer
        about it. Built from verified repo facts only — no address;
        the inquiry phone comes from CMS settings (contact_phone,
        the footer number) and is omitted when unset.
      */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(buildHospitalJsonLd(settings.contact_phone)) }} />
      {/* Urgent notice is intentionally separate from the announcement carousel. */}
      <NoticeBar config={settings.notice_bar} />
      {renderAnnouncementAt('top')}
      {renderAnnouncementAt('floating')}

      {/* 2. Main Sticky Hospital Header Navigation */}
      <SiteHeader
        logoUrl={settings.header_logo_url}
        navigationItems={navigation}
        hospitalUrl={settings.hospital_website_url || getSection('hospital_banner')?.content?.btn_url || settings.canonical_url || 'https://albahira.elyoser.cloud'}
      />
      {renderAnnouncementAt('below_header')}

      <main className="flex-1 w-full max-w-[1100px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* 3. Deep Teal Radial Hero Banner with Glassmorphism & Feature Highlights */}
        <HeroBanner section={getSection('hero')} />
        {renderAnnouncementAt('after_hero')}

        {/* 4. 4-Column Key Metrics & Trust Stats Bar (2x2 Mobile, 1x4 Desktop) */}
        <TrustStatsBar section={getSection('trust_stats')} />

        {/* 5. Two Primary Patient Action Cards */}
        <PrimaryActionCards section={getSection('primary_actions')} />
        {renderAnnouncementAt('after_primary_actions')}

        {/* 6. Comprehensive 6-Clinic Responsive Showcase with Direct Booking Links */}
        <ClinicsShowcase clinics={clinics} />
        {renderAnnouncementAt('after_clinics')}

        {/* 7. 3-Step "How It Works" Patient Journey */}
        <HowItWorks section={getSection('how_it_works')} />
        {renderAnnouncementAt('after_how_it_works')}

        {/* 8. Official Hospital Portal Link Banner */}
        <HospitalBanner section={getSection('hospital_banner')} />

        <HospitalMapCard />

        {/* 9. Parent Guidelines, What to Bring & Central Emergency Info */}
        <TrustAndInfo section={getSection('trust_info')} />

        {/* 10. Interactive Accessible Accordion FAQ Section for Parents */}
        <FaqSection section={getSection('faq')} />
      </main>

      {/* 11. Hospital Footer */}
      {renderAnnouncementAt('before_footer')}
      <SiteFooter settings={settings} />
    </div>
  );
}

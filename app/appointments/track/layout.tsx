// Canonical fix for the track page (2026-12-09).
//
// Same situation as the booking page: page.tsx starts with
// 'use client', so it cannot export metadata, and the root layout
// gives every page the same generic title — what Google flagged
// ("Duplicate without user-selected canonical", Search Console
// 2026-12-07). This layout is a Server Component, so its metadata
// applies to the route: the page gets its own title and its own www
// canonical, built with the PR #40 helper so an apex env value can
// never leak into the canonical.
//
// Footer contact fix (2026-12-19, Ahmed: «ف صفحة الحجز وصفحة متابعة
// الحجز رقم المستشفي والبريد مش ظاهر زي الصفحة الرئيسية»): the client
// page rendered <SiteFooter /> with no settings, so the inquiry phone
// and email (read from CMS settings) never showed here. The footer now
// renders from this server layout with the same CMS settings the
// homepage passes, keeping its no-print wrapper. ISR (revalidate 60,
// same as the homepage) keeps the shell CDN-cached; tracking data is
// still fetched client-side per request and never cached. If the CMS
// fetch fails, getPublishedContent falls back to defaults and the page
// still renders. The wrapper carries the min-h-screen column the page
// root used to own, so the footer sits exactly where it did.
import type { Metadata } from 'next';
import { resolveSiteUrl } from '@/lib/siteUrl';
import { cmsService } from '@/services/cmsService';
import { SiteFooter } from '@/components/SiteFooter';

export const metadata: Metadata = {
  title: 'متابعة حالة الحجز | العيادات الخارجية لمستشفى الأطفال التخصصي بالبحيرة',
  alternates: {
    canonical: `${resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL)}/appointments/track`,
  },
};

export const revalidate = 60; // ISR, same as the homepage

export default async function TrackAppointmentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { settings } = await cmsService.getPublishedContent();
  return (
    <div className="flex flex-col min-h-screen bg-[#F8FAFC]">
      {children}
      <div className="no-print">
        <SiteFooter settings={settings} />
      </div>
    </div>
  );
}

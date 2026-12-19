// Per-clinic content page (/clinics/[slug]) — Server Component.
//
// Static content: every fact comes from lib/clinicPages.ts, whose data
// is a verified snapshot of the live CMS (/api/clinics +
// /api/cms/content, 2026-12-09). Nothing here reads patient data, and
// nothing here touches booking, Turnstile or the database. The header
// and footer are the same components the homepage renders, fed from
// the same CMS content call.
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cmsService } from '@/services/cmsService';
import { splitInstructionLines } from '@/lib/clinicBooking';
import {
  CLINIC_PAGES,
  getClinicPage,
  clinicPageTitle,
  clinicPageDescription,
  clinicPageCanonical,
  formatClinicDaysAr,
  formatWorkingHours,
  buildClinicJsonLd,
} from '@/lib/clinicPages';
import { OG_IMAGE_URL, OG_IMAGE_WIDTH, OG_IMAGE_HEIGHT } from '@/lib/ogImage';
import { SiteHeader } from '@/components/SiteHeader';
import { SiteFooter } from '@/components/SiteFooter';

export function generateStaticParams() {
  return CLINIC_PAGES.map((clinic) => ({ slug: clinic.id }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const clinic = getClinicPage(slug);
  if (!clinic) return {};
  const title = clinicPageTitle(clinic);
  const description = clinicPageDescription(clinic);
  return {
    title,
    description,
    alternates: { canonical: clinicPageCanonical(slug) },
    openGraph: {
      title,
      description,
      url: clinicPageCanonical(slug),
      type: 'website',
      locale: 'ar_EG',
      // Preview image (2026-12-15): clinic pages had no og:image, so
      // shared clinic links showed as bare URLs on WhatsApp. Same
      // 1200×630 site image, served from the site's own domain.
      images: [
        { url: OG_IMAGE_URL, width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT, alt: title },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [OG_IMAGE_URL],
    },
  };
}

export default async function ClinicPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const clinic = getClinicPage(slug);
  if (!clinic) notFound();

  const cmsContent = await cmsService.getPublishedContent();
  const { settings, navigation, sections } = cmsContent;
  const getSection = (id: string) => sections.find((s) => s.id === id);
  const hospitalUrl =
    settings.hospital_website_url ||
    getSection('hospital_banner')?.content?.btn_url ||
    settings.canonical_url ||
    'https://albahira.elyoser.cloud';

  const instructionLines = clinic.instructions
    ? splitInstructionLines(clinic.instructions)
    : [];

  return (
    <div
      dir="rtl"
      className="flex flex-col min-h-screen bg-[#F6F9FB] selection:bg-[#087F78] selection:text-white font-sans antialiased"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(buildClinicJsonLd(clinic, undefined, settings.contact_phone)) }}
      />
      <SiteHeader
        logoUrl={settings.header_logo_url}
        navigationItems={navigation}
        hospitalUrl={hospitalUrl}
      />

      <main className="flex-1 w-full max-w-[1100px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* Breadcrumb */}
        <nav aria-label="مسار التنقل" className="text-xs text-[#5A6B82] mb-4">
          <Link href="/" className="font-bold text-[#087F78] hover:text-[#124E4A]">
            الرئيسية
          </Link>
          <span className="mx-1.5">/</span>
          <span>دليل العيادات</span>
          <span className="mx-1.5">/</span>
          <span className="text-[#124E4A] font-bold">{clinic.nameAr}</span>
        </nav>

        {/* Heading */}
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[#124E4A] tracking-tight">
          {clinic.nameAr}
        </h1>
        <p className="text-xs font-mono font-semibold text-[#5A6B82] mt-1 tracking-wide">
          {clinic.nameEn}
        </p>
        <p className="text-sm sm:text-base text-[#334155] mt-3 leading-relaxed max-w-2xl">
          {clinic.description}
        </p>

        {/* Booking facts */}
        <section
          aria-label="مواعيد وأيام العمل"
          className="mt-6 bg-white border border-[#E2E8EE]/80 rounded-[22px] p-5 sm:p-6 shadow-[0_1px_3px_0_rgba(0,0,0,0.03)]"
        >
          <h2 className="text-base sm:text-lg font-bold text-[#124E4A] mb-4">
            مواعيد وأيام العمل
          </h2>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <div className="flex gap-2">
              <dt className="font-bold text-[#124E4A] shrink-0">أيام العمل:</dt>
              <dd className="text-[#334155]">{formatClinicDaysAr(clinic.daysAr)}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="font-bold text-[#124E4A] shrink-0">مواعيد العمل:</dt>
              <dd className="text-[#334155]">
                {formatWorkingHours(clinic.workingHours)}
              </dd>
            </div>
            <div className="flex gap-2">
              <dt className="font-bold text-[#124E4A] shrink-0">الموقع:</dt>
              <dd className="text-[#334155]">{clinic.location}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="font-bold text-[#124E4A] shrink-0">السعة اليومية:</dt>
              <dd className="text-[#334155]">
                حتى {clinic.maxDailySlots} حالة يوميًا
              </dd>
            </div>
          </dl>
        </section>

        {/* Services */}
        <section
          aria-label="خدمات العيادة"
          className="mt-6 bg-white border border-[#E2E8EE]/80 rounded-[22px] p-5 sm:p-6 shadow-[0_1px_3px_0_rgba(0,0,0,0.03)]"
        >
          <h2 className="text-base sm:text-lg font-bold text-[#124E4A] mb-4">
            خدمات العيادة
          </h2>
          <ul className="space-y-4">
            {clinic.services.map((service) => (
              <li key={service.id} className="border-b border-slate-100 pb-4 last:border-0 last:pb-0">
                <p className="text-sm font-bold text-[#124E4A]">{service.name}</p>
                {service.note && (
                  <p className="text-xs text-[#B45309] mt-1">{service.note}</p>
                )}
                {service.instructions && (
                  <ol className="list-decimal list-inside mt-2 space-y-1.5 text-xs sm:text-sm text-[#334155] leading-relaxed">
                    {splitInstructionLines(service.instructions).map((line, idx) => (
                      <li key={idx}>{line}</li>
                    ))}
                  </ol>
                )}
              </li>
            ))}
          </ul>
        </section>

        {/* Required documents */}
        {clinic.requiredDocuments.length > 0 && (
          <section
            aria-label="المستندات المطلوبة"
            className="mt-6 bg-white border border-[#E2E8EE]/80 rounded-[22px] p-5 sm:p-6 shadow-[0_1px_3px_0_rgba(0,0,0,0.03)]"
          >
            <h2 className="text-base sm:text-lg font-bold text-[#124E4A] mb-4">
              المستندات المطلوبة عند الحضور
            </h2>
            <ul className="list-disc list-inside space-y-1.5 text-sm text-[#334155] leading-relaxed">
              {clinic.requiredDocuments.map((doc) => (
                <li key={doc}>{doc}</li>
              ))}
            </ul>
          </section>
        )}

        {/* Preparation instructions */}
        {instructionLines.length > 0 && (
          <section
            aria-label="تعليمات الحضور"
            className="mt-6 bg-white border border-[#E2E8EE]/80 rounded-[22px] p-5 sm:p-6 shadow-[0_1px_3px_0_rgba(0,0,0,0.03)]"
          >
            <h2 className="text-base sm:text-lg font-bold text-[#124E4A] mb-4">
              تعليمات الحضور
            </h2>
            <ol className="list-decimal list-inside space-y-2 text-sm text-[#334155] leading-relaxed">
              {instructionLines.map((line, idx) => (
                <li key={idx}>{line}</li>
              ))}
            </ol>
          </section>
        )}

        {/* Actions */}
        <div className="mt-6 flex flex-col sm:flex-row gap-3">
          <Link
            href={`/book?clinic=${clinic.id}`}
            className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-[#087F78] hover:bg-[#124E4A] text-white text-sm font-bold transition-colors"
          >
            احجز موعد في {clinic.nameAr}
          </Link>
          <Link
            href="/appointments/track"
            className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-white border border-[#E2E8EE] hover:border-[#087F78] text-[#124E4A] text-sm font-bold transition-colors"
          >
            متابعة حالة الحجز
          </Link>
        </div>
      </main>

      <SiteFooter settings={settings} />
    </div>
  );
}

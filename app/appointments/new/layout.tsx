// Canonical fix for the booking page (2026-12-09).
//
// The booking page (page.tsx) starts with 'use client', so it cannot
// export metadata — and the root layout gives every page the same
// generic title, which is what Google flagged ("Duplicate without
// user-selected canonical", Search Console 2026-12-07). This layout is
// a Server Component, so its metadata applies to the route: the page
// gets its own title and its own www canonical, built with the PR #40
// helper so an apex env value can never leak into the canonical.
import type { Metadata } from 'next';
import { resolveSiteUrl } from '@/lib/siteUrl';

export const metadata: Metadata = {
  title: 'حجز موعد جديد | العيادات الخارجية لمستشفى الأطفال التخصصي بالبحيرة',
  alternates: {
    canonical: `${resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL)}/appointments/new`,
  },
};

export default function NewAppointmentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}

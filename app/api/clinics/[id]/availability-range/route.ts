import { NextRequest, NextResponse } from 'next/server';
import { getAvailabilityRangeResponse } from '@/lib/bookingAvailability';

/**
 * GET /api/clinics/[id]/availability-range?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Booked counts for a whole date range, for the patient booking page
 * (hide fully-booked days from the date dropdown).
 *
 * Public (no auth): the booking page needs it without a sign-in. The
 * response carries AGGREGATE COUNTS ONLY — clinic total + per-service
 * totals per date — never patient names, phones, or any patient data.
 * CANCELLED appointments are excluded, so a day freed by an approved
 * cancellation counts as free again on the next fetch.
 *
 * Freshness: `Cache-Control: no-store` — the page re-fetches on every
 * clinic/service change (and every minute while open), so a freed day
 * must never stay hidden behind a stale cached response.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    // new URL(req.url) instead of req.nextUrl: works for a plain Request
    // too, so the handler stays directly unit-testable.
    const url = new URL(req.url);
    const from = url.searchParams.get('from') || '';
    const to = url.searchParams.get('to') || '';

    const { status, body, cacheControl } = await getAvailabilityRangeResponse(id, from, to);
    const headers = cacheControl ? { 'Cache-Control': cacheControl } : undefined;
    return NextResponse.json(body, { status, headers });
  } catch (error) {
    console.error('Error fetching clinic availability range:', error);
    return NextResponse.json({ error: 'حدث خطأ في جلب المواعيد المتاحة' }, { status: 500 });
  }
}

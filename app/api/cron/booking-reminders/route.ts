import { NextRequest, NextResponse } from 'next/server';
import { isSupabaseConfigured } from '@/lib/supabase/admin';
import { runBookingReminders } from '@/lib/bookingPush';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Day-before booking reminders (Ahmed 2026-12-11): daily Vercel cron
 * `0 19 * * *` UTC = 21:00 Cairo in winter (22:00 during summer time).
 * Hobby allows up to 100 cron jobs per project, each at most once a day,
 * firing anywhere within the scheduled hour — so this runs as a second
 * job beside the 03:15 UTC retention cron, which stays untouched.
 * CRON_SECRET bearer auth, same as the retention cron.
 */
function isAuthorizedCron(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  const authorization = req.headers.get('authorization') || '';
  return Boolean(secret) && authorization === `Bearer ${secret}`;
}

export async function GET(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: 'غير مصرح' }, { status: 401 });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ success: false, error: 'قاعدة البيانات غير مهيأة' }, { status: 503 });
  }

  // runBookingReminders never throws; reminder failures are logged inside
  // and reported in the summary counts.
  const summary = await runBookingReminders();
  return NextResponse.json({ success: true, ...summary });
}

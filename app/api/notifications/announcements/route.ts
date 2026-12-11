import { NextResponse } from 'next/server';
import { createAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
// force-dynamic keeps Next from prerendering/freezing this response at build
// time; the explicit Cache-Control below is what browsers and the CDN use.
export const dynamic = 'force-dynamic';

const CACHE_HEADERS = { 'Cache-Control': 'public, max-age=60' };

/**
 * Latest public announcements for the site notifications bell.
 * Announcements are public by design: the staff send route rejects likely
 * identifiers (phone numbers, booking references, national IDs) before an
 * announcement is stored, so this list never contains patient data.
 */
export async function GET() {
  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json({ success: true, announcements: [] }, { headers: CACHE_HEADERS });
  }

  try {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from('announcements')
      .select('id, title, body, image_url, url, created_at')
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) throw error;

    return NextResponse.json(
      { success: true, announcements: data ?? [] },
      { headers: CACHE_HEADERS }
    );
  } catch (error) {
    console.error('Could not load announcements:', error);
    return NextResponse.json(
      { error: 'تعذر تحميل الإشعارات الآن.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

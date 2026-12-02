import { NextResponse } from 'next/server';
import { appointmentStore } from '@/services/appointmentService';

export async function GET() {
  try {
    const clinics = await appointmentStore.getAllClinics();
    // Clinics change rarely (admin edits only). Cache the response on the
    // Vercel edge for 60s so a traffic spike does not turn every visit into
    // a serverless invocation + Supabase round trip from iad1. Data may be
    // up to 60s stale; clinic capacity is always re-checked live at booking
    // time, so this cannot oversell a slot. Free-tier impact: REDUCES
    // function invocations and Supabase egress instead of increasing them.
    return NextResponse.json(
      { clinics },
      { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=120' } }
    );
  } catch (error) {
    console.error('Error fetching clinics:', error);
    return NextResponse.json({ error: 'تعذر جلب بيانات العيادات' }, { status: 500 });
  }
}

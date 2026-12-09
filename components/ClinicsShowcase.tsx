import React from 'react';
import Link from 'next/link';
import {
  HeartPulse,
  Activity,
  Smile,
  Brain,
  Pill,
  Baby,
  Ear,
  Scissors,
  MapPin,
  Calendar,
  Clock,
  ArrowLeft,
  Sparkles,
  Stethoscope,
  ShieldCheck,
  FileText,
} from 'lucide-react';
import type { ClinicPresentation } from '@/types/cms';

interface ClinicsShowcaseProps {
  clinics?: ClinicPresentation[];
}

export function ClinicsShowcase({ clinics }: ClinicsShowcaseProps) {
  const getIcon = (iconName?: string, clinicId?: string) => {
    switch (iconName?.toLowerCase() || clinicId?.toLowerCase()) {
      case 'heart':
      case 'cardio':
        return HeartPulse;
      case 'activity':
      case 'echo':
        return Activity;
      case 'smile':
      case 'dentistry':
        return Smile;
      case 'neuro':
      case 'brain':
        return Brain;
      case 'nutrition':
      case 'pill':
        return Pill;
      case 'baby':
      case 'growth':
        return Baby;
      case 'phonetics':
      case 'ear':
        return Ear;
      case 'surgery':
      case 'scissors':
        return Scissors;
      case 'stethoscope':
        return Stethoscope;
      case 'shield':
        return ShieldCheck;
      case 'filetext':
        return FileText;
      default:
        return Sparkles;
    }
  };

  // Fallback shown only when the CMS returns no clinics. Must mirror the
  // 6 real, active clinics — never invent cardiology, growth, speech or
  // surgery clinics (they do not exist on the live site).
  // working_days use Arabic day names, Sunday-first order.
  const SAT_TO_THU = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'];
  const defaultClinics = [
    {
      id: 'echo',
      name: 'عيادة الإيكو والموجات الصوتية',
      english_title: 'Echocardiography Unit',
      description: 'فحص السونار والإيكو الدقيق على القلب لحديثي الولادة والأطفال.',
      accent_color: '#0284C7',
      icon_name: 'Activity',
      working_days: SAT_TO_THU,
    },
    {
      id: 'dentistry',
      name: 'عيادة طب أسنان الأطفال',
      english_title: 'Pediatric Dentistry',
      description: 'فحص وعلاج تسوس الأسنان، الحشو الوقائي، علاج العصب، وتقويم الأسنان المبكر.',
      accent_color: '#0D9488',
      icon_name: 'Smile',
      working_days: SAT_TO_THU,
    },
    {
      id: 'neuro',
      name: 'عيادة النفسية والعصبية',
      english_title: 'Pediatric Neurology',
      description: 'متابعة نوبات الصرع والتشنجات، تأخر التطور الحركي، وفرط الحركة وتشتت الانتباه.',
      accent_color: '#4F46E5',
      icon_name: 'Brain',
      working_days: ['السبت'],
    },
    {
      id: 'gi',
      name: 'عيادة الجهاز الهضمي',
      english_title: 'Gastroenterology & Hepatology',
      description: 'علاج حساسية القمح، الارتجاع المريئي، اضطرابات الهضم والتهابات المعدة والأمعاء.',
      accent_color: '#D97706',
      icon_name: 'Pill',
      working_days: ['الثلاثاء', 'السبت'],
    },
    {
      id: 'nutrition',
      name: 'عيادة التغذية ومتابعة النمو',
      english_title: 'Clinical Nutrition',
      description: 'تقييم ومتابعة منحنيات النمو، علاج سوء التغذية، وحساسية وبروتينات اللبن.',
      accent_color: '#16A34A',
      icon_name: 'Baby',
      working_days: ['الأحد', 'الأربعاء', 'الخميس'],
    },
    {
      id: 'audiology',
      name: 'عيادة السمعيات وتخطيط السمع',
      english_title: 'Audiology Clinic',
      description: 'المسح السمعي لحديثي الولادة، قياس ضغط الأذن، وتأهيل ضعف السمع وزراعة القوقعة.',
      accent_color: '#2563EB',
      icon_name: 'Ear',
      working_days: SAT_TO_THU,
    },
  ];

  // Real working days per clinic (0 = Sunday … 6 = Saturday in the DB).
  // Used when a CMS clinic row has no working_days of its own.
  const FALLBACK_WORKING_DAYS: Record<string, string[]> = {
    echo: SAT_TO_THU,
    dentistry: SAT_TO_THU,
    audiology: SAT_TO_THU,
    neuro: ['السبت'],
    gi: ['الثلاثاء', 'السبت'],
    nutrition: ['الأحد', 'الأربعاء', 'الخميس'],
  };

  const ARABIC_WEEK_ORDER = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

  function formatWorkingDays(clinic: { id: string; working_days?: string[] }): string {
    const days = clinic.working_days?.length
      ? clinic.working_days
      : FALLBACK_WORKING_DAYS[clinic.id];
    if (!days?.length) return 'حسب جدول العيادة';
    const sorted = [...days].sort(
      (a, b) => ARABIC_WEEK_ORDER.indexOf(a) - ARABIC_WEEK_ORDER.indexOf(b)
    );
    if (sorted.length === 1) return `${sorted[0]} فقط`;
    if (sorted.length === 6 && !sorted.includes('الجمعة')) return 'السبت - الخميس';
    if (sorted.length === 2) return `${sorted[0]} و${sorted[1]}`;
    return `${sorted.slice(0, -1).join('، ')} و${sorted[sorted.length - 1]}`;
  }

  const items = clinics && clinics.length > 0
    ? clinics
        .filter((c) => c.is_featured_on_homepage !== false)
        .sort((a, b) => a.display_order - b.display_order)
    : defaultClinics;

  return (
    <section
      dir="rtl"
      aria-label="دليل العيادات التخصصية"
      className="my-10 sm:my-14"
    >
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6 sm:mb-8 text-right">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[#087F78] text-xs font-bold mb-2">
            <Sparkles className="w-3.5 h-3.5" />
            <span>العيادات الخارجية التخصصية</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#124E4A] tracking-tight">
            دليل العيادات التخصصية المتاحة
          </h2>
          <p className="text-xs sm:text-sm text-[#5A6B82] mt-1 max-w-2xl leading-relaxed">
            استعرض التخصصات الدقيقة بمستشفى الأطفال التخصصي بالبحيرة واحجز موعد طفلك مباشرة في العيادة المناسبة.
          </p>
        </div>

        <Link
          href="/appointments/new"
          className="self-start sm:self-auto inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-[#087F78] hover:text-[#124E4A] transition-colors group focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#087F78] rounded-lg p-1"
        >
          <span>عرض جدول كافة العيادات</span>
          <ArrowLeft className="w-4 h-4 transform group-hover:-translate-x-1.5 transition-transform duration-200" />
        </Link>
      </div>

      {/* Responsive Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5 md:gap-6">
        {items.map((clinic) => {
          const Icon = getIcon(clinic.icon_name, clinic.id);
          const accentColor = clinic.accent_color || '#087F78';

          return (
            <div
              key={clinic.id}
              className="group bg-white border border-[#E2E8EE]/80 hover:border-[#087F78] rounded-[22px] p-5 sm:p-6 shadow-[0_1px_3px_0_rgba(0,0,0,0.03)] hover:shadow-[0_10px_25px_-5px_rgba(8,127,120,0.12)] transition-all duration-300 flex flex-col justify-between text-right relative overflow-hidden h-full"
            >
              {/* Top Accent Strip */}
              <div
                className="absolute top-0 left-0 right-0 h-1 transition-all duration-300 group-hover:h-1.5"
                style={{ backgroundColor: accentColor }}
              />

              <div>
                {/* Header: Icon + Accredited Badge */}
                <div className="flex items-start justify-between gap-3 mb-3.5">
                  <div
                    className="w-12 h-12 rounded-2xl flex items-center justify-center border shadow-2xs group-hover:scale-105 transition-transform shrink-0"
                    style={{
                      backgroundColor: `${accentColor}15`,
                      color: accentColor,
                      borderColor: `${accentColor}30`,
                    }}
                  >
                    <Icon className="w-6 h-6 stroke-[2]" />
                  </div>

                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#124E4A] bg-[#F6F9FB] border border-[#E2E8EE]/80 px-2.5 py-1 rounded-full">
                    <MapPin className="w-3 h-3 text-[#087F78] shrink-0" />
                    <span>مبنى العيادات</span>
                  </span>
                </div>

                {/* Title & English Subtitle — the title links to the clinic's own page */}
                <h3 className="text-base sm:text-lg font-bold text-[#124E4A] group-hover:text-[#087F78] transition-colors leading-snug">
                  <Link href={`/clinics/${clinic.id}`} title={`تعرف على ${clinic.name}`}>
                    {clinic.name}
                  </Link>
                </h3>
                {clinic.english_title && (
                  <span className="block text-[11px] font-mono font-semibold text-[#5A6B82] mt-0.5 tracking-wide">
                    {clinic.english_title}
                  </span>
                )}

                {/* Description */}
                <div className="min-h-[3.8rem] mt-2.5 flex items-start">
                  <p className="text-xs text-[#5A6B82] leading-relaxed line-clamp-3">
                    {clinic.description}
                  </p>
                </div>

                {/* Meta details */}
                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] font-medium text-[#5A6B82]">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-[#087F78]" />
                    {formatWorkingDays(clinic)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3 text-[#087F78]" />
                    أسبقية الحضور
                  </span>
                </div>
              </div>

              {/* Crucial CTA: Next.js Link pointing to /book?clinic=[clinic_id] */}
              <div className="mt-5">
                <Link
                  href={`/book?clinic=${clinic.id}`}
                  className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#F6F9FB] hover:bg-[#087F78] group-hover:bg-[#087F78] text-[#124E4A] hover:text-white group-hover:text-white border border-[#E2E8EE] hover:border-[#087F78] group-hover:border-[#087F78] text-xs font-bold transition-all duration-200 ease-out flex items-center justify-center gap-2 shadow-2xs group-hover:shadow-md cursor-pointer active:scale-[0.98] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#087F78]"
                  title={`احجز موعد في ${clinic.name}`}
                >
                  <span>احجز في هذه العيادة</span>
                  <ArrowLeft className="w-4 h-4 transform group-hover:-translate-x-1.5 transition-transform duration-200" />
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

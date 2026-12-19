// Per-clinic content pages (/clinics/[slug]) — data + metadata helpers.
//
// FACTS — verified only. Sources (2026-12-09):
//   • Live https://www.bsch-clinic.com/api/clinics and
//     https://www.bsch-clinic.com/api/cms/content, fetched 2026-12-09
//     ~06:15 EET (snapshots:
//     ~/workspace/bsch-clinic-fix/clinic-pages-seo-evidence/).
//     Names, descriptions, locations, days, hours, services, capacities,
//     required documents and preparation instructions all come from
//     there; the two endpoints agree with each other and with the repo
//     fallbacks in services/appointmentService.ts.
//   • lib/rules.ts BOOKING_START_DATE ('2026-12-14', hospital launch).
//   • services/appointmentService.ts — the GI follow-up service
//     (srv_gi_1794656149464) is exception-only, 2027-02-22, capacity 200.
//
// NAMES: the live names the homepage cards and the booking page show
// ("عيادة الإيكو", "عيادة الأسنان", ...) are used here. The longer
// names in the repo fallbacks (cmsService DEFAULT_CLINICS_PRESENTATION,
// lib/hospitalSchema.ts, public/llms.txt — e.g. "عيادة الإيكو والموجات
// الصوتية") are STALE: the CMS names/descriptions were edited after
// PR #40, and the live homepage now renders the short names (verified
// in the live homepage HTML 2026-12-09 — the long names survive only
// inside the homepage JSON-LD block). Updating llms.txt / the JSON-LD
// to the live names is a separate follow-up, not done in this batch.
//
// NO phone number and NO address anywhere: the hospital publishes
// neither on this website. The per-clinic `location` below is the
// building/floor note from the live CMS ("مبنى العيادات الخارجية",
// echo: "أمام عيادة القلب بالدور الرابع") — not a street address.
//
// DISPLAY RULES (match the live site):
//   • Preparation instructions are the verbatim live CMS text, split
//     with the booking page's own splitInstructionLines() — including
//     the `*(...)*` markers the CMS text carries. The booking page
//     renders them the same way; cleaning them is a CMS edit, not code.
//   • A service carries its own `instructions` only when the text adds
//     something beyond the clinic-level instructions (audiology tone
//     test, ear pressure, newborn referral). The ABR service text is
//     identical to the clinic-level text, so it is shown once, at the
//     clinic level. Echo's service texts repeat the clinic text
//     unnumbered, so they are not repeated per service either.
import { resolveSiteUrl } from './siteUrl.ts';
import { contactPhoneStructuredData } from './contactPhone.ts';

export interface ClinicPageService {
  id: string;
  /** Verbatim live service name (including the CMS spelling). */
  name: string;
  /** Short note shown with the service (walk-in only, exception date). */
  note?: string;
  /** Per-service preparation text, only when it adds to the clinic text. */
  instructions?: string;
}

export interface ClinicPage {
  id: string;
  /** Live name (homepage card + booking page). */
  nameAr: string;
  /** English title from the live CMS. */
  nameEn: string;
  /** Live description from /api/clinics. */
  description: string;
  /** Building/floor note from the live CMS — not a street address. */
  location: string;
  /** Schema.org day names, e.g. 'Saturday'. */
  days: string[];
  /** Arabic day names, Sunday-first order (as the live CMS lists them). */
  daysAr: string[];
  /** Working hours, '08:30-14:00' for every clinic. */
  workingHours: string;
  /** Live clinic daily capacity (maxDailySlots). */
  maxDailySlots: number;
  services: ClinicPageService[];
  /** Live required documents (empty = no documents section). */
  requiredDocuments: string[];
  /** Clinic-level preparation instructions (echo + audiology only). */
  instructions?: string;
  /** Clinic-specific first bookable date (audiology only). */
  bookingStartDate?: string;
}

const SIX_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const SIX_DAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'السبت'];

export const CLINIC_PAGES: ClinicPage[] = [
  {
    id: 'echo',
    nameAr: 'عيادة الإيكو',
    nameEn: 'Echocardiography Unit',
    description: 'فحص الإيكو للأطفال حسب تحويل وتقييم عيادة القلب.',
    location: 'أمام عيادة القلب بالدور الرابع',
    days: SIX_DAYS,
    daysAr: SIX_DAYS_AR,
    workingHours: '08:30-14:00',
    maxDailySlots: 5,
    services: [
      { id: 'echo_first_visit', name: 'كشف أول مرة' },
      { id: 'echo_follow_up', name: 'متابعة' },
    ],
    requiredDocuments: [],
    instructions:
      '1. للأطفال من 6 شهور حتى 3 سنوات:  يجب أن يكون الطفل خاليًا من أعراض البرد.\n' +
      '2. يجب التأكد من عدم وجود كحة أو رشح/نزلة برد أو ارتفاع درجة الحرارة.\n' +
      '3. ليلة الاختبار: نوم الطفل الساعة 12 مساءً وإيقاظه الساعة 4 فجراً وعدم السماح له بالنوم حتى الوصول للمستشفى حتى يمكنه النوم أثناء الفحص عند الحاجة وتهيئته للاختبار.\n' +
      '4. الحضور للمستشفى مبكرًا  الساعة 8:30 صباحًا أمام عيادة القلب بالدور الرابع.\n' +
      '5. إحضار *(كلورال هيدرات 10%)* إذا قرر الطبيب استخدامه، ويُعطى فقط تحت إشراف طبيب عيادة القلب حسب الحالة.',
  },
  {
    id: 'dentistry',
    nameAr: 'عيادة الأسنان',
    nameEn: 'Pediatric Dentistry',
    description: 'خدمات خلع وحشو أسنان الأطفال.',
    location: 'مبنى العيادات الخارجية',
    days: SIX_DAYS,
    daysAr: SIX_DAYS_AR,
    workingHours: '08:30-14:00',
    maxDailySlots: 4,
    services: [
      { id: 'dentistry_extraction', name: 'حشو او خلع' },
      { id: 'srv_dentistry_1794588993461', name: 'كشف وتشخيص للاسنان' },
    ],
    requiredDocuments: ['صورة بطاقة الأب أو الأم', 'الاشعة السابقة ان وجدت'],
  },
  {
    id: 'neuro',
    nameAr: 'عيادة النفسية والعصبية',
    nameEn: 'Pediatric Neurology',
    description: 'تقييم ومتابعة الحالات النفسية والعصبية وتأخر التطور والكلام.',
    location: 'مبنى العيادات الخارجية',
    days: ['Saturday'],
    daysAr: ['السبت'],
    workingHours: '08:30-14:00',
    maxDailySlots: 15,
    services: [
      { id: 'neuro_first_visit', name: 'كشف أول مرة' },
      { id: 'neuro_follow_up', name: 'متابعة' },
    ],
    requiredDocuments: [],
  },
  {
    id: 'gi',
    nameAr: 'عيادة الجهاز الهضمي',
    nameEn: 'Gastroenterology & Hepatology',
    description: 'كشف ومتابعة حالات الجهاز الهضمي والكبد للأطفال.',
    location: 'مبنى العيادات الخارجية',
    days: ['Tuesday', 'Saturday'],
    daysAr: ['الثلاثاء', 'السبت'],
    workingHours: '08:30-14:00',
    maxDailySlots: 40,
    services: [
      { id: 'gi_first_visit', name: 'كشف أول مرة' },
      {
        id: 'srv_gi_1794656149464',
        name: 'متابعة المترددين',
        // Live data: exception-only service, bookable only on its
        // exception date (2027-02-22), capacity 200. Whether that is
        // intended is still unconfirmed with the hospital — the page
        // states the fact as the booking data has it.
        note: 'متاحة في يوم الاستثناء 22/02/2027 فقط',
      },
    ],
    requiredDocuments: ['صورة بطاقة الأب والأم', 'شهادة ميلاد كمبيوتر', 'تقارير الطفل'],
  },
  {
    id: 'nutrition',
    nameAr: 'عيادة التغذية',
    nameEn: 'Clinical Nutrition',
    description: 'متابعة التغذية والنمو وحالات سوء التغذية والنحافة والسمنة للأطفال.',
    location: 'مبنى العيادات الخارجية',
    days: ['Sunday', 'Wednesday', 'Thursday'],
    daysAr: ['الأحد', 'الأربعاء', 'الخميس'],
    workingHours: '08:30-14:00',
    maxDailySlots: 50,
    services: [
      { id: 'nutrition_first_visit', name: 'كشف أول مرة' },
      { id: 'nutrition_follow_up', name: 'متابعة' },
    ],
    requiredDocuments: ['صورة بطاقة الأب والأم', 'شهادة ميلاد كمبيوتر', 'تقارير الطفل'],
  },
  {
    id: 'audiology',
    nameAr: 'عيادة السمعيات',
    nameEn: 'Audiology Clinic',
    description: 'خدمات رسم السمع الإلكتروني وفحوصات ضغط الأذن وحالات مبادرة السمع.',
    location: 'مبنى العيادات الخارجية',
    days: SIX_DAYS,
    daysAr: SIX_DAYS_AR,
    workingHours: '08:30-14:00',
    maxDailySlots: 20,
    services: [
      { id: 'audiology_abr', name: 'رسم سمع كمبيوتر عن طريق جذع المخ — 3 حالات' },
      {
        id: 'audiology_tone_test',
        name: 'رسم سمع للسن 5 سنوات فأكثر — 5 حالات',
        instructions:
          '1. يشترط أن يكون العمر 5 سنوات فأكثر.\n' +
          '2. يجب التأكد من عدم وجود كحة أو رشح/نزلة برد أو ارتفاع درجة الحرارة.\n' +
          '3. ليلة الاختبار: نوم الطفل الساعة 12 مساءً وإيقاظه الساعة 4 فجراً وعدم السماح له بالنوم حتى الوصول للمستشفى وتهيئته للاختبار.\n' +
          '4. في اليوم السابق للاختبار: غسل الرأس جيدًا بالماء والصابون. عدم وضع كريم على الشعر أو البشرة يوم الاختبار.\n' +
          '5. الحضور للمستشفى مبكرًا وبحد أقصى الساعة 8:30 صباحًا.\n' +
          '6. إحضار (كلورال هيدرات 10%) إذا قرر الطبيب استخدامه، ويُعطى فقط تحت إشراف طبي.',
      },
      {
        id: 'audiology_ear_pressure',
        name: 'حالات ضغط الأذن — حضور مباشر',
        instructions: 'هذه الخدمة بالحضور المباشر فقط .',
      },
      {
        id: 'audiology_newborn_referral',
        name: 'حالات محولة من الوحدات الصحية للمواليد ضمن مبادرة السمع — حضور مباشر',
        instructions:
          'هذه الخدمة بالحضور المباشر فقط ولا يتم الحجز الإلكتروني بها. يتم تسجيلها من موظف الاستقبال أو مدير النظام في نفس اليوم.',
      },
    ],
    requiredDocuments: ['إحضار جواب التأمين أو إيصال الدفع'],
    instructions:
      '1. يشترط أن يكون العمر أكبر من 3 شهور ونصف وأقل من 5 سنوات. حالات التأخر العقلي أو تأخر الكلام مستثناة من شرط العمر ويمكن أن تكون أكبر من 5 سنوات.\n' +
      '2. يجب التأكد من عدم وجود كحة أو رشح/نزلة برد أو ارتفاع درجة الحرارة.\n' +
      '3. ليلة الاختبار: نوم الطفل الساعة 12 مساءً وإيقاظه الساعة 4 فجراً وعدم السماح له بالنوم حتى الوصول للمستشفى وتهيئته للاختبار.\n' +
      '4. في اليوم السابق للاختبار: غسل الرأس جيدًا بالماء والصابون. عدم وضع كريم على الشعر أو البشرة يوم الاختبار.\n' +
      '5. الحضور للمستشفى مبكرًا وبحد أقصى الساعة 8:30 صباحًا.\n' +
      '6. إحضار (كلورال هيدرات 10%) إذا قرر الطبيب استخدامه، ويُعطى فقط تحت إشراف طبي.',
    bookingStartDate: '2027-02-22',
  },
];

export function getClinicPage(slug: string): ClinicPage | undefined {
  return CLINIC_PAGES.find((clinic) => clinic.id === slug);
}

const ARABIC_WEEK_ORDER = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

/**
 * Working days in the same words the homepage showcase uses
 * (components/ClinicsShowcase.tsx formatWorkingDays): 6 days without
 * Friday → "السبت - الخميس", one day → "السبت فقط", two days → "X وY".
 */
export function formatClinicDaysAr(daysAr: string[]): string {
  if (!daysAr.length) return 'حسب جدول العيادة';
  const sorted = [...daysAr].sort(
    (a, b) => ARABIC_WEEK_ORDER.indexOf(a) - ARABIC_WEEK_ORDER.indexOf(b),
  );
  if (sorted.length === 1) return `${sorted[0]} فقط`;
  if (sorted.length === 6 && !sorted.includes('الجمعة')) return 'السبت - الخميس';
  if (sorted.length === 2) return `${sorted[0]} و${sorted[1]}`;
  return `${sorted.slice(0, -1).join('، ')} و${sorted[sorted.length - 1]}`;
}

/** "08:30-14:00" → "08:30 إلى 14:00" for display. */
export function formatWorkingHours(workingHours: string): string {
  const [opens, closes] = workingHours.split('-');
  if (!opens || !closes) return workingHours;
  return `${opens} إلى ${closes}`;
}

export function clinicPageTitle(clinic: ClinicPage): string {
  return `${clinic.nameAr} | العيادات الخارجية لمستشفى الأطفال التخصصي بالبحيرة`;
}

export function clinicPageDescription(clinic: ClinicPage): string {
  // No dates on clinic pages (owner decision 2026-12-15): a fixed
  // "first available" date goes stale and misleads; real available
  // dates live on the booking page only.
  return (
    `${clinic.description} أيام العمل: ${formatClinicDaysAr(clinic.daysAr)}، ` +
    `من ${formatWorkingHours(clinic.workingHours)}.`
  );
}

export function clinicPageCanonical(
  slug: string,
  siteUrl: string = resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL),
): string {
  return `${siteUrl}/clinics/${slug}`;
}

export function buildClinicJsonLd(
  clinic: ClinicPage,
  siteUrl: string = resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL),
  contactPhone?: string | null,
) {
  const [opens, closes] = clinic.workingHours.split('-');
  // Inquiry phone from CMS settings (Ahmed 2026-12-18), omitted
  // entirely when the CMS holds no real mobile — never hardcoded.
  const telephone = contactPhoneStructuredData(contactPhone);
  return {
    '@context': 'https://schema.org',
    '@type': 'MedicalClinic',
    name: clinic.nameAr,
    alternateName: clinic.nameEn,
    description: clinic.description,
    url: `${siteUrl}/clinics/${clinic.id}`,
    inLanguage: 'ar',
    ...(telephone ? { telephone } : {}),
    openingHoursSpecification: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: clinic.days,
      opens,
      closes,
    },
  };
}

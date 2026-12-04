// JSON-LD structured data for the hospital (schema.org Hospital).
//
// Rendered on the homepage so Google and AI systems (ChatGPT, Claude,
// …) can identify the site as a children's hospital and its six
// outpatient clinics, with their verified working days and hours.
//
// ONLY verified facts are used here — names, descriptions, days and
// hours come from the repo's own clinic fallbacks (services/cmsService.ts
// + services/appointmentService.ts, which agree). No address and no
// phone number: the hospital publishes neither on this website, and
// inventing one would be worse than omitting it.
//
// Representation choice: the six clinics are `department` entries
// (MedicalClinic) rather than a `medicalSpecialty` enum list, because
// schema.org's MedicalSpecialty enumeration has no exact values for
// paediatric dentistry or audiology, while departments carry the real
// clinic names, descriptions and opening hours.
import { CANONICAL_SITE_URL } from './siteUrl.ts';

export const HOSPITAL_NAME_AR = 'مستشفى الأطفال التخصصي بالبحيرة';
export const HOSPITAL_NAME_EN = "Beheira Specialized Children's Hospital";

export const HOSPITAL_DESCRIPTION =
  'منصة حجز المواعيد والاستعلام للعيادات الخارجية بمستشفى الأطفال التخصصي بالبحيرة — احجز موعدك بالاسم ورقم الهاتف فقط وتابع حالة حجزك وتعليمات الحضور.';

export interface HospitalClinicSchema {
  id: string;
  nameAr: string;
  nameEn: string;
  description: string;
  /** Full schema.org day names, e.g. 'Saturday'. */
  days: string[];
  /** Extra note appended to the description (e.g. a first-bookable date). */
  note?: string;
}

// Working hours are 08:30–14:00 for every clinic (both repo fallbacks
// agree). Days use JS getDay-style lists from the same fallbacks:
// echo + dentistry + audiology Sat–Thu, neuro Saturday only,
// gi Tuesday + Saturday, nutrition Sunday + Wednesday + Thursday.
export const HOSPITAL_CLINICS: HospitalClinicSchema[] = [
  {
    id: 'echo',
    nameAr: 'عيادة الإيكو والموجات الصوتية',
    nameEn: 'Echocardiography Unit',
    description: 'فحص السونار والإيكو الدقيق على القلب لحديثي الولادة والأطفال.',
    days: ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'],
  },
  {
    id: 'dentistry',
    nameAr: 'عيادة طب أسنان الأطفال',
    nameEn: 'Pediatric Dentistry',
    description: 'فحص وعلاج تسوس الأسنان، الحشو الوقائي، علاج العصب، وتقويم الأسنان المبكر.',
    days: ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'],
  },
  {
    id: 'neuro',
    nameAr: 'عيادة النفسية والعصبية',
    nameEn: 'Pediatric Neurology',
    description: 'متابعة نوبات الصرع والتشنجات، تأخر التطور الحركي، وفرط الحركة وتشتت الانتباه.',
    days: ['Saturday'],
  },
  {
    id: 'gi',
    nameAr: 'عيادة الجهاز الهضمي',
    nameEn: 'Gastroenterology & Hepatology',
    description: 'علاج حساسية القمح، الارتجاع المريئي، اضطرابات الهضم والتهابات المعدة والأمعاء.',
    days: ['Tuesday', 'Saturday'],
  },
  {
    id: 'nutrition',
    nameAr: 'عيادة التغذية ومتابعة النمو',
    nameEn: 'Clinical Nutrition',
    description: 'تقييم ومتابعة منحنيات النمو، علاج سوء التغذية، وحساسية وبروتينات اللبن.',
    days: ['Sunday', 'Wednesday', 'Thursday'],
  },
  {
    id: 'audiology',
    nameAr: 'عيادة السمعيات وتخطيط السمع',
    nameEn: 'Audiology Clinic',
    description: 'المسح السمعي لحديثي الولادة، قياس ضغط الأذن، وتأهيل ضعف السمع وزراعة القوقعة.',
    days: ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'],
    note: 'أول موعد متاح للحجز: 22/02/2027.',
  },
];

export function buildHospitalJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Hospital',
    name: HOSPITAL_NAME_AR,
    alternateName: HOSPITAL_NAME_EN,
    url: CANONICAL_SITE_URL,
    description: HOSPITAL_DESCRIPTION,
    inLanguage: 'ar',
    department: HOSPITAL_CLINICS.map((clinic) => ({
      '@type': 'MedicalClinic',
      name: clinic.nameAr,
      alternateName: clinic.nameEn,
      description: clinic.note ? `${clinic.description} ${clinic.note}` : clinic.description,
      openingHoursSpecification: {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: clinic.days,
        opens: '08:30',
        closes: '14:00',
      },
    })),
  };
}

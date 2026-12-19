import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resolveSiteUrl } from './siteUrl.ts';
import { splitInstructionLines } from './clinicBooking.ts';
import { HOSPITAL_CLINICS, buildHospitalJsonLd } from './hospitalSchema.ts';
import {
  CLINIC_PAGES,
  getClinicPage,
  clinicPageTitle,
  clinicPageDescription,
  clinicPageCanonical,
  formatClinicDaysAr,
  buildClinicJsonLd,
} from './clinicPages.ts';

// Per-clinic content pages + the canonical fix, 2026-12-09 (Ahmed
// approved «ابدا» 06:04 EET, after the first-page goal).
//
// Background: the site ranks for branded queries (avg position 5) but
// not for generic searches — only 3 pages are indexed. This batch adds
// one content page per clinic (/clinics/[slug]) and fixes the Search
// Console "Duplicate without user-selected canonical" alert: the
// booking and track pages shared the root layout's generic title and
// had no canonical, and both start with 'use client', so the fix is
// two new layout.tsx files (Server Components).
//
// Facts pinned here come from the live CMS (/api/clinics +
// /api/cms/content, fetched 2026-12-09 ~06:15 EET; snapshots in
// ~/workspace/bsch-clinic-fix/clinic-pages-seo-evidence/). The clinic
// names are the LIVE short names the homepage cards and the booking page
// show (Ahmed's «حدثهم» 2026-12-09 06:26 EET updated llms.txt and the
// homepage JSON-LD to match — the longer names survive only in the repo
// fallback data). Nothing here invents a phone number, an address, a
// doctor name, a price or a service.

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const SLUGS = ['echo', 'dentistry', 'neuro', 'gi', 'nutrition', 'audiology'];

test('CLINIC 1: exactly six clinics, one per live clinic id', () => {
  assert.equal(CLINIC_PAGES.length, 6);
  assert.deepEqual(
    CLINIC_PAGES.map((c) => c.id),
    SLUGS,
  );
  assert.equal(new Set(SLUGS).size, 6, 'slugs must be unique');
  for (const clinic of CLINIC_PAGES) {
    assert.ok(clinic.services.length >= 2, `${clinic.id} must list its services`);
    assert.ok(getClinicPage(clinic.id) === clinic, `getClinicPage(${clinic.id}) must find it`);
  }
  assert.equal(getClinicPage('cardiology'), undefined, 'no invented cardiology clinic');
  assert.equal(getClinicPage('unknown'), undefined);
});

test('CLINIC 2: every clinic has its own distinct title + description', () => {
  const titles = new Set<string>();
  for (const clinic of CLINIC_PAGES) {
    const title = clinicPageTitle(clinic);
    assert.ok(title.startsWith(clinic.nameAr), `${clinic.id} title must start with its live name`);
    assert.ok(
      title.includes('العيادات الخارجية لمستشفى الأطفال التخصصي بالبحيرة'),
      `${clinic.id} title must name the hospital`,
    );
    assert.ok(!titles.has(title), `${clinic.id} title must be distinct`);
    titles.add(title);

    const description = clinicPageDescription(clinic);
    assert.ok(description.includes(clinic.description), `${clinic.id} description must carry the live description`);
    assert.ok(description.includes('08:30'), `${clinic.id} description must state the hours`);
  }
  assert.equal(titles.size, 6);
  // And distinct from the two appointment-page titles.
  const newTitle = 'حجز موعد جديد | العيادات الخارجية لمستشفى الأطفال التخصصي بالبحيرة';
  const trackTitle = 'متابعة حالة الحجز | العيادات الخارجية لمستشفى الأطفال التخصصي بالبحيرة';
  assert.ok(!titles.has(newTitle) && !titles.has(trackTitle));
});

test('CLINIC 3: every clinic canonical is the www form, built via resolveSiteUrl()', () => {
  for (const slug of SLUGS) {
    assert.equal(clinicPageCanonical(slug), `https://www.bsch-clinic.com/clinics/${slug}`);
  }
  // An apex env value must still produce a www canonical.
  assert.equal(
    clinicPageCanonical('echo', resolveSiteUrl('https://bsch-clinic.com')),
    'https://www.bsch-clinic.com/clinics/echo',
  );
  const source = read('lib/clinicPages.ts');
  assert.ok(!source.includes("'https://bsch-clinic.com'"), 'clinicPages.ts must not hardcode the apex URL');
  assert.ok(!source.includes('https://www.bsch-clinic.com/clinics/'), 'canonicals must be built, not hardcoded');
});

test('CLINIC 4: working days + hours match the live CMS for every clinic', () => {
  const sixDays = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
  const expect = (id: string, days: string[]) => {
    const clinic = getClinicPage(id);
    assert.ok(clinic, id);
    assert.deepEqual(clinic.days, days);
    assert.equal(clinic.workingHours, '08:30-14:00');
  };
  expect('echo', sixDays);
  expect('dentistry', sixDays);
  expect('audiology', sixDays);
  expect('neuro', ['Saturday']);
  expect('gi', ['Tuesday', 'Saturday']);
  expect('nutrition', ['Sunday', 'Wednesday', 'Thursday']);

  // The display words match the homepage showcase wording.
  assert.equal(formatClinicDaysAr(['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'السبت']), 'السبت - الخميس');
  assert.equal(formatClinicDaysAr(['السبت']), 'السبت فقط');
  assert.equal(formatClinicDaysAr(['الثلاثاء', 'السبت']), 'الثلاثاء والسبت');
  assert.equal(formatClinicDaysAr(['الأحد', 'الأربعاء', 'الخميس']), 'الأحد، الأربعاء والخميس');
});

test('CLINIC 5: clinic pages show no dates — real dates live on the booking page', () => {
  // Owner decision 2026-12-15: remove the fixed "أول موعد متاح" date
  // from clinic pages entirely instead of recalculating it daily.
  const audiology = getClinicPage('audiology');
  assert.ok(audiology);
  assert.equal(audiology.bookingStartDate, '2027-02-22', 'booking start data stays for the booking flow');
  for (const slug of ['echo', 'dentistry', 'neuro', 'gi', 'nutrition', 'audiology']) {
    const clinic = getClinicPage(slug);
    assert.ok(clinic);
    const desc = clinicPageDescription(clinic);
    assert.ok(!desc.includes('أول موعد'), `${slug} description must not promise a first-available date`);
    assert.ok(!/\d{2}\/\d{2}\/\d{4}/.test(desc), `${slug} description must not contain a date`);
  }
});

test('CLINIC 6: daily capacities match the live clinic caps', () => {
  const expect = (id: string, slots: number) => {
    assert.equal(getClinicPage(id)?.maxDailySlots, slots, `${id} daily capacity`);
  };
  expect('echo', 5);
  expect('dentistry', 4);
  expect('neuro', 15);
  expect('gi', 40);
  expect('nutrition', 50);
  expect('audiology', 20);
});

test('CLINIC 7: GI follow-up is exception-only on 2027-02-22', () => {
  const gi = getClinicPage('gi');
  assert.ok(gi);
  const followUp = gi.services.find((s) => s.id === 'srv_gi_1794656149464');
  assert.ok(followUp, 'GI follow-up service must be listed');
  assert.equal(followUp.name, 'متابعة المترددين');
  assert.ok(followUp.note?.includes('22/02/2027'), 'follow-up note must carry the exception date');
  assert.ok(followUp.note?.includes('الاستثناء'), 'follow-up note must say it is exception-only');
});

test('CLINIC 8: preparation instructions are the verbatim live text', () => {
  const echo = getClinicPage('echo');
  assert.ok(echo?.instructions);
  const echoLines = splitInstructionLines(echo.instructions);
  assert.equal(echoLines.length, 5, 'echo instructions are 5 lines');
  assert.ok(echoLines[0].includes('6 شهور حتى 3 سنوات'), 'echo line 1 is the age rule');
  assert.ok(echoLines[4].includes('كلورال هيدرات 10%'), 'echo line 5 is the chloral hydrate note');

  const audiology = getClinicPage('audiology');
  assert.ok(audiology?.instructions);
  const audLines = splitInstructionLines(audiology.instructions);
  assert.equal(audLines.length, 6, 'audiology instructions are 6 lines');
  assert.ok(audLines[0].includes('3 شهور ونصف'), 'audiology line 1 is the age rule');
  assert.ok(audLines[3].includes('غسل الرأس'), 'audiology line 4 is the hair-washing rule');

  // The ABR service text is identical to the clinic text, so it is
  // shown once at clinic level — no per-service copy.
  const abr = audiology.services.find((s) => s.id === 'audiology_abr');
  assert.ok(abr);
  assert.equal(abr.instructions, undefined, 'ABR must not repeat the clinic instructions');
  // The tone test differs (age 5+), so it carries its own text.
  const tone = audiology.services.find((s) => s.id === 'audiology_tone_test');
  assert.ok(tone?.instructions);
  assert.equal(splitInstructionLines(tone.instructions).length, 6);
  assert.ok(tone.instructions.includes('5 سنوات فأكثر'));
  // Walk-in services say so in their own text.
  const ear = audiology.services.find((s) => s.id === 'audiology_ear_pressure');
  assert.ok(ear?.instructions?.includes('بالحضور المباشر فقط'));
  const newborn = audiology.services.find((s) => s.id === 'audiology_newborn_referral');
  assert.ok(newborn?.instructions?.includes('لا يتم الحجز الإلكتروني بها'));

  // Clinics without clinic-level instructions have none.
  for (const slug of ['dentistry', 'neuro', 'gi', 'nutrition']) {
    assert.equal(getClinicPage(slug)?.instructions, undefined, `${slug} has no clinic-level instructions`);
  }
});

test('CLINIC 9: required documents match the live CMS', () => {
  assert.deepEqual(getClinicPage('echo')?.requiredDocuments, []);
  assert.deepEqual(getClinicPage('neuro')?.requiredDocuments, []);
  assert.deepEqual(getClinicPage('dentistry')?.requiredDocuments, [
    'صورة بطاقة الأب أو الأم',
    'الاشعة السابقة ان وجدت',
  ]);
  assert.deepEqual(getClinicPage('gi')?.requiredDocuments, [
    'صورة بطاقة الأب والأم',
    'شهادة ميلاد كمبيوتر',
    'تقارير الطفل',
  ]);
  assert.deepEqual(getClinicPage('audiology')?.requiredDocuments, [
    'إحضار جواب التأمين أو إيصال الدفع',
  ]);
});

test('CLINIC 10: the clinic JSON-LD is a valid MedicalClinic with verified days/hours', () => {
  for (const clinic of CLINIC_PAGES) {
    const jsonLd = buildClinicJsonLd(clinic);
    const parsed = JSON.parse(JSON.stringify(jsonLd));
    assert.equal(parsed['@context'], 'https://schema.org');
    assert.equal(parsed['@type'], 'MedicalClinic');
    assert.equal(parsed.name, clinic.nameAr);
    assert.equal(parsed.alternateName, clinic.nameEn);
    assert.equal(parsed.url, `https://www.bsch-clinic.com/clinics/${clinic.id}`);
    assert.equal(parsed.description, clinic.description);
    assert.deepEqual(parsed.openingHoursSpecification.dayOfWeek, clinic.days);
    assert.equal(parsed.openingHoursSpecification.opens, '08:30');
    assert.equal(parsed.openingHoursSpecification.closes, '14:00');
  }
});

test('CLINIC 10b: the clinic JSON-LD carries the CMS inquiry phone, omitted when unset', () => {
  for (const clinic of CLINIC_PAGES) {
    const withPhone = JSON.parse(
      JSON.stringify(buildClinicJsonLd(clinic, undefined, '01556316528')),
    );
    assert.equal(withPhone.telephone, '+201556316528', `${clinic.id} telephone`);
    for (const empty of [undefined, null, '']) {
      const parsed = JSON.parse(
        JSON.stringify(buildClinicJsonLd(clinic, undefined, empty)),
      );
      assert.ok(!('telephone' in parsed), `${clinic.id} telephone omitted when unset`);
    }
  }
});

const NEW_LAYOUT = read('app/appointments/new/layout.tsx');
const TRACK_LAYOUT = read('app/appointments/track/layout.tsx');

test('CLINIC 11: the appointment layouts are Server Components with their own title + canonical', () => {
  for (const [name, source] of [
    ['new', NEW_LAYOUT],
    ['track', TRACK_LAYOUT],
  ] as const) {
    // A 'use client' directive would be the first line; the word only
    // appears inside comments explaining why the layout must be a
    // Server Component.
    assert.ok(!/^'use client';?$/m.test(source), `${name} layout must be a Server Component`);
    assert.ok(source.includes('resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL)'), `${name} canonical must use resolveSiteUrl()`);
    assert.ok(!source.includes("'https://bsch-clinic.com'"), `${name} layout must not hardcode the apex URL`);
    assert.ok(source.includes('alternates:'), `${name} layout must declare a canonical`);
  }
  assert.ok(
    NEW_LAYOUT.includes('حجز موعد جديد | العيادات الخارجية لمستشفى الأطفال التخصصي بالبحيرة'),
    'booking layout title',
  );
  assert.ok(NEW_LAYOUT.includes('/appointments/new'), 'booking layout canonical path');
  assert.ok(
    TRACK_LAYOUT.includes('متابعة حالة الحجز | العيادات الخارجية لمستشفى الأطفال التخصصي بالبحيرة'),
    'track layout title',
  );
  assert.ok(TRACK_LAYOUT.includes('/appointments/track'), 'track layout canonical path');
});

test('CLINIC 12: the booking and track pages themselves are untouched (parallel fix owns page.tsx)', () => {
  const newPage = read('app/appointments/new/page.tsx');
  const trackPage = read('app/appointments/track/page.tsx');
  assert.ok(newPage.startsWith("'use client';"), 'booking page.tsx still starts with use client');
  assert.ok(trackPage.startsWith("'use client';"), 'track page.tsx still starts with use client');
  assert.ok(!newPage.includes('export const metadata'), 'booking page.tsx must not export metadata');
  assert.ok(!trackPage.includes('export const metadata'), 'track page.tsx must not export metadata');
});

test('CLINIC 13: the sitemap lists all six clinic pages (www)', () => {
  const sitemap = read('app/sitemap.ts');
  assert.ok(sitemap.includes("import { CLINIC_PAGES } from '@/lib/clinicPages'"), 'sitemap must import CLINIC_PAGES');
  assert.ok(sitemap.includes('`${SITE_URL}/clinics/${clinic.id}`'), 'sitemap locs must use SITE_URL + /clinics/[id]');
  assert.ok(!sitemap.includes("'https://bsch-clinic.com'"), 'sitemap must not hardcode the apex URL');
});

test('CLINIC 14: llms.txt links all six clinic pages (www)', () => {
  const llms = read('public/llms.txt');
  for (const clinic of CLINIC_PAGES) {
    assert.ok(
      llms.includes(`https://www.bsch-clinic.com/clinics/${clinic.id}`),
      `llms.txt must link /clinics/${clinic.id}`,
    );
    assert.ok(llms.includes(clinic.nameAr), `llms.txt must name ${clinic.nameAr}`);
  }
  assert.ok(!llms.includes('https://bsch-clinic.com/clinics/'), 'llms.txt must not contain a non-www clinic URL');
});

test('CLINIC 15: the homepage links each clinic card title to its page', () => {
  const showcase = read('components/ClinicsShowcase.tsx');
  assert.ok(
    showcase.includes('href={`/clinics/${clinic.id}`}'),
    'showcase card titles must link to /clinics/[id]',
  );
  // The booking CTA is untouched.
  assert.ok(showcase.includes('href={`/book?clinic=${clinic.id}`}'), 'showcase booking CTA must stay');
});

const CLINIC_PAGE = read('app/clinics/[slug]/page.tsx');

test('CLINIC 16: the clinic page is a static Server Component with metadata + JSON-LD', () => {
  assert.ok(!CLINIC_PAGE.includes("'use client'"), 'clinic page must be a Server Component');
  assert.ok(CLINIC_PAGE.includes('generateStaticParams'), 'clinic page must pre-render the six slugs');
  assert.ok(CLINIC_PAGE.includes('generateMetadata'), 'clinic page must export generateMetadata');
  assert.ok(CLINIC_PAGE.includes('clinicPageCanonical(slug)'), 'clinic metadata must use clinicPageCanonical()');
  assert.ok(CLINIC_PAGE.includes('notFound()'), 'unknown slugs must 404');
  assert.ok(CLINIC_PAGE.includes('application/ld+json'), 'clinic page must render a JSON-LD script');
  assert.ok(CLINIC_PAGE.includes('buildClinicJsonLd(clinic, undefined, settings.contact_phone)'), 'clinic JSON-LD must come from buildClinicJsonLd() with the CMS inquiry phone');
  assert.ok(CLINIC_PAGE.includes('href={`/book?clinic=${clinic.id}`}'), 'clinic page booking CTA must pre-select the clinic');
  assert.ok(CLINIC_PAGE.includes('href="/appointments/track"'), 'clinic page must link to tracking');
});

test('CLINIC 17: no phone number and no address in the new clinic content', () => {
  // Egyptian mobile numbers are 11 digits starting 010/011/012/015.
  const phone = /\b01[0125]\d{8}\b/;
  for (const rel of ['lib/clinicPages.ts', 'app/clinics/[slug]/page.tsx']) {
    const source = read(rel);
    assert.ok(!phone.test(source), `${rel} must not contain a phone number`);
    assert.ok(!source.includes('أبو حمص'), `${rel} must not contain a street address`);
    assert.ok(!source.includes('دمسنا'), `${rel} must not contain a street address`);
  }
  // The new layout files carry no phone/address either.
  assert.ok(!phone.test(NEW_LAYOUT) && !phone.test(TRACK_LAYOUT));
});

test('CLINIC 18: the homepage JSON-LD and the llms.txt Clinics section use the live short names', () => {
  // Ahmed's «حدثهم» 2026-12-09 06:26 EET: the four long names in
  // llms.txt + hospitalSchema.ts now match the live CMS short names.
  const OLD_NAMES = [
    'عيادة الإيكو والموجات الصوتية',
    'عيادة طب أسنان الأطفال',
    'عيادة التغذية ومتابعة النمو',
    'عيادة السمعيات وتخطيط السمع',
  ];
  // 1. The JSON-LD clinic names equal the live short names, per clinic id.
  const byId = new Map(HOSPITAL_CLINICS.map((c) => [c.id, c]));
  assert.equal(HOSPITAL_CLINICS.length, 6);
  for (const clinic of CLINIC_PAGES) {
    const schema = byId.get(clinic.id);
    assert.ok(schema, `hospitalSchema must have ${clinic.id}`);
    assert.equal(schema.nameAr, clinic.nameAr, `${clinic.id} JSON-LD name must be the live short name`);
  }
  // English names (alternateName) unchanged.
  const echoSchema = byId.get('echo');
  assert.ok(echoSchema, 'hospitalSchema must have echo');
  assert.equal(echoSchema.nameEn, 'Echocardiography Unit');
  const dentistrySchema = byId.get('dentistry');
  assert.ok(dentistrySchema, 'hospitalSchema must have dentistry');
  assert.equal(dentistrySchema.nameEn, 'Pediatric Dentistry');
  const nutritionSchema = byId.get('nutrition');
  assert.ok(nutritionSchema, 'hospitalSchema must have nutrition');
  assert.equal(nutritionSchema.nameEn, 'Clinical Nutrition');
  const audiologySchema = byId.get('audiology');
  assert.ok(audiologySchema, 'hospitalSchema must have audiology');
  assert.equal(audiologySchema.nameEn, 'Audiology Clinic');
  // The built JSON-LD departments carry the short names too.
  const jsonLd = buildHospitalJsonLd();
  for (const clinic of CLINIC_PAGES) {
    assert.ok(
      jsonLd.department.some((d) => d.name === clinic.nameAr),
      `JSON-LD must have a department named ${clinic.nameAr}`,
    );
  }
  // 2. The llms.txt Clinics section lists the short names, not the long ones.
  const llms = read('public/llms.txt');
  const clinicsSection = llms.slice(
    llms.indexOf('## Clinics (العيادات)'),
    llms.indexOf('## Booking rules'),
  );
  assert.ok(clinicsSection.length > 0, 'llms.txt must have a Clinics section');
  for (const clinic of CLINIC_PAGES) {
    assert.ok(clinicsSection.includes(clinic.nameAr), `Clinics section must list ${clinic.nameAr}`);
  }
  for (const old of OLD_NAMES) {
    assert.ok(!llms.includes(old), `llms.txt must no longer contain ${old}`);
    assert.ok(!clinicsSection.includes(old), `Clinics section must not contain ${old}`);
  }
});

test('CLINIC 19: the repo fallback data uses the live short names', () => {
  // Ahmed's «حدثها» 2026-12-09 06:43 EET: the four long names that
  // survived only in the fallback data now match the live CMS short
  // names too. Fallbacks render only when the CMS is unreachable, so
  // this is checked by source inspection — the service pulls in the
  // Supabase clients and the showcase is a React component.
  const OLD_NAMES = [
    'عيادة الإيكو والموجات الصوتية',
    'عيادة طب أسنان الأطفال',
    'عيادة التغذية ومتابعة النمو',
    'عيادة السمعيات وتخطيط السمع',
  ];
  // 1. services/cmsService.ts DEFAULT_CLINICS_PRESENTATION rows.
  const service = read('services/cmsService.ts');
  const fallbackSection = service.slice(service.indexOf('DEFAULT_CLINICS_PRESENTATION'));
  assert.ok(fallbackSection.length > 0, 'cmsService must have DEFAULT_CLINICS_PRESENTATION');
  for (const clinic of CLINIC_PAGES) {
    assert.ok(
      fallbackSection.includes(`id: '${clinic.id}', name: '${clinic.nameAr}'`),
      `cmsService fallback must name ${clinic.id} ${clinic.nameAr}`,
    );
  }
  for (const old of OLD_NAMES) {
    assert.ok(!service.includes(old), `cmsService must no longer contain ${old}`);
  }
  // 2. components/ClinicsShowcase.tsx defaultClinics fallback.
  const showcase = read('components/ClinicsShowcase.tsx');
  for (const clinic of CLINIC_PAGES) {
    assert.ok(
      showcase.includes(`id: '${clinic.id}',\n      name: '${clinic.nameAr}'`),
      `showcase fallback must name ${clinic.id} ${clinic.nameAr}`,
    );
  }
  for (const old of OLD_NAMES) {
    assert.ok(!showcase.includes(old), `showcase must no longer contain ${old}`);
  }
  // PR #45's card links and booking CTA are untouched by the rename.
  assert.ok(
    showcase.includes('href={`/clinics/${clinic.id}`}'),
    'showcase card titles must still link to /clinics/[id]',
  );
  assert.ok(showcase.includes('href={`/book?clinic=${clinic.id}`}'), 'showcase booking CTA must stay');
});

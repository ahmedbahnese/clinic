import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CANONICAL_SITE_URL, resolveSiteUrl } from './siteUrl.ts';
import { buildHospitalJsonLd, HOSPITAL_CLINICS } from './hospitalSchema.ts';

// SEO + AI-discoverability fixes, 2026-12-04 (Ahmed approved
// «نفّذ كل الإصلاحات» 22:01 EET).
//
// Background (Search Console, same day): the site IS indexed — homepage
// + /appointments/new, 88 clicks / 608 impressions in 28 days, all
// branded queries — but it does not rank for generic searches. GSC
// showed Google selected https://www.bsch-clinic.com as canonical while
// the site declared the apex https://bsch-clinic.com (CMS canonical_url
// + NEXT_PUBLIC_SITE_URL default + sitemap/robots), and the apex
// redirects to www. No sitemap had been submitted, there was no
// llms.txt and no structured data on the homepage.
//
// The fixes pinned here:
//  1. One canonical URL — www — everywhere (canonical, sitemap locs,
//     robots.txt Sitemap line, Open Graph URLs via metadataBase).
//  2. public/llms.txt — LLM-readable summary, verified facts only.
//  3. JSON-LD Hospital schema on the homepage, same verified facts.
//
// Nothing here invents an address or a phone number: the hospital
// publishes neither on this website.

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('SEO 1: the canonical site URL is the www form Google selected', () => {
  assert.equal(CANONICAL_SITE_URL, 'https://www.bsch-clinic.com');
});

test('SEO 2: resolveSiteUrl() rewrites any bsch-clinic.com apex to www', () => {
  assert.equal(resolveSiteUrl('https://bsch-clinic.com'), 'https://www.bsch-clinic.com');
  assert.equal(resolveSiteUrl('https://bsch-clinic.com/'), 'https://www.bsch-clinic.com');
  assert.equal(resolveSiteUrl('http://bsch-clinic.com'), 'https://www.bsch-clinic.com');
  assert.equal(resolveSiteUrl('http://www.bsch-clinic.com'), 'https://www.bsch-clinic.com');
  assert.equal(resolveSiteUrl('https://www.bsch-clinic.com'), 'https://www.bsch-clinic.com');
  assert.equal(resolveSiteUrl('https://www.bsch-clinic.com/'), 'https://www.bsch-clinic.com');
});

test('SEO 3: resolveSiteUrl() falls back to www on empty/invalid input', () => {
  assert.equal(resolveSiteUrl(undefined), 'https://www.bsch-clinic.com');
  assert.equal(resolveSiteUrl(null), 'https://www.bsch-clinic.com');
  assert.equal(resolveSiteUrl(''), 'https://www.bsch-clinic.com');
  assert.equal(resolveSiteUrl('   '), 'https://www.bsch-clinic.com');
  assert.equal(resolveSiteUrl('not a url'), 'https://www.bsch-clinic.com');
});

test('SEO 4: resolveSiteUrl() passes other hosts through unchanged', () => {
  // Preview deployments and the legacy hospital URL must not be
  // rewritten to www — only the bsch-clinic.com apex is normalised.
  assert.equal(resolveSiteUrl('https://clinic-six-wheat.vercel.app'), 'https://clinic-six-wheat.vercel.app');
  assert.equal(resolveSiteUrl('https://albahira.elyoser.cloud'), 'https://albahira.elyoser.cloud');
  assert.equal(resolveSiteUrl('https://albahira.elyoser.cloud/'), 'https://albahira.elyoser.cloud');
});

test('SEO 5: layout, robots and sitemap all resolve the site URL through resolveSiteUrl()', () => {
  const layout = read('app/layout.tsx');
  assert.ok(layout.includes('resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL)'), 'metadataBase must use resolveSiteUrl()');
  assert.ok(!layout.includes("'https://bsch-clinic.com'"), 'layout must not hardcode the apex URL');

  const robots = read('app/robots.ts');
  assert.ok(robots.includes('resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL)'), 'robots must use resolveSiteUrl()');
  assert.ok(robots.includes('`${SITE_URL}/sitemap.xml`'), 'robots Sitemap line must use SITE_URL');
  assert.ok(!robots.includes("'https://bsch-clinic.com'"), 'robots must not hardcode the apex URL');

  const sitemap = read('app/sitemap.ts');
  assert.ok(sitemap.includes('resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL)'), 'sitemap must use resolveSiteUrl()');
  assert.ok(sitemap.includes('`${SITE_URL}/`'), 'sitemap locs must use SITE_URL');
  assert.ok(!sitemap.includes("'https://bsch-clinic.com'"), 'sitemap must not hardcode the apex URL');
});

test('SEO 6: the homepage canonical is the CMS value normalised to www', () => {
  const page = read('app/page.tsx');
  assert.ok(page.includes('canonical: resolveSiteUrl(settings.canonical_url)'), 'homepage canonical must go through resolveSiteUrl()');
  assert.ok(!page.includes("canonical: settings.canonical_url,"), 'raw CMS canonical_url must not be used as-is');
});

test('SEO 7: the homepage renders the Hospital JSON-LD script', () => {
  const page = read('app/page.tsx');
  assert.ok(page.includes('application/ld+json'), 'homepage must render a JSON-LD script');
  assert.ok(page.includes('buildHospitalJsonLd(settings.contact_phone)'), 'homepage JSON-LD must come from buildHospitalJsonLd() with the CMS inquiry phone');
});

const LLMS = read('public/llms.txt');

test('SEO 8: llms.txt names the hospital and links the three www pages', () => {
  assert.ok(LLMS.includes('مستشفى الأطفال التخصصي بالبحيرة'), 'llms.txt must name the hospital in Arabic');
  assert.ok(LLMS.includes("Beheira Specialized Children's Hospital"), 'llms.txt must name the hospital in English');
  assert.ok(LLMS.includes('https://www.bsch-clinic.com/'), 'llms.txt must link the homepage (www)');
  assert.ok(LLMS.includes('https://www.bsch-clinic.com/appointments/new'), 'llms.txt must link the booking page (www)');
  assert.ok(LLMS.includes('https://www.bsch-clinic.com/appointments/track'), 'llms.txt must link the track page (www)');
  // No non-www bsch-clinic.com URL anywhere in the file.
  assert.ok(!LLMS.includes('https://bsch-clinic.com/'), 'llms.txt must not contain a non-www bsch-clinic.com URL');
  assert.ok(!LLMS.includes('http://bsch-clinic.com'), 'llms.txt must not contain an http bsch-clinic.com URL');
});

test('SEO 9: llms.txt lists all six clinics with their verified schedules', () => {
  const expected = [
    'عيادة الإيكو',
    'عيادة الأسنان',
    'عيادة النفسية والعصبية',
    'عيادة الجهاز الهضمي',
    'عيادة التغذية',
    'عيادة السمعيات',
  ];
  for (const name of expected) assert.ok(LLMS.includes(name), `llms.txt must list ${name}`);
  assert.ok(LLMS.includes('14 December 2026'), 'llms.txt must state the booking start date');
  assert.ok(LLMS.includes('22 February 2027'), 'llms.txt must state the audiology first bookable date');
  assert.ok(LLMS.includes('08:30'), 'llms.txt must state the working hours');
});

test('SEO 10: llms.txt publishes only the verified inquiry phone and no address', () => {
  // Ahmed 2026-12-18: the inquiry number is published (footer +
  // structured data + llms.txt). It is the ONLY phone number allowed
  // here — any other Egyptian mobile would be invented.
  const numbers = LLMS.match(/\b01[0125]\d{8}\b/g) ?? [];
  assert.deepEqual(numbers, ['01556316528'], 'llms.txt must contain only the inquiry number');
  assert.ok(LLMS.includes('+20 1556316528'), 'llms.txt must give the international form');
  assert.ok(LLMS.includes('WhatsApp'), 'llms.txt must mention WhatsApp availability');
  assert.ok(!LLMS.includes('No phone number is published'), 'llms.txt must not claim no phone is published');
});

test('SEO 11: the Hospital JSON-LD is a valid Hospital with the www URL', () => {
  const jsonLd = buildHospitalJsonLd();
  // Must serialise as JSON (what the page actually embeds).
  const parsed = JSON.parse(JSON.stringify(jsonLd));
  assert.equal(parsed['@context'], 'https://schema.org');
  assert.equal(parsed['@type'], 'Hospital');
  assert.equal(parsed.name, 'مستشفى الأطفال التخصصي بالبحيرة');
  assert.equal(parsed.alternateName, "Beheira Specialized Children's Hospital");
  assert.equal(parsed.url, 'https://www.bsch-clinic.com');
  assert.ok(typeof parsed.description === 'string' && parsed.description.length > 0);
});

test('SEO 11b: the Hospital JSON-LD carries the CMS inquiry phone, omitted when unset', () => {
  const withPhone = JSON.parse(JSON.stringify(buildHospitalJsonLd('01556316528')));
  assert.equal(withPhone.telephone, '+201556316528');
  assert.equal(withPhone.contactPoint['@type'], 'ContactPoint');
  assert.equal(withPhone.contactPoint.telephone, '+201556316528');
  assert.equal(withPhone.contactPoint.contactType, 'customer service');
  assert.equal(withPhone.contactPoint.areaServed, 'EG');
  assert.deepEqual(withPhone.contactPoint.availableLanguage, ['Arabic']);
  for (const empty of [undefined, null, '', '  ', 'XXXX', '01031234567']) {
    const parsed = JSON.parse(JSON.stringify(buildHospitalJsonLd(empty)));
    assert.ok(!('telephone' in parsed), `telephone must be omitted for ${JSON.stringify(empty)}`);
    assert.ok(!('contactPoint' in parsed), `contactPoint must be omitted for ${JSON.stringify(empty)}`);
  }
});

test('SEO 12: the JSON-LD lists all six clinics as departments with verified days/hours', () => {
  const jsonLd = buildHospitalJsonLd();
  assert.equal(jsonLd.department.length, 6);
  const byId = new Map(jsonLd.department.map((d, i) => [HOSPITAL_CLINICS[i].id, d]));

  const expectDays = (id: string, days: string[]) => {
    const dept = byId.get(id);
    assert.ok(dept, `department ${id} must exist`);
    assert.deepEqual(dept.openingHoursSpecification.dayOfWeek, days);
    assert.equal(dept.openingHoursSpecification.opens, '08:30');
    assert.equal(dept.openingHoursSpecification.closes, '14:00');
    assert.equal(dept['@type'], 'MedicalClinic');
  };
  const sixDays = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
  expectDays('echo', sixDays);
  expectDays('dentistry', sixDays);
  expectDays('neuro', ['Saturday']);
  expectDays('gi', ['Tuesday', 'Saturday']);
  expectDays('nutrition', ['Sunday', 'Wednesday', 'Thursday']);
  expectDays('audiology', sixDays);

  const audiology = byId.get('audiology');
  assert.ok(audiology, 'audiology department must exist');
  assert.ok(audiology.description.includes('22/02/2027'), 'audiology must note its first bookable date');
});

test('SEO 13: llms.txt and the JSON-LD agree on the clinic names', () => {
  const jsonLd = buildHospitalJsonLd();
  assert.equal(HOSPITAL_CLINICS.length, 6);
  for (const clinic of HOSPITAL_CLINICS) {
    assert.ok(LLMS.includes(clinic.nameAr), `llms.txt must list ${clinic.nameAr}`);
    const dept = jsonLd.department.find((d) => d.name === clinic.nameAr);
    assert.ok(dept, `JSON-LD must have a department for ${clinic.nameAr}`);
    assert.equal(dept.alternateName, clinic.nameEn);
  }
});

test('SEO 14: the CMS fallback canonical (used when the database is unreachable) is www', () => {
  // DEFAULT_WEBSITE_SETTINGS is what the homepage renders when the CMS
  // cannot be reached. It used to declare the legacy
  // https://albahira.elyoser.cloud — the live CMS value is the apex
  // (normalised to www by resolveSiteUrl at read time), so the fallback
  // must be www too, never the legacy domain.
  const cms = read('services/cmsService.ts');
  assert.ok(
    cms.includes("canonical_url: 'https://www.bsch-clinic.com',"),
    'DEFAULT_WEBSITE_SETTINGS.canonical_url must be the www canonical',
  );
});

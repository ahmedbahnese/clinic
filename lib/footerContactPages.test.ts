import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Footer contact on booking/track — Ahmed 2026-12-19: «ف صفحة الحجز
// وصفحة متابعة الحجز رقم المستشفي والبريد مش ظاهر زي الصفحة الرئيسية».
// The client pages rendered <SiteFooter /> with no settings, so the CMS
// inquiry phone/email never showed. The footer now renders from each
// route's server layout with the same CMS settings as the homepage.

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const bookingLayout = read('app/appointments/new/layout.tsx');
const trackLayout = read('app/appointments/track/layout.tsx');
const bookingPage = read('app/appointments/new/page.tsx');
const trackPage = read('app/appointments/track/page.tsx');

test('booking layout passes CMS settings to SiteFooter', () => {
  assert.match(bookingLayout, /cmsService\.getPublishedContent\(\)/);
  assert.match(bookingLayout, /<SiteFooter settings=\{settings\} \/>/);
  assert.match(bookingLayout, /export const revalidate = 60/);
});

test('track layout passes CMS settings to SiteFooter, keeping no-print', () => {
  assert.match(trackLayout, /cmsService\.getPublishedContent\(\)/);
  assert.match(
    trackLayout,
    /<div className="no-print">\s*<SiteFooter settings=\{settings\} \/>/
  );
  assert.match(trackLayout, /export const revalidate = 60/);
});

test('client pages no longer render a settings-less footer', () => {
  assert.doesNotMatch(bookingPage, /<SiteFooter/);
  assert.doesNotMatch(trackPage, /<SiteFooter/);
  assert.doesNotMatch(bookingPage, /from '@\/components\/SiteFooter'/);
  assert.doesNotMatch(trackPage, /from '@\/components\/SiteFooter'/);
});

test('layout wrappers own the min-h-screen column, pages flex-1', () => {
  assert.match(
    bookingLayout,
    /className="flex flex-col min-h-screen bg-slate-50"/
  );
  assert.match(bookingPage, /className="flex flex-col flex-1 bg-slate-50/);
  assert.match(
    trackLayout,
    /className="flex flex-col min-h-screen bg-\[#F8FAFC\]"/
  );
  assert.match(trackPage, /className="flex-1 flex flex-col bg-\[#F8FAFC\]"/);
});

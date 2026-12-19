import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Cancellation-request actions — Ahmed 2026-12-19: «ف طلبات الالغاء مع كل
// حجز اضافة واتساب لفتح واتساب الحجز بكل رقم - ورفض الطلب وتحويل لعيادة
// اخري», clarified: «زر رفض الطلب هيرفض الطلب ويظل على نفس الحجز، وزر
// رفض الطلب وتحويل عيادة أخرى هيرفض الطلب ويفتح تختار التحويل».

const dashboard = readFileSync(
  new URL('../app/staff/(protected)/dashboard/page.tsx', import.meta.url),
  'utf8'
);
const whatsAppIcon = readFileSync(
  new URL('../components/WhatsAppIcon.tsx', import.meta.url),
  'utf8'
);

test('WhatsApp button beside the patient phone in both cancellation views', () => {
  const waButtons = dashboard.match(/aria-label="فتح واتساب"/g) || [];
  assert.equal(waButtons.length, 2, 'mobile card + desktop table');
  assert.match(dashboard, /contactPhoneWhatsAppLink\(req\.phoneNumber\)/);
  assert.match(dashboard, /contactPhoneTelLink\(req\.phoneNumber\)/);
});

test('full WhatsApp glyph, not the handset-only path', () => {
  assert.match(whatsAppIcon, /11\.815/, 'speech-bubble outline subpath');
  assert.match(dashboard, /<WhatsAppIcon/);
});

test('reject-and-transfer button exists in both views with Ahmed label', () => {
  const labels = dashboard.match(/رفض الطلب وتحويل لعيادة أخرى/g) || [];
  assert.ok(labels.length >= 2, 'mobile + desktop buttons');
  const handlers = dashboard.match(/handleRejectAndTransfer\(req\)/g) || [];
  assert.equal(handlers.length, 2);
});

test('flow order: reject first, then open the transfer dialog', () => {
  const start = dashboard.indexOf('async function handleRejectAndTransfer');
  assert.ok(start > 0);
  const handler = dashboard.slice(start, dashboard.indexOf('// Status Change Handler', start));
  const reviewAt = handler.indexOf("/review`");
  const dialogAt = handler.indexOf('setTransferApt(apt)');
  assert.ok(reviewAt > 0 && dialogAt > reviewAt, 'review POST precedes dialog open');
  assert.match(handler, /decision: 'REJECTED'/);
  assert.match(handler, /رفض الإلغاء وتحويل الحجز إلى عيادة أخرى/);
  // Failed reject must not open the dialog.
  assert.match(handler, /لم يتم فتح التحويل/);
});

test('plain reject stays available and untouched', () => {
  assert.match(dashboard, /setReviewDecision\('REJECTED'\)/);
  assert.match(dashboard, /رفض الطلب/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Cancellation-request actions — Ahmed 2026-12-19: «ف طلبات الالغاء مع كل
// حجز اضافة واتساب لفتح واتساب الحجز بكل رقم - ورفض الطلب وتحويل لعيادة
// اخري», clarified: «زر رفض الطلب هيرفض الطلب ويظل على نفس الحجز»، and
// the order corrected: «رفض الطلب لا يتم الا بعد التحويل لعيادة اخري» —
// the request is rejected ONLY after the transfer succeeds.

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

test('flow order: open transfer first, reject only after it succeeds', () => {
  const start = dashboard.indexOf('async function handleRejectAndTransfer');
  assert.ok(start > 0);
  const handler = dashboard.slice(start, dashboard.indexOf('// Status Change Handler', start));
  // Clicking the button must NOT reject: no review POST in the opener.
  assert.ok(!handler.includes('/review'), 'opener never calls the review endpoint');
  assert.match(handler, /setTransferCancellationRequestId\(req\.id\)/);
  assert.match(handler, /setTransferApt\(apt\)/);
  assert.match(handler, /سيتم رفض طلب الإلغاء بعد إتمام التحويل/);

  const confirmStart = dashboard.indexOf('async function handleConfirmTransfer');
  assert.ok(confirmStart > 0);
  const confirm = dashboard.slice(confirmStart, dashboard.indexOf('// Walk-In Booking Handler', confirmStart));
  const transferAt = confirm.indexOf('/transfer`');
  const reviewAt = confirm.indexOf('/review`');
  assert.ok(transferAt > 0 && reviewAt > transferAt, 'reject POST follows the transfer POST');
  assert.match(confirm, /decision: 'REJECTED'/);
  assert.match(confirm, /رفض الإلغاء وتحويل الحجز إلى عيادة أخرى/);
  assert.match(confirm, /تم تحويل الحجز بنجاح ورفض طلب الإلغاء/);
  // Transfer succeeded but reject failed: warn, never undo.
  assert.match(confirm, /تعذر رفض طلب الإلغاء تلقائيًا — ارفضه يدويًا/);
});

test('only cancellation-originated transfers reject; close leaves request pending', () => {
  // Queue-initiated opens clear the originating request id.
  const clears = dashboard.match(/setTransferCancellationRequestId\(null\)/g) || [];
  assert.ok(clears.length >= 4, 'queue opens (2) + dialog closes (2) + success');
  // Dialog close buttons clear both states without rejecting.
  const closes = dashboard.match(/setTransferApt\(null\); setTransferCancellationRequestId\(null\)/g) || [];
  assert.equal(closes.length, 2);
});

test('plain reject stays available and untouched', () => {
  assert.match(dashboard, /setReviewDecision\('REJECTED'\)/);
  assert.match(dashboard, /رفض الطلب/);
});

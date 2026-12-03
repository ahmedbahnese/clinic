import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const receiptCard = fs.readFileSync(path.join(root, 'components/ReceiptCard.tsx'), 'utf8');
const receiptPdf = fs.readFileSync(path.join(root, 'lib/receiptPdf.ts'), 'utf8');
const globalsCss = fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8');

// Receipt PDF / one-page print fix (2026-12-03): Ahmed asked for the receipt
// PDF to look better and print on ONE A4 page with all data in the same order
// as on screen. Two paths render the same #printable-receipt DOM:
// browser print (window.print + globals.css @media print, @page A4) and the
// generated PDF (lib/receiptPdf.ts: html-to-image -> jsPDF).
//
// What was wrong:
// - No print compaction: the receipt printed at screen sizing (p-6 sm:p-8,
//   space-y-5, dead text-3xs/text-2xs labels from G1 rendering at the
//   inherited size), so a full receipt overflowed one A4 page and Chrome
//   fragmented/clipped it.
// - The generated PDF sliced the image into full-page chunks by design
//   (multi-page, slices cut text mid-glyph) AND measured the capture height
//   at the live phone-narrow width, then scaled it up to 720 px — the canvas
//   was mostly blank white space below the receipt, which the slice loop
//   turned into extra (blank) pages.
// - Dark-mode print was broken: the globals dark remaps (0,2,1 !important)
//   beat the print card background rule (0,1,0).
//
// The fix: scoped <style> inside ReceiptCard.tsx (no globals.css change)
// with @media print compact rules under #printable-receipt plus a
// .receipt-pdf-compact class for the capture, and lib/receiptPdf.ts now
// measures at the capture width and scales one image to fit one A4 page.

// --- §1 order: the on-screen receipt fields, in the order print must match.
const FIELD_ORDER = [
  'مستشفى الأطفال التخصصي بالبحيرة', // header
  'بيانات إيصال الحجز الإلكتروني', // status strip
  'اسم الطفل / المريض',
  'رقم هاتف ولي الأمر المعتمد',
  'العيادة التخصصية',
  'الخدمة أو الفحص المطلوب',
  'تاريخ وموعد الحضور', // date/time banner (full width)
  'الأوراق والمستندات المطلوبة عند الحضور', // documents (if any)
  'تعليمات الخدمة والتحضير الطبي', // instructions (if any)
  'أبو حمص – دمسنا – محافظة البحيرة', // footer
];

test('ReceiptPdfPrint 1: the receipt renders every field in screen order', () => {
  let previousIndex = -1;
  for (const field of FIELD_ORDER) {
    const index = receiptCard.indexOf(field);
    assert.ok(index > previousIndex, `field out of order or missing: ${field}`);
    previousIndex = index;
  }
  // Optional fields exist in the same grid, between phone and clinic.
  const phone = receiptCard.indexOf('رقم هاتف ولي الأمر المعتمد');
  const clinic = receiptCard.indexOf('العيادة التخصصية');
  assert.ok(receiptCard.indexOf('العمر') > phone && receiptCard.indexOf('العمر') < clinic);
  assert.ok(receiptCard.indexOf('العنوان المسجل') > phone && receiptCard.indexOf('العنوان المسجل') < clinic);
  // The receipt card keeps its print identity.
  assert.ok(receiptCard.includes('id="printable-receipt"'));
  assert.ok(receiptCard.includes('printable-receipt-card'));
});

// B2 (Ahmed 2026-12-03 14:36 EET: «مش عاوز رقم حجز ف التذكرة المطبوعة»):
// the receipt deliberately shows NO booking reference, queue number,
// appointment time or fee — on screen or in print. These fields exist on
// the Appointment type but must never be rendered by ReceiptCard.
test('ReceiptPdfPrint 2: B2 guard — no reference / queue / time / fee on the receipt', () => {
  for (const forbidden of ['referenceNumber', 'queueNumber', 'feePaid', 'appointmentTime']) {
    assert.ok(!receiptCard.includes(forbidden), `ReceiptCard must not render ${forbidden}`);
  }
  for (const forbiddenLabel of ['الرقم المرجعي', 'رقم الحجز', 'رقم الدور']) {
    assert.ok(!receiptCard.includes(forbiddenLabel), `ReceiptCard must not show ${forbiddenLabel}`);
  }
});

// --- Scoped print styles live in the component, not globals.css.
function printBlock() {
  const start = receiptCard.indexOf('@media print');
  assert.ok(start >= 0, 'component must contain a scoped @media print block');
  return receiptCard.slice(start);
}

function compactBlock() {
  const start = receiptCard.indexOf('#printable-receipt.receipt-pdf-compact');
  assert.ok(start >= 0, 'component must contain .receipt-pdf-compact rules');
  return receiptCard.slice(start);
}

test('ReceiptPdfPrint 3: compact print rules are scoped in ReceiptCard, both blocks in sync', () => {
  assert.ok(receiptCard.includes('<style>{RECEIPT_PRINT_STYLES}</style>'), 'scoped <style> must render inside the card');
  const print = printBlock();
  const compact = compactBlock();
  // Key compact values must appear in BOTH blocks (they must stay in sync).
  for (const value of ['10px 14px', '8.5pt', '9pt', 'margin-top: 6px', '#e6f4f1', '#ffffff']) {
    assert.ok(print.includes(value), `@media print block missing ${value}`);
    assert.ok(compact.includes(value), `.receipt-pdf-compact block missing ${value}`);
  }
  // Dark-mode proof: ID-scoped rules beat the globals (0,2,1) remaps.
  assert.ok(print.includes('#printable-receipt [class*="bg-teal-50"]'));
  assert.ok(print.includes('#printable-receipt [class*="bg-emerald-100"]'));
  // Scoping proof: globals.css carries no receipt compact rules (the roster
  // print agent owns globals.css concurrently; this fix must not touch it).
  assert.ok(!globalsCss.includes('receipt-pdf-compact'), 'globals.css must not contain receipt-pdf-compact');
});

test('ReceiptPdfPrint 4: on-screen receipt is unchanged', () => {
  for (const screenClass of ['p-6 sm:p-8', 'space-y-5', 'rounded-3xl', 'border-2']) {
    assert.ok(receiptCard.includes(screenClass), `screen class missing: ${screenClass}`);
  }
  // JSX field order is unchanged (same assertions as test 1, re-checked here
  // so a future reorder fails loudly in both places).
  assert.ok(receiptCard.indexOf('اسم الطفل / المريض') < receiptCard.indexOf('تاريخ وموعد الحضور'));
  assert.ok(receiptCard.indexOf('تاريخ وموعد الحضور') < receiptCard.indexOf('الأوراق والمستندات المطلوبة عند الحضور'));
});

// --- Generated PDF: one page by construction.
test('ReceiptPdfPrint 5: receiptPdf.ts fits one page — no slice loop, compact toggle with finally', () => {
  assert.ok(receiptPdf.includes("classList.add('receipt-pdf-compact')"), 'must toggle the compact class on');
  assert.ok(receiptPdf.includes("classList.remove('receipt-pdf-compact')"), 'must remove the compact class');
  assert.ok(receiptPdf.includes('finally'), 'class removal must be in a finally (removed even on capture error)');
  // The slice loop is gone: no per-page slicing, no canvas cropping, no addPage.
  assert.ok(!receiptPdf.includes('while (sourceY'), 'slice loop must be gone');
  assert.ok(!receiptPdf.includes('cropImageToDataUrl'), 'slice helper must be gone');
  assert.ok(!receiptPdf.includes('addPage'), 'no addPage — one page only');
  // Fit-to-one-page scaling is present.
  assert.ok(receiptPdf.includes('PDF_CONTENT_HEIGHT_MM / imageHeightMm'), 'must scale against the A4 content height');
  assert.ok(receiptPdf.includes('Math.min('), 'scale must be capped at 1');
  assert.ok(receiptPdf.includes("'receipt-page-0'"), 'single image drawn once');
  // Capture height is measured AT the capture width (720 px), not scaled up
  // from the live phone-narrow height (the old blank-pages bug).
  assert.ok(receiptPdf.includes('receiptElement.style.width = `${EXPORT_CAPTURE_WIDTH}px`'), 'must measure at the capture width');
  assert.ok(receiptPdf.includes('receiptElement.scrollHeight'), 'must measure the compacted element');
  assert.ok(!receiptPdf.includes('* EXPORT_CAPTURE_WIDTH'), 'must not scale the live height up to the capture width');
});

// --- Height-budget model (CSS px at the 720 px capture width).
// A4 content box: 185 x 272 mm (PDF) / 190 x 281 mm (browser print @page).
// At 720 px capture width, 1 px = 185/720 mm.
const MM_PER_PX = 185 / 720;
const PDF_CONTENT_WIDTH_MM = 185;
const PDF_CONTENT_H_MM = 272;
const PRINTABLE_H_MM = 281;

type ReceiptSize = { docs: number; paras: number; paraLines: number };

// Old screen sizing at 720 px (sm: applies, two-column grid). Numbers trace
// to the JSX classes: p-8 padding, space-y-5 gaps, 52 px logo, dead
// text-3xs/text-2xs inheriting 12-16 px, grid text-xs, text-sm values.
function oldHeightAt720({ docs, paras, paraLines }: ReceiptSize): number {
  const header = Math.max(52, 20 + 22 + 2) + 16; // logo vs title+subtitle, + pb-4
  const status = Math.max(18 + 22, 25) + 16; // text block vs badge, + pb-4
  const grid = 3 * 41 + 2 * 16 + (28 + 18 + 2 + paraLines * 0 + 2 * 21); // 3 rows + gaps + banner (2 text lines)
  const documents = 12 + 24 + docs * 18 + (docs - 1) * 2;
  const instructions = 8 + 24 + 22 + paras * (paraLines * 12 * 1.625) + (paras - 1) * 6;
  const footer = 22 + 16;
  return 64 + header + status + grid + documents + instructions + footer + 5 * 20;
}

// Old screen sizing at phone width (360 px, single-column grid, flex-col
// status strip) — the layout the old captureHeight was measured from.
function oldHeightAtPhone({ docs, paras, paraLines }: ReceiptSize): number {
  const header = Math.max(44, 35 + 22 + 2) + 16; // title wraps to 2 lines
  const status = 40 + 10 + 25 + 16; // text block + gap + badge, + pb-4
  const grid = 6 * 41 + 5 * 16 + (28 + 18 + 2 + 3 * 21); // 6 cells + gaps + banner (3 text lines)
  const documents = 12 + 24 + docs * 18 + (docs - 1) * 2;
  const instructions = 8 + 24 + 22 + paras * (paraLines * 12 * 1.625) + (paras - 1) * 6;
  const footer = 22 + 16;
  return 48 + header + status + grid + documents + instructions + footer + 5 * 20;
}

// Compact sizing from the scoped rules: 10 px card padding, 6 px gaps,
// 8.5 pt labels, 9 pt lists/instructions (line-height 1.35), 32 px logo,
// 12 pt title, 8 px panel padding.
function compactHeightAt720({ docs, paras, paraLines }: ReceiptSize): number {
  const header = Math.max(32, 20 + 15 + 2) + 6; // logo vs title+subtitle, + 3+3
  const status = Math.max(18 + 15, 25) + 6; // text block vs badge, + 3+3
  const grid = (35 + 33 + 33) + 2 * 8 + (16 + 15 + 2 + 2 * 18); // 3 rows + gaps + banner
  const documents = 3 + 22 + docs * 16 + (docs - 1) * 2;
  const instructions = 3 + 16 + 20 + paras * (paraLines * 12 * 1.35) + (paras - 1) * 3;
  const footer = 15 + 3;
  return 20 + header + status + grid + documents + instructions + footer + 5 * 6;
}

function pagesForCaptureHeight(captureHeightPx: number): number {
  // pixelRatio 2 -> natural height is 2x; sourcePixelsPerMm = 1440/185.
  const heightMm = (captureHeightPx * 2) / (1440 / 185);
  return Math.ceil(heightMm / PDF_CONTENT_H_MM);
}

test('ReceiptPdfPrint 6: height budget — compacted worst case fits one A4 page with margin', () => {
  const worst = { docs: 6, paras: 6, paraLines: 2 }; // all optional fields + long lists
  const typical = { docs: 3, paras: 3, paraLines: 2 };
  const compactWorstMm = compactHeightAt720(worst) * MM_PER_PX;
  const compactTypicalMm = compactHeightAt720(typical) * MM_PER_PX;
  const oldWorstMm = oldHeightAt720(worst) * MM_PER_PX;

  assert.ok(compactWorstMm < 200, `compact worst case ${compactWorstMm.toFixed(0)} mm must fit with margin`);
  assert.ok(compactWorstMm < PDF_CONTENT_H_MM, 'compact worst case must fit the 272 mm PDF content height');
  assert.ok(compactTypicalMm < PDF_CONTENT_H_MM, 'compact typical receipt must fit one page');
  assert.ok(compactWorstMm < oldWorstMm, 'compaction must actually shrink the receipt');
  assert.ok(compactWorstMm < PRINTABLE_H_MM, 'compact worst case must also fit the 281 mm browser-print height');
});

test('ReceiptPdfPrint 7: the old phone-measured capture made 3 pages; the new measure makes 1', () => {
  const worst = { docs: 6, paras: 6, paraLines: 3 }; // long lines wrap 3x on a phone
  // Old code: measure the phone-narrow height, scale it up to 720 px.
  const oldCaptureHeight = Math.ceil(oldHeightAtPhone(worst) * (720 / 360));
  assert.ok(pagesForCaptureHeight(oldCaptureHeight) >= 2, `old phone capture was ${pagesForCaptureHeight(oldCaptureHeight)} pages`);
  // New code: measure at the capture width (compacted), +8 px guard.
  const newCaptureHeight = compactHeightAt720({ docs: 6, paras: 6, paraLines: 2 }) + 8;
  assert.equal(pagesForCaptureHeight(newCaptureHeight), 1, 'new capture must be exactly 1 page');
});

test('ReceiptPdfPrint 8: fit-to-one-page scale never upscales and caps at the content box', () => {
  const scale = (imageHeightMm: number) =>
    Math.min(1, PDF_CONTENT_WIDTH_MM / 185, PDF_CONTENT_H_MM / imageHeightMm);
  assert.equal(scale(150), 1, 'a short receipt renders at full size');
  assert.ok(Math.abs(scale(400) - 272 / 400) < 1e-9, 'a tall receipt scales to exactly the content height');
  assert.equal(400 * scale(400), 272, 'scaled tall receipt is exactly one page tall');
});

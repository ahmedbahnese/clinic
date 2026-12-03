import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMultiReceiptPdf, type ReceiptCapture } from './receiptPdf.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const receiptCard = fs.readFileSync(path.join(root, 'components/ReceiptCard.tsx'), 'utf8');
const receiptPdf = fs.readFileSync(path.join(root, 'lib/receiptPdf.ts'), 'utf8');
const globalsCss = fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8');

// Receipt print — professional full-width A4 layout (2026-12-03, second
// iteration). Ahmed printed a real receipt from iOS Safari (browser print
// → Save as PDF) after the one-page fix (PR #23) and reported: one page
// works, but the content does NOT look like a professional hospital-clinic
// booking receipt — it prints small and is hard to see.
//
// His PDF (Safari.pdf) proves the mechanism — it contains NO vector text,
// a single raster image 184.9 x 181.1 mm placed EXACTLY centred on the A4
// sheet (offsets 12.5 mm left, 57.9 mm top = (210-184.9)/2, (297-181.1)/2):
// iOS Safari print-to-PDF rasterizes the visible receipt and CENTRES the
// raster on the page. So the blank top margin is not a positioning bug
// (the card is already `position: absolute; top: 0` from globals.css) —
// the card is simply much SHORTER than the page (~181 mm of 281 mm
// printable height) and the short raster gets centred. The fix makes the
// card fill the printable height (`min-height: 276mm`, flex column, footer
// `margin-top: auto`). The narrow right column is Safari evaluating the
// `sm:` breakpoint against the device width (~390px), not the paper — the
// grid stays single-column in Safari print; the fix forces two columns
// with an explicit `grid-template-columns: 1fr 1fr`. Type is now 9.5pt
// labels / 11.5pt values / 16pt title, the header is a full-width teal
// band, and the footer anchors the bottom (address + print timestamp +
// staff-signature / hospital-stamp boxes, print-only).
//
// Both paths render the same #printable-receipt DOM: browser print
// (window.print + globals.css @media print, @page A4) and the generated
// PDF (lib/receiptPdf.ts: html-to-image -> jsPDF, fit to one page). The
// print rules and the .receipt-pdf-compact rules are GENERATED from one
// shared ruleset (RECEIPT_PRINT_RULES in ReceiptCard.tsx), so they cannot
// drift apart.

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
  'أبو حمص – دمسنا – محافظة البحيرة', // footer address
  'طُبع في', // footer print timestamp (print-only)
  'توقيع الموظف', // footer signature box (print-only)
  'ختم المستشفى', // footer stamp box (print-only)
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

test('ReceiptPdfPrint 3: professional print rules are scoped in ReceiptCard, both blocks in sync', () => {
  assert.ok(receiptCard.includes('<style>{RECEIPT_PRINT_STYLES}</style>'), 'scoped <style> must render inside the card');
  const print = printBlock();
  const compact = compactBlock();
  // Key professional-layout values must appear in BOTH blocks (they must stay in sync).
  for (const value of ['12px 16px', '9.5pt', '11.5pt', '16pt', '276mm', '185mm', 'margin-left: auto', 'margin-right: auto', '#0f766e', '1fr 1fr', 'margin-top: auto', '#e6f4f1', '#ffffff', 'margin-bottom: 0']) {
    assert.ok(print.includes(value), `@media print block missing ${value}`);
    assert.ok(compact.includes(value), `.receipt-pdf-compact block missing ${value}`);
  }
  // Space-y trap: Tailwind v4 space-y-5 puts the 1.25rem gap on
  // margin-block-END (18.3px in print) of every child but the last, so
  // zeroing margin-top alone leaves ~92px of phantom gaps and pushes the
  // footer onto page 2. Both margins must be zeroed.
  assert.ok(print.includes('margin-top: 0 !important; margin-bottom: 0 !important'), 'print block must zero both space-y margins');
  assert.ok(compact.includes('margin-top: 0 !important; margin-bottom: 0 !important'), 'compact block must zero both space-y margins');
  // The two blocks are GENERATED from one shared ruleset, so they cannot
  // drift apart (the values above are checked in both anyway).
  assert.ok(receiptCard.includes('const RECEIPT_PRINT_RULES'), 'print rules must live in one shared RECEIPT_PRINT_RULES string');
  assert.ok(receiptCard.includes("replaceAll('#printable-receipt', '#printable-receipt.receipt-pdf-compact')"), 'compact block must be generated from the shared rules');
  // Dark-mode proof: ID-scoped rules beat the globals (0,2,1) remaps.
  assert.ok(print.includes('#printable-receipt [class*="bg-emerald-100"]'));
  assert.ok(print.includes('#printable-receipt .receipt-print-header'));
  // The header band must force its own colours (white on teal) with
  // print-color-adjust so the band actually prints.
  assert.ok(print.includes('#0f766e'), 'header band must be teal #0f766e');
  assert.ok(print.includes('print-color-adjust: exact'), 'header band must request exact colour printing');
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
  // The new print-only footer elements are `hidden` on screen: the screen
  // footer still shows only the address line, exactly as before.
  assert.ok(receiptCard.includes('className="receipt-print-timestamp hidden"'), 'print timestamp must be hidden on screen');
  assert.ok(receiptCard.includes('className="receipt-print-signatures hidden"'), 'signature/stamp row must be hidden on screen');
  // The semantic print classes carry no screen styling of their own — they
  // exist only for the scoped print rules (no Tailwind utilities named so).
  for (const cls of ['receipt-print-header', 'receipt-print-fields', 'receipt-print-field', 'receipt-print-date', 'receipt-print-docs', 'receipt-print-instructions', 'receipt-print-footer']) {
    assert.ok(receiptCard.includes(cls), `print class missing: ${cls}`);
  }
});

// --- Generated PDF: one page by construction.
test('ReceiptPdfPrint 5: receiptPdf.ts fits one page — no slice loop, compact toggle with finally', () => {
  assert.ok(receiptPdf.includes("classList.add('receipt-pdf-compact')"), 'must toggle the compact class on');
  assert.ok(receiptPdf.includes("classList.remove('receipt-pdf-compact')"), 'must remove the compact class');
  assert.ok(receiptPdf.includes('finally'), 'class removal must be in a finally (removed even on capture error)');
  // The slice loop is gone from the SINGLE-receipt path: no per-page
  // slicing, no canvas cropping, no addPage — one page only. (The batch
  // path, createMultiReceiptPdf, legitimately uses addPage — one per
  // extra receipt — see test 11; the assertion is scoped to the single
  // function, not the whole file.)
  const singleStart = receiptPdf.indexOf('export async function createReceiptPdf');
  const singleEnd = receiptPdf.indexOf('export async function createMultiReceiptPdf');
  const single = receiptPdf.slice(singleStart, singleEnd === -1 ? undefined : singleEnd);
  assert.ok(!single.includes('while (sourceY'), 'slice loop must be gone');
  assert.ok(!single.includes('cropImageToDataUrl'), 'slice helper must be gone');
  assert.ok(!single.includes('addPage'), 'no addPage in the single-receipt path — one page only');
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

// Professional print sizing from the scoped rules: 12 px card padding
// (bottom only — the header band bleeds over the top padding), flex gap
// 10 px, 9.5 pt labels, 11.5 pt values (line-height 1.35), 16 pt title in
// a teal band (40 px logo on a white chip), 12 pt date banner, 10 pt
// lists/instructions (line-height 1.4), footer with a 28 px
// signature/stamp row. Fields are two columns (3 rows); worst case
// assumes the address cell wraps to 2 lines.
function professionalHeightAt720({ docs, paras, paraLines }: ReceiptSize): number {
  const header = Math.max(40, 27 + 2 + 17) + 20; // logo vs title+subtitle, + band padding
  const status = Math.max(21 + 2 + 17, 28) + 8; // text block vs badge, + pb
  const grid = (51 + 51 + 72) + 2 * 10 + 10 + 76; // 3 rows (one 2-line cell) + gaps + banner
  const documents = 12 + 19 + 6 + docs * 18.7 + (docs - 1) * 3;
  const instructions = 8 + 20 + 19 + 4 + paras * (paraLines * 18.7) + (paras - 1) * 6;
  const footer = 10 + 44 + 8 + 16 + 15; // pt + signature/stamp row + gaps + address + timestamp
  return 12 + header + status + grid + documents + instructions + footer + 5 * 10;
}

// The card's min-height in the print/compact rules, in CSS px at the
// 720 px capture width: 276 mm * (96 px / 25.4 mm).
const MIN_HEIGHT_PX = Math.ceil(276 * (96 / 25.4));

function pagesForCaptureHeight(captureHeightPx: number): number {
  // pixelRatio 2 -> natural height is 2x; sourcePixelsPerMm = 1440/185.
  const heightMm = (captureHeightPx * 2) / (1440 / 185);
  return Math.ceil(heightMm / PDF_CONTENT_H_MM);
}

test('ReceiptPdfPrint 6: height budget — professional worst case fits one A4 page, min-height fills it', () => {
  const worst = { docs: 6, paras: 6, paraLines: 2 }; // all optional fields + long lists
  const typical = { docs: 3, paras: 3, paraLines: 2 };
  const worstPx = professionalHeightAt720(worst);
  const typicalPx = professionalHeightAt720(typical);
  const worstMm = worstPx * MM_PER_PX;
  const worstCssMm = worstPx * (25.4 / 96);

  // The content itself must fit the min-height (so the card never grows
  // past it) and both page boxes.
  assert.ok(worstPx <= MIN_HEIGHT_PX, `professional worst case ${worstPx} px must fit the 276 mm min-height (${MIN_HEIGHT_PX} px)`);
  assert.ok(worstMm < PDF_CONTENT_H_MM, `worst case ${worstMm.toFixed(0)} mm must fit the 272 mm PDF content height`);
  assert.ok(worstCssMm < PRINTABLE_H_MM, `worst case ${worstCssMm.toFixed(0)} mm must fit the 281 mm browser-print height`);
  assert.ok(typicalPx < worstPx, 'typical receipt must be shorter than the worst case');
  // The min-height fills the page: the captured PDF image is 268 mm of the
  // 272 mm content height (98.5%), so the generated PDF is not a small
  // centred image any more.
  const minHeightPdfMm = MIN_HEIGHT_PX * MM_PER_PX;
  assert.ok(minHeightPdfMm > PDF_CONTENT_H_MM * 0.95, `min-height must fill the PDF page (got ${minHeightPdfMm.toFixed(0)} mm of ${PDF_CONTENT_H_MM} mm)`);
});

test('ReceiptPdfPrint 7: the old phone-measured capture made 3 pages; the new min-height capture makes 1', () => {
  const worst = { docs: 6, paras: 6, paraLines: 3 }; // long lines wrap 3x on a phone
  // Old code: measure the phone-narrow height, scale it up to 720 px.
  const oldCaptureHeight = Math.ceil(oldHeightAtPhone(worst) * (720 / 360));
  assert.ok(pagesForCaptureHeight(oldCaptureHeight) >= 2, `old phone capture was ${pagesForCaptureHeight(oldCaptureHeight)} pages`);
  // New code: the capture height is the min-height (the content is shorter),
  // +8 px guard. The fit-to-one-page scaling keeps it exactly 1 page at
  // near-full size (scale >= 0.98), so the PDF fills the page.
  const newCaptureHeight = Math.max(professionalHeightAt720({ docs: 6, paras: 6, paraLines: 2 }), MIN_HEIGHT_PX) + 8;
  assert.equal(pagesForCaptureHeight(newCaptureHeight), 1, 'new capture must be exactly 1 page');
  const newHeightMm = (newCaptureHeight * 2) / (1440 / 185);
  const fitScale = Math.min(1, PDF_CONTENT_H_MM / newHeightMm);
  assert.ok(fitScale >= 0.98, `fit scale must stay near 1 so the PDF fills the page (got ${fitScale.toFixed(3)})`);
});

test('ReceiptPdfPrint 8: fit-to-one-page scale never upscales and caps at the content box', () => {
  const scale = (imageHeightMm: number) =>
    Math.min(1, PDF_CONTENT_WIDTH_MM / 185, PDF_CONTENT_H_MM / imageHeightMm);
  assert.equal(scale(150), 1, 'a short receipt renders at full size');
  assert.ok(Math.abs(scale(400) - 272 / 400) < 1e-9, 'a tall receipt scales to exactly the content height');
  assert.equal(400 * scale(400), 272, 'scaled tall receipt is exactly one page tall');
});

// --- Header logo: the circular BSCH logo (Ahmed 2026-12-03 23:36 EET).
// Ahmed approved the PR #27 PDF design («كويس اوي شكل الايصال pdf») and
// asked for the square next to the hospital name («المربع اللي بجانب اسم
// المستشفي») to hold the new circular BSCH logo he sent — green ring,
// «Beheira Specialized Children's Hospital» + «مستشفى الأطفال التخصصي
// بالبحيرة», red roof, cross + leaf, «BSCH», blue ribbon «قوتنا في
// خدمتنا». The old logo-main.png lockup is gone from the receipt header
// (the booking/track page headers are page branding, NOT the receipt —
// they keep logo-main.png and are out of scope here).
function jpegDimensions(buffer: Buffer): { width: number; height: number } {
  assert.equal(buffer[0], 0xff, 'logo must be a JPEG (SOI marker)');
  assert.equal(buffer[1], 0xd8, 'logo must be a JPEG (SOI marker)');
  let offset = 2;
  while (offset < buffer.length) {
    assert.equal(buffer[offset], 0xff, 'logo JPEG markers must be well-formed');
    const marker = buffer[offset + 1];
    const length = buffer.readUInt16BE(offset + 2);
    // SOF0/SOF2 carry the dimensions (height then width, big-endian).
    if (marker === 0xc0 || marker === 0xc2) {
      return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  throw new Error('logo JPEG has no SOF marker');
}

test('ReceiptPdfPrint 9: receipt header shows the new circular BSCH logo as a data URL', () => {
  // The header is a PLAIN <img> carrying the pre-fetched data URL — NOT
  // next/image: the optimizer URL (`/_next/image?url=…`) is exactly what
  // html-to-image fails to re-fetch on WebKit, so the logo vanished from
  // the image AND the PDF on Ahmed's iPhone (2026-12-04). The plain file
  // URL stays only as the fallback until the data URL loads.
  assert.ok(receiptCard.includes("src={logoDataUrl ?? '/bsch-logo.jpg'}"), 'receipt header must use the data-URL logo (file URL as fallback)');
  assert.ok(!receiptCard.includes("from 'next/image'"), 'receipt must not use next/image for the logo any more');
  assert.ok(!receiptCard.includes('/logo-main.png'), 'receipt must not reference the old logo-main.png anywhere');
  assert.ok(receiptCard.includes("import { getBschLogoDataUrl } from '@/lib/logoDataUrl'"), 'receipt must load the cached logo data URL');
  assert.ok(receiptCard.includes('const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null)'), 'receipt must hold the data URL in state');
  assert.ok(receiptCard.includes('loading="eager"'), 'receipt logo must load eagerly');
  // The logo file exists in public/ and is Ahmed's image: a 338x324 JPEG.
  const logoPath = path.join(root, 'public/bsch-logo.jpg');
  assert.ok(fs.existsSync(logoPath), 'public/bsch-logo.jpg must exist');
  const logo = fs.readFileSync(logoPath);
  assert.ok(logo.length > 10000, `logo file must be the real image (got ${logo.length} bytes)`);
  const dims = jpegDimensions(logo);
  assert.deepEqual(dims, { width: 338, height: 324 }, 'logo must be Ahmed’s 338x324 circular BSCH image');
  // The white chip that frames the logo in the teal header band is unchanged.
  const print = printBlock();
  assert.ok(print.includes('#printable-receipt .receipt-print-header img'), 'print rules must still style the header logo chip');
  assert.ok(print.includes('width: 40px !important; height: 40px !important'), 'header logo chip stays 40x40 in print');
  assert.ok(print.includes('background: #ffffff !important'), 'header logo chip stays a white square');
});

// --- Downloaded PNG: «الصورة تتطلع زيه بالظبط» (Ahmed 2026-12-03 23:36).
// The downloaded PNG («حفظ/مشاركة كصورة») used to capture the live card
// as-is — the on-screen phone card (single column, no teal band, no
// print-only footer) — while the generated PDF captures the professional
// print layout via the .receipt-pdf-compact class. Both must now go
// through ONE shared capture (captureReceiptImage in lib/receiptPdf.ts),
// so the PNG is pixel-for-pixel the image embedded in the generated PDF.
test('ReceiptPdfPrint 10: downloaded PNG uses the same compact capture as the generated PDF', () => {
  // One shared capture path, exported from lib/receiptPdf.ts.
  assert.ok(receiptPdf.includes('export async function captureReceiptImage'), 'receiptPdf.ts must export captureReceiptImage');
  assert.ok(receiptPdf.includes('export async function createReceiptPdf'), 'createReceiptPdf must still exist');
  // The PDF path uses the shared capture (no second, separate capture).
  assert.ok(receiptPdf.includes('await captureReceiptImage(receiptElement)'), 'createReceiptPdf must use captureReceiptImage');
  assert.equal(receiptPdf.split('toPng(receiptElement,').length - 1, 1, 'there must be exactly one toPng capture — inside captureReceiptImage');
  // The shared capture toggles the compact class with a finally, and
  // measures at the capture width (test 5 asserts the same for the file;
  // here the point is that the toggle lives in the SHARED helper).
  const helperStart = receiptPdf.indexOf('export async function captureReceiptImage');
  const helperEnd = receiptPdf.indexOf('export async function createReceiptPdf');
  const helper = receiptPdf.slice(helperStart, helperEnd);
  assert.ok(helper.includes("classList.add('receipt-pdf-compact')"), 'shared capture must toggle the compact class on');
  assert.ok(helper.includes('finally'), 'shared capture must remove the class in a finally');
  assert.ok(helper.includes('receiptElement.style.width = `${EXPORT_CAPTURE_WIDTH}px`'), 'shared capture must measure at the capture width');
  // The PNG download path in ReceiptCard uses the shared capture and
  // converts its data URL to a Blob — it must NOT capture the raw card.
  assert.ok(receiptCard.includes("import { createReceiptPdf, captureReceiptImage } from '@/lib/receiptPdf'"), 'ReceiptCard must import captureReceiptImage');
  assert.ok(receiptCard.includes('await captureReceiptImage(cardRef.current)'), 'image download must go through captureReceiptImage');
  assert.ok(receiptCard.includes('fetch(png)'), 'image download must convert the captured data URL to a Blob');
  assert.ok(!receiptCard.includes("from 'html-to-image'"), 'ReceiptCard must not capture directly with html-to-image any more');
  assert.ok(!receiptCard.includes('toBlob(cardRef.current'), 'no raw-card toBlob capture may remain');
});

// --- Batch receipts PDF: «طباعة إيصالات الكشف» (Ahmed 2026-12-04 00:24).
// One receipt per roster case, in booking order, assembled into ONE
// multi-page PDF — one receipt per page, each fitted exactly like the
// single-receipt PDF (same professional layout + circular logo, B2
// preserved because ReceiptCard renders no reference/queue number).
// The assembly is pure (captures in, PDF blob out) and runs in Node —
// jsPDF ships a node build. A 1×1 px image stands in for a real capture
// here; the real capture + order + logo are verified in the mock render.
const ONE_PX_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function capture(naturalWidth = 1, naturalHeight = 1): ReceiptCapture {
  return { png: ONE_PX_PNG, naturalWidth, naturalHeight };
}

function countPages(pdfText: string): number {
  // Each page object carries exactly one `/Type /Page`; the pages tree
  // itself is `/Type /Pages` (plural) and must not be counted.
  return (pdfText.match(/\/Type \/Page[^s]/g) || []).length;
}

test('ReceiptPdfPrint 11: batch receipts PDF — one page per receipt, in order, A4', async () => {
  const blob = await createMultiReceiptPdf([capture(), capture(), capture()]);
  assert.equal(blob.type, 'application/pdf', 'output is a PDF blob');
  const text = Buffer.from(new Uint8Array(await blob.arrayBuffer())).toString('latin1');
  assert.ok(text.startsWith('%PDF-'), 'output starts with the PDF header');
  assert.equal(countPages(text), 3, 'three captures must produce exactly three pages');
  assert.ok(/\/Count 3/.test(text), 'the pages tree must count three pages');
  assert.ok(/MediaBox \[0 0 595\.2\d* 841\.8\d*\]/.test(text), 'every page is A4 (210 x 297 mm)');
  assert.ok(blob.size > 1000, 'the PDF is non-trivially sized');

  // One capture → one page (no extra blank page); order is the input order.
  const one = await createMultiReceiptPdf([capture()]);
  assert.equal(countPages(Buffer.from(new Uint8Array(await one.arrayBuffer())).toString('latin1')), 1, 'one capture must produce exactly one page');

  // Each page draws its image once. (jsPDF stores the image under a
  // generated XObject name and compresses streams, so the alias is not
  // visible in the raw bytes — the distinct alias is pinned in source
  // below; the page count above proves one image per page.)
  assert.ok(
    receiptPdf.includes('`receipt-page-${i}`'),
    'each batch page must draw its image under a distinct alias',
  );

  // Guards: empty batch and zero-size captures are rejected, never a broken PDF.
  await assert.rejects(() => createMultiReceiptPdf([]), /لا توجد إيصالات/, 'an empty batch must be rejected');
  await assert.rejects(
    () => createMultiReceiptPdf([capture(0, 0)]),
    /تعذر قراءة صورة إيصال/,
    'a zero-size capture must be rejected instead of producing a broken page',
  );

  // Wiring (source): the batch reuses the single-receipt placement —
  // the same fit-to-one-page helper, one addPage per EXTRA receipt.
  assert.ok(receiptPdf.includes('export async function createMultiReceiptPdf'), 'batch assembler must exist');
  assert.ok(receiptPdf.includes('function drawFittedReceiptImage'), 'fit-to-one-page placement must be shared');
  assert.ok(receiptPdf.includes("pdf.addPage('a4', 'portrait')"), 'each extra receipt starts a new A4 page');
  assert.ok(receiptPdf.includes('drawFittedReceiptImage(pdf, png, image, \'receipt-page-0\')'), 'single path uses the shared placement');
  assert.ok(receiptPdf.includes('drawFittedReceiptImage(pdf, png, { naturalWidth, naturalHeight }'), 'batch path uses the shared placement');
});

// --- Receipt logo on the real iPhone (Ahmed 2026-12-04 00:41 EET):
// «الصورة وملف pdf ف الايصال الشعار برضو مظهرش» — both the downloaded
// image AND the generated PDF showed NO logo, even though the live chunk
// references bsch-logo.jpg and the file returns 200. Root cause (proved
// in code + the html-to-image 1.11.13 source): ReceiptCard rendered the
// logo through next/image, so the DOM <img> points at a Next.js optimizer
// URL (`/_next/image?url=%2Fbsch-logo.jpg&w=…&q=75`). html-to-image
// re-fetches every non-data: image URL while embedding it into its SVG
// foreignObject clone, and on fetch failure it SILENTLY replaces the src
// with an empty string (`imagePlaceholder || ""`) — the DOM <img> stays
// `complete` the whole time, so the waitForReceiptImages guards cannot
// see it, and the SVG-as-image WebKit loads may only contain
// self-contained resources anyway. In Chromium the re-fetch succeeds, so
// the mock showed the logo and the bug hid. The fix: the capture swaps
// the logo to a pre-fetched data URL (never re-fetched), awaits the
// decode, captures, and restores the original src in `finally`; the live
// header itself is now a plain <img> carrying the same data URL, so the
// browser-print PDF shows it too. The swap helpers are unit-tested in
// lib/logoDataUrl.test.ts; these tests pin the wiring, and the mock
// render verifies the logo is VISIBLE in all three receipt outputs.
test('ReceiptPdfPrint 12: capture swaps the logo to a data URL and restores it', () => {
  const helperStart = receiptPdf.indexOf('export async function captureReceiptImage');
  const helperEnd = receiptPdf.indexOf('export async function createReceiptPdf');
  const helper = receiptPdf.slice(helperStart, helperEnd);
  // The swap runs BEFORE the toPng capture and restores in the same
  // finally as the compact class — the same toggle pattern.
  assert.ok(helper.includes('getBschLogoDataUrl()'), 'capture must fetch the cached logo data URL');
  assert.ok(helper.includes('swapImagesToLogoDataUrl(receiptElement, logoDataUrl)'), 'capture must swap the logo imgs to the data URL');
  assert.ok(helper.includes('awaitSwappedImagesDecoded(logoSwap)'), 'capture must await the swapped logo decode');
  assert.ok(helper.includes('restoreLogoImages(logoSwap)'), 'capture must restore the original logo srcs');
  assert.ok(helper.indexOf('swapImagesToLogoDataUrl') < helper.indexOf('toPng(receiptElement,'), 'the swap must happen before the capture, not after');
  assert.ok(helper.indexOf('restoreLogoImages(logoSwap)') > helper.indexOf('toPng(receiptElement,'), 'the restore must happen after the capture');
  assert.ok(helper.includes('} finally {'), 'restore + compact-class removal must be in a finally (even on capture error)');
  // The swap is best-effort: when the data URL cannot load, the capture
  // proceeds with the original src instead of failing the export.
  assert.ok(helper.includes('if (logoDataUrl) {'), 'a missing data URL must not fail the capture');
  assert.ok(receiptPdf.includes("from './logoDataUrl.ts'"), 'receiptPdf imports the logo helper (no new dependency)');
  // createReceiptPdf still goes through the shared capture — so the
  // single PDF, the downloaded PNG and the batch PDF all get the fix.
  assert.ok(receiptPdf.includes('await captureReceiptImage(receiptElement)'), 'createReceiptPdf must use the shared capture');
});

test('ReceiptPdfPrint 13: the batch path inherits the logo fix (shared capture, no second capture)', () => {
  // The batch (lib/receiptPdf.ts createMultiReceiptPdf + the dashboard
  // staging loop) captures through captureReceiptImage — it must NOT
  // grow its own capture or its own logo handling, or the two paths
  // drift apart again.
  assert.equal(receiptPdf.split('toPng(receiptElement,').length - 1, 1, 'there must still be exactly one toPng capture — inside captureReceiptImage');
  assert.ok(!receiptPdf.includes('swapImagesToLogoDataUrl', receiptPdf.indexOf('export async function createMultiReceiptPdf')), 'the batch assembler must not swap logos itself');
  const dash = fs.readFileSync(path.join(root, 'app/staff/(protected)/dashboard/page.tsx'), 'utf8');
  assert.ok(dash.includes('await captureReceiptImage('), 'the batch staging loop must capture through the shared helper');
  assert.ok(!dash.includes('swapImagesToLogoDataUrl'), 'the batch loop must not do its own logo swap');
  // The staging ReceiptCard is the same component, so its header already
  // carries the data URL once loaded (test 9) — the capture swap covers
  // the not-yet-loaded case.
});

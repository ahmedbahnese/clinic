/**
 * Print roster (كشف العيادة اليومي) — standalone print document builder.
 *
 * WHY THIS EXISTS
 * ---------------
 * The staff dashboard's "طباعة الكشف" button used to call bare
 * `window.print()` on the dashboard page. That call is silently ignored by
 * WebKit when the app runs as an installed iOS/iPadOS home-screen PWA
 * (display-mode: standalone): no error, no dialog, the button just looks
 * dead. The same limitation is already handled for receipts in
 * `components/ReceiptCard.tsx` (standalone → export path, browser →
 * `window.print()`). The roster follows the same pattern: in standalone mode
 * the dashboard opens this document in a fresh window (which iOS opens in
 * Safari, where printing works); in a normal browser tab it keeps the
 * existing in-page `window.print()` path. The opened document prints
 * ITSELF when asked (`autoPrint`): the print call runs inside the opened
 * window's own script, because a print call issued from the opener's (PWA)
 * JavaScript context against a window in another app/process silently
 * fails — that is why «طباعة PDF» used to do nothing in the installed app
 * (2026-12-03 23:09 EET) even though the window opened fine.
 *
 * The document built here mirrors the official on-screen printable roster
 * (`app/staff/(protected)/dashboard/page.tsx`, `.printable-roster-sheet`):
 * same header, same 6-column table (no turn column — Ahmed 2026-12-03
 * 23:46 EET: «تشيل الدور من الكشف رتبهم بترتيب الحجز بس مش عاوز صف الدور»),
 * same signatures footer — and it is built from the SAME array the screen
 * list renders (`displayedAppointments`), so the printed rows always match
 * the current search/filter selection. The header also records the active
 * status filter and search query, which the old in-page roster header
 * omitted.
 *
 * ROW ORDER — booking order, by construction, not by a sort here: the
 * booking RPC assigns `queue_number` sequentially per clinic+date
 * (`MAX(queue_number) + 1`), the staff list API returns
 * `appointment_date ASC, queue_number ASC`, and the dashboard's
 * `displayedAppointments` only filters that list. This builder renders
 * the array exactly in the order it is given, so the printed rows are in
 * booking order as long as the caller passes `displayedAppointments`
 * (which the dashboard does).
 *
 * The HTML is fully self-contained (inline CSS, no Tailwind, no scripts)
 * except for one small inline script that wires the on-screen toolbar (see
 * below) — so it renders identically in the fresh print window. All
 * user-derived strings are HTML-escaped — the DOM version is safe via
 * React, this string is not. The inline script contains no user data.
 *
 * TOOLBAR (Ahmed 2026-12-03 22:33 EET): the opened window used to have no
 * close/print buttons at all, so the user was stuck with a bare page. The
 * document now starts with a toolbar — «طباعة» (window.print()) and
 * «إغلاق» (window.close()) — visible on screen and hidden in print
 * (@media print: display none), so the printed page stays clean.
 *
 * PDF/SHARE PRINT PATH (Ahmed 2026-12-03 23:53 EET — CONFIRMED live):
 * the print dialog never appears in the installed PWA — not the auto-print
 * and not the toolbar «طباعة» either — because the opened window lives
 * inside the PWA webview, where window.print() is a no-op. So in standalone
 * mode «طباعة PDF» no longer opens a window at all: the dashboard builds
 * a REAL PDF of the roster (raster, receipt-style — `createRosterPdf`,
 * same capture + jsPDF fit-to-one-page pattern as `lib/receiptPdf.ts`)
 * and delivers it via the iOS share sheet (Print / Save to Files) or a
 * blob-URL download elsewhere. The toolbar «طباعة» inside the opened
 * window does the same from inside that window, using the vendored
 * libraries in `public/vendor/` (loaded lazily on click — the static
 * document cannot use the dashboard's bundled imports). «تحميل كصورة»
 * is untouched (it works — confirmed live the same evening).
 * The PDF renders the roster WITHOUT the turn column (Ahmed 2026-12-03
 * 23:46 EET) — the capture source is the roster sheet, which has no
 * turn column since this change.
 */
import { getStatusDisplay } from './rules.ts';
import type { Appointment } from '../types/index.ts';

/** Arabic labels of the dashboard status filter, exactly as in its <select>. */
export const ROSTER_STATUS_LABELS: Record<string, string> = {
  ALL: 'جميع الحالات',
  PENDING_REVIEW: 'قيد المراجعة',
  CONFIRMED: 'مؤكد (في الانتظار)',
  CHECKED_IN: 'حضر المريض (في الدور)',
  SKIPPED: 'تم التخطي (بانتظار العودة)',
  COMPLETED: 'مكتمل (تم الكشف)',
  CANCELLED: 'ملغي',
};

/** Arabic label for a status-filter value (falls back to the raw value). */
export function getRosterStatusFilterLabel(value: string): string {
  return ROSTER_STATUS_LABELS[value] ?? value;
}

export interface RosterPrintMeta {
  /** e.g. 'جميع العيادات الخارجية' or the selected clinic name. */
  clinicLabel: string;
  /** e.g. 'الأحد، 14 ديسمبر 2026' or 'حجوزات الغد' or 'كافة التواريخ'. */
  dateLabel: string;
  /** e.g. 'الحجوزات المؤكدة (طابور الحضور)'. */
  classificationLabel: string;
  /** Arabic label of the active status filter ('جميع الحالات' when unfiltered). */
  statusLabel: string;
  /** Active search query ('' when the search box is empty). */
  searchQuery: string;
  /** e.g. '05:41 م' — local time at the moment of printing. */
  printTimeLabel: string;
  /** Absolute URL of the hospital logo (same-origin /bsch-logo.jpg — the
   * circular BSCH logo; /logo-main.png is the full lockup, illegible at
   * 56×56). */
  logoUrl: string;
}

export function escapeHtml(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const PRINT_CSS = `
  @page { size: A4 portrait; margin: 8mm 10mm; }
  * { box-sizing: border-box; }
  html, body { background: #ffffff !important; color: #000000; margin: 0; padding: 0; }
  body { font-family: system-ui, 'Segoe UI', Tahoma, Arial, sans-serif; font-size: 11pt; line-height: 1.35; padding: 4mm 2mm; }
  .roster-header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; }
  .roster-header .brand { display: flex; align-items: center; gap: 12px; }
  .roster-header .brand img { width: 56px; height: 56px; object-fit: contain; }
  .roster-header h1 { font-size: 16px; font-weight: 900; color: #020617; margin: 0; }
  .roster-header .sub { font-size: 12px; color: #334155; font-weight: 600; margin: 2px 0 0; }
  .roster-header .title { font-size: 14px; font-weight: 900; color: #134e4a; margin: 4px 0 0; }
  .info-box { text-align: left; font-size: 12px; border: 1px solid #cbd5e1; padding: 8px; border-radius: 8px; background: #f8fafc; min-width: 210px; }
  .info-box div { margin: 1px 0; }
  .info-box .lbl { color: #64748b; }
  .roster-table { width: 100%; border-collapse: collapse; font-size: 12px; }
  .roster-table th, .roster-table td { border: 1px solid #94a3b8; padding: 6px 8px; }
  .roster-table thead { display: table-header-group; }
  .roster-table thead tr { background: #f1f5f9; color: #0f172a; }
  .roster-table tr { page-break-inside: avoid; break-inside: avoid; }
  .roster-table .c { text-align: center; }
  .empty-state { text-align: center; padding: 40px 10px; border: 1px dashed #cbd5e1; border-radius: 12px; color: #64748b; font-size: 14px; }
  .sig-footer { margin-top: 32px; padding-top: 16px; border-top: 1px solid #cbd5e1; display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 16px; font-size: 12px; text-align: center; }
  .sig-footer .sig-line { display: block; border-bottom: 1px dotted #94a3b8; width: 128px; margin: 24px auto 0; }
  .sig-footer .stamp { width: 64px; height: 64px; border: 2px dashed #cbd5e1; border-radius: 50%; margin: 8px auto 0; }
  .address { margin-top: 24px; text-align: center; font-size: 10px; color: #64748b; }
  /* On-screen toolbar (close / print) — never printed. */
  .roster-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 4px; margin-bottom: 8px; border-bottom: 1px solid #e2e8f0; position: sticky; top: 0; background: #ffffff; z-index: 10; }
  .roster-toolbar-title { font-size: 13px; font-weight: 700; color: #334155; }
  .roster-toolbar-actions { display: flex; gap: 8px; }
  .roster-toolbar button { font-family: inherit; font-size: 13px; font-weight: 700; padding: 8px 18px; border-radius: 8px; border: 1px solid #cbd5e1; background: #f8fafc; color: #0f172a; cursor: pointer; }
  .roster-toolbar button.primary { background: #087f78; border-color: #087f78; color: #ffffff; }
  @media print { .roster-toolbar { display: none !important; } }
`;

/**
 * A4 geometry for the roster PDF (same as `lib/receiptPdf.ts`): one
 * portrait page, 12.5 mm margins. Shared by the dashboard PDF assembly
 * (`rosterPdfFromImage`) and the opened window's toolbar script (the
 * values are interpolated into that script string below).
 */
const ROSTER_PDF_PAGE_WIDTH_MM = 210;
const ROSTER_PDF_PAGE_HEIGHT_MM = 297;
const ROSTER_PDF_MARGIN_MM = 12.5;
const ROSTER_PDF_CONTENT_WIDTH_MM = ROSTER_PDF_PAGE_WIDTH_MM - ROSTER_PDF_MARGIN_MM * 2;
const ROSTER_PDF_CONTENT_HEIGHT_MM = ROSTER_PDF_PAGE_HEIGHT_MM - ROSTER_PDF_MARGIN_MM * 2;

/**
 * Toolbar wiring + in-window PDF path. The toolbar «طباعة» button builds
 * a real PDF of the roster inside the opened window itself (see the module
 * doc comment): window.print() is a no-op when the window lives in the
 * PWA webview, so printing goes through a raster PDF + share/download —
 * the same path the dashboard uses (`createRosterPdf` /
 * `downloadRosterPdf`), reimplemented here because this static document
 * cannot use the dashboard's bundled imports. The libraries live in
 * `public/vendor/` and load lazily, only when the button is pressed; if
 * they fail to load, the button falls back to window.print() (which still
 * works when the window is a real Safari/Chrome tab).
 *
 * Constant string — no user data is ever interpolated into it. The file
 * name comes from the sheet's `data-pdf-filename` attribute, set by the
 * dashboard from `rosterPdfFileName(...)`.
 */
const ROSTER_TOOLBAR_SCRIPT = `
(function () {
  var CONTENT_W_MM = ${ROSTER_PDF_CONTENT_WIDTH_MM};
  var CONTENT_H_MM = ${ROSTER_PDF_CONTENT_HEIGHT_MM};
  var MARGIN_MM = ${ROSTER_PDF_MARGIN_MM};
  function loadVendorScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('vendor script failed: ' + src)); };
      document.head.appendChild(s);
    });
  }
  function downloadViaAnchor(file) {
    var url = URL.createObjectURL(file);
    var link = document.createElement('a');
    link.download = file.name;
    link.href = url;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    return 'downloaded';
  }
  function deliverPdfFile(file) {
    var ua = navigator.userAgent || '';
    var isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (isIOS) {
      try {
        if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
          return navigator.share({ files: [file], title: 'كشف العيادة اليومي' }).then(
            function () { return 'shared'; },
            function (error) {
              if (error && error.name === 'AbortError') return 'cancelled';
              return downloadViaAnchor(file);
            }
          );
        }
      } catch (e) { /* fall through to the anchor download */ }
    }
    return Promise.resolve(downloadViaAnchor(file));
  }
  function downloadRosterPdfFromWindow() {
    var sheet = document.getElementById('roster-print-sheet');
    if (!sheet) { window.print(); return; }
    function ensureLibs() {
      if (window.jspdf && window.htmlToImage) return Promise.resolve();
      return loadVendorScript('/vendor/jspdf.umd.min.js').then(function () {
        return loadVendorScript('/vendor/html-to-image.js');
      });
    }
    function capture() {
      return window.htmlToImage.toPng(sheet, { cacheBust: true, backgroundColor: '#ffffff', pixelRatio: 2 });
    }
    function build(png) {
      return new Promise(function (resolve, reject) {
        var image = new Image();
        image.onload = function () { resolve(image); };
        image.onerror = function () { reject(new Error('roster image failed')); };
        image.src = png;
      }).then(function (image) {
        var pdf = new window.jspdf.jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
        var pxPerMm = image.naturalWidth / CONTENT_W_MM;
        var wMm = image.naturalWidth / pxPerMm;
        var hMm = image.naturalHeight / pxPerMm;
        var scale = Math.min(1, CONTENT_W_MM / wMm, CONTENT_H_MM / hMm);
        var rw = wMm * scale, rh = hMm * scale;
        var x = MARGIN_MM + (CONTENT_W_MM - rw) / 2, y = MARGIN_MM + (CONTENT_H_MM - rh) / 2;
        pdf.addImage(png, 'PNG', x, y, rw, rh, 'roster-page-0', 'FAST');
        var blob = pdf.output('blob');
        var fileName = sheet.getAttribute('data-pdf-filename') || 'BSCH-Roster.pdf';
        var file = new File([blob], fileName, { type: 'application/pdf' });
        return deliverPdfFile(file);
      });
    }
    function run() {
      if (document.fonts && document.fonts.ready) {
        return document.fonts.ready.catch(function () {}).then(capture).then(build);
      }
      return capture().then(build);
    }
    ensureLibs().then(run).catch(function () { window.print(); });
  }
  var printBtn = document.querySelector('[data-roster-action="print"]');
  var closeBtn = document.querySelector('[data-roster-action="close"]');
  if (printBtn) printBtn.addEventListener('click', function () { downloadRosterPdfFromWindow(); });
  if (closeBtn) closeBtn.addEventListener('click', function () { window.close(); });
})();
`;

/**
 * Auto-print block, merged into the SAME single <script> as the toolbar
 * wiring when `autoPrint` is true. Constant string — no user data.
 * Runs `window.print()` inside THIS document (the opened window itself):
 * a print call issued from the opener's JavaScript context against a window
 * in another app/process (the Safari tab iOS opens from the installed PWA)
 * silently fails, so the document must trigger its own dialog. The
 * `printed` guard + readyState/load handling make it fire exactly once,
 * whether the script runs before or after the document finished loading.
 * «فتح» (view-only) never emits this block.
 */
const ROSTER_AUTOPRINT_SCRIPT = `
(function () {
  var printed = false;
  var printFired = false;
  function firePrint() {
    if (printFired) return;
    printFired = true;
    setTimeout(function () { window.print(); }, 300);
  }
  function doPrint() {
    if (printed) return;
    printed = true;
    // Wait for the header logo (and any other image) to finish loading
    // so the printout never renders before it — the logo was missing
    // from printed rosters (2026-12-04 00:06 EET) because the sheet's
    // image was lazy and never fetched. A 3s cap so a stalled image
    // can never hang the dialog.
    var imgs = Array.prototype.slice.call(document.images || []);
    var pending = imgs.filter(function (img) { return !img.complete; });
    if (pending.length === 0) { firePrint(); return; }
    var remaining = pending.length;
    function oneDone() { if (--remaining <= 0) firePrint(); }
    pending.forEach(function (img) {
      img.addEventListener('load', oneDone, { once: true });
      img.addEventListener('error', oneDone, { once: true });
    });
    setTimeout(firePrint, 3000);
  }
  if (document.readyState === 'complete') doPrint();
  else window.addEventListener('load', doPrint);
})();
`;

/**
 * Builds the full standalone HTML document for the roster. `appointments`
 * must be the exact list shown on screen (the dashboard passes
 * `displayedAppointments`) — the document renders exactly those rows, in
 * order, plus a header recording the active selection.
 *
 * `options.autoPrint` — when true, the document prints itself shortly
 * after loading («طباعة PDF» in standalone mode). When false or omitted
 * the window just stays open to view («فتح»).
 *
 * `options.pdfFileName` — the file name the toolbar «طباعة» button uses
 * for the PDF it builds inside this window (see ROSTER_TOOLBAR_SCRIPT);
 * defaults to `BSCH-Roster.pdf` when omitted. The dashboard passes
 * `rosterPdfFileName(selectedClinic, date)` so the name carries the
 * clinic + date, like the image download.
 *
 * The roster content (header + table + signatures footer) is wrapped in
 * `#roster-print-sheet` — the capture target for the toolbar's PDF path
 * (the toolbar itself stays outside it, so it never appears in the PDF).
 */
export function buildRosterPrintHtml(
  appointments: Appointment[],
  meta: RosterPrintMeta,
  options?: { autoPrint?: boolean; pdfFileName?: string },
): string {
  const rows = appointments
    .map((apt) => {
      const statusLabel = getStatusDisplay(apt.status).label;
      return `<tr>
        <td><strong>${escapeHtml(apt.patientName)}</strong></td>
        <td class="c">${escapeHtml(apt.patientAge || '—')}</td>
        <td class="c" dir="ltr">${escapeHtml(apt.phoneNumber || '—')}</td>
        <td><strong>${escapeHtml(apt.clinicName)}</strong>${apt.serviceName ? `<br><span style="font-size:10px;color:#475569;">${escapeHtml(apt.serviceName)}</span>` : ''}</td>
        <td class="c"><strong>${escapeHtml(statusLabel)}</strong></td>
        <td></td>
      </tr>`;
    })
    .join('\n');

  const showStatus = meta.statusLabel !== ROSTER_STATUS_LABELS.ALL;
  const showSearch = meta.searchQuery.trim() !== '';

  const tableOrEmpty =
    appointments.length === 0
      ? `<div class="empty-state">لا توجد حالات مسجلة في هذا الكشف — ${escapeHtml(meta.dateLabel)}.</div>`
      : `<table class="roster-table">
      <thead>
        <tr>
          <th>اسم الطفل / المريض</th>
          <th class="c" style="width:64px;">السن</th>
          <th class="c" style="width:112px;">رقم الهاتف</th>
          <th>العيادة / الخدمة</th>
          <th class="c" style="width:96px;">الحالة</th>
          <th class="c" style="min-width:140px;">ملاحظات الكشف / توقيع الطبيب</th>
        </tr>
      </thead>
      <tbody>
${rows}
      </tbody>
    </table>`;

  return `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>كشف العيادة اليومي — ${escapeHtml(meta.clinicLabel)}</title>
<style>${PRINT_CSS}</style>
</head>
<body>
<div class="roster-toolbar">
  <span class="roster-toolbar-title">كشف العيادة اليومي — ${escapeHtml(meta.clinicLabel)}</span>
  <span class="roster-toolbar-actions">
    <button type="button" class="primary" data-roster-action="print">طباعة</button>
    <button type="button" data-roster-action="close">إغلاق</button>
  </span>
</div>
<div id="roster-print-sheet" data-pdf-filename="${escapeHtml(options?.pdfFileName ?? 'BSCH-Roster.pdf')}">
<div class="roster-header">
  <div class="brand">
    <img src="${escapeHtml(meta.logoUrl)}" alt="شعار مستشفى الأطفال التخصصي بالبحيرة" loading="eager">
    <div>
      <h1>مستشفى الأطفال التخصصي بالبحيرة</h1>
      <p class="sub">مديرية الشؤون الصحية بمحافظة البحيرة • إدارة العيادات الخارجية</p>
      <p class="title">كشف حضور ومواعيد المرضى اليومي — ${escapeHtml(meta.clinicLabel)}</p>
    </div>
  </div>
  <div class="info-box">
    <div><span class="lbl">تاريخ الكشف: </span><strong>${escapeHtml(meta.dateLabel)}</strong></div>
    <div><span class="lbl">توقيت الطباعة: </span><span>${escapeHtml(meta.printTimeLabel)}</span></div>
    <div><span class="lbl">تصنيف الكشف: </span><strong>${escapeHtml(meta.classificationLabel)}</strong></div>
    ${showStatus ? `<div><span class="lbl">الحالة: </span><strong>${escapeHtml(meta.statusLabel)}</strong></div>` : ''}
    ${showSearch ? `<div><span class="lbl">بحث: </span><strong>${escapeHtml(meta.searchQuery)}</strong></div>` : ''}
    <div><span class="lbl">إجمالي الحالات: </span><strong>${appointments.length} مريض</strong></div>
  </div>
</div>
${tableOrEmpty}
<div class="sig-footer">
  <div><span style="display:block;font-weight:700;color:#1e293b;">مسؤول تنظيم والاستقبال</span><span class="sig-line"></span></div>
  <div><span style="display:block;font-weight:700;color:#1e293b;">طبيب العيادة المعالج</span><span class="sig-line"></span></div>
  <div><span style="display:block;font-weight:700;color:#1e293b;">خاتم العيادات الخارجية</span><div class="stamp"></div></div>
</div>
<div class="address">أبو حمص – دمسنا – محافظة البحيرة • مستشفى الأطفال التخصصي</div>
</div>
<script>${ROSTER_TOOLBAR_SCRIPT}${options?.autoPrint ? ROSTER_AUTOPRINT_SCRIPT : ''}</script>
</body>
</html>`;
}

/** Shared `BSCH-Roster-<clinic>-<date>` stem for the roster downloads. */
function rosterFileStem(clinicId: string, localDate: string): string {
  const safeClinic = (clinicId || 'ALL').replace(/[^A-Za-z0-9_-]/g, '') || 'ALL';
  const safeDate = (localDate || '').replace(/[^0-9-]/g, '') || 'roster';
  return `BSCH-Roster-${safeClinic}-${safeDate}`;
}

/** File name for the roster image download, e.g. `BSCH-Roster-ALL-2026-12-14.png`. */
export function rosterImageFileName(clinicId: string, localDate: string): string {
  return `${rosterFileStem(clinicId, localDate)}.png`;
}

/** File name for the roster PDF download, e.g. `BSCH-Roster-ALL-2026-12-14.pdf`. */
export function rosterPdfFileName(clinicId: string, localDate: string): string {
  return `${rosterFileStem(clinicId, localDate)}.pdf`;
}

/**
 * Pure iOS detector — testable without a DOM. iPhone / iPad / iPod report
 * it in the user agent; iPadOS 13+ reports a desktop `MacIntel` platform
 * and must be caught via `maxTouchPoints > 1`. Defaults read from
 * `navigator` when the caller passes nothing (browser only).
 */
export function isIOSDevice(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  platform: string = typeof navigator !== 'undefined' ? navigator.platform : '',
  maxTouchPoints: number = typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
): boolean {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true;
  return platform === 'MacIntel' && maxTouchPoints > 1;
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('تعذر تجهيز صورة الكشف لإنشاء PDF.'));
    image.src = dataUrl;
  });
}

/**
 * Waits for the roster sheet's images (the header logo) to finish
 * loading — or fail — before capture, so the clone inherits loaded image
 * data instead of a blank frame. The sheet is `hidden` on screen, so a
 * lazy image in it never fetches at all — that is why the logo was
 * missing from the printed roster AND the downloaded image (2026-12-04
 * 00:06 EET); the dashboard image is now eager (`priority`, like the
 * receipt's logo) and this wait is the second half of the fix. A timeout
 * caps the wait so a stalled image can never hang a print/download.
 */
function waitForSheetImages(sheetElement: HTMLElement, timeoutMs = 5000): Promise<void> {
  const images = Array.from(sheetElement.querySelectorAll('img'));
  const pending = images.filter((img) => !img.complete);
  if (pending.length === 0) return Promise.resolve();
  return new Promise((resolve) => {
    let remaining = pending.length;
    const timer = window.setTimeout(() => resolve(), timeoutMs);
    const oneDone = () => {
      if (--remaining <= 0) {
        window.clearTimeout(timer);
        resolve();
      }
    };
    pending.forEach((img) => {
      img.addEventListener('load', oneDone, { once: true });
      img.addEventListener('error', oneDone, { once: true });
    });
  });
}

/**
 * Runs `run` against a layout-ready clone of the roster sheet. The sheet
 * is `hidden` on screen (print-only), so it is cloned into a temporary
 * wrapper that is attached and laid out but clipped visually
 * (`height: 0; overflow: hidden`) — the wrapper's clipping only hides the
 * on-screen painting; html-to-image clones the node standalone, so the
 * clone stays `position: static` in normal flow, inside the foreignObject
 * viewport. The live sheet's inline styles are never touched (no flash,
 * no restore bugs) and the sheet is never moved off-screen (the old
 * `left: -10000px` trick produced a blank white PNG — see the
 * `downloadRosterImage` comment below). The wrapper is removed in
 * `finally`, even when capture fails. Shared by the image download and
 * the PDF generation so both capture exactly the same sheet.
 */
async function withRosterSheetClone<T>(
  sheetElement: HTMLElement,
  run: (clone: HTMLElement) => Promise<T>,
): Promise<T> {
  if (!sheetElement.isConnected) {
    throw new Error('الكشف غير ظاهر حاليًا. أعد تحميل الصفحة ثم حاول مرة أخرى.');
  }
  // Arabic shaping: wait for web fonts before capturing, best-effort.
  try {
    await document.fonts.ready;
  } catch {
    // Fonts are best-effort — capture proceeds without them.
  }
  // Header logo: the sheet is hidden on screen, so wait for its images
  // to complete before cloning (see `waitForSheetImages`).
  await waitForSheetImages(sheetElement);
  const wrapper = document.createElement('div');
  wrapper.setAttribute('aria-hidden', 'true');
  wrapper.style.cssText =
    'position:fixed;left:0;top:0;width:794px;height:0;overflow:hidden;pointer-events:none;';
  const clone = sheetElement.cloneNode(true) as HTMLElement;
  clone.style.display = 'block';
  clone.style.width = '794px';
  clone.style.maxWidth = 'none';
  clone.style.margin = '0';
  wrapper.appendChild(clone);
  document.body.appendChild(wrapper);
  try {
    return await run(clone);
  } finally {
    wrapper.remove();
  }
}

/**
 * Delivers a generated roster file — the same delivery for the PNG image
 * and the PDF: the native share sheet on iOS (`navigator.share({ files })`,
 * user-cancel returns `'cancelled'`) and a blob-URL anchor download
 * everywhere else. NEVER a data: URL — WebKit ignores the `download`
 * attribute for data: URLs (opaque origin) and navigates to the file
 * instead (the blank white page from 2026-12-03 23:09 EET).
 * Returns `'shared'`, `'downloaded'` or `'cancelled'`.
 */
async function deliverRosterFile(
  file: File,
  shareTitle: string,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (isIOSDevice()) {
    let canShareFiles = false;
    try {
      canShareFiles =
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] });
    } catch {
      canShareFiles = false;
    }
    if (canShareFiles) {
      try {
        await navigator.share({ files: [file], title: shareTitle });
        return 'shared';
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return 'cancelled';
        }
        // Any other share error falls through to the anchor download.
      }
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.download = file.name;
  link.href = url;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'downloaded';
}

/**
 * Assembles a ONE-PAGE A4 PDF from a roster PNG (raster — the same
 * approach as `lib/receiptPdf.ts`: raster output preserves the Arabic RTL
 * layout without reimplementing it or sending patient details anywhere).
 * The single image is scaled down only if it exceeds the A4 content box,
 * and drawn centred — one page by construction, even for a long roster.
 *
 * Split out of `createRosterPdf` so the assembly is testable in Node
 * (jsPDF ships a node build; the DOM capture stays in `createRosterPdf`).
 */
export async function rosterPdfFromImage(
  png: string,
  naturalWidth: number,
  naturalHeight: number,
): Promise<Blob> {
  if (!naturalWidth || !naturalHeight) {
    throw new Error('تعذر قراءة صورة الكشف الناتجة.');
  }
  const jsPdfModule = await import('jspdf');
  const pdf = new jsPdfModule.jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });
  const sourcePixelsPerMm = naturalWidth / ROSTER_PDF_CONTENT_WIDTH_MM;
  const imageWidthMm = naturalWidth / sourcePixelsPerMm;
  const imageHeightMm = naturalHeight / sourcePixelsPerMm;
  const scale = Math.min(
    1,
    ROSTER_PDF_CONTENT_WIDTH_MM / imageWidthMm,
    ROSTER_PDF_CONTENT_HEIGHT_MM / imageHeightMm,
  );
  const renderedWidthMm = imageWidthMm * scale;
  const renderedHeightMm = imageHeightMm * scale;
  const offsetX = ROSTER_PDF_MARGIN_MM + (ROSTER_PDF_CONTENT_WIDTH_MM - renderedWidthMm) / 2;
  const offsetY = ROSTER_PDF_MARGIN_MM + (ROSTER_PDF_CONTENT_HEIGHT_MM - renderedHeightMm) / 2;
  pdf.addImage(
    png,
    'PNG',
    offsetX,
    offsetY,
    renderedWidthMm,
    renderedHeightMm,
    'roster-page-0',
    'FAST',
  );
  return pdf.output('blob');
}

/**
 * Downloads the on-screen roster sheet (`.printable-roster-sheet`,
 * `#printable-roster-sheet`) as a PNG image, using the same html-to-image
 * capture the receipt path already uses (`lib/receiptPdf.ts` /
 * `components/ReceiptCard.tsx`) — no new capture library.
 *
 * WHY THE OLD VERSION PRODUCED A BLANK WHITE PAGE (2026-12-03 23:09 EET)
 * ----------------------------------------------------------------------
 * The sheet is `hidden` on screen (print-only), so the old code forced it
 * visible off-screen (`position: fixed; left: -10000px`) before capture.
 * html-to-image copies the node's full computed `cssText` onto its clone —
 * INCLUDING `left: -10000px` — so the cloned sheet sat 10,000 px outside
 * the foreignObject viewport and the capture was a valid, completely blank
 * white PNG. The old code then delivered that PNG as a `data:` URL through
 * an anchor `download` attribute, which WebKit ignores for `data:` URLs
 * (opaque origin): the browser NAVIGATED to the data URL and displayed the
 * blank image — the blank white page Ahmed saw on the installed app,
 * Safari, and Chrome alike.
 *
 * This version never moves anything off-screen and never builds a data
 * URL: the sheet is cloned into a temporary wrapper that is attached and
 * laid out but clipped visually (`height: 0; overflow: hidden`) — the
 * wrapper's clipping only hides the on-screen painting, html-to-image
 * clones the node standalone, so the clone stays `position: static` in
 * normal flow, inside the foreignObject viewport. The live sheet's inline
 * styles are never touched (no flash, no restore bugs). Capture uses
 * `toBlob`; delivery follows the ReceiptCard pattern — the native share
 * sheet on iOS (`navigator.share({ files })`, user-cancel returns
 * `'cancelled'`) and a blob-URL anchor download everywhere else.
 * html-to-image is imported dynamically so this module stays importable in
 * node tests, which never call this function.
 *
 * Returns `'shared'` (iOS share sheet accepted), `'downloaded'` (blob-URL
 * anchor download started) or `'cancelled'` (the user closed the iOS
 * share sheet on purpose — the caller must NOT show an error alert).
 * Throws only on real failure.
 */
export async function downloadRosterImage(
  sheetElement: HTMLElement,
  fileName: string,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (!sheetElement.isConnected) {
    throw new Error('الكشف غير ظاهر حاليًا. أعد تحميل الصفحة ثم حاول مرة أخرى.');
  }
  const { toBlob } = await import('html-to-image');
  const blob = await withRosterSheetClone(sheetElement, (clone) =>
    toBlob(clone, {
      cacheBust: true,
      backgroundColor: '#ffffff',
      pixelRatio: 2,
    }),
  );
  if (!blob) {
    throw new Error('تعذر تجهيز صورة الكشف.');
  }
  return deliverRosterFile(new File([blob], fileName, { type: 'image/png' }), 'كشف العيادة اليومي');
}

/**
 * Creates a REAL PDF of the on-screen roster sheet — the receipt-style
 * print path (Ahmed 2026-12-03 23:53 EET, print dialog confirmed dead in
 * the installed PWA: the opened window lives in the webview, where
 * window.print() is a no-op, so «طباعة PDF» generates this PDF instead
 * of opening a window). Same capture as the image download (the sheet
 * has no turn column since the 2026-12-03 23:46 EET change, so the PDF
 * has none either), assembled into one A4 page by `rosterPdfFromImage`.
 */
export async function createRosterPdf(sheetElement: HTMLElement): Promise<Blob> {
  if (!sheetElement.isConnected) {
    throw new Error('الكشف غير ظاهر حاليًا. أعد تحميل الصفحة ثم حاول مرة أخرى.');
  }
  const { toPng } = await import('html-to-image');
  const png = await withRosterSheetClone(sheetElement, (clone) =>
    toPng(clone, {
      cacheBust: true,
      backgroundColor: '#ffffff',
      pixelRatio: 2,
    }),
  );
  const image = await loadImage(png);
  return rosterPdfFromImage(png, image.naturalWidth, image.naturalHeight);
}

/**
 * Generates the roster PDF and delivers it: iOS share sheet (the user
 * picks Print or Save to Files) or a blob-URL download elsewhere.
 * Returns `'shared'`, `'downloaded'` or `'cancelled'` (user closed the
 * iOS share sheet on purpose — the caller must NOT show an error alert).
 * Throws only on real failure.
 */
export async function downloadRosterPdf(
  sheetElement: HTMLElement,
  fileName: string,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = await createRosterPdf(sheetElement);
  return deliverRosterFile(new File([blob], fileName, { type: 'application/pdf' }), 'كشف العيادة اليومي');
}

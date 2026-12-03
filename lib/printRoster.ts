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
 * same header, same 7-column table, same signatures footer — and it is built
 * from the SAME array the screen list renders (`displayedAppointments`), so
 * the printed rows always match the current search/filter selection. The
 * header also records the active status filter and search query, which the
 * old in-page roster header omitted.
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
  /** Absolute URL of the hospital logo (same-origin /logo-main.png). */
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
 * Small inline script for the on-screen toolbar. Constant string — no user
 * data is ever interpolated into it. `window.close()` only closes windows
 * opened by script (which is exactly how this document is opened); if the
 * browser refuses, the user closes the tab manually.
 */
const ROSTER_TOOLBAR_SCRIPT = `
(function () {
  var printBtn = document.querySelector('[data-roster-action="print"]');
  var closeBtn = document.querySelector('[data-roster-action="close"]');
  if (printBtn) printBtn.addEventListener('click', function () { window.print(); });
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
  function doPrint() {
    if (printed) return;
    printed = true;
    setTimeout(function () { window.print(); }, 300);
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
 */
export function buildRosterPrintHtml(
  appointments: Appointment[],
  meta: RosterPrintMeta,
  options?: { autoPrint?: boolean },
): string {
  const rows = appointments
    .map((apt, idx) => {
      const queue = `#${apt.queueNumber || idx + 1}`;
      const statusLabel = getStatusDisplay(apt.status).label;
      return `<tr>
        <td class="c"><strong>${escapeHtml(queue)}</strong></td>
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
          <th class="c" style="width:56px;">م / الدور</th>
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
<div class="roster-header">
  <div class="brand">
    <img src="${escapeHtml(meta.logoUrl)}" alt="شعار مستشفى الأطفال التخصصي بالبحيرة">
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
<script>${ROSTER_TOOLBAR_SCRIPT}${options?.autoPrint ? ROSTER_AUTOPRINT_SCRIPT : ''}</script>
</body>
</html>`;
}

/** File name for the roster image download, e.g. `BSCH-Roster-ALL-2026-12-14.png`. */
export function rosterImageFileName(clinicId: string, localDate: string): string {
  const safeClinic = (clinicId || 'ALL').replace(/[^A-Za-z0-9_-]/g, '') || 'ALL';
  const safeDate = (localDate || '').replace(/[^0-9-]/g, '') || 'roster';
  return `BSCH-Roster-${safeClinic}-${safeDate}.png`;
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
  // Arabic shaping: wait for web fonts before capturing, best-effort.
  try {
    await document.fonts.ready;
  } catch {
    // Fonts are best-effort — capture proceeds without them.
  }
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
  let blob: Blob | null;
  try {
    blob = await toBlob(clone, {
      cacheBust: true,
      backgroundColor: '#ffffff',
      pixelRatio: 2,
    });
  } finally {
    wrapper.remove();
  }
  if (!blob) {
    throw new Error('تعذر تجهيز صورة الكشف.');
  }
  const file = new File([blob], fileName, { type: 'image/png' });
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
        await navigator.share({ files: [file], title: 'كشف العيادة اليومي' });
        return 'shared';
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return 'cancelled';
        }
        // Any other share error falls through to the anchor download.
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = fileName;
  link.href = url;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'downloaded';
}

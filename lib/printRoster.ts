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
 * Safari, where printing works) and prints it there; in a normal browser tab
 * it keeps the existing in-page `window.print()` path.
 *
 * The document built here mirrors the official on-screen printable roster
 * (`app/staff/(protected)/dashboard/page.tsx`, `.printable-roster-sheet`):
 * same header, same 7-column table, same signatures footer — and it is built
 * from the SAME array the screen list renders (`displayedAppointments`), so
 * the printed rows always match the current search/filter selection. The
 * header also records the active status filter and search query, which the
 * old in-page roster header omitted.
 *
 * The HTML is fully self-contained (inline CSS, no Tailwind, no scripts) so
 * it renders identically in the fresh print window. All user-derived strings
 * are HTML-escaped — the DOM version is safe via React, this string is not.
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
`;

/**
 * Builds the full standalone HTML document for the roster. `appointments`
 * must be the exact list shown on screen (the dashboard passes
 * `displayedAppointments`) — the document renders exactly those rows, in
 * order, plus a header recording the active selection.
 */
export function buildRosterPrintHtml(
  appointments: Appointment[],
  meta: RosterPrintMeta,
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
</body>
</html>`;
}

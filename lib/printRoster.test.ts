import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildRosterPrintHtml,
  getRosterStatusFilterLabel,
  escapeHtml,
  rosterImageFileName,
  rosterPdfFileName,
  rosterPdfFromImage,
  createRosterPdf,
  downloadRosterPdf,
  downloadRosterImage,
  isIOSDevice,
  type RosterPrintMeta,
} from './printRoster.ts';
import type { Appointment } from '../types/index.ts';

// Ahmed 2026-12-03 21:58 EET: "طباعة الكشف مش شغالة" + the printed data must
// match the current search selection.
// Root cause (proved in code + platform docs): the print button called bare
// window.print(), which WebKit silently ignores in an iOS/iPadOS home-screen
// PWA (display-mode: standalone) — no error, no dialog, the button looks
// dead. Receipts already handle this in components/ReceiptCard.tsx
// (standalone → export path, browser → window.print()); the roster never got
// the same treatment. Second bug: the printed header never recorded the
// active status filter or search query.

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

function apt(partial: Partial<Appointment>): Appointment {
  return {
    id: 'apt-1',
    referenceNumber: 'BSCH-1001',
    clinicId: 'clinic-a',
    clinicName: 'عيادة السمعيات',
    patientName: 'أحمد محمد',
    phoneNumber: '01012345678',
    status: 'CONFIRMED',
    ...partial,
  } as unknown as Appointment;
}

function meta(partial: Partial<RosterPrintMeta> = {}): RosterPrintMeta {
  return {
    clinicLabel: 'عيادة السمعيات',
    dateLabel: 'الأحد، 14 ديسمبر 2026',
    classificationLabel: 'الحجوزات المؤكدة (طابور الحضور)',
    statusLabel: 'جميع الحالات',
    searchQuery: '',
    printTimeLabel: '05:41 م',
    logoUrl: 'https://www.bsch-clinic.com/bsch-logo.jpg',
    ...partial,
  };
}

const audiologyApts = [
  apt({ id: 'a1', patientName: 'أحمد محمد', phoneNumber: '01012345678', status: 'CONFIRMED', queueNumber: 1 }),
  apt({ id: 'a2', patientName: 'سارة علي', phoneNumber: '01098765432', status: 'CHECKED_IN', queueNumber: 2, patientAge: '5 سنوات', serviceName: 'قياس سمع' }),
];

test('PrintRoster 1: rows equal the filtered selection (clinic A, 2 rows)', () => {
  const html = buildRosterPrintHtml(audiologyApts, meta());
  assert.ok(html.includes('أحمد محمد'), 'first patient present');
  assert.ok(html.includes('سارة علي'), 'second patient present');
  assert.ok(html.includes('01012345678') && html.includes('01098765432'), 'both phones present');
  assert.ok(html.includes('عيادة السمعيات'), 'clinic label in header');
  assert.ok(html.includes('الأحد، 14 ديسمبر 2026'), 'date label in header');
  assert.ok(html.includes('الحجوزات المؤكدة (طابور الحضور)'), 'classification in header');
  assert.ok(html.includes('2 مريض'), 'total counts the filtered rows');
  // Ahmed 2026-12-03 23:46 EET: «تشيل الدور من الكشف» — no turn column in
  // the roster. The fixtures still carry queueNumber 1/2 (the data keeps
  // it for the live call screen); the printed roster must not show it.
  assert.ok(!html.includes('م / الدور'), 'no turn column header');
  // Turn values were rendered as `#N` cells; inline styles also contain
  // hex colours like #475569, so match a `#` + digits standing alone
  // between tags, not any `#` followed by a digit.
  const tbody1 = html.slice(html.indexOf('<tbody>'), html.indexOf('</tbody>'));
  assert.ok(!/>#\d+</.test(tbody1), 'no turn values in the rows');
  assert.ok(html.includes('مؤكد'), 'CONFIRMED row label from getStatusDisplay');
  assert.ok(html.includes('حضر المريض (في الدور)'), 'CHECKED_IN row label from getStatusDisplay');
  assert.ok(!html.includes('عيادة الأسنان'), 'other clinic never appears');
  assert.ok(html.includes('dir="rtl"'), 'document is RTL');
  assert.ok(html.includes('@page'), 'print CSS is self-contained in the document');
});

test('PrintRoster 2: a name search narrows the printed rows to the match', () => {
  const searched = audiologyApts.filter((a) => a.patientName.includes('سارة'));
  const html = buildRosterPrintHtml(searched, meta({ searchQuery: 'سارة' }));
  assert.ok(html.includes('سارة علي'), 'matching patient present');
  assert.ok(!html.includes('أحمد محمد'), 'non-matching patient excluded');
  assert.ok(html.includes('1 مريض'), 'total follows the narrowed list');
  assert.ok(html.includes('بحث:'), 'search is recorded in the header');
  assert.ok(html.includes('سارة'), 'search query value in the header');
});

test('PrintRoster 3: header records the active status filter; hidden when ALL', () => {
  const completed = buildRosterPrintHtml(
    [apt({ patientName: 'منى حسن', status: 'COMPLETED' })],
    meta({ statusLabel: getRosterStatusFilterLabel('COMPLETED') }),
  );
  assert.ok(completed.includes('الحالة:'), 'status row shown when filtered');
  assert.ok(completed.includes('مكتمل (تم الكشف)'), 'status filter label in header');
  assert.ok(completed.includes('مكتمل (تم الكشف)'), 'COMPLETED row label matches');

  const unfiltered = buildRosterPrintHtml(audiologyApts, meta({ statusLabel: 'جميع الحالات' }));
  assert.ok(!unfiltered.includes('الحالة:'), 'no status row when the filter is ALL');
  assert.equal(getRosterStatusFilterLabel('ALL'), 'جميع الحالات');
  assert.equal(getRosterStatusFilterLabel('PENDING_REVIEW'), 'قيد المراجعة');
  assert.equal(getRosterStatusFilterLabel('CANCELLED'), 'ملغي');
});

test('PrintRoster 4: empty selection prints the empty state, not a blank page', () => {
  const html = buildRosterPrintHtml([], meta({ dateLabel: 'حجوزات الغد' }));
  assert.ok(html.includes('لا توجد حالات مسجلة في هذا الكشف'), 'empty-state message present');
  assert.ok(html.includes('0 مريض'), 'total is zero');
  assert.ok(!html.includes('<tbody>'), 'no table body for an empty roster');
});

test('PrintRoster 5: user-derived strings are escaped in the print document', () => {
  const html = buildRosterPrintHtml(
    [apt({ patientName: 'Test <script>alert(1)</script>', phoneNumber: '01000000000' })],
    meta({ searchQuery: '"><img src=x onerror=alert(1)>' }),
  );
  assert.ok(!html.includes('<script>alert(1)</script>'), 'no raw script tag from the name');
  assert.ok(!html.includes('<img src=x'), 'no raw img tag from the search query');
  assert.ok(html.includes('&lt;script&gt;'), 'name is escaped');
  assert.equal(escapeHtml('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
});

const DASH = 'app/staff/(protected)/dashboard/page.tsx';

test('PrintRoster 6: standalone «طباعة PDF» builds a real PDF — no window, no cross-window print calls', () => {
  const src = read(DASH);
  assert.ok(src.includes('buildRosterPrintDocument'), 'roster document builder exists');
  assert.ok(src.includes('openRosterWindow'), 'fresh-window opener exists');
  assert.ok(src.includes("window.open('', '_blank')"), 'opens a fresh print window');
  const docBuilder = src.slice(
    src.indexOf('const buildRosterPrintDocument'),
    src.indexOf('const openRosterWindow'),
  );
  assert.ok(docBuilder.includes('buildRosterPrintHtml('), 'print document is built with the roster builder');
  assert.ok(
    docBuilder.includes('displayedAppointments,'),
    'print document is built from displayedAppointments — the exact list on screen',
  );
  assert.ok(docBuilder.includes('autoPrint'), 'autoPrint is passed into buildRosterPrintHtml');
  assert.ok(
    docBuilder.includes('pdfFileName: rosterPdfFileName(selectedClinic, formatLocalDate())'),
    'the opened document carries the PDF file name for its toolbar',
  );
  assert.ok(src.includes('printWindow.document.write(html)'), 'roster HTML written into the new window');
  assert.ok(src.includes('printWindow.document.close()'), 'new document closed before printing');
  assert.ok(!src.includes('printWindow.print()'), 'no cross-window print() call from the opener (silently fails across processes)');
  assert.ok(!src.includes('printWindow.onload'), 'no cross-window onload assignment');
  assert.ok(!src.includes('printWindow.focus()'), 'no cross-window focus() call');
  assert.ok(src.includes("if (!printWindow)"), 'popup-blocked case is handled');
  assert.ok(src.includes('handleRosterPrintPdf'), 'print-PDF action exists');
  assert.ok(src.includes("window.matchMedia('(display-mode: standalone)')"), 'standalone detection via display-mode');
  assert.ok(src.includes('standalone?: boolean'), 'standalone detection via navigator.standalone');
  assert.ok(src.includes('>طباعة الكشف</span>'), 'print button label');
  assert.ok(!src.includes('فتح نافذة الطباعة'), 'no print window opens for printing anymore — the label must not promise one');
  // Standalone print path (Ahmed 2026-12-03 23:53 EET — print dialog
  // confirmed dead in the PWA webview): NO window opens. A real PDF is
  // generated from the on-screen sheet and shared/downloaded; a cancelled
  // share sheet is silent, a real failure alerts. Never a silent bare
  // window.print() fallback (a no-op in the webview).
  const pdfHandler = src.slice(src.indexOf('const handleRosterPrintPdf'), src.indexOf('const handleRosterDownloadImage'));
  const pdfStandalone = pdfHandler.slice(
    pdfHandler.indexOf('if (isStandalone)'),
    pdfHandler.lastIndexOf('window.print()'),
  );
  assert.ok(pdfStandalone.includes('downloadRosterPdf('), 'standalone print generates a real PDF');
  assert.ok(pdfStandalone.includes('rosterPdfFileName(selectedClinic, formatLocalDate())'), 'PDF file name carries clinic + date');
  assert.ok(pdfStandalone.includes("outcome === 'cancelled'"), 'a cancelled share sheet is silent');
  assert.ok(pdfStandalone.includes('تعذر تجهيز ملف PDF'), 'a real PDF failure alerts');
  assert.ok(pdfStandalone.includes('setRosterPdfBusy'), 'PDF generation shows a busy state');
  assert.ok(!pdfStandalone.includes('openRosterWindow'), 'no window opens for printing in standalone');
  assert.ok(!pdfStandalone.includes('window.print()'), 'no silent window.print() fallback in the standalone branch');
  assert.ok(pdfHandler.includes('window.print()'), 'browser tabs keep the in-page print path');
  // «فتح» failure: standalone alerts, browser tabs keep the in-page print fallback.
  const openHandler = src.slice(src.indexOf('const handleRosterOpen'), src.indexOf('const handleRosterPrintPdf'));
  assert.ok(openHandler.includes('تعذّر فتح نافذة الكشف'), 'standalone open failure shows an alert');
  assert.ok(openHandler.includes('window.print()'), 'browser-tab open failure still falls back to in-page print');
});

test('PrintRoster 7: DOM roster header records status filter + search query', () => {
  const src = read(DASH);
  assert.ok(
    src.includes('getRosterStatusFilterLabel(selectedStatus)'),
    'in-page roster header shows the active status filter',
  );
  assert.ok(src.includes('بحث:'), 'in-page roster header shows the active search query');
  assert.ok(src.includes("selectedStatus !== 'ALL'"), 'status row only when a status filter is active');
  assert.ok(src.includes("searchQuery.trim() !== ''"), 'search row only when a query is typed');
});

test('PrintRoster 8: print CSS keeps the fallback in-page roster visible', () => {
  const css = read('app/globals.css');
  assert.ok(css.includes('.printable-roster-sheet'), 'roster print rules exist');
  assert.ok(
    css.includes('.printable-roster-sheet,') && css.includes('visibility: visible !important'),
    'roster (and its children) are made visible in print',
  );
  assert.ok(css.includes('display: block !important'), 'roster is displayed in print despite the hidden class');
  assert.ok(css.includes('.printable-roster-sheet thead'), 'table header repeats across printed pages');
});

// Ahmed 2026-12-03 22:33 EET: «بيفتح صفحة الكشف بس مفيش زر غلق او طباعة
// عاوز من الاول بيختار فتح او تحميل وطباعة pdf او تحميل كصورة» — the opened
// window had no close/print buttons, and there was no up-front choice. The
// print button now opens a menu with three actions, and the opened window
// carries its own toolbar (close + print, hidden on paper).

test('PrintRoster 9: the print button opens a choice menu with the three actions', () => {
  const src = read(DASH);
  assert.ok(src.includes('rosterMenuOpen'), 'menu open state exists');
  assert.ok(src.includes('aria-haspopup="menu"'), 'button announces the menu');
  assert.ok(src.includes('role="menu"'), 'menu has the menu role');
  assert.ok(src.includes('role="menuitem"'), 'menu items have the menuitem role');
  assert.ok(src.includes('handleRosterOpen'), 'open action exists');
  assert.ok(src.includes('handleRosterPrintPdf'), 'print-PDF action exists');
  assert.ok(src.includes('handleRosterDownloadImage'), 'download-as-image action exists');
  assert.ok(src.includes('>فتح<'), 'open choice is offered');
  assert.ok(src.includes("'طباعة PDF'"), 'print-PDF choice is offered');
  assert.ok(src.includes("'جارٍ تجهيز ملف PDF…'"), 'PDF choice shows a busy state while generating');
  assert.ok(src.includes('disabled={rosterPdfBusy}'), 'PDF choice is disabled while generating');
  assert.ok(src.includes("'تحميل كصورة'"), 'download-as-image choice is offered (busy-state label)');
  assert.ok(src.includes('onClick={handleRosterOpen}'), 'open choice is wired');
  assert.ok(src.includes('onClick={handleRosterPrintPdf}'), 'print-PDF choice is wired');
  assert.ok(src.includes('onClick={handleRosterDownloadImage}'), 'download choice is wired');
  assert.ok(src.includes('ChevronDown'), 'button signals a menu');
  assert.ok(!src.includes('onClick={handlePrintRoster}'), 'the old single-action handler is gone');
  assert.ok(!src.includes('const handlePrintRoster'), 'the old single-action handler is gone');
});

test('PrintRoster 10: the opened roster window has a close + print toolbar that is hidden in print', () => {
  const html = buildRosterPrintHtml(audiologyApts, meta());
  assert.ok(html.includes('roster-toolbar'), 'toolbar is in the document');
  assert.ok(html.includes('data-roster-action="close"'), 'close button is in the toolbar');
  assert.ok(html.includes('data-roster-action="print"'), 'print button is in the toolbar');
  assert.ok(html.includes('>إغلاق<'), 'close button label');
  assert.ok(html.includes('>طباعة<'), 'print button label');
  assert.ok(html.includes('@media print'), 'print rules exist');
  assert.ok(
    html.includes('.roster-toolbar') && html.includes('display: none !important'),
    'toolbar is hidden in the printout',
  );
  assert.ok(html.includes('window.close()'), 'close button closes the window');
  assert.ok(html.includes('window.print()'), 'print button prints the window');
  assert.equal(
    html.split('<script').length - 1,
    1,
    'exactly one script block (the toolbar wiring) — no user data in scripts',
  );
  assert.ok(
    html.indexOf('<div class="roster-toolbar">') < html.indexOf('<div class="roster-header">'),
    'toolbar markup sits above the roster, not inside the printed sheet',
  );
});

test('PrintRoster 11: download-as-image produces a PNG download from the on-screen sheet', () => {
  assert.equal(
    rosterImageFileName('ALL', '2026-12-14'),
    'BSCH-Roster-ALL-2026-12-14.png',
    'file name carries clinic + date',
  );
  assert.equal(
    rosterImageFileName('clinic a/x', '2026/12/14'),
    'BSCH-Roster-clinicax-20261214.png',
    'file name is sanitised to a safe download name',
  );
  assert.equal(
    rosterImageFileName('', ''),
    'BSCH-Roster-ALL-roster.png',
    'empty inputs fall back safely',
  );

  const src = read(DASH);
  assert.ok(src.includes('id="printable-roster-sheet"'), 'sheet has a stable id for capture');
  assert.ok(
    src.includes("document.getElementById('printable-roster-sheet')"),
    'image action captures the on-screen roster sheet',
  );
  assert.ok(
    src.includes('downloadRosterImage(') && src.includes('rosterImageFileName(selectedClinic, formatLocalDate())'),
    'image action downloads with the clinic + date file name',
  );
  assert.ok(src.includes('rosterImageBusy'), 'image action shows a busy state while capturing');
  assert.ok(src.includes("outcome === 'cancelled'"), 'a cancelled iOS share shows no error alert');
});

// Ahmed 2026-12-03 23:09 EET: «زرار الطباعة للكشف مازال مش شغال علي التطبيق
// المثبت» + «تحميل الكشف كصورة مش شغاله ... بيطلع صفحة بيضاء» — two separate
// root causes, both proved in code/library source:
// (1) the auto-print ran from the opener's (PWA) JS context against a
// window in another app/process (Safari tab) and its try/catch swallowed
// the cross-process failure — the opened document must print itself;
// (2) the image capture forced the hidden sheet off-screen (left:
// -10000px, copied onto html-to-image's clone → blank PNG) and delivered
// it as a data: URL, which WebKit ignores `download` for (navigation to a
// blank PNG → blank white page). Capture now clones into a clipped
// wrapper and delivers via toBlob + share/blob-URL.

test('PrintRoster 12: autoPrint documents print themselves; view-only documents do not', () => {
  const auto = buildRosterPrintHtml(audiologyApts, meta(), { autoPrint: true });
  assert.ok(auto.includes("addEventListener('load'"), 'auto-print waits for load when the document is still loading');
  assert.ok(auto.includes("document.readyState === 'complete'"), 'auto-print also fires if the document already loaded');
  assert.ok(auto.includes('var printed = false'), 'printed guard prevents a double dialog');
  assert.ok(auto.includes("setTimeout(function () { window.print(); }, 300)"), 'the document prints itself after a short delay');
  assert.ok(auto.includes('roster-toolbar'), 'toolbar still present in the auto-print document');
  assert.equal(auto.split('<script').length - 1, 1, 'still exactly one script block with auto-print merged in');

  const view = buildRosterPrintHtml(audiologyApts, meta());
  assert.ok(!view.includes('var printed = false'), 'view-only document has no self-print guard');
  assert.ok(!view.includes("document.readyState === 'complete'"), 'view-only document has no self-print block');
  assert.ok(!view.includes("setTimeout(function () { window.print(); }, 300)"), 'view-only document never prints by itself');
  assert.equal(view.split('<script').length - 1, 1, 'still exactly one script block without auto-print');
  assert.ok(view.includes('roster-toolbar'), 'toolbar still present in the view-only document');
});

test('PrintRoster 13: image capture never moves the sheet off-screen and never builds a data URL', () => {
  const lib = read('lib/printRoster.ts');
  assert.ok(lib.includes("await import('html-to-image')"), 'capture reuses html-to-image (no new library)');
  assert.ok(lib.includes('toBlob('), 'capture produces a Blob, not a data URL');
  assert.ok(!lib.includes('toPng(sheetElement'), 'no toPng capture of the sheet');
  assert.ok(!lib.includes("'-10000px'"), 'nothing is ever positioned 10000px off-screen');
  assert.ok(!lib.includes('sheetElement.style.'), "the live sheet's inline styles are never mutated");
  assert.ok(lib.includes('cloneNode(true)'), 'the sheet is cloned for capture');
  assert.ok(lib.includes('height:0;overflow:hidden'), 'the capture wrapper is clipped visually, never off-screen');
  assert.ok(lib.includes('wrapper.remove()'), 'the temporary wrapper is removed after capture');
  assert.ok(lib.includes('} finally {'), 'the wrapper is removed even when capture fails');
  assert.ok(lib.includes('navigator.share'), 'iOS delivery uses the native share sheet');
  assert.ok(lib.includes('canShare'), 'share is only used when the platform accepts files');
  assert.ok(lib.includes('URL.createObjectURL'), 'non-iOS delivery uses a blob URL');
  assert.ok(lib.includes('document.body.appendChild(link)'), 'the download anchor is appended to the body before clicking');
  assert.ok(lib.includes('URL.revokeObjectURL'), 'the blob URL is revoked after the download starts');
  assert.ok(lib.includes('document.fonts'), 'capture waits for web fonts (Arabic shaping)');
});

test('PrintRoster 14: isIOSDevice detects iOS (incl. iPadOS) and downloadRosterImage still rejects a detached sheet', async () => {
  assert.equal(
    isIOSDevice(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15',
      'iPhone',
      5,
    ),
    true,
    'iPhone user agent is iOS',
  );
  assert.equal(
    isIOSDevice(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      'MacIntel',
      5,
    ),
    true,
    'iPadOS reporting MacIntel with touch points is iOS',
  );
  assert.equal(
    isIOSDevice(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      'MacIntel',
      0,
    ),
    false,
    'a real Mac without touch points is not iOS',
  );
  assert.equal(
    isIOSDevice(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Win32',
      0,
    ),
    false,
    'Windows Chrome is not iOS',
  );
  assert.equal(
    isIOSDevice(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      'Linux armv8l',
      5,
    ),
    false,
    'Android is not iOS',
  );

  await assert.rejects(
    () => downloadRosterImage({ isConnected: false } as unknown as HTMLElement, 'x.png'),
    /الكشف غير ظاهر/,
    'detached sheet is rejected before any capture',
  );
});

// Ahmed 2026-12-03 23:46 EET: «عاوز منك بردو تشيل الدور من الكشف رتبهم
// بترتيب الحجز بس مش عاوز صف الدور» — remove the turn column from the
// roster; rows stay in booking order only, no turn column.
// Booking order is by construction, not by a sort in the builder: the
// booking RPC assigns queue_number sequentially per clinic+date
// (MAX(queue_number) + 1), the staff list API returns appointment_date
// ASC, queue_number ASC, and displayedAppointments only filters that
// list. The builder renders the array exactly in the order it is given
// (proved below), so the printed rows are in booking order.

test('PrintRoster 15: no turn column — 6 columns, no turn values, rows in booking order', () => {
  const html = buildRosterPrintHtml(audiologyApts, meta());
  const thead = html.slice(html.indexOf('<thead>'), html.indexOf('</thead>'));
  assert.equal(
    (thead.match(/<th[\s>]/g) || []).length,
    6,
    'the printed table has 6 columns (was 7)',
  );
  assert.ok(!thead.includes('م / الدور'), 'no turn column header');
  assert.ok(!thead.includes('الدور'), 'no turn wording in the header at all');
  for (const label of ['اسم الطفل / المريض', 'السن', 'رقم الهاتف', 'العيادة / الخدمة', 'الحالة', 'ملاحظات الكشف / توقيع الطبيب']) {
    assert.ok(thead.includes(label), `column kept: ${label}`);
  }
  const tbody = html.slice(html.indexOf('<tbody>'), html.indexOf('</tbody>'));
  assert.equal(
    (tbody.match(/<td[\s>]/g) || []).length,
    12,
    '2 rows × 6 cells — no turn cell in any row',
  );
  assert.ok(!/>#\d+</.test(tbody), 'no turn values rendered in the rows (turn cells were `#N`)');
  // Booking order: the fixtures are in booking order (queue 1 then 2) and
  // the rows come out in that same order.
  assert.ok(
    html.indexOf('أحمد محمد') < html.indexOf('سارة علي'),
    'rows appear in booking order (first booking first)',
  );
  // The builder never re-sorts: it renders exactly the order it is given.
  // (The given order is booking order from the server — see the module
  // doc comment — so screen and print can never disagree.)
  const shuffled = [
    apt({ id: 'c3', patientName: 'منى حسن', phoneNumber: '01011111111', status: 'CONFIRMED', queueNumber: 3 }),
    apt({ id: 'c1', patientName: 'أحمد محمد', phoneNumber: '01012345678', status: 'CONFIRMED', queueNumber: 1 }),
    apt({ id: 'c2', patientName: 'سارة علي', phoneNumber: '01098765432', status: 'CONFIRMED', queueNumber: 2 }),
  ];
  const shuffledHtml = buildRosterPrintHtml(shuffled, meta());
  assert.ok(
    shuffledHtml.indexOf('منى حسن') < shuffledHtml.indexOf('أحمد محمد') &&
      shuffledHtml.indexOf('أحمد محمد') < shuffledHtml.indexOf('سارة علي'),
    'the builder preserves the given order (no internal re-sort)',
  );
  const shuffledTbody = shuffledHtml.slice(shuffledHtml.indexOf('<tbody>'), shuffledHtml.indexOf('</tbody>'));
  assert.ok(!/>#\d+</.test(shuffledTbody), 'still no turn values even when queue numbers exist on the data');
});

test('PrintRoster 16: the on-screen roster lost the turn too — cards, desktop table, printable sheet', () => {
  const src = read(DASH);
  // Printable sheet (in-page, print-only): no turn column header or cell.
  assert.ok(!src.includes('م / الدور'), 'printable sheet has no turn column header');
  assert.ok(!src.includes('#{apt.queueNumber || idx + 1}'), 'printable sheet has no turn cell');
  // Desktop table: the turn badge is gone, the reference code stays, and
  // the header is now just «الكود» (the code, not the turn).
  assert.ok(!src.includes('الدور / الكود'), 'desktop header no longer says turn/code');
  assert.ok(src.includes('>الكود</th>'), 'desktop header is now just the booking code');
  // Mobile cards + desktop table: no «دور #N» badge anywhere in the roster.
  assert.ok(!src.includes('دور #{apt.queueNumber}'), 'no turn badge in the on-screen roster');
  // The sheet still renders the same list, in order, with the other columns.
  assert.ok(src.includes('displayedAppointments.map((apt) => ('), 'printable sheet still maps the on-screen list');
  assert.ok(src.includes('إجمالي الحالات:'), 'roster total still in the sheet header');
  // Scope guard — the turn is gone ONLY from the roster. The live call
  // flow still calls patients by turn number, and transfer still shows
  // the current turn: those were not asked to change.
  assert.ok(src.includes('دور #${data.appointment.queueNumber'), 'live call-out still announces the turn number');
  assert.ok(src.includes('رقم الدور الحالي'), 'transfer dialog still shows the current turn');
});

// Ahmed 2026-12-03 23:53 EET: the print dialog is CONFIRMED dead in the
// installed PWA — the roster opens, the toolbar «طباعة» inside it does
// nothing, and the auto-print dialog never appears, because the opened
// window lives in the PWA webview where window.print() is a no-op. «تحميل
// كصورة» works. So «طباعة PDF» in standalone now generates a REAL PDF
// (raster, receipt-style) and shares/downloads it instead of opening a
// window; the opened window's toolbar does the same from inside the
// window, using the vendored libraries in public/vendor/.

const ONE_PX_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('PrintRoster 17: roster PDF — file name, one A4 page assembly, no turn column in the capture', async () => {
  assert.equal(
    rosterPdfFileName('ALL', '2026-12-14'),
    'BSCH-Roster-ALL-2026-12-14.pdf',
    'PDF file name carries clinic + date',
  );
  assert.equal(
    rosterPdfFileName('clinic a/x', '2026/12/14'),
    'BSCH-Roster-clinicax-20261214.pdf',
    'PDF file name is sanitised to a safe download name',
  );
  assert.equal(
    rosterPdfFileName('', ''),
    'BSCH-Roster-ALL-roster.pdf',
    'empty inputs fall back safely',
  );

  // The assembly is pure (image in, PDF blob out) and runs in Node —
  // jsPDF ships a node build. One 1×1 px image stands in for the roster
  // capture here; the real capture is verified in the mock render.
  const blob = await rosterPdfFromImage(ONE_PX_PNG, 1, 1);
  assert.equal(blob.type, 'application/pdf', 'output is a PDF blob');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const text = Buffer.from(bytes).toString('latin1');
  assert.ok(text.startsWith('%PDF-'), 'output starts with the PDF header');
  assert.ok(/MediaBox \[0 0 595\.2\d* 841\.8\d*\]/.test(text), 'the page is A4 (210 x 297 mm)');
  assert.ok(text.includes('/Type /Page'), 'the PDF has a page object');
  assert.ok(blob.size > 500, 'the PDF is non-trivially sized');

  await assert.rejects(
    () => rosterPdfFromImage(ONE_PX_PNG, 0, 0),
    /تعذر قراءة صورة الكشف/,
    'zero-size captures are rejected instead of producing a broken PDF',
  );

  // The PDF is built from the roster sheet — the same sheet the image
  // download captures — which has no turn column (tests 15/16), so the
  // PDF cannot contain one either. Pin the wiring, not just the claim.
  const lib = read('lib/printRoster.ts');
  assert.ok(lib.includes('export async function createRosterPdf'), 'PDF builder exists');
  assert.ok(lib.includes('withRosterSheetClone'), 'PDF capture reuses the shared sheet clone');
  assert.ok(lib.includes('toPng(clone,'), 'PDF capture rasterises the clone (same as the image path)');
  assert.ok(lib.includes('rosterPdfFromImage(png,'), 'PDF builder assembles through the shared fit-to-one-page path');
  assert.ok(lib.includes("new File([blob], fileName, { type: 'application/pdf' })"), 'PDF is delivered as a .pdf file');
});

test('PrintRoster 18: the opened window’s toolbar «طباعة» builds the PDF itself (vendored libs, lazy load)', () => {
  const html = buildRosterPrintHtml(audiologyApts, meta());
  // The roster content is wrapped in a capture target; the toolbar sits
  // OUTSIDE it, so it never appears in the PDF.
  assert.ok(html.includes('id="roster-print-sheet"'), 'capture target exists in the opened document');
  assert.ok(html.includes('data-pdf-filename="BSCH-Roster.pdf"'), 'default PDF file name when the dashboard passes none');
  assert.ok(
    html.indexOf('<div class="roster-toolbar">') < html.indexOf('<div id="roster-print-sheet"'),
    'toolbar markup sits above the sheet, outside the capture target',
  );
  const withName = buildRosterPrintHtml(audiologyApts, meta(), { pdfFileName: 'BSCH-Roster-ALL-2026-12-14.pdf' });
  assert.ok(
    withName.includes('data-pdf-filename="BSCH-Roster-ALL-2026-12-14.pdf"'),
    'the dashboard-passed file name reaches the opened document',
  );
  // The toolbar button builds a PDF in-window; it never calls bare
  // window.print() as its action (that is the dead path). window.print()
  // remains only as the fallback when the vendor libs fail to load.
  assert.ok(html.includes('downloadRosterPdfFromWindow'), 'toolbar PDF function exists in the document');
  assert.ok(html.includes("loadVendorScript('/vendor/jspdf.umd.min.js')"), 'jsPDF loads lazily from the same origin');
  assert.ok(html.includes("loadVendorScript('/vendor/html-to-image.js')"), 'html-to-image loads lazily from the same origin');
  assert.ok(html.includes('window.jspdf.jsPDF'), 'PDF is built with the vendored jsPDF');
  assert.ok(html.includes('window.htmlToImage.toPng'), 'capture uses the vendored html-to-image');
  assert.ok(html.includes('navigator.share'), 'iOS delivery uses the native share sheet');
  assert.ok(html.includes('URL.createObjectURL'), 'non-iOS delivery uses a blob URL, never a data: URL');
  assert.ok(html.includes('roster-page-0'), 'the PDF image is drawn once (fit-to-one-page, no slicing)');
  assert.ok(html.includes('format: \'a4\''), 'the in-window PDF is A4');
  assert.equal(
    html.split('<script').length - 1,
    1,
    'still exactly one inline script block — the vendor libs load lazily, no extra script tags',
  );

  // The vendored libraries the toolbar depends on must actually exist
  // (and be the UMD builds that expose window globals).
  const vendorDir = 'public/vendor';
  assert.ok(fs.existsSync(path.join(process.cwd(), vendorDir, 'jspdf.umd.min.js')), 'vendored jsPDF exists');
  assert.ok(fs.existsSync(path.join(process.cwd(), vendorDir, 'html-to-image.js')), 'vendored html-to-image exists');
  const jspdf = read(`${vendorDir}/jspdf.umd.min.js`);
  assert.ok(jspdf.includes('globalThis'), 'vendored jsPDF is the UMD build (window.jspdf)');
  assert.ok(jspdf.includes('.jspdf='), 'vendored jsPDF exposes the jspdf global');
  const hti = read(`${vendorDir}/html-to-image.js`);
  assert.ok(hti.includes('.htmlToImage='), 'vendored html-to-image exposes the htmlToImage global');
  assert.ok(
    fs.existsSync(path.join(process.cwd(), vendorDir, 'README.md')),
    'the vendor directory documents why the files exist',
  );
});

test('PrintRoster 19: dashboard-side PDF delivery — share on iOS, blob download elsewhere, never a data: URL', () => {
  const lib = read('lib/printRoster.ts');
  assert.ok(lib.includes('export async function downloadRosterPdf'), 'PDF delivery entry point exists');
  assert.ok(lib.includes('createRosterPdf(sheetElement)'), 'delivery generates the PDF from the sheet');
  assert.ok(lib.includes('deliverRosterFile'), 'image and PDF share one delivery helper');
  assert.ok(
    lib.includes("return deliverRosterFile(new File([blob], fileName, { type: 'application/pdf' }), 'كشف العيادة اليومي')"),
    'PDF delivery uses the shared helper with the PDF mime type',
  );
  assert.ok(lib.includes("return deliverRosterFile(new File([blob], fileName, { type: 'image/png' }), 'كشف العيادة اليومي')"), 'image delivery still uses the shared helper');
  assert.ok(!lib.includes("link.href = 'data:"), 'no data: URL is ever used as a download href');
  assert.ok(!lib.includes('href = `data:'), 'no data: URL template is ever used as a download href');
  assert.ok(lib.includes("error.name === 'AbortError'"), 'a cancelled share returns cancelled, not an error');
  assert.ok(lib.includes("typeof navigator.canShare === 'function'"), 'share is only used when the platform accepts files');

  const src = read(DASH);
  assert.ok(src.includes("downloadRosterPdf,"), 'dashboard imports the PDF delivery');
  assert.ok(src.includes("rosterPdfFileName }"), 'dashboard imports the PDF file name helper');
  assert.ok(src.includes('rosterPdfBusy'), 'dashboard tracks the PDF busy state');
});

test('PrintRoster 20: roster header logo is the circular BSCH logo and loads eagerly in all three outputs', () => {
  const lib = read('lib/printRoster.ts');
  const src = read(DASH);

  // Printed document: the <img> is driven by meta.logoUrl (never a
  // hard-coded file) and marked eager so it starts loading on parse.
  assert.ok(
    lib.includes('<img src="${escapeHtml(meta.logoUrl)}"') &&
      lib.includes('loading="eager"'),
    'print document renders the logo from meta.logoUrl, eager',
  );
  assert.ok(
    lib.includes('/bsch-logo.jpg'),
    'printRoster documents the circular BSCH logo as the roster logo',
  );

  // Dashboard: the document gets the circular logo's absolute URL.
  assert.ok(
    src.includes('logoUrl: `${window.location.origin}/bsch-logo.jpg`'),
    'dashboard passes the circular BSCH logo URL to the print document',
  );

  // Printable (on-screen) sheet: the header image is the circular logo
  // AND eager — `priority`, like the receipt's logo. The sheet is
  // `hidden` on screen, so a lazy image in it never fetches at all;
  // that is why the logo was missing from print AND image (2026-12-04).
  const sheetStart = src.indexOf('PRINTABLE CLINIC EXAMINATION ROSTER');
  assert.ok(sheetStart !== -1, 'printable roster sheet exists in the dashboard');
  const sheetSegment = src.slice(sheetStart, src.indexOf('كشف حضور ومواعيد المرضى اليومي', sheetStart));
  assert.ok(sheetSegment.includes('src="/bsch-logo.jpg"'), 'printable sheet header uses the circular BSCH logo');
  assert.ok(sheetSegment.includes('priority'), 'printable sheet header image loads eagerly (priority)');
  assert.ok(!sheetSegment.includes('/logo-main.png'), 'printable sheet no longer uses the full lockup');

  // Scope: the only remaining /logo-main.png in the dashboard is the
  // visible top staff header (on-screen chrome, already priority, not a
  // roster output) — it is deliberately untouched.
  assert.strictEqual((src.match(/\/logo-main\.png/g) || []).length, 1, 'exactly one logo-main.png use remains (top header)');

  // Capture (image + PDF) waits for the sheet's images before cloning,
  // so the clone inherits loaded logo data instead of a blank frame.
  assert.ok(lib.includes('function waitForSheetImages'), 'image-wait helper exists');
  assert.ok(lib.includes('await waitForSheetImages(sheetElement)'), 'capture waits for the sheet images before cloning');
  assert.ok(lib.includes("sheetElement.querySelectorAll('img')"), 'the wait covers the sheet images');
  assert.ok(lib.includes('img.complete'), 'the wait checks image completion');

  // Fresh-window self-print waits for its images too (load event alone
  // does not guarantee the logo rendered before the dialog).
  assert.ok(lib.includes('document.images'), 'auto-print checks the document images');
  assert.ok(lib.includes('setTimeout(firePrint, 3000)'), 'auto-print image wait is capped so it can never hang');
});

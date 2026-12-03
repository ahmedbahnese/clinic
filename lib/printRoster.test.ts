import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildRosterPrintHtml,
  getRosterStatusFilterLabel,
  escapeHtml,
  rosterImageFileName,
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
    logoUrl: 'https://www.bsch-clinic.com/logo-main.png',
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
  assert.ok(html.includes('#1') && html.includes('#2'), 'queue numbers shown');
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

test('PrintRoster 6: the opened document prints itself — no cross-window print calls from the PWA', () => {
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
  assert.ok(docBuilder.includes('{ autoPrint }'), 'autoPrint is passed into buildRosterPrintHtml');
  assert.ok(src.includes('printWindow.document.write(html)'), 'roster HTML written into the new window');
  assert.ok(src.includes('printWindow.document.close()'), 'new document closed before printing');
  assert.ok(!src.includes('printWindow.print()'), 'no cross-window print() call from the opener (silently fails across processes)');
  assert.ok(!src.includes('printWindow.onload'), 'no cross-window onload assignment');
  assert.ok(!src.includes('printWindow.focus()'), 'no cross-window focus() call');
  assert.ok(src.includes("if (!printWindow)"), 'popup-blocked case is handled');
  assert.ok(src.includes('handleRosterPrintPdf'), 'print-PDF action exists');
  assert.ok(src.includes("window.matchMedia('(display-mode: standalone)')"), 'standalone detection via display-mode');
  assert.ok(src.includes('standalone?: boolean'), 'standalone detection via navigator.standalone');
  assert.ok(src.includes("isStandalone ? 'فتح نافذة الطباعة' : 'طباعة الكشف'"), 'button label tells standalone users a print window opens');
  // Standalone failure path: an alert, never a silent bare window.print() fallback.
  const pdfHandler = src.slice(src.indexOf('const handleRosterPrintPdf'), src.indexOf('const handleRosterDownloadImage'));
  const pdfStandalone = pdfHandler.slice(
    pdfHandler.indexOf('if (isStandalone)'),
    pdfHandler.indexOf('return;', pdfHandler.indexOf('if (isStandalone)')),
  );
  assert.ok(pdfStandalone.includes('alert('), 'standalone print failure shows an alert');
  assert.ok(pdfStandalone.includes('تعذّر فتح نافذة الطباعة'), 'alert text names the print window');
  assert.ok(!pdfStandalone.includes('window.print()'), 'no silent window.print() fallback in the standalone branch');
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
  assert.ok(src.includes('>طباعة PDF<'), 'print-PDF choice is offered');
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

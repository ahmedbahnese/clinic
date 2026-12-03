import { toPng } from 'html-to-image';

const PDF_PAGE_WIDTH_MM = 210;
const PDF_PAGE_HEIGHT_MM = 297;
const PDF_MARGIN_MM = 12.5;
const PDF_CONTENT_WIDTH_MM = PDF_PAGE_WIDTH_MM - PDF_MARGIN_MM * 2;
const PDF_CONTENT_HEIGHT_MM = PDF_PAGE_HEIGHT_MM - PDF_MARGIN_MM * 2;
const EXPORT_CAPTURE_WIDTH = 720;

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('تعذر تجهيز صورة الإيصال لإنشاء PDF.'));
    image.src = dataUrl;
  });
}

/**
 * Captures the receipt as a PNG data URL in the professional print layout
 * (the .receipt-pdf-compact ruleset) — the SAME layout the generated PDF
 * embeds and the browser-print PDF renders: teal header band, two-column
 * grid, footer with signature/stamp. This is the single capture path for
 * both the PDF (createReceiptPdf below) and the downloaded PNG image
 * (ReceiptCard.createReceiptBlob), so the three outputs can never drift
 * apart — the PNG is pixel-for-pixel the image embedded in the PDF.
 *
 * Two defects of the old capture code are fixed here (kept from
 * createReceiptPdf):
 * 1. The old slice loop emitted one PDF page per 272 mm of image height, so
 *    a normal full receipt was 2 pages and slices could cut a text line
 *    mid-glyph. The loop is gone; the image is drawn once, centred.
 * 2. The old capture height was measured at the live (phone-narrow,
 *    single-column) width and then scaled up to 720 px, although the clone
 *    is rendered at 720 px (two-column layout, much shorter). The canvas was
 *    therefore mostly blank white space below the receipt — and the slice
 *    loop turned that blank space into extra pages. The height is now
 *    measured at the capture width itself (see below).
 */
export async function captureReceiptImage(receiptElement: HTMLElement): Promise<string> {
  if (!receiptElement.isConnected) {
    throw new Error('الإيصال غير ظاهر حاليًا. أعد فتح الإيصال ثم حاول مرة أخرى.');
  }

  // Compact the receipt for capture (print sizing). Removed in `finally`
  // even if the capture fails, so the on-screen receipt is never left compacted.
  receiptElement.classList.add('receipt-pdf-compact');
  try {
    // Measure at the capture width: the clone is rendered at 720 px
    // (two-column layout), but the live element may be phone-narrow
    // (single column, much taller). Setting and restoring the width
    // synchronously in one task forces the reflow for the measurement
    // without any paint in between, so the user never sees the widened
    // receipt. The +8 px guards against sub-pixel rounding clipping the
    // bottom border of the card.
    const previousWidth = receiptElement.style.width;
    receiptElement.style.width = `${EXPORT_CAPTURE_WIDTH}px`;
    const captureHeight = Math.ceil(
      Math.max(receiptElement.scrollHeight, receiptElement.getBoundingClientRect().height),
    ) + 8;
    receiptElement.style.width = previousWidth;

    return await toPng(receiptElement, {
      cacheBust: true,
      backgroundColor: '#ffffff',
      pixelRatio: 2,
      width: EXPORT_CAPTURE_WIDTH,
      height: captureHeight,
      style: {
        width: `${EXPORT_CAPTURE_WIDTH}px`,
        maxWidth: 'none',
        boxSizing: 'border-box',
        margin: '0',
      },
    });
  } finally {
    receiptElement.classList.remove('receipt-pdf-compact');
  }
}

export async function createReceiptPdf(receiptElement: HTMLElement): Promise<Blob> {
  // One page by construction: the receipt is captured with the compact
  // print sizing (see RECEIPT_PRINT_STYLES in components/ReceiptCard.tsx),
  // and the single image is scaled down only if it is taller than the A4
  // content box. Raster output intentionally preserves the existing Arabic
  // RTL layout, logo and CSS without reimplementing appointment data or
  // sending any patient details to a server.
  const png = await captureReceiptImage(receiptElement);
  const image = await loadImage(png);
  if (!image.naturalWidth || !image.naturalHeight) {
    throw new Error('تعذر قراءة صورة الإيصال الناتجة.');
  }

  const jsPdfModule = await import('jspdf');
  const pdf = new jsPdfModule.jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  // Fit to one page: scale the single image down only if it exceeds the
  // A4 content box, and draw it centred. The compact capture keeps the
  // scale at/near 1 for typical receipts; the scaling guarantees one page
  // even for very long instructions.
  const sourcePixelsPerMm = image.naturalWidth / PDF_CONTENT_WIDTH_MM;
  const imageWidthMm = image.naturalWidth / sourcePixelsPerMm;
  const imageHeightMm = image.naturalHeight / sourcePixelsPerMm;
  const scale = Math.min(
    1,
    PDF_CONTENT_WIDTH_MM / imageWidthMm,
    PDF_CONTENT_HEIGHT_MM / imageHeightMm,
  );
  const renderedWidthMm = imageWidthMm * scale;
  const renderedHeightMm = imageHeightMm * scale;
  const offsetX = PDF_MARGIN_MM + (PDF_CONTENT_WIDTH_MM - renderedWidthMm) / 2;
  const offsetY = PDF_MARGIN_MM + (PDF_CONTENT_HEIGHT_MM - renderedHeightMm) / 2;

  pdf.addImage(
    png,
    'PNG',
    offsetX,
    offsetY,
    renderedWidthMm,
    renderedHeightMm,
    'receipt-page-0',
    'FAST',
  );

  return pdf.output('blob');
}

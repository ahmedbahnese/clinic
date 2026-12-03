'use client';

import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { toBlob } from 'html-to-image';
import {
  Printer,
  Download,
  FileDown,
  Share2,
  FileText,
  Info,
  Clock,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Copy,
  Check,
} from 'lucide-react';
import { Appointment } from '@/types';
import { formatArabicDate } from '@/lib/rules';
import { createReceiptPdf } from '@/lib/receiptPdf';

/**
 * Receipt print/PDF compaction (2026-12-03): Ahmed asked for the receipt PDF
 * to look better and print on ONE A4 page with all fields in screen order.
 * Screen classes stay untouched — these rules only apply in print, or when
 * `.receipt-pdf-compact` is toggled for the html-to-image capture
 * (see lib/receiptPdf.ts). Scoped under `#printable-receipt` (ID specificity
 * 1,0,0) so they beat the globals dark-mode remaps (0,2,1) without touching
 * globals.css. The `@media print` block and the `.receipt-pdf-compact`
 * block carry the SAME values — keep them in sync (lib/receiptPdfPrint.test.ts
 * asserts both contain the key values).
 *
 * Why this is needed: the receipt prints at screen sizing (p-6 sm:p-8,
 * space-y-5, dead text-3xs/text-2xs classes from G1 rendering labels at the
 * inherited size), so a full receipt overflows one A4 page and Chrome
 * fragments/clips it; the generated PDF sliced it into pages by design.
 * The compact sizes below bring a worst-case full receipt (all optional
 * fields + 6 documents + 6 instruction paragraphs) to ~184 mm of the
 * 281 mm printable height / 272 mm PDF content height.
 */
const RECEIPT_PRINT_STYLES = `
@media print {
  #printable-receipt { padding: 10px 14px !important; border-radius: 10px !important; font-size: 10pt !important; line-height: 1.3 !important; background: #ffffff !important; color: #163c3a !important; }
  #printable-receipt > * + * { margin-top: 6px !important; }
  #printable-receipt > div { padding-top: 3px !important; padding-bottom: 3px !important; }
  #printable-receipt img { width: 32px !important; height: 32px !important; }
  #printable-receipt h3 { font-size: 12pt !important; line-height: 1.25 !important; }
  #printable-receipt [class*="text-3xs"] { font-size: 8.5pt !important; line-height: 1.3 !important; }
  #printable-receipt [class*="text-2xs"] { font-size: 9pt !important; line-height: 1.35 !important; }
  #printable-receipt [class*="text-[10px]"] { font-size: 7.5pt !important; }
  #printable-receipt > div:first-child [class*="text-xs"] { font-size: 9.5pt !important; }
  #printable-receipt [class*="grid"] { gap: 8px !important; }
  #printable-receipt [class*="bg-teal-50"] { padding: 8px !important; background-color: #e6f4f1 !important; }
  #printable-receipt [class*="bg-emerald-100"] { background-color: #d1fae5 !important; }
  #printable-receipt [class*="bg-red-100"] { background-color: #fee2e2 !important; }
  #printable-receipt [class*="bg-amber-100"] { background-color: #fef3c7 !important; }
  #printable-receipt [class*="bg-blue-100"] { background-color: #dbeafe !important; }
  #printable-receipt [class*="text-[#163C3A]"], #printable-receipt [class*="text-[#124E4A]"], #printable-receipt [class*="text-slate-700"] { color: #163c3a !important; }
  #printable-receipt [class*="text-[#087F78]"] { color: #087f78 !important; }
  #printable-receipt [class*="text-slate-400"], #printable-receipt [class*="text-slate-500"] { color: #64748b !important; }
  #printable-receipt [class*="text-teal-950"] { color: #042f2e !important; }
  #printable-receipt [class*="border-"] { border-color: #cbd5e1 !important; }
}
#printable-receipt.receipt-pdf-compact { padding: 10px 14px !important; border-radius: 10px !important; font-size: 10pt !important; line-height: 1.3 !important; background: #ffffff !important; color: #163c3a !important; }
#printable-receipt.receipt-pdf-compact > * + * { margin-top: 6px !important; }
#printable-receipt.receipt-pdf-compact > div { padding-top: 3px !important; padding-bottom: 3px !important; }
#printable-receipt.receipt-pdf-compact img { width: 32px !important; height: 32px !important; }
#printable-receipt.receipt-pdf-compact h3 { font-size: 12pt !important; line-height: 1.25 !important; }
#printable-receipt.receipt-pdf-compact [class*="text-3xs"] { font-size: 8.5pt !important; line-height: 1.3 !important; }
#printable-receipt.receipt-pdf-compact [class*="text-2xs"] { font-size: 9pt !important; line-height: 1.35 !important; }
#printable-receipt.receipt-pdf-compact [class*="text-[10px]"] { font-size: 7.5pt !important; }
#printable-receipt.receipt-pdf-compact > div:first-child [class*="text-xs"] { font-size: 9.5pt !important; }
#printable-receipt.receipt-pdf-compact [class*="grid"] { gap: 8px !important; }
#printable-receipt.receipt-pdf-compact [class*="bg-teal-50"] { padding: 8px !important; background-color: #e6f4f1 !important; }
#printable-receipt.receipt-pdf-compact [class*="bg-emerald-100"] { background-color: #d1fae5 !important; }
#printable-receipt.receipt-pdf-compact [class*="bg-red-100"] { background-color: #fee2e2 !important; }
#printable-receipt.receipt-pdf-compact [class*="bg-amber-100"] { background-color: #fef3c7 !important; }
#printable-receipt.receipt-pdf-compact [class*="bg-blue-100"] { background-color: #dbeafe !important; }
#printable-receipt.receipt-pdf-compact [class*="text-[#163C3A]"], #printable-receipt.receipt-pdf-compact [class*="text-[#124E4A]"], #printable-receipt.receipt-pdf-compact [class*="text-slate-700"] { color: #163c3a !important; }
#printable-receipt.receipt-pdf-compact [class*="text-[#087F78]"] { color: #087f78 !important; }
#printable-receipt.receipt-pdf-compact [class*="text-slate-400"], #printable-receipt.receipt-pdf-compact [class*="text-slate-500"] { color: #64748b !important; }
#printable-receipt.receipt-pdf-compact [class*="text-teal-950"] { color: #042f2e !important; }
#printable-receipt.receipt-pdf-compact [class*="border-"] { border-color: #cbd5e1 !important; }
`;

export interface ReceiptCardProps {
  appointment: Appointment;
  phoneQuery?: string;
  canCancel?: boolean;
  onCancelRequest?: () => void;
  extraActions?: React.ReactNode;
}

export default function ReceiptCard({
  appointment,
  phoneQuery,
  canCancel = false,
  onCancelRequest,
  extraActions,
}: ReceiptCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [downloadingImage, setDownloadingImage] = useState(false);
  const [creatingPdf, setCreatingPdf] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [exportMessage, setExportMessage] = useState('');
  const [preparedPdfUrl, setPreparedPdfUrl] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const waitForReceiptImages = async () => {
    if (!cardRef.current) return;
    await Promise.all(
      Array.from(cardRef.current.querySelectorAll('img')).map(async (image) => {
        if (image.complete) return;
        await new Promise<void>((resolve) => {
          image.addEventListener('load', () => resolve(), { once: true });
          image.addEventListener('error', () => resolve(), { once: true });
        });
      })
    );
    if (document.fonts?.ready) await document.fonts.ready;
  };

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches
      || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    setIsStandalone(standalone);
  }, []);

  useEffect(() => () => {
    if (preparedPdfUrl) URL.revokeObjectURL(preparedPdfUrl);
  }, [preparedPdfUrl]);

  const handlePdfExport = async () => {
    if (!cardRef.current || creatingPdf) return;
    setCreatingPdf(true);
    setExportMessage('');
    setPreparedPdfUrl(null);
    try {
      await waitForReceiptImages();
      const blob = await createReceiptPdf(cardRef.current);
      const file = new File([blob], 'BSCH-Receipt.pdf', { type: 'application/pdf' });
      let canShareFiles = false;
      try {
        canShareFiles = typeof navigator.share === 'function'
          && typeof navigator.canShare === 'function'
          && navigator.canShare({ files: [file] });
      } catch {
        canShareFiles = false;
      }

      let shareWasCancelled = false;
      if (canShareFiles) {
        try {
          await navigator.share({
            files: [file],
            title: 'إيصال حجز مستشفى الأطفال التخصصي',
          });
          setExportMessage('تم فتح خيارات المشاركة؛ اختر الطباعة أو حفظ الملف من قائمة الجهاز.');
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') {
            shareWasCancelled = true;
          }
          // If native file sharing is rejected by the platform, fall back to a local PDF.
        }
      }

      setPreparedPdfUrl(URL.createObjectURL(blob));
      setExportMessage(shareWasCancelled
        ? 'أُغلقت قائمة المشاركة. افتح نسخة PDF للطباعة أو المشاركة يدويًا.'
        : 'تم تجهيز PDF على هذا الجهاز. افتح النسخة للطباعة أو المشاركة.');
    } catch (error) {
      console.error('Error generating receipt PDF:', error);
      setExportMessage(error instanceof Error ? error.message : 'تعذر إنشاء PDF. جرّب تنزيل الإيصال كصورة.');
    } finally {
      setCreatingPdf(false);
    }
  };

  // Browser print remains unchanged; installed PWAs use a local PDF print/share path.
  const handlePrint = async () => {
    if (isStandalone) {
      await handlePdfExport();
      return;
    }
    await waitForReceiptImages();
    window.print();
  };

  const createReceiptBlob = async () => {
    if (!cardRef.current) throw new Error('Receipt is not available');
    await waitForReceiptImages();
    const blob = await toBlob(cardRef.current, {
      cacheBust: true,
      backgroundColor: '#ffffff',
      pixelRatio: 2,
      skipFonts: true,
    });
    if (!blob) throw new Error('Receipt image could not be generated');
    return blob;
  };

  const downloadReceiptBlob = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `BSCH-Receipt-${appointment.phoneNumber || phoneQuery || 'booking'}.png`;
    link.href = url;
    link.rel = 'noopener';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  // Save/share image Handler — works with native share sheets and standalone PWAs.
  const handleDownloadImage = async () => {
    if (!cardRef.current) return;
    setDownloadingImage(true);
    try {
      const blob = await createReceiptBlob();
      const file = new File([blob], `BSCH-Receipt-${appointment.phoneNumber || phoneQuery || 'booking'}.png`, { type: 'image/png' });
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `إيصال حجز - ${appointment.patientName}`,
          text: `إيصال حجز عيادة ${appointment.clinicName} بمستشفى الأطفال التخصصي`,
        });
        return;
      }
      downloadReceiptBlob(blob);
    } catch (err) {
      console.error('Error generating receipt image:', err);
      // Fall back to PDF in standalone mode and preserve the browser's print flow.
      if (isStandalone) void handlePdfExport();
      else await handlePrint();
    } finally {
      setDownloadingImage(false);
    }
  };

  // Share Handler
  const handleShare = async () => {
    const sharePhone = appointment.phoneNumber || phoneQuery || '';
    const shareUrl = typeof window !== 'undefined'
      ? `${window.location.origin}/appointments/track?phone=${sharePhone}`
      : '';

    const shareText = `إيصال حجز بمستشفى الأطفال التخصصي بالبحيرة\n• اسم الطفل: ${appointment.patientName}\n• العيادة: ${appointment.clinicName}\n• الخدمة: ${appointment.serviceName || 'كشف واستشارة طبية'}\n• تاريخ الحضور: ${formatArabicDate(appointment.appointmentDate)}`;

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `إيصال حجز - ${appointment.patientName}`,
          text: shareText,
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback to clipboard if share was cancelled or unsupported
      }
    }

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(`${shareText}\n${shareUrl}`);
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2500);
      } catch {
        // Ignore clipboard failure
      }
    }
  };

  const isConfirmed = appointment.status === 'CONFIRMED' || appointment.status === 'CHECKED_IN';
  const isCancelled = appointment.status === 'CANCELLED';
  const isCompleted = appointment.status === 'COMPLETED';

  return (
    <div className="w-full space-y-4">
      {/* The Printable Receipt Card Frame */}
      <div
        ref={cardRef}
        id="printable-receipt"
        className="printable-receipt-card bg-white rounded-3xl border-2 border-teal-600/30 p-6 sm:p-8 space-y-5 shadow-xs relative overflow-hidden"
      >
        {/* Hospital Official Branding Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-200">
          <div className="flex items-center gap-3">
            <Image
              src="/logo-main.png"
              alt="شعار مستشفى الأطفال التخصصي بالبحيرة"
              width={52}
              height={52}
              className="w-11 h-11 sm:w-13 sm:h-13 object-contain shrink-0"
              priority
            />
            <div>
              <h3 className="text-sm sm:text-base font-black text-[#124E4A] leading-tight">
                مستشفى الأطفال التخصصي بالبحيرة
              </h3>
              <p className="text-3xs sm:text-2xs text-slate-500 font-semibold mt-0.5">
                بوابة العيادات الخارجية — إيصال وتذكرة مراجعة الحجز
              </p>
            </div>
          </div>
          <div className="text-left font-mono">
            <span className="text-[10px] text-slate-400 block font-semibold">تاريخ الاستخراج</span>
            <span className="text-xs font-bold text-[#163C3A]">{new Date().toLocaleDateString('ar-EG')}</span>
          </div>
        </div>

        {/* Status Badge Strip */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 pb-4 border-b border-slate-100">
          <div>
            <h4 className="text-xs sm:text-sm font-extrabold text-[#124E4A]">
              بيانات إيصال الحجز الإلكتروني
            </h4>
            <p className="text-3xs sm:text-2xs text-slate-500">
              يرجى إبراز هذا الإيصال عند الحضور لشباك الاستقبال بالعيادات
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isConfirmed ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>حجز مؤكد ومعتمد</span>
              </span>
            ) : isCancelled ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-red-100 text-red-800 border border-red-300">
                <XCircle className="w-3.5 h-3.5 text-red-600" />
                <span>تم إلغاء الحجز</span>
              </span>
            ) : isCompleted ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-blue-100 text-blue-800 border border-blue-300">
                <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
                <span>مكتمل (تم الكشف)</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-amber-100 text-amber-800 border border-amber-300">
                <Clock className="w-3.5 h-3.5 text-amber-600" />
                <span>قيد المراجعة والاعتماد</span>
              </span>
            )}
          </div>
        </div>

        {/* Patient and Clinic Details Grid (Full unmasked details; Guardian NID strictly omitted) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs py-1">
          <div>
            <span className="text-slate-400 block text-3xs font-semibold mb-0.5">اسم الطفل / المريض</span>
            <strong className="text-sm font-extrabold text-[#163C3A] block">
              {appointment.patientName}
            </strong>
          </div>

          <div>
            <span className="text-slate-400 block text-3xs font-semibold mb-0.5">رقم هاتف ولي الأمر المعتمد</span>
            <strong className="text-xs font-mono font-bold text-[#163C3A] block">
              {appointment.phoneNumber || phoneQuery}
            </strong>
          </div>

          {appointment.patientAge && (
            <div>
              <span className="text-slate-400 block text-3xs font-semibold mb-0.5">العمر</span>
              <strong className="text-xs font-bold text-[#163C3A] block">
                {appointment.patientAge}
              </strong>
            </div>
          )}

          {appointment.patientAddress && (
            <div>
              <span className="text-slate-400 block text-3xs font-semibold mb-0.5">العنوان المسجل</span>
              <strong className="text-xs font-bold text-[#163C3A] block">
                {appointment.patientAddress}
              </strong>
            </div>
          )}

          <div>
            <span className="text-slate-400 block text-3xs font-semibold mb-0.5">العيادة التخصصية</span>
            <strong className="text-xs font-bold text-[#087F78] block">
              {appointment.clinicName}
            </strong>
          </div>

          <div>
            <span className="text-slate-400 block text-3xs font-semibold mb-0.5">الخدمة أو الفحص المطلوب</span>
            <strong className="text-xs font-bold text-[#163C3A] block">
              {appointment.serviceName || 'كشف واستشارة طبية'}
            </strong>
          </div>

          <div className="sm:col-span-2 p-3.5 rounded-2xl bg-teal-50/70 border border-teal-100">
            <span className="text-3xs font-bold text-[#087F78] block mb-0.5">تاريخ وموعد الحضور</span>
            <p className="text-xs sm:text-sm font-bold text-[#124E4A]">
              {formatArabicDate(appointment.appointmentDate)} — الحضور صباحاً بأسبقية التسجيل في شباك الاستقبال بالمستشفى
            </p>
          </div>
        </div>

        {/* Required Documents Section */}
        {appointment.requiredDocuments && appointment.requiredDocuments.length > 0 && (
          <div className="pt-3 border-t border-slate-100 text-xs">
            <span className="font-bold text-[#124E4A] flex items-center gap-1.5 mb-1.5">
              <FileText className="w-3.5 h-3.5 text-[#087F78]" />
              <span>الأوراق والمستندات المطلوبة عند الحضور:</span>
            </span>
            <ul className="list-disc list-inside space-y-0.5 pr-1 text-slate-700 text-2xs">
              {appointment.requiredDocuments.map((doc, idx) => (
                <li key={idx} className="font-medium">{doc}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Service Instructions */}
        {appointment.serviceInstructions && (
          <div className="pt-2 text-xs">
            <div className="bg-teal-50/60 p-3 rounded-xl border border-teal-100/80 text-teal-950">
              <p className="font-bold text-[#124E4A] mb-1 flex items-center gap-1 text-2xs">
                <Info className="w-3.5 h-3.5 text-[#087F78]" />
                <span>تعليمات الخدمة والتحضير الطبي:</span>
              </p>
              <div className="text-2xs leading-relaxed font-medium space-y-1.5">
                {appointment.serviceInstructions.split(/\n+/).filter(Boolean).map((instruction, idx) => (
                  <p key={idx} className="flex items-start gap-1.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#087F78]" aria-hidden="true" />
                    <span>{instruction.replace(/^[-•]\s*/, '')}</span>
                  </p>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Hospital Address Footer */}
        <div className="pt-4 border-t border-slate-100 text-center text-3xs text-slate-400 leading-relaxed font-semibold">
          أبو حمص – دمسنا – محافظة البحيرة • مستشفى الأطفال التخصصي
        </div>

        {/* Scoped print/PDF styles (last child so space-y margins stay on real
            sections). Renders nothing; applies document-wide because all
            rules are scoped to #printable-receipt. Also part of the captured
            subtree for the html-to-image PDF path. */}
        <style>{RECEIPT_PRINT_STYLES}</style>
      </div>

      {/* Action Toolbar (Strictly hidden during printing) */}
      <div className="no-print pt-2 flex flex-wrap items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={() => void handlePrint()}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-slate-200 text-xs sm:text-sm font-bold text-[#163C3A] bg-white hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer"
        >
          <Printer className="w-4 h-4 text-[#087F78]" />
          <span>{isStandalone ? 'فتح PDF للطباعة' : 'طباعة التذكرة'}</span>
        </button>

        <button
          type="button"
          disabled={creatingPdf}
          onClick={() => void handlePdfExport()}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-teal-200 text-xs sm:text-sm font-bold text-[#087F78] bg-teal-50/60 hover:bg-teal-100 transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
        >
          <FileDown className="w-4 h-4 text-[#087F78]" />
          <span>{creatingPdf ? 'جارٍ تجهيز PDF…' : 'حفظ / مشاركة PDF'}</span>
        </button>

        <button
          type="button"
          disabled={downloadingImage}
          onClick={handleDownloadImage}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-teal-200 text-xs sm:text-sm font-bold text-[#087F78] bg-teal-50/60 hover:bg-teal-100 transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
        >
          <Download className="w-4 h-4 text-[#087F78]" />
          <span>{downloadingImage ? 'جارٍ تجهيز الصورة...' : 'حفظ/مشاركة كصورة'}</span>
        </button>

        <button
          type="button"
          onClick={handleShare}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-slate-200 text-xs sm:text-sm font-bold text-[#163C3A] bg-white hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer"
        >
          {copiedLink ? <Check className="w-4 h-4 text-emerald-600" /> : <Share2 className="w-4 h-4 text-[#087F78]" />}
          <span>{copiedLink ? 'تم نسخ الرابط' : 'مشاركة التذكرة'}</span>
        </button>

        {/* Cancellation Button if enabled */}
        {canCancel && onCancelRequest && !isCancelled && !isCompleted && (
          <button
            type="button"
            onClick={onCancelRequest}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-bold text-red-600 hover:bg-red-50 border border-red-200 transition-colors cursor-pointer"
          >
            <AlertCircle className="w-3.5 h-3.5" />
            <span>طلب إلغاء الحجز</span>
          </button>
        )}

        {extraActions}
      </div>
      {exportMessage && <p role="status" className="no-print text-center text-xs leading-6 text-slate-600">{exportMessage}</p>}
      {preparedPdfUrl && (
        <div className="no-print flex justify-center pt-1">
          <a
            href={preparedPdfUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="فتح نسخة PDF للطباعة أو المشاركة"
            className="inline-flex items-center gap-2 rounded-full bg-[#087F78] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#066560] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F78] focus-visible:ring-offset-2"
          >
            <FileText className="h-4 w-4" />
            <span>فتح PDF للطباعة أو المشاركة</span>
          </a>
        </div>
      )}
    </div>
  );
}

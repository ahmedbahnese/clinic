'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  Stethoscope,
  LogOut,
  KeyRound,
  Users,
  Search,
  CheckCircle2,
  Clock,
  UserCheck,
  Megaphone,
  Printer,
  Calendar,
  AlertCircle,
  RefreshCw,
  ArrowRightLeft,
  UserPlus,
  Settings,
  History,
  Volume2,
  ExternalLink,
  Sliders,
  Check,
  X,
  Shield,
  Building,
  Globe,
  Plus,
  Trash2,
  CalendarX,
  CalendarDays,
  XCircle,
  Phone,
  Edit3,
  Radio,
  PlayCircle,
  SkipForward,
  Receipt,
  Sparkles,
  Eye,
  FileText,
  Download,
  ChevronDown,
} from 'lucide-react';
import CmsDashboard from '@/components/cms/CmsDashboard';
import StaffManager from './components/StaffManager';
import LiveQueueManager from '@/components/LiveQueueManager';
import ReceiptCard from '@/components/ReceiptCard';
import { Appointment, Clinic, ClinicService, ClinicScheduleException, AppointmentStatus, AuditLogItem, CancellationRequest } from '@/types';
import { getStatusDisplay, formatArabicDate, formatLocalDate, isTodayLocalDate, calculateAgeFromDob, validateDateOfBirth, getTodayCairoDateString, normalizeAndValidateEgyptianPhone, BOOKING_START_DATE } from '@/lib/rules';
import { buildRosterPrintHtml, getRosterStatusFilterLabel, downloadRosterImage, rosterImageFileName, downloadRosterPdf, rosterPdfFileName, rosterReceiptsPdfFileName, deliverRosterFile } from '@/lib/printRoster';
import { captureReceiptImage, createMultiReceiptPdf, loadReceiptImage, type ReceiptCapture } from '@/lib/receiptPdf';
import { getBschLogoDataUrl } from '@/lib/logoDataUrl';
import { getClinicBookingDateRange, formatClinicBookingStartDate, buildAvailableBookingDates, type AvailableDatesCounts } from '@/lib/clinicBooking';
import { contactPhoneTelLink, contactPhoneWhatsAppLink } from '@/lib/contactPhone';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';

function formatSafeDateTime(dateStr?: string | null): string {
  if (!dateStr || typeof dateStr !== 'string') return '—';
  try {
    const normalized = dateStr.includes(' ') && !dateStr.includes('T') ? dateStr.replace(' ', 'T') : dateStr;
    const d = new Date(normalized);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleString('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(dateStr);
  }
}

function formatSafeTime(dateStr?: string | null): string {
  if (!dateStr || typeof dateStr !== 'string') return '—';
  try {
    const normalized = dateStr.includes(' ') && !dateStr.includes('T') ? dateStr.replace(' ', 'T') : dateStr;
    const d = new Date(normalized);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleTimeString('ar-EG', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return String(dateStr);
  }
}

function openWhatsAppTicket(appointment: Appointment): void {
  const phoneCheck = normalizeAndValidateEgyptianPhone(appointment.phoneNumber || '');
  if (!phoneCheck.isValid) {
    window.alert('رقم هاتف ولي الأمر المسجل غير صالح لمشاركة التذكرة عبر واتساب.');
    return;
  }
  const internationalPhone = `20${phoneCheck.normalized.slice(1)}`;
  const trackingUrl = `${window.location.origin}/appointments/track?phone=${encodeURIComponent(phoneCheck.normalized)}`;
  const documents = appointment.requiredDocuments?.length
    ? appointment.requiredDocuments.map((document) => `- ${document}`).join('\n')
    : 'لا توجد أوراق محددة حاليًا.';
  const instructions = appointment.serviceInstructions?.trim()
    ? appointment.serviceInstructions
        .split(/\n+/)
        .filter(Boolean)
        .map((instruction) => `- ${instruction.replace(/^[-•]\s*/, '')}`)
        .join('\n')
    : 'يرجى الحضور في الموعد المحدد والالتزام بتعليمات العيادة.';
  const message = [
    'مرحبًا بك في عيادات مستشفى الأطفال التخصصي بالبحيرة.',
    'حالة الحجز: تم تأكيد حجز موعدك بنجاح',
    `اسم المريض: ${appointment.patientName}`,
    `العمر: ${appointment.patientAge || 'غير مسجل'}`,
    `العيادة: ${appointment.clinicName}`,
    `الخدمة: ${appointment.serviceName || 'كشف واستشارة طبية'}`,
    `تاريخ الزيارة: ${formatArabicDate(appointment.appointmentDate)}`,
    'الأوراق المطلوبة:',
    documents,
    'التعليمات:',
    instructions,
    'لمتابعة حالة الحجز، افتح الرابط التالي:',
    trackingUrl,
  ].join('\n');
  window.open(`https://wa.me/${internationalPhone}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
}

export default function StaffDashboardPage() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<{
    id: string;
    username?: string;
    name: string;
    role: string;
    clinicId?: string;
  } | null>(null);

  // Active Tab
  const [activeTab, setActiveTab] = useState<'QUEUE' | 'LIVE_QUEUE' | 'CLINICS' | 'AUDIT' | 'CMS' | 'CANCELLATIONS' | 'STAFF'>('QUEUE');

  // Queue Sub-Tab: Pending Confirmation vs Confirmed vs All
  const [queueSubTab, setQueueSubTab] = useState<'PENDING' | 'CONFIRMED' | 'ALL'>('PENDING');

  // Appointments & Clinics State
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [loading, setLoading] = useState(true);
  const [appointmentsError, setAppointmentsError] = useState<string | null>(null);

  // Toast Notification State
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Restore the verified staff profile saved at login so the role-based UI
  // renders immediately even if the appointments fetch fails later.
  useEffect(() => {
    try {
      const rawUser = localStorage.getItem('bsch_staff_user');
      if (rawUser) {
        const saved = JSON.parse(rawUser);
        if (saved && saved.role) setCurrentUser(saved);
      }
    } catch {
      // Ignore malformed localStorage payload
    }

    // Always fetch verified session from server to guarantee currentUser is never blank
    const token = localStorage.getItem('bsch_staff_token');
    fetch('/api/auth/session', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((r) => r.json())
      .then((data) => {
        if (data?.authenticated && data?.user) {
          setCurrentUser(data.user);
          try {
            localStorage.setItem('bsch_staff_user', JSON.stringify(data.user));
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {});
  }, []);

  // Auto-dismiss toast notifications
  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 5000);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  // Cancellation Requests State
  const [cancellationRequests, setCancellationRequests] = useState<CancellationRequest[]>([]);
  const [loadingCancellationRequests, setLoadingCancellationRequests] = useState(false);
  const [cancellationRequestsError, setCancellationRequestsError] = useState<string | null>(null);
  const [cancellationFilterStatus, setCancellationFilterStatus] = useState<string>('PENDING');
  const [reviewingReqId, setReviewingReqId] = useState<string | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'APPROVED' | 'REJECTED'>('APPROVED');
  const [reviewReason, setReviewReason] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [openingTransferRequestId, setOpeningTransferRequestId] = useState<string | null>(null);

  // Filters State
  const [dateFilterType, setDateFilterType] = useState<'TODAY' | 'TOMORROW' | 'CUSTOM' | 'ALL'>('TODAY');
  const [customDate, setCustomDate] = useState('');
  const [selectedClinic, setSelectedClinic] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Refresh Trigger
  const [refreshKey, setRefreshKey] = useState(0);

  // Banner Callout
  const [activeCallout, setActiveCallout] = useState<string | null>(null);

  // Transfer Modal State
  const [transferApt, setTransferApt] = useState<Appointment | null>(null);
  // Cancellation request that originated the current transfer dialog, if
  // any (Ahmed 2026-12-19): the request is rejected only AFTER that
  // transfer succeeds. Queue-initiated transfers leave this null and
  // never reject anything. Cleared on dialog close/success/failure.
  const [transferCancellationRequestId, setTransferCancellationRequestId] = useState<string | null>(null);
  const [targetClinicId, setTargetClinicId] = useState('');
  const [transferServiceId, setTransferServiceId] = useState('');
  const [transferServicesList, setTransferServicesList] = useState<ClinicService[]>([]);
  const [loadingTransferServices, setLoadingTransferServices] = useState(false);
  const [transferReason, setTransferReason] = useState('');
  const [isTransferring, setIsTransferring] = useState(false);
  // Transfer target date + availability (Track 1, 2026-12-03): the transfer
  // keeps the original date unless staff pick another one from the list.
  const [transferDate, setTransferDate] = useState('');
  const [transferSchedules, setTransferSchedules] = useState<ClinicScheduleException[]>([]);
  const [transferAvailability, setTransferAvailability] = useState<{
    clinicCapacity: number;
    clinicBooked: number;
    clinicRemaining: number;
    isClosed: boolean;
    closureReason?: string;
    services: { id: string; name: string; capacity: number; booked: number; remaining: number; isWalkInOnly: boolean; exceptionOnly: boolean; hasExceptionOnDate: boolean }[];
  } | null>(null);
  const [loadingTransferAvailability, setLoadingTransferAvailability] = useState(false);

  // Walk-In Modal State
  const [showWalkInModal, setShowWalkInModal] = useState(false);
  const [walkInPatientName, setWalkInPatientName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInClinicId, setWalkInClinicId] = useState('');
  const [walkInServiceId, setWalkInServiceId] = useState('');
  const [walkInAppointmentDate, setWalkInAppointmentDate] = useState('');
  const [walkInDob, setWalkInDob] = useState('');
  const [walkInAddress, setWalkInAddress] = useState('');
  const [walkInSubmitting, setWalkInSubmitting] = useState(false);
  const [walkInError, setWalkInError] = useState<string | null>(null);
  const [walkInServicesList, setWalkInServicesList] = useState<ClinicService[]>([]);
  const [walkInSchedules, setWalkInSchedules] = useState<ClinicScheduleException[]>([]);
  const [walkInCounts, setWalkInCounts] = useState<AvailableDatesCounts | null>(null);
  const [walkInSuccessReceipt, setWalkInSuccessReceipt] = useState<Appointment | null>(null);

  // Queue Receipt Modal State (عرض الإيصال)
  const [receiptApt, setReceiptApt] = useState<Appointment | null>(null);

  // Post-Completion Visit Edit Modal State (تعديل الكشف)
  const [editingCompletedApt, setEditingCompletedApt] = useState<Appointment | null>(null);
  const [visitNotes, setVisitNotes] = useState('');
  const [visitFee, setVisitFee] = useState('');
  const [visitReopen, setVisitReopen] = useState<string>('');
  const [savingVisitEdit, setSavingVisitEdit] = useState(false);

  // Change Password Modal State
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdSubmitting, setPwdSubmitting] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdSuccess, setPwdSuccess] = useState<string | null>(null);

  // Clinic Services in Edit Clinic Modal
  const [editingClinicServices, setEditingClinicServices] = useState<ClinicService[]>([]);
  const [loadingClinicServices, setLoadingClinicServices] = useState(false);
  const [newServiceName, setNewServiceName] = useState('');
  const [newServiceCapacity, setNewServiceCapacity] = useState(20);
  const [newServiceDocs, setNewServiceDocs] = useState('');
  const [newServiceInstructions, setNewServiceInstructions] = useState('');
  const [newServiceWalkInOnly, setNewServiceWalkInOnly] = useState(false);
  const [newServiceExceptionDate, setNewServiceExceptionDate] = useState('');
  const [newServiceExceptionDates, setNewServiceExceptionDates] = useState('');
  const [newServiceExceptionCapacity, setNewServiceExceptionCapacity] = useState(20);
  const [newServiceExceptionOnly, setNewServiceExceptionOnly] = useState(false);
  const [addingServiceLoading, setAddingServiceLoading] = useState(false);
  const [deletingServiceId, setDeletingServiceId] = useState<string | null>(null);
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [updatingServiceLoading, setUpdatingServiceLoading] = useState(false);

  // Admin Clinics Management State
  const [adminClinics, setAdminClinics] = useState<Clinic[]>([]);
  const [loadingAdminClinics, setLoadingAdminClinics] = useState(false);
  const [editingClinic, setEditingClinic] = useState<Clinic | null>(null);

  // Create Clinic Modal State
  const [showCreateClinicModal, setShowCreateClinicModal] = useState(false);
  const [newClinicName, setNewClinicName] = useState('');
  const [newClinicDesc, setNewClinicDesc] = useState('');
  const [newClinicLocation, setNewClinicLocation] = useState('');
  const [newClinicHours, setNewClinicHours] = useState('08:30-14:00');
  const [newClinicDays, setNewClinicDays] = useState<number[]>([0, 1, 2, 3, 4, 6]);
  const [newClinicCapacity, setNewClinicCapacity] = useState(20);
  const [newClinicInstructions, setNewClinicInstructions] = useState('');
  const [newClinicDocs, setNewClinicDocs] = useState('أصل شهادة ميلاد الطفل أو بطاقة التأمين الصحي\nصورة بطاقة ولي الأمر');
  const [creatingClinic, setCreatingClinic] = useState(false);

  // Calendar Exceptions Modal State
  const [managingSchedulesClinic, setManagingSchedulesClinic] = useState<Clinic | null>(null);
  const [clinicSchedulesList, setClinicSchedulesList] = useState<ClinicScheduleException[]>([]);
  const [loadingSchedules, setLoadingSchedules] = useState(false);
  const [newExceptionDate, setNewExceptionDate] = useState('');
  const [newExceptionIsClosed, setNewExceptionIsClosed] = useState(true);
  const [newExceptionReason, setNewExceptionReason] = useState('عطلة رسمية');
  const [newExceptionCapacity, setNewExceptionCapacity] = useState(20);
  const [savingException, setSavingException] = useState(false);

  // Admin Audit Logs State
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [loadingAuditLogs, setLoadingAuditLogs] = useState(false);
  const [appointmentRetentionDays, setAppointmentRetentionDays] = useState(30);
  const [auditLogRetentionDays, setAuditLogRetentionDays] = useState(14);
  const [savingRetentionSettings, setSavingRetentionSettings] = useState(false);
  const [retentionMessage, setRetentionMessage] = useState<string | null>(null);

  // Helper date calculators
  const getEffectiveDateString = useCallback((): string => {
    const today = new Date();
    if (dateFilterType === 'TODAY') {
      return formatLocalDate(today);
    } else if (dateFilterType === 'TOMORROW') {
      const tomorrow = new Date(today);
      tomorrow.setDate(today.getDate() + 1);
      return formatLocalDate(tomorrow);
    } else if (dateFilterType === 'CUSTOM') {
      return customDate || formatLocalDate(today);
    }
    return 'ALL';
  }, [dateFilterType, customDate]);

  // Load clinics on mount
  useEffect(() => {
    let active = true;
    async function loadClinics() {
      try {
        const res = await fetch('/api/clinics');
        const data = await res.json();
        if (active && data.clinics) {
          setClinics(data.clinics);
          if (data.clinics.length > 0) {
            setTargetClinicId(data.clinics[0].id);
            setWalkInClinicId(data.clinics[0].id);
          }
        }
      } catch (err) {
        console.error('Error fetching clinics:', err);
      }
    }
    loadClinics();
    return () => {
      active = false;
    };
  }, []);

  // Fetch appointments on filter change
  useEffect(() => {
    let active = true;
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) {
      router.push('/staff/login');
      return;
    }

    async function loadAppointments() {
      try {
        const effectiveDate = getEffectiveDateString();
        const url = new URL('/api/staff/appointments', window.location.origin);
        if (selectedClinic !== 'ALL') url.searchParams.set('clinicId', selectedClinic);
        if (selectedStatus !== 'ALL') url.searchParams.set('status', selectedStatus);
        if (effectiveDate !== 'ALL') url.searchParams.set('date', effectiveDate);
        if (searchQuery) url.searchParams.set('search', searchQuery);

        const res = await fetch(url.toString(), {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (res.status === 401) {
          localStorage.removeItem('bsch_staff_token');
          router.push('/staff/login');
          return;
        }

        const data = await res.json();
        if (active) {
          if (data.user) {
            setCurrentUser(data.user);
            // Auto filter doctor to their clinic if not set
            if (data.user?.role === 'DOCTOR' && data.user?.clinicId && selectedClinic === 'ALL') {
              setSelectedClinic(data.user.clinicId);
            }
          }
          if (data.success && data.appointments) {
            setAppointments(data.appointments);
            setAppointmentsError(null);
          } else if (data.error) {
            setAppointmentsError(data.error);
          }
        }
      } catch (err) {
        console.error('Error fetching staff data:', err);
        if (active) setAppointmentsError('تعذر الاتصال بالخادم لجلب قائمة الحجوزات. يرجى المحاولة مجدداً.');
      } finally {
        if (active) setLoading(false);
      }
    }

    loadAppointments();
    return () => {
      active = false;
    };
  }, [router, selectedClinic, selectedStatus, searchQuery, getEffectiveDateString, refreshKey]);

  // Load services for walk-in selected clinic
  useEffect(() => {
    if (!walkInClinicId) return;
    let active = true;
    setWalkInServicesList([]);
    setWalkInServiceId('');
    async function loadWalkInServices() {
      try {
        const res = await fetch(`/api/clinics/${walkInClinicId}/services`);
        const data = await res.json();
        if (active && data.services) {
          const services = data.services.filter((s: ClinicService) => s.isActive !== false);
          setWalkInServicesList(services);
          // Use the first real clinic service instead of leaving the required
          // selector empty and causing a false validation error.
          setWalkInServiceId(services[0]?.id || '');
        }
      } catch {
        if (active) setWalkInServicesList([]);
      }
    }
    loadWalkInServices();
    return () => {
      active = false;
    };
  }, [walkInClinicId]);

  // Walk-in: load schedule exceptions (closures / extra openings) for the
  // selected clinic — same source the booking form and transfer use.
  useEffect(() => {
    if (!showWalkInModal || !walkInClinicId) return;
    let active = true;
    setWalkInSchedules([]);
    async function loadWalkInSchedules() {
      try {
        const res = await fetch(`/api/clinics/${walkInClinicId}/schedules`);
        const data = await res.json();
        if (active && data.schedules) setWalkInSchedules(data.schedules);
      } catch {
        if (active) setWalkInSchedules([]);
      }
    }
    loadWalkInSchedules();
    return () => {
      active = false;
    };
  }, [showWalkInModal, walkInClinicId]);

  // Walk-in: live aggregate counts so fully-booked days hide from the date
  // list (Ahmed 2026-12-15: same rules as normal booking). Counts only —
  // never patient data. Fail-open while loading; the RPC still guards.
  useEffect(() => {
    if (!showWalkInModal || !walkInClinicId) return;
    let active = true;
    setWalkInCounts(null);
    const clinic = clinics.find((c) => c.id === walkInClinicId);
    const service = walkInServicesList.find((s) => s.id === walkInServiceId);
    const today = getTodayCairoDateString();
    const rangeDates = getClinicBookingDateRange(today, BOOKING_START_DATE, clinic?.bookingStartDate, 180);
    let from = rangeDates[0] || today;
    let to = rangeDates.at(-1) || today;
    const exceptionDates = (service?.exceptions?.length
      ? service.exceptions.map((e) => e.exceptionDate)
      : service?.exceptionDate
        ? [service.exceptionDate]
        : []
    ).filter((d) => d >= today);
    for (const d of exceptionDates) {
      if (d < from) from = d;
      if (d > to) to = d;
    }
    // Endpoint caps the range at 370 days; a farther exception day gets its
    // own single-day fetch merged in.
    const spanDays = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
    const ranges: [string, string][] = spanDays <= 370 ? [[from, to]] : [[from, rangeDates.at(-1) || from]];
    if (spanDays > 370) {
      for (const d of exceptionDates) if (d > (rangeDates.at(-1) || from)) ranges.push([d, d]);
    }
    async function loadWalkInCounts() {
      try {
        const merged: AvailableDatesCounts = {};
        for (const [rangeFrom, rangeTo] of ranges) {
          const res = await fetch(
            `/api/clinics/${walkInClinicId}/availability-range?from=${rangeFrom}&to=${rangeTo}`,
            { cache: 'no-store' }
          );
          const data = await res.json();
          if (data.success && data.days) Object.assign(merged, data.days);
        }
        if (active) setWalkInCounts(merged);
      } catch {
        if (active) setWalkInCounts(null);
      }
    }
    loadWalkInCounts();
    return () => {
      active = false;
    };
    // clinics/walkInServicesList read for the selected clinic/service only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showWalkInModal, walkInClinicId, walkInServiceId]);

  // Walk-in available dates: SAME rules as the public booking form
  // (working days + schedule/service exceptions, exceptionOnly days only,
  // walk-in-only today only, past/full days hidden, today hides after
  // clinic hours). Replaces the free calendar input whose blind
  // working-days check rejected exception days on a weekly day off.
  const walkInAvailableDates = useMemo(() => {
    const clinic = clinics.find((c) => c.id === walkInClinicId);
    if (!clinic) return [];
    const service = walkInServicesList.find((s) => s.id === walkInServiceId) || null;
    return buildAvailableBookingDates({
      clinic,
      service,
      schedules: walkInSchedules,
      counts: walkInCounts,
      platformStartDate: BOOKING_START_DATE,
    });
  }, [clinics, walkInClinicId, walkInServicesList, walkInServiceId, walkInSchedules, walkInCounts]);

  // Keep the chosen walk-in date inside the available list: prefer today
  // (reception default), otherwise the first available day; clear when the
  // list empties so a hidden/stale date can never be submitted.
  useEffect(() => {
    if (!showWalkInModal) return;
    if (walkInAvailableDates.length === 0) {
      if (walkInAppointmentDate) setWalkInAppointmentDate('');
      return;
    }
    if (!walkInAvailableDates.some((d) => d.dateStr === walkInAppointmentDate)) {
      const today = getTodayCairoDateString();
      const preferred = walkInAvailableDates.find((d) => d.dateStr === today);
      setWalkInAppointmentDate((preferred || walkInAvailableDates[0]).dateStr);
    }
  }, [showWalkInModal, walkInAvailableDates, walkInAppointmentDate]);

  // Load real services for the transfer target clinic
  useEffect(() => {
    if (!targetClinicId) {
      setTransferServicesList([]);
      setTransferServiceId('');
      return;
    }
    let active = true;
    setTransferServicesList([]);
    setTransferServiceId('');
    setLoadingTransferServices(true);
    async function loadTransferServices() {
      try {
        const res = await fetch(`/api/clinics/${targetClinicId}/services`);
        const data = await res.json();
        if (active && data.services) {
          setTransferServicesList(data.services.filter((s: ClinicService) => s.isActive !== false));
        }
      } catch {
        if (active) setTransferServicesList([]);
      } finally {
        if (active) setLoadingTransferServices(false);
      }
    }
    loadTransferServices();
    return () => {
      active = false;
    };
  }, [targetClinicId]);

  // Transfer: default the target date to the original appointment date when
  // the modal opens (it stays the default unless staff pick another day).
  useEffect(() => {
    if (transferApt) {
      setTransferDate(transferApt.appointmentDate);
      setTransferAvailability(null);
    }
  }, [transferApt]);

  // Transfer: load schedule exceptions (closures / capacity overrides) for
  // the target clinic, same source the booking form uses.
  useEffect(() => {
    if (!transferApt || !targetClinicId) return;
    let active = true;
    setTransferSchedules([]);
    async function loadTransferSchedules() {
      try {
        const res = await fetch(`/api/clinics/${targetClinicId}/schedules`);
        const data = await res.json();
        if (active && data.schedules) setTransferSchedules(data.schedules);
      } catch {
        if (active) setTransferSchedules([]);
      }
    }
    loadTransferSchedules();
    return () => {
      active = false;
    };
  }, [transferApt, targetClinicId]);

  // Transfer: date list for the target clinic, reusing the booking form's
  // rules (180-day window via getClinicBookingDateRange, target clinic
  // working days, schedule exceptions). exceptionOnly services show only
  // their exception day(s); walk-in-only services show today only.
  const transferAvailableDates = useMemo(() => {
    if (!transferApt) return [];
    const targetClinic = clinics.find((c) => c.id === targetClinicId);
    if (!targetClinic) return [];
    const selectedService = transferServicesList.find((s) => s.id === transferServiceId) || null;
    const today = getTodayCairoDateString();
    const dayNames = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    const labelFor = (dateStr: string, maxCapacity: number, isException: boolean) => {
      const d = new Date(`${dateStr}T12:00:00Z`);
      const [, mm, dd] = dateStr.split('-');
      return `${dayNames[d.getUTCDay()]} (${dd}/${mm})${isException ? ' — تشغيل استثنائي' : ''} — السعة: ${maxCapacity} مريض`;
    };

    // Walk-in-only service: today only, as in the walk-in modal.
    if (selectedService?.isWalkInOnly) {
      return [{ dateStr: today, label: `${labelFor(today, targetClinic.maxDailySlots, false)} — حضور مباشر`, maxCapacity: targetClinic.maxDailySlots }];
    }

    const serviceExceptions = (selectedService?.exceptions?.length
      ? selectedService.exceptions
      : selectedService?.exceptionDate
        ? [{ serviceId: selectedService.id, exceptionDate: selectedService.exceptionDate, exceptionCapacity: selectedService.exceptionCapacity }]
        : []);
    const serviceExceptionOnly = Boolean(selectedService?.exceptionOnly && serviceExceptions.length > 0);
    const earliestAllowedDate = targetClinic.bookingStartDate || BOOKING_START_DATE;
    const dates: { dateStr: string; label: string; maxCapacity: number }[] = [];

    if (serviceExceptionOnly) {
      for (const serviceException of serviceExceptions) {
        if (serviceException.exceptionDate < earliestAllowedDate || serviceException.exceptionDate < today) continue;
        dates.push({
          dateStr: serviceException.exceptionDate,
          label: labelFor(serviceException.exceptionDate, serviceException.exceptionCapacity ?? targetClinic.maxDailySlots, true),
          maxCapacity: serviceException.exceptionCapacity ?? targetClinic.maxDailySlots,
        });
      }
      return dates;
    }

    const candidateDates = getClinicBookingDateRange(today, BOOKING_START_DATE, targetClinic.bookingStartDate, 180);
    const allowedDays = targetClinic.daysOfWeek && targetClinic.daysOfWeek.length > 0
      ? targetClinic.daysOfWeek
      : [0, 1, 2, 3, 4, 6];
    for (const dateStr of candidateDates) {
      const exception = transferSchedules.find((s) => s.scheduleDate === dateStr);
      const isOpen = exception ? !exception.isClosed : allowedDays.includes(new Date(`${dateStr}T12:00:00Z`).getUTCDay());
      const serviceException = serviceExceptions.find((e) => e.exceptionDate === dateStr);
      if (isOpen || serviceException) {
        const maxCapacity = serviceException?.exceptionCapacity ?? exception?.maxCapacity ?? targetClinic.maxDailySlots;
        dates.push({ dateStr, label: labelFor(dateStr, maxCapacity, Boolean(exception || serviceException)), maxCapacity });
      }
    }
    // Append a distant service exception date so it stays visible even
    // outside the 180-day window (same as the booking form).
    for (const serviceException of serviceExceptions) {
      if (serviceException.exceptionDate < earliestAllowedDate || serviceException.exceptionDate < today || dates.some((d) => d.dateStr === serviceException.exceptionDate)) continue;
      dates.push({
        dateStr: serviceException.exceptionDate,
        label: labelFor(serviceException.exceptionDate, serviceException.exceptionCapacity ?? targetClinic.maxDailySlots, true),
        maxCapacity: serviceException.exceptionCapacity ?? targetClinic.maxDailySlots,
      });
    }
    return dates;
  }, [transferApt, clinics, targetClinicId, transferServicesList, transferServiceId, transferSchedules]);

  // Transfer: keep the chosen date inside the available list; fall back to
  // the first available date (the original date when it is valid there).
  useEffect(() => {
    if (!transferApt || transferAvailableDates.length === 0) return;
    if (!transferAvailableDates.some((d) => d.dateStr === transferDate)) {
      setTransferDate(transferAvailableDates[0].dateStr);
    }
  }, [transferApt, transferAvailableDates, transferDate]);

  // Transfer: live availability (real DB counts) for the chosen date.
  useEffect(() => {
    if (!transferApt || !targetClinicId || !transferDate) {
      setTransferAvailability(null);
      return;
    }
    let active = true;
    setLoadingTransferAvailability(true);
    // Captured here: TS cannot narrow `transferApt` inside the async closure.
    const transferAptId = transferApt.id;
    async function loadTransferAvailability() {
      try {
        const token = localStorage.getItem('bsch_staff_token');
        const res = await fetch(`/api/clinics/${targetClinicId}/availability?date=${transferDate}&excludeAppointmentId=${transferAptId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (active) setTransferAvailability(data.success ? data.availability : null);
      } catch {
        if (active) setTransferAvailability(null);
      } finally {
        if (active) setLoadingTransferAvailability(false);
      }
    }
    loadTransferAvailability();
    return () => {
      active = false;
    };
  }, [transferApt, targetClinicId, transferDate]);

  // Load services for editing clinic
  useEffect(() => {
    if (!editingClinic?.id) {
      setEditingClinicServices([]);
      return;
    }
    const currentEditingClinicId = editingClinic.id;
    let active = true;
    async function loadServices() {
      setLoadingClinicServices(true);
      try {
        const token = localStorage.getItem('bsch_staff_token');
        const res = await fetch(`/api/staff/cms/clinics/${currentEditingClinicId}/services`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (active && data.services) {
          setEditingClinicServices(data.services);
        }
      } catch (err) {
        console.error(err);
      } finally {
        if (active) setLoadingClinicServices(false);
      }
    }
    loadServices();
    return () => {
      active = false;
    };
  }, [editingClinic?.id]);

  // Fetch Admin Clinics
  const fetchAdminClinics = useCallback(async () => {
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;
    setLoadingAdminClinics(true);
    try {
      const res = await fetch('/api/staff/clinics', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success && data.clinics) {
        setAdminClinics(data.clinics);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingAdminClinics(false);
    }
  }, []);

  // Fetch Admin Audit Logs
  const fetchAuditLogs = useCallback(async () => {
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;
    setLoadingAuditLogs(true);
    try {
      const res = await fetch('/api/staff/audit-logs', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success && data.logs) {
        setAuditLogs(data.logs);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingAuditLogs(false);
    }
  }, []);

  const fetchRetentionSettings = useCallback(async () => {
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;
    try {
      const res = await fetch('/api/staff/retention', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.success) {
        setAppointmentRetentionDays(Number(data.appointmentRetentionDays || 30));
        setAuditLogRetentionDays(Number(data.auditLogRetentionDays || 14));
      }
    } catch (e) {
      console.error(e);
    }
  }, []);

  async function saveRetentionSettings() {
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;
    setSavingRetentionSettings(true);
    setRetentionMessage(null);
    try {
      const res = await fetch('/api/staff/retention', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ appointmentRetentionDays, auditLogRetentionDays }),
      });
      const data = await res.json();
      setRetentionMessage(data.success ? 'تم حفظ مدد الاحتفاظ. سيطبق التنظيف التلقائي يوميًا.' : (data.error || 'تعذر الحفظ'));
    } catch {
      setRetentionMessage('تعذر الاتصال بالخادم لحفظ الإعدادات.');
    } finally {
      setSavingRetentionSettings(false);
    }
  }

  async function runRetentionCleanup() {
    const token = localStorage.getItem('bsch_staff_token');
    if (!token || !window.confirm('سيتم حذف السجلات الأقدم من مدد الاحتفاظ المحددة. هل تريد المتابعة؟')) return;
    setSavingRetentionSettings(true);
    try {
      const res = await fetch('/api/staff/retention', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      setRetentionMessage(data.success ? `تم التنظيف: حذف ${Number(data.appointments_deleted || 0)} حجز و${Number(data.audit_logs_deleted || 0)} سجل عمليات.` : (data.error || 'تعذر تشغيل التنظيف'));
      fetchAuditLogs();
    } catch {
      setRetentionMessage('تعذر الاتصال بالخادم لتشغيل التنظيف.');
    } finally {
      setSavingRetentionSettings(false);
    }
  }

  const loadCancellationRequests = useCallback(async () => {
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;
    setLoadingCancellationRequests(true);
    try {
      const url = new URL('/api/staff/cancellation-requests', window.location.origin);
      if (cancellationFilterStatus !== 'ALL') {
        url.searchParams.set('status', cancellationFilterStatus);
      }
      const res = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setCancellationRequests(Array.isArray(data?.requests) ? data.requests : []);
        setCancellationRequestsError(null);
      } else {
        const data = await res.json().catch(() => null);
        setCancellationRequests([]);
        setCancellationRequestsError(data?.error || 'تعذر جلب طلبات الإلغاء');
      }
    } catch (err) {
      console.error('Error loading cancellation requests:', err);
      setCancellationRequests([]);
      setCancellationRequestsError('تعذر الاتصال بالخادم لجلب طلبات الإلغاء');
    } finally {
      setLoadingCancellationRequests(false);
    }
  }, [cancellationFilterStatus]);

  useEffect(() => {
    let active = true;
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;

    if (activeTab === 'CLINICS') {
      fetch('/api/staff/clinics', {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => res.json())
        .then((data) => {
          if (active && data.success && data.clinics) {
            setAdminClinics(data.clinics);
          }
        })
        .catch((e) => console.error(e));
    } else if (activeTab === 'AUDIT') {
      fetchRetentionSettings();
      fetch('/api/staff/audit-logs', {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => res.json())
        .then((data) => {
          if (active && data.success && data.logs) {
            setAuditLogs(data.logs);
          }
        })
        .catch((e) => console.error(e));
    } else if (activeTab === 'CANCELLATIONS') {
      loadCancellationRequests();
    }

    return () => {
      active = false;
    };
  }, [activeTab, loadCancellationRequests, fetchRetentionSettings]);

  useEffect(() => {
    loadCancellationRequests();
  }, [loadCancellationRequests, refreshKey]);

  async function handleReviewCancellation(requestId: string, decision: 'APPROVED' | 'REJECTED', reason?: string) {
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;
    setIsSubmittingReview(true);
    try {
      const res = await fetch(`/api/staff/cancellation-requests/${requestId}/review`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ decision, reason }),
      });
      const data = await res.json();
      if (data.success) {
        alert(data.message || (decision === 'APPROVED' ? 'تمت الموافقة على طلب الإلغاء وإلغاء الحجز بنجاح' : 'تم رفض طلب الإلغاء واحتفاظ الحجز بحالته'));
        setReviewingReqId(null);
        setReviewReason('');
        loadCancellationRequests();
        setRefreshKey((k) => k + 1);
      } else {
        alert(data.error || 'تعذر البت في طلب الإلغاء');
      }
    } catch {
      alert('حدث خطأ أثناء معالجة الطلب');
    } finally {
      setIsSubmittingReview(false);
    }
  }

  // Reject-and-transfer (Ahmed 2026-12-19, order corrected same day):
  // «رفض الطلب لا يتم الا بعد التحويل لعيادة اخري» — clicking the button
  // only fetches the appointment and opens the existing transfer dialog;
  // the pending cancellation request is rejected in handleConfirmTransfer
  // ONLY after the transfer succeeds. Closing the dialog or a failed
  // transfer leaves the request PENDING and the booking unchanged.
  async function handleRejectAndTransfer(req: CancellationRequest) {
    const token = localStorage.getItem('bsch_staff_token');
    if (!token || openingTransferRequestId) return;
    setOpeningTransferRequestId(req.id);
    try {
      const search = encodeURIComponent(req.referenceNumber || '');
      const clinicParam = req.clinicId ? `&clinicId=${encodeURIComponent(req.clinicId)}` : '';
      const aptRes = await fetch(`/api/staff/appointments?search=${search}${clinicParam}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const aptData = await aptRes.json().catch(() => null);
      const apt: Appointment | undefined = Array.isArray(aptData?.appointments)
        ? aptData.appointments.find(
            (a: Appointment) => a.id === req.appointmentId || a.referenceNumber === req.referenceNumber
          )
        : undefined;
      if (!aptRes.ok || !apt) {
        alert(aptData?.error || 'تعذر جلب بيانات الحجز لفتح التحويل — طلب الإلغاء كما هو.');
        return;
      }
      if (apt.status === 'CANCELLED' || apt.status === 'COMPLETED') {
        alert('هذا الحجز ملغي أو منتهٍ ولا يمكن تحويله — طلب الإلغاء كما هو.');
        return;
      }

      setTransferCancellationRequestId(req.id);
      setTransferReason('تحويل الحجز لعيادة أخرى بدلًا من الإلغاء');
      setTransferApt(apt);
      const nextClinic = clinics.find((c) => c.id !== apt.clinicId);
      if (nextClinic) setTargetClinicId(nextClinic.id);
      setToastMessage({ type: 'success', text: 'اختر عيادة التحويل والخدمة واليوم — سيتم رفض طلب الإلغاء بعد إتمام التحويل.' });
    } catch {
      alert('حدث خطأ أثناء فتح التحويل — طلب الإلغاء كما هو.');
    } finally {
      setOpeningTransferRequestId(null);
    }
  }

  // Status Change Handler
  async function handleStatusChange(appointmentId: string, newStatus: AppointmentStatus, note?: string) {
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;

    // Queue lifecycle guard: calling / completing / skipping is only allowed for today's appointments
    if (newStatus === 'CHECKED_IN' || newStatus === 'COMPLETED' || newStatus === 'SKIPPED') {
      const targetApt = appointments.find((a) => a.id === appointmentId);
      if (targetApt && !isTodayLocalDate(targetApt.appointmentDate)) {
        setToastMessage({ type: 'error', text: 'لا يمكن نداء أو إنهاء كشف موعد في تاريخ غير تاريخ اليوم.' });
        return;
      }
    }

    try {
      const res = await fetch(`/api/appointments/${appointmentId}/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: newStatus, note }),
      });

      const data = await res.json();
      if (data.success) {
        if (newStatus === 'CHECKED_IN') {
          setActiveCallout(`تم نداء المريض: ${data.appointment.patientName} (${data.appointment.clinicName}) - دور #${data.appointment.queueNumber || 1}`);
          setTimeout(() => setActiveCallout(null), 8000);
        }
        setRefreshKey((k) => k + 1);
      } else {
        alert(data.error || 'تعذر تغيير الحالة');
      }
    } catch (err) {
      console.error('Error updating status:', err);
      alert('حدث خطأ أثناء تعديل حالة الحجز');
    }
  }

  // Recall Patient Handler
  async function handleRecall(appointmentId: string) {
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;

    try {
      const res = await fetch(`/api/appointments/${appointmentId}/recall`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await res.json();
      if (data.success) {
        setActiveCallout(`📢 إعادة نداء: دور #${data.appointment.queueNumber} - المريض ${data.appointment.patientName} (${data.appointment.clinicName})`);
        setTimeout(() => setActiveCallout(null), 8000);
        setRefreshKey((k) => k + 1);
      } else {
        alert(data.error || 'تعذر إعادة نداء المريض');
      }
    } catch (err) {
      console.error(err);
      alert('حدث خطأ في إعادة النداء');
    }
  }

  // Open Post-Completion Edit Modal (تعديل الكشف)
  function openVisitEdit(apt: Appointment) {
    setEditingCompletedApt(apt);
    setVisitNotes(apt.notes || '');
    setVisitFee(apt.feePaid !== undefined && apt.feePaid !== null ? String(apt.feePaid) : '');
    setVisitReopen('');
  }

  // Save Visit Edits (notes / fee / reopen) via PATCH /api/appointments/[id]/visit
  async function handleSaveVisitEdit() {
    if (!editingCompletedApt) return;
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;

    const parsedFee = visitFee.trim() === '' ? undefined : Number(visitFee);
    if (visitFee.trim() !== '' && (isNaN(parsedFee as number) || (parsedFee as number) < 0)) {
      setToastMessage({ type: 'error', text: 'يرجى إدخال قيمة رسوم صحيحة (رقم موجب).' });
      return;
    }

    setSavingVisitEdit(true);
    try {
      const res = await fetch(`/api/appointments/${editingCompletedApt.id}/visit`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          notes: visitNotes.trim() ? visitNotes.trim() : undefined,
          feePaid: parsedFee,
          reopenStatus: visitReopen ? visitReopen : undefined,
        }),
      });

      const data = await res.json();
      if (data.success) {
        setToastMessage({ type: 'success', text: data.message || 'تم حفظ تعديلات الكشف بنجاح.' });
        setEditingCompletedApt(null);
        setRefreshKey((k) => k + 1);
      } else {
        setToastMessage({ type: 'error', text: data.error || 'تعذر حفظ تعديلات الكشف.' });
      }
    } catch (err) {
      console.error('Error saving visit edit:', err);
      setToastMessage({ type: 'error', text: 'حدث خطأ أثناء حفظ تعديلات الكشف.' });
    } finally {
      setSavingVisitEdit(false);
    }
  }

  // Transfer Clinic Handler
  async function handleConfirmTransfer() {
    if (!transferApt || !targetClinicId) return;
    if (!transferServiceId) {
      alert('يرجى اختيار الخدمة المطلوبة في العيادة المحول إليها قبل إتمام التحويل');
      return;
    }
    if (!transferDate) {
      alert('يرجى اختيار يوم الحجز في العيادة المحول إليها');
      return;
    }
    // Same-clinic no-op: same clinic + same service + same day changes
    // nothing — the server rejects it too; catch it here first.
    if (
      targetClinicId === transferApt.clinicId &&
      transferServiceId === transferApt.serviceId &&
      transferDate === transferApt.appointmentDate
    ) {
      alert('لا يوجد تغيير — اختر خدمة أو يومًا مختلفًا');
      return;
    }
    const selectedAvailabilityService = transferAvailability?.services.find((s) => s.id === transferServiceId);
    // Exception rule (Ahmed 2026-12-09): on a service exception date the
    // exception capacity is the ONLY limit — the clinic-cap gate does not
    // apply to a transfer into that service that day.
    const targetServiceHasException = Boolean(selectedAvailabilityService?.hasExceptionOnDate);
    if (transferAvailability && (transferAvailability.isClosed || (transferAvailability.clinicRemaining <= 0 && !targetServiceHasException))) {
      alert('عفواً، سعة العيادة المحول إليها مكتملة في هذا اليوم');
      return;
    }
    if (selectedAvailabilityService && selectedAvailabilityService.remaining <= 0) {
      alert(`عفواً، اكتملت السعة اليومية لخدمة "${selectedAvailabilityService.name}" في هذا اليوم`);
      return;
    }
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;

    setIsTransferring(true);
    try {
      const res = await fetch(`/api/appointments/${transferApt.id}/transfer`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          targetClinicId,
          targetServiceId: transferServiceId,
          targetAppointmentDate: transferDate,
          reason: transferReason || 'تحويل استشاري بين العيادات',
        }),
      });

      const data = await res.json();
      if (data.success) {
        // Transfer done. If this dialog was opened from a cancellation
        // request, reject that request NOW (never before the transfer).
        const originatingRequestId = transferCancellationRequestId;
        setTransferCancellationRequestId(null);
        setTransferApt(null);
        setTransferReason('');
        setTransferServiceId('');
        setTransferDate('');
        setTransferAvailability(null);
        setRefreshKey((k) => k + 1);
        if (originatingRequestId) {
          let rejected = false;
          try {
            const reviewRes = await fetch(`/api/staff/cancellation-requests/${originatingRequestId}/review`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                decision: 'REJECTED',
                reason: 'رفض الإلغاء وتحويل الحجز إلى عيادة أخرى',
              }),
            });
            const reviewData = await reviewRes.json().catch(() => null);
            rejected = reviewRes.ok && Boolean(reviewData?.success);
          } catch {
            rejected = false;
          }
          loadCancellationRequests();
          if (rejected) {
            alert('تم تحويل الحجز بنجاح ورفض طلب الإلغاء.');
          } else {
            alert('تم تحويل الحجز بنجاح، لكن تعذر رفض طلب الإلغاء تلقائيًا — ارفضه يدويًا من طلبات الإلغاء.');
          }
        } else {
          alert(data.message || 'تم تحويل المريض بنجاح');
        }
      } else {
        // Transfer failed: the cancellation request stays PENDING.
        alert(data.error || 'تعذر تحويل المريض');
      }
    } catch (err) {
      console.error(err);
      alert('حدث خطأ أثناء التحويل');
    } finally {
      setIsTransferring(false);
    }
  }

  // Walk-In Booking Handler
  async function handleWalkInSubmit(e: React.FormEvent) {
    e.preventDefault();
    setWalkInError(null);
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;

    if (!walkInServiceId) {
      setWalkInError('يرجى اختيار خدمة فعلية تابعة للعيادة قبل تسجيل الحجز الحضوري.');
      return;
    }

    // The date comes from the available-days list (same rules as normal
    // booking: working days + schedule/service exceptions, full/past days
    // hidden). An exception day on a weekly day off is valid here — the
    // old blind working-days check rejected exactly those days.
    const chosenDate = walkInAppointmentDate;
    if (!chosenDate || !walkInAvailableDates.some((d) => d.dateStr === chosenDate)) {
      setWalkInError(
        walkInAvailableDates.length === 0
          ? 'لا توجد أيام متاحة للحجز في هذه العيادة حالياً (الأيام مكتملة أو العيادة مغلقة).'
          : 'اليوم المختار لم يعد متاحاً (اكتمل الحجز فيه أو أُغلقت العيادة). يرجى اختيار يوم آخر من القائمة.'
      );
      return;
    }

    // Direct-attendance services can only be registered on the current day.
    const chosenService = walkInServicesList.find((service) => service.id === walkInServiceId);
    if (chosenService?.isWalkInOnly && chosenDate !== getTodayCairoDateString()) {
      setWalkInError('خدمة الحضور المباشر تُسجل في نفس اليوم فقط.');
      return;
    }

    const dobCheck = validateDateOfBirth(walkInDob, chosenDate);
    if (!dobCheck.isValid) {
      setWalkInError(dobCheck.error || 'يرجى اختيار تاريخ ميلاد الطفل من التقويم');
      return;
    }
    const derivedAge = dobCheck.age?.formatted || '';

    setWalkInSubmitting(true);
    try {
      const res = await fetch('/api/appointments/walk-in', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          clinicId: walkInClinicId,
          serviceId: walkInServiceId,
          patientName: walkInPatientName,
          phoneNumber: walkInPhone,
          patientAge: derivedAge,
          dateOfBirth: walkInDob,
          patientAddress: walkInAddress,
          appointmentDate: chosenDate,
        }),
      });

      const data = await res.json();
      if (data.success && data.appointment) {
        setShowWalkInModal(false);
        setWalkInSuccessReceipt(data.appointment);
        setWalkInPatientName('');
        setWalkInPhone('');
        setWalkInDob('');
        setWalkInAddress('');
        setWalkInServiceId('');
        setWalkInAppointmentDate('');
        setRefreshKey((k) => k + 1);
      } else {
        setWalkInError(data.error || 'تعذر تسجيل الحجز الحضوري');
      }
    } catch (err) {
      console.error(err);
      setWalkInError('حدث خطأ أثناء إرسال البيانات');
    } finally {
      setWalkInSubmitting(false);
    }
  }

  // Add Service to Clinic Handler
  async function handleAddServiceToClinic() {
    if (!editingClinic || !newServiceName.trim()) {
      alert('يرجى كتابة اسم الخدمة أولاً');
      return;
    }
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;

    setAddingServiceLoading(true);
    try {
      const res = await fetch(`/api/staff/cms/clinics/${editingClinic.id}/services`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: newServiceName.trim(),
          maxDailyCapacity: Number(newServiceCapacity) || 20,
          requiredDocuments: newServiceDocs.split('\n').map((s) => s.trim()).filter(Boolean),
          instructions: newServiceInstructions.trim(),
          isWalkInOnly: newServiceWalkInOnly,
          exceptionDate: newServiceExceptionDate || undefined,
          exceptionCapacity: newServiceExceptionDate ? Number(newServiceExceptionCapacity) || 1 : undefined,
          exceptions: newServiceExceptionDates.split(/\n|،|,/).map((date) => date.trim()).filter(Boolean).map((exceptionDate) => ({ exceptionDate, exceptionCapacity: Number(newServiceExceptionCapacity) || 1 })),
          exceptionOnly: newServiceExceptionOnly,
          isActive: true,
        }),
      });
      const data = await res.json();
      if (data.success && data.service) {
        setEditingClinicServices((prev) => [...prev, data.service]);
        setNewServiceName('');
        setNewServiceCapacity(20);
        setNewServiceDocs('');
        setNewServiceInstructions('');
        setNewServiceWalkInOnly(false);
        setNewServiceExceptionDate('');
        setNewServiceExceptionDates('');
        setNewServiceExceptionCapacity(20);
        setNewServiceExceptionOnly(false);
        alert('تمت إضافة الخدمة للعيادة بنجاح');
      } else {
        alert(data.error || 'تعذر إضافة الخدمة');
      }
    } catch {
      alert('حدث خطأ أثناء الاتصال بالخادم');
    } finally {
      setAddingServiceLoading(false);
    }
  }

  // Delete Service from Clinic Handler
  async function handleDeleteServiceFromClinic(serviceId: string) {
    if (!editingClinic) return;
    if (!confirm('هل تريد بالتأكيد حذف هذه الخدمة من العيادة؟')) return;

    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;

    setDeletingServiceId(serviceId);
    try {
      const res = await fetch(`/api/staff/cms/clinics/${editingClinic.id}/services?serviceId=${serviceId}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (data.success) {
        setEditingClinicServices((prev) => prev.filter((s) => s.id !== serviceId));
        alert('تم حذف / إلغاء تفعيل الخدمة بنجاح');
      } else {
        alert(data.error || 'تعذر حذف الخدمة');
      }
    } catch {
      alert('حدث خطأ أثناء الاتصال بالخادم');
    } finally {
      setDeletingServiceId(null);
    }
  }

  // Start Edit Service Handler
  function handleStartEditService(service: ClinicService) {
    setEditingServiceId(service.id);
    setNewServiceName(service.name);
    setNewServiceCapacity(service.maxDailyCapacity ?? 20);
    setNewServiceDocs((service.requiredDocuments || []).join('\n'));
    setNewServiceInstructions(service.instructions || '');
    setNewServiceWalkInOnly(Boolean(service.isWalkInOnly));
    setNewServiceExceptionDate('');
    setNewServiceExceptionDates((service.exceptions || []).map((exception) => exception.exceptionDate).join('\n') || service.exceptionDate || '');
    setNewServiceExceptionCapacity(service.exceptionCapacity ?? service.maxDailyCapacity ?? 20);
    setNewServiceExceptionOnly(Boolean(service.exceptionOnly));
  }

  // Cancel Edit Service Handler
  function handleCancelEditService() {
    setEditingServiceId(null);
    setNewServiceName('');
    setNewServiceCapacity(20);
    setNewServiceDocs('');
    setNewServiceInstructions('');
    setNewServiceWalkInOnly(false);
    setNewServiceExceptionDate('');
    setNewServiceExceptionDates('');
    setNewServiceExceptionCapacity(20);
    setNewServiceExceptionOnly(false);
  }

  // Save / Update Service Handler
  async function handleUpdateServiceInClinic() {
    if (!editingClinic || !editingServiceId || !newServiceName.trim()) {
      alert('يرجى كتابة اسم الخدمة أولاً');
      return;
    }
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;

    setUpdatingServiceLoading(true);
    try {
      const res = await fetch(`/api/staff/cms/clinics/${editingClinic.id}/services`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          serviceId: editingServiceId,
          name: newServiceName.trim(),
          maxDailyCapacity: Number(newServiceCapacity) || 20,
          requiredDocuments: newServiceDocs.split('\n').map((s) => s.trim()).filter(Boolean),
          instructions: newServiceInstructions.trim(),
          isWalkInOnly: newServiceWalkInOnly,
          exceptionDate: newServiceExceptionDate || undefined,
          exceptionCapacity: newServiceExceptionDate ? Number(newServiceExceptionCapacity) || 1 : undefined,
          exceptions: newServiceExceptionDates.split(/\n|،|,/).map((date) => date.trim()).filter(Boolean).map((exceptionDate) => ({ exceptionDate, exceptionCapacity: Number(newServiceExceptionCapacity) || 1 })),
          exceptionOnly: newServiceExceptionOnly,
          isActive: true,
        }),
      });
      const data = await res.json();
      if (data.success && data.service) {
        setEditingClinicServices((prev) =>
          prev.map((s) => (s.id === editingServiceId ? data.service : s))
        );
        handleCancelEditService();
        alert('تم تعديل بيانات الخدمة بنجاح');
      } else {
        alert(data.error || 'تعذر تعديل الخدمة');
      }
    } catch {
      alert('حدث خطأ أثناء الاتصال بالخادم');
    } finally {
      setUpdatingServiceLoading(false);
    }
  }

  // Admin Clinic Update Handler
  async function handleSaveClinic(clinic: Clinic) {
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;

    try {
      const res = await fetch(`/api/staff/clinics/${clinic.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(clinic),
      });

      const data = await res.json();
      if (data.success) {
        alert(data.message || 'تم تحديث العيادة بنجاح');
        setEditingClinic(null);
        fetchAdminClinics();
      } else {
        alert(data.error || 'تعذر تحديث العيادة');
      }
    } catch (e) {
      console.error(e);
      alert('حدث خطأ أثناء الحفظ');
    }
  }

  // Admin Create Clinic
  async function handleCreateClinic(e: React.FormEvent) {
    e.preventDefault();
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;
    if (!newClinicName.trim()) {
      alert('يرجى إدخال اسم العيادة');
      return;
    }
    if (!newClinicLocation.trim()) {
      alert('يرجى إدخال موقع العيادة الداخلي');
      return;
    }
    setCreatingClinic(true);
    try {
      const res = await fetch('/api/staff/clinics', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: newClinicName.trim(),
          description: newClinicDesc.trim() || undefined,
          location: newClinicLocation.trim(),
          workingHours: newClinicHours.trim(),
          daysOfWeek: newClinicDays,
          maxDailySlots: Number(newClinicCapacity) || 20,
          instructions: newClinicInstructions.trim() || undefined,
          requiredDocuments: newClinicDocs
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      const data = await res.json();
      if (data.success) {
        alert(data.message || 'تم إنشاء العيادة بنجاح');
        setShowCreateClinicModal(false);
        setNewClinicName('');
        setNewClinicDesc('');
        setNewClinicLocation('');
        setNewClinicInstructions('');
        fetchAdminClinics();
      } else {
        alert(data.error || 'تعذر إنشاء العيادة');
      }
    } catch {
      alert('حدث خطأ أثناء إنشاء العيادة');
    } finally {
      setCreatingClinic(false);
    }
  }

  // Admin Delete / Deactivate Clinic
  async function handleDeleteClinic(clinicId: string, clinicName: string) {
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;
    const confirmed = window.confirm(
      `هل أنت متأكد من حذف أو إيقاف عيادة "${clinicName}"؟\nملاحظة: إذا كان للعيادة حجوزات سابقة، فسيتم إيقاف تفعيلها مؤقتاً لحماية تاريخ المرضى.`
    );
    if (!confirmed) return;

    try {
      const res = await fetch(`/api/staff/clinics/${clinicId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) {
        alert(data.message || 'تمت معالجة العملية بنجاح');
        fetchAdminClinics();
      } else {
        alert(data.error || 'تعذر حذف العيادة');
      }
    } catch {
      alert('حدث خطأ في الاتصال بالخادم');
    }
  }

  // Schedules Modal Handlers
  async function openSchedulesModal(clinic: Clinic) {
    setManagingSchedulesClinic(clinic);
    setNewExceptionCapacity(clinic.maxDailySlots);
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;
    setLoadingSchedules(true);
    try {
      const res = await fetch(`/api/staff/clinics/${clinic.id}/schedules`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success && data.schedules) {
        setClinicSchedulesList(data.schedules);
      }
    } catch {
      console.error('Error fetching schedules');
    } finally {
      setLoadingSchedules(false);
    }
  }

  async function handleSaveScheduleException(e: React.FormEvent) {
    e.preventDefault();
    if (!managingSchedulesClinic || !newExceptionDate) {
      alert('يرجى اختيار التاريخ');
      return;
    }
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;
    setSavingException(true);
    try {
      const res = await fetch(`/api/staff/clinics/${managingSchedulesClinic.id}/schedules`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          scheduleDate: newExceptionDate,
          isClosed: newExceptionIsClosed,
          closureReason: newExceptionIsClosed ? newExceptionReason : undefined,
          maxCapacity: !newExceptionIsClosed ? Number(newExceptionCapacity) : undefined,
        }),
      });
      const data = await res.json();
      if (data.success) {
        alert('تم حفظ استثناء التقويم بنجاح');
        setNewExceptionDate('');
        openSchedulesModal(managingSchedulesClinic);
      } else {
        alert(data.error || 'تعذر حفظ الاستثناء');
      }
    } catch {
      alert('حدث خطأ أثناء حفظ الاستثناء');
    } finally {
      setSavingException(false);
    }
  }

  async function handleDeleteScheduleException(scheduleDate: string) {
    if (!managingSchedulesClinic) return;
    const token = localStorage.getItem('bsch_staff_token');
    if (!token) return;
    const confirmed = window.confirm(`هل أنت متأكد من حذف استثناء تاريخ ${scheduleDate}؟`);
    if (!confirmed) return;
    try {
      const res = await fetch(`/api/staff/clinics/${managingSchedulesClinic.id}/schedules`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ scheduleDate }),
      });
      const data = await res.json();
      if (data.success) {
        openSchedulesModal(managingSchedulesClinic);
      } else {
        alert(data.error || 'تعذر حذف الاستثناء');
      }
    } catch {
      alert('حدث خطأ أثناء الحذف');
    }
  }

  function handleLogout() {
    const token = localStorage.getItem('bsch_staff_token');
    if (token) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(console.error);
    }
    localStorage.removeItem('bsch_staff_token');
    localStorage.removeItem('bsch_staff_user');
    router.push('/staff/login');
  }

  async function handleChangePasswordSubmit() {
    if (!currentPwd || !newPwd || !confirmPwd) {
      setPwdError('يرجى تعبئة جميع الحقول.');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdError('تأكيد كلمة المرور الجديدة غير مطابق.');
      return;
    }

    setPwdSubmitting(true);
    setPwdError(null);
    setPwdSuccess(null);

    try {
      const token = localStorage.getItem('bsch_staff_token');
      const res = await fetch('/api/staff/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          currentPassword: currentPwd,
          newPassword: newPwd,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setPwdError(data.error || 'تعذر تغيير كلمة المرور.');
        if (res.status === 401) {
          localStorage.removeItem('bsch_staff_token');
          localStorage.removeItem('bsch_staff_user');
          router.push('/staff/login');
        }
      } else {
        setPwdSuccess(data.message || 'تم تغيير كلمة المرور بنجاح.');
        setCurrentPwd('');
        setNewPwd('');
        setConfirmPwd('');
        setTimeout(() => setShowChangePassword(false), 1600);
      }
    } catch {
      setPwdError('حدث خطأ أثناء الاتصال بالنظام.');
    } finally {
      setPwdSubmitting(false);
    }
  }

  // Metrics
  const totalCount = appointments.length;
  const pendingCount = appointments.filter((a) => a.status === 'PENDING_REVIEW').length;
  const confirmedCount = appointments.filter((a) => a.status === 'CONFIRMED').length;
  const checkedInCount = appointments.filter((a) => a.status === 'CHECKED_IN').length;
  const completedCount = appointments.filter((a) => a.status === 'COMPLETED').length;
  const skippedCount = appointments.filter((a) => a.status === 'SKIPPED').length;
  const waitingCount = confirmedCount + checkedInCount;

  // Queue Sub-Tabs Counts & Filtered List
  const pendingQueueCount = appointments.filter(
    (a) => a.status === 'PENDING_REVIEW' || (a.status as string) === 'CONFIRMATION_PENDING'
  ).length;
  const confirmedQueueCount = appointments.filter(
    (a) => a.status === 'CONFIRMED' || a.status === 'CHECKED_IN' || a.status === 'SKIPPED' || (a.status as string) === 'IN_PROGRESS'
  ).length;
  const allQueueCount = appointments.length;

  const displayedAppointments = useMemo(() => {
    if (queueSubTab === 'PENDING') {
      return appointments.filter(
        (a) => a.status === 'PENDING_REVIEW' || (a.status as string) === 'CONFIRMATION_PENDING'
      );
    }
    if (queueSubTab === 'CONFIRMED') {
      return appointments.filter(
        (a) => a.status === 'CONFIRMED' || a.status === 'CHECKED_IN' || a.status === 'SKIPPED' || (a.status as string) === 'IN_PROGRESS'
      );
    }
    return appointments;
  }, [appointments, queueSubTab]);

  // Installed-PWA detection — same pattern as ReceiptCard.tsx. Bare
  // window.print() is silently ignored by WebKit in an iOS/iPadOS
  // home-screen PWA (display-mode: standalone), so in standalone mode the
  // roster is printed from a fresh window (opened in Safari, where printing
  // works) instead of the current page.
  const [isStandalone, setIsStandalone] = useState(false);
  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    setIsStandalone(standalone);
  }, []);

  // Roster print actions menu (Ahmed 2026-12-03 22:33 EET): the user chooses
  // up front — «فتح» (open in a new window to view), «طباعة PDF» (print /
  // save as PDF), «تحميل كصورة» (download the roster as a PNG image), or
  // «طباعة إيصالات الكشف» (one receipt per roster case, one multi-page
  // PDF — Ahmed 2026-12-04 00:24 EET).
  const [rosterMenuOpen, setRosterMenuOpen] = useState(false);
  const [rosterImageBusy, setRosterImageBusy] = useState(false);
  const [rosterPdfBusy, setRosterPdfBusy] = useState(false);
  const [rosterReceiptsBusy, setRosterReceiptsBusy] = useState(false);
  const [rosterReceiptsProgress, setRosterReceiptsProgress] = useState<{ done: number; total: number } | null>(null);
  // Roster header logo as a data URL (2026-12-04, Ahmed's real iPhone):
  // Safari does not reliably load images inside the hidden
  // `.printable-roster-sheet`, so the sheet header uses the pre-fetched
  // data URL once loaded (plain file URL until then). The capture paths
  // swap the clone to the data URL regardless (lib/printRoster.ts), so
  // this state is belt-and-braces for the on-screen sheet + browser print.
  const [rosterLogoDataUrl, setRosterLogoDataUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void getBschLogoDataUrl().then((url) => {
      if (!cancelled && url) setRosterLogoDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Batch receipts staging (Ahmed 2026-12-04 00:24 EET): the batch renders
  // ONE receipt at a time in a clipped, laid-out staging container (the
  // same height:0/overflow:hidden trick as the roster sheet clone — the
  // card is laid out but never painted), captures it, then swaps in the
  // next appointment. Rendering one at a time keeps the DOM light for a
  // full clinic day (40+ receipts) and guarantees one #printable-receipt
  // in the staging area. The render-flush handshake below resolves the
  // loop's promise once React has committed the new appointment — the
  // loop awaits it before capturing, so it never captures a stale card.
  const [batchReceiptAppointment, setBatchReceiptAppointment] = useState<Appointment | null>(null);
  const batchStageRef = useRef<HTMLDivElement>(null);
  const batchRenderedRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (batchReceiptAppointment && batchRenderedRef.current) {
      const resolve = batchRenderedRef.current;
      batchRenderedRef.current = null;
      // One animation frame after the commit, so the DOM is laid out and
      // the logo image has started loading before the capture waits on it.
      requestAnimationFrame(() => resolve());
    }
  }, [batchReceiptAppointment]);

  /**
   * Builds the roster print document for the CURRENT search/filter
   * selection. The document is built from `displayedAppointments` — the
   * exact list the screen shows (server-filtered by clinic/status/date/
   * search, then client-filtered by the queue sub-tab) — so the printed
   * rows always match what the user sees, and the header records the full
   * active selection.
   */
  const buildRosterPrintDocument = async (autoPrint: boolean) => {
    const clinicLabel =
      selectedClinic === 'ALL'
        ? 'جميع العيادات الخارجية'
        : clinics.find((c) => c.id === selectedClinic)?.name || 'عيادة تخصصية';
    const dateLabel =
      dateFilterType === 'TODAY'
        ? formatArabicDate(formatLocalDate())
        : dateFilterType === 'TOMORROW'
          ? 'حجوزات الغد'
          : customDate
            ? formatArabicDate(customDate)
            : 'كافة التواريخ';
    const classificationLabel =
      queueSubTab === 'CONFIRMED'
        ? 'الحجوزات المؤكدة (طابور الحضور)'
        : queueSubTab === 'PENDING'
          ? 'الحجوزات قيد المراجعة'
          : 'جميع الحالات المسجلة';
    // Logo as a data URL when available (2026-12-04, Ahmed's real iPhone):
    // the opened document's <img> then needs no fetch at all, so WebKit
    // cannot drop it the way it dropped the plain /bsch-logo.jpg URL in
    // the hidden sheet / the optimizer URL in the receipt. Falls back to
    // the absolute file URL when the fetch failed (old behaviour).
    const logoDataUrl = await getBschLogoDataUrl();
    return buildRosterPrintHtml(
      displayedAppointments,
      {
        clinicLabel,
        dateLabel,
        classificationLabel,
        statusLabel: getRosterStatusFilterLabel(selectedStatus),
        searchQuery,
        printTimeLabel: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }),
        logoUrl: logoDataUrl ?? `${window.location.origin}/bsch-logo.jpg`,
      },
      { autoPrint, pdfFileName: rosterPdfFileName(selectedClinic, formatLocalDate()) },
    );
  };

  /**
   * Opens the roster document in a fresh window. The window carries its own
   * toolbar («طباعة» / «إغلاق», hidden in print). When `autoPrint` is true
   * the document prints ITSELF shortly after loading («طباعة PDF» in
   * standalone mode) — the opener never calls print() on the new window:
   * that call runs in the opener's (PWA) JavaScript context against a
   * window in another app/process (the Safari tab iOS opens) and silently
   * fails, which is why the button used to do nothing in the installed app
   * even though the window opened fine. Otherwise the window just stays
   * open to view («فتح»). Returns false when the popup was blocked or the
   * window could not be written — the caller shows an alert in standalone
   * mode (bare window.print() is a no-op there) and falls back to the
   * in-page print path in browser tabs.
   */
  const openRosterWindow = async (autoPrint: boolean): Promise<boolean> => {
    const html = await buildRosterPrintDocument(autoPrint);
    try {
      const printWindow = window.open('', '_blank');
      if (!printWindow) {
        return false;
      }
      printWindow.document.write(html);
      printWindow.document.close();
    } catch {
      return false;
    }
    return true;
  };

  /** «فتح» — open the roster in a new window to view it (toolbar inside). */
  const handleRosterOpen = async () => {
    setRosterMenuOpen(false);
    if (!(await openRosterWindow(false))) {
      if (isStandalone) {
        // Bare window.print() is a no-op in the installed PWA — say so
        // instead of silently doing nothing.
        alert('تعذّر فتح نافذة الكشف. تأكّد من السماح بالنوافذ المنبثقة لهذا الموقع ثم حاول مرة أخرى.');
      } else {
        // Popup blocked in a browser tab: fall back to the in-page print path.
        window.print();
      }
    }
  };

  /**
   * «طباعة PDF» — print the roster / save as PDF. Standalone (installed
   * iOS PWA): window.print() is a NO-OP in the webview — confirmed live
   * 2026-12-03 23:53 EET (the opened window lives in the webview: neither
   * the auto-print dialog nor the toolbar «طباعة» does anything) — so the
   * roster is NOT opened in a window here. Instead a REAL PDF is generated
   * from the on-screen sheet (same raster capture as the image download,
   * which works) and delivered via the iOS share sheet (the user picks
   * Print or Save to Files) or a blob-URL download elsewhere. Browser tabs
   * keep the existing in-page `window.print()` path and its print CSS
   * (it works in Safari/Chrome — confirmed by Ahmed).
   */
  const handleRosterPrintPdf = async () => {
    setRosterMenuOpen(false);
    if (isStandalone) {
      const sheet = document.getElementById('printable-roster-sheet');
      if (!sheet) {
        alert('الكشف غير ظاهر حاليًا. أعد تحميل الصفحة ثم حاول مرة أخرى.');
        return;
      }
      setRosterPdfBusy(true);
      try {
        const outcome = await downloadRosterPdf(
          sheet,
          rosterPdfFileName(selectedClinic, formatLocalDate()),
        );
        if (outcome === 'cancelled') {
          // The user closed the iOS share sheet on purpose — nothing to report.
          return;
        }
      } catch {
        alert('تعذر تجهيز ملف PDF للكشف. جرّب خيار «تحميل كصورة» بدلاً من ذلك.');
      } finally {
        setRosterPdfBusy(false);
      }
      return;
    }
    window.print();
  };

  /** «تحميل كصورة» — download the on-screen roster as a PNG image. */
  const handleRosterDownloadImage = async () => {
    setRosterMenuOpen(false);
    const sheet = document.getElementById('printable-roster-sheet');
    if (!sheet) {
      alert('الكشف غير ظاهر حاليًا. أعد تحميل الصفحة ثم حاول مرة أخرى.');
      return;
    }
    setRosterImageBusy(true);
    try {
      const outcome = await downloadRosterImage(
        sheet,
        rosterImageFileName(selectedClinic, formatLocalDate()),
      );
      if (outcome === 'cancelled') {
        // The user closed the iOS share sheet on purpose — nothing to report.
        return;
      }
    } catch {
      alert('تعذر تجهيز صورة الكشف. جرّب خيار «طباعة PDF» بدلاً من ذلك.');
    } finally {
      setRosterImageBusy(false);
    }
  };

  /**
   * Waits for the staged receipt's images (the header logo) to finish
   * loading — or fail — before capture, so the capture inherits loaded
   * image data instead of a blank frame. Same pattern as the roster
   * sheet's `waitForSheetImages` (lib/printRoster.ts): the staging card
   * is clipped on screen, so its logo must be awaited explicitly. A
   * timeout caps the wait so a stalled image can never hang the batch.
   */
  const waitForBatchReceiptImages = async (cardElement: HTMLElement, timeoutMs = 5000): Promise<void> => {
    const pending = Array.from(cardElement.querySelectorAll('img')).filter((img) => !img.complete);
    if (pending.length === 0) return;
    await new Promise<void>((resolve) => {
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
  };

  /**
   * «طباعة إيصالات الكشف» — print the receipts of ALL cases currently in
   * the roster (Ahmed 2026-12-04 00:24 EET): one receipt per appointment
   * in `displayedAppointments` (the same filtered list the roster print
   * uses — clinic/status/date/search filters apply), in booking order,
   * assembled into ONE multi-page PDF (one receipt per page).
   *
   * Each receipt is rendered with the SAME professional layout + circular
   * logo as the single receipt: the staging card IS ReceiptCard, captured
   * through the shared `captureReceiptImage` (compact class + 720 px
   * capture width), then placed with the same fit-to-one-page math
   * (`createMultiReceiptPdf`). B2 preserved automatically — ReceiptCard
   * renders no booking reference / queue number on any receipt.
   *
   * Capture is SEQUENTIAL, one receipt at a time: a full clinic day can
   * be 40+ bookings, so the loop renders, captures and releases one card
   * per iteration (never all at once) and yields to the browser between
   * captures, so the progress counter paints and the UI stays responsive.
   * The menu stays OPEN during the run so the progress
   * («جاري تجهيز الإيصالات (3/40)…») remains visible on the item; it
   * closes on a successful share/download. Delivery follows the roster
   * PDF path — iOS share sheet (Print / Save to Files) or a blob-URL
   * download elsewhere, never a data: URL (window.print() is dead in the
   * installed PWA). A cancelled share closes nothing and shows no error.
   */
  const handleRosterPrintAllReceipts = async () => {
    const list = displayedAppointments;
    if (list.length === 0 || rosterReceiptsBusy) return;
    setRosterReceiptsBusy(true);
    setRosterReceiptsProgress({ done: 0, total: list.length });
    try {
      // Arabic shaping: wait for web fonts before capturing, best-effort.
      try {
        await document.fonts.ready;
      } catch {
        // Fonts are best-effort — capture proceeds without them.
      }
      const captures: ReceiptCapture[] = [];
      for (let i = 0; i < list.length; i++) {
        const apt = list[i];
        // Render this receipt in the staging card and wait for React to
        // commit it before capturing — never a stale card.
        await new Promise<void>((resolve) => {
          batchRenderedRef.current = resolve;
          setBatchReceiptAppointment(apt);
        });
        const cardElement = batchStageRef.current?.querySelector<HTMLElement>('#printable-receipt');
        if (!cardElement) {
          throw new Error('تعذّر تجهيز إيصال. أعد المحاولة.');
        }
        await waitForBatchReceiptImages(cardElement);
        const png = await captureReceiptImage(cardElement);
        const image = await loadReceiptImage(png);
        if (!image.naturalWidth || !image.naturalHeight) {
          throw new Error('تعذّر قراءة صورة إيصال.');
        }
        captures.push({ png, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight });
        setRosterReceiptsProgress({ done: i + 1, total: list.length });
        // Yield so the progress counter paints and the UI stays responsive.
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
      const blob = await createMultiReceiptPdf(captures);
      const outcome = await deliverRosterFile(
        new File([blob], rosterReceiptsPdfFileName(selectedClinic, formatLocalDate()), { type: 'application/pdf' }),
        'إيصالات الكشف',
      );
      if (outcome === 'cancelled') {
        // The user closed the iOS share sheet on purpose — nothing to report.
        return;
      }
      setRosterMenuOpen(false);
    } catch {
      alert('تعذّر تجهيز ملف إيصالات الكشف. جرّب خيار «طباعة PDF» أو «تحميل كصورة» بدلاً من ذلك.');
    } finally {
      setBatchReceiptAppointment(null);
      setRosterReceiptsProgress(null);
      setRosterReceiptsBusy(false);
    }
  };

  const isAdmin = currentUser?.role?.toUpperCase() === 'ADMIN';
  const isDoctor = currentUser?.role?.toUpperCase() === 'DOCTOR';
  const isReceptionist =
    currentUser?.role?.toUpperCase() === 'RECEPTIONIST' ||
    currentUser?.username?.toLowerCase() === 'reception' ||
    (!isAdmin && !isDoctor);

  return (
    <div className="min-h-screen bg-[#F6F9FB] flex flex-col text-right">
      <style jsx global>{`
        @media print {
          body {
            background: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          body * {
            visibility: hidden;
          }
          #printable-walkin-receipt, #printable-walkin-receipt *,
          #printable-queue-receipt, #printable-queue-receipt * {
            visibility: visible;
          }
          #printable-walkin-receipt,
          #printable-queue-receipt {
            position: absolute !important;
            top: 0 !important;
            left: 0 !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 24px !important;
            border: 2px solid #087F78 !important;
            border-radius: 12px !important;
            background: #ffffff !important;
          }
          header, nav, button, .no-print {
            display: none !important;
          }
        }
      `}</style>
      
      {/* Top Staff Header */}
      <header className="bg-white border-b border-[#E2E8EE] sticky top-0 z-30 shadow-2xs no-print">
        <div className="max-w-[1250px] mx-auto px-3 sm:px-6 h-16 sm:h-18 flex items-center justify-between gap-2">
          
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <Link href="/" className="transition-transform hover:scale-105 shrink-0" title="العودة للرئيسية">
              <Image
                src="/logo-main.png"
                alt="شعار مستشفى الأطفال التخصصي بالبحيرة"
                width={44}
                height={44}
                className="w-8 sm:w-11 h-auto object-contain drop-shadow-xs"
                priority
              />
            </Link>
            <div className="min-w-0">
              <span className="text-xs sm:text-base font-bold text-[#124E4A] block truncate">
                لوحة تحكم العيادات الخارجية
              </span>
              <span className="text-3xs sm:text-2xs text-[#8493A6] block truncate">
                مستشفى الأطفال التخصصي بالبحيرة
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {/* Quick Walk-in Booking Button */}
            {(isReceptionist || isAdmin) && (
              <button
                onClick={() => setShowWalkInModal(true)}
                className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-2xs sm:text-xs font-bold shadow-xs transition-colors shrink-0"
                title="تسجيل مريض حضر للمستشفى مباشرة"
              >
                <UserPlus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>حجز حضوري سريع</span>
              </button>
            )}

            {currentUser && (
              <div className="flex flex-col text-left text-2xs sm:text-xs bg-slate-50 px-2 sm:px-3 py-1 rounded-xl border border-slate-200 shrink-0">
                <span className="font-bold text-[#163C3A] max-w-[120px] sm:max-w-[200px] truncate">{currentUser.name}</span>
                <span className="text-[#087F78] text-3xs font-semibold">
                  {currentUser.role === 'ADMIN'
                    ? '🛡️ مدير النظام'
                    : currentUser.role === 'DOCTOR'
                    ? '🩺 طبيب العيادة'
                    : '📋 الاستقبال والحجز'}
                </span>
              </div>
            )}

            <button
              onClick={() => {
                setPwdError(null);
                setPwdSuccess(null);
                setCurrentPwd('');
                setNewPwd('');
                setConfirmPwd('');
                setShowChangePassword(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-xl text-2xs sm:text-xs font-semibold text-[#087F78] hover:bg-emerald-50 border border-emerald-200 transition-colors shrink-0"
              title="تغيير كلمة المرور"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">تغيير كلمة المرور</span>
            </button>

            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-xl text-2xs sm:text-xs font-semibold text-red-600 hover:bg-red-50 border border-red-200 transition-colors shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>خروج</span>
            </button>
          </div>

        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 max-w-[1250px] w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-6">
        
        {/* Callout Broadcast Alert */}
        {activeCallout && (
          <div className="p-3.5 sm:p-4 rounded-2xl bg-blue-600 text-white flex items-center justify-between gap-2 shadow-lg animate-in slide-in-from-top duration-300">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <Megaphone className="w-4 h-4 sm:w-5 sm:h-5 text-white animate-bounce" />
              </div>
              <div className="min-w-0">
                <span className="text-3xs sm:text-xs uppercase tracking-wider font-bold text-blue-200 block">
                  تنبيه نداء المريض بالعيادة
                </span>
                <span className="text-xs sm:text-base font-extrabold truncate block">{activeCallout}</span>
              </div>
            </div>
            <button
              onClick={() => setActiveCallout(null)}
              className="text-xs bg-white/20 hover:bg-white/30 px-2.5 py-1 rounded-lg shrink-0"
            >
              إغلاق
            </button>
          </div>
        )}

        {/* Appointments Load Error Banner */}
        {appointmentsError && (
          <div className="p-3.5 sm:p-4 rounded-2xl bg-red-50 border border-red-200 text-red-700 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertCircle className="w-5 h-5 text-red-500 shrink-0" />
              <span className="text-xs sm:text-sm font-semibold">{appointmentsError}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => setRefreshKey((k) => k + 1)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-2xs sm:text-xs font-bold transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>إعادة المحاولة</span>
              </button>
              <button
                onClick={() => setAppointmentsError(null)}
                className="px-2.5 py-1.5 rounded-lg text-red-600 hover:bg-red-100 text-2xs sm:text-xs font-bold transition-colors"
              >
                إخفاء
              </button>
            </div>
          </div>
        )}

        {/* Role Tabs */}
        <div className="flex items-center justify-between border-b border-[#E2E8EE] pb-2 sm:pb-3 overflow-hidden">
          <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto max-w-full pb-1 scrollbar-none touch-pan-x whitespace-nowrap">
            <button
              onClick={() => setActiveTab('QUEUE')}
              className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all shrink-0 ${
                activeTab === 'QUEUE'
                  ? 'bg-[#087F78] text-white shadow-xs'
                  : 'text-[#163C3A] hover:bg-slate-100 bg-white border border-[#E2E8EE]'
              }`}
            >
              <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>طابور العيادة والحجوزات</span>
            </button>

            <button
              onClick={() => setActiveTab('LIVE_QUEUE')}
              className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all shrink-0 ${
                activeTab === 'LIVE_QUEUE'
                  ? 'bg-[#087F78] text-white shadow-xs'
                  : 'text-[#163C3A] hover:bg-slate-100 bg-white border border-[#E2E8EE]'
              }`}
            >
              <Radio className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400 animate-pulse" />
              <span>طابور الكشف المباشر (Live Queue)</span>
            </button>

            {(isReceptionist || isAdmin || isDoctor) && (
              <button
                onClick={() => setActiveTab('CANCELLATIONS')}
                className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all shrink-0 ${
                  activeTab === 'CANCELLATIONS'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-[#163C3A] hover:bg-slate-100 bg-white border border-[#E2E8EE]'
                }`}
              >
                <AlertCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>طلبات الإلغاء</span>
                {(Array.isArray(cancellationRequests) ? cancellationRequests : []).filter((r) => r?.status === 'PENDING').length > 0 && (
                  <span className="bg-red-500 text-white text-3xs font-extrabold px-1.5 py-0.5 rounded-full animate-pulse">
                    {(Array.isArray(cancellationRequests) ? cancellationRequests : []).filter((r) => r?.status === 'PENDING').length}
                  </span>
                )}
              </button>
            )}

            {isAdmin && (
              <>
                <button
                  onClick={() => setActiveTab('CLINICS')}
                  className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all shrink-0 ${
                    activeTab === 'CLINICS'
                      ? 'bg-[#087F78] text-white shadow-xs'
                      : 'text-[#163C3A] hover:bg-slate-100 bg-white border border-[#E2E8EE]'
                  }`}
                >
                  <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  <span>إدارة العيادات والسعة</span>
                </button>

                <button
                  onClick={() => setActiveTab('AUDIT')}
                  className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all shrink-0 ${
                    activeTab === 'AUDIT'
                      ? 'bg-[#087F78] text-white shadow-xs'
                      : 'text-[#163C3A] hover:bg-slate-100 bg-white border border-[#E2E8EE]'
                  }`}
                >
                  <History className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  <span>سجل العمليات</span>
                </button>

                <button
                  onClick={() => setActiveTab('CMS')}
                  className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all shrink-0 ${
                    activeTab === 'CMS'
                      ? 'bg-[#087F78] text-white shadow-xs'
                      : 'text-[#163C3A] hover:bg-slate-100 bg-white border border-[#E2E8EE]'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  <span>إدارة الموقع (CMS)</span>
                </button>

                <button
                  onClick={() => setActiveTab('STAFF')}
                  className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all shrink-0 ${
                    activeTab === 'STAFF'
                      ? 'bg-[#087F78] text-white shadow-xs'
                      : 'text-[#163C3A] hover:bg-slate-100 bg-white border border-[#E2E8EE]'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  <span>إدارة الموظفين</span>
                </button>
              </>
            )}
          </div>

          <div className="text-xs text-[#8493A6] hidden xl:block shrink-0 pr-2">
            {isDoctor ? '🩺 وضع شاشة الطبيب المباشر' : isAdmin ? '🛡️ وضع مدير المستشفى الكامل' : '📋 وضع موظف الاستقبال والتنظيم'}
          </div>
        </div>

        {/* TAB 1: QUEUE & APPOINTMENTS */}
        {activeTab === 'QUEUE' && (
          <>
            {/* Metric Cards Row: إجمالي المسجلين / في الانتظار / تم التخطي / تم الكشف */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3.5">
              <div className="bg-white rounded-xl sm:rounded-2xl border border-[#E2E8EE] p-3 sm:p-4 text-right shadow-2xs">
                <span className="text-3xs sm:text-2xs font-semibold text-[#8493A6] block">إجمالي المسجلين</span>
                <span className="text-xl sm:text-2xl font-black text-[#124E4A] font-mono mt-0.5 sm:mt-1 block">{totalCount}</span>
                {pendingCount > 0 && (
                  <span className="text-3xs text-amber-600 font-bold block mt-0.5">منهم {pendingCount} بانتظار التأكيد</span>
                )}
              </div>

              <div className="bg-white rounded-xl sm:rounded-2xl border border-[#B2DFDB] bg-[#E6F4F2]/40 p-3 sm:p-4 text-right shadow-2xs">
                <span className="text-3xs sm:text-2xs font-semibold text-[#087F78] block">في الانتظار</span>
                <span className="text-xl sm:text-2xl font-black text-[#087F78] font-mono mt-0.5 sm:mt-1 block">{waitingCount}</span>
                <span className="text-3xs text-[#8493A6] font-bold block mt-0.5">منهم {checkedInCount} في الدور</span>
              </div>

              <div className="bg-white rounded-xl sm:rounded-2xl border border-orange-200 bg-orange-50/40 p-3 sm:p-4 text-right shadow-2xs">
                <span className="text-3xs sm:text-2xs font-semibold text-[#C2410C] block">تم التخطي</span>
                <span className="text-xl sm:text-2xl font-black text-[#C2410C] font-mono mt-0.5 sm:mt-1 block">{skippedCount}</span>
              </div>

              <div className="bg-white rounded-xl sm:rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3 sm:p-4 text-right shadow-2xs">
                <span className="text-3xs sm:text-2xs font-semibold text-emerald-700 block">تم الكشف</span>
                <span className="text-xl sm:text-2xl font-black text-emerald-700 font-mono mt-0.5 sm:mt-1 block">{completedCount}</span>
              </div>
            </div>

            {/* Filter and Search Bar */}
            <div className="bg-white rounded-2xl border border-[#E2E8EE] p-3 sm:p-4 shadow-2xs space-y-3">
              
              {/* Date Filter Row */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Calendar className="w-4 h-4 text-[#087F78]" />
                    <span className="text-xs font-bold text-[#124E4A]">فلترة التاريخ:</span>
                  </div>
                  
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      onClick={() => setDateFilterType('TODAY')}
                      className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                        dateFilterType === 'TODAY'
                          ? 'bg-[#087F78] text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      اليوم
                    </button>
                    <button
                      onClick={() => setDateFilterType('TOMORROW')}
                      className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                        dateFilterType === 'TOMORROW'
                          ? 'bg-[#087F78] text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      غداً
                    </button>
                    <button
                      onClick={() => setDateFilterType('ALL')}
                      className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                        dateFilterType === 'ALL'
                          ? 'bg-[#087F78] text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      كل التواريخ
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2">
                  <span className="text-2xs text-[#8493A6] shrink-0">أو حدد تاريخاً:</span>
                  <input
                    type="date"
                    value={customDate}
                    onChange={(e) => {
                      setCustomDate(e.target.value);
                      setDateFilterType('CUSTOM');
                    }}
                    className="flex-1 sm:flex-initial px-2.5 py-1 text-xs rounded-lg border border-[#E2E8EE] text-[#163C3A] font-mono"
                  />
                </div>
              </div>

              {/* Search, Clinic, and Status Controls */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {/* Search Input */}
                  <div className="relative sm:col-span-1">
                    <Search className="w-4 h-4 text-[#8493A6] absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="ابحث باسم المريض أو الهاتف أو الكود..."
                      className="w-full pr-9 pl-3 py-2 rounded-xl border border-[#E2E8EE] text-xs text-[#163C3A] text-right focus:border-[#087F78] bg-[#F6F9FB]"
                    />
                  </div>

                  {/* Clinic Filter */}
                  <select
                    value={selectedClinic}
                    onChange={(e) => setSelectedClinic(e.target.value)}
                    disabled={isDoctor && !!currentUser?.clinicId}
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8EE] text-xs font-semibold text-[#163C3A] bg-white focus:border-[#087F78]"
                  >
                    {!isDoctor && <option value="ALL">جميع العيادات</option>}
                    {clinics.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>

                  {/* Status Filter */}
                  <select
                    value={selectedStatus}
                    onChange={(e) => setSelectedStatus(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8EE] text-xs font-semibold text-[#163C3A] bg-white focus:border-[#087F78]"
                  >
                    <option value="ALL">جميع الحالات</option>
                    <option value="PENDING_REVIEW">قيد المراجعة</option>
                    <option value="CONFIRMED">مؤكد (في الانتظار)</option>
                    <option value="CHECKED_IN">حضر المريض (في الدور)</option>
                    <option value="SKIPPED">تم التخطي (بانتظار العودة)</option>
                    <option value="COMPLETED">مكتمل (تم الكشف)</option>
                    <option value="CANCELLED">ملغي</option>
                  </select>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2 pt-1 border-t border-slate-50 flex-wrap">
                  {(isReceptionist || isAdmin) && (
                    <button
                      onClick={() => setShowWalkInModal(true)}
                      className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-xs transition-colors"
                      title="تسجيل مريض حضر للمستشفى مباشرة"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>حجز حضوري سريع</span>
                    </button>
                  )}
                  <button
                    onClick={() => setActiveTab('LIVE_QUEUE')}
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-[#087F78] border border-teal-200 text-xs font-bold transition-colors cursor-pointer"
                    title="فتح شاشة النداء المباشر والتحكم في الطابور"
                  >
                    <PlayCircle className="w-4 h-4 text-[#087F78]" />
                    <span>شاشة النداء المباشر</span>
                  </button>
                  <button
                    onClick={() => setRefreshKey((k) => k + 1)}
                    className="p-2 rounded-xl border border-[#E2E8EE] hover:bg-slate-50 text-[#8493A6] hover:text-[#087F78] transition-colors"
                    title="تحديث البيانات"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                  {/* Roster print actions: the user chooses up front — open,
                      print / save as PDF, download as an image, or print
                      all receipts of the roster cases in one PDF. */}
                  <div className="relative flex-1 sm:flex-initial">
                    <button
                      onClick={() => setRosterMenuOpen((open) => !open)}
                      aria-haspopup="menu"
                      aria-expanded={rosterMenuOpen}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8EE] text-xs font-semibold text-[#163C3A] hover:bg-slate-50 transition-colors"
                      title="خيارات الكشف: فتح أو طباعة PDF أو تحميل كصورة أو طباعة إيصالات الكشف"
                    >
                      <Printer className="w-3.5 h-3.5 text-[#087F78]" />
                      <span>طباعة الكشف</span>
                      <ChevronDown className="w-3.5 h-3.5 text-[#8493A6]" />
                    </button>
                    {rosterMenuOpen && (
                      <>
                        <button
                          aria-label="إغلاق قائمة خيارات الكشف"
                          className="fixed inset-0 z-40 cursor-default"
                          onClick={() => setRosterMenuOpen(false)}
                        />
                        <div
                          role="menu"
                          className="absolute left-0 top-full z-50 mt-2 w-64 rounded-xl border border-[#E2E8EE] bg-white shadow-lg overflow-hidden text-right"
                        >
                          <button
                            role="menuitem"
                            onClick={handleRosterOpen}
                            disabled={rosterReceiptsBusy}
                            className="w-full flex items-start gap-2.5 px-3.5 py-2.5 hover:bg-slate-50 transition-colors text-right disabled:opacity-50"
                          >
                            <Eye className="w-4 h-4 mt-0.5 shrink-0 text-[#087F78]" />
                            <span>
                              <span className="block text-xs font-bold text-[#163C3A]">فتح</span>
                              <span className="block text-3xs text-slate-500">عرض الكشف في نافذة جديدة</span>
                            </span>
                          </button>
                          <button
                            role="menuitem"
                            onClick={handleRosterPrintPdf}
                            disabled={rosterPdfBusy || rosterReceiptsBusy}
                            className="w-full flex items-start gap-2.5 px-3.5 py-2.5 border-t border-[#E2E8EE] hover:bg-slate-50 transition-colors text-right disabled:opacity-50"
                          >
                            <FileText className="w-4 h-4 mt-0.5 shrink-0 text-[#087F78]" />
                            <span>
                              <span className="block text-xs font-bold text-[#163C3A]">
                                {rosterPdfBusy ? 'جارٍ تجهيز ملف PDF…' : 'طباعة PDF'}
                              </span>
                              <span className="block text-3xs text-slate-500">طباعة الكشف أو حفظه PDF</span>
                            </span>
                          </button>
                          <button
                            role="menuitem"
                            onClick={handleRosterDownloadImage}
                            disabled={rosterImageBusy || rosterReceiptsBusy}
                            className="w-full flex items-start gap-2.5 px-3.5 py-2.5 border-t border-[#E2E8EE] hover:bg-slate-50 transition-colors text-right disabled:opacity-50"
                          >
                            <Download className="w-4 h-4 mt-0.5 shrink-0 text-[#087F78]" />
                            <span>
                              <span className="block text-xs font-bold text-[#163C3A]">
                                {rosterImageBusy ? 'جارٍ تجهيز الصورة…' : 'تحميل كصورة'}
                              </span>
                              <span className="block text-3xs text-slate-500">تنزيل الكشف كصورة PNG</span>
                            </span>
                          </button>
                          <button
                            role="menuitem"
                            onClick={handleRosterPrintAllReceipts}
                            disabled={rosterReceiptsBusy || displayedAppointments.length === 0}
                            className="w-full flex items-start gap-2.5 px-3.5 py-2.5 border-t border-[#E2E8EE] hover:bg-slate-50 transition-colors text-right disabled:opacity-50"
                          >
                            <Receipt className="w-4 h-4 mt-0.5 shrink-0 text-[#087F78]" />
                            <span>
                              <span className="block text-xs font-bold text-[#163C3A]">
                                {rosterReceiptsBusy && rosterReceiptsProgress
                                  ? `جارٍ تجهيز الإيصالات (${rosterReceiptsProgress.done}/${rosterReceiptsProgress.total})…`
                                  : 'طباعة إيصالات الكشف'}
                              </span>
                              <span className="block text-3xs text-slate-500">
                                {displayedAppointments.length === 0
                                  ? 'لا توجد حالات في الكشف الحالي'
                                  : `إيصال لكل حالة في الكشف (${displayedAppointments.length}) — ملف PDF واحد`}
                              </span>
                            </span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

            </div>

            {/* Appointments Table / Roster */}
            <div className="bg-white rounded-2xl border border-[#E2E8EE] shadow-2xs overflow-hidden">
              {/* Queue Category Sub-Tabs (Pending Confirmation vs Confirmed vs All) */}
              <div className="flex items-center gap-1 sm:gap-2 border-b border-[#E2E8EE] px-3 sm:px-5 pt-3 bg-slate-50/70 overflow-x-auto no-print">
                <button
                  type="button"
                  onClick={() => setQueueSubTab('PENDING')}
                  className={`flex items-center gap-1.5 sm:gap-2 pb-2.5 px-3 text-xs sm:text-sm font-bold border-b-2 transition-all cursor-pointer shrink-0 ${
                    queueSubTab === 'PENDING'
                      ? 'border-amber-500 text-amber-800'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Clock className="w-4 h-4 text-amber-500" />
                  <span>بانتظار التأكيد (قيد المراجعة)</span>
                  <span className="px-2 py-0.5 rounded-full text-3xs font-extrabold bg-amber-100 text-amber-800">
                    {pendingQueueCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setQueueSubTab('CONFIRMED')}
                  className={`flex items-center gap-1.5 sm:gap-2 pb-2.5 px-3 text-xs sm:text-sm font-bold border-b-2 transition-all cursor-pointer shrink-0 ${
                    queueSubTab === 'CONFIRMED'
                      ? 'border-[#087F78] text-[#087F78]'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>الحجوزات المؤكدة (طابور الحضور)</span>
                  <span className="px-2 py-0.5 rounded-full text-3xs font-extrabold bg-emerald-100 text-emerald-800">
                    {confirmedQueueCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setQueueSubTab('ALL')}
                  className={`flex items-center gap-1.5 sm:gap-2 pb-2.5 px-3 text-xs sm:text-sm font-bold border-b-2 transition-all cursor-pointer shrink-0 ${
                    queueSubTab === 'ALL'
                      ? 'border-[#124E4A] text-[#124E4A]'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Users className="w-4 h-4 text-slate-500" />
                  <span>الكل</span>
                  <span className="px-2 py-0.5 rounded-full text-3xs font-extrabold bg-slate-200 text-slate-700">
                    {allQueueCount}
                  </span>
                </button>
              </div>
              {loading ? (
                <div className="p-12 text-center text-xs text-[#8493A6]">جاري تحميل جدول الحجوزات...</div>
              ) : appointments.length === 0 ? (
                <div className="p-12 text-center text-xs text-[#8493A6] space-y-3">
                  <AlertCircle className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="font-semibold text-slate-700 text-sm">
                    لا توجد حجوزات مسجلة لتاريخ {dateFilterType === 'TODAY' ? 'اليوم' : dateFilterType === 'TOMORROW' ? 'غداً' : 'المحدد'}
                  </p>
                  <p className="text-xs text-slate-500">
                    إذا قمت بتسجيل حجز لتاريخ قادم، يرجى النقر على زر &quot;غداً&quot; أو &quot;عرض كل المواعيد&quot; أدناه:
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-2">
                    {dateFilterType !== 'TOMORROW' && (
                      <button
                        onClick={() => setDateFilterType('TOMORROW')}
                        className="px-3.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#087F78] text-xs font-bold border border-teal-200 transition-colors cursor-pointer"
                      >
                        عرض حجوزات الغد (المواعيد القادمة)
                      </button>
                    )}
                    {dateFilterType !== 'ALL' && (
                      <button
                        onClick={() => setDateFilterType('ALL')}
                        className="px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                      >
                        عرض كل المواعيد
                      </button>
                    )}
                  </div>
                </div>
              ) : displayedAppointments.length === 0 ? (
                <div className="p-10 text-center text-xs text-[#8493A6] space-y-2.5">
                  <AlertCircle className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="font-bold text-slate-700 text-sm">
                    {queueSubTab === 'PENDING'
                      ? 'لا توجد حجوزات بانتظار التأكيد حالياً في هذا التاريخ'
                      : queueSubTab === 'CONFIRMED'
                      ? 'لا توجد حجوزات مؤكدة في طابور الحضور حالياً في هذا التاريخ'
                      : 'لا توجد نتائج مطابقة'}
                  </p>
                  <p className="text-2xs text-slate-400">
                    يمكنك التبديل إلى تبويب &quot;الكل&quot; أو اختيار تاريخ آخر لعرض باقي المواعيد.
                  </p>
                  <button
                    type="button"
                    onClick={() => setQueueSubTab('ALL')}
                    className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#087F78] text-xs font-bold border border-teal-200 transition-colors cursor-pointer"
                  >
                    عرض جميع الحالات ({allQueueCount})
                  </button>
                </div>
              ) : (
                <>
                  {/* Dedicated Mobile Card View (Optimized for Phones < 768px) */}
                  <div className="block md:hidden divide-y divide-slate-100">
                    {displayedAppointments.map((apt) => {
                      const status = getStatusDisplay(apt.status);
                      const hasPendingCancel =
                        apt?.hasPendingCancellation ||
                        (Array.isArray(cancellationRequests) ? cancellationRequests : []).some(
                          (r) =>
                            r &&
                            (r.appointmentId === apt?.id ||
                              (r.referenceNumber && apt?.referenceNumber && r.referenceNumber === apt.referenceNumber)) &&
                            r.status === 'PENDING'
                        );

                      return (
                        <div key={apt.id} className="p-3.5 space-y-3 bg-white hover:bg-slate-50/50 transition-colors">
                          
                          {/* Card Top: Reference, Status Badge */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono font-black text-sm text-[#124E4A] tracking-wide">
                                {apt.referenceNumber}
                              </span>
                            </div>
                            <span
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-3xs font-bold border shrink-0"
                              style={{
                                backgroundColor: status.bg,
                                color: status.color,
                                borderColor: status.border,
                              }}
                            >
                              <span>{status.label}</span>
                            </span>
                          </div>

                          {/* Patient Name & Details */}
                          <div>
                            <div className="text-sm font-bold text-[#163C3A] leading-tight">{apt.patientName}</div>
                            {(apt.patientAge || apt.patientAddress) && (
                              <div className="text-2xs text-[#8493A6] mt-0.5">
                                {apt.patientAge && <span>{apt.patientAge}</span>}
                                {apt.patientAge && apt.patientAddress && <span> — </span>}
                                {apt.patientAddress && <span>{apt.patientAddress}</span>}
                              </div>
                            )}
                          </div>

                          {/* Clinic, Date & Time Block */}
                          <div className="grid grid-cols-2 gap-2 text-2xs p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                            <div>
                              <span className="text-[#8493A6] block text-3xs">العيادة</span>
                              <span className="font-bold text-[#087F78] block truncate">{apt.clinicName}</span>
                            </div>
                            <div>
                              <span className="text-[#8493A6] block text-3xs">الموعد</span>
                              <span className="font-semibold text-[#163C3A] block">
                                {formatArabicDate(apt.appointmentDate)}
                              </span>
                              <span className="font-semibold text-[#163C3A] block">
                                الساعة {apt.appointmentTime}
                              </span>
                            </div>
                          </div>

                          {/* Direct Phone Call Link */}
                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <span className="text-3xs text-[#8493A6]">هاتف التواصل:</span>
                            <a
                              href={`tel:${apt.phoneNumber}`}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#087F78] text-xs font-mono font-bold border border-teal-200 transition-colors"
                              title="اتصال هاتفي مباشر"
                            >
                              <Phone className="w-3.5 h-3.5 text-[#087F78]" />
                              <span dir="ltr">{apt.phoneNumber}</span>
                            </a>
                          </div>

                          {/* Pending Cancellation Alert if any */}
                          {hasPendingCancel && (
                            <button
                              type="button"
                              onClick={() => setActiveTab('CANCELLATIONS')}
                              className="w-full flex items-center justify-center gap-1.5 p-2 rounded-xl bg-amber-50 text-amber-900 border border-amber-300 text-2xs font-bold hover:bg-amber-100 transition-colors cursor-pointer"
                            >
                              <AlertCircle className="w-3.5 h-3.5 text-amber-600 animate-pulse shrink-0" />
                              <span>يوجد طلب إلغاء معلق لهذا الحجز (انقر للمراجعة)</span>
                            </button>
                          )}

                          {/* Action Buttons for Mobile View */}
                          <div className="pt-2 border-t border-slate-100 space-y-2">
                            {/* Receipt + WhatsApp row (mobile): the WhatsApp button sits next to «عرض الإيصال» on CONFIRMED bookings */}
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => setReceiptApt(apt)}
                                className="flex-1 py-2.5 px-3 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                                title="عرض إيصال الموعد وطباعته"
                              >
                                <Receipt className="w-3.5 h-3.5 text-[#087F78]" />
                                <span>عرض الإيصال</span>
                              </button>
                              {apt.status === 'CONFIRMED' && (isReceptionist || isAdmin) && (
                                <button
                                  type="button"
                                  onClick={() => openWhatsAppTicket(apt)}
                                  className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1 shrink-0"
                                  title="فتح رسالة واتساب جاهزة للإرسال"
                                >
                                  <Phone className="w-4 h-4" />
                                  <span>واتساب</span>
                                </button>
                              )}
                            </div>

                            {apt.status === 'PENDING_REVIEW' && (
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => handleStatusChange(apt.id, 'CONFIRMED', 'تمت مراجعة الطلب وتأكيده')}
                                  className="flex-1 py-2.5 px-3 rounded-xl bg-[#087F78] hover:bg-[#124E4A] text-white text-xs font-bold shadow-xs flex items-center justify-center gap-1.5"
                                >
                                  <CheckCircle2 className="w-4 h-4" />
                                  <span>تأكيد الحجز</span>
                                </button>
                                {(isReceptionist || isAdmin) && (
                                  <button
                                    type="button"
                                    onClick={() => openWhatsAppTicket(apt)}
                                    className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1 shrink-0"
                                    title="فتح رسالة واتساب جاهزة للإرسال"
                                  >
                                    <Phone className="w-4 h-4" />
                                    <span>واتساب</span>
                                  </button>
                                )}
                                <button
                                  onClick={() => {
                                    const reason = window.prompt('يرجى إدخال سبب إلغاء الحجز (اختياري):', 'اعتذار من ولي الأمر');
                                    if (reason !== null) {
                                      handleStatusChange(apt.id, 'CANCELLED', reason || 'إلغاء الحجز لعدم استيفاء الشروط');
                                    }
                                  }}
                                  className="py-2.5 px-3.5 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50 border border-red-200 flex items-center justify-center gap-1 shrink-0"
                                >
                                  <XCircle className="w-4 h-4 text-red-500" />
                                  <span>إلغاء</span>
                                </button>
                              </div>
                            )}

                            {apt.status === 'CONFIRMED' && (
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  onClick={() => handleStatusChange(apt.id, 'CHECKED_IN', 'حضر المريض وتم تسجيل الدور ونداؤه')}
                                  className="flex-1 py-2.5 px-3 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold shadow-xs flex items-center justify-center gap-1.5"
                                >
                                  <UserCheck className="w-4 h-4" />
                                  <span>حضور ونداء المريض</span>
                                </button>
                                <button
                                  onClick={() => handleStatusChange(apt.id, 'SKIPPED', 'تم تخطي المريض مؤقتاً (غير متواجد حالياً في قاعة الانتظار)')}
                                  className="py-2.5 px-3.5 rounded-xl text-xs font-semibold text-orange-700 hover:bg-orange-50 border border-orange-200 flex items-center justify-center gap-1 shrink-0"
                                  title="تخطي المريض مؤقتاً والانتقال لمن يليه في الدور"
                                >
                                  <SkipForward className="w-4 h-4 text-orange-600" />
                                  <span>تخطي</span>
                                </button>
                                {(isReceptionist || isAdmin) && (
                                  <button
                                    onClick={() => {
                                      const reason = window.prompt('يرجى إدخال سبب إلغاء الحجز (اختياري):', 'اعتذار من ولي الأمر');
                                      if (reason !== null) {
                                        handleStatusChange(apt.id, 'CANCELLED', reason || 'إلغاء الحجز بواسطة موظف الاستقبال');
                                      }
                                    }}
                                    className="py-2.5 px-3.5 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50 border border-red-200 flex items-center justify-center gap-1 shrink-0"
                                  >
                                    <XCircle className="w-4 h-4 text-red-500" />
                                    <span>إلغاء</span>
                                  </button>
                                )}
                              </div>
                            )}

                            {apt.status === 'CHECKED_IN' && (
                              <div className="space-y-2">
                                <div className="flex items-center gap-2">
                                  <button
                                    onClick={() => handleRecall(apt.id)}
                                    className="flex-1 py-2.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs flex items-center justify-center gap-1.5"
                                  >
                                    <Volume2 className="w-4 h-4 animate-pulse" />
                                    <span>إعادة النداء 🔊</span>
                                  </button>

                                  <button
                                    onClick={() => handleStatusChange(apt.id, 'SKIPPED', 'تم تخطي المريض مؤقتاً (غير متواجد حالياً في قاعة الانتظار)')}
                                    className="py-2.5 px-3.5 rounded-xl text-xs font-semibold text-orange-700 hover:bg-orange-50 border border-orange-200 flex items-center justify-center gap-1 shrink-0"
                                    title="تخطي المريض الحالي والانتقال لمن يليه"
                                  >
                                    <SkipForward className="w-4 h-4 text-orange-600" />
                                    <span>تخطي</span>
                                  </button>
                                </div>

                                <div className="flex items-center gap-2">
                                  {(isDoctor || isAdmin) && (
                                    <button
                                      onClick={() => handleStatusChange(apt.id, 'COMPLETED', 'تم الكشف وصرف العلاج بنجاح')}
                                      className="flex-1 py-2.5 px-3 rounded-xl bg-[#15803D] hover:bg-emerald-800 text-white text-xs font-bold shadow-xs flex items-center justify-center gap-1.5"
                                    >
                                      <CheckCircle2 className="w-4 h-4" />
                                      <span>إتمام الكشف</span>
                                    </button>
                                  )}

                                  {(isReceptionist || isAdmin) && (
                                    <button
                                      onClick={() => {
                                        const reason = window.prompt('يرجى إدخال سبب إلغاء الحجز (اختياري):', 'انصراف المريض قبل استكمال الكشف');
                                        if (reason !== null) {
                                          handleStatusChange(apt.id, 'CANCELLED', reason || 'إلغاء بواسطة موظف الاستقبال');
                                        }
                                      }}
                                      className="py-2.5 px-3.5 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50 border border-red-200 flex items-center justify-center gap-1 shrink-0"
                                    >
                                      <XCircle className="w-4 h-4 text-red-500" />
                                      <span>إلغاء</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}

                            {apt.status === 'SKIPPED' && (
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => handleStatusChange(apt.id, 'CHECKED_IN', 'إدخال المريض الآن بعد عودته إلى قاعة الانتظار')}
                                  className="flex-1 py-2.5 px-3 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold shadow-xs flex items-center justify-center gap-1.5"
                                  title="إعادة إدخال المريض المتخطى إلى العيادة فوراً"
                                >
                                  <UserCheck className="w-4 h-4" />
                                  <span>إدخال الآن</span>
                                </button>
                                {(isReceptionist || isAdmin) && (
                                  <button
                                    onClick={() => {
                                      const reason = window.prompt('يرجى إدخال سبب إلغاء الحجز (اختياري):', 'انصراف المريض نهائياً');
                                      if (reason !== null) {
                                        handleStatusChange(apt.id, 'CANCELLED', reason || 'إلغاء بواسطة موظف الاستقبال');
                                      }
                                    }}
                                    className="py-2.5 px-3.5 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50 border border-red-200 flex items-center justify-center gap-1 shrink-0"
                                  >
                                    <XCircle className="w-4 h-4 text-red-500" />
                                    <span>إلغاء</span>
                                  </button>
                                )}
                              </div>
                            )}

                            {/* Transfer Clinic Button */}
                            {apt.status !== 'CANCELLED' && apt.status !== 'COMPLETED' && (
                              <button
                                onClick={() => {
                                  setTransferCancellationRequestId(null);
                                  setTransferApt(apt);
                                  const nextClinic = clinics.find((c) => c.id !== apt.clinicId);
                                  if (nextClinic) setTargetClinicId(nextClinic.id);
                                }}
                                className="w-full py-2 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                              >
                                <ArrowRightLeft className="w-3.5 h-3.5" />
                                <span>تحويل المريض لعيادة أخرى</span>
                              </button>
                            )}

                            {apt.status === 'COMPLETED' && (
                              <div className="space-y-2">
                                <div className="text-xs text-emerald-600 font-semibold flex items-center justify-center gap-1 py-1">
                                  <CheckCircle2 className="w-4 h-4" />
                                  <span>تم الكشف واكتمال الإجراءات</span>
                                </div>
                                {(isDoctor || isAdmin) && (
                                  <button
                                    onClick={() => openVisitEdit(apt)}
                                    className="w-full py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                                    title="تعديل ملاحظات الكشف والرسوم أو إعادة فتح الزيارة"
                                  >
                                    <Edit3 className="w-4 h-4" />
                                    <span>تعديل الكشف</span>
                                  </button>
                                )}
                              </div>
                            )}

                            {apt.status === 'CANCELLED' && (
                              <div className="text-xs text-red-500 font-medium text-center py-1">
                                الحجز ملغي
                              </div>
                            )}
                          </div>

                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Full Table View (>= 768px md) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-[#F6F9FB] border-b border-[#E2E8EE] text-[#8493A6] font-semibold">
                        <tr>
                          <th className="py-3 px-4">الكود</th>
                          <th className="py-3 px-4">اسم المريض</th>
                          <th className="py-3 px-4">رقم الهاتف</th>
                          <th className="py-3 px-4">العيادة</th>
                          <th className="py-3 px-4">التاريخ والموعد</th>
                          <th className="py-3 px-4">الحالة</th>
                          <th className="py-3 px-4 text-center">الإجراءات المتاحة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8EE]">
                        {displayedAppointments.map((apt) => {
                          const status = getStatusDisplay(apt.status);
                          return (
                            <tr key={apt.id} className="hover:bg-slate-50/70 transition-colors">
                              
                              {/* Code */}
                              <td className="py-3 px-4 font-mono">
                                <span className="font-bold text-[#124E4A] block">{apt.referenceNumber}</span>
                              </td>

                              {/* Patient Name */}
                              <td className="py-3 px-4">
                                <span className="font-bold text-[#163C3A] text-sm block">{apt.patientName}</span>
                                {apt.patientAge && (
                                  <span className="text-2xs text-[#8493A6] block">{apt.patientAge} {apt.patientAddress ? `— ${apt.patientAddress}` : ''}</span>
                                )}
                              </td>

                              {/* Phone */}
                              <td className="py-3 px-4 font-mono text-[#163C3A]" dir="ltr">
                                {apt.phoneNumber}
                              </td>

                              {/* Clinic */}
                              <td className="py-3 px-4 font-semibold text-[#087F78]">
                                {apt.clinicName}
                              </td>

                              {/* Date & Time */}
                              <td className="py-3 px-4">
                                <span className="block text-[#163C3A]">{formatArabicDate(apt.appointmentDate)}</span>
                                <span className="font-mono text-2xs text-[#8493A6]">الساعة {apt.appointmentTime}</span>
                              </td>

                              {/* Status Badge */}
                              <td className="py-3 px-4">
                                <span
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-2xs font-bold border"
                                  style={{
                                    backgroundColor: status.bg,
                                    color: status.color,
                                    borderColor: status.border,
                                  }}
                                >
                                  <span>{status.label}</span>
                                </span>

                                {(apt?.hasPendingCancellation ||
                                  (Array.isArray(cancellationRequests) ? cancellationRequests : []).some(
                                    (r) =>
                                      r &&
                                      (r.appointmentId === apt?.id ||
                                        (r.referenceNumber && apt?.referenceNumber && r.referenceNumber === apt.referenceNumber)) &&
                                      r.status === 'PENDING'
                                  )) && (
                                  <button
                                    type="button"
                                    onClick={() => setActiveTab('CANCELLATIONS')}
                                    className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-3xs font-extrabold hover:bg-amber-200 transition-colors cursor-pointer"
                                    title="انقر للانتقال ومراجعة طلب الإلغاء"
                                  >
                                    <AlertCircle className="w-3 h-3 text-amber-600 animate-pulse" />
                                    <span>طلب إلغاء معلق</span>
                                  </button>
                                )}
                              </td>

                              {/* Workflow Actions */}
                              <td className="py-3 px-4">
                                <div className="flex items-center justify-center gap-1.5 flex-wrap">
                                  
                                  {/* Action: View Printable Receipt (all statuses) */}
                                  <button
                                    onClick={() => setReceiptApt(apt)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-2xs font-bold"
                                    title="عرض إيصال الموعد وطباعته"
                                  >
                                    <Receipt className="w-3 h-3 text-[#087F78]" />
                                    <span>عرض الإيصال</span>
                                  </button>

                                  {/* Action: Confirm Booking */}
                                  {apt.status === 'PENDING_REVIEW' && (
                                    <>
                                      <button
                                        onClick={() => handleStatusChange(apt.id, 'CONFIRMED', 'تمت مراجعة الطلب وتأكيده')}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#087F78] hover:bg-[#124E4A] text-white text-2xs font-bold shadow-2xs"
                                      >
                                        <CheckCircle2 className="w-3 h-3" />
                                        <span>تأكيد الحجز</span>
                                      </button>
                                      {(isReceptionist || isAdmin) && (
                                        <button
                                          type="button"
                                          onClick={() => openWhatsAppTicket(apt)}
                                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-2xs font-bold shadow-2xs"
                                          title="فتح رسالة واتساب جاهزة للإرسال"
                                        >
                                          <Phone className="w-3 h-3" />
                                          <span>واتساب</span>
                                        </button>
                                      )}
                                      <button
                                        onClick={() => {
                                          const reason = window.prompt('يرجى إدخال سبب إلغاء الحجز (اختياري):', 'اعتذار من ولي الأمر');
                                          if (reason !== null) {
                                            handleStatusChange(apt.id, 'CANCELLED', reason || 'إلغاء الحجز لعدم استيفاء الشروط');
                                          }
                                        }}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-2xs text-red-600 hover:bg-red-50 border border-red-200"
                                        title="إلغاء طلب الحجز"
                                      >
                                        <XCircle className="w-3 h-3 text-red-500" />
                                        <span>إلغاء</span>
                                      </button>
                                    </>
                                  )}

                                  {/* Action: Call Patient */}
                                  {apt.status === 'CONFIRMED' && (
                                    <>
                                      {(isReceptionist || isAdmin) && (
                                        <button
                                          type="button"
                                          onClick={() => openWhatsAppTicket(apt)}
                                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-2xs font-bold shadow-2xs"
                                          title="فتح رسالة واتساب جاهزة للإرسال"
                                        >
                                          <Phone className="w-3 h-3" />
                                          <span>واتساب</span>
                                        </button>
                                      )}
                                      <button
                                        onClick={() => handleStatusChange(apt.id, 'CHECKED_IN', 'حضر المريض وتم تسجيل الدور ونداؤه')}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-2xs font-bold shadow-2xs"
                                      >
                                        <UserCheck className="w-3 h-3" />
                                        <span>حضور ونداء المريض</span>
                                      </button>
                                      <button
                                        onClick={() => handleStatusChange(apt.id, 'SKIPPED', 'تم تخطي المريض مؤقتاً (غير متواجد حالياً في قاعة الانتظار)')}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-2xs text-orange-700 hover:bg-orange-50 border border-orange-200"
                                        title="تخطي المريض مؤقتاً والانتقال لمن يليه في الدور"
                                      >
                                        <SkipForward className="w-3 h-3 text-orange-600" />
                                        <span>تخطي</span>
                                      </button>
                                      {(isReceptionist || isAdmin) && (
                                        <button
                                          onClick={() => {
                                            const reason = window.prompt('يرجى إدخال سبب إلغاء الحجز (اختياري):', 'اعتذار من ولي الأمر');
                                            if (reason !== null) {
                                              handleStatusChange(apt.id, 'CANCELLED', reason || 'إلغاء الحجز بواسطة موظف الاستقبال');
                                            }
                                          }}
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-2xs text-red-600 hover:bg-red-50 border border-red-200"
                                          title="إلغاء هذا الحجز المؤكد"
                                        >
                                          <XCircle className="w-3 h-3 text-red-500" />
                                          <span>إلغاء الحجز</span>
                                        </button>
                                      )}
                                    </>
                                  )}

                                  {/* Action: Recall Patient */}
                                  {apt.status === 'CHECKED_IN' && (
                                    <>
                                      <button
                                        onClick={() => handleRecall(apt.id)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-2xs font-bold shadow-2xs"
                                        title="إعادة بث نداء صوتي وبصري على شاشة الانتظار"
                                      >
                                        <Volume2 className="w-3 h-3 animate-pulse" />
                                        <span>إعادة النداء 🔊</span>
                                      </button>

                                      <button
                                        onClick={() => handleStatusChange(apt.id, 'SKIPPED', 'تم تخطي المريض مؤقتاً (غير متواجد حالياً في قاعة الانتظار)')}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-2xs text-orange-700 hover:bg-orange-50 border border-orange-200"
                                        title="تخطي المريض الحالي والانتقال لمن يليه"
                                      >
                                        <SkipForward className="w-3 h-3 text-orange-600" />
                                        <span>تخطي</span>
                                      </button>

                                      {(isDoctor || isAdmin) && (
                                        <button
                                          onClick={() => handleStatusChange(apt.id, 'COMPLETED', 'تم الكشف وصرف العلاج بنجاح')}
                                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#15803D] hover:bg-emerald-800 text-white text-2xs font-bold shadow-2xs"
                                        >
                                          <CheckCircle2 className="w-3 h-3" />
                                          <span>إتمام الكشف</span>
                                        </button>
                                      )}

                                      {(isReceptionist || isAdmin) && (
                                        <button
                                          onClick={() => {
                                            const reason = window.prompt('يرجى إدخال سبب إلغاء الحجز (اختياري):', 'انصراف المريض قبل استكمال الكشف');
                                            if (reason !== null) {
                                              handleStatusChange(apt.id, 'CANCELLED', reason || 'إلغاء بواسطة موظف الاستقبال');
                                            }
                                          }}
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-2xs text-red-600 hover:bg-red-50 border border-red-200"
                                          title="إلغاء الحجز"
                                        >
                                          <XCircle className="w-3 h-3 text-red-500" />
                                          <span>إلغاء</span>
                                        </button>
                                      )}
                                    </>
                                  )}

                                  {/* Action: Skipped Patient — Re-enter Now */}
                                  {apt.status === 'SKIPPED' && (
                                    <>
                                      <button
                                        onClick={() => handleStatusChange(apt.id, 'CHECKED_IN', 'إدخال المريض الآن بعد عودته إلى قاعة الانتظار')}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-2xs font-bold shadow-2xs"
                                        title="إعادة إدخال المريض المتخطى إلى العيادة فوراً"
                                      >
                                        <UserCheck className="w-3 h-3" />
                                        <span>إدخال الآن</span>
                                      </button>
                                      {(isReceptionist || isAdmin) && (
                                        <button
                                          onClick={() => {
                                            const reason = window.prompt('يرجى إدخال سبب إلغاء الحجز (اختياري):', 'انصراف المريض نهائياً');
                                            if (reason !== null) {
                                              handleStatusChange(apt.id, 'CANCELLED', reason || 'إلغاء بواسطة موظف الاستقبال');
                                            }
                                          }}
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-2xs text-red-600 hover:bg-red-50 border border-red-200"
                                          title="إلغاء حجز المريض المتخطي"
                                        >
                                          <XCircle className="w-3 h-3 text-red-500" />
                                          <span>إلغاء</span>
                                        </button>
                                      )}
                                    </>
                                  )}

                                  {/* Action: Transfer Clinic Modal */}
                                  {apt.status !== 'CANCELLED' && apt.status !== 'COMPLETED' && (
                                    <button
                                      onClick={() => {
                                        setTransferCancellationRequestId(null);
                                        setTransferApt(apt);
                                        const nextClinic = clinics.find((c) => c.id !== apt.clinicId);
                                        if (nextClinic) setTargetClinicId(nextClinic.id);
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-2xs font-bold"
                                      title="تحويل المريض لعيادة أخرى"
                                    >
                                      <ArrowRightLeft className="w-3 h-3" />
                                      <span>تحويل لعيادة</span>
                                    </button>
                                  )}

                                  {apt.status === 'COMPLETED' && (
                                    <>
                                      <span className="text-2xs text-emerald-600 font-semibold flex items-center gap-1">
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        <span>تم الكشف</span>
                                      </span>
                                      {(isDoctor || isAdmin) && (
                                        <button
                                          onClick={() => openVisitEdit(apt)}
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-2xs font-bold"
                                          title="تعديل ملاحظات الكشف والرسوم أو إعادة فتح الزيارة"
                                        >
                                          <Edit3 className="w-3 h-3" />
                                          <span>تعديل الكشف</span>
                                        </button>
                                      )}
                                    </>
                                  )}

                                  {apt.status === 'CANCELLED' && (
                                    <span className="text-2xs text-red-500 font-medium">
                                      ملغي
                                    </span>
                                  )}

                                </div>
                              </td>

                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            {/* PRINTABLE CLINIC EXAMINATION ROSTER (كشف العيادة اليومي للطباعة الرسمية) */}
            {!receiptApt && !walkInSuccessReceipt && (
              <div id="printable-roster-sheet" className="hidden print:block printable-roster-sheet text-right font-sans text-black bg-white p-2">
                {/* Official Hospital Print Header */}
                <div data-roster-header className="border-b-2 border-slate-900 pb-3 mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    {/* The logo must stay a plain <img>: a next/image optimizer URL is exactly what html-to-image fails to re-fetch on WebKit (see lib/logoDataUrl.ts). */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={rosterLogoDataUrl ?? '/bsch-logo.jpg'}
                      alt="شعار مستشفى الأطفال التخصصي بالبحيرة"
                      width={56}
                      height={56}
                      loading="eager"
                      fetchPriority="high"
                      className="w-14 h-14 object-contain"
                    />
                    <div>
                      <h1 className="text-base font-black text-slate-950">مستشفى الأطفال التخصصي بالبحيرة</h1>
                      <p className="text-xs text-slate-700 font-semibold">مديرية الشؤون الصحية بمحافظة البحيرة • إدارة العيادات الخارجية</p>
                      <p className="text-sm font-black text-teal-900 mt-1">
                        كشف حضور ومواعيد المرضى اليومي — {selectedClinic === 'ALL' ? 'جميع العيادات الخارجية' : (clinics.find(c => c.id === selectedClinic)?.name || 'عيادة تخصصية')}
                      </p>
                    </div>
                  </div>
                  <div className="text-left text-xs font-mono border border-slate-300 p-2 rounded-lg bg-slate-50">
                    <div><span className="text-slate-500">تاريخ الكشف: </span><strong>{dateFilterType === 'TODAY' ? formatArabicDate(formatLocalDate()) : dateFilterType === 'TOMORROW' ? 'حجوزات الغد' : customDate ? formatArabicDate(customDate) : 'كافة التواريخ'}</strong></div>
                    <div><span className="text-slate-500">توقيت الطباعة: </span><span>{new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span></div>
                    <div><span className="text-slate-500">تصنيف الكشف: </span><strong>{queueSubTab === 'CONFIRMED' ? 'الحجوزات المؤكدة (طابور الحضور)' : queueSubTab === 'PENDING' ? 'الحجوزات قيد المراجعة' : 'جميع الحالات المسجلة'}</strong></div>
                    {selectedStatus !== 'ALL' && (
                      <div><span className="text-slate-500">الحالة: </span><strong>{getRosterStatusFilterLabel(selectedStatus)}</strong></div>
                    )}
                    {searchQuery.trim() !== '' && (
                      <div><span className="text-slate-500">بحث: </span><strong>{searchQuery}</strong></div>
                    )}
                    <div><span className="text-slate-500">إجمالي الحالات: </span><strong className="text-teal-900">{displayedAppointments.length} مريض</strong></div>
                  </div>
                </div>

                {/* Roster Table */}
                {displayedAppointments.length === 0 ? (
                  <div className="text-center py-10 border border-dashed border-slate-300 rounded-xl text-slate-500 text-sm">
                    لا توجد حالات مسجلة في هذا الكشف لتاريخ {dateFilterType === 'TODAY' ? 'اليوم' : dateFilterType === 'TOMORROW' ? 'غداً' : 'المحدد'}.
                  </div>
                ) : (
                  <table className="w-full text-right text-xs border-collapse border border-slate-400">
                    <thead>
                      <tr className="bg-slate-100 text-slate-900 border-b-2 border-slate-400">
                        <th className="border border-slate-400 py-2 px-3 font-black">اسم الطفل / المريض</th>
                        <th className="border border-slate-400 py-2 px-2 text-center w-16 font-black">السن</th>
                        <th className="border border-slate-400 py-2 px-2 text-center w-28 font-black font-mono">رقم الهاتف</th>
                        <th className="border border-slate-400 py-2 px-3 font-black">العيادة / الخدمة</th>
                        <th className="border border-slate-400 py-2 px-2 text-center w-24 font-black">الحالة</th>
                        <th className="border border-slate-400 py-2 px-3 text-center min-w-[140px] font-black">ملاحظات الكشف / توقيع الطبيب</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayedAppointments.map((apt) => (
                        <tr key={apt.id} className="border-b border-slate-300 hover:bg-slate-50">
                          <td className="border border-slate-300 py-2 px-3 font-bold text-slate-950">
                            {apt.patientName}
                          </td>
                          <td className="border border-slate-300 py-2 px-2 text-center text-slate-800">
                            {apt.patientAge || '—'}
                          </td>
                          <td className="border border-slate-300 py-2 px-2 text-center font-mono text-slate-900" dir="ltr">
                            {apt.phoneNumber || '—'}
                          </td>
                          <td className="border border-slate-300 py-2 px-3 text-slate-800">
                            <span className="font-semibold block">{apt.clinicName}</span>
                            {apt.serviceName && <span className="text-3xs text-slate-600 block">{apt.serviceName}</span>}
                          </td>
                          <td className="border border-slate-300 py-2 px-2 text-center font-bold text-slate-800 text-3xs">
                            {getStatusDisplay(apt.status).label}
                          </td>
                          <td className="border border-slate-300 py-2 px-3 text-slate-400">
                            {/* Empty cell for physical handwritten notes/signatures during examination */}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {/* Verification and Signatures Footer */}
                <div className="mt-8 pt-4 border-t border-slate-300 grid grid-cols-3 gap-4 text-xs text-center">
                  <div>
                    <span className="block font-bold text-slate-800 mb-6">مسؤول تنظيم والاستقبال</span>
                    <span className="block border-b border-dotted border-slate-400 w-32 mx-auto"></span>
                  </div>
                  <div>
                    <span className="block font-bold text-slate-800 mb-6">طبيب العيادة المعالج</span>
                    <span className="block border-b border-dotted border-slate-400 w-32 mx-auto"></span>
                  </div>
                  <div>
                    <span className="block font-bold text-slate-800 mb-6">خاتم العيادات الخارجية</span>
                    <div className="w-16 h-16 border-2 border-dashed border-slate-300 rounded-full mx-auto"></div>
                  </div>
                </div>

                <div className="mt-6 text-center text-[10px] text-slate-500">
                  أبو حمص – دمسنا – محافظة البحيرة • مستشفى الأطفال التخصصي
                </div>
              </div>
            )}
          </>
        )}

        {/* TAB: LIVE QUEUE MANAGER */}
        {activeTab === 'LIVE_QUEUE' && (
          <LiveQueueManager
            appointments={appointments}
            clinics={clinics}
            currentUser={currentUser}
            onStatusChange={handleStatusChange}
            onRecall={handleRecall}
            onRefresh={() => setRefreshKey((k) => k + 1)}
            onDateChange={(d) => {
              setCustomDate(d);
              setDateFilterType('CUSTOM');
            }}
            onViewReceipt={(apt) => setReceiptApt(apt)}
          />
        )}

        {/* TAB 2: ADMIN CLINICS MANAGEMENT */}
        {activeTab === 'CLINICS' && isAdmin && (
          <div className="bg-white rounded-2xl border border-[#E2E8EE] p-4 sm:p-6 shadow-2xs space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-bold text-[#124E4A]">إدارة العيادات وجداول التشغيل</h3>
                <p className="text-xs text-[#8493A6]">
                  إنشاء وتعديل العيادات، ضبط أيام وساعات العمل، السعة اليومية، واستثناءات التقويم والعطلات
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowCreateClinicModal(true)}
                  className="px-4 py-2 rounded-xl bg-[#087F78] hover:bg-[#066560] text-white text-xs font-bold transition-all shadow-xs flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة عيادة جديدة</span>
                </button>
                <button
                  onClick={fetchAdminClinics}
                  className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-500"
                  title="تحديث القائمة"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            {loadingAdminClinics ? (
              <div className="p-8 text-center text-xs text-[#8493A6]">جاري تحميل العيادات...</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {adminClinics.map((clinic) => {
                  const dayNames = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
                  const workingDaysStr = (clinic.daysOfWeek || [])
                    .map((d) => dayNames[d])
                    .filter(Boolean)
                    .join('، ');

                  return (
                    <div
                      key={clinic.id}
                      className="p-4 rounded-xl border border-[#E2E8EE] bg-slate-50/50 hover:bg-white transition-all space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-base text-[#124E4A] min-w-0 truncate">{clinic.name}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-full text-3xs font-bold ${
                              clinic.isHospitalConfirmed
                                ? 'bg-blue-100 text-blue-800 border border-blue-200'
                                : 'bg-amber-100 text-amber-800 border border-amber-200'
                            }`}
                          >
                            {clinic.isHospitalConfirmed ? 'معتمدة رسمياً' : 'بيانات استرشادية'}
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-2xs font-bold ${
                              clinic.isActive
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-red-100 text-red-800'
                            }`}
                          >
                            {clinic.isActive ? 'مفعلة ونشطة' : 'متوقفة مؤقتاً'}
                          </span>
                        </div>
                      </div>

                      {/* Dynamic Services Summary */}
                      <div className="p-2.5 rounded-xl bg-teal-50/60 border border-teal-100/80 text-xs">
                        <span className="text-3xs font-bold text-[#087F78] block mb-0.5">الخدمات الطبية المتاحة:</span>
                        <p className="text-xs font-semibold text-[#163C3A] leading-relaxed">
                          {clinic.services && clinic.services.length > 0
                            ? clinic.services.filter((s) => s.isActive !== false).map((s) => s.name).join('، ')
                            : clinic.description || 'فحص وعلاج واستشارة طبية متخصصة'}
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-2xs text-[#163C3A] pt-2 border-t border-slate-200">
                        <div>الموقع: <span className="font-semibold">{clinic.location}</span></div>
                        <div>المواعيد: <span className="font-mono">{clinic.workingHours}</span></div>
                        <div>السعة اليومية: <span className="font-bold text-[#087F78]">{clinic.maxDailySlots} مريض</span></div>
                        <div className="col-span-2">أيام العمل: <span className="font-medium text-slate-600">{workingDaysStr || 'غير محدد'}</span></div>
                      </div>

                      <div className="pt-2 flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          onClick={() => openSchedulesModal(clinic)}
                          className="px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-[#087F78] text-2xs font-bold flex items-center gap-1"
                        >
                          <CalendarDays className="w-3.5 h-3.5" />
                          <span>استثناءات التقويم</span>
                        </button>

                        <button
                          onClick={() => setEditingClinic({ ...clinic })}
                          className="px-2.5 py-1.5 rounded-lg bg-[#087F78] text-white hover:bg-[#124E4A] text-2xs font-bold"
                        >
                          تعديل الإعدادات
                        </button>

                        <button
                          onClick={() => {
                            const updated = { ...clinic, isActive: !clinic.isActive };
                            handleSaveClinic(updated);
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-2xs font-bold transition-colors ${
                            clinic.isActive
                              ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                              : 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                          }`}
                        >
                          {clinic.isActive ? 'تعطيل مؤقت' : 'تفعيل العيادة'}
                        </button>

                        <button
                          onClick={() => handleDeleteClinic(clinic.id, clinic.name)}
                          className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-2xs font-bold"
                          title="حذف أو إيقاف العيادة بأمان"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: ADMIN AUDIT LOGS */}
        {activeTab === 'AUDIT' && isAdmin && (
          <div className="bg-white rounded-2xl border border-[#E2E8EE] p-6 shadow-2xs space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-bold text-[#124E4A]">سجل العمليات والتدقيق (Audit Logs)</h3>
                <p className="text-xs text-[#8493A6]">
                  توثيق كافة التغييرات والتحويلات وتأكيد وتعديل الحالات لضمان الشفافية
                </p>
              </div>
              <button
                onClick={fetchAuditLogs}
                className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-500"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
              <div>
                <h4 className="text-sm font-black text-amber-900">حذف السجلات القديمة تلقائيًا</h4>
                <p className="text-[11px] text-amber-800 mt-1">التنظيف الآلي يعمل يوميًا. لا يتم حذف الحجز إلا بعد مرور المدة على تاريخ الموعد، وسجل العمليات بعد المدة المحددة.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-xs font-bold text-amber-950">الاحتفاظ بالحجوزات (يومًا)
                  <input type="number" min={30} max={3650} value={appointmentRetentionDays} onChange={(e) => setAppointmentRetentionDays(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-amber-200 bg-white px-3 py-2 font-mono" />
                </label>
                <label className="text-xs font-bold text-amber-950">الاحتفاظ بسجل العمليات (يومًا)
                  <input type="number" min={14} max={3650} value={auditLogRetentionDays} onChange={(e) => setAuditLogRetentionDays(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-amber-200 bg-white px-3 py-2 font-mono" />
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={saveRetentionSettings} disabled={savingRetentionSettings} className="rounded-xl bg-amber-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">حفظ المدد</button>
                <button type="button" onClick={runRetentionCleanup} disabled={savingRetentionSettings} className="rounded-xl border border-amber-300 bg-white px-4 py-2 text-xs font-bold text-amber-800 disabled:opacity-50">تشغيل التنظيف الآن</button>
                {retentionMessage && <span className="text-xs font-semibold text-amber-900">{retentionMessage}</span>}
              </div>
            </div>

            {loadingAuditLogs ? (
              <div className="p-8 text-center text-xs text-[#8493A6]">جاري تحميل السجلات...</div>
            ) : auditLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">لا توجد عمليات مسجلة</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-[#F6F9FB] border-b border-[#E2E8EE] text-[#8493A6]">
                    <tr>
                      <th className="py-2.5 px-3">التوقيت</th>
                      <th className="py-2.5 px-3">الموظف / الدور</th>
                      <th className="py-2.5 px-3">العملية</th>
                      <th className="py-2.5 px-3">التفاصيل</th>
                      <th className="py-2.5 px-3">الكود المرجعي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8EE]">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono text-2xs text-slate-500">
                          {formatSafeTime(log?.timestamp)}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="font-bold text-[#163C3A] block">{log.staffName}</span>
                          <span className="text-3xs text-[#8493A6]">{log.staffRole}</span>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-[#087F78]">{log.action}</td>
                        <td className="py-2.5 px-3 text-slate-600 max-w-xs">{log.details}</td>
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-700">
                          {log.referenceNumber || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: WEBSITE CONTENT MANAGEMENT (CMS) */}
        {activeTab === 'CMS' && isAdmin && (
          <CmsDashboard currentUser={currentUser} />
        )}

        {/* TAB 4.5: STAFF MANAGEMENT (ADMIN ONLY) */}
        {activeTab === 'STAFF' && isAdmin && <StaffManager />}

        {/* TAB 5: CANCELLATION REQUESTS MANAGEMENT */}
        {activeTab === 'CANCELLATIONS' && (
          <div className="bg-white rounded-2xl border border-[#E2E8EE] p-3 sm:p-6 shadow-2xs space-y-4 sm:space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 sm:pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-[#124E4A] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 sm:w-5 sm:h-5 text-amber-600" />
                  <span>طلبات إلغاء المواعيد المقدمة من أولياء الأمور</span>
                </h2>
                <p className="text-2xs sm:text-xs text-[#8493A6]">
                  مراجعة طلبات الاعتذار عن الحضور والبت فيها بالقبول (إلغاء الحجز) أو الرفض (استمرار الحجز).
                </p>
              </div>

              {/* Status Filter */}
              <div className="flex items-center justify-between sm:justify-end w-full sm:w-auto gap-2">
                <span className="text-2xs sm:text-xs text-[#8493A6] shrink-0">تصفية:</span>
                <select
                  value={cancellationFilterStatus}
                  onChange={(e) => setCancellationFilterStatus(e.target.value)}
                  className="flex-1 sm:flex-initial px-3 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-800 bg-white font-semibold"
                >
                  <option value="PENDING">طلبات قيد الانتظار فقط</option>
                  <option value="ALL">جميع الطلبات</option>
                  <option value="APPROVED">الطلبات المقبولة</option>
                  <option value="REJECTED">الطلبات المرفوضة</option>
                </select>
                <button
                  onClick={loadCancellationRequests}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
                  title="تحديث القائمة"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingCancellationRequests ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {cancellationRequestsError ? (
              <div className="p-6 text-center text-xs text-red-800 bg-red-50 rounded-xl border border-red-200">
                {cancellationRequestsError}
              </div>
            ) : !isReceptionist && !isAdmin && !isDoctor ? (
              <div className="p-8 text-center text-xs text-amber-800 bg-amber-50 rounded-xl border border-amber-200">
                غير مصرح لهذا الحساب بالاطلاع على طلبات الإلغاء.
              </div>
            ) : loadingCancellationRequests ? (
              <div className="p-12 text-center text-xs text-slate-400">جاري تحميل طلبات الإلغاء...</div>
            ) : (Array.isArray(cancellationRequests) ? cancellationRequests : []).length === 0 ? (
              <div className="p-12 text-center border-2 border-dashed border-slate-200 rounded-2xl text-slate-400 text-xs">
                لا توجد طلبات إلغاء تطابق خيارات التصفية الحالية.
              </div>
            ) : (
              <>
                {/* Dedicated Mobile Cards View (Phones < 768px) */}
                <div className="block md:hidden space-y-3">
                  {(Array.isArray(cancellationRequests) ? cancellationRequests : []).map((req, idx) => {
                    if (!req) return null;
                    const reqKey = req.id || `cancel-req-${idx}`;
                    return (
                      <div key={reqKey} className="p-3.5 space-y-3 rounded-xl border border-slate-200 bg-white">
                        
                        {/* Top: Ref & Status */}
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-black text-sm text-[#124E4A]">
                            {req.referenceNumber || '—'}
                          </span>
                          {req.status === 'PENDING' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-3xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                              <Clock className="w-3 h-3 text-amber-500 animate-pulse" />
                              <span>قيد الانتظار</span>
                            </span>
                          )}
                          {req.status === 'APPROVED' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-3xs font-bold bg-red-50 text-red-700 border border-red-200">
                              <CheckCircle2 className="w-3 h-3 text-red-500" />
                              <span>تم قبول الإلغاء</span>
                            </span>
                          )}
                          {req.status === 'REJECTED' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-3xs font-bold bg-slate-100 text-slate-700 border border-slate-300">
                              <X className="w-3 h-3 text-slate-500" />
                              <span>مرفوض (الحجز سارٍ)</span>
                            </span>
                          )}
                        </div>

                        {/* Patient & Phone */}
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm text-[#163C3A]">{req.patientName || '—'}</span>
                          {req.phoneNumber ? (
                            <span className="inline-flex items-center gap-1.5">
                              <a
                                href={contactPhoneTelLink(req.phoneNumber) || `tel:${req.phoneNumber}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 text-[#087F78] text-xs font-mono font-bold border border-teal-200"
                              >
                                <Phone className="w-3 h-3" />
                                <span dir="ltr">{req.phoneNumber}</span>
                              </a>
                              {contactPhoneWhatsAppLink(req.phoneNumber) && (
                                <a
                                  href={contactPhoneWhatsAppLink(req.phoneNumber) || undefined}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label="فتح واتساب"
                                  title="فتح واتساب"
                                  className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#25D366]/10 border border-[#25D366]/40 hover:bg-[#25D366]/20 transition-colors shrink-0"
                                >
                                  <WhatsAppIcon className="w-4 h-4" />
                                </a>
                              )}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400 font-mono">—</span>
                          )}
                        </div>

                        {/* Clinic & Date */}
                        <div className="grid grid-cols-2 gap-2 text-2xs p-2 rounded-lg bg-slate-50 border border-slate-100">
                          <div>
                            <span className="text-[#8493A6] block text-3xs">العيادة</span>
                            <span className="font-bold text-[#087F78] block truncate">{req.clinicName || '—'}</span>
                          </div>
                          <div>
                            <span className="text-[#8493A6] block text-3xs">تاريخ الحجز</span>
                            <span className="font-semibold text-[#163C3A] block truncate">
                              {req.appointmentDate ? formatArabicDate(req.appointmentDate) : '—'}
                            </span>
                          </div>
                        </div>

                        {/* Reason */}
                        <div className="p-2.5 rounded-lg bg-amber-50/50 border border-amber-200 text-2xs space-y-1">
                          <span className="text-amber-800 font-bold block text-3xs">
                            سبب الإلغاء ({formatSafeDateTime(req.requestedAt)}):
                          </span>
                          <p className="text-slate-700 italic">&quot;{req.reason || 'طلب إلغاء من ولي الأمر'}&quot;</p>
                        </div>

                        {/* Decision Actions */}
                        <div className="pt-2 border-t border-slate-100">
                          {req.status === 'PENDING' ? (
                            <>
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => {
                                  setReviewingReqId(req.id);
                                  setReviewDecision('APPROVED');
                                  setReviewReason('');
                                }}
                                className="flex-1 py-2.5 px-3 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white shadow-2xs transition-colors flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                                <span>قبول وإلغاء الحجز</span>
                              </button>
                              <button
                                onClick={() => {
                                  setReviewingReqId(req.id);
                                  setReviewDecision('REJECTED');
                                  setReviewReason('الحجز سارٍ ومطلوب الحضور');
                                }}
                                className="py-2.5 px-3 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 transition-colors flex items-center justify-center gap-1 shrink-0 cursor-pointer"
                              >
                                <X className="w-4 h-4" />
                                <span>رفض الطلب</span>
                              </button>
                            </div>
                            <button
                              onClick={() => handleRejectAndTransfer(req)}
                              disabled={openingTransferRequestId === req.id}
                              className="w-full mt-2 py-2.5 px-3 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
                            >
                              {openingTransferRequestId === req.id ? (
                                <RefreshCw className="w-4 h-4 animate-spin" />
                              ) : (
                                <ArrowRightLeft className="w-4 h-4" />
                              )}
                              <span>رفض الطلب وتحويل لعيادة أخرى</span>
                            </button>
                            </>
                          ) : (
                            <div className="text-3xs text-slate-500 text-center py-1">
                              <span>تمت المراجعة بواسطة {req.reviewedByName || 'الموظف'}</span>
                              {req.rejectionReason && (
                                <span className="block text-slate-400 mt-0.5">السبب: {req.rejectionReason}</span>
                              )}
                            </div>
                          )}
                        </div>

                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table View (>= 768px md) */}
                <div className="hidden md:block overflow-x-auto border border-[#E2E8EE] rounded-xl">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-[#F6F9FB] border-b border-[#E2E8EE] text-[#8493A6]">
                      <tr>
                        <th className="py-3 px-4 font-bold">رقم الحجز</th>
                        <th className="py-3 px-4 font-bold">المريض ورقم الهاتف</th>
                        <th className="py-3 px-4 font-bold">العيادة وتاريخ الحجز</th>
                        <th className="py-3 px-4 font-bold">تاريخ الطلب والسبب</th>
                        <th className="py-3 px-4 font-bold">حالة الطلب</th>
                        <th className="py-3 px-4 font-bold text-center">القرار والإجراء</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8EE]">
                      {(Array.isArray(cancellationRequests) ? cancellationRequests : []).map((req, idx) => {
                        if (!req) return null;
                        const reqKey = req.id || `cancel-req-dt-${idx}`;
                        return (
                          <tr key={reqKey} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4 font-mono font-bold text-[#124E4A]">
                              {req.referenceNumber || '—'}
                            </td>
                            <td className="py-3 px-4">
                              <span className="font-bold text-[#163C3A] block">{req.patientName || '—'}</span>
                              {req.phoneNumber ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <a
                                    href={contactPhoneTelLink(req.phoneNumber) || `tel:${req.phoneNumber}`}
                                    className="font-mono text-2xs text-[#087F78] hover:underline"
                                    dir="ltr"
                                  >
                                    {req.phoneNumber}
                                  </a>
                                  {contactPhoneWhatsAppLink(req.phoneNumber) && (
                                    <a
                                      href={contactPhoneWhatsAppLink(req.phoneNumber) || undefined}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      aria-label="فتح واتساب"
                                      title="فتح واتساب"
                                      className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-[#25D366]/10 border border-[#25D366]/40 hover:bg-[#25D366]/20 transition-colors shrink-0"
                                    >
                                      <WhatsAppIcon className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                </span>
                              ) : (
                                <span className="font-mono text-2xs text-[#8493A6]" dir="ltr">—</span>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <span className="font-semibold text-[#087F78] block">{req.clinicName || '—'}</span>
                              <span className="text-2xs text-[#8493A6]">
                                {req.appointmentDate ? formatArabicDate(req.appointmentDate) : '—'}
                              </span>
                            </td>
                            <td className="py-3 px-4 max-w-xs">
                              <span className="text-2xs text-slate-400 block">
                                {formatSafeDateTime(req.requestedAt)}
                              </span>
                              <span className="text-xs text-slate-700 block italic">
                                &quot;{req.reason || 'طلب إلغاء من ولي الأمر'}&quot;
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              {req.status === 'PENDING' && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-2xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                  <Clock className="w-3 h-3 text-amber-500 animate-pulse" />
                                  <span>قيد الانتظار</span>
                                </span>
                              )}
                              {req.status === 'APPROVED' && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-2xs font-bold bg-red-50 text-red-700 border border-red-200">
                                  <CheckCircle2 className="w-3 h-3 text-red-500" />
                                  <span>تم قبول الإلغاء</span>
                                </span>
                              )}
                              {req.status === 'REJECTED' && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-2xs font-bold bg-slate-100 text-slate-700 border border-slate-300">
                                  <X className="w-3 h-3 text-slate-500" />
                                  <span>طلب مرفوض (سارٍ)</span>
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-center">
                              {req.status === 'PENDING' ? (
                                <div className="flex flex-wrap items-center justify-center gap-2">
                                  <button
                                    onClick={() => {
                                      setReviewingReqId(req.id);
                                      setReviewDecision('APPROVED');
                                      setReviewReason('');
                                    }}
                                    className="px-3 py-1.5 rounded-lg text-2xs font-bold bg-red-600 hover:bg-red-700 text-white shadow-2xs transition-colors cursor-pointer"
                                  >
                                    موافقة وإلغاء الحجز
                                  </button>
                                  <button
                                    onClick={() => {
                                      setReviewingReqId(req.id);
                                      setReviewDecision('REJECTED');
                                      setReviewReason('الحجز سارٍ ومطلوب الحضور');
                                    }}
                                    className="px-3 py-1.5 rounded-lg text-2xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 transition-colors cursor-pointer"
                                  >
                                    رفض الطلب
                                  </button>
                                  <button
                                    onClick={() => handleRejectAndTransfer(req)}
                                    disabled={openingTransferRequestId === req.id}
                                    className="px-3 py-1.5 rounded-lg text-2xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition-colors inline-flex items-center gap-1 disabled:opacity-60 cursor-pointer"
                                  >
                                    {openingTransferRequestId === req.id ? (
                                      <RefreshCw className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <ArrowRightLeft className="w-3 h-3" />
                                    )}
                                    رفض الطلب وتحويل لعيادة أخرى
                                  </button>
                                </div>
                              ) : (
                                <div className="text-3xs text-slate-500 text-center">
                                  <span>بواسطة {req.reviewedByName || 'الموظف'}</span>
                                  {req.rejectionReason && (
                                    <span className="block text-slate-400">السبب: {req.rejectionReason}</span>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

      </main>

      {/* MODAL 1: TRANSFER CLINIC */}
      {transferApt && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl sm:rounded-3xl max-w-md w-full p-4 sm:p-6 text-right shadow-xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm sm:text-base font-bold text-[#124E4A] flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-[#087F78]" />
                <span>تحويل حجز مريض لعيادة أخرى</span>
              </h3>
              <button
                onClick={() => { setTransferApt(null); setTransferCancellationRequestId(null); }}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-slate-50 p-3 rounded-xl text-xs space-y-1">
              <div>المريض: <span className="font-bold text-[#163C3A]">{transferApt.patientName}</span></div>
              <div>العيادة الحالية: <span className="font-bold text-red-700">{transferApt.clinicName}</span></div>
              <div>تاريخ الموعد الأصلي: <span className="font-bold text-[#163C3A]">{formatArabicDate(transferApt.appointmentDate)}</span></div>
              <div>رقم الدور الحالي: <span className="font-mono font-bold">#{transferApt.queueNumber}</span></div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#163C3A] mb-1.5">
                اختر العيادة المحول إليها <span className="text-red-500">*</span>
              </label>
              <select
                value={targetClinicId}
                onChange={(e) => setTargetClinicId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm font-bold text-[#124E4A] bg-white focus:border-[#087F78]"
              >
                {/* Same-clinic transfer (2026-12-03): the source clinic is
                    listed first, marked "نفس العيادة", so staff can transfer
                    within it to another service and/or another day. */}
                {[...clinics.filter((c) => c.id === transferApt.clinicId),
                  ...clinics.filter((c) => c.id !== transferApt.clinicId)]
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.location}){c.id === transferApt.clinicId ? ' — نفس العيادة' : ''}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#163C3A] mb-1.5">
                اختر الخدمة في العيادة المحول إليها <span className="text-red-500">*</span>
              </label>
              {loadingTransferServices ? (
                <div className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-xs text-slate-400 bg-slate-50 flex items-center gap-2">
                  <div className="w-3.5 h-3.5 border-2 border-[#087F78] border-t-transparent rounded-full animate-spin" />
                  <span>جاري تحميل خدمات العيادة...</span>
                </div>
              ) : (
                <select
                  value={transferServiceId}
                  onChange={(e) => setTransferServiceId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm font-bold text-[#124E4A] bg-white focus:border-[#087F78]"
                >
                  <option value="">
                    {transferServicesList.length === 0
                      ? 'لا توجد خدمات متاحة لهذه العيادة'
                      : '— اختر الخدمة المطلوبة —'}
                  </option>
                  {transferServicesList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
              <span className="block text-[10.5px] text-slate-400 mt-1">
                يتم تحويل الحجز إلى الخدمة المختارة مع تحديث المستندات والتعليمات — ويمكن التحويل داخل نفس العيادة إلى خدمة أو يوم آخر
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#163C3A] mb-1.5">
                اختر يوم الحجز في العيادة المحول إليها <span className="text-red-500">*</span>
              </label>
              {transferAvailableDates.length === 0 ? (
                <div className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-xs text-slate-400 bg-slate-50">
                  لا توجد تواريخ متاحة للتحويل إلى هذه العيادة — جرّب عيادة أو خدمة أخرى
                </div>
              ) : (
                <select
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm font-bold text-[#124E4A] bg-white focus:border-[#087F78]"
                >
                  {transferAvailableDates.map((d) => (
                    <option key={d.dateStr} value={d.dateStr}>
                      {d.label}
                    </option>
                  ))}
                </select>
              )}
              {transferServicesList.find((s) => s.id === transferServiceId)?.isWalkInOnly && (
                <span className="block text-[11px] text-amber-700 mt-1 font-bold">خدمة حضور مباشر: التحويل متاح لليوم الحالي فقط.</span>
              )}
              {transferServicesList.find((s) => s.id === transferServiceId)?.exceptionOnly && (
                <span className="block text-[11px] text-amber-700 mt-1 font-bold">خدمة استثناء: التحويل متاح في يوم الاستثناء المحدد فقط.</span>
              )}
              {transferDate && transferDate !== transferApt.appointmentDate && (
                <span className="block text-[11px] text-teal-700 mt-1">
                  سيتغير تاريخ الموعد من <strong>{formatArabicDate(transferApt.appointmentDate)}</strong> إلى <strong>{formatArabicDate(transferDate)}</strong> مع رقم دور جديد.
                </span>
              )}
              {targetClinicId === transferApt.clinicId && transferServiceId === transferApt.serviceId && transferDate === transferApt.appointmentDate && (
                <span className="block text-[11px] text-red-700 mt-1 font-bold">لا يوجد تغيير — اختر خدمة أو يومًا مختلفًا.</span>
              )}
            </div>

            {transferDate && (
              <div className="bg-slate-50 p-3 rounded-xl text-xs space-y-1">
                <div className="font-bold text-[#163C3A]">المواعيد المتاحة يوم {formatArabicDate(transferDate)}:</div>
                {loadingTransferAvailability ? (
                  <div className="text-slate-400 flex items-center gap-2">
                    <div className="w-3.5 h-3.5 border-2 border-[#087F78] border-t-transparent rounded-full animate-spin" />
                    <span>جاري حساب المواعيد المتاحة...</span>
                  </div>
                ) : !transferAvailability ? (
                  <div className="text-slate-400">تعذر جلب المواعيد المتاحة — سيتم التحقق من السعة عند التأكيد.</div>
                ) : transferAvailability.isClosed ? (
                  <div className="text-red-700 font-bold">العيادة مغلقة في هذا اليوم{transferAvailability.closureReason ? ` (${transferAvailability.closureReason})` : ''}.</div>
                ) : (
                  <>
                    <div>
                      العيادة: <span className="font-bold">المتبقي {transferAvailability.clinicRemaining} من {transferAvailability.clinicCapacity}</span>
                      <span className="text-slate-500"> (محجوز {transferAvailability.clinicBooked})</span>
                    </div>
                    {(() => {
                      const svc = transferAvailability.services.find((s) => s.id === transferServiceId);
                      return svc ? (
                        <div>
                          الخدمة ({svc.name}): <span className="font-bold">المتبقي {svc.remaining} من {svc.capacity}</span>
                          <span className="text-slate-500"> (محجوز {svc.booked})</span>
                        </div>
                      ) : null;
                    })()}
                    {((transferAvailability.clinicRemaining <= 0 &&
                      !transferAvailability.services.find((s) => s.id === transferServiceId)?.hasExceptionOnDate) ||
                      (transferAvailability.services.find((s) => s.id === transferServiceId)?.remaining ?? 1) <= 0) && (
                      <div className="text-red-700 font-bold">السعة مكتملة في هذا اليوم — اختر يومًا آخر أو خدمة أخرى.</div>
                    )}
                  </>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-[#163C3A] mb-1.5">
                سبب التحويل / الملاحظات الطبية
              </label>
              <textarea
                rows={2}
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                placeholder="مثال: توصية استشاري الأطفال بإجراء فحص إيكو للقلب أولاً..."
                className="w-full px-3 py-2 rounded-xl border border-[#E2E8EE] text-sm text-[#163C3A] focus:border-[#087F78] placeholder:text-[#8493A6]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                onClick={() => { setTransferApt(null); setTransferCancellationRequestId(null); }}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                إلغاء
              </button>
              <button
                disabled={
                  isTransferring ||
                  !transferServiceId ||
                  !transferDate ||
                  transferAvailableDates.length === 0 ||
                  (targetClinicId === transferApt.clinicId &&
                    transferServiceId === transferApt.serviceId &&
                    transferDate === transferApt.appointmentDate) ||
                  Boolean(transferAvailability?.isClosed) ||
                  ((transferAvailability?.clinicRemaining ?? 1) <= 0 &&
                    !transferAvailability?.services.find((s) => s.id === transferServiceId)?.hasExceptionOnDate) ||
                  (transferAvailability?.services.find((s) => s.id === transferServiceId)?.remaining ?? 1) <= 0
                }
                onClick={handleConfirmTransfer}
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#087F78] hover:bg-[#124E4A] text-white shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isTransferring ? 'جاري التحويل...' : 'تأكيد التحويل الآن'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: WALK-IN BOOKING */}
      {showWalkInModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl sm:rounded-3xl max-w-lg w-full p-4 sm:p-6 text-right shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm sm:text-base font-bold text-[#124E4A] flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-amber-500" />
                <span>تسجيل حجز حضوري (مكتب الاستقبال)</span>
              </h3>
              <button
                onClick={() => setShowWalkInModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {walkInError && (
              <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{walkInError}</span>
              </div>
            )}

            <form onSubmit={handleWalkInSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1">
                  اسم الطفل (رباعي) <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={walkInPatientName}
                  onChange={(e) => setWalkInPatientName(e.target.value)}
                  placeholder="الاسم رباعي"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm text-[#163C3A] focus:border-[#087F78]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#163C3A] mb-1">
                    رقم الهاتف <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    dir="ltr"
                    value={walkInPhone}
                    onChange={(e) => setWalkInPhone(e.target.value)}
                    placeholder="01xxxxxxxxx"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm text-right font-mono focus:border-[#087F78]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#163C3A] mb-1">
                    العيادة المطلوبة <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={walkInClinicId}
                    onChange={(e) => setWalkInClinicId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm font-semibold text-[#124E4A] bg-white focus:border-[#087F78]"
                  >
                    {clinics.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Service Selection for Selected Clinic */}
              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1">
                  الخدمة الطبية المطلوبة
                </label>
                <select
                  value={walkInServiceId}
                  onChange={(e) => setWalkInServiceId(e.target.value)}
                  required
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm font-semibold text-[#124E4A] bg-white focus:border-[#087F78]"
                >
                  <option value="">
                    {walkInServicesList.length === 0
                      ? 'لا توجد خدمات متاحة لهذه العيادة'
                      : '— اختر الخدمة المطلوبة —'}
                  </option>
                  {walkInServicesList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} {s.maxDailyCapacity ? `(السعة اليومية: ${s.maxDailyCapacity} مريض)` : ''} {s.isWalkInOnly ? '— حضور مباشر' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Date Selection: available days only, same rules as normal
                  booking (exceptions included, full/past days hidden) */}
              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1">
                  تاريخ الكشف (الأيام المتاحة) <span className="text-red-500">*</span>
                </label>
                <select
                  value={walkInAppointmentDate}
                  onChange={(e) => setWalkInAppointmentDate(e.target.value)}
                  required
                  disabled={walkInAvailableDates.length === 0}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm font-bold text-[#124E4A] bg-white focus:border-[#087F78] disabled:opacity-60"
                >
                  {walkInAvailableDates.length === 0 ? (
                    <option value="">لا توجد أيام متاحة حالياً</option>
                  ) : (
                    walkInAvailableDates.map((d) => (
                      <option key={d.dateStr} value={d.dateStr}>
                        {d.label} — {formatClinicBookingStartDate(d.dateStr)}
                      </option>
                    ))
                  )}
                </select>
                {walkInAvailableDates.length === 0 && (
                  <span className="block text-[11px] text-red-600 mt-1 font-bold">
                    لا توجد أيام متاحة للحجز في هذه العيادة حالياً (الأيام مكتملة أو العيادة مغلقة).
                  </span>
                )}
                {walkInServicesList.find((service) => service.id === walkInServiceId)?.isWalkInOnly && (
                  <span className="block text-[11px] text-amber-700 mt-1 font-bold">خدمة حضور مباشر: الحجز متاح لليوم الحالي فقط.</span>
                )}
                {(() => {
                  const selClinic = clinics.find((c) => c.id === walkInClinicId);
                  const dayNames = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
                  const workingDaysStr = (selClinic?.daysOfWeek || [])
                    .map((d) => dayNames[d])
                    .filter(Boolean)
                    .join('، ');
                  return workingDaysStr ? (
                    <span className="block text-[11px] text-teal-700 mt-1">
                      أيام عمل العيادة الرسمية: <strong>{workingDaysStr}</strong> — وأيام التشغيل الاستثنائي تظهر في القائمة أيضاً.
                    </span>
                  ) : null;
                })()}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#163C3A] mb-1">
                    تاريخ الميلاد <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    required
                    max={getTodayCairoDateString()}
                    min="1900-01-01"
                    value={walkInDob}
                    onChange={(e) => setWalkInDob(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm font-bold text-[#124E4A] bg-white focus:border-[#087F78] text-right"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#163C3A] mb-1">العنوان</label>
                  <input
                    type="text"
                    value={walkInAddress}
                    onChange={(e) => setWalkInAddress(e.target.value)}
                    placeholder="مثال: أبو حمص - دمسنا"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm focus:border-[#087F78]"
                  />
                </div>
              </div>

              {(() => {
                const walkInLiveAge = walkInDob
                  ? calculateAgeFromDob(walkInDob, walkInAppointmentDate || formatLocalDate())
                  : null;
                return walkInLiveAge ? (
                  <div className="flex items-center gap-2 rounded-lg bg-[#087F78]/10 border border-[#087F78]/20 px-3 py-2 -mt-1">
                    <Sparkles className="w-3.5 h-3.5 text-[#087F78] shrink-0" />
                    <span className="text-[11px] font-bold text-[#163C3A]">
                      العمر عند الكشف: <span className="text-[#087F78]">{walkInLiveAge.formatted}</span>
                      <span className="text-slate-400 font-medium"> (يُكتب تلقائياً)</span>
                    </span>
                  </div>
                ) : (
                  <span className="block text-[10.5px] text-slate-400 -mt-1">
                    اختر تاريخ الميلاد وسيُحسب العمر تلقائياً بالسنوات والشهور والأيام
                  </span>
                );
              })()}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowWalkInModal(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={walkInSubmitting || walkInAvailableDates.length === 0}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#087F78] hover:bg-[#066560] text-white shadow-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {walkInSubmitting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>جاري التسجيل...</span>
                    </>
                  ) : (
                    <span>تسجيل وحفظ الحجز وإصدار الإيصال</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CHANGE PASSWORD */}
      {showChangePassword && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl sm:rounded-3xl max-w-md w-full p-4 sm:p-6 text-right shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm sm:text-base font-bold text-[#124E4A] flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-[#087F78]" />
                <span>تغيير كلمة المرور</span>
              </h3>
              <button
                onClick={() => setShowChangePassword(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {pwdError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2.5 text-right">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <span>{pwdError}</span>
              </div>
            )}

            {pwdSuccess && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs flex items-start gap-2.5 text-right">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{pwdSuccess}</span>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleChangePasswordSubmit();
              }}
              className="space-y-3.5"
            >
              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1">
                  كلمة المرور الحالية <span className="text-red-500">*</span>
                </label>
                <input
                  type="password"
                  required
                  value={currentPwd}
                  onChange={(e) => setCurrentPwd(e.target.value)}
                  placeholder="كلمة المرور الحالية"
                  autoComplete="current-password"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm text-[#163C3A] focus:border-[#087F78]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1">
                  كلمة المرور الجديدة <span className="text-red-500">*</span>
                </label>
                <input
                  type="password"
                  required
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  placeholder="8 أحرف على الأقل (أحرف وأرقام)"
                  autoComplete="new-password"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm text-[#163C3A] focus:border-[#087F78]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1">
                  تأكيد كلمة المرور الجديدة <span className="text-red-500">*</span>
                </label>
                <input
                  type="password"
                  required
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  placeholder="إعادة إدخال كلمة المرور الجديدة"
                  autoComplete="new-password"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm text-[#163C3A] focus:border-[#087F78]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowChangePassword(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={pwdSubmitting}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#087F78] hover:bg-[#066560] text-white shadow-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
                >
                  {pwdSubmitting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>جاري التغيير...</span>
                    </>
                  ) : (
                    <span>حفظ كلمة المرور الجديدة</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2.5: WALK-IN SUCCESS PRINTABLE RECEIPT (إيصال وتذكرة الحجز الحضوري الموحدة) */}
      {walkInSuccessReceipt && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl sm:rounded-3xl max-w-lg w-full p-4 sm:p-6 text-right shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150 my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 no-print">
              <h3 className="text-base font-bold text-[#124E4A] flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <span>تم تسجيل وتأكيد الحجز الحضوري بنجاح</span>
              </h3>
              <button
                onClick={() => setWalkInSuccessReceipt(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <ReceiptCard
              appointment={walkInSuccessReceipt}
              extraActions={
                <button
                  type="button"
                  onClick={() => setWalkInSuccessReceipt(null)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  إغلاق
                </button>
              }
            />
          </div>
        </div>
      )}

      {/* MODAL 2.7: QUEUE RECEIPT (عرض وتأكيد الإيصال الموحد) */}
      {receiptApt && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl sm:rounded-3xl max-w-lg w-full p-4 sm:p-6 text-right shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150 my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 no-print">
              <h3 className="text-base font-bold text-[#124E4A] flex items-center gap-2">
                <Receipt className="w-5 h-5 text-[#087F78]" />
                <span>إيصال وتذكرة موعد العيادة</span>
              </h3>
              <button
                onClick={() => setReceiptApt(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const clinicForReceipt = clinics.find((c) => c.id === receiptApt.clinicId);
              const enrichedReceiptApt: Appointment = {
                ...receiptApt,
                requiredDocuments:
                  receiptApt.requiredDocuments && receiptApt.requiredDocuments.length > 0
                    ? receiptApt.requiredDocuments
                    : clinicForReceipt?.requiredDocuments || [
                        'أصل شهادة ميلاد الطفل أو بطاقة التأمين الصحي',
                        'صورة بطاقة ولي الأمر (الأب / الأم)',
                      ],
                serviceInstructions:
                  receiptApt.serviceInstructions ||
                  clinicForReceipt?.instructions ||
                  'يرجى الحضور في الموعد المحدد والتوجه لشباك التذاكر والاستقبال مباشرةً فور الدخول مع اصطحاب الطفل.',
                serviceName: receiptApt.serviceName || 'كشف واستشارة طبية',
              };

              return (
                <ReceiptCard
                  appointment={enrichedReceiptApt}
                  extraActions={
                    <button
                      type="button"
                      onClick={() => setReceiptApt(null)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                      إغلاق
                    </button>
                  }
                />
              );
            })()}
          </div>
        </div>
      )}

      {/* MODAL 2.8: POST-COMPLETION VISIT EDIT (تعديل الكشف) */}
      {editingCompletedApt && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl sm:rounded-3xl max-w-lg w-full p-4 sm:p-6 text-right shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-[#124E4A] flex items-center gap-2">
                <Edit3 className="w-5 h-5 text-[#087F78]" />
                <span>تعديل الكشف — {editingCompletedApt.patientName}</span>
              </h3>
              <button
                onClick={() => setEditingCompletedApt(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-3 text-2xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                الموعد مكتمل — {editingCompletedApt.referenceNumber} — {formatArabicDate(editingCompletedApt.appointmentDate)}
                {editingCompletedApt.queueNumber ? ` — دور #${editingCompletedApt.queueNumber}` : ''}
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#163C3A] mb-1">ملاحظات التشخيص وتفاصيل الزيارة</label>
              <textarea
                value={visitNotes}
                onChange={(e) => setVisitNotes(e.target.value)}
                rows={4}
                placeholder="اكتب ملاحظات الكشف والتشخيص ووصف الحالة..."
                className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm text-[#163C3A] focus:border-[#087F78] resize-y"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#163C3A] mb-1">الرسوم المدفوعة (جنيه)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={visitFee}
                onChange={(e) => setVisitFee(e.target.value)}
                placeholder="مثال: 150"
                className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm font-mono text-[#163C3A] focus:border-[#087F78]"
              />
            </div>

            {isAdmin && (
              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1">إعادة فتح الزيارة (تصحيح إتمام خاطئ)</label>
                <select
                  value={visitReopen}
                  onChange={(e) => setVisitReopen(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8EE] text-xs font-semibold text-[#163C3A] bg-white focus:border-[#087F78]"
                >
                  <option value="">لا — إبقاء الموعد مكتملاً</option>
                  <option value="CHECKED_IN">نعم — إعادة المريض داخل العيادة (جاري الكشف)</option>
                  <option value="CONFIRMED">نعم — إعادة المريض إلى طابور الانتظار</option>
                </select>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingCompletedApt(null)}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleSaveVisitEdit}
                disabled={savingVisitEdit}
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#087F78] hover:bg-[#066560] text-white shadow-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
              >
                {savingVisitEdit ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>جاري الحفظ...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>حفظ التعديلات</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: EDIT CLINIC (ADMIN) */}
      {editingClinic && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl sm:rounded-3xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-4 sm:p-6 text-right shadow-xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm sm:text-base font-bold text-[#124E4A] flex items-center gap-2">
                <Sliders className="w-5 h-5 text-[#087F78]" />
                <span>تعديل إعدادات {editingClinic.name}</span>
              </h3>
              <button
                onClick={() => setEditingClinic(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1">اسم العيادة</label>
                <input
                  type="text"
                  value={editingClinic.name}
                  onChange={(e) => setEditingClinic({ ...editingClinic, name: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm focus:border-[#087F78]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1">الموقع الداخلي</label>
                <input
                  type="text"
                  value={editingClinic.location}
                  onChange={(e) => setEditingClinic({ ...editingClinic, location: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm focus:border-[#087F78]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#163C3A] mb-1">السعة اليومية القصوى</label>
                  <input
                    type="number"
                    value={editingClinic.maxDailySlots}
                    onChange={(e) => setEditingClinic({ ...editingClinic, maxDailySlots: Number(e.target.value) })}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm font-mono focus:border-[#087F78]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#163C3A] mb-1">مواعيد العمل</label>
                  <input
                    type="text"
                    value={editingClinic.workingHours}
                    onChange={(e) => setEditingClinic({ ...editingClinic, workingHours: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm font-mono focus:border-[#087F78]"
                  />
                </div>
              </div>

              {/* Weekly Working Days Checkboxes */}
              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1.5">
                  أيام العمل الأسبوعية الرسمية
                </label>
                <div className="grid grid-cols-4 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
                  {[
                    { id: 6, label: 'السبت' },
                    { id: 0, label: 'الأحد' },
                    { id: 1, label: 'الإثنين' },
                    { id: 2, label: 'الثلاثاء' },
                    { id: 3, label: 'الأربعاء' },
                    { id: 4, label: 'الخميس' },
                    { id: 5, label: 'الجمعة' },
                  ].map((day) => {
                    const isChecked = (editingClinic.daysOfWeek || []).includes(day.id);
                    return (
                      <label key={day.id} className="flex items-center gap-1.5 cursor-pointer text-2xs font-bold text-slate-700">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            const cur = editingClinic.daysOfWeek || [];
                            const updated = e.target.checked
                              ? [...cur, day.id].sort()
                              : cur.filter((d) => d !== day.id);
                            setEditingClinic({ ...editingClinic, daysOfWeek: updated });
                          }}
                          className="rounded border-slate-300 text-[#087F78] focus:ring-[#087F78]"
                        />
                        <span>{day.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1">
                  المستندات المطلوبة للعيادة (مستند في كل سطر)
                </label>
                <textarea
                  rows={2}
                  value={(editingClinic.requiredDocuments || []).join('\n')}
                  onChange={(e) =>
                    setEditingClinic({
                      ...editingClinic,
                      requiredDocuments: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean),
                    })
                  }
                  placeholder="أصل شهادة ميلاد الطفل أو بطاقة التأمين الصحي&#10;صورة بطاقة ولي الأمر..."
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8EE] text-sm focus:border-[#087F78] placeholder:text-slate-400 resize-y"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1">
                  تعليمات وإرشادات العيادة العامة
                </label>
                <textarea
                  rows={2}
                  value={editingClinic.instructions || ''}
                  onChange={(e) => setEditingClinic({ ...editingClinic, instructions: e.target.value })}
                  placeholder="اكتب التعليمات والتحاليل أو الفحوصات المطلوبة من ولي الأمر عند الحضور..."
                  className="w-full px-3 py-2 rounded-xl border border-[#E2E8EE] text-sm focus:border-[#087F78] placeholder:text-slate-400 resize-y"
                />
              </div>

              <div>
                <label className="flex items-center gap-2 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={editingClinic.isHospitalConfirmed ?? false}
                    onChange={(e) => setEditingClinic({ ...editingClinic, isHospitalConfirmed: e.target.checked })}
                    className="rounded border-slate-300 text-[#087F78] focus:ring-[#087F78]"
                  />
                  <span className="text-xs font-bold text-[#163C3A]">اعتماد بيانات العيادة رسمياً من إدارة المستشفى</span>
                </label>
              </div>

              {/* CLINIC SERVICES MANAGEMENT SECTION */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black text-[#124E4A] flex items-center gap-1.5">
                    <Stethoscope className="w-4 h-4 text-[#087F78]" />
                    <span>خدمات العيادة المتوفرة ({editingClinicServices.length})</span>
                  </h4>
                  <span className="text-3xs text-slate-400">إضافة وحذف وتعديل خدمات العيادة</span>
                </div>

                {/* Dynamic Summary of Active Services */}
                <div className="p-3 bg-teal-50/80 border border-teal-200 rounded-xl space-y-1">
                  <div className="flex items-center justify-between text-2xs font-bold text-[#124E4A]">
                    <span>ملخص الخدمات الطبية النشطة (توليد تلقائي):</span>
                    <span className="text-3xs px-2 py-0.5 rounded-full bg-teal-100/80 text-[#087F78] font-mono">
                      {editingClinicServices.filter((s) => s.isActive !== false).length} خدمات نشطة
                    </span>
                  </div>
                  <p className="text-xs text-[#087F78] font-bold leading-relaxed">
                    {editingClinicServices.filter((s) => s.isActive !== false).length > 0
                      ? editingClinicServices
                          .filter((s) => s.isActive !== false)
                          .map((s) => s.name)
                          .join('، ')
                      : 'لا توجد خدمات مضافة حتى الآن'}
                  </p>
                </div>

                {loadingClinicServices ? (
                  <div className="p-4 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>جاري تحميل الخدمات...</span>
                  </div>
                ) : editingClinicServices.length === 0 ? (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-center text-2xs text-slate-500">
                    لا توجد خدمات مسجلة لهذه العيادة حالياً. يمكنك إضافة خدمة جديدة أدناه.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    {editingClinicServices.map((service) => (
                      <div
                        key={service.id}
                        className={`p-3 rounded-xl border transition-colors flex items-start justify-between gap-3 text-xs ${
                          editingServiceId === service.id
                            ? 'border-teal-500 bg-teal-50/70 ring-1 ring-teal-400'
                            : 'border-slate-200 bg-slate-50/70'
                        }`}
                      >
                        <div className="space-y-0.5 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-[#163C3A]">{service.name}</span>
                            {service.isWalkInOnly && (
                              <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 text-3xs font-bold">
                                حضور مباشر فقط
                              </span>
                            )}
                            {service.maxDailyCapacity && (
                              <span className="px-2 py-0.5 rounded-md bg-teal-50 text-[#087F78] text-3xs font-bold font-mono">
                                سعة: {service.maxDailyCapacity} مريض/يوم
                              </span>
                            )}
                            {(service.exceptions?.length || service.exceptionDate) ? (
                              <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200 text-3xs font-bold">
                                الاستثناءات: {(service.exceptions?.length ? service.exceptions : [{ exceptionDate: service.exceptionDate, exceptionCapacity: service.exceptionCapacity }]).map((exception) => `${exception.exceptionDate}: ${exception.exceptionCapacity || service.maxDailyCapacity || 0}`).join('، ')} مريض
                              </span>
                            ) : null}
                          </div>
                          {service.instructions && (
                            <p className="text-3xs text-slate-500 line-clamp-1">{service.instructions}</p>
                          )}
                          {service.requiredDocuments && service.requiredDocuments.length > 0 && (
                            <p className="text-3xs text-slate-400">
                              الأوراق: {service.requiredDocuments.join('، ')}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleStartEditService(service)}
                            className="px-2.5 py-1 text-2xs font-bold text-teal-700 hover:bg-teal-50 rounded-lg border border-teal-200 transition-all flex items-center gap-1 cursor-pointer"
                            title="تعديل بيانات الخدمة"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>تعديل</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteServiceFromClinic(service.id)}
                            disabled={deletingServiceId === service.id}
                            className="px-2.5 py-1 text-2xs font-bold text-red-600 hover:bg-red-50 rounded-lg border border-red-200 transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            title="حذف الخدمة"
                          >
                            {deletingServiceId === service.id ? (
                              <RefreshCw className="w-3 h-3 animate-spin" />
                            ) : (
                              <Trash2 className="w-3 h-3" />
                            )}
                            <span>حذف</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* ADD / EDIT SERVICE INLINE FORM */}
                <div className={`p-3.5 rounded-xl space-y-2 text-xs border ${
                  editingServiceId
                    ? 'bg-amber-50/50 border-amber-300'
                    : 'bg-teal-50/50 border-teal-200/70'
                }`}>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#124E4A] block">
                      {editingServiceId ? 'تعديل بيانات الخدمة الطبية المحددة:' : 'إضافة خدمة جديدة لهذه العيادة:'}
                    </span>
                    {editingServiceId && (
                      <button
                        type="button"
                        onClick={handleCancelEditService}
                        className="text-3xs font-bold text-slate-500 hover:text-slate-800 underline cursor-pointer"
                      >
                        إلغاء التعديل
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-3xs text-slate-600 mb-0.5">اسم الخدمة *</label>
                      <input
                        type="text"
                        value={newServiceName}
                        onChange={(e) => setNewServiceName(e.target.value)}
                        placeholder="مثال: فحص دوري، رسم قلب"
                        className="w-full px-2.5 py-2 rounded-lg border border-teal-200 text-sm bg-white focus:border-[#087F78]"
                      />
                    </div>
                    <div>
                      <label className="block text-3xs text-slate-600 mb-0.5">الطاقة الاستيعابية اليومية</label>
                      <input
                        type="number"
                        min="1"
                        value={newServiceCapacity}
                        onChange={(e) => setNewServiceCapacity(Number(e.target.value))}
                        className="w-full px-2.5 py-2 rounded-lg border border-teal-200 text-sm font-mono bg-white focus:border-[#087F78]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-3xs text-slate-600 mb-0.5">المستندات المطلوبة (مستند في كل سطر)</label>
                    <textarea
                      rows={1}
                      value={newServiceDocs}
                      onChange={(e) => setNewServiceDocs(e.target.value)}
                      placeholder="شهادة الميلاد، إحالة التأمين..."
                      className="w-full px-2.5 py-2 rounded-lg border border-teal-200 text-sm bg-white resize-y"
                    />
                  </div>
                  <div>
                    <label className="block text-3xs text-slate-600 mb-0.5">تعليمات التحضير الخاصة بالخدمة</label>
                    <input
                      type="text"
                      value={newServiceInstructions}
                      onChange={(e) => setNewServiceInstructions(e.target.value)}
                      placeholder="مثال: صيام 6 ساعات قبل الفحص..."
                      className="w-full px-2.5 py-2 rounded-lg border border-teal-200 text-sm bg-white"
                    />
                  </div>
                  <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newServiceWalkInOnly}
                      onChange={(e) => setNewServiceWalkInOnly(e.target.checked)}
                      className="mt-0.5 accent-amber-600"
                    />
                    <span>
                      <strong className="block">حضور مباشر فقط</strong>
                      <span className="text-2xs">تظهر للمستخدم للتوضيح فقط، ولا يُسمح بالحجز بها إلكترونيًا. يسجلها موظف الاستقبال أو مدير النظام في نفس اليوم.</span>
                    </span>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-sky-200 bg-sky-50/70 p-3">
                    <div>
                      <label className="block text-3xs font-bold text-sky-900 mb-1">إضافة يوم استثناء من التقويم</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="date"
                          value={newServiceExceptionDate}
                          min={formatLocalDate()}
                          onChange={(e) => setNewServiceExceptionDate(e.target.value)}
                          className="flex-1 px-2.5 py-2 rounded-lg border border-sky-200 text-sm bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!newServiceExceptionDate) return;
                            const dates = newServiceExceptionDates.split(/\n|،|,/).map((date) => date.trim()).filter(Boolean);
                            if (!dates.includes(newServiceExceptionDate)) {
                              setNewServiceExceptionDates([...dates, newServiceExceptionDate].join('\n'));
                            }
                            setNewServiceExceptionDate('');
                          }}
                          disabled={!newServiceExceptionDates}
                          className="px-3 py-2 rounded-lg bg-sky-600 text-white text-xs font-bold disabled:opacity-40"
                        >
                          إضافة
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1 mt-2">
                        {newServiceExceptionDates.split(/\n|،|,/).map((date) => date.trim()).filter(Boolean).map((date) => (
                          <button
                            key={date}
                            type="button"
                            onClick={() => setNewServiceExceptionDates((current) => {
                              const remaining = current.split(/\n|،|,/).map((item) => item.trim()).filter((item) => item && item !== date);
                              setNewServiceExceptionDate(remaining[0] || '');
                              return remaining.join('\n');
                            })}
                            className="px-2 py-0.5 rounded-md bg-white border border-sky-200 text-[10px] text-sky-800 hover:bg-red-50 hover:text-red-700"
                            title="حذف يوم الاستثناء"
                          >
                            {date} ×
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="block text-3xs font-bold text-sky-900 mb-1">سعة الخدمة في يوم الاستثناء</label>
                      <input
                        type="number"
                        min="1"
                        value={newServiceExceptionCapacity}
                        disabled={!newServiceExceptionDates}
                        onChange={(e) => setNewServiceExceptionCapacity(Number(e.target.value))}
                        className="w-full px-2.5 py-2 rounded-lg border border-sky-200 text-sm font-mono bg-white disabled:bg-slate-100"
                      />
                    </div>
                    <p className="sm:col-span-2 text-3xs text-sky-800">
                      عند اختيار يوم، تظهر هذه الخدمة في الحجز في ذلك اليوم بالسعة المحددة. اترك التاريخ فارغًا إذا لم يوجد استثناء.
                    </p>
                    <label className="sm:col-span-2 flex items-start gap-2 text-2xs font-bold text-sky-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newServiceExceptionOnly}
                        disabled={!newServiceExceptionDates}
                        onChange={(e) => setNewServiceExceptionOnly(e.target.checked)}
                        className="mt-0.5 accent-sky-600"
                      />
                      <span>عرض يوم الاستثناء فقط في الحجز (بدون عرض باقي أيام العيادة)</span>
                    </label>
                  </div>
                  {editingServiceId ? (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleUpdateServiceInClinic}
                        disabled={updatingServiceLoading || !newServiceName.trim()}
                        className="flex-1 py-2.5 rounded-xl bg-[#087F78] hover:bg-[#066560] text-white text-xs font-bold transition-all shadow-2xs flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        {updatingServiceLoading ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>جاري حفظ التعديلات...</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>حفظ تعديلات الخدمة</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={handleCancelEditService}
                        className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-100 text-xs font-bold"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleAddServiceToClinic}
                      disabled={addingServiceLoading || !newServiceName.trim()}
                      className="w-full py-2.5 rounded-xl bg-[#087F78] hover:bg-[#066560] text-white text-xs font-bold transition-all shadow-2xs flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      {addingServiceLoading ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          <span>جاري الإضافة...</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          <span>إضافة الخدمة للعيادة</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingClinic(null)}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => handleSaveClinic(editingClinic)}
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#087F78] hover:bg-[#124E4A] text-white shadow-xs"
              >
                حفظ التعديلات
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: CREATE CLINIC (ADMIN) */}
      {showCreateClinicModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl sm:rounded-3xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-4 sm:p-6 text-right shadow-xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm sm:text-base font-bold text-[#124E4A] flex items-center gap-2">
                <Plus className="w-5 h-5 text-[#087F78]" />
                <span>إضافة عيادة تخصصية جديدة</span>
              </h3>
              <button
                onClick={() => setShowCreateClinicModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateClinic} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1">
                  اسم العيادة <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newClinicName}
                  onChange={(e) => setNewClinicName(e.target.value)}
                  placeholder="مثال: عيادة السمعيات، عيادة حساسية الصدر..."
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm focus:border-[#087F78]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1">
                  الموقع الداخلي بالمستشفى <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newClinicLocation}
                  onChange={(e) => setNewClinicLocation(e.target.value)}
                  placeholder="مثال: الدور الأول - مبنى العيادات الخارجية"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm focus:border-[#087F78]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#163C3A] mb-1">السعة اليومية للعيادة</label>
                  <input
                    type="number"
                    min="1"
                    value={newClinicCapacity}
                    onChange={(e) => setNewClinicCapacity(Number(e.target.value))}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm font-mono focus:border-[#087F78]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#163C3A] mb-1">مواعيد العمل الرسمية</label>
                  <input
                    type="text"
                    value={newClinicHours}
                    onChange={(e) => setNewClinicHours(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm font-mono focus:border-[#087F78]"
                  />
                </div>
              </div>

              {/* Days of Week */}
              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1.5">
                  أيام العمل الأسبوعية
                </label>
                <div className="grid grid-cols-4 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
                  {[
                    { id: 6, label: 'السبت' },
                    { id: 0, label: 'الأحد' },
                    { id: 1, label: 'الإثنين' },
                    { id: 2, label: 'الثلاثاء' },
                    { id: 3, label: 'الأربعاء' },
                    { id: 4, label: 'الخميس' },
                    { id: 5, label: 'الجمعة' },
                  ].map((day) => {
                    const isChecked = newClinicDays.includes(day.id);
                    return (
                      <label key={day.id} className="flex items-center gap-1.5 cursor-pointer text-2xs font-bold text-slate-700">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            const updated = e.target.checked
                              ? [...newClinicDays, day.id].sort()
                              : newClinicDays.filter((d) => d !== day.id);
                            setNewClinicDays(updated);
                          }}
                          className="rounded border-slate-300 text-[#087F78] focus:ring-[#087F78]"
                        />
                        <span>{day.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1">
                  المستندات المطلوبة للعيادة (مستند في كل سطر)
                </label>
                <textarea
                  rows={2}
                  value={newClinicDocs}
                  onChange={(e) => setNewClinicDocs(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm focus:border-[#087F78]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#163C3A] mb-1">
                  تعليمات وإرشادات العيادة
                </label>
                <textarea
                  rows={2}
                  value={newClinicInstructions}
                  onChange={(e) => setNewClinicInstructions(e.target.value)}
                  placeholder="الحضور صباحاً والتسجيل بأسبقية الحضور لشباك الاستقبال بالمستشفى..."
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E2E8EE] text-sm focus:border-[#087F78]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreateClinicModal(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={creatingClinic}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#087F78] hover:bg-[#124E4A] text-white shadow-xs"
                >
                  {creatingClinic ? 'جاري الإنشاء...' : 'إضافة العيادة الآن'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 5: CALENDAR SCHEDULE EXCEPTIONS & CLOSURES (ADMIN) */}
      {managingSchedulesClinic && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl sm:rounded-3xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-4 sm:p-6 text-right shadow-xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-[#124E4A] flex items-center gap-2">
                <CalendarDays className="w-5 h-5 text-[#087F78]" />
                <span>استثناءات التقويم والعطلات — {managingSchedulesClinic.name}</span>
              </h3>
              <button
                onClick={() => setManagingSchedulesClinic(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Add Exception Form */}
            <form onSubmit={handleSaveScheduleException} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <span className="text-xs font-bold text-[#124E4A] block">إضافة استثناء تقويم جديد (عطلة أو تشغيل إضافي):</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-2xs font-bold text-slate-700 mb-1">التاريخ المحدد</label>
                  <input
                    type="date"
                    required
                    value={newExceptionDate}
                    onChange={(e) => setNewExceptionDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono bg-white"
                  />
                </div>
                <div>
                  <label className="block text-2xs font-bold text-slate-700 mb-1">نوع الاستثناء</label>
                  <select
                    value={newExceptionIsClosed ? 'CLOSED' : 'OPEN'}
                    onChange={(e) => setNewExceptionIsClosed(e.target.value === 'CLOSED')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
                  >
                    <option value="CLOSED">إغلاق عطلة رسمية أو طارئة</option>
                    <option value="OPEN">تشغيل استثنائي / سعة خاصة</option>
                  </select>
                </div>
              </div>

              {newExceptionIsClosed ? (
                <div>
                  <label className="block text-2xs font-bold text-slate-700 mb-1">سبب الإغلاق</label>
                  <input
                    type="text"
                    value={newExceptionReason}
                    onChange={(e) => setNewExceptionReason(e.target.value)}
                    placeholder="مثال: عطلة المولد النبوي، صيانة طارئة..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-2xs font-bold text-slate-700 mb-1">السعة الاستثنائية لهذا اليوم</label>
                  <input
                    type="number"
                    min="1"
                    value={newExceptionCapacity}
                    onChange={(e) => setNewExceptionCapacity(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono bg-white"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={savingException}
                className="w-full py-2 rounded-xl bg-[#087F78] hover:bg-[#066560] text-white text-xs font-bold transition-all shadow-xs"
              >
                {savingException ? 'جاري الحفظ...' : 'حفظ استثناء التقويم'}
              </button>
            </form>

            {/* List of existing exceptions */}
            <div className="space-y-2">
              <span className="text-xs font-bold text-[#124E4A] block">الاستثناءات والعطلات المسجلة:</span>
              {loadingSchedules ? (
                <div className="p-4 text-center text-xs text-slate-400">جاري تحميل الاستثناءات...</div>
              ) : clinicSchedulesList.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-slate-100">
                  لا توجد استثناءات مسجلة (العيادة تعمل وفق جدولها الأسبوعي الافتراضي).
                </div>
              ) : (
                <div className="space-y-2">
                  {clinicSchedulesList.map((sched) => (
                    <div
                      key={sched.id || sched.scheduleDate}
                      className="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <strong className="font-mono text-sm text-[#124E4A]">{sched.scheduleDate}</strong>
                          <span
                            className={`px-2 py-0.5 rounded-full text-3xs font-bold ${
                              sched.isClosed ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {sched.isClosed ? 'مغلقة (عطلة)' : `تشغيل بسعة ${sched.maxCapacity}`}
                          </span>
                        </div>
                        {sched.closureReason && (
                          <p className="text-2xs text-slate-500 mt-0.5">{sched.closureReason}</p>
                        )}
                      </div>

                      <button
                        onClick={() => handleDeleteScheduleException(sched.scheduleDate)}
                        className="text-red-500 hover:text-red-700 p-1.5 rounded-lg hover:bg-red-50 transition-colors"
                        title="حذف الاستثناء والعودة للجدول الأسبوعي"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 text-left">
              <button
                type="button"
                onClick={() => setManagingSchedulesClinic(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                إغلاق النافذة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: REVIEW CANCELLATION REQUEST */}
      {reviewingReqId && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl sm:rounded-3xl max-w-md w-full p-4 sm:p-6 text-right shadow-xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm sm:text-base font-bold text-[#163C3A] flex items-center gap-2">
                {reviewDecision === 'APPROVED' ? (
                  <>
                    <AlertCircle className="w-5 h-5 text-red-500" />
                    <span className="text-red-600">تأكيد الموافقة على إلغاء الحجز</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    <span className="text-emerald-700">تأكيد رفض طلب الإلغاء واستمرار الحجز</span>
                  </>
                )}
              </h3>
              <button
                onClick={() => setReviewingReqId(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {reviewDecision === 'APPROVED'
                ? 'عند الموافقة، سيتم إلغاء الحجز نهائياً ونقل حالته إلى (CANCELLED) وإتاحة الدور في سجلات العيادة.'
                : 'عند رفض الطلب، سيظل الحجز فعالاً وسارياً بحالته السابقة وسيتم توثيق استمرار الحجز.'}
            </p>

            <div>
              <label className="block text-2xs font-bold text-[#163C3A] mb-1">
                ملاحظات القرار (اختياري)
              </label>
              <input
                type="text"
                value={reviewReason}
                onChange={(e) => setReviewReason(e.target.value)}
                placeholder={reviewDecision === 'APPROVED' ? 'سبب الموافقة على الإلغاء...' : 'سبب رفض طلب الإلغاء...'}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800 focus:border-[#087F78]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setReviewingReqId(null)}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                تراجع
              </button>
              <button
                type="button"
                onClick={() => handleReviewCancellation(reviewingReqId, reviewDecision, reviewReason)}
                disabled={isSubmittingReview}
                className={`px-5 py-2.5 rounded-xl text-xs font-bold text-white shadow-xs disabled:opacity-60 flex items-center gap-1.5 ${
                  reviewDecision === 'APPROVED' ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {isSubmittingReview ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>جاري التنفيذ...</span>
                  </>
                ) : (
                  <span>{reviewDecision === 'APPROVED' ? 'تأكيد إلغاء الحجز' : 'تأكيد استمرار الحجز'}</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-5 left-5 z-[60] w-full max-w-[calc(100vw-2.5rem)] sm:max-w-sm no-print">
          <div
            className={`flex items-center gap-2 px-4 py-3 rounded-xl shadow-lg border text-xs font-bold animate-in slide-in-from-bottom-2 duration-200 ${
              toastMessage.type === 'error'
                ? 'bg-red-50 text-red-700 border-red-200'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
            }`}
          >
            {toastMessage.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{toastMessage.text}</span>
          </div>
        </div>
      )}

      {/* Batch receipts staging — «طباعة إيصالات الكشف» (Ahmed 2026-12-04
          00:24 EET). One ReceiptCard at a time, in a clipped but laid-out
          container (position: fixed, height: 0, overflow: hidden — the
          card is laid out but never painted, like the roster sheet clone).
          The loop swaps `batchReceiptAppointment` per receipt and captures
          `#printable-receipt` through the shared capture; the container
          unmounts when the batch ends (finally). aria-hidden: the staging
          card is never meant to be seen or tabbed to. */}
      {batchReceiptAppointment && (
        <div
          ref={batchStageRef}
          aria-hidden="true"
          style={{ position: 'fixed', left: 0, top: 0, width: 794, height: 0, overflow: 'hidden', pointerEvents: 'none' }}
        >
          <ReceiptCard appointment={batchReceiptAppointment} />
        </div>
      )}

    </div>
  );
}

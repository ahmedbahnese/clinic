'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-react';
import { resolveNoticeAnnouncements, type DisplayAnnouncement } from '@/lib/announcementVisibility';
import { isCarouselImageOptimizable } from '@/lib/carouselImage';
import type { NoticeBarConfig, NoticeBarDisplayConfig } from '@/types/cms';

type Props = { config?: NoticeBarConfig; slot?: NoticeBarDisplayConfig['placement'] };

function safeLink(value?: string) {
  const link = value?.trim();
  if (!link || /[\u0000-\u001f\\]/.test(link)) return null;
  if (link.startsWith('/') && !link.startsWith('//')) return link;
  const normalized = /^www\./i.test(link) ? `https://${link}` : link;
  try { const parsed = new URL(normalized); return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null; } catch { return null; }
}

// Empty-band fix (2026-12-03) + stage-height follow-up (2026-12-03): the
// slide panel used to be a fixed tall box (h-[290px]) with the image fitted
// by object-contain, so a landscape image letterboxed with large dark bands
// above and below it — e.g. the 1024x682 entrance photo in a 290px card
// leaves (290 - 290/1.501)/2 = 48px bands at 414px viewport, exactly what
// Ahmed circled in his screenshot. PR #19 made each panel take its aspect
// ratio from the image itself, so the card hugs the image — but the stage
// stayed the TALLEST card, so on the shorter entrance slide the photo still
// floated with 42-72px of empty space above and below it (45.6px at 390px),
// and the panel's dark-green background showed as a solid green rectangle
// while images were still loading over 4G. Now the panel background is
// white for carousel panels, so no green can ever show through — not while
// loading, not in a letterbox gap.
// Details-modal ad fix (2026-12-03): the modal had the same disease in a
// bigger form — a fixed 52vh-tall image box with the photo fitted by
// object-contain inside a dark-green panel, so on Ahmed's phone the
// entrance photo letterboxed with ~100px dark-green bands above and below
// it (screenshot IMG_9672). Now the modal image area takes its aspect ratio
// from the image itself exactly like the carousel panels, the panel is
// white, and the modal card auto-sizes to its content (image + centred
// title/details + centred button) like a polished ad — zero empty space
// anywhere. The only dark green left in the modal is the summary bar (text
// content, only when a slide has a summary) and the no-image gradient
// placeholder (only when a slide has no image at all).
const PANEL_FALLBACK_RATIO = '3 / 2';
const PANEL_NO_IMAGE_RATIO = '16 / 10';

function MediaPanel({ item, modal = false, onMediaReady }: { item: DisplayAnnouncement; modal?: boolean; onMediaReady?: () => void }) {
  const hasImage = Boolean(item.image_url?.trim());
  const [ratio, setRatio] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const showImage = hasImage && !failed;
  return <div className={`relative w-full ${modal ? 'shrink-0' : ''} overflow-hidden bg-white ${item.image_frameless ? 'rounded-none' : modal ? 'rounded-none' : ''}`} style={{ aspectRatio: showImage ? (ratio ?? PANEL_FALLBACK_RATIO) : PANEL_NO_IMAGE_RATIO }}>
    {showImage && <Image src={item.image_url!} alt="" fill unoptimized={!isCarouselImageOptimizable(item.image_url)} onLoadingComplete={(img) => { if (img.naturalWidth > 0 && img.naturalHeight > 0) setRatio(`${img.naturalWidth} / ${img.naturalHeight}`); onMediaReady?.(); }} onError={() => { setFailed(true); onMediaReady?.(); }} className={`object-contain transition-transform duration-700 ${item.image_3d ? 'scale-[1.04]' : ''}`} style={item.image_3d ? { transform: 'perspective(1000px) rotateX(3deg) rotateY(-3deg) scale(1.04)', transformOrigin: 'center center' } : undefined} sizes={modal ? '(max-width: 640px) 92vw, 620px' : '(max-width: 640px) 78vw, 430px'} />}
    {!showImage && <div className="absolute inset-0 bg-gradient-to-br from-[#0A3D39] via-[#087F78] to-[#06302f]" />}
  </div>;
}

function CardVisual({ item, modal = false, onMediaReady }: { item: DisplayAnnouncement; modal?: boolean; onMediaReady?: () => void }) {
  const title = item.title?.trim();
  const summary = item.summary?.trim();
  return <div className="flex h-full min-h-0 flex-col bg-white text-right" dir="rtl">
    {title && <div className="shrink-0 bg-white px-4 py-2.5 text-center text-base font-black leading-tight text-[#163C3A] sm:px-6 sm:py-3 sm:text-xl">{title}</div>}
    <MediaPanel item={item} modal={modal} onMediaReady={onMediaReady} />
    {summary && <div className="shrink-0 bg-[#0A3D39] px-4 py-2.5 text-center text-sm font-bold leading-6 text-white sm:px-6 sm:py-3 sm:text-base">{summary}</div>}
  </div>;
}

function cardClasses(item: DisplayAnnouncement) {
  const frame = item.image_frameless ? 'rounded-none border-0 shadow-none' : 'rounded-3xl border border-black/10 shadow-2xl';
  const depth = item.image_3d ? 'transform-gpu [transform:perspective(1000px)_rotateX(2deg)_rotateY(-2deg)]' : '';
  return `overflow-hidden bg-white transition duration-500 ${frame} ${depth}`;
}

export default function AnnouncementCarousel({ config, slot }: Props) {
  const [now, setNow] = useState(() => Date.now());
  const [activeIndex, setActiveIndex] = useState(0);
  const [opened, setOpened] = useState<DisplayAnnouncement | null>(null);
  // Pause autoplay while the tab is hidden (visibilitychange). Initialised
  // defensively for SSR prerender, where `document` does not exist.
  const [tabVisible, setTabVisible] = useState(() => typeof document === 'undefined' ? true : !document.hidden);
  const touchStart = useRef<number | null>(null);
  const announcements = useMemo(() => resolveNoticeAnnouncements(config, slot, now, false), [config, slot, now]);
  const autoplayEnabled = config?.display?.autoplay_enabled !== false;
  const intervalSeconds = Math.min(60, Math.max(2, config?.display?.autoplay_seconds || 5));
  // Stage-height follow-up (2026-12-03): PR #19 made each card hug its own
  // image, but the stage stayed the TALLEST centre card (measured from a
  // hidden strip), so on the shorter entrance slide the photo still floated
  // with 42-72px of empty space above and below it (45.6px at 390px) — the
  // same region Ahmed circled, and still visible on a fresh phone with no
  // cache. The hidden strip was also fragile: its images sit in a
  // visibility:hidden subtree, where lazy-loaded images may never fire
  // onLoadingComplete, leaving the stage stuck at the CMS fallback height.
  // Now the stage is measured from the VISIBLE centre card itself, so it
  // hugs the ACTIVE slide exactly — zero empty space above or below the
  // photo on every slide, before and after navigating. The dots below may
  // shift a little when the slide changes height; that is acceptable
  // (Ahmed's requirement is zero empty space, not fixed dots), and the
  // height change animates via transition-[height]. Side cards always fit
  // inside the active stage (tightest margin 0.8px at >=640px, entrance
  // active) — verified in lib/carouselStageHeight.test.ts.
  const centreRef = useRef<HTMLButtonElement>(null);
  const [stageHeight, setStageHeight] = useState<number | null>(null);
  const [mediaTick, setMediaTick] = useState(0);
  const measureStage = useCallback(() => {
    const card = centreRef.current;
    if (!card) return;
    const height = card.offsetHeight;
    if (height > 0) setStageHeight((prev) => (prev !== null && Math.abs(prev - height) <= 1 ? prev : height));
  }, []);
  const handleMediaReady = useCallback(() => setMediaTick((tick) => tick + 1), []);
  useEffect(() => { measureStage(); }, [measureStage, mediaTick, announcements, activeIndex]);
  useEffect(() => {
    let timer: number | undefined;
    const onResize = () => { window.clearTimeout(timer); timer = window.setTimeout(measureStage, 150); };
    window.addEventListener('resize', onResize);
    if (typeof document !== 'undefined' && document.fonts) document.fonts.ready.then(() => measureStage()).catch(() => undefined);
    return () => { window.removeEventListener('resize', onResize); window.clearTimeout(timer); };
  }, [measureStage]);
  const change = useCallback((direction: -1 | 1) => {
    if (announcements.length < 2) return;
    setActiveIndex((index) => {
      const nextIndex = (index + direction + announcements.length) % announcements.length;
      setOpened((currentOpened) => currentOpened ? announcements[nextIndex] : currentOpened);
      return nextIndex;
    });
  }, [announcements]);

  useEffect(() => { if (activeIndex >= announcements.length) setActiveIndex(0); }, [activeIndex, announcements.length]);
  useEffect(() => {
    const onVisibility = () => setTabVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  useEffect(() => {
    // Autoplay hardening (2026-12-03): the timer restarts on every index
    // change (activeIndex dep), so a manual tap always gets the full chosen
    // duration before the next auto-advance; it pauses while the details
    // modal is open and while the tab is hidden.
    if (!autoplayEnabled || announcements.length < 2 || opened || !tabVisible) return;
    const timer = window.setInterval(() => setActiveIndex((index) => (index + 1) % announcements.length), intervalSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [announcements.length, autoplayEnabled, intervalSeconds, activeIndex, opened, tabVisible]);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    if (!opened) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpened(null); else if (event.key === 'ArrowLeft') change(1); else if (event.key === 'ArrowRight') change(-1); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [change, opened]);

  if (!config?.is_enabled || announcements.length === 0) return null;
  const current = announcements[activeIndex];
  const previous = announcements.length > 1 ? announcements[(activeIndex - 1 + announcements.length) % announcements.length] : null;
  const next = announcements.length > 1 ? announcements[(activeIndex + 1) % announcements.length] : null;
  // Pre-measure fallback only: until the visible centre card is measured,
  // the CMS height setting is the fallback. The CMS height setting no
  // longer forces a fixed card height — that fixed height was what
  // letterboxed every landscape image into dark bands.
  const heightClass = config.display?.height === 'compact' ? 'h-[230px] sm:h-[280px]' : 'h-[290px] sm:h-[370px]';
  const widthClass = config.display?.width === 'contained' ? 'max-w-[1100px]' : 'max-w-[1280px]';
  const renderSide = (item: DisplayAnnouncement | null, side: 'previous' | 'next') => item && <button type="button" onClick={() => change(side === 'previous' ? -1 : 1)} className={`absolute top-1/2 ${side === 'previous' ? 'left-[-4%] sm:left-[12%]' : 'right-[-4%] sm:right-[12%]'} z-10 w-[52vw] sm:w-[58vw] max-w-[340px] -translate-y-1/2 opacity-60 transition-all duration-500 hover:opacity-90 ${cardClasses(item)} scale-[.84]`} aria-label={side === 'previous' ? 'الإعلان السابق' : 'الإعلان التالي'}><CardVisual item={item} onMediaReady={handleMediaReady} /></button>;
  const openedLink = opened ? safeLink(opened.link_url) : null;
  const openedLinkLabel = opened?.link_label?.trim() || 'اضغط هنا';

  return <section dir="rtl" aria-label="إعلانات المستشفى" className="relative w-full overflow-hidden bg-[#F6F9FB] py-5 sm:py-8" onTouchStart={(event) => { touchStart.current = event.changedTouches[0]?.clientX ?? null; }} onTouchEnd={(event) => { const end = event.changedTouches[0]?.clientX; if (touchStart.current === null || end === undefined) return; const delta = end - touchStart.current; if (Math.abs(delta) > 45) change(delta < 0 ? 1 : -1); touchStart.current = null; }}>
    <div className={`mx-auto ${widthClass} px-3 sm:px-6`}>
      <div className="relative mx-auto w-full max-w-[920px] perspective-[1200px]">
        <div className={`relative mx-auto transition-[height] duration-500 ${heightClass}`} style={stageHeight !== null ? { height: stageHeight } : undefined}>
          {renderSide(previous, 'previous')}
          {renderSide(next, 'next')}
          <button ref={centreRef} type="button" onClick={() => setOpened(current)} className={`absolute left-1/2 top-1/2 z-20 w-[70vw] sm:w-[78vw] max-w-[430px] -translate-x-1/2 -translate-y-1/2 text-right ${cardClasses(current)}`} aria-label="فتح تفاصيل الإعلان الحالي"><CardVisual item={current} onMediaReady={handleMediaReady} /></button>
          {announcements.length > 1 && <><button type="button" onClick={() => change(-1)} className="absolute left-[8%] top-1/2 z-30 inline-flex h-8 w-8 sm:h-10 sm:w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-[#087F78] shadow-lg sm:left-[7%]" aria-label="الإعلان السابق"><ChevronLeft className="h-5 w-5" /></button><button type="button" onClick={() => change(1)} className="absolute right-[8%] top-1/2 z-30 inline-flex h-8 w-8 sm:h-10 sm:w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-[#087F78] shadow-lg sm:right-[7%]" aria-label="الإعلان التالي"><ChevronRight className="h-5 w-5" /></button></>}
        </div>
        {announcements.length > 1 && <div className="mt-4 flex items-center justify-center gap-2" aria-live="polite"><span className="text-xs font-bold text-[#5A6E85]">{activeIndex + 1} / {announcements.length}</span>{announcements.map((item, index) => <button key={item.id} type="button" onClick={() => setActiveIndex(index)} className={`h-2 rounded-full transition-all ${index === activeIndex ? 'w-7 bg-[#087F78]' : 'w-2 bg-[#B7DCD7]'}`} aria-label={`عرض الإعلان ${index + 1}`} />)}</div>}
      </div>
    </div>
    {opened && <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/80 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpened(null); }}><div className="relative w-full max-w-2xl" role="dialog" aria-modal="true" aria-label="تفاصيل الإعلان"><button type="button" onClick={() => setOpened(null)} className="absolute -top-12 right-0 z-10 rounded-full bg-white/10 p-2 text-white" aria-label="إغلاق"><X className="h-5 w-5" /></button><div className={`${opened.image_frameless ? 'rounded-none' : 'rounded-3xl'} max-h-[86vh] overflow-y-auto bg-white shadow-2xl`}><CardVisual item={opened} modal />{(opened.details?.trim() || openedLink) && <div className="space-y-4 bg-white p-5 text-center" dir="rtl">{opened.details?.trim() && <p className="whitespace-pre-wrap text-sm leading-7 text-[#163C3A]">{opened.details.trim()}</p>}{openedLink && <div className="text-center"><a href={openedLink} target={openedLink.startsWith('/') ? undefined : '_blank'} rel="noreferrer" className="inline-flex items-center rounded-xl bg-[#087F78] px-6 py-3 text-sm font-black text-white shadow-lg">{openedLinkLabel} <ExternalLink className="mr-1 h-4 w-4" /></a></div>}</div>}</div>{announcements.length > 1 && <><button type="button" onClick={() => change(-1)} className="absolute left-2 top-1/2 rounded-full bg-white p-3 text-[#087F78] shadow-xl" aria-label="السابق"><ChevronLeft /></button><button type="button" onClick={() => change(1)} className="absolute right-2 top-1/2 rounded-full bg-white p-3 text-[#087F78] shadow-xl" aria-label="التالي"><ChevronRight /></button></>}</div></div>}
  </section>;
}

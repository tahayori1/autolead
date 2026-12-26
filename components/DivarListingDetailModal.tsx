import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    X,
    ExternalLink,
    ChevronRight,
    ChevronLeft,
    MapPin,
    Car,
    Copy,
    Check,
    AlertCircle,
    FileText,
    ListChecks,
    Gauge,
    ShieldCheck,
    Building2,
    User,
    Loader2,
    Phone,
    MessageSquare,
    Navigation,
} from 'lucide-react';
import { formatTomanCompact, formatTomanFull } from '../utils/carPriceMerger';
import { parseJsonResponse } from '../utils/safeJson';

export interface DivarListingPreview {
    token: string;
    title: string;
    url: string;
    imageUrl?: string;
    priceText?: string;
    priceToman?: number | null;
    mileageText?: string;
    isZero?: boolean;
    year?: string | null;
    city?: string;
    district?: string;
    isShowroom?: boolean;
    badge?: string;
}

interface DivarPostDetail {
    token: string;
    url: string;
    title: string;
    subtitle: string;
    city: string;
    sellerType?: 'personal' | 'showroom';
    description: string;
    images: string[];
    highlights: Array<{ title: string; value: string }>;
    specs: Array<{ title: string; value: string }>;
    scores: Array<{ title: string; value: string; percent?: number }>;
    tags: string[];
    contact?: {
        phones: string[];
        socialHandles: string[];
        showroomName: string;
        addressHint: string;
        chatEnabled: boolean;
        phoneAvailable: boolean;
        location: { lat: number; lng: number } | null;
    };
    priceText: string;
    priceToman: number | null;
}

interface DivarListingDetailModalProps {
    listing: DivarListingPreview | null;
    referenceAvgToman?: number | null;
    onClose: () => void;
    showToast?: (message: string, type: 'success' | 'error') => void;
}

const DivarListingDetailModal: React.FC<DivarListingDetailModalProps> = ({
    listing,
    referenceAvgToman,
    onClose,
    showToast,
}) => {
    const [detail, setDetail] = useState<DivarPostDetail | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [activeImgIdx, setActiveImgIdx] = useState(0);
    const [imgFailed, setImgFailed] = useState(false);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        if (!listing?.token) {
            setDetail(null);
            setError(null);
            return;
        }
        let cancelled = false;
        setLoading(true);
        setError(null);
        setActiveImgIdx(0);
        setImgFailed(false);
        setDetail(null);

        fetch(`/api/divar/post/${encodeURIComponent(listing.token)}`, {
            headers: { Accept: 'application/json' },
            cache: 'no-store',
        })
            .then((res) => parseJsonResponse<DivarPostDetail>(res, 'دریافت جزئیات آگهی دیوار'))
            .then((data) => {
                if (!cancelled) setDetail(data);
            })
            .catch((err) => {
                if (!cancelled) {
                    setError(err instanceof Error ? err.message : 'خطا در دریافت مشخصات آگهی');
                }
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [listing?.token]);

    useEffect(() => {
        setImgFailed(false);
    }, [activeImgIdx, detail?.token]);

    // Close on Escape and lock body scroll while open
    useEffect(() => {
        if (!listing) return;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        document.addEventListener('keydown', onKey);
        return () => {
            document.body.style.overflow = prevOverflow;
            document.removeEventListener('keydown', onKey);
        };
    }, [listing, onClose]);

    if (!listing) return null;

    const images =
        detail && detail.images.length > 0
            ? detail.images
            : listing.imageUrl
            ? [listing.imageUrl]
            : [];

    const safeIdx = images.length > 0 ? Math.min(activeImgIdx, images.length - 1) : 0;
    const displayTitle = detail?.title || listing.title;
    const displayUrl = detail?.url || listing.url || `https://divar.ir/v/${listing.token}`;
    const displayPriceToman = detail?.priceToman ?? listing.priceToman ?? null;
    const displayPriceText = detail?.priceText || listing.priceText || 'توافقی';
    const displayLocation =
        detail?.subtitle ||
        [listing.city, listing.district].filter(Boolean).join(' • ') ||
        'نامشخص';

    const diffVsRef =
        displayPriceToman && referenceAvgToman
            ? ((displayPriceToman - referenceAvgToman) / referenceAvgToman) * 100
            : null;

    const hasBodyDetails =
        Boolean(detail?.highlights?.length) ||
        Boolean(detail?.specs?.length) ||
        Boolean(detail?.scores?.length) ||
        Boolean(detail?.description);

    const handleCopyText = async (text: string, msg: string) => {
        try {
            await navigator.clipboard.writeText(text);
            showToast?.(msg, 'success');
        } catch {
            showToast?.('امکان کپی وجود نداشت', 'error');
        }
    };

    const handleCopyLink = async () => {
        try {
            await navigator.clipboard.writeText(displayUrl);
            setCopied(true);
            showToast?.('لینک آگهی دیوار کپی شد', 'success');
            setTimeout(() => setCopied(false), 1800);
        } catch {
            showToast?.('امکان کپی لینک وجود نداشت', 'error');
        }
    };

    const isShowroomSeller =
        detail?.sellerType ? detail.sellerType === 'showroom' : Boolean(listing.isShowroom);
    const contactInfo = detail?.contact;

    const modalNode = (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/70 backdrop-blur-sm"
            onClick={onClose}
            role="dialog"
            aria-modal="true"
            dir="rtl"
        >
            <div
                className="relative w-full max-w-4xl max-h-[92vh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Sticky Header */}
                <header className="w-full px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/90 dark:bg-slate-800/70 shrink-0">
                    <div className="min-w-0 flex-1">
                        <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                            {displayTitle}
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5 truncate">
                            <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                            <span className="truncate">{displayLocation}</span>
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-9 h-9 rounded-xl bg-white dark:bg-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/60 border border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-200 hover:text-rose-600 flex items-center justify-center shrink-0 transition cursor-pointer"
                        title="بستن"
                        aria-label="بستن"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </header>

                {/* Scrollable Content */}
                <div className="w-full min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6 space-y-5">
                    <div className="w-full min-w-0 grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
                        {/* Image Gallery & Price Summary */}
                        <div className="w-full min-w-0 space-y-3">
                            <div className="relative w-full h-64 sm:h-72 rounded-2xl bg-slate-100 dark:bg-slate-800 overflow-hidden border border-slate-200 dark:border-slate-700">
                                {images.length > 0 && !imgFailed ? (
                                    <img
                                        src={images[safeIdx]}
                                        alt={displayTitle}
                                        onError={() => setImgFailed(true)}
                                        className="w-full h-full object-cover"
                                    />
                                ) : (
                                    <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-2">
                                        <Car className="w-12 h-12 opacity-40" />
                                        <span className="text-xs font-bold">
                                            {imgFailed ? 'خطا در بارگذاری تصویر' : 'تصویری ثبت نشده'}
                                        </span>
                                    </div>
                                )}

                                {images.length > 1 && (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setActiveImgIdx((i) => (i - 1 + images.length) % images.length)
                                            }
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center transition cursor-pointer"
                                            title="تصویر قبلی"
                                        >
                                            <ChevronRight className="w-5 h-5" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setActiveImgIdx((i) => (i + 1) % images.length)
                                            }
                                            className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center transition cursor-pointer"
                                            title="تصویر بعدی"
                                        >
                                            <ChevronLeft className="w-5 h-5" />
                                        </button>
                                        <span className="absolute bottom-2.5 left-2.5 px-2.5 py-0.5 rounded-lg bg-black/65 text-white text-[11px] font-bold">
                                            {(safeIdx + 1).toLocaleString('fa-IR')} / {images.length.toLocaleString('fa-IR')}
                                        </span>
                                    </>
                                )}
                            </div>

                            {images.length > 1 && (
                                <div className="w-full flex gap-2 overflow-x-auto pb-1">
                                    {images.map((url, idx) => (
                                        <button
                                            key={url}
                                            type="button"
                                            onClick={() => setActiveImgIdx(idx)}
                                            className={`w-16 h-12 rounded-xl overflow-hidden shrink-0 border-2 transition cursor-pointer ${
                                                idx === safeIdx
                                                    ? 'border-rose-600 shadow-sm'
                                                    : 'border-transparent opacity-70 hover:opacity-100'
                                            }`}
                                        >
                                            <img
                                                src={url}
                                                alt={`تصویر ${idx + 1}`}
                                                loading="lazy"
                                                className="w-full h-full object-cover"
                                            />
                                        </button>
                                    ))}
                                </div>
                            )}

                            {/* Price & Seller Summary Card */}
                            <div className="w-full min-w-0 rounded-2xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/70 p-4 space-y-2.5">
                                <div className="flex flex-wrap items-start justify-between gap-2.5">
                                    <div className="min-w-0">
                                        <span className="text-xs font-bold text-rose-700 dark:text-rose-300">
                                            قیمت درج‌شده در آگهی
                                        </span>
                                        <div className="text-xl font-black font-mono text-rose-900 dark:text-rose-100 mt-1">
                                            {displayPriceToman
                                                ? `${formatTomanCompact(displayPriceToman)} تومان`
                                                : displayPriceText}
                                        </div>
                                        {displayPriceToman && (
                                            <div className="text-xs font-mono text-rose-700/80 dark:text-rose-300/80 mt-0.5">
                                                {formatTomanFull(displayPriceToman)}
                                            </div>
                                        )}
                                    </div>
                                    {diffVsRef !== null && Math.abs(diffVsRef) >= 0.5 && (
                                        <span
                                            className={`px-2.5 py-1 rounded-xl text-[11px] font-black border whitespace-nowrap shrink-0 ${
                                                diffVsRef < 0
                                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                                                    : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                                            }`}
                                        >
                                            {Math.abs(diffVsRef).toFixed(1)}٪{' '}
                                            {diffVsRef < 0 ? 'زیر میانگین مراجع' : 'بالای میانگین مراجع'}
                                        </span>
                                    )}
                                </div>
                                <div className="flex flex-wrap items-center gap-4 text-xs font-bold text-slate-600 dark:text-slate-300 pt-2.5 border-t border-rose-200/60 dark:border-rose-800/50">
                                    <span className="flex items-center gap-1.5">
                                        {isShowroomSeller ? (
                                            <Building2 className="w-4 h-4 text-indigo-500 shrink-0" />
                                        ) : (
                                            <User className="w-4 h-4 text-emerald-500 shrink-0" />
                                        )}
                                        {isShowroomSeller ? 'نمایشگاه خودرو' : 'فروشنده شخصی'}
                                    </span>
                                    {listing.mileageText && (
                                        <span className="flex items-center gap-1.5">
                                            <Gauge className="w-4 h-4 text-amber-500 shrink-0" />
                                            {listing.isZero ? 'صفر کیلومتر' : listing.mileageText}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Highlights, Specs & Condition Scores */}
                        <div className="w-full min-w-0 space-y-4">
                            {loading && (
                                <div className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-6 flex items-center justify-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
                                    <Loader2 className="w-4 h-4 animate-spin text-rose-600 shrink-0" />
                                    <span>در حال دریافت مشخصات و توضیحات کامل از دیوار...</span>
                                </div>
                            )}

                            {error && (
                                <div className="w-full rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3.5 text-xs font-bold text-amber-800 dark:text-amber-300 flex items-start gap-2">
                                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                                    <span>{error} — می‌توانید آگهی را مستقیماً در سایت دیوار باز کنید.</span>
                                </div>
                            )}

                            {/* Highlights Trio (کارکرد / مدل / رنگ) */}
                            {detail && detail.highlights.length > 0 && (
                                <div className="w-full grid grid-cols-3 gap-2.5">
                                    {detail.highlights.map((h, i) => (
                                        <div
                                            key={i}
                                            className="min-w-0 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-3 text-center"
                                        >
                                            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
                                                {h.title}
                                            </div>
                                            <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white mt-1 break-words">
                                                {h.value}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* Detailed Specs */}
                            {detail && detail.specs.length > 0 && (
                                <section className="w-full min-w-0 space-y-2">
                                    <h3 className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                                        <ListChecks className="w-4 h-4 text-indigo-500 shrink-0" />
                                        <span>مشخصات کامل خودرو</span>
                                    </h3>
                                    <div className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                                        {detail.specs.map((s, i) => (
                                            <div
                                                key={i}
                                                className="px-3.5 py-2.5 flex items-center justify-between gap-4 text-xs bg-white dark:bg-slate-900/40"
                                            >
                                                <span className="text-slate-500 dark:text-slate-400 font-bold shrink-0">
                                                    {s.title}
                                                </span>
                                                <span className="text-slate-900 dark:text-white font-black text-left break-words min-w-0">
                                                    {s.value}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </section>
                            )}

                            {/* Scores */}
                            {detail && detail.scores.length > 0 && (
                                <section className="w-full min-w-0 space-y-2">
                                    <h3 className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                                        <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                                        <span>ارزیابی وضعیت خودرو</span>
                                    </h3>
                                    <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        {detail.scores.map((sc, i) => (
                                            <div
                                                key={i}
                                                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                                            >
                                                <span className="font-bold text-slate-600 dark:text-slate-300">
                                                    {sc.title}
                                                </span>
                                                <span className="font-black text-emerald-700 dark:text-emerald-400">
                                                    {sc.value}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </section>
                            )}

                            {!loading && !error && detail && !hasBodyDetails && (
                                <div className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-4 text-xs font-bold text-slate-500 dark:text-slate-400 text-center">
                                    مشخصات تکمیلی برای این آگهی در دیوار ثبت نشده است.
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Separated Contact Information Section */}
                    {detail && (
                        <section className="w-full min-w-0 space-y-2.5 pt-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <h3 className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                                    <Phone className="w-4 h-4 text-emerald-600 shrink-0" />
                                    <span>اطلاعات تماس و نوع فروشنده</span>
                                </h3>
                                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                                    {isShowroomSeller ? 'نمایشگاه خودرو' : 'فروشنده شخصی'}
                                </span>
                            </div>

                            <div className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 divide-y divide-slate-200/70 dark:divide-slate-700/70 overflow-hidden">
                                {/* Showroom Name if extracted */}
                                {contactInfo?.showroomName && (
                                    <div className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                                        <span className="text-slate-500 dark:text-slate-400 font-bold shrink-0">
                                            نام نمایشگاه
                                        </span>
                                        <span className="font-black text-slate-900 dark:text-white text-left break-words min-w-0">
                                            {contactInfo.showroomName}
                                        </span>
                                    </div>
                                )}

                                {/* Extracted Phone Numbers */}
                                {contactInfo && contactInfo.phones.length > 0 ? (
                                    <div className="px-4 py-3 space-y-2">
                                        <div className="flex items-center justify-between gap-2 text-xs">
                                            <span className="text-slate-500 dark:text-slate-400 font-bold">
                                                شماره تماس درج‌شده در آگهی
                                            </span>
                                            {contactInfo.phones.length > 1 && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        handleCopyText(
                                                            contactInfo.phones.join('\n'),
                                                            'همه شماره‌های تماس کپی شدند'
                                                        )
                                                    }
                                                    className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline cursor-pointer"
                                                >
                                                    کپی همه
                                                </button>
                                            )}
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            {contactInfo.phones.map((phone) => (
                                                <div
                                                    key={phone}
                                                    className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                                                >
                                                    <a
                                                        href={`tel:${phone}`}
                                                        dir="ltr"
                                                        className="font-mono font-black text-emerald-700 dark:text-emerald-400 hover:underline"
                                                    >
                                                        {phone}
                                                    </a>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleCopyText(phone, `شماره ${phone} کپی شد`)}
                                                        className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                                                        title="کپی شماره"
                                                    >
                                                        <Copy className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ) : (
                                    <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                                        <div className="space-y-0.5 min-w-0">
                                            <div className="font-bold text-slate-700 dark:text-slate-200">
                                                شماره تماس مستقیم در متن آگهی نوشته نشده است
                                            </div>
                                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                                دیوار برای جلوگیری از سوءاستفاده، شماره تماس را فقط پس از ورود در سایت نمایش می‌دهد.
                                            </div>
                                        </div>
                                        <a
                                            href={displayUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
                                        >
                                            <Phone className="w-3.5 h-3.5" />
                                            <span>مشاهده شماره در دیوار</span>
                                        </a>
                                    </div>
                                )}

                                {/* Social handles */}
                                {contactInfo && contactInfo.socialHandles.length > 0 && (
                                    <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                                        <span className="text-slate-500 dark:text-slate-400 font-bold shrink-0">
                                            راه‌های ارتباطی دیگر
                                        </span>
                                        <div className="flex flex-wrap gap-2" dir="ltr">
                                            {contactInfo.socialHandles.map((handle) => (
                                                <button
                                                    key={handle}
                                                    type="button"
                                                    onClick={() => handleCopyText(handle, `${handle} کپی شد`)}
                                                    className="font-mono font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                                                >
                                                    {handle}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* Address hint & Map */}
                                {(contactInfo?.addressHint || contactInfo?.location) && (
                                    <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                                        <div className="min-w-0 flex-1 space-y-0.5">
                                            <span className="text-slate-500 dark:text-slate-400 font-bold block">
                                                نشانی / محدوده بازدید
                                            </span>
                                            <span className="text-slate-800 dark:text-slate-200 break-words">
                                                {contactInfo.addressHint || displayLocation}
                                            </span>
                                        </div>
                                        {contactInfo.location && (
                                            <a
                                                href={`https://www.google.com/maps?q=${contactInfo.location.lat},${contactInfo.location.lng}`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 text-slate-700 dark:text-slate-200 font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0"
                                            >
                                                <Navigation className="w-3.5 h-3.5 text-rose-500" />
                                                <span>موقعیت روی نقشه</span>
                                            </a>
                                        )}
                                    </div>
                                )}

                                {/* Chat / Call availability */}
                                <div className="px-4 py-2.5 flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
                                    <span className="flex items-center gap-1.5">
                                        <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                                        چت دیوار: {contactInfo?.chatEnabled ? 'فعال' : 'غیرفعال'}
                                    </span>
                                    <span className="flex items-center gap-1.5">
                                        <Phone className="w-3.5 h-3.5 shrink-0" />
                                        تماس در دیوار: {contactInfo?.phoneAvailable ? 'فعال' : 'ثبت نشده'}
                                    </span>
                                </div>
                            </div>
                        </section>
                    )}

                    {/* Full-width Seller Description */}
                    {detail && detail.description && (
                        <section className="w-full min-w-0 space-y-2 pt-1">
                            <h3 className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                                <FileText className="w-4 h-4 text-rose-500 shrink-0" />
                                <span>توضیحات فروشنده</span>
                            </h3>
                            <div className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 p-4 text-xs sm:text-sm leading-7 text-slate-800 dark:text-slate-200 whitespace-pre-line break-words">
                                {detail.description}
                            </div>
                        </section>
                    )}

                    {/* Tags */}
                    {detail && detail.tags.length > 0 && (
                        <div className="w-full flex flex-wrap gap-1.5">
                            {detail.tags.map((t) => (
                                <span
                                    key={t}
                                    className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold"
                                >
                                    {t}
                                </span>
                            ))}
                        </div>
                    )}
                </div>

                {/* Footer Actions */}
                <footer className="w-full px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/70 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                    <button
                        type="button"
                        onClick={handleCopyLink}
                        className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-700 hover:bg-slate-100 dark:hover:bg-slate-600 border border-slate-200 dark:border-slate-600 text-xs font-black text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition cursor-pointer"
                    >
                        {copied ? (
                            <Check className="w-4 h-4 text-emerald-600" />
                        ) : (
                            <Copy className="w-4 h-4" />
                        )}
                        {copied ? 'لینک کپی شد' : 'کپی لینک آگهی'}
                    </button>

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl bg-slate-200/80 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-xs font-black text-slate-800 dark:text-slate-200 transition cursor-pointer"
                        >
                            بستن
                        </button>
                        <a
                            href={displayUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm transition"
                        >
                            <span>مشاهده آگهی در سایت دیوار</span>
                            <ExternalLink className="w-4 h-4" />
                        </a>
                    </div>
                </footer>
            </div>
        </div>
    );

    return createPortal(modalNode, document.body);
};

export default DivarListingDetailModal;

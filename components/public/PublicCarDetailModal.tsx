import React, { useMemo, useState, useEffect } from 'react';
import type { Car } from '../../types';
import KermanMotorResourcesSection from '../KermanMotorResourcesSection';
import BamaReviewsSection from '../BamaReviewsSection';
import SendCatalogModal from '../SendCatalogModal';
import {
    X,
    Car as CarIcon,
    ChevronRight,
    ChevronLeft,
    Wrench,
    Sparkles,
    CheckCircle2,
    Database,
    Share2,
} from 'lucide-react';

interface PublicCarDetailModalProps {
    car: Car | null;
    matchedPriceLabel?: string | null;
    isAuthenticated?: boolean;
    dealershipName?: string;
    onClose: () => void;
    onViewInventory?: (carName: string) => void;
}

const formatMultilineItems = (raw?: string): string[] => {
    if (!raw || !raw.trim()) return [];
    return raw
        .split(/\r?\n|،|;/)
        .map((line) => line.replace(/^[-•*]\s*/, '').trim())
        .filter(Boolean);
};

const PublicCarDetailModal: React.FC<PublicCarDetailModalProps> = ({
    car,
    matchedPriceLabel,
    isAuthenticated = false,
    dealershipName,
    onClose,
    onViewInventory,
}) => {
    const gallery = useMemo(() => {
        if (!car) return [];
        const slots: Array<{ key: string; label: string; url: string }> = [
            { key: 'main', label: 'نمای اصلی', url: car.main_image_url },
            { key: 'front', label: 'نمای جلو', url: car.front_image_url },
            { key: 'side', label: 'نمای جانبی', url: car.side_image_url },
            { key: 'rear', label: 'نمای عقب', url: car.rear_image_url },
            { key: 'dashboard', label: 'داشبورد', url: car.dashboard_image_url },
            { key: 'interior1', label: 'کابین (۱)', url: car.interior_image_1_url },
            { key: 'interior2', label: 'کابین (۲)', url: car.interior_image_2_url },
        ];
        const seen = new Set<string>();
        return slots.filter((s) => {
            const url = (s.url || '').trim();
            if (!url || seen.has(url)) return false;
            seen.add(url);
            return true;
        });
    }, [car]);

    const [activeIndex, setActiveIndex] = useState(0);
    const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
    const [sendModalState, setSendModalState] = useState<{
        open: boolean;
        mode: 'catalog' | 'videos';
        videoUrl?: string;
    }>({ open: false, mode: 'catalog' });

    useEffect(() => {
        setActiveIndex(0);
        setFailedUrls({});
        setSendModalState({ open: false, mode: 'catalog' });
    }, [car?.id]);

    useEffect(() => {
        if (!car) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'ArrowLeft' && gallery.length > 1) {
                setActiveIndex((prev) => (prev + 1) % gallery.length);
            }
            if (e.key === 'ArrowRight' && gallery.length > 1) {
                setActiveIndex((prev) => (prev - 1 + gallery.length) % gallery.length);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [car, gallery.length, onClose]);

    if (!car) return null;

    const specsList = formatMultilineItems(car.technical_specs);
    const featuresList = formatMultilineItems(car.comfort_features);
    const currentImage = gallery[activeIndex];
    const isCurrentFailed = currentImage ? Boolean(failedUrls[currentImage.url]) : true;

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/70 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label={`جزئیات ${car.name}`}
            onClick={onClose}
        >
            <div
                className="relative w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Sticky Header */}
                <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            {car.brand && (
                                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300">
                                    {car.brand}
                                </span>
                            )}
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                <Database className="w-3 h-3" />
                                ذخیره آفلاین
                            </span>
                        </div>
                        <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white mt-1 truncate">
                            {car.name}
                        </h2>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition shrink-0"
                        aria-label="بستن جزئیات خودرو"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <div className="p-5 sm:p-6 space-y-6">
                    {/* Image Gallery */}
                    <div className="space-y-3">
                        <div className="relative aspect-[16/9] w-full overflow-hidden rounded-2xl bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center">
                            {currentImage && !isCurrentFailed ? (
                                <img
                                    src={currentImage.url}
                                    alt={`${car.name} - ${currentImage.label}`}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                    onError={() =>
                                        setFailedUrls((prev) => ({ ...prev, [currentImage.url]: true }))
                                    }
                                />
                            ) : (
                                <div className="flex flex-col items-center gap-2 text-slate-400 dark:text-slate-500">
                                    <CarIcon className="w-16 h-16 stroke-[1.5]" />
                                    <span className="text-xs font-medium">تصویر در دسترس نیست</span>
                                </div>
                            )}

                            {currentImage && (
                                <span className="absolute bottom-3 right-3 px-3 py-1 rounded-full bg-slate-900/70 text-white text-xs font-bold backdrop-blur-xs">
                                    {currentImage.label}
                                    {gallery.length > 1 ? ` (${activeIndex + 1}/${gallery.length})` : ''}
                                </span>
                            )}

                            {gallery.length > 1 && (
                                <>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setActiveIndex((prev) => (prev - 1 + gallery.length) % gallery.length)
                                        }
                                        className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/85 hover:bg-white dark:bg-slate-900/80 dark:hover:bg-slate-900 text-slate-800 dark:text-white shadow-md transition"
                                        aria-label="تصویر قبلی"
                                    >
                                        <ChevronRight className="w-5 h-5" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setActiveIndex((prev) => (prev + 1) % gallery.length)}
                                        className="absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/85 hover:bg-white dark:bg-slate-900/80 dark:hover:bg-slate-900 text-slate-800 dark:text-white shadow-md transition"
                                        aria-label="تصویر بعدی"
                                    >
                                        <ChevronLeft className="w-5 h-5" />
                                    </button>
                                </>
                            )}
                        </div>

                        {gallery.length > 1 && (
                            <div className="flex items-center gap-2 overflow-x-auto pb-1">
                                {gallery.map((img, idx) => {
                                    const isActive = idx === activeIndex;
                                    const failed = Boolean(failedUrls[img.url]);
                                    return (
                                        <button
                                            key={img.key}
                                            type="button"
                                            onClick={() => setActiveIndex(idx)}
                                            className={`relative shrink-0 w-20 h-14 rounded-xl overflow-hidden border-2 transition ${
                                                isActive
                                                    ? 'border-sky-500 ring-2 ring-sky-500/25'
                                                    : 'border-slate-200 dark:border-slate-700 opacity-75 hover:opacity-100'
                                            }`}
                                        >
                                            {!failed ? (
                                                <img
                                                    src={img.url}
                                                    alt={img.label}
                                                    referrerPolicy="no-referrer"
                                                    className="w-full h-full object-cover"
                                                    onError={() =>
                                                        setFailedUrls((prev) => ({ ...prev, [img.url]: true }))
                                                    }
                                                />
                                            ) : (
                                                <div className="w-full h-full flex items-center justify-center bg-slate-100 dark:bg-slate-800 text-slate-400">
                                                    <CarIcon className="w-5 h-5" />
                                                </div>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Price & Quick Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70">
                        <div>
                            <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                                بازه / آخرین قیمت بازار
                            </div>
                            <div className="text-base sm:text-lg font-black text-slate-900 dark:text-white mt-0.5">
                                {matchedPriceLabel || 'استعلام تلفنی'}
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setSendModalState({ open: true, mode: 'catalog' })}
                                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm transition"
                            >
                                <Share2 className="w-4 h-4" />
                                ارسال کاتالوگ برای مشتری
                            </button>
                            {onViewInventory && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        onViewInventory(car.name);
                                        onClose();
                                    }}
                                    className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-bold shadow-sm transition"
                                >
                                    مشاهده موجودی این خودرو
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Official Kerman Motor Resources (KMC & JAC) */}
                    <KermanMotorResourcesSection
                        car={car}
                        onSendVideos={(videoUrl) =>
                            setSendModalState({ open: true, mode: 'videos', videoUrl })
                        }
                    />

                    {/* Real Bama User Reviews, Scores & Pros/Cons */}
                    <BamaReviewsSection car={car} />

                    {/* Specs & Features */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                            <h3 className="flex items-center gap-2 text-sm font-black text-slate-800 dark:text-slate-100 mb-3">
                                <Wrench className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                                مشخصات فنی
                            </h3>
                            {specsList.length > 0 ? (
                                <ul className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                                    {specsList.map((item, idx) => (
                                        <li key={idx} className="flex items-start gap-2">
                                            <CheckCircle2 className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" />
                                            <span>{item}</span>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    مشخصات فنی این خودرو هنوز ثبت نشده است.
                                </p>
                            )}
                        </div>

                        <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                            <h3 className="flex items-center gap-2 text-sm font-black text-slate-800 dark:text-slate-100 mb-3">
                                <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                                امکانات و آپشن‌ها
                            </h3>
                            {featuresList.length > 0 ? (
                                <ul className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                                    {featuresList.map((item, idx) => (
                                        <li key={idx} className="flex items-start gap-2">
                                            <CheckCircle2 className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                                            <span>{item}</span>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    امکانات رفاهی این خودرو هنوز ثبت نشده است.
                                </p>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            <SendCatalogModal
                isOpen={sendModalState.open}
                car={car}
                isAuthenticated={isAuthenticated}
                dealershipName={dealershipName}
                initialMode={sendModalState.mode}
                preselectedVideoUrl={sendModalState.videoUrl}
                onClose={() => setSendModalState({ open: false, mode: 'catalog' })}
            />
        </div>
    );
};

export default PublicCarDetailModal;

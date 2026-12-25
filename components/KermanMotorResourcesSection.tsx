import React, { useState } from 'react';
import type { Car } from '../types';
import { findKermanMotorProduct, normalizeAparatUrl } from '../utils/kermanMotorResources';
import {
    BookOpen,
    ChevronDown,
    ChevronUp,
    ExternalLink,
    FileText,
    PlayCircle,
    Rotate3d,
    Share2,
    ShieldCheck,
    Video,
} from 'lucide-react';

interface KermanMotorResourcesSectionProps {
    car: Pick<Car, 'name' | 'brand'> | null | undefined;
    onSendVideos?: (videoUrl?: string) => void;
}

const KermanMotorResourcesSection: React.FC<KermanMotorResourcesSectionProps> = ({
    car,
    onSendVideos,
}) => {
    const product = findKermanMotorProduct(car);
    const [showAllVideos, setShowAllVideos] = useState(false);

    if (!product) return null;

    const hasAnyResource =
        product.catalogLinks.length > 0 ||
        product.manualLinks.length > 0 ||
        Boolean(product.view360Url) ||
        product.videoLinks.length > 0;

    if (!hasAnyResource) return null;

    const visibleVideos = showAllVideos ? product.videoLinks : product.videoLinks.slice(0, 4);

    return (
        <section className="rounded-2xl bg-gradient-to-br from-slate-50 via-white to-sky-50/70 dark:from-slate-800/80 dark:via-slate-900 dark:to-sky-950/30 border border-sky-200/80 dark:border-sky-800/60 p-4 sm:p-5 space-y-4">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-sky-600 text-white">
                        {product.brand}
                    </span>
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                        منابع رسمی کرمان موتور ({product.persianName})
                    </h3>
                </div>
                <a
                    href={product.productPageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline"
                >
                    <span>صفحه رسمی محصول</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                </a>
            </div>

            {/* Primary Resource Cards: Catalog, Manual/Warranty, 360 View */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {product.catalogLinks.map((cat, idx) => (
                    <a
                        key={`cat-${idx}`}
                        href={cat.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between gap-2.5 p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-sky-400 dark:hover:border-sky-500 hover:shadow-sm transition group"
                    >
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
                                <FileText className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                                <div className="text-xs font-black text-slate-800 dark:text-slate-100 truncate">
                                    {cat.label || 'کاتالوگ'}
                                </div>
                                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                    فایل رسمی PDF
                                </div>
                            </div>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-sky-600 shrink-0" />
                    </a>
                ))}

                {product.manualLinks.map((man, idx) => (
                    <a
                        key={`man-${idx}`}
                        href={man.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between gap-2.5 p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-emerald-400 dark:hover:border-emerald-500 hover:shadow-sm transition group"
                    >
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                                <BookOpen className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                                <div className="text-xs font-black text-slate-800 dark:text-slate-100 line-clamp-1">
                                    {man.label || 'دفترچه راهنمای استفاده، گارانتی و خدمات'}
                                </div>
                                <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                    <ShieldCheck className="w-3 h-3 text-emerald-500" />
                                    راهنما، گارانتی و خدمات
                                </div>
                            </div>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-600 shrink-0" />
                    </a>
                ))}

                {product.view360Url && (
                    <a
                        href={product.view360Url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between gap-2.5 p-3 rounded-xl bg-gradient-to-l from-indigo-600 to-sky-600 hover:from-indigo-500 hover:to-sky-500 text-white shadow-sm transition group"
                    >
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
                                <Rotate3d className="w-5 h-5" />
                            </div>
                            <div className="min-w-0">
                                <div className="text-xs font-black truncate">نمای ۳۶۰ درجه</div>
                                <div className="text-[10px] text-sky-100">بازدید تعاملی داخل و خارج</div>
                            </div>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-white/80 shrink-0" />
                    </a>
                )}
            </div>

            {/* Training Videos */}
            {product.videoLinks.length > 0 && (
                <div className="space-y-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-700/70">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="flex items-center gap-1.5 text-xs font-black text-slate-800 dark:text-slate-100">
                            <Video className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                            فیلم‌های آموزشی ({product.videoLinks.length.toLocaleString('fa-IR')} ویدیو)
                        </h4>
                        <div className="flex items-center gap-2">
                            {onSendVideos && (
                                <button
                                    type="button"
                                    onClick={() => onSendVideos()}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold shadow-sm transition cursor-pointer"
                                >
                                    <Share2 className="w-3.5 h-3.5" />
                                    ارسال فیلم‌ها برای مشتری
                                </button>
                            )}
                            {product.videoLinks.length > 4 && (
                                <button
                                    type="button"
                                    onClick={() => setShowAllVideos((v) => !v)}
                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:underline"
                                >
                                    {showAllVideos ? (
                                        <>
                                            نمایش کمتر <ChevronUp className="w-3.5 h-3.5" />
                                        </>
                                    ) : (
                                        <>
                                            نمایش همه ({product.videoLinks.length.toLocaleString('fa-IR')}) <ChevronDown className="w-3.5 h-3.5" />
                                        </>
                                    )}
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {visibleVideos.map((vid, idx) => (
                            <div
                                key={`vid-${idx}`}
                                className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-rose-400 dark:hover:border-rose-500 transition group"
                            >
                                <a
                                    href={normalizeAparatUrl(vid.url)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex items-center gap-2 min-w-0 flex-1"
                                >
                                    <PlayCircle className="w-4 h-4 text-rose-500 shrink-0 group-hover:scale-110 transition-transform" />
                                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 line-clamp-1 flex-1">
                                        {vid.title}
                                    </span>
                                    <ExternalLink className="w-3 h-3 text-slate-400 group-hover:text-rose-500 shrink-0" />
                                </a>
                                {onSendVideos && (
                                    <button
                                        type="button"
                                        onClick={() => onSendVideos(vid.url)}
                                        className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 transition shrink-0"
                                        title={`ارسال ویدیو «${vid.title}» برای مشتری`}
                                        aria-label={`ارسال ویدیو ${vid.title}`}
                                    >
                                        <Share2 className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </section>
    );
};

export default KermanMotorResourcesSection;

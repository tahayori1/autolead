import React, { useMemo, useState } from 'react';
import type { Car } from '../types';
import {
    findBamaReviewForCar,
    refreshBamaReviewLive,
} from '../utils/bamaReviews';
import type { BamaCarReviewRecord } from '../data/bamaReviewsCatalog';
import {
    Star,
    ThumbsUp,
    ThumbsDown,
    MessageSquare,
    ExternalLink,
    RefreshCw,
    ChevronDown,
    ChevronUp,
    TrendingUp,
    CheckCircle2,
    AlertTriangle,
} from 'lucide-react';

interface BamaReviewsSectionProps {
    car: Car;
    compact?: boolean;
}

const SCORE_LABELS: Array<{ key: keyof BamaCarReviewRecord['scores']; label: string }> = [
    { key: 'efficiency', label: 'مصرف و بازده' },
    { key: 'capabilities', label: 'قابلیت‌ها و آپشن' },
    { key: 'bodyDesign', label: 'طراحی ظاهری' },
    { key: 'interiorDesign', label: 'طراحی کابین' },
    { key: 'afterSales', label: 'خدمات پس از فروش' },
];

const BamaReviewsSection: React.FC<BamaReviewsSectionProps> = ({ car, compact = false }) => {
    const initialRecord = useMemo(() => findBamaReviewForCar(car), [car]);
    const [liveRecord, setLiveRecord] = useState<BamaCarReviewRecord | null>(null);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [refreshError, setRefreshError] = useState<string | null>(null);
    const [refreshOk, setRefreshOk] = useState(false);
    const [showAllReviews, setShowAllReviews] = useState(false);

    const record = liveRecord?.slug === initialRecord?.slug ? liveRecord : initialRecord;
    if (!record) return null;

    const visibleReviews = showAllReviews
        ? record.userReviews
        : record.userReviews.slice(0, compact ? 2 : 3);

    const handleLiveRefresh = async () => {
        if (isRefreshing) return;
        setIsRefreshing(true);
        setRefreshError(null);
        setRefreshOk(false);
        try {
            const fresh = await refreshBamaReviewLive(record.reviewUrl, {
                slug: record.slug,
                brandKey: record.brandKey,
                brandGroup: record.brandGroup,
                category: record.category,
                aliases: record.aliases,
            });
            setLiveRecord(fresh);
            setRefreshOk(true);
        } catch (err) {
            setRefreshError(
                err instanceof Error ? err.message : 'بروزرسانی زنده از باما انجام نشد.'
            );
        } finally {
            setIsRefreshing(false);
        }
    };

    return (
        <section className="rounded-2xl border border-amber-200/80 dark:border-amber-800/60 bg-gradient-to-br from-amber-50/70 via-white to-orange-50/40 dark:from-slate-800/80 dark:via-slate-900 dark:to-amber-950/20 p-4 sm:p-5 space-y-4">
            {/* Header */}
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white">
                            <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
                            بررسی و نظرات کاربران (باما)
                        </span>
                        {record.rating > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-xs font-black bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                                {record.rating.toLocaleString('fa-IR')} از ۵
                            </span>
                        )}
                        {record.finalScore > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                امتیاز تخصصی: {record.finalScore.toLocaleString('fa-IR')}/۱۰
                            </span>
                        )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        مدل مرجع: {record.fullName}
                        {record.yearRange ? ` • سال‌های عرضه: ${record.yearRange}` : ''}
                        {record.commentsCount > 0
                            ? ` • ${record.commentsCount.toLocaleString('fa-IR')} دیدگاه در باما`
                            : ''}
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                    <button
                        type="button"
                        onClick={handleLiveRefresh}
                        disabled={isRefreshing}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-bold transition disabled:opacity-60 cursor-pointer"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                        {isRefreshing ? 'در حال دریافت...' : 'بروزرسانی زنده'}
                    </button>
                    <a
                        href={record.reviewUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-400 text-[11px] font-bold transition"
                    >
                        <ExternalLink className="w-3.5 h-3.5" />
                        صفحه باما
                    </a>
                    {record.priceUrl && (
                        <a
                            href={record.priceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold hover:underline"
                        >
                            <TrendingUp className="w-3.5 h-3.5" />
                            قیمت روز
                        </a>
                    )}
                </div>
            </div>

            {refreshError && (
                <div className="text-[11px] text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl px-3 py-2">
                    {refreshError}
                </div>
            )}
            {refreshOk && (
                <div className="text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl px-3 py-2">
                    اطلاعات، تصاویر و نظرات کاربران این خودرو به‌صورت زنده از باما بروزرسانی شد.
                </div>
            )}

            {/* Category Scores */}
            {Object.values(record.scores).some((v) => v > 0) && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {SCORE_LABELS.map(({ key, label }) => {
                        const val = record.scores[key] || 0;
                        const pct = Math.max(0, Math.min(100, val * 10));
                        return (
                            <div
                                key={key}
                                className="rounded-xl bg-white/80 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700 p-2.5 space-y-1"
                            >
                                <div className="flex items-center justify-between gap-1 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                                    <span className="truncate">{label}</span>
                                    <span className="text-amber-700 dark:text-amber-400">
                                        {val.toLocaleString('fa-IR')}
                                    </span>
                                </div>
                                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                                    <div
                                        className="h-full rounded-full bg-amber-500"
                                        style={{ width: `${pct}%` }}
                                    />
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Pros & Cons */}
            {(record.pros.length > 0 || record.cons.length > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {record.pros.length > 0 && (
                        <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/60 p-3 space-y-1.5">
                            <div className="text-xs font-black text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                نقاط قوت
                            </div>
                            <ul className="space-y-1 text-[11px] text-emerald-900 dark:text-emerald-100 leading-relaxed">
                                {record.pros.map((item, idx) => (
                                    <li key={idx}>• {item}</li>
                                ))}
                            </ul>
                        </div>
                    )}
                    {record.cons.length > 0 && (
                        <div className="rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/60 p-3 space-y-1.5">
                            <div className="text-xs font-black text-rose-800 dark:text-rose-300 flex items-center gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                نقاط ضعف
                            </div>
                            <ul className="space-y-1 text-[11px] text-rose-900 dark:text-rose-100 leading-relaxed">
                                {record.cons.map((item, idx) => (
                                    <li key={idx}>• {item}</li>
                                ))}
                            </ul>
                        </div>
                    )}
                </div>
            )}

            {/* User Reviews */}
            {record.userReviews.length > 0 && (
                <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-black text-slate-800 dark:text-slate-100">
                        <span className="flex items-center gap-1.5">
                            <MessageSquare className="w-4 h-4 text-amber-600" />
                            دیدگاه‌های واقعی کاربران ({record.userReviews.length.toLocaleString('fa-IR')})
                        </span>
                        {record.userReviews.length > (compact ? 2 : 3) && (
                            <button
                                type="button"
                                onClick={() => setShowAllReviews((prev) => !prev)}
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                            >
                                {showAllReviews ? (
                                    <>
                                        نمایش کمتر <ChevronUp className="w-3.5 h-3.5" />
                                    </>
                                ) : (
                                    <>
                                        مشاهده همه <ChevronDown className="w-3.5 h-3.5" />
                                    </>
                                )}
                            </button>
                        )}
                    </div>

                    <div className="space-y-2">
                        {visibleReviews.map((review) => (
                            <article
                                key={review.id}
                                className="rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 p-3 space-y-1.5"
                            >
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                    <span className="font-bold text-slate-800 dark:text-slate-100">
                                        {review.author}
                                    </span>
                                    <div className="flex items-center gap-2 text-slate-400">
                                        {review.date && <span>{review.date}</span>}
                                        <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                                            <ThumbsUp className="w-3 h-3" />
                                            {review.likes.toLocaleString('fa-IR')}
                                        </span>
                                        {review.dislikes > 0 && (
                                            <span className="inline-flex items-center gap-0.5 text-rose-500">
                                                <ThumbsDown className="w-3 h-3" />
                                                {review.dislikes.toLocaleString('fa-IR')}
                                            </span>
                                        )}
                                    </div>
                                </div>
                                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                                    {review.comment}
                                </p>
                            </article>
                        ))}
                    </div>
                </div>
            )}
        </section>
    );
};

export default BamaReviewsSection;

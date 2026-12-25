import React, { useEffect, useMemo, useState } from 'react';
import {
    CheckCircle2,
    AlertCircle,
    Car,
    ClipboardCheck,
    Sun,
    Moon,
    Home,
    Loader2,
    Star,
} from 'lucide-react';
import { getPublicDealershipInfo, submitPublicSurveyJournal } from '../services/api';
import {
    DELIVERY_SURVEY_DIMENSIONS,
    type DeliverySurveyScores,
    calculateSurveyStats,
    decodeSurveyToken,
    formatDeliverySurveyJournalText,
    getSubmittedSurveyRecord,
    markSurveyTokenSubmitted,
    type SubmittedSurveyRecord,
} from '../utils/surveyLinks';

interface PublicSurveyPageProps {
    token: string;
    isDarkMode: boolean;
    onToggleTheme: () => void;
    onGoHome: () => void;
}

const SCORE_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const getScoreButtonStyle = (score: number, isSelected: boolean): string => {
    if (!isSelected) {
        return 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border-transparent';
    }
    if (score >= 9) return 'bg-emerald-600 text-white border-emerald-600 shadow-sm scale-105';
    if (score >= 7) return 'bg-sky-600 text-white border-sky-600 shadow-sm scale-105';
    if (score >= 5) return 'bg-amber-500 text-white border-amber-500 shadow-sm scale-105';
    return 'bg-rose-600 text-white border-rose-600 shadow-sm scale-105';
};

const PublicSurveyPage: React.FC<PublicSurveyPageProps> = ({
    token,
    isDarkMode,
    onToggleTheme,
    onGoHome,
}) => {
    const payload = useMemo(() => decodeSurveyToken(token), [token]);
    const [dealershipName, setDealershipName] = useState<string>(payload?.dn || '');
    const [scores, setScores] = useState<Partial<DeliverySurveyScores>>({});
    const [comment, setComment] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [submittedRecord, setSubmittedRecord] = useState<SubmittedSurveyRecord | null>(() =>
        payload ? getSubmittedSurveyRecord(payload.tid) : null
    );

    useEffect(() => {
        if (payload?.dn) {
            setDealershipName(payload.dn);
            return;
        }
        getPublicDealershipInfo()
            .then((info) => {
                if (info?.dealership_name) setDealershipName(info.dealership_name);
            })
            .catch(() => {
                // Silent fallback
            });
    }, [payload?.dn]);

    const answeredCount = useMemo(
        () =>
            DELIVERY_SURVEY_DIMENSIONS.filter(
                (dim) => typeof scores[dim.key] === 'number' && (scores[dim.key] as number) >= 1
            ).length,
        [scores]
    );

    const previewStats = useMemo(() => {
        const filledScores: DeliverySurveyScores = {
            q1Speed: scores.q1Speed || 0,
            q2Process: scores.q2Process || 0,
            q3Staff: scores.q3Staff || 0,
            q4Quality: scores.q4Quality || 0,
            q5Info: scores.q5Info || 0,
            q6Facilities: scores.q6Facilities || 0,
        };
        return calculateSurveyStats(filledScores);
    }, [scores]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!payload) return;

        if (answeredCount < DELIVERY_SURVEY_DIMENSIONS.length) {
            setError('لطفاً به همه ۶ سؤال نظرسنجی امتیاز (از ۱ تا ۱۰) بدهید.');
            return;
        }

        const completeScores: DeliverySurveyScores = {
            q1Speed: scores.q1Speed!,
            q2Process: scores.q2Process!,
            q3Staff: scores.q3Staff!,
            q4Quality: scores.q4Quality!,
            q5Info: scores.q5Info!,
            q6Facilities: scores.q6Facilities!,
        };

        const stats = calculateSurveyStats(completeScores);
        const content = formatDeliverySurveyJournalText({
            tokenId: payload.tid,
            scores: completeScores,
            comment,
            carModel: payload.car,
            customerName: payload.nm,
        });

        setSubmitting(true);
        setError(null);
        try {
            await submitPublicSurveyJournal({
                content,
                tokenId: payload.tid,
                userId: payload.uid,
                customerNumber: payload.ph,
                author: 'نظرسنجی آنلاین مشتری',
            });

            const record: SubmittedSurveyRecord = {
                tid: payload.tid,
                submittedAtIso: new Date().toISOString(),
                averageScore: stats.averageScore,
                csiPercentage: stats.csiPercentage,
                syncedToServer: true,
            };
            markSurveyTokenSubmitted(record);
            setSubmittedRecord(record);
        } catch (err: any) {
            setError(
                err?.message ||
                    'ثبت نظرسنجی در حال حاضر ممکن نشد. لطفاً اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.'
            );
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 font-vazir text-right flex flex-col">
            {/* Top Bar */}
            <header className="sticky top-0 z-20 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-800">
                <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
                            <ClipboardCheck className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                            <div className="text-sm font-black text-slate-900 dark:text-white truncate">
                                {dealershipName ? `نظرسنجی ${dealershipName}` : 'فرم نظرسنجی تحویل خودرو'}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                لینک اختصاصی مشتری • بدون نیاز به ورود
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={onToggleTheme}
                            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition"
                            aria-label="تغییر پوسته"
                        >
                            {isDarkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                        </button>
                        <button
                            type="button"
                            onClick={onGoHome}
                            className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 transition"
                        >
                            <Home className="w-4 h-4" />
                            صفحه اصلی
                        </button>
                    </div>
                </div>
            </header>

            <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-6 sm:py-10">
                {!payload ? (
                    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-4 shadow-sm">
                        <AlertCircle className="w-12 h-12 text-rose-500 mx-auto" />
                        <h1 className="text-lg font-black text-slate-900 dark:text-white">
                            لینک نظرسنجی نامعتبر است
                        </h1>
                        <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                            این لینک ممکن است ناقص کپی شده باشد. لطفاً از طریق پیامک ارسالی مجدداً باز کنید یا از نمایندگی لینک جدید دریافت نمایید.
                        </p>
                        <button
                            type="button"
                            onClick={onGoHome}
                            className="px-5 py-2.5 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-bold transition"
                        >
                            بازگشت به وب‌سایت نمایندگی
                        </button>
                    </div>
                ) : submittedRecord ? (
                    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-emerald-200 dark:border-emerald-900 p-8 text-center space-y-5 shadow-sm">
                        <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                            <CheckCircle2 className="w-9 h-9" />
                        </div>
                        <div className="space-y-2">
                            <h1 className="text-xl font-black text-slate-900 dark:text-white">
                                با سپاس فراوان از ثبت نظر شما
                            </h1>
                            <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                                {payload.nm ? `${payload.nm} گرامی، ` : ''}
                                امتیاز و دیدگاه ارزشمند شما با موفقیت ثبت شد و مستقیماً در ارزیابی کیفیت خدمات نمایندگی لحاظ می‌شود.
                            </p>
                        </div>

                        <div className="inline-flex items-center gap-4 px-6 py-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70">
                            <div>
                                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                    میانگین امتیاز
                                </div>
                                <div className="text-2xl font-black font-mono text-emerald-800 dark:text-emerald-200">
                                    {submittedRecord.averageScore.toFixed(1)} / 10
                                </div>
                            </div>
                            <div className="w-px h-10 bg-emerald-200 dark:bg-emerald-800" />
                            <div>
                                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                    شاخص رضایت (CSI)
                                </div>
                                <div className="text-2xl font-black font-mono text-emerald-800 dark:text-emerald-200">
                                    {submittedRecord.csiPercentage}٪
                                </div>
                            </div>
                        </div>

                        <div>
                            <button
                                type="button"
                                onClick={onGoHome}
                                className="px-6 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 text-sm font-black transition"
                            >
                                مشاهده وب‌سایت و کاتالوگ خودروها
                            </button>
                        </div>
                    </div>
                ) : (
                    <form onSubmit={handleSubmit} className="space-y-5">
                        {/* Greeting Card */}
                        <div className="bg-gradient-to-l from-teal-600 to-sky-600 rounded-3xl p-6 text-white shadow-md">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="space-y-1">
                                    <h1 className="text-lg sm:text-xl font-black">
                                        {payload.nm ? `${payload.nm} گرامی، سلام` : 'مشتری گرامی، سلام'}
                                    </h1>
                                    <p className="text-xs sm:text-sm text-white/90 leading-relaxed">
                                        لطفاً میزان رضایت خود از فرایند تحویل خودرو و خدمات ما را با امتیاز ۱ (کمترین) تا ۱۰ (بیشترین) ثبت کنید.
                                    </p>
                                </div>
                                {payload.car && (
                                    <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-white/15 backdrop-blur text-xs font-bold">
                                        <Car className="w-4 h-4" />
                                        {payload.car}
                                    </div>
                                )}
                            </div>
                            <div className="mt-4 pt-3 border-t border-white/20 flex items-center justify-between text-xs font-bold">
                                <span>
                                    تکمیل شده: {answeredCount.toLocaleString('fa-IR')} از{' '}
                                    {DELIVERY_SURVEY_DIMENSIONS.length.toLocaleString('fa-IR')} سؤال
                                </span>
                                {answeredCount > 0 && (
                                    <span className="inline-flex items-center gap-1">
                                        <Star className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
                                        میانگین فعلی: {previewStats.averageScore.toFixed(1)} از ۱۰ ({previewStats.csiPercentage}٪)
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* Questions */}
                        <div className="space-y-3.5">
                            {DELIVERY_SURVEY_DIMENSIONS.map((dim) => {
                                const selected = scores[dim.key];
                                return (
                                    <div
                                        key={dim.key}
                                        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-3"
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <h2 className="text-xs sm:text-sm font-black text-slate-800 dark:text-slate-100 leading-relaxed">
                                                {dim.label}
                                            </h2>
                                            {typeof selected === 'number' && (
                                                <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-black font-mono text-slate-800 dark:text-white shrink-0">
                                                    {selected} / 10
                                                </span>
                                            )}
                                        </div>

                                        <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5" dir="ltr">
                                            {SCORE_OPTIONS.map((num) => (
                                                <button
                                                    key={num}
                                                    type="button"
                                                    onClick={() => {
                                                        setScores((prev) => ({ ...prev, [dim.key]: num }));
                                                        setError(null);
                                                    }}
                                                    className={`h-10 rounded-xl border text-xs sm:text-sm font-black font-mono transition ${getScoreButtonStyle(
                                                        num,
                                                        selected === num
                                                    )}`}
                                                    aria-label={`${dim.shortLabel} امتیاز ${num}`}
                                                >
                                                    {num}
                                                </button>
                                            ))}
                                        </div>
                                        <div className="flex justify-between text-[10px] font-semibold text-slate-400">
                                            <span>خیلی راضی (۱۰)</span>
                                            <span>ناراضی (۱)</span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        {/* Optional Comment */}
                        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-2">
                            <label className="block text-xs sm:text-sm font-black text-slate-800 dark:text-slate-100">
                                پیشنهاد یا توضیح تکمیلی (اختیاری)
                            </label>
                            <textarea
                                rows={3}
                                placeholder="اگر نکته یا پیشنهادی برای بهبود خدمات ما دارید بنویسید..."
                                value={comment}
                                onChange={(e) => setComment(e.target.value)}
                                className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-teal-500"
                            />
                        </div>

                        {error && (
                            <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
                                <AlertCircle className="w-4 h-4 shrink-0" />
                                <span>{error}</span>
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={submitting}
                            className="w-full py-3.5 rounded-2xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-sm sm:text-base font-black inline-flex items-center justify-center gap-2 shadow-md transition"
                        >
                            {submitting ? (
                                <Loader2 className="w-5 h-5 animate-spin" />
                            ) : (
                                <CheckCircle2 className="w-5 h-5" />
                            )}
                            {submitting ? 'در حال ثبت پاسخ شما...' : 'ثبت نهایی نظرسنجی'}
                        </button>
                    </form>
                )}
            </main>
        </div>
    );
};

export default PublicSurveyPage;

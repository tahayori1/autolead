import React, { useMemo, useState } from 'react';
import {
    ResponsiveContainer,
    BarChart,
    Bar,
    Cell,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
} from 'recharts';
import {
    Clock,
    Moon,
    Sunrise,
    Sunset,
    Users,
    User as UserIcon,
    Calendar,
    Download,
    RefreshCw,
    Loader2,
    Sparkles,
    Flame,
    AlertCircle,
    PhoneCall,
    Award,
} from 'lucide-react';
import {
    HourlyBucketStat,
    PeriodHourlyAndOffHoursSummary,
    ResponderHourlyProfile,
    formatPercentFa,
} from '../utils/customerCallAnalytics';

interface PeakHoursAndOffHoursViewProps {
    summary: PeriodHourlyAndOffHoursSummary;
    totalDistinctPhonesInScope: number;
    loadedDistinctPhonesCount: number;
    isBatchLoading: boolean;
    batchProgress: { done: number; total: number };
    onLoadAllFilteredAnalytics?: () => void;
    onLoadPageAnalytics: () => void;
}

type HourlyMetric = 'calls' | 'talk';
type OffHoursSort = 'calls_desc' | 'talk_desc';

interface CustomHourlyTooltipProps {
    active?: boolean;
    payload?: Array<{ payload?: HourlyBucketStat & { displayValue?: number } }>;
    metric: HourlyMetric;
    onlyOffHours: boolean;
}

const CustomHourlyTooltip: React.FC<CustomHourlyTooltipProps> = ({
    active,
    payload,
    metric,
    onlyOffHours,
}) => {
    if (!active || !payload || payload.length === 0) return null;
    const item = payload[0]?.payload;
    if (!item) return null;

    const calls = onlyOffHours ? item.offHoursCalls : item.answeredCalls;
    const talkSec = onlyOffHours ? item.offHoursTalkSeconds : item.totalTalkSeconds;
    const mins = Math.floor(talkSec / 60);
    const secs = talkSec % 60;

    return (
        <div
            dir="rtl"
            className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg p-3 text-xs min-w-[200px]"
        >
            <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="font-black text-slate-800 dark:text-white">{item.rangeLabel}</span>
                {item.isOffHoursBucket && (
                    <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[10px] font-bold">
                        بازه خارج از وقت
                    </span>
                )}
            </div>
            <div className="space-y-1">
                <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-500 dark:text-slate-400">
                        {onlyOffHours ? 'تماس خارج از وقت:' : 'تعداد تماس پاسخ‌داده:'}
                    </span>
                    <span className="font-mono font-black text-indigo-700 dark:text-indigo-300">
                        {calls.toLocaleString('fa-IR')} تماس
                    </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-500 dark:text-slate-400">مدت مکالمه:</span>
                    <span className="font-mono font-black text-emerald-700 dark:text-emerald-300">
                        {mins.toLocaleString('fa-IR')} دقیقه و {secs.toLocaleString('fa-IR')} ثانیه
                    </span>
                </div>
                {!onlyOffHours && item.offHoursCalls > 0 && (
                    <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800 text-[10px] text-rose-600 dark:text-rose-400 font-bold">
                        <span>سهم خارج از وقت کاری:</span>
                        <span className="font-mono">{item.offHoursCalls.toLocaleString('fa-IR')} تماس</span>
                    </div>
                )}
            </div>
        </div>
    );
};

export const PeakHoursAndOffHoursView: React.FC<PeakHoursAndOffHoursViewProps> = ({
    summary,
    totalDistinctPhonesInScope,
    loadedDistinctPhonesCount,
    isBatchLoading,
    batchProgress,
    onLoadAllFilteredAnalytics,
    onLoadPageAnalytics,
}) => {
    const [selectedResponderKey, setSelectedResponderKey] = useState<string>('ALL');
    const [metric, setMetric] = useState<HourlyMetric>('calls');
    const [onlyOffHours, setOnlyOffHours] = useState<boolean>(false);
    const [offHoursSort, setOffHoursSort] = useState<OffHoursSort>('calls_desc');

    const unloadedPhonesCount = Math.max(0, totalDistinctPhonesInScope - loadedDistinctPhonesCount);

    const selectedResponder: ResponderHourlyProfile | null = useMemo(() => {
        if (selectedResponderKey === 'ALL') return null;
        return summary.responders.find((r) => r.mergeKey === selectedResponderKey) || null;
    }, [summary.responders, selectedResponderKey]);

    const activeHourlyBuckets = useMemo(() => {
        const source = selectedResponder ? selectedResponder.hourly : summary.hourlyDistribution;
        return source.map((b) => {
            const val = onlyOffHours
                ? metric === 'calls'
                    ? b.offHoursCalls
                    : Math.round((b.offHoursTalkSeconds / 60) * 10) / 10
                : metric === 'calls'
                ? b.answeredCalls
                : b.totalTalkMinutes;

            return {
                ...b,
                displayValue: val,
            };
        });
    }, [selectedResponder, summary.hourlyDistribution, metric, onlyOffHours]);

    const activePeakHourNumber = useMemo(() => {
        let bestHour: number | null = null;
        let bestVal = 0;
        activeHourlyBuckets.forEach((b) => {
            if (b.displayValue > bestVal) {
                bestVal = b.displayValue;
                bestHour = b.hour;
            }
        });
        return bestHour;
    }, [activeHourlyBuckets]);

    const sortedOffHoursResponders = useMemo(() => {
        const list = [...summary.offHoursRespondersRanking];
        if (offHoursSort === 'talk_desc') {
            return list.sort((a, b) =>
                b.offHoursTalkSeconds !== a.offHoursTalkSeconds
                    ? b.offHoursTalkSeconds - a.offHoursTalkSeconds
                    : b.offHoursCallsCount - a.offHoursCallsCount
            );
        }
        return list.sort((a, b) =>
            b.offHoursCallsCount !== a.offHoursCallsCount
                ? b.offHoursCallsCount - a.offHoursCallsCount
                : b.offHoursTalkSeconds - a.offHoursTalkSeconds
        );
    }, [summary.offHoursRespondersRanking, offHoursSort]);

    const handleExportCsv = () => {
        if (summary.responders.length === 0) return;

        const escapeCsv = (val: any) => {
            const s = val === null || val === undefined ? '' : String(val);
            if (s.includes(',') || s.includes('"') || s.includes('\n')) {
                return `"${s.replace(/"/g, '""')}"`;
            }
            return s;
        };

        const headers = [
            'پاسخ‌دهنده',
            'بازه زمانی',
            'کل تماس پاسخ‌داده',
            'مدت مکالمه کل',
            'شلوغ‌ترین ساعت (تعداد تماس)',
            'تعداد در ساعت شلوغی',
            'شلوغ‌ترین ساعت (مدت مکالمه)',
            'مدت در ساعت شلوغی',
            'تماس خارج از وقت (جمع)',
            'مدت خارج از وقت (جمع)',
            'قبل از ۰۸:۳۰ (تعداد)',
            'قبل از ۰۸:۳۰ (مدت)',
            'بعد از ۲۰:۰۰ (تعداد)',
            'بعد از ۲۰:۰۰ (مدت)',
        ];

        const lines = [
            headers.join(','),
            ...summary.responders.map((r) =>
                [
                    r.name,
                    summary.periodLabel,
                    r.totalAnsweredCalls,
                    r.totalTalkFormatted,
                    r.peakHourByCallsLabel,
                    r.peakHourByCallsCount,
                    r.peakHourByTalkLabel,
                    r.peakHourByTalkFormatted,
                    r.offHoursCallsCount,
                    r.offHoursTalkFormatted,
                    r.beforeWorkCallsCount,
                    r.beforeWorkTalkFormatted,
                    r.afterWorkCallsCount,
                    r.afterWorkTalkFormatted,
                ]
                    .map(escapeCsv)
                    .join(',')
            ),
        ];

        const blob = new Blob(['\uFEFF' + lines.join('\n')], {
            type: 'text/csv;charset=utf-8;',
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `voip_peak_hours_off_hours_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    return (
        <div className="space-y-4" dir="rtl">
            {/* Top Toolbar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3.5 rounded-xl bg-gradient-to-l from-indigo-50/90 via-violet-50/70 to-rose-50/60 dark:from-indigo-950/35 dark:via-slate-900 dark:to-rose-950/25 border border-indigo-200/80 dark:border-indigo-800/50">
                <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-black text-slate-800 dark:text-white">
                            <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                            <span>تحلیل ساعات شلوغی، پیک کاری روزانه و پاسخ‌گویی خارج از وقت</span>
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-white/90 dark:bg-slate-800 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-700">
                            بازه: {summary.periodLabel}
                        </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        شناسایی پرکارترین ساعات پاسخ‌گویی کل تیم، هر پاسخ‌دهنده و هر روز + کشف تماس‌های پاسخ‌داده‌شده قبل از ساعت ۰۸:۳۰ و بعد از ۲۰:۰۰ (
                        {loadedDistinctPhonesCount.toLocaleString('fa-IR')} از{' '}
                        {totalDistinctPhonesInScope.toLocaleString('fa-IR')} شماره بارگذاری شده).
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <label
                        className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-black border cursor-pointer select-none transition ${
                            onlyOffHours
                                ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                                : 'bg-white dark:bg-slate-800 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 hover:bg-rose-50'
                        }`}
                    >
                        <input
                            type="checkbox"
                            checked={onlyOffHours}
                            onChange={(e) => setOnlyOffHours(e.target.checked)}
                            className="sr-only"
                        />
                        <Moon className="w-3.5 h-3.5" />
                        <span>فقط خارج از وقت کاری (قبل ۸:۳۰ و بعد ۲۰)</span>
                    </label>

                    {onLoadAllFilteredAnalytics && unloadedPhonesCount > 0 && (
                        <button
                            type="button"
                            onClick={onLoadAllFilteredAnalytics}
                            disabled={isBatchLoading}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-60"
                        >
                            {isBatchLoading ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <Sparkles className="w-4 h-4" />
                            )}
                            <span>
                                {isBatchLoading
                                    ? `بارگذاری (${batchProgress.done.toLocaleString('fa-IR')} از ${batchProgress.total.toLocaleString('fa-IR')})...`
                                    : `دریافت آمار همه ${totalDistinctPhonesInScope.toLocaleString('fa-IR')} شماره`}
                            </span>
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={onLoadPageAnalytics}
                        disabled={isBatchLoading || totalDistinctPhonesInScope === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold transition disabled:opacity-60"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${isBatchLoading ? 'animate-spin' : ''}`} />
                        <span>بروزرسانی صفحه</span>
                    </button>

                    <button
                        type="button"
                        onClick={handleExportCsv}
                        disabled={summary.responders.length === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                    >
                        <Download className="w-3.5 h-3.5" />
                        <span>خروجی CSV</span>
                    </button>
                </div>
            </div>

            {summary.totalAnsweredCallsWithTime === 0 ? (
                <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2.5 bg-slate-50/60 dark:bg-slate-900/40">
                    <Clock className="w-9 h-9 text-indigo-400 mx-auto" />
                    <p className="text-sm font-black text-slate-700 dark:text-slate-200">
                        {loadedDistinctPhonesCount === 0
                            ? 'هنوز آمار مکالمات VoIP برای تحلیل ساعتی بارگذاری نشده است.'
                            : `در بازه «${summary.periodLabel}» تماس پاسخ‌داده‌شده با ساعت دقیق ثبت نشده است.`}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
                        برای مشاهده ساعت شلوغی کل بازه، ساعت اوج هر روز، و پاسخ‌گویی خارج از وقت کاری، ابتدا آمار مکالمات را دریافت کنید.
                    </p>
                </div>
            ) : (
                <>
                    {/* 3 Hero Insight Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {/* 1. Period Overall Peak Hour */}
                        <div className="rounded-2xl p-4 bg-gradient-to-br from-indigo-50 via-sky-50/70 to-white dark:from-indigo-950/60 dark:to-slate-900 border border-indigo-200 dark:border-indigo-800 shadow-sm">
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <div className="p-2 rounded-xl bg-indigo-600 text-white shadow-xs">
                                        <Flame className="w-5 h-5" />
                                    </div>
                                    <div>
                                        <span className="text-[11px] font-black text-indigo-700 dark:text-indigo-300">
                                            شلوغ‌ترین ساعت بازه ({summary.periodLabel})
                                        </span>
                                        <h4 className="text-base font-black text-slate-900 dark:text-white mt-0.5 font-mono">
                                            {summary.periodPeakHourByCalls?.rangeLabel || '-'}
                                        </h4>
                                    </div>
                                </div>
                                {summary.periodPeakHourByCalls && (
                                    <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[11px] font-black font-mono shrink-0">
                                        {summary.periodPeakHourByCalls.answeredCalls.toLocaleString('fa-IR')} تماس
                                    </span>
                                )}
                            </div>

                            {summary.topPeriodHours.length > 0 && (
                                <div className="mt-3 pt-2.5 border-t border-indigo-200/70 dark:border-indigo-800/60 flex flex-wrap gap-1.5">
                                    {summary.topPeriodHours.map((h, i) => (
                                        <span
                                            key={h.hour}
                                            className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-indigo-200/80 dark:border-indigo-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 font-mono"
                                        >
                                            {(i + 1).toLocaleString('fa-IR')}. {h.rangeLabel} ({h.answeredCalls.toLocaleString('fa-IR')})
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* 2. Most Off-Hours Answered Calls */}
                        <div className="rounded-2xl p-4 bg-gradient-to-br from-rose-50 via-orange-50/60 to-white dark:from-rose-950/50 dark:to-slate-900 border border-rose-200 dark:border-rose-800 shadow-sm">
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <div className="p-2 rounded-xl bg-rose-600 text-white shadow-xs">
                                        <Moon className="w-5 h-5" />
                                    </div>
                                    <div>
                                        <span className="text-[11px] font-black text-rose-700 dark:text-rose-300">
                                            بیشترین تماس خارج از وقت کاری
                                        </span>
                                        <h4 className="text-base font-black text-slate-900 dark:text-white mt-0.5">
                                            {summary.topOffHoursCallsResponder?.name || 'موردی ثبت نشده'}
                                        </h4>
                                    </div>
                                </div>
                                {summary.topOffHoursCallsResponder && (
                                    <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[11px] font-black font-mono shrink-0">
                                        {summary.topOffHoursCallsResponder.offHoursCallsCount.toLocaleString('fa-IR')} تماس
                                    </span>
                                )}
                            </div>

                            <div className="mt-3 pt-2.5 border-t border-rose-200/70 dark:border-rose-800/60 flex items-center justify-between gap-2 text-[11px]">
                                {summary.topOffHoursCallsResponder ? (
                                    <>
                                        <span className="text-slate-600 dark:text-slate-300 font-mono">
                                            قبل ۸:۳۰: {summary.topOffHoursCallsResponder.beforeWorkCallsCount.toLocaleString('fa-IR')} • بعد ۲۰: {summary.topOffHoursCallsResponder.afterWorkCallsCount.toLocaleString('fa-IR')}
                                        </span>
                                        <span className="font-black text-rose-700 dark:text-rose-300 font-mono">
                                            {formatPercentFa(summary.topOffHoursCallsResponder.offHoursShareOfTeamCallsPercent)} تیم
                                        </span>
                                    </>
                                ) : (
                                    <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                                        تمام تماس‌ها در ساعت کاری (۰۸:۳۰ تا ۲۰:۰۰) بوده‌اند.
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* 3. Longest Off-Hours Talk Duration */}
                        <div className="rounded-2xl p-4 bg-gradient-to-br from-amber-50 via-orange-50/50 to-white dark:from-amber-950/50 dark:to-slate-900 border border-amber-200 dark:border-amber-800 shadow-sm">
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <div className="p-2 rounded-xl bg-amber-600 text-white shadow-xs">
                                        <Clock className="w-5 h-5" />
                                    </div>
                                    <div>
                                        <span className="text-[11px] font-black text-amber-700 dark:text-amber-300">
                                            بیشترین مدت مکالمه خارج از وقت
                                        </span>
                                        <h4 className="text-base font-black text-slate-900 dark:text-white mt-0.5">
                                            {summary.topOffHoursTalkResponder?.name || 'موردی ثبت نشده'}
                                        </h4>
                                    </div>
                                </div>
                                {summary.topOffHoursTalkResponder && (
                                    <span className="px-2 py-0.5 rounded-full bg-amber-600 text-white text-[11px] font-black font-mono shrink-0">
                                        {formatPercentFa(summary.topOffHoursTalkResponder.offHoursShareOfTeamTalkPercent)} زمان
                                    </span>
                                )}
                            </div>

                            <div className="mt-3 pt-2.5 border-t border-amber-200/70 dark:border-amber-800/60 flex items-center justify-between gap-2 text-[11px]">
                                {summary.topOffHoursTalkResponder ? (
                                    <>
                                        <span className="font-black text-amber-800 dark:text-amber-200 font-mono">
                                            {summary.topOffHoursTalkResponder.offHoursTalkFormatted}
                                        </span>
                                        <span className="text-slate-500 dark:text-slate-400">
                                            از کل {summary.offHoursTotalTalkFormatted}
                                        </span>
                                    </>
                                ) : (
                                    <span className="text-slate-500 dark:text-slate-400">
                                        مدت مکالمه خارج از وقت: ۰ دقیقه
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* 24-Hour Distribution Chart (Team vs Individual Responder) */}
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 p-4 space-y-3 shadow-xs">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                            <div>
                                <h4 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                                    <Clock className="w-4 h-4 text-indigo-500" />
                                    <span>
                                        توزیع ساعتی تماس‌ها (۰۰:۰۰ تا ۲۳:۰۰) —{' '}
                                        {selectedResponder ? selectedResponder.name : 'کل پاسخ‌دهندگان'}
                                    </span>
                                    {onlyOffHours && (
                                        <span className="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[10px] font-black">
                                            حالت فقط خارج از وقت کاری
                                        </span>
                                    )}
                                </h4>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                    میله بنفش/زرد نشان‌دهنده شلوغ‌ترین ساعت است؛ ساعات پیش از ۰۸:۳۰ و پس از ۲۰:۰۰ با رنگ متمایز مشخص شده‌اند.
                                </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                                    <button
                                        type="button"
                                        onClick={() => setMetric('calls')}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                                            metric === 'calls'
                                                ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                                                : 'text-slate-600 dark:text-slate-300'
                                        }`}
                                    >
                                        تعداد تماس
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setMetric('talk')}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                                            metric === 'talk'
                                                ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
                                                : 'text-slate-600 dark:text-slate-300'
                                        }`}
                                    >
                                        مدت مکالمه (دقیقه)
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* Responder Selector Pills */}
                        <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                            <button
                                type="button"
                                onClick={() => setSelectedResponderKey('ALL')}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-black border transition ${
                                    selectedResponderKey === 'ALL'
                                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                                }`}
                            >
                                <Users className="w-3.5 h-3.5" />
                                <span>کل پاسخ‌دهندگان</span>
                            </button>
                            {summary.responders.map((r) => {
                                const isActive = selectedResponderKey === r.mergeKey;
                                return (
                                    <button
                                        key={r.mergeKey}
                                        type="button"
                                        onClick={() => setSelectedResponderKey(r.mergeKey)}
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                                            isActive
                                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                                        }`}
                                    >
                                        <UserIcon className="w-3 h-3" />
                                        <span>{r.name}</span>
                                        <span
                                            className={`text-[10px] font-mono ${
                                                isActive ? 'text-indigo-100' : 'text-slate-400'
                                            }`}
                                        >
                                            ({r.peakHourByCalls !== null ? `${r.peakHourByCalls}:00` : '-'})
                                        </span>
                                    </button>
                                );
                            })}
                        </div>

                        {/* 24-Hour Recharts BarChart */}
                        <div dir="ltr" className="w-full h-[260px] sm:h-[290px]">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart
                                    data={activeHourlyBuckets}
                                    margin={{ top: 10, right: 12, left: 4, bottom: 6 }}
                                >
                                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.22} />
                                    <XAxis
                                        dataKey="hourLabel"
                                        tick={{ fontSize: 10, fill: '#64748b' }}
                                        interval={0}
                                    />
                                    <YAxis
                                        tick={{ fontSize: 11, fill: '#64748b' }}
                                        width={40}
                                        allowDecimals={metric === 'talk'}
                                    />
                                    <Tooltip
                                        content={
                                            <CustomHourlyTooltip
                                                metric={metric}
                                                onlyOffHours={onlyOffHours}
                                            />
                                        }
                                    />
                                    <Bar dataKey="displayValue" radius={[5, 5, 0, 0]}>
                                        {activeHourlyBuckets.map((entry) => {
                                            const isPeak = activePeakHourNumber === entry.hour;
                                            let fill = selectedResponder
                                                ? selectedResponder.color
                                                : '#0ea5e9';
                                            if (entry.isOffHoursBucket) {
                                                fill = isPeak ? '#e11d48' : '#fb7185';
                                            } else if (isPeak) {
                                                fill = '#6366f1';
                                            }
                                            return <Cell key={`cell-${entry.hour}`} fill={fill} />;
                                        })}
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </div>

                    {/* Two-Column Breakdown: Per-Responder Peak Hours + Per-Day Peak Hours */}
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                        {/* Per-Responder Peak Hours Table */}
                        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 overflow-hidden">
                            <div className="px-4 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-800 dark:text-white">
                                    <Award className="w-4 h-4 text-indigo-500" />
                                    <span>ساعات اوج پاسخ‌گویی به تفکیک هر پاسخ‌دهنده</span>
                                </span>
                                <span className="text-[10px] text-slate-400">
                                    {summary.responders.length.toLocaleString('fa-IR')} نفر
                                </span>
                            </div>
                            <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
                                <table className="w-full text-xs text-right">
                                    <thead className="bg-slate-50/90 dark:bg-slate-900/90 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700 sticky top-0">
                                        <tr>
                                            <th className="py-2.5 px-3 font-black">پاسخ‌دهنده</th>
                                            <th className="py-2.5 px-3 font-black">شلوغ‌ترین ساعت (تماس)</th>
                                            <th className="py-2.5 px-3 font-black">شلوغ‌ترین ساعت (زمان)</th>
                                            <th className="py-2.5 px-3 font-black">ساعات پرتکرار</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {summary.responders.map((r) => (
                                            <tr
                                                key={r.mergeKey}
                                                onClick={() => setSelectedResponderKey(r.mergeKey)}
                                                className={`cursor-pointer hover:bg-indigo-50/40 dark:hover:bg-indigo-950/20 ${
                                                    selectedResponderKey === r.mergeKey
                                                        ? 'bg-indigo-50/60 dark:bg-indigo-950/30'
                                                        : ''
                                                }`}
                                            >
                                                <td className="py-2.5 px-3 whitespace-nowrap">
                                                    <div className="font-black text-slate-800 dark:text-white">
                                                        {r.name}
                                                    </div>
                                                    <div className="text-[10px] text-slate-400 font-mono">
                                                        {r.totalAnsweredCalls.toLocaleString('fa-IR')} تماس • {r.totalTalkFormatted}
                                                    </div>
                                                </td>
                                                <td className="py-2.5 px-3 whitespace-nowrap">
                                                    <div className="font-bold text-indigo-700 dark:text-indigo-300 font-mono">
                                                        {r.peakHourByCallsLabel}
                                                    </div>
                                                    <div className="text-[10px] text-slate-500 font-mono">
                                                        {r.peakHourByCallsCount.toLocaleString('fa-IR')} تماس
                                                    </div>
                                                </td>
                                                <td className="py-2.5 px-3 whitespace-nowrap">
                                                    <div className="font-bold text-emerald-700 dark:text-emerald-300 font-mono">
                                                        {r.peakHourByTalkLabel}
                                                    </div>
                                                    <div className="text-[10px] text-slate-500 font-mono">
                                                        {r.peakHourByTalkFormatted}
                                                    </div>
                                                </td>
                                                <td className="py-2.5 px-3">
                                                    <div className="flex flex-wrap gap-1">
                                                        {r.topHours.map((th) => (
                                                            <span
                                                                key={th.hour}
                                                                className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10px] font-mono"
                                                            >
                                                                {th.hour.toString().padStart(2, '0')} ({formatPercentFa(th.sharePercent)})
                                                            </span>
                                                        ))}
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* Daily Peak Hours Table */}
                        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 overflow-hidden">
                            <div className="px-4 py-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-800 dark:text-white">
                                    <Calendar className="w-4 h-4 text-sky-500" />
                                    <span>ساعت شلوغی هر روز در بازه انتخابی</span>
                                </span>
                                <span className="text-[10px] text-slate-400">
                                    {summary.dailyPeakHours.length.toLocaleString('fa-IR')} روز فعال
                                </span>
                            </div>
                            <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
                                <table className="w-full text-xs text-right">
                                    <thead className="bg-slate-50/90 dark:bg-slate-900/90 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700 sticky top-0">
                                        <tr>
                                            <th className="py-2.5 px-3 font-black">تاریخ</th>
                                            <th className="py-2.5 px-3 font-black">ساعت شلوغی روز</th>
                                            <th className="py-2.5 px-3 font-black">پاسخ‌دهنده فعال پیک</th>
                                            <th className="py-2.5 px-3 font-black text-center">خارج از وقت</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {summary.dailyPeakHours.map((d) => (
                                            <tr
                                                key={d.dateKey}
                                                className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                                            >
                                                <td className="py-2.5 px-3 whitespace-nowrap">
                                                    <div className="font-black text-slate-800 dark:text-white font-mono">
                                                        {d.fullDateLabel}
                                                    </div>
                                                    <div className="text-[10px] text-slate-400">
                                                        {d.weekdayLabel} • کل: {d.totalAnsweredCalls.toLocaleString('fa-IR')} تماس
                                                    </div>
                                                </td>
                                                <td className="py-2.5 px-3 whitespace-nowrap">
                                                    <div className="font-bold text-sky-700 dark:text-sky-300 font-mono">
                                                        {d.peakHourRangeLabel}
                                                    </div>
                                                    <div className="text-[10px] text-slate-500 font-mono">
                                                        {d.peakHourCalls.toLocaleString('fa-IR')} تماس • {d.peakHourTalkFormatted}
                                                    </div>
                                                </td>
                                                <td className="py-2.5 px-3 whitespace-nowrap">
                                                    {d.topResponderAtPeak ? (
                                                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold">
                                                            {d.topResponderAtPeak}
                                                        </span>
                                                    ) : (
                                                        <span className="text-slate-400">-</span>
                                                    )}
                                                </td>
                                                <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                                    {d.offHoursCalls > 0 ? (
                                                        <span className="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[10px] font-black font-mono">
                                                            {d.offHoursCalls.toLocaleString('fa-IR')} تماس
                                                        </span>
                                                    ) : (
                                                        <span className="text-[10px] text-slate-400">۰</span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>

                    {/* Off-Hours Answering Detection Section (< 08:30 or >= 20:00) */}
                    <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/30 dark:bg-rose-950/10 p-4 space-y-4">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                            <div className="flex items-start gap-2.5">
                                <div className="p-2 rounded-xl bg-rose-600 text-white shrink-0">
                                    <AlertCircle className="w-5 h-5" />
                                </div>
                                <div>
                                    <h4 className="text-sm font-black text-slate-800 dark:text-white">
                                        گزارش پاسخ‌گویی خارج از وقت کاری (قبل از ۰۸:۳۰ صبح و بعد از ۲۰:۰۰ شب)
                                    </h4>
                                    <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                                        جمع کل در بازه: <strong className="font-mono">{summary.offHoursTotalCalls.toLocaleString('fa-IR')}</strong> تماس (
                                        {formatPercentFa(summary.offHoursCallsPercent)} از کل تماس‌ها) به مدت{' '}
                                        <strong className="font-mono">{summary.offHoursTotalTalkFormatted}</strong>
                                    </p>
                                </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100/90 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 font-bold border border-amber-200 dark:border-amber-800">
                                    <Sunrise className="w-3.5 h-3.5" />
                                    <span>قبل از ۰۸:۳۰: {summary.offHoursBeforeWorkCalls.toLocaleString('fa-IR')} تماس ({summary.offHoursBeforeWorkTalkFormatted})</span>
                                </span>
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-100/90 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 font-bold border border-indigo-200 dark:border-indigo-800">
                                    <Sunset className="w-3.5 h-3.5" />
                                    <span>بعد از ۲۰:۰۰: {summary.offHoursAfterWorkCalls.toLocaleString('fa-IR')} تماس ({summary.offHoursAfterWorkTalkFormatted})</span>
                                </span>
                            </div>
                        </div>

                        {sortedOffHoursResponders.length === 0 ? (
                            <div className="p-5 rounded-xl bg-white dark:bg-slate-900/60 border border-emerald-200 dark:border-emerald-800/60 text-center text-xs font-bold text-emerald-700 dark:text-emerald-300">
                                در بازه انتخاب‌شده هیچ تماس پاسخ‌داده‌شده‌ای قبل از ساعت ۰۸:۳۰ یا بعد از ساعت ۲۰:۰۰ ثبت نشده است.
                            </div>
                        ) : (
                            <div className="space-y-4">
                                {/* Sort toggle for Off-Hours Ranking */}
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5">
                                        <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                            رتبه‌بندی پاسخ‌دهندگان خارج از وقت:
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setOffHoursSort('calls_desc')}
                                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                                                offHoursSort === 'calls_desc'
                                                    ? 'bg-rose-600 text-white border-rose-600'
                                                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                            }`}
                                        >
                                            بیشترین تعداد تماس
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setOffHoursSort('talk_desc')}
                                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                                                offHoursSort === 'talk_desc'
                                                    ? 'bg-rose-600 text-white border-rose-600'
                                                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                            }`}
                                        >
                                            بیشترین مدت مکالمه
                                        </button>
                                    </div>
                                </div>

                                {/* Off-Hours Responder Leaderboard */}
                                <div className="overflow-x-auto rounded-xl border border-rose-200/80 dark:border-rose-800/60 bg-white dark:bg-slate-900">
                                    <table className="w-full text-xs text-right">
                                        <thead className="bg-rose-50/70 dark:bg-rose-950/40 text-slate-700 dark:text-slate-200 border-b border-rose-200/80 dark:border-rose-800/60">
                                            <tr>
                                                <th className="py-2.5 px-3 font-black text-center">رتبه</th>
                                                <th className="py-2.5 px-3 font-black">پاسخ‌دهنده</th>
                                                <th className="py-2.5 px-3 font-black">تعداد کل خارج از وقت</th>
                                                <th className="py-2.5 px-3 font-black">مدت مکالمه خارج از وقت</th>
                                                <th className="py-2.5 px-3 font-black">قبل از ۰۸:۳۰</th>
                                                <th className="py-2.5 px-3 font-black">بعد از ۲۰:۰۰</th>
                                                <th className="py-2.5 px-3 font-black text-center">سهم از تماس‌های فرد</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                            {sortedOffHoursResponders.map((r, idx) => (
                                                <tr key={r.mergeKey} className="hover:bg-rose-50/30 dark:hover:bg-rose-950/20">
                                                    <td className="py-2.5 px-3 text-center font-mono font-black text-rose-700 dark:text-rose-300">
                                                        {(idx + 1).toLocaleString('fa-IR')}
                                                    </td>
                                                    <td className="py-2.5 px-3 font-black text-slate-800 dark:text-white whitespace-nowrap">
                                                        {r.name}
                                                    </td>
                                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                                        <span className="font-mono font-black text-rose-700 dark:text-rose-300">
                                                            {r.offHoursCallsCount.toLocaleString('fa-IR')} تماس
                                                        </span>
                                                        <span className="text-[10px] text-slate-400 mr-1.5 font-mono">
                                                            ({formatPercentFa(r.offHoursShareOfTeamCallsPercent)} تیم)
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                                        <span className="font-mono font-black text-amber-700 dark:text-amber-300">
                                                            {r.offHoursTalkFormatted}
                                                        </span>
                                                        <span className="text-[10px] text-slate-400 mr-1.5 font-mono">
                                                            ({formatPercentFa(r.offHoursShareOfTeamTalkPercent)} زمان)
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-300">
                                                        {r.beforeWorkCallsCount.toLocaleString('fa-IR')} ({r.beforeWorkTalkFormatted})
                                                    </td>
                                                    <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-300">
                                                        {r.afterWorkCallsCount.toLocaleString('fa-IR')} ({r.afterWorkTalkFormatted})
                                                    </td>
                                                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-mono font-bold text-[10px]">
                                                            {formatPercentFa(r.offHoursCallsShareOfOwnPercent)}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>

                                {/* Recent Off-Hours Calls Log */}
                                {summary.recentOffHoursCalls.length > 0 && (
                                    <div className="rounded-xl border border-rose-200/70 dark:border-rose-800/50 bg-white dark:bg-slate-900 overflow-hidden">
                                        <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                                            <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-700 dark:text-slate-200">
                                                <PhoneCall className="w-3.5 h-3.5 text-rose-500" />
                                                <span>فهرست تماس‌های پاسخ‌داده‌شده خارج از وقت کاری ({summary.recentOffHoursCalls.length.toLocaleString('fa-IR')} مورد اخیر)</span>
                                            </span>
                                        </div>
                                        <div className="overflow-x-auto max-h-[260px] overflow-y-auto">
                                            <table className="w-full text-[11px] text-right">
                                                <thead className="bg-slate-50/90 dark:bg-slate-900/90 text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 sticky top-0">
                                                    <tr>
                                                        <th className="py-2 px-3 font-black">تاریخ و ساعت</th>
                                                        <th className="py-2 px-3 font-black">بازه</th>
                                                        <th className="py-2 px-3 font-black">پاسخ‌دهنده</th>
                                                        <th className="py-2 px-3 font-black">مشتری</th>
                                                        <th className="py-2 px-3 font-black">مدت مکالمه</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                    {summary.recentOffHoursCalls.map((ev) => (
                                                        <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                                            <td className="py-2 px-3 font-mono whitespace-nowrap text-slate-700 dark:text-slate-200">
                                                                {ev.fullDateLabel} • <strong>{ev.timeLabel}</strong>
                                                            </td>
                                                            <td className="py-2 px-3 whitespace-nowrap">
                                                                {ev.periodType === 'before_work' ? (
                                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold text-[10px]">
                                                                        <Sunrise className="w-3 h-3" />
                                                                        قبل از ۰۸:۳۰
                                                                    </span>
                                                                ) : (
                                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 font-bold text-[10px]">
                                                                        <Sunset className="w-3 h-3" />
                                                                        بعد از ۲۰:۰۰
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td className="py-2 px-3 font-bold text-slate-800 dark:text-white whitespace-nowrap">
                                                                {ev.responderName}
                                                            </td>
                                                            <td className="py-2 px-3 whitespace-nowrap">
                                                                <span className="text-slate-700 dark:text-slate-200">
                                                                    {ev.customerName}
                                                                </span>
                                                                <span className="text-slate-400 font-mono mr-1.5" dir="ltr">
                                                                    ({ev.customerPhone})
                                                                </span>
                                                            </td>
                                                            <td className="py-2 px-3 font-mono font-bold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                                                                {ev.durationFormatted}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </>
            )}
        </div>
    );
};

export default PeakHoursAndOffHoursView;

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
    Sun,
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
    Hourglass,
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
type TimeWindowFilter = 'all' | 'evening_shift' | 'final_hour' | 'off_hours';
type ShiftDetailTab = 'evening_shift' | 'final_hour' | 'off_hours';
type ShiftRankingSort = 'calls_desc' | 'talk_desc';

const TIME_WINDOW_OPTIONS: { value: TimeWindowFilter; label: string }[] = [
    { value: 'all', label: 'همه ساعات (۲۴ ساعته)' },
    { value: 'evening_shift', label: 'نوبت عصر (۱۷:۳۰ تا ۲۰:۰۰)' },
    { value: 'final_hour', label: 'ساعت پایانی (۱۹:۰۰ تا ۲۰:۰۰)' },
    { value: 'off_hours', label: 'خارج از وقت (قبل ۸:۳۰ و بعد ۲۰)' },
];

interface CustomHourlyTooltipProps {
    active?: boolean;
    payload?: Array<{ payload?: HourlyBucketStat & { displayValue?: number } }>;
    timeWindow: TimeWindowFilter;
}

const CustomHourlyTooltip: React.FC<CustomHourlyTooltipProps> = ({
    active,
    payload,
    timeWindow,
}) => {
    if (!active || !payload || payload.length === 0) return null;
    const item = payload[0]?.payload;
    if (!item) return null;

    let calls = item.answeredCalls;
    let talkSec = item.totalTalkSeconds;
    let callsLabel = 'تعداد تماس پاسخ‌داده:';

    if (timeWindow === 'off_hours') {
        calls = item.offHoursCalls;
        talkSec = item.offHoursTalkSeconds;
        callsLabel = 'تماس خارج از وقت:';
    } else if (timeWindow === 'evening_shift') {
        calls = item.eveningShiftCalls;
        talkSec = item.eveningShiftTalkSeconds;
        callsLabel = 'تماس نوبت عصر (۱۷:۳۰–۲۰):';
    } else if (timeWindow === 'final_hour') {
        calls = item.finalHourCalls;
        talkSec = item.finalHourTalkSeconds;
        callsLabel = 'تماس ساعت پایانی (۱۹–۲۰):';
    }

    const mins = Math.floor(talkSec / 60);
    const secs = talkSec % 60;

    return (
        <div
            dir="rtl"
            className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg p-3 text-xs min-w-[215px]"
        >
            <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="font-black text-slate-800 dark:text-white">{item.rangeLabel}</span>
                {item.isFinalHourBucket ? (
                    <span className="px-1.5 py-0.5 rounded bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300 text-[10px] font-bold">
                        ساعت پایانی + عصر
                    </span>
                ) : item.isEveningShiftBucket ? (
                    <span className="px-1.5 py-0.5 rounded bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300 text-[10px] font-bold">
                        نوبت عصر
                    </span>
                ) : item.isOffHoursBucket ? (
                    <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[10px] font-bold">
                        خارج از وقت
                    </span>
                ) : null}
            </div>
            <div className="space-y-1">
                <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-500 dark:text-slate-400">{callsLabel}</span>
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
                {timeWindow === 'all' && item.eveningShiftCalls > 0 && (
                    <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800 text-[10px] text-teal-600 dark:text-teal-400 font-bold">
                        <span>سهم نوبت عصر (۱۷:۳۰–۲۰):</span>
                        <span className="font-mono">{item.eveningShiftCalls.toLocaleString('fa-IR')} تماس</span>
                    </div>
                )}
                {timeWindow === 'all' && item.offHoursCalls > 0 && (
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
    const [timeWindow, setTimeWindow] = useState<TimeWindowFilter>('all');
    const [shiftDetailTab, setShiftDetailTab] = useState<ShiftDetailTab>('evening_shift');
    const [shiftSort, setShiftSort] = useState<ShiftRankingSort>('calls_desc');

    const unloadedPhonesCount = Math.max(0, totalDistinctPhonesInScope - loadedDistinctPhonesCount);

    const handleTimeWindowChange = (next: TimeWindowFilter) => {
        setTimeWindow(next);
        if (next !== 'all') {
            setShiftDetailTab(next);
        }
    };

    const selectedResponder: ResponderHourlyProfile | null = useMemo(() => {
        if (selectedResponderKey === 'ALL') return null;
        return summary.responders.find((r) => r.mergeKey === selectedResponderKey) || null;
    }, [summary.responders, selectedResponderKey]);

    const activeHourlyBuckets = useMemo(() => {
        const source = selectedResponder ? selectedResponder.hourly : summary.hourlyDistribution;
        return source.map((b) => {
            let val = 0;
            if (timeWindow === 'off_hours') {
                val =
                    metric === 'calls'
                        ? b.offHoursCalls
                        : Math.round((b.offHoursTalkSeconds / 60) * 10) / 10;
            } else if (timeWindow === 'evening_shift') {
                val =
                    metric === 'calls'
                        ? b.eveningShiftCalls
                        : Math.round((b.eveningShiftTalkSeconds / 60) * 10) / 10;
            } else if (timeWindow === 'final_hour') {
                val =
                    metric === 'calls'
                        ? b.finalHourCalls
                        : Math.round((b.finalHourTalkSeconds / 60) * 10) / 10;
            } else {
                val = metric === 'calls' ? b.answeredCalls : b.totalTalkMinutes;
            }

            return {
                ...b,
                displayValue: val,
            };
        });
    }, [selectedResponder, summary.hourlyDistribution, metric, timeWindow]);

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

    const activeShiftRanking = useMemo(() => {
        if (shiftDetailTab === 'evening_shift') {
            const list = [...summary.eveningShiftRespondersRanking];
            return shiftSort === 'talk_desc'
                ? list.sort((a, b) =>
                      b.eveningShiftTalkSeconds !== a.eveningShiftTalkSeconds
                          ? b.eveningShiftTalkSeconds - a.eveningShiftTalkSeconds
                          : b.eveningShiftCallsCount - a.eveningShiftCallsCount
                  )
                : list;
        }
        if (shiftDetailTab === 'final_hour') {
            const list = [...summary.finalHourRespondersRanking];
            return shiftSort === 'talk_desc'
                ? list.sort((a, b) =>
                      b.finalHourTalkSeconds !== a.finalHourTalkSeconds
                          ? b.finalHourTalkSeconds - a.finalHourTalkSeconds
                          : b.finalHourCallsCount - a.finalHourCallsCount
                  )
                : list;
        }
        const list = [...summary.offHoursRespondersRanking];
        return shiftSort === 'talk_desc'
            ? list.sort((a, b) =>
                  b.offHoursTalkSeconds !== a.offHoursTalkSeconds
                      ? b.offHoursTalkSeconds - a.offHoursTalkSeconds
                      : b.offHoursCallsCount - a.offHoursCallsCount
              )
            : list;
    }, [
        shiftDetailTab,
        shiftSort,
        summary.eveningShiftRespondersRanking,
        summary.finalHourRespondersRanking,
        summary.offHoursRespondersRanking,
    ]);

    const filteredEveningCalls = useMemo(() => {
        if (shiftDetailTab === 'final_hour') {
            return summary.recentEveningShiftCalls.filter((c) => c.isFinalHour);
        }
        return summary.recentEveningShiftCalls;
    }, [shiftDetailTab, summary.recentEveningShiftCalls]);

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
            'نوبت عصر ۱۷:۳۰ تا ۲۰ (تعداد)',
            'نوبت عصر ۱۷:۳۰ تا ۲۰ (مدت)',
            'ساعت پایانی ۱۹ تا ۲۰ (تعداد)',
            'ساعت پایانی ۱۹ تا ۲۰ (مدت)',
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
                    r.eveningShiftCallsCount,
                    r.eveningShiftTalkFormatted,
                    r.finalHourCallsCount,
                    r.finalHourTalkFormatted,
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
        link.download = `voip_peak_hours_shifts_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    return (
        <div className="space-y-4" dir="rtl">
            {/* Top Toolbar */}
            <div className="flex flex-col gap-3 p-3.5 rounded-xl bg-gradient-to-l from-indigo-50/90 via-teal-50/60 to-rose-50/60 dark:from-indigo-950/35 dark:via-slate-900 dark:to-rose-950/25 border border-indigo-200/80 dark:border-indigo-800/50">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-black text-slate-800 dark:text-white">
                                <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                                <span>تحلیل ساعات شلوغی، نوبت عصر (۱۷:۳۰ تا ۲۰)، ساعت پایانی (۱۹ تا ۲۰) و خارج از وقت</span>
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-white/90 dark:bg-slate-800 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-700">
                                بازه: {summary.periodLabel}
                            </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                            ساعت شلوغی کل بازه، هر روز و هر پاسخ‌دهنده + تحلیل دقیق نوبت عصر (۱۷:۳۰–۲۰:۰۰)، یک ساعت پایانی (۱۹:۰۰–۲۰:۰۰) و خارج از وقت (قبل ۸:۳۰ و بعد ۲۰) برای{' '}
                            {loadedDistinctPhonesCount.toLocaleString('fa-IR')} از{' '}
                            {totalDistinctPhonesInScope.toLocaleString('fa-IR')} شماره.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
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

                {/* Time-Window Filter Pills */}
                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-indigo-200/50 dark:border-indigo-800/40">
                    <span className="text-[11px] font-black text-slate-700 dark:text-slate-200 ml-1">
                        فیلتر بازه ساعتی:
                    </span>
                    {TIME_WINDOW_OPTIONS.map((opt) => {
                        const isActive = timeWindow === opt.value;
                        const activeColors =
                            opt.value === 'off_hours'
                                ? 'bg-rose-600 text-white border-rose-600'
                                : opt.value === 'evening_shift'
                                ? 'bg-teal-600 text-white border-teal-600'
                                : opt.value === 'final_hour'
                                ? 'bg-violet-600 text-white border-violet-600'
                                : 'bg-indigo-600 text-white border-indigo-600';
                        return (
                            <button
                                key={opt.value}
                                type="button"
                                onClick={() => handleTimeWindowChange(opt.value)}
                                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                                    isActive
                                        ? `${activeColors} shadow-xs`
                                        : 'bg-white/90 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                                }`}
                            >
                                {opt.label}
                            </button>
                        );
                    })}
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
                        برای مشاهده ساعت شلوغی، آمار نوبت عصر (۱۷:۳۰ تا ۲۰)، ساعت پایانی (۱۹ تا ۲۰) و خارج از وقت کاری، ابتدا آمار مکالمات را دریافت کنید.
                    </p>
                </div>
            ) : (
                <>
                    {/* 4 Hero Insight Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                        {/* 1. Period Overall Peak Hour */}
                        <div className="rounded-2xl p-4 bg-gradient-to-br from-indigo-50 via-sky-50/70 to-white dark:from-indigo-950/60 dark:to-slate-900 border border-indigo-200 dark:border-indigo-800 shadow-sm">
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <div className="p-2 rounded-xl bg-indigo-600 text-white shadow-xs">
                                        <Flame className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <span className="text-[11px] font-black text-indigo-700 dark:text-indigo-300">
                                            شلوغ‌ترین ساعت بازه
                                        </span>
                                        <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white mt-0.5 font-mono">
                                            {summary.periodPeakHourByCalls?.rangeLabel || '-'}
                                        </h4>
                                    </div>
                                </div>
                                {summary.periodPeakHourByCalls && (
                                    <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-black font-mono shrink-0">
                                        {summary.periodPeakHourByCalls.answeredCalls.toLocaleString('fa-IR')} تماس
                                    </span>
                                )}
                            </div>
                            {summary.topPeriodHours.length > 0 && (
                                <div className="mt-3 pt-2.5 border-t border-indigo-200/70 dark:border-indigo-800/60 flex flex-wrap gap-1">
                                    {summary.topPeriodHours.map((h, i) => (
                                        <span
                                            key={h.hour}
                                            className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-indigo-200/80 dark:border-indigo-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 font-mono"
                                        >
                                            {(i + 1).toLocaleString('fa-IR')}. {h.hourLabel} ({h.answeredCalls.toLocaleString('fa-IR')})
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* 2. Evening Shift (17:30 - 20:00) */}
                        <div
                            onClick={() => setShiftDetailTab('evening_shift')}
                            className="cursor-pointer rounded-2xl p-4 bg-gradient-to-br from-teal-50 via-emerald-50/60 to-white dark:from-teal-950/50 dark:to-slate-900 border border-teal-200 dark:border-teal-800 shadow-sm hover:border-teal-400 transition"
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <div className="p-2 rounded-xl bg-teal-600 text-white shadow-xs">
                                        <Sun className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <span className="text-[11px] font-black text-teal-700 dark:text-teal-300">
                                            نوبت عصر (۱۷:۳۰ تا ۲۰:۰۰)
                                        </span>
                                        <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white mt-0.5 font-mono">
                                            {summary.eveningShiftTotalCalls.toLocaleString('fa-IR')} تماس ({formatPercentFa(summary.eveningShiftCallsPercent)})
                                        </h4>
                                    </div>
                                </div>
                            </div>
                            <div className="mt-3 pt-2.5 border-t border-teal-200/70 dark:border-teal-800/60 text-[11px] space-y-0.5">
                                {summary.topEveningShiftCallsResponder ? (
                                    <>
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-slate-500 dark:text-slate-400">برتر تماس:</span>
                                            <span className="font-black text-teal-800 dark:text-teal-200 truncate">
                                                {summary.topEveningShiftCallsResponder.name} ({summary.topEveningShiftCallsResponder.eveningShiftCallsCount.toLocaleString('fa-IR')})
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-slate-500 dark:text-slate-400">مدت کل:</span>
                                            <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                                                {summary.eveningShiftTotalTalkFormatted}
                                            </span>
                                        </div>
                                    </>
                                ) : (
                                    <span className="text-slate-400">تماسی در نوبت عصر ثبت نشده است.</span>
                                )}
                            </div>
                        </div>

                        {/* 3. Final Working Hour (19:00 - 20:00) */}
                        <div
                            onClick={() => setShiftDetailTab('final_hour')}
                            className="cursor-pointer rounded-2xl p-4 bg-gradient-to-br from-violet-50 via-purple-50/60 to-white dark:from-violet-950/50 dark:to-slate-900 border border-violet-200 dark:border-violet-800 shadow-sm hover:border-violet-400 transition"
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <div className="p-2 rounded-xl bg-violet-600 text-white shadow-xs">
                                        <Hourglass className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <span className="text-[11px] font-black text-violet-700 dark:text-violet-300">
                                            ساعت پایانی (۱۹:۰۰ تا ۲۰:۰۰)
                                        </span>
                                        <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white mt-0.5 font-mono">
                                            {summary.finalHourTotalCalls.toLocaleString('fa-IR')} تماس ({formatPercentFa(summary.finalHourCallsPercent)})
                                        </h4>
                                    </div>
                                </div>
                            </div>
                            <div className="mt-3 pt-2.5 border-t border-violet-200/70 dark:border-violet-800/60 text-[11px] space-y-0.5">
                                {summary.topFinalHourCallsResponder ? (
                                    <>
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-slate-500 dark:text-slate-400">برتر تماس:</span>
                                            <span className="font-black text-violet-800 dark:text-violet-200 truncate">
                                                {summary.topFinalHourCallsResponder.name} ({summary.topFinalHourCallsResponder.finalHourCallsCount.toLocaleString('fa-IR')})
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-slate-500 dark:text-slate-400">مدت کل:</span>
                                            <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                                                {summary.finalHourTotalTalkFormatted}
                                            </span>
                                        </div>
                                    </>
                                ) : (
                                    <span className="text-slate-400">تماسی در ساعت پایانی ثبت نشده است.</span>
                                )}
                            </div>
                        </div>

                        {/* 4. Off-Hours (< 08:30 or >= 20:00) */}
                        <div
                            onClick={() => setShiftDetailTab('off_hours')}
                            className="cursor-pointer rounded-2xl p-4 bg-gradient-to-br from-rose-50 via-orange-50/60 to-white dark:from-rose-950/50 dark:to-slate-900 border border-rose-200 dark:border-rose-800 shadow-sm hover:border-rose-400 transition"
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <div className="p-2 rounded-xl bg-rose-600 text-white shadow-xs">
                                        <Moon className="w-4 h-4" />
                                    </div>
                                    <div>
                                        <span className="text-[11px] font-black text-rose-700 dark:text-rose-300">
                                            خارج از وقت (قبل ۸:۳۰ / بعد ۲۰)
                                        </span>
                                        <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white mt-0.5 font-mono">
                                            {summary.offHoursTotalCalls.toLocaleString('fa-IR')} تماس ({formatPercentFa(summary.offHoursCallsPercent)})
                                        </h4>
                                    </div>
                                </div>
                            </div>
                            <div className="mt-3 pt-2.5 border-t border-rose-200/70 dark:border-rose-800/60 text-[11px] space-y-0.5">
                                {summary.topOffHoursCallsResponder ? (
                                    <>
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-slate-500 dark:text-slate-400">بیشترین تماس:</span>
                                            <span className="font-black text-rose-800 dark:text-rose-200 truncate">
                                                {summary.topOffHoursCallsResponder.name} ({summary.topOffHoursCallsResponder.offHoursCallsCount.toLocaleString('fa-IR')})
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-slate-500 dark:text-slate-400">بیشترین مدت:</span>
                                            <span className="font-bold text-amber-700 dark:text-amber-300 truncate">
                                                {summary.topOffHoursTalkResponder?.name} ({summary.topOffHoursTalkResponder?.offHoursTalkFormatted})
                                            </span>
                                        </div>
                                    </>
                                ) : (
                                    <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                                        بدون تماس خارج از ساعت کاری
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* 24-Hour Distribution Chart (Team vs Individual Responder) */}
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 p-4 space-y-3 shadow-xs">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                            <div>
                                <h4 className="text-sm font-black text-slate-800 dark:text-white flex flex-wrap items-center gap-2">
                                    <Clock className="w-4 h-4 text-indigo-500" />
                                    <span>
                                        توزیع ساعتی تماس‌ها (۰۰:۰۰ تا ۲۳:۰۰) —{' '}
                                        {selectedResponder ? selectedResponder.name : 'کل پاسخ‌دهندگان'}
                                    </span>
                                    {timeWindow !== 'all' && (
                                        <span className="px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[10px] font-black">
                                            {TIME_WINDOW_OPTIONS.find((o) => o.value === timeWindow)?.label}
                                        </span>
                                    )}
                                </h4>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                    بازه سبز/فیروزه‌ای نشان‌دهنده نوبت عصر (۱۷:۳۰ تا ۲۰)، بنفش نشان‌دهنده ساعت پایانی (۱۹ تا ۲۰) و قرمز نشان‌دهنده خارج از وقت است.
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
                                    <Tooltip content={<CustomHourlyTooltip timeWindow={timeWindow} />} />
                                    <Bar dataKey="displayValue" radius={[5, 5, 0, 0]}>
                                        {activeHourlyBuckets.map((entry) => {
                                            const isPeak = activePeakHourNumber === entry.hour;
                                            let fill = selectedResponder
                                                ? selectedResponder.color
                                                : '#0ea5e9';
                                            if (entry.isFinalHourBucket) {
                                                fill = isPeak ? '#6d28d9' : '#8b5cf6';
                                            } else if (entry.isEveningShiftBucket) {
                                                fill = isPeak ? '#0f766e' : '#14b8a6';
                                            } else if (entry.isOffHoursBucket) {
                                                fill = isPeak ? '#e11d48' : '#fb7185';
                                            } else if (isPeak) {
                                                fill = '#4f46e5';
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
                                            <th className="py-2.5 px-3 font-black text-center">نوبت عصر</th>
                                            <th className="py-2.5 px-3 font-black text-center">ساعت ۱۹–۲۰</th>
                                            <th className="py-2.5 px-3 font-black text-center">خارج وقت</th>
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
                                                        {d.weekdayLabel} • کل: {d.totalAnsweredCalls.toLocaleString('fa-IR')}
                                                    </div>
                                                </td>
                                                <td className="py-2.5 px-3 whitespace-nowrap">
                                                    <div className="font-bold text-sky-700 dark:text-sky-300 font-mono">
                                                        {d.peakHourRangeLabel}
                                                    </div>
                                                    <div className="text-[10px] text-slate-500">
                                                        {d.peakHourCalls.toLocaleString('fa-IR')} تماس
                                                        {d.topResponderAtPeak ? ` • ${d.topResponderAtPeak}` : ''}
                                                    </div>
                                                </td>
                                                <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                                    {d.eveningShiftCalls > 0 ? (
                                                        <span className="px-2 py-0.5 rounded-full bg-teal-100 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 text-[10px] font-black font-mono">
                                                            {d.eveningShiftCalls.toLocaleString('fa-IR')}
                                                        </span>
                                                    ) : (
                                                        <span className="text-[10px] text-slate-400">۰</span>
                                                    )}
                                                </td>
                                                <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                                    {d.finalHourCalls > 0 ? (
                                                        <span className="px-2 py-0.5 rounded-full bg-violet-100 dark:bg-violet-950/60 text-violet-800 dark:text-violet-300 text-[10px] font-black font-mono">
                                                            {d.finalHourCalls.toLocaleString('fa-IR')}
                                                        </span>
                                                    ) : (
                                                        <span className="text-[10px] text-slate-400">۰</span>
                                                    )}
                                                </td>
                                                <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                                    {d.offHoursCalls > 0 ? (
                                                        <span className="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[10px] font-black font-mono">
                                                            {d.offHoursCalls.toLocaleString('fa-IR')}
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

                    {/* Unified Special Windows Section: Evening Shift (17:30-20), Final Hour (19-20), Off-Hours (<8:30 / >=20) */}
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40 p-4 space-y-4">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                            <div className="flex items-start gap-2.5">
                                <div
                                    className={`p-2 rounded-xl text-white shrink-0 ${
                                        shiftDetailTab === 'evening_shift'
                                            ? 'bg-teal-600'
                                            : shiftDetailTab === 'final_hour'
                                            ? 'bg-violet-600'
                                            : 'bg-rose-600'
                                    }`}
                                >
                                    {shiftDetailTab === 'evening_shift' ? (
                                        <Sun className="w-5 h-5" />
                                    ) : shiftDetailTab === 'final_hour' ? (
                                        <Hourglass className="w-5 h-5" />
                                    ) : (
                                        <AlertCircle className="w-5 h-5" />
                                    )}
                                </div>
                                <div>
                                    <h4 className="text-sm font-black text-slate-800 dark:text-white">
                                        {shiftDetailTab === 'evening_shift'
                                            ? 'تحلیل عملکرد نوبت عصر (۱۷:۳۰ تا ۲۰:۰۰)'
                                            : shiftDetailTab === 'final_hour'
                                            ? 'تحلیل دقیق یک ساعت پایانی کار (۱۹:۰۰ تا ۲۰:۰۰)'
                                            : 'گزارش پاسخ‌گویی خارج از وقت کاری (قبل از ۰۸:۳۰ و بعد از ۲۰:۰۰)'}
                                    </h4>
                                    <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                                        {shiftDetailTab === 'evening_shift' ? (
                                            <>
                                                جمع نوبت عصر: <strong className="font-mono">{summary.eveningShiftTotalCalls.toLocaleString('fa-IR')}</strong> تماس (
                                                {formatPercentFa(summary.eveningShiftCallsPercent)} از کل) • مدت:{' '}
                                                <strong className="font-mono">{summary.eveningShiftTotalTalkFormatted}</strong>
                                            </>
                                        ) : shiftDetailTab === 'final_hour' ? (
                                            <>
                                                جمع ساعت پایانی ۱۹–۲۰: <strong className="font-mono">{summary.finalHourTotalCalls.toLocaleString('fa-IR')}</strong> تماس (
                                                {formatPercentFa(summary.finalHourCallsPercent)} از کل) • مدت:{' '}
                                                <strong className="font-mono">{summary.finalHourTotalTalkFormatted}</strong>
                                            </>
                                        ) : (
                                            <>
                                                جمع خارج از وقت: <strong className="font-mono">{summary.offHoursTotalCalls.toLocaleString('fa-IR')}</strong> تماس (
                                                {formatPercentFa(summary.offHoursCallsPercent)} از کل) • مدت:{' '}
                                                <strong className="font-mono">{summary.offHoursTotalTalkFormatted}</strong>
                                            </>
                                        )}
                                    </p>
                                </div>
                            </div>

                            {/* Sub-tabs for Evening Shift / Final Hour / Off-Hours */}
                            <div className="flex flex-wrap items-center gap-1.5 bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                                <button
                                    type="button"
                                    onClick={() => setShiftDetailTab('evening_shift')}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition ${
                                        shiftDetailTab === 'evening_shift'
                                            ? 'bg-teal-600 text-white shadow-xs'
                                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    <Sun className="w-3.5 h-3.5" />
                                    <span>نوبت عصر (۱۷:۳۰ تا ۲۰)</span>
                                    <span className="font-mono text-[10px] opacity-90">
                                        ({summary.eveningShiftTotalCalls.toLocaleString('fa-IR')})
                                    </span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShiftDetailTab('final_hour')}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition ${
                                        shiftDetailTab === 'final_hour'
                                            ? 'bg-violet-600 text-white shadow-xs'
                                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    <Hourglass className="w-3.5 h-3.5" />
                                    <span>ساعت پایانی (۱۹ تا ۲۰)</span>
                                    <span className="font-mono text-[10px] opacity-90">
                                        ({summary.finalHourTotalCalls.toLocaleString('fa-IR')})
                                    </span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShiftDetailTab('off_hours')}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition ${
                                        shiftDetailTab === 'off_hours'
                                            ? 'bg-rose-600 text-white shadow-xs'
                                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    <Moon className="w-3.5 h-3.5" />
                                    <span>خارج از وقت (قبل ۸:۳۰ / بعد ۲۰)</span>
                                    <span className="font-mono text-[10px] opacity-90">
                                        ({summary.offHoursTotalCalls.toLocaleString('fa-IR')})
                                    </span>
                                </button>
                            </div>
                        </div>

                        {shiftDetailTab === 'off_hours' && (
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
                        )}

                        {activeShiftRanking.length === 0 ? (
                            <div className="p-5 rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 text-center text-xs font-bold text-slate-500 dark:text-slate-300">
                                در بازه انتخاب‌شده، تماس پاسخ‌داده‌شده‌ای در این بازه ساعتی ثبت نشده است.
                            </div>
                        ) : (
                            <div className="space-y-4">
                                {/* Sort toggle */}
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5">
                                        <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                            رتبه‌بندی پاسخ‌دهندگان:
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setShiftSort('calls_desc')}
                                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                                                shiftSort === 'calls_desc'
                                                    ? 'bg-slate-800 dark:bg-indigo-600 text-white border-slate-800 dark:border-indigo-600'
                                                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                            }`}
                                        >
                                            بیشترین تعداد تماس
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShiftSort('talk_desc')}
                                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                                                shiftSort === 'talk_desc'
                                                    ? 'bg-slate-800 dark:bg-indigo-600 text-white border-slate-800 dark:border-indigo-600'
                                                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                            }`}
                                        >
                                            بیشترین مدت مکالمه
                                        </button>
                                    </div>
                                </div>

                                {/* Ranking Table */}
                                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                                    <table className="w-full text-xs text-right">
                                        <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700">
                                            <tr>
                                                <th className="py-2.5 px-3 font-black text-center">رتبه</th>
                                                <th className="py-2.5 px-3 font-black">پاسخ‌دهنده</th>
                                                <th className="py-2.5 px-3 font-black">تعداد تماس و سهم تیم</th>
                                                <th className="py-2.5 px-3 font-black">مدت مکالمه و سهم زمان</th>
                                                {shiftDetailTab === 'evening_shift' && (
                                                    <>
                                                        <th className="py-2.5 px-3 font-black">۱۷:۳۰ تا ۱۹:۰۰</th>
                                                        <th className="py-2.5 px-3 font-black">ساعت پایانی ۱۹ تا ۲۰</th>
                                                    </>
                                                )}
                                                {shiftDetailTab === 'off_hours' && (
                                                    <>
                                                        <th className="py-2.5 px-3 font-black">قبل از ۰۸:۳۰</th>
                                                        <th className="py-2.5 px-3 font-black">بعد از ۲۰:۰۰</th>
                                                    </>
                                                )}
                                                <th className="py-2.5 px-3 font-black text-center">سهم از تماس‌های فرد</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                            {activeShiftRanking.map((r, idx) => {
                                                const callsCount =
                                                    shiftDetailTab === 'evening_shift'
                                                        ? r.eveningShiftCallsCount
                                                        : shiftDetailTab === 'final_hour'
                                                        ? r.finalHourCallsCount
                                                        : r.offHoursCallsCount;
                                                const teamCallsPct =
                                                    shiftDetailTab === 'evening_shift'
                                                        ? r.eveningShiftShareOfTeamCallsPercent
                                                        : shiftDetailTab === 'final_hour'
                                                        ? r.finalHourShareOfTeamCallsPercent
                                                        : r.offHoursShareOfTeamCallsPercent;
                                                const talkFmt =
                                                    shiftDetailTab === 'evening_shift'
                                                        ? r.eveningShiftTalkFormatted
                                                        : shiftDetailTab === 'final_hour'
                                                        ? r.finalHourTalkFormatted
                                                        : r.offHoursTalkFormatted;
                                                const teamTalkPct =
                                                    shiftDetailTab === 'evening_shift'
                                                        ? r.eveningShiftShareOfTeamTalkPercent
                                                        : shiftDetailTab === 'final_hour'
                                                        ? r.finalHourShareOfTeamTalkPercent
                                                        : r.offHoursShareOfTeamTalkPercent;
                                                const ownPct =
                                                    shiftDetailTab === 'evening_shift'
                                                        ? r.eveningShiftCallsShareOfOwnPercent
                                                        : shiftDetailTab === 'final_hour'
                                                        ? r.finalHourCallsShareOfOwnPercent
                                                        : r.offHoursCallsShareOfOwnPercent;

                                                return (
                                                    <tr key={r.mergeKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                                                        <td className="py-2.5 px-3 text-center font-mono font-black text-indigo-700 dark:text-indigo-300">
                                                            {(idx + 1).toLocaleString('fa-IR')}
                                                        </td>
                                                        <td className="py-2.5 px-3 font-black text-slate-800 dark:text-white whitespace-nowrap">
                                                            {r.name}
                                                        </td>
                                                        <td className="py-2.5 px-3 whitespace-nowrap">
                                                            <span className="font-mono font-black text-slate-900 dark:text-white">
                                                                {callsCount.toLocaleString('fa-IR')} تماس
                                                            </span>
                                                            <span className="text-[10px] text-slate-400 mr-1.5 font-mono">
                                                                ({formatPercentFa(teamCallsPct)} تیم)
                                                            </span>
                                                        </td>
                                                        <td className="py-2.5 px-3 whitespace-nowrap">
                                                            <span className="font-mono font-black text-emerald-700 dark:text-emerald-300">
                                                                {talkFmt}
                                                            </span>
                                                            <span className="text-[10px] text-slate-400 mr-1.5 font-mono">
                                                                ({formatPercentFa(teamTalkPct)} زمان)
                                                            </span>
                                                        </td>
                                                        {shiftDetailTab === 'evening_shift' && (
                                                            <>
                                                                <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-300">
                                                                    {r.earlyEveningCallsCount.toLocaleString('fa-IR')} ({r.earlyEveningTalkFormatted})
                                                                </td>
                                                                <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-violet-700 dark:text-violet-300 font-bold">
                                                                    {r.finalHourCallsCount.toLocaleString('fa-IR')} ({r.finalHourTalkFormatted})
                                                                </td>
                                                            </>
                                                        )}
                                                        {shiftDetailTab === 'off_hours' && (
                                                            <>
                                                                <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-300">
                                                                    {r.beforeWorkCallsCount.toLocaleString('fa-IR')} ({r.beforeWorkTalkFormatted})
                                                                </td>
                                                                <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-300">
                                                                    {r.afterWorkCallsCount.toLocaleString('fa-IR')} ({r.afterWorkTalkFormatted})
                                                                </td>
                                                            </>
                                                        )}
                                                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                                            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-mono font-bold text-[10px]">
                                                                {formatPercentFa(ownPct)}
                                                            </span>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>

                                {/* Recent Call Events for Selected Window */}
                                {shiftDetailTab === 'off_hours' && summary.recentOffHoursCalls.length > 0 && (
                                    <div className="rounded-xl border border-rose-200/70 dark:border-rose-800/50 bg-white dark:bg-slate-900 overflow-hidden">
                                        <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                                            <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-700 dark:text-slate-200">
                                                <PhoneCall className="w-3.5 h-3.5 text-rose-500" />
                                                <span>فهرست تماس‌های خارج از وقت کاری ({summary.recentOffHoursCalls.length.toLocaleString('fa-IR')} مورد اخیر)</span>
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
                                                                <span className="text-slate-700 dark:text-slate-200">{ev.customerName}</span>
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

                                {(shiftDetailTab === 'evening_shift' || shiftDetailTab === 'final_hour') &&
                                    filteredEveningCalls.length > 0 && (
                                        <div className="rounded-xl border border-teal-200/70 dark:border-teal-800/50 bg-white dark:bg-slate-900 overflow-hidden">
                                            <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                                                <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-700 dark:text-slate-200">
                                                    <PhoneCall className="w-3.5 h-3.5 text-teal-600" />
                                                    <span>
                                                        {shiftDetailTab === 'final_hour'
                                                            ? `فهرست تماس‌های ساعت پایانی ۱۹:۰۰ تا ۲۰:۰۰ (${filteredEveningCalls.length.toLocaleString('fa-IR')} مورد)`
                                                            : `فهرست تماس‌های نوبت عصر ۱۷:۳۰ تا ۲۰:۰۰ (${filteredEveningCalls.length.toLocaleString('fa-IR')} مورد)`}
                                                    </span>
                                                </span>
                                            </div>
                                            <div className="overflow-x-auto max-h-[260px] overflow-y-auto">
                                                <table className="w-full text-[11px] text-right">
                                                    <thead className="bg-slate-50/90 dark:bg-slate-900/90 text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 sticky top-0">
                                                        <tr>
                                                            <th className="py-2 px-3 font-black">تاریخ و ساعت</th>
                                                            <th className="py-2 px-3 font-black">زیربازه</th>
                                                            <th className="py-2 px-3 font-black">پاسخ‌دهنده</th>
                                                            <th className="py-2 px-3 font-black">مشتری</th>
                                                            <th className="py-2 px-3 font-black">مدت مکالمه</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                        {filteredEveningCalls.map((ev) => (
                                                            <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                                                <td className="py-2 px-3 font-mono whitespace-nowrap text-slate-700 dark:text-slate-200">
                                                                    {ev.fullDateLabel} • <strong>{ev.timeLabel}</strong>
                                                                </td>
                                                                <td className="py-2 px-3 whitespace-nowrap">
                                                                    {ev.isFinalHour ? (
                                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-violet-100 dark:bg-violet-950/60 text-violet-800 dark:text-violet-300 font-bold text-[10px]">
                                                                            <Hourglass className="w-3 h-3" />
                                                                            ساعت پایانی (۱۹–۲۰)
                                                                        </span>
                                                                    ) : (
                                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-100 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 font-bold text-[10px]">
                                                                            <Sun className="w-3 h-3" />
                                                                            ۱۷:۳۰ تا ۱۹:۰۰
                                                                        </span>
                                                                    )}
                                                                </td>
                                                                <td className="py-2 px-3 font-bold text-slate-800 dark:text-white whitespace-nowrap">
                                                                    {ev.responderName}
                                                                </td>
                                                                <td className="py-2 px-3 whitespace-nowrap">
                                                                    <span className="text-slate-700 dark:text-slate-200">{ev.customerName}</span>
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

import React, { useEffect, useMemo, useState } from 'react';
import {
    ResponsiveContainer,
    LineChart,
    Line,
    AreaChart,
    Area,
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ReferenceLine,
} from 'recharts';
import {
    TrendingUp,
    TrendingDown,
    Minus,
    LineChart as LineChartIcon,
    BarChart3,
    Users,
    User as UserIcon,
    CalendarRange,
    Award,
    Sparkles,
    LayoutGrid,
} from 'lucide-react';
import {
    CrmDatePreset,
    PeriodRespondersTrendSummary,
    ResponderTrendDirection,
    ResponderTrendSeriesItem,
    formatPercentFa,
} from '../utils/customerCallAnalytics';

type TrendDisplayMode = 'all_combined' | 'individual';
type TrendMetric = 'talk' | 'calls' | 'customers';
type ChartKind = 'line' | 'bar';

interface ResponderPerformanceTrendChartProps {
    trendSummary: PeriodRespondersTrendSummary;
    onSelectMultiDayPreset?: (preset: CrmDatePreset) => void;
}

const METRIC_LABELS: Record<TrendMetric, { label: string; unit: string; shortUnit: string }> = {
    talk: { label: 'زمان مکالمه (دقیقه)', unit: 'دقیقه', shortUnit: 'دقیقه' },
    calls: { label: 'تعداد تماس پاسخ‌داده', unit: 'تماس', shortUnit: 'تماس' },
    customers: { label: 'مشتری یکتا', unit: 'مشتری', shortUnit: 'نفر' },
};

const formatMetricValue = (val: number, metric: TrendMetric): string => {
    const safe = Number.isFinite(val) ? val : 0;
    const formatted = (Math.round(safe * 10) / 10).toLocaleString('fa-IR');
    return `${formatted} ${METRIC_LABELS[metric].shortUnit}`;
};

const getTrendBadgeConfig = (dir: ResponderTrendDirection, changePct: number) => {
    const absPct = Math.abs(Math.round(changePct * 10) / 10);
    if (dir === 'up') {
        return {
            icon: TrendingUp,
            text: `رشد +${formatPercentFa(absPct)}`,
            className:
                'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
        };
    }
    if (dir === 'down') {
        return {
            icon: TrendingDown,
            text: `افت -${formatPercentFa(absPct)}`,
            className:
                'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800',
        };
    }
    return {
        icon: Minus,
        text: 'روند پایدار',
        className:
            'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    };
};

interface CustomTrendTooltipProps {
    active?: boolean;
    payload?: Array<{
        name?: string;
        value?: number;
        color?: string;
        dataKey?: string;
        payload?: Record<string, any>;
    }>;
    metric: TrendMetric;
}

const CustomTrendTooltip: React.FC<CustomTrendTooltipProps> = ({ active, payload, metric }) => {
    if (!active || !payload || payload.length === 0) return null;
    const row = payload[0]?.payload || {};
    const fullDateLabel = row.fullDateLabel || row.dateLabel || '';
    const weekdayLabel = row.weekdayLabel || '';

    const sortedEntries = [...payload]
        .map((entry) => ({
            name: entry.name || '',
            value: Number(entry.value) || 0,
            color: entry.color || '#0ea5e9',
            dataKey: String(entry.dataKey || ''),
        }))
        .sort((a, b) => b.value - a.value);

    const nonZeroEntries = sortedEntries.filter((e) => e.value > 0);
    const displayEntries =
        nonZeroEntries.length > 0 ? nonZeroEntries.slice(0, 12) : sortedEntries.slice(0, 5);

    return (
        <div
            dir="rtl"
            className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg p-3 text-xs min-w-[210px] max-w-[290px]"
        >
            <div className="flex items-center justify-between gap-2 pb-1.5 mb-2 border-b border-slate-100 dark:border-slate-800">
                <span className="font-black text-slate-800 dark:text-white">{fullDateLabel}</span>
                {weekdayLabel && (
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        {weekdayLabel}
                    </span>
                )}
            </div>
            <div className="space-y-1.5">
                {displayEntries.map((item) => (
                    <div key={item.dataKey || item.name} className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-1.5 min-w-0">
                            <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: item.color }}
                            />
                            <span className="font-bold text-slate-700 dark:text-slate-200 truncate">
                                {item.name}
                            </span>
                        </div>
                        <span className="font-mono font-black text-slate-900 dark:text-white shrink-0">
                            {formatMetricValue(item.value, metric)}
                        </span>
                    </div>
                ))}
                {nonZeroEntries.length === 0 && (
                    <p className="text-[11px] text-slate-400">در این روز مکالمه پاسخ‌داده‌شده ثبت نشده است.</p>
                )}
            </div>
        </div>
    );
};

export const ResponderPerformanceTrendChart: React.FC<ResponderPerformanceTrendChartProps> = ({
    trendSummary,
    onSelectMultiDayPreset,
}) => {
    const [displayMode, setDisplayMode] = useState<TrendDisplayMode>('all_combined');
    const [metric, setMetric] = useState<TrendMetric>('talk');
    const [chartKind, setChartKind] = useState<ChartKind>('line');
    const [visibleSeriesIds, setVisibleSeriesIds] = useState<string[]>([]);
    const [selectedResponderKey, setSelectedResponderKey] = useState<string>('');

    // Initialize visible series (up to top 8) & selected individual responder whenever responders list changes
    useEffect(() => {
        const ids = trendSummary.responders.slice(0, 8).map((r) => r.seriesId);
        setVisibleSeriesIds(ids);

        if (trendSummary.responders.length > 0) {
            const stillExists = trendSummary.responders.some((r) => r.mergeKey === selectedResponderKey);
            if (!stillExists) {
                setSelectedResponderKey(trendSummary.responders[0].mergeKey);
            }
        } else {
            setSelectedResponderKey('');
        }
    }, [trendSummary.responders]);

    const visibleResponders = useMemo(() => {
        const set = new Set(visibleSeriesIds);
        const filtered = trendSummary.responders.filter((r) => set.has(r.seriesId));
        return filtered.length > 0 ? filtered : trendSummary.responders.slice(0, 6);
    }, [trendSummary.responders, visibleSeriesIds]);

    const selectedResponder: ResponderTrendSeriesItem | null = useMemo(() => {
        if (trendSummary.responders.length === 0) return null;
        return (
            trendSummary.responders.find((r) => r.mergeKey === selectedResponderKey) ||
            trendSummary.responders[0]
        );
    }, [trendSummary.responders, selectedResponderKey]);

    const metricPrefix = metric === 'talk' ? 'talk' : metric === 'calls' ? 'calls' : 'cust';

    const toggleSeriesVisibility = (seriesId: string) => {
        setVisibleSeriesIds((prev) => {
            if (prev.includes(seriesId)) {
                if (prev.length <= 1) return prev; // Keep at least 1 series visible
                return prev.filter((id) => id !== seriesId);
            }
            return [...prev, seriesId];
        });
    };

    const getResponderChange = (r: ResponderTrendSeriesItem) => {
        if (metric === 'calls') {
            return {
                pct: r.callsChangePercent,
                dir: r.callsTrendDirection,
                firstHalf: r.firstHalfAvgCalls,
                secondHalf: r.secondHalfAvgCalls,
            };
        }
        return {
            pct: r.talkChangePercent,
            dir: r.trendDirection,
            firstHalf: r.firstHalfAvgTalkMinutes,
            secondHalf: r.secondHalfAvgTalkMinutes,
        };
    };

    const getResponderDailyAverage = (r: ResponderTrendSeriesItem): number => {
        if (trendSummary.dayCount <= 0) return 0;
        if (metric === 'talk') {
            return Math.round((r.totalTalkMinutes / trendSummary.dayCount) * 10) / 10;
        }
        if (metric === 'calls') {
            return Math.round((r.totalCalls / trendSummary.dayCount) * 10) / 10;
        }
        return Math.round((r.uniqueCustomersCount / trendSummary.dayCount) * 10) / 10;
    };

    // Single-day notice when user picked Today, Yesterday, or a 1-day custom range
    if (trendSummary.isSingleCalendarDaySelection || !trendSummary.isMultiDayRange) {
        if (trendSummary.responders.length === 0 && !trendSummary.isSingleCalendarDaySelection) {
            return null;
        }
        return (
            <div
                className="rounded-2xl border border-dashed border-sky-300 dark:border-sky-800/70 bg-sky-50/50 dark:bg-sky-950/20 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                dir="rtl"
            >
                <div className="flex items-start gap-2.5">
                    <div className="p-2 rounded-xl bg-sky-100 dark:bg-sky-900/60 text-sky-600 dark:text-sky-400 shrink-0">
                        <CalendarRange className="w-5 h-5" />
                    </div>
                    <div>
                        <h4 className="text-xs sm:text-sm font-black text-slate-800 dark:text-white">
                            نمودار روند رشد و افت عملکرد پاسخ‌دهندگان (ویژه بازه‌های چندروزه)
                        </h4>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                            بازه فعلی ({trendSummary.periodLabel}) یک روزه است. برای بررسی نموداری رشد یا افت عملکرد به‌صورت تجمیعی یا تک‌به‌تک، یک بازه بیش از یک روز (مانند هفته اخیر یا ماه اخیر) انتخاب کنید.
                        </p>
                    </div>
                </div>

                {onSelectMultiDayPreset && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={() => onSelectMultiDayPreset('last_7_days')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs transition"
                        >
                            <TrendingUp className="w-3.5 h-3.5" />
                            <span>مشاهده روند ۷ روز اخیر</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => onSelectMultiDayPreset('last_30_days')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold transition"
                        >
                            <span>روند ۳۰ روز اخیر</span>
                        </button>
                    </div>
                )}
            </div>
        );
    }

    if (trendSummary.responders.length === 0 || trendSummary.days.length < 2) {
        return null;
    }

    return (
        <div
            className="rounded-2xl border border-indigo-200/80 dark:border-indigo-900/60 bg-white dark:bg-slate-900/60 p-4 space-y-4 shadow-sm"
            dir="rtl"
        >
            {/* Header & Controls */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-start gap-2.5">
                    <div className="p-2 rounded-xl bg-indigo-100 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 shrink-0">
                        <TrendingUp className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-black text-slate-800 dark:text-white">
                                نمودار روند رشد و افت عملکرد پاسخ‌دهندگان
                            </h4>
                            <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800 text-[10px] font-black">
                                {trendSummary.dayCount.toLocaleString('fa-IR')} روز ({trendSummary.periodLabel})
                            </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            روند روزانه پاسخ‌گویی و مقایسه نیمه دوم بازه نسبت به نیمه اول (برای تشخیص رشد یا افت عملکرد هر کارشناس)
                        </p>
                    </div>
                </div>

                {/* Display Mode + Metric + Chart Type */}
                <div className="flex flex-wrap items-center gap-2">
                    {/* Display Mode: All Combined vs Individual */}
                    <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                        <button
                            type="button"
                            onClick={() => setDisplayMode('all_combined')}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-black transition ${
                                displayMode === 'all_combined'
                                    ? 'bg-indigo-600 text-white shadow-xs'
                                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            <Users className="w-3.5 h-3.5" />
                            <span>همه افراد در یک نمودار</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setDisplayMode('individual')}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-black transition ${
                                displayMode === 'individual'
                                    ? 'bg-indigo-600 text-white shadow-xs'
                                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            <UserIcon className="w-3.5 h-3.5" />
                            <span>نمایش تک به تک</span>
                        </button>
                    </div>

                    {/* Metric Switcher */}
                    <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                        {(['talk', 'calls', 'customers'] as TrendMetric[]).map((m) => (
                            <button
                                key={m}
                                type="button"
                                onClick={() => setMetric(m)}
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${
                                    metric === m
                                        ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 shadow-xs'
                                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                                }`}
                            >
                                {m === 'talk' ? 'زمان مکالمه' : m === 'calls' ? 'تعداد تماس' : 'مشتری یکتا'}
                            </button>
                        ))}
                    </div>

                    {/* Chart Kind Switcher */}
                    <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                        <button
                            type="button"
                            onClick={() => setChartKind('line')}
                            className={`p-1.5 rounded-lg transition ${
                                chartKind === 'line'
                                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                                    : 'text-slate-500 hover:text-slate-800'
                            }`}
                            title="نمودار خطی"
                        >
                            <LineChartIcon className="w-4 h-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => setChartKind('bar')}
                            className={`p-1.5 rounded-lg transition ${
                                chartKind === 'bar'
                                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                                    : 'text-slate-500 hover:text-slate-800'
                            }`}
                            title="نمودار ستونی"
                        >
                            <BarChart3 className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            </div>

            {/* Growth & Decline Insight Strip */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Top Growth */}
                <div className="rounded-xl p-3 bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-800/60 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-2 rounded-lg bg-emerald-600 text-white shrink-0">
                            <TrendingUp className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                            <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 block">
                                بیشترین رشد در نیمه دوم بازه
                            </span>
                            {trendSummary.topGrowthResponder ? (
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xs sm:text-sm font-black text-slate-800 dark:text-white truncate">
                                        {trendSummary.topGrowthResponder.name}
                                    </span>
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                                        ({trendSummary.topGrowthResponder.firstHalfAvgTalkMinutes.toLocaleString('fa-IR')} ←{' '}
                                        {trendSummary.topGrowthResponder.secondHalfAvgTalkMinutes.toLocaleString('fa-IR')} دقیقه/روز)
                                    </span>
                                </div>
                            ) : (
                                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                                    در این بازه رشد چشمگیری ثبت نشده است
                                </span>
                            )}
                        </div>
                    </div>
                    {trendSummary.topGrowthResponder && (
                        <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-black font-mono shrink-0">
                            +{formatPercentFa(trendSummary.topGrowthResponder.talkChangePercent)}
                        </span>
                    )}
                </div>

                {/* Top Decline */}
                <div className="rounded-xl p-3 bg-rose-50/70 dark:bg-rose-950/25 border border-rose-200/80 dark:border-rose-800/60 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-2 rounded-lg bg-rose-600 text-white shrink-0">
                            <TrendingDown className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                            <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300 block">
                                بیشترین افت در نیمه دوم بازه
                            </span>
                            {trendSummary.topDeclineResponder ? (
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xs sm:text-sm font-black text-slate-800 dark:text-white truncate">
                                        {trendSummary.topDeclineResponder.name}
                                    </span>
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                                        ({trendSummary.topDeclineResponder.firstHalfAvgTalkMinutes.toLocaleString('fa-IR')} ←{' '}
                                        {trendSummary.topDeclineResponder.secondHalfAvgTalkMinutes.toLocaleString('fa-IR')} دقیقه/روز)
                                    </span>
                                </div>
                            ) : (
                                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                                    افت عملکردی در پاسخ‌دهندگان مشاهده نشد
                                </span>
                            )}
                        </div>
                    </div>
                    {trendSummary.topDeclineResponder && (
                        <span className="px-2.5 py-1 rounded-full bg-rose-600 text-white text-[11px] font-black font-mono shrink-0">
                            {formatPercentFa(trendSummary.topDeclineResponder.talkChangePercent)}
                        </span>
                    )}
                </div>
            </div>

            {displayMode === 'all_combined' ? (
                <div className="space-y-3">
                    {/* Interactive Responder Legend / Toggle Pills */}
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl border border-slate-200/70 dark:border-slate-700/70">
                        <div className="flex flex-wrap items-center gap-1.5">
                            {trendSummary.responders.map((r) => {
                                const isActive = visibleResponders.some((v) => v.seriesId === r.seriesId);
                                const ch = getResponderChange(r);
                                return (
                                    <button
                                        key={r.mergeKey}
                                        type="button"
                                        onClick={() => toggleSeriesVisibility(r.seriesId)}
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                                            isActive
                                                ? 'bg-white dark:bg-slate-900 text-slate-800 dark:text-white border-slate-300 dark:border-slate-600 shadow-2xs'
                                                : 'bg-transparent text-slate-400 border-slate-200/70 dark:border-slate-700/50 opacity-60 hover:opacity-100'
                                        }`}
                                    >
                                        <span
                                            className="w-2.5 h-2.5 rounded-full shrink-0"
                                            style={{ backgroundColor: r.color }}
                                        />
                                        <span>{r.name}</span>
                                        {ch.dir !== 'stable' && (
                                            <span
                                                className={`font-mono text-[10px] ${
                                                    ch.dir === 'up'
                                                        ? 'text-emerald-600 dark:text-emerald-400'
                                                        : 'text-rose-600 dark:text-rose-400'
                                                }`}
                                            >
                                                ({ch.pct > 0 ? '+' : ''}
                                                {formatPercentFa(ch.pct)})
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>

                        {trendSummary.responders.length > 4 && (
                            <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                    type="button"
                                    onClick={() =>
                                        setVisibleSeriesIds(trendSummary.responders.map((r) => r.seriesId))
                                    }
                                    className="px-2 py-1 rounded-md text-[10px] font-bold bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-50"
                                >
                                    انتخاب همه
                                </button>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setVisibleSeriesIds(
                                            trendSummary.responders.slice(0, 5).map((r) => r.seriesId)
                                        )
                                    }
                                    className="px-2 py-1 rounded-md text-[10px] font-bold bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100"
                                >
                                    ۵ نفر برتر
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Combined Multi-Responder Chart */}
                    <div dir="ltr" className="w-full h-[320px] sm:h-[360px]">
                        <ResponsiveContainer width="100%" height="100%">
                            {chartKind === 'line' ? (
                                <LineChart
                                    data={trendSummary.chartData}
                                    margin={{ top: 12, right: 18, left: 4, bottom: 8 }}
                                >
                                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.25} />
                                    <XAxis
                                        dataKey="dateLabel"
                                        tick={{ fontSize: 11, fill: '#64748b' }}
                                        tickMargin={8}
                                    />
                                    <YAxis
                                        tick={{ fontSize: 11, fill: '#64748b' }}
                                        width={44}
                                        allowDecimals={metric === 'talk'}
                                    />
                                    <Tooltip content={<CustomTrendTooltip metric={metric} />} />
                                    {visibleResponders.map((r) => (
                                        <Line
                                            key={r.seriesId}
                                            type="monotone"
                                            dataKey={`${metricPrefix}_${r.seriesId}`}
                                            name={r.name}
                                            stroke={r.color}
                                            strokeWidth={2.5}
                                            dot={{ r: 3.5, strokeWidth: 1.5, fill: '#ffffff' }}
                                            activeDot={{ r: 6 }}
                                        />
                                    ))}
                                </LineChart>
                            ) : (
                                <BarChart
                                    data={trendSummary.chartData}
                                    margin={{ top: 12, right: 18, left: 4, bottom: 8 }}
                                >
                                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.25} />
                                    <XAxis
                                        dataKey="dateLabel"
                                        tick={{ fontSize: 11, fill: '#64748b' }}
                                        tickMargin={8}
                                    />
                                    <YAxis
                                        tick={{ fontSize: 11, fill: '#64748b' }}
                                        width={44}
                                        allowDecimals={metric === 'talk'}
                                    />
                                    <Tooltip content={<CustomTrendTooltip metric={metric} />} />
                                    {visibleResponders.map((r) => (
                                        <Bar
                                            key={r.seriesId}
                                            dataKey={`${metricPrefix}_${r.seriesId}`}
                                            name={r.name}
                                            fill={r.color}
                                            radius={[4, 4, 0, 0]}
                                        />
                                    ))}
                                </BarChart>
                            )}
                        </ResponsiveContainer>
                    </div>
                </div>
            ) : (
                <div className="space-y-4">
                    {/* Individual Selector Pills */}
                    <div className="flex flex-wrap items-center gap-1.5 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl border border-slate-200/70 dark:border-slate-700/70">
                        <span className="text-[11px] font-black text-slate-600 dark:text-slate-300 ml-1">
                            انتخاب پاسخ‌دهنده:
                        </span>
                        {trendSummary.responders.map((r) => {
                            const isSelected = selectedResponder?.mergeKey === r.mergeKey;
                            const ch = getResponderChange(r);
                            return (
                                <button
                                    key={r.mergeKey}
                                    type="button"
                                    onClick={() => setSelectedResponderKey(r.mergeKey)}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                                        isSelected
                                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                                    }`}
                                >
                                    <span
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{ backgroundColor: isSelected ? '#ffffff' : r.color }}
                                    />
                                    <span>{r.name}</span>
                                    <span
                                        className={`text-[10px] font-mono ${
                                            isSelected
                                                ? 'text-indigo-100'
                                                : ch.dir === 'up'
                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                : ch.dir === 'down'
                                                ? 'text-rose-600 dark:text-rose-400'
                                                : 'text-slate-400'
                                        }`}
                                    >
                                        {ch.dir === 'up' ? '▲' : ch.dir === 'down' ? '▼' : '•'}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    {/* Focused Individual Responder Chart + Stats */}
                    {selectedResponder && (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 bg-slate-50/40 dark:bg-slate-950/30 space-y-3">
                            {(() => {
                                const ch = getResponderChange(selectedResponder);
                                const badge = getTrendBadgeConfig(ch.dir, ch.pct);
                                const BadgeIcon = badge.icon;
                                const dailyAvg = getResponderDailyAverage(selectedResponder);
                                const gradientId = `grad_${selectedResponder.seriesId}`;

                                return (
                                    <>
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                            <div className="flex items-center gap-2.5 flex-wrap">
                                                <span
                                                    className="w-3 h-3 rounded-full shrink-0"
                                                    style={{ backgroundColor: selectedResponder.color }}
                                                />
                                                <h5 className="text-sm font-black text-slate-800 dark:text-white">
                                                    عملکرد فردی: {selectedResponder.name}
                                                </h5>
                                                <span
                                                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black border ${badge.className}`}
                                                >
                                                    <BadgeIcon className="w-3.5 h-3.5" />
                                                    <span>{badge.text}</span>
                                                </span>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                                                <span>
                                                    کل بازه:{' '}
                                                    <strong className="font-mono text-slate-900 dark:text-white">
                                                        {selectedResponder.totalTalkFormatted}
                                                    </strong>{' '}
                                                    ({selectedResponder.totalCalls.toLocaleString('fa-IR')} تماس)
                                                </span>
                                                <span>
                                                    میانگین روزانه:{' '}
                                                    <strong className="font-mono text-indigo-700 dark:text-indigo-300">
                                                        {formatMetricValue(dailyAvg, metric)}
                                                    </strong>
                                                </span>
                                                {selectedResponder.peakDay && (
                                                    <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-bold">
                                                        <Award className="w-3.5 h-3.5" />
                                                        اوج: {selectedResponder.peakDay.fullDateLabel}
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        <div dir="ltr" className="w-full h-[260px] sm:h-[290px]">
                                            <ResponsiveContainer width="100%" height="100%">
                                                {chartKind === 'line' ? (
                                                    <AreaChart
                                                        data={trendSummary.chartData}
                                                        margin={{ top: 12, right: 18, left: 4, bottom: 6 }}
                                                    >
                                                        <defs>
                                                            <linearGradient
                                                                id={gradientId}
                                                                x1="0"
                                                                y1="0"
                                                                x2="0"
                                                                y2="1"
                                                            >
                                                                <stop
                                                                    offset="5%"
                                                                    stopColor={selectedResponder.color}
                                                                    stopOpacity={0.35}
                                                                />
                                                                <stop
                                                                    offset="95%"
                                                                    stopColor={selectedResponder.color}
                                                                    stopOpacity={0.02}
                                                                />
                                                            </linearGradient>
                                                        </defs>
                                                        <CartesianGrid
                                                            strokeDasharray="3 3"
                                                            stroke="#94a3b8"
                                                            opacity={0.25}
                                                        />
                                                        <XAxis
                                                            dataKey="dateLabel"
                                                            tick={{ fontSize: 11, fill: '#64748b' }}
                                                            tickMargin={8}
                                                        />
                                                        <YAxis
                                                            tick={{ fontSize: 11, fill: '#64748b' }}
                                                            width={44}
                                                            allowDecimals={metric === 'talk'}
                                                        />
                                                        <Tooltip content={<CustomTrendTooltip metric={metric} />} />
                                                        <ReferenceLine
                                                            y={dailyAvg}
                                                            stroke="#94a3b8"
                                                            strokeDasharray="4 4"
                                                        />
                                                        <Area
                                                            type="monotone"
                                                            dataKey={`${metricPrefix}_${selectedResponder.seriesId}`}
                                                            name={selectedResponder.name}
                                                            stroke={selectedResponder.color}
                                                            strokeWidth={3}
                                                            fill={`url(#${gradientId})`}
                                                            dot={{
                                                                r: 4,
                                                                strokeWidth: 2,
                                                                fill: '#ffffff',
                                                            }}
                                                            activeDot={{ r: 6.5 }}
                                                        />
                                                    </AreaChart>
                                                ) : (
                                                    <BarChart
                                                        data={trendSummary.chartData}
                                                        margin={{ top: 12, right: 18, left: 4, bottom: 6 }}
                                                    >
                                                        <CartesianGrid
                                                            strokeDasharray="3 3"
                                                            stroke="#94a3b8"
                                                            opacity={0.25}
                                                        />
                                                        <XAxis
                                                            dataKey="dateLabel"
                                                            tick={{ fontSize: 11, fill: '#64748b' }}
                                                            tickMargin={8}
                                                        />
                                                        <YAxis
                                                            tick={{ fontSize: 11, fill: '#64748b' }}
                                                            width={44}
                                                            allowDecimals={metric === 'talk'}
                                                        />
                                                        <Tooltip content={<CustomTrendTooltip metric={metric} />} />
                                                        <ReferenceLine
                                                            y={dailyAvg}
                                                            stroke="#94a3b8"
                                                            strokeDasharray="4 4"
                                                        />
                                                        <Bar
                                                            dataKey={`${metricPrefix}_${selectedResponder.seriesId}`}
                                                            name={selectedResponder.name}
                                                            fill={selectedResponder.color}
                                                            radius={[6, 6, 0, 0]}
                                                        />
                                                    </BarChart>
                                                )}
                                            </ResponsiveContainer>
                                        </div>
                                    </>
                                );
                            })()}
                        </div>
                    )}

                    {/* All Responders One-by-One Mini Chart Grid (Small Multiples) */}
                    <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 px-1">
                            <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-700 dark:text-slate-200">
                                <LayoutGrid className="w-4 h-4 text-indigo-500" />
                                <span>نمای تک‌به‌تک عملکرد همه پاسخ‌دهندگان ({trendSummary.responders.length.toLocaleString('fa-IR')} نفر)</span>
                            </span>
                            <span className="text-[10px] text-slate-400">
                                برای بزرگ‌نمایی روی هر کارت کلیک کنید
                            </span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                            {trendSummary.responders.map((r) => {
                                const ch = getResponderChange(r);
                                const badge = getTrendBadgeConfig(ch.dir, ch.pct);
                                const BadgeIcon = badge.icon;
                                const isFocused = selectedResponder?.mergeKey === r.mergeKey;
                                const miniGradId = `mini_grad_${r.seriesId}`;

                                return (
                                    <div
                                        key={r.mergeKey}
                                        onClick={() => setSelectedResponderKey(r.mergeKey)}
                                        role="button"
                                        tabIndex={0}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                setSelectedResponderKey(r.mergeKey);
                                            }
                                        }}
                                        className={`rounded-xl p-3 border transition cursor-pointer ${
                                            isFocused
                                                ? 'border-indigo-500 bg-indigo-50/30 dark:bg-indigo-950/25 ring-2 ring-indigo-500/20'
                                                : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/50 hover:border-indigo-300 dark:hover:border-indigo-700'
                                        }`}
                                    >
                                        <div className="flex items-start justify-between gap-2 mb-2">
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-1.5">
                                                    <span
                                                        className="w-2.5 h-2.5 rounded-full shrink-0"
                                                        style={{ backgroundColor: r.color }}
                                                    />
                                                    <span className="font-black text-xs text-slate-800 dark:text-white truncate">
                                                        {r.name}
                                                    </span>
                                                </div>
                                                <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                                                    {r.totalCalls.toLocaleString('fa-IR')} تماس • {r.totalTalkFormatted}
                                                </div>
                                            </div>
                                            <span
                                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border shrink-0 ${badge.className}`}
                                            >
                                                <BadgeIcon className="w-3 h-3" />
                                                <span>{badge.text}</span>
                                            </span>
                                        </div>

                                        <div dir="ltr" className="w-full h-[110px]">
                                            <ResponsiveContainer width="100%" height="100%">
                                                <AreaChart
                                                    data={trendSummary.chartData}
                                                    margin={{ top: 4, right: 4, left: -18, bottom: 0 }}
                                                >
                                                    <defs>
                                                        <linearGradient
                                                            id={miniGradId}
                                                            x1="0"
                                                            y1="0"
                                                            x2="0"
                                                            y2="1"
                                                        >
                                                            <stop
                                                                offset="5%"
                                                                stopColor={r.color}
                                                                stopOpacity={0.3}
                                                            />
                                                            <stop
                                                                offset="95%"
                                                                stopColor={r.color}
                                                                stopOpacity={0.02}
                                                            />
                                                        </linearGradient>
                                                    </defs>
                                                    <CartesianGrid
                                                        strokeDasharray="2 2"
                                                        stroke="#94a3b8"
                                                        opacity={0.18}
                                                    />
                                                    <XAxis
                                                        dataKey="dateLabel"
                                                        tick={{ fontSize: 9, fill: '#94a3b8' }}
                                                        interval="preserveStartEnd"
                                                    />
                                                    <YAxis
                                                        tick={{ fontSize: 9, fill: '#94a3b8' }}
                                                        width={34}
                                                        allowDecimals={metric === 'talk'}
                                                    />
                                                    <Tooltip content={<CustomTrendTooltip metric={metric} />} />
                                                    <Area
                                                        type="monotone"
                                                        dataKey={`${metricPrefix}_${r.seriesId}`}
                                                        name={r.name}
                                                        stroke={r.color}
                                                        strokeWidth={2}
                                                        fill={`url(#${miniGradId})`}
                                                        dot={{ r: 2.5, fill: r.color }}
                                                    />
                                                </AreaChart>
                                            </ResponsiveContainer>
                                        </div>

                                        <div className="flex items-center justify-between gap-2 pt-2 mt-1 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-500 dark:text-slate-400">
                                            <span>
                                                نیمه اول ← دوم:{' '}
                                                <strong className="font-mono text-slate-700 dark:text-slate-200">
                                                    {ch.firstHalf.toLocaleString('fa-IR')} ←{' '}
                                                    {ch.secondHalf.toLocaleString('fa-IR')}
                                                </strong>
                                            </span>
                                            <span>
                                                {r.activeDaysCount.toLocaleString('fa-IR')} روز فعال
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ResponderPerformanceTrendChart;

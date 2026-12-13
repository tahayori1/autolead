import React, { useMemo, useState } from 'react';
import {
    Trophy,
    Crown,
    Clock,
    PhoneCall,
    Users,
    Download,
    RefreshCw,
    Loader2,
    Sparkles,
    Edit3,
    Check,
    X,
    Award,
    TrendingUp,
    TrendingDown,
} from 'lucide-react';
import {
    CrmDatePreset,
    PeriodResponderRankingItem,
    PeriodRespondersAnalyticsSummary,
    PeriodRespondersTrendSummary,
    formatPercentFa,
    saveResponderAlias,
} from '../utils/customerCallAnalytics';
import ResponderPerformanceTrendChart from './ResponderPerformanceTrendChart';

export type PeriodResponderSortBy =
    | 'champion'
    | 'talk_desc'
    | 'calls_desc'
    | 'customers_desc'
    | 'longest_desc';

interface PeriodResponderChampionViewProps {
    summary: PeriodRespondersAnalyticsSummary;
    trendSummary?: PeriodRespondersTrendSummary;
    isBatchLoading: boolean;
    batchProgress: { done: number; total: number };
    onLoadAllFilteredAnalytics?: () => void;
    onLoadPageAnalytics: () => void;
    onAliasesChanged?: () => void;
    onSelectMultiDayPreset?: (preset: CrmDatePreset) => void;
}

const SORT_OPTIONS: { value: PeriodResponderSortBy; label: string }[] = [
    { value: 'champion', label: 'امتیاز قهرمانی (کل)' },
    { value: 'talk_desc', label: 'بیشترین زمان مکالمه' },
    { value: 'calls_desc', label: 'بیشترین تعداد تماس' },
    { value: 'customers_desc', label: 'بیشترین مشتری یکتا' },
    { value: 'longest_desc', label: 'طولانی‌ترین تک‌مکالمه' },
];

export const PeriodResponderChampionView: React.FC<PeriodResponderChampionViewProps> = ({
    summary,
    trendSummary,
    isBatchLoading,
    batchProgress,
    onLoadAllFilteredAnalytics,
    onLoadPageAnalytics,
    onAliasesChanged,
    onSelectMultiDayPreset,
}) => {
    const [sortBy, setSortBy] = useState<PeriodResponderSortBy>('champion');
    const [editingKey, setEditingKey] = useState<string | null>(null);
    const [editingName, setEditingName] = useState<string>('');

    const trendByKey = useMemo(() => {
        const map = new Map<string, NonNullable<PeriodRespondersTrendSummary['responders']>[number]>();
        trendSummary?.responders.forEach((r) => {
            map.set(r.key, r);
            if (r.isNameResolved && r.name) {
                map.set(`name:${r.name}`, r);
            }
        });
        return map;
    }, [trendSummary]);

    const sortedResponders = useMemo<PeriodResponderRankingItem[]>(() => {
        const list = [...summary.responders];
        switch (sortBy) {
            case 'talk_desc':
                return list.sort((a, b) =>
                    b.totalTalkSeconds !== a.totalTalkSeconds
                        ? b.totalTalkSeconds - a.totalTalkSeconds
                        : b.answeredCallsCount - a.answeredCallsCount
                );
            case 'calls_desc':
                return list.sort((a, b) =>
                    b.answeredCallsCount !== a.answeredCallsCount
                        ? b.answeredCallsCount - a.answeredCallsCount
                        : b.totalTalkSeconds - a.totalTalkSeconds
                );
            case 'customers_desc':
                return list.sort((a, b) =>
                    b.uniqueCustomersCount !== a.uniqueCustomersCount
                        ? b.uniqueCustomersCount - a.uniqueCustomersCount
                        : b.totalTalkSeconds - a.totalTalkSeconds
                );
            case 'longest_desc':
                return list.sort(
                    (a, b) =>
                        (b.longestCall?.durationSeconds || 0) -
                        (a.longestCall?.durationSeconds || 0)
                );
            case 'champion':
            default:
                return list;
        }
    }, [summary.responders, sortBy]);

    const unloadedPhonesCount = Math.max(
        0,
        summary.totalDistinctPhonesInScope - summary.loadedDistinctPhonesCount
    );

    const handleStartEditAlias = (item: PeriodResponderRankingItem) => {
        setEditingKey(item.key);
        setEditingName(item.isNameResolved ? item.name : '');
    };

    const handleSaveAlias = (item: PeriodResponderRankingItem) => {
        saveResponderAlias(item.rawIdentifier || item.key, editingName);
        setEditingKey(null);
        setEditingName('');
        onAliasesChanged?.();
    };

    const handleExportLeaderboardCsv = () => {
        if (sortedResponders.length === 0) return;
        const headers = [
            'رتبه',
            'نام پاسخ‌دهنده',
            'شناسه/شماره داخلی',
            'بازه زمانی',
            'تعداد تماس پاسخ‌داده‌شده',
            'سهم از تعداد تماس (٪)',
            'مجموع زمان مکالمه',
            'زمان مکالمه (ثانیه)',
            'سهم از زمان مکالمه (٪)',
            'تعداد مشتریان یکتا',
            'میانگین هر مکالمه',
            'طولانی‌ترین مکالمه',
            'مشتری طولانی‌ترین مکالمه',
            'امتیاز قهرمانی (٪)',
        ];

        const escapeCsv = (val: any) => {
            const s = val === null || val === undefined ? '' : String(val);
            if (s.includes(',') || s.includes('"') || s.includes('\n')) {
                return `"${s.replace(/"/g, '""')}"`;
            }
            return s;
        };

        const lines = [
            headers.join(','),
            ...sortedResponders.map((r, idx) =>
                [
                    idx + 1,
                    r.name,
                    r.rawFormatted,
                    summary.periodLabel,
                    r.answeredCallsCount,
                    r.callSharePercent,
                    r.totalTalkFormatted,
                    r.totalTalkSeconds,
                    r.talkSharePercent,
                    r.uniqueCustomersCount,
                    r.avgTalkFormatted,
                    r.longestCall ? r.longestCall.durationFormatted : '-',
                    r.longestCall ? r.longestCall.customerName : '-',
                    r.championScore,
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
        link.download = `voip_responder_leaderboard_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    return (
        <div className="space-y-4" dir="rtl">
            {/* Coverage & Batch Fetch Bar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3.5 rounded-xl bg-gradient-to-l from-amber-50/80 via-sky-50/70 to-indigo-50/70 dark:from-amber-950/30 dark:via-sky-950/30 dark:to-indigo-950/30 border border-amber-200/80 dark:border-amber-800/50">
                <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-800 dark:text-white">
                            <Crown className="w-4 h-4 text-amber-500" />
                            <span>{summary.championTitle} و سهم عملکرد پاسخ‌دهندگان</span>
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-white/90 dark:bg-slate-800 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-700">
                            بازه: {summary.periodLabel}
                        </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        داده‌های مکالمه برای{' '}
                        <strong className="font-mono text-slate-800 dark:text-white">
                            {summary.loadedDistinctPhonesCount.toLocaleString('fa-IR')}
                        </strong>{' '}
                        از{' '}
                        <strong className="font-mono text-slate-800 dark:text-white">
                            {summary.totalDistinctPhonesInScope.toLocaleString('fa-IR')}
                        </strong>{' '}
                        شماره یکتای لیست فیلترشده بارگذاری شده است
                        {unloadedPhonesCount > 0 && (
                            <span className="text-amber-700 dark:text-amber-300 font-bold">
                                {' '}
                                ({unloadedPhonesCount.toLocaleString('fa-IR')} شماره باقی‌مانده)
                            </span>
                        )}
                        .
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {onLoadAllFilteredAnalytics && unloadedPhonesCount > 0 && (
                        <button
                            type="button"
                            onClick={onLoadAllFilteredAnalytics}
                            disabled={isBatchLoading}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-60"
                        >
                            {isBatchLoading ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <Sparkles className="w-4 h-4" />
                            )}
                            <span>
                                {isBatchLoading
                                    ? `در حال بارگذاری (${batchProgress.done.toLocaleString('fa-IR')} از ${batchProgress.total.toLocaleString('fa-IR')})...`
                                    : `دریافت آمار همه ${summary.totalDistinctPhonesInScope.toLocaleString('fa-IR')} شماره بازه`}
                            </span>
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={onLoadPageAnalytics}
                        disabled={isBatchLoading || summary.totalDistinctPhonesInScope === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold transition disabled:opacity-60"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${isBatchLoading ? 'animate-spin' : ''}`} />
                        <span>بروزرسانی صفحه فعلی</span>
                    </button>

                    <button
                        type="button"
                        onClick={handleExportLeaderboardCsv}
                        disabled={sortedResponders.length === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                    >
                        <Download className="w-3.5 h-3.5" />
                        <span>خروجی رتبه‌بندی CSV</span>
                    </button>
                </div>
            </div>

            {/* Empty / No Data State */}
            {sortedResponders.length === 0 ? (
                <div className="space-y-4">
                    <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2.5 bg-slate-50/60 dark:bg-slate-900/40">
                        <Trophy className="w-9 h-9 text-amber-400 mx-auto" />
                        <p className="text-sm font-black text-slate-700 dark:text-slate-200">
                            {summary.loadedDistinctPhonesCount === 0
                                ? 'هنوز آمار مکالمات VoIP برای مشتریان این بازه بارگذاری نشده است.'
                                : `در بازه «${summary.periodLabel}» مکالمه پاسخ‌داده‌شده‌ای ثبت نشده است.`}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
                            {summary.loadedDistinctPhonesCount === 0
                                ? 'برای مشاهده قهرمان بازه زمانی، سهم پاسخ‌دهندگان و نمودار روند، دکمه دریافت آمار را بزنید.'
                                : 'می‌توانید بازه زمانی را تغییر دهید یا آمار باقی مشتریان را از سرور دریافت کنید.'}
                        </p>
                    </div>
                    {trendSummary && trendSummary.isSingleCalendarDaySelection && (
                        <ResponderPerformanceTrendChart
                            trendSummary={trendSummary}
                            onSelectMultiDayPreset={onSelectMultiDayPreset}
                        />
                    )}
                </div>
            ) : (
                <>
                    {/* 3 Hero Award Cards: Period Champion, Most Talk Time, Most Answered Calls */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {/* 1. Overall Champion of the Period */}
                        {summary.overallChampion && (
                            <div className="relative overflow-hidden rounded-2xl p-4 bg-gradient-to-br from-amber-50 via-yellow-50/80 to-orange-50 dark:from-amber-950/60 dark:via-amber-900/30 dark:to-slate-900 border-2 border-amber-300 dark:border-amber-700 shadow-sm">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <div className="p-2 rounded-xl bg-amber-500 text-white shadow-sm">
                                            <Crown className="w-5 h-5" />
                                        </div>
                                        <div>
                                            <span className="text-[11px] font-black text-amber-700 dark:text-amber-300">
                                                {summary.championTitle}
                                            </span>
                                            <h4 className="text-base font-black text-slate-900 dark:text-white leading-tight mt-0.5">
                                                {summary.overallChampion.name}
                                            </h4>
                                        </div>
                                    </div>
                                    <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[11px] font-black font-mono shrink-0">
                                        امتیاز {formatPercentFa(summary.overallChampion.championScore)}
                                    </span>
                                </div>

                                <div className="mt-3 pt-2.5 border-t border-amber-200/80 dark:border-amber-800/60 grid grid-cols-3 gap-2 text-[11px]">
                                    <div>
                                        <span className="text-slate-500 dark:text-slate-400 block text-[10px]">
                                            تماس پاسخ‌داده
                                        </span>
                                        <span className="font-black text-slate-800 dark:text-slate-100 font-mono">
                                            {summary.overallChampion.answeredCallsCount.toLocaleString('fa-IR')} (
                                            {formatPercentFa(summary.overallChampion.callSharePercent)})
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-slate-500 dark:text-slate-400 block text-[10px]">
                                            سهم زمان مکالمه
                                        </span>
                                        <span className="font-black text-slate-800 dark:text-slate-100 font-mono">
                                            {formatPercentFa(summary.overallChampion.talkSharePercent)}
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-slate-500 dark:text-slate-400 block text-[10px]">
                                            مشتری یکتا
                                        </span>
                                        <span className="font-black text-slate-800 dark:text-slate-100 font-mono">
                                            {summary.overallChampion.uniqueCustomersCount.toLocaleString('fa-IR')} نفر
                                        </span>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* 2. Most Talk Time in Period */}
                        {summary.topTalkResponder && (
                            <div className="rounded-2xl p-4 bg-gradient-to-br from-emerald-50/90 to-teal-50/70 dark:from-emerald-950/50 dark:to-slate-900 border border-emerald-200 dark:border-emerald-800 shadow-sm">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <div className="p-2 rounded-xl bg-emerald-600 text-white shadow-sm">
                                            <Clock className="w-5 h-5" />
                                        </div>
                                        <div>
                                            <span className="text-[11px] font-black text-emerald-700 dark:text-emerald-300">
                                                بیشترین زمان مکالمه
                                            </span>
                                            <h4 className="text-base font-black text-slate-900 dark:text-white leading-tight mt-0.5">
                                                {summary.topTalkResponder.name}
                                            </h4>
                                        </div>
                                    </div>
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-black font-mono shrink-0">
                                        {formatPercentFa(summary.topTalkResponder.talkSharePercent)} کل زمان
                                    </span>
                                </div>

                                <div className="mt-3 pt-2.5 border-t border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-between gap-2 text-xs">
                                    <span className="font-black text-emerald-800 dark:text-emerald-200 font-mono">
                                        {summary.topTalkResponder.totalTalkFormatted}
                                    </span>
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                        میانگین: {summary.topTalkResponder.avgTalkFormatted}
                                    </span>
                                </div>
                            </div>
                        )}

                        {/* 3. Most Answered Calls in Period */}
                        {summary.topCallsResponder && (
                            <div className="rounded-2xl p-4 bg-gradient-to-br from-sky-50/90 to-indigo-50/70 dark:from-sky-950/50 dark:to-slate-900 border border-sky-200 dark:border-sky-800 shadow-sm">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <div className="p-2 rounded-xl bg-sky-600 text-white shadow-sm">
                                            <PhoneCall className="w-5 h-5" />
                                        </div>
                                        <div>
                                            <span className="text-[11px] font-black text-sky-700 dark:text-sky-300">
                                                بیشترین تعداد تماس پاسخ‌داده
                                            </span>
                                            <h4 className="text-base font-black text-slate-900 dark:text-white leading-tight mt-0.5">
                                                {summary.topCallsResponder.name}
                                            </h4>
                                        </div>
                                    </div>
                                    <span className="px-2 py-0.5 rounded-full bg-sky-600 text-white text-[11px] font-black font-mono shrink-0">
                                        {formatPercentFa(summary.topCallsResponder.callSharePercent)} کل تماس‌ها
                                    </span>
                                </div>

                                <div className="mt-3 pt-2.5 border-t border-sky-200/70 dark:border-sky-800/60 flex items-center justify-between gap-2 text-xs">
                                    <span className="font-black text-sky-800 dark:text-sky-200 font-mono">
                                        {summary.topCallsResponder.answeredCallsCount.toLocaleString('fa-IR')} تماس پاسخ‌داده
                                    </span>
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                        {summary.topCallsResponder.uniqueCustomersCount.toLocaleString('fa-IR')} مشتری یکتا
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Multi-Day Growth/Decline Trend Chart (Combined & Individual) */}
                    {trendSummary && (
                        <ResponderPerformanceTrendChart
                            trendSummary={trendSummary}
                            onSelectMultiDayPreset={onSelectMultiDayPreset}
                        />
                    )}

                    {/* Sort Bar for Responder Leaderboard */}
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1 ml-1">
                                <Award className="w-4 h-4 text-indigo-500" />
                                <span>مرتب‌سازی رتبه‌بندی پاسخ‌دهندگان:</span>
                            </span>
                            {SORT_OPTIONS.map((opt) => (
                                <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => setSortBy(opt.value)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition border ${
                                        sortBy === opt.value
                                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                            : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            جمع کل بازه: {summary.totalAnsweredCalls.toLocaleString('fa-IR')} تماس •{' '}
                            {summary.totalTalkFormatted}
                        </span>
                    </div>

                    {/* Responder Leaderboard Table */}
                    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                        <table className="w-full text-xs text-right">
                            <thead className="bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                                <tr>
                                    <th className="py-3 px-3 font-black whitespace-nowrap text-center">رتبه</th>
                                    <th className="py-3 px-3 font-black whitespace-nowrap">پاسخ‌دهنده</th>
                                    <th className="py-3 px-3 font-black min-w-[180px]">سهم از تعداد تماس</th>
                                    <th className="py-3 px-3 font-black min-w-[200px]">مجموع زمان و سهم مکالمه</th>
                                    <th className="py-3 px-3 font-black whitespace-nowrap text-center">مشتری یکتا</th>
                                    <th className="py-3 px-3 font-black whitespace-nowrap">طولانی‌ترین مکالمه</th>
                                    <th className="py-3 px-3 font-black whitespace-nowrap text-center">امتیاز قهرمانی</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                                {sortedResponders.map((r, index) => {
                                    const rank = index + 1;
                                    const isOverallWinner = summary.overallChampion?.key === r.key;
                                    const isTopTalk = summary.topTalkResponder?.key === r.key;
                                    const isTopCalls = summary.topCallsResponder?.key === r.key;
                                    const isEditing = editingKey === r.key;

                                    return (
                                        <tr
                                            key={r.key}
                                            className={`hover:bg-slate-50/80 dark:hover:bg-slate-700/30 align-middle ${
                                                isOverallWinner
                                                    ? 'bg-amber-50/30 dark:bg-amber-950/10'
                                                    : ''
                                            }`}
                                        >
                                            {/* Rank */}
                                            <td className="py-3 px-3 text-center whitespace-nowrap">
                                                {rank === 1 ? (
                                                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 font-black text-sm">
                                                        🥇
                                                    </span>
                                                ) : rank === 2 ? (
                                                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-black text-sm">
                                                        🥈
                                                    </span>
                                                ) : rank === 3 ? (
                                                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-orange-100 dark:bg-orange-900/50 text-orange-700 dark:text-orange-300 font-black text-sm">
                                                        🥉
                                                    </span>
                                                ) : (
                                                    <span className="font-mono font-bold text-slate-500 dark:text-slate-400">
                                                        {rank.toLocaleString('fa-IR')}
                                                    </span>
                                                )}
                                            </td>

                                            {/* Responder Name & Badges */}
                                            <td className="py-3 px-3 whitespace-nowrap">
                                                {isEditing ? (
                                                    <div className="flex items-center gap-1">
                                                        <input
                                                            type="text"
                                                            value={editingName}
                                                            onChange={(e) => setEditingName(e.target.value)}
                                                            placeholder="نام پاسخ‌دهنده..."
                                                            className="px-2 py-1 text-xs rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-white outline-none w-36"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => handleSaveAlias(r)}
                                                            className="p-1 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                                                            title="ذخیره نام"
                                                        >
                                                            <Check className="w-3.5 h-3.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setEditingKey(null)}
                                                            className="p-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                                                            title="انصراف"
                                                        >
                                                            <X className="w-3.5 h-3.5" />
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div className="space-y-1">
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            <span className="font-black text-slate-800 dark:text-white">
                                                                {r.name}
                                                            </span>
                                                            {r.isNameResolved &&
                                                                r.rawFormatted &&
                                                                r.rawFormatted !== r.name && (
                                                                    <span
                                                                        className="text-[10px] font-mono text-slate-400"
                                                                        dir="ltr"
                                                                    >
                                                                        ({r.rawFormatted})
                                                                    </span>
                                                                )}
                                                            <button
                                                                type="button"
                                                                onClick={() => handleStartEditAlias(r)}
                                                                className="p-1 rounded text-slate-400 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/50 transition"
                                                                title="تعیین یا ویرایش نام مستعار پاسخ‌دهنده"
                                                            >
                                                                <Edit3 className="w-3 h-3" />
                                                            </button>
                                                        </div>
                                                        <div className="flex flex-wrap items-center gap-1">
                                                            {isOverallWinner && (
                                                                <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 text-[10px] font-black">
                                                                    👑 {summary.championTitle}
                                                                </span>
                                                            )}
                                                            {isTopTalk && (
                                                                <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                                                                    ⏱️ رکورددار زمان مکالمه
                                                                </span>
                                                            )}
                                                            {isTopCalls && (
                                                                <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-900/50 text-sky-800 dark:text-sky-300 text-[10px] font-bold">
                                                                    📞 رکورددار تعداد تماس
                                                                </span>
                                                            )}
                                                            {(() => {
                                                                if (!trendSummary?.isMultiDayRange) return null;
                                                                const tItem = trendByKey.get(r.key) || trendByKey.get(`name:${r.name}`);
                                                                if (!tItem || tItem.trendDirection === 'stable') return null;
                                                                return tItem.trendDirection === 'up' ? (
                                                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold font-mono">
                                                                        <TrendingUp className="w-3 h-3" />
                                                                        +{formatPercentFa(tItem.talkChangePercent)}
                                                                    </span>
                                                                ) : (
                                                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-900/50 text-rose-800 dark:text-rose-300 text-[10px] font-bold font-mono">
                                                                        <TrendingDown className="w-3 h-3" />
                                                                        {formatPercentFa(tItem.talkChangePercent)}
                                                                    </span>
                                                                );
                                                            })()}
                                                        </div>
                                                    </div>
                                                )}
                                            </td>

                                            {/* Call Count Share % */}
                                            <td className="py-3 px-3">
                                                <div className="space-y-1">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="font-bold text-slate-800 dark:text-slate-100 font-mono">
                                                            {r.answeredCallsCount.toLocaleString('fa-IR')} تماس
                                                        </span>
                                                        <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-200 font-black font-mono text-[10px]">
                                                            {formatPercentFa(r.callSharePercent)}
                                                        </span>
                                                    </div>
                                                    <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                                        <div
                                                            className="h-full rounded-full bg-sky-500 transition-all duration-300"
                                                            style={{ width: `${Math.min(100, r.callSharePercent)}%` }}
                                                        />
                                                    </div>
                                                </div>
                                            </td>

                                            {/* Talk Time & Share % */}
                                            <td className="py-3 px-3">
                                                <div className="space-y-1">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="font-bold text-emerald-700 dark:text-emerald-300 font-mono">
                                                            {r.totalTalkFormatted}
                                                        </span>
                                                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200 font-black font-mono text-[10px]">
                                                            {formatPercentFa(r.talkSharePercent)}
                                                        </span>
                                                    </div>
                                                    <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                                        <div
                                                            className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                                                            style={{ width: `${Math.min(100, r.talkSharePercent)}%` }}
                                                        />
                                                    </div>
                                                    <div className="text-[10px] text-slate-400">
                                                        میانگین هر تماس: {r.avgTalkFormatted}
                                                    </div>
                                                </div>
                                            </td>

                                            {/* Unique Customers */}
                                            <td className="py-3 px-3 text-center whitespace-nowrap">
                                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold font-mono">
                                                    <Users className="w-3.5 h-3.5 text-indigo-500" />
                                                    {r.uniqueCustomersCount.toLocaleString('fa-IR')}
                                                </span>
                                            </td>

                                            {/* Longest Single Call */}
                                            <td className="py-3 px-3 whitespace-nowrap">
                                                {r.longestCall ? (
                                                    <div className="space-y-0.5">
                                                        <div className="font-bold text-indigo-700 dark:text-indigo-300 font-mono">
                                                            {r.longestCall.durationFormatted}
                                                        </div>
                                                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                                            با {r.longestCall.customerName}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <span className="text-slate-400">-</span>
                                                )}
                                            </td>

                                            {/* Champion Composite Score */}
                                            <td className="py-3 px-3 text-center whitespace-nowrap">
                                                <span
                                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-black font-mono text-[11px] border ${
                                                        isOverallWinner
                                                            ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                                                            : 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                                                    }`}
                                                >
                                                    {formatPercentFa(r.championScore)}
                                                </span>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    <p className="text-[11px] text-slate-500 dark:text-slate-400 px-1">
                        نحوه محاسبه امتیاز قهرمانی: میانگین وزنی برابر از{' '}
                        <strong>سهم تعداد تماس پاسخ‌داده‌شده (۵۰٪)</strong> و{' '}
                        <strong>سهم مجموع زمان مکالمه (۵۰٪)</strong> در بازه زمانی انتخاب‌شده.
                    </p>
                </>
            )}
        </div>
    );
};

export default PeriodResponderChampionView;

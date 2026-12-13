import React, { useMemo, useState } from 'react';
import {
    Flame,
    Clock,
    PhoneCall,
    Users,
    Eye,
    Download,
    RefreshCw,
    Loader2,
    Sparkles,
    Search,
    Award,
} from 'lucide-react';
import type { User } from '../types';
import {
    HotCustomerNumberItem,
    HotNumbersAnalyticsSummary,
    formatPercentFa,
} from '../utils/customerCallAnalytics';

export type HotNumbersSortBy = 'hot_score' | 'talk_desc' | 'calls_desc' | 'responders_desc';

interface HotNumbersPanelViewProps {
    summary: HotNumbersAnalyticsSummary;
    isBatchLoading: boolean;
    batchProgress: { done: number; total: number };
    onLoadAllFilteredAnalytics?: () => void;
    onLoadPageAnalytics: () => void;
    onViewCustomerDetails: (user: User) => void;
}

const SORT_OPTIONS: { value: HotNumbersSortBy; label: string }[] = [
    { value: 'hot_score', label: 'داغ‌ترین (ترکیبی)' },
    { value: 'talk_desc', label: 'بیشترین زمان مکالمه' },
    { value: 'calls_desc', label: 'بیشترین تعداد تماس' },
    { value: 'responders_desc', label: 'بیشترین تعداد پاسخ‌دهنده' },
];

export const HotNumbersPanelView: React.FC<HotNumbersPanelViewProps> = ({
    summary,
    isBatchLoading,
    batchProgress,
    onLoadAllFilteredAnalytics,
    onLoadPageAnalytics,
    onViewCustomerDetails,
}) => {
    const [sortBy, setSortBy] = useState<HotNumbersSortBy>('hot_score');
    const [onlyHotTier, setOnlyHotTier] = useState<boolean>(false);
    const [searchQuery, setSearchQuery] = useState<string>('');

    const rows = useMemo<HotCustomerNumberItem[]>(() => {
        const q = searchQuery.trim().toLowerCase();
        const filtered = summary.hotNumbers.filter((item) => {
            if (onlyHotTier && !item.isHotNumber) return false;
            if (!q) return true;
            const matchesUser =
                (item.user.FullName || '').toLowerCase().includes(q) ||
                (item.user.Number || '').toLowerCase().includes(q) ||
                (item.user.CarModel || '').toLowerCase().includes(q);
            const matchesResponder = item.summary.responders.some((r) =>
                r.name.toLowerCase().includes(q)
            );
            return matchesUser || matchesResponder;
        });

        switch (sortBy) {
            case 'talk_desc':
                return [...filtered].sort((a, b) =>
                    b.summary.totalTalkSeconds !== a.summary.totalTalkSeconds
                        ? b.summary.totalTalkSeconds - a.summary.totalTalkSeconds
                        : b.summary.answeredCallsCount - a.summary.answeredCallsCount
                );
            case 'calls_desc':
                return [...filtered].sort((a, b) => {
                    const ca = a.summary.answeredCallsCount || a.summary.totalCallAttempts;
                    const cb = b.summary.answeredCallsCount || b.summary.totalCallAttempts;
                    return cb !== ca ? cb - ca : b.summary.totalTalkSeconds - a.summary.totalTalkSeconds;
                });
            case 'responders_desc':
                return [...filtered].sort((a, b) =>
                    b.summary.responders.length !== a.summary.responders.length
                        ? b.summary.responders.length - a.summary.responders.length
                        : b.summary.totalTalkSeconds - a.summary.totalTalkSeconds
                );
            case 'hot_score':
            default:
                return filtered;
        }
    }, [summary.hotNumbers, onlyHotTier, searchQuery, sortBy]);

    const hotOnlyCount = useMemo(
        () => summary.hotNumbers.filter((i) => i.isHotNumber).length,
        [summary.hotNumbers]
    );

    const unloadedCount = Math.max(
        0,
        summary.totalDistinctPhonesInScope - summary.loadedDistinctPhonesCount
    );

    const handleExportHotNumbersCsv = () => {
        if (rows.length === 0) return;
        const headers = [
            'رتبه',
            'سطح داغ بودن',
            'امتیاز داغی (٪)',
            'نام مشتری',
            'شماره تماس',
            'خودرو',
            'تعداد تماس پاسخ‌داده',
            'کل تماس‌ها',
            'مجموع زمان مکالمه',
            'زمان مکالمه (ثانیه)',
            'تعداد پاسخ‌دهنده',
            'پاسخ‌دهندگان',
            'برچسب‌ها',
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
            ...rows.map((item) => [
                item.rank,
                item.hotLevel === 'blazing' ? 'داغ ویژه' : item.isHotNumber ? 'شماره داغ' : 'پیگیری فعال',
                item.hotScore,
                item.user.FullName || 'بدون نام',
                item.formattedPhone,
                item.user.CarModel || '-',
                item.summary.answeredCallsCount,
                item.summary.totalCallAttempts,
                item.summary.totalTalkFormatted,
                item.summary.totalTalkSeconds,
                item.summary.responders.length,
                item.summary.responders.map((r) => `${r.name} (${r.callSharePercent}%)`).join(' ؛ '),
                item.hotBadges.join(' | '),
            ].map(escapeCsv).join(',')),
        ];

        const blob = new Blob(['\uFEFF' + lines.join('\n')], {
            type: 'text/csv;charset=utf-8;',
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `hot_customer_numbers_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    const renderLevelBadge = (item: HotCustomerNumberItem) => {
        if (item.hotLevel === 'blazing') {
            return (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700 text-[10px] font-black">
                    <Flame className="w-3 h-3 text-rose-500 fill-rose-500" />
                    شماره داغ ویژه
                </span>
            );
        }
        if (item.isHotNumber) {
            return (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 border border-orange-300 dark:border-orange-700 text-[10px] font-black">
                    <Flame className="w-3 h-3 text-orange-500" />
                    شماره داغ
                </span>
            );
        }
        return (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[10px] font-bold">
                تعامل عادی
            </span>
        );
    };

    return (
        <div className="space-y-4" dir="rtl">
            {/* Header & Coverage Banner */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3.5 rounded-xl bg-gradient-to-l from-rose-50/80 via-orange-50/70 to-amber-50/70 dark:from-rose-950/30 dark:via-orange-950/25 dark:to-amber-950/25 border border-rose-200/80 dark:border-rose-800/50">
                <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-800 dark:text-white">
                            <Flame className="w-4 h-4 text-rose-500 fill-rose-500" />
                            <span>شناسایی شماره‌های داغ (بیشترین تماس و مکالمه با پاسخ‌دهندگان)</span>
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-white/90 dark:bg-slate-800 text-[11px] font-bold text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800">
                            بازه: {summary.periodLabel}
                        </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        <strong className="font-mono text-rose-700 dark:text-rose-300">
                            {hotOnlyCount.toLocaleString('fa-IR')}
                        </strong>{' '}
                        شماره داغ از میان{' '}
                        <strong className="font-mono text-slate-800 dark:text-white">
                            {summary.loadedDistinctPhonesCount.toLocaleString('fa-IR')}
                        </strong>{' '}
                        شماره بارگذاری‌شده (از کل {summary.totalDistinctPhonesInScope.toLocaleString('fa-IR')} شماره فیلترشده) شناسایی شد.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {onLoadAllFilteredAnalytics && unloadedCount > 0 && (
                        <button
                            type="button"
                            onClick={onLoadAllFilteredAnalytics}
                            disabled={isBatchLoading}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-60"
                        >
                            {isBatchLoading ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <Sparkles className="w-4 h-4" />
                            )}
                            <span>
                                {isBatchLoading
                                    ? `در حال اسکن (${batchProgress.done.toLocaleString('fa-IR')} از ${batchProgress.total.toLocaleString('fa-IR')})...`
                                    : `اسکن همه ${summary.totalDistinctPhonesInScope.toLocaleString('fa-IR')} شماره بازه`}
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
                        onClick={handleExportHotNumbersCsv}
                        disabled={rows.length === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                    >
                        <Download className="w-3.5 h-3.5" />
                        <span>خروجی CSV شماره‌های داغ</span>
                    </button>
                </div>
            </div>

            {summary.hotNumbers.length === 0 ? (
                <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2.5 bg-slate-50/60 dark:bg-slate-900/40">
                    <Flame className="w-9 h-9 text-rose-400 mx-auto" />
                    <p className="text-sm font-black text-slate-700 dark:text-slate-200">
                        {summary.loadedDistinctPhonesCount === 0
                            ? 'هنوز آمار مکالمات VoIP برای شناسایی شماره‌های داغ بارگذاری نشده است.'
                            : `در بازه «${summary.periodLabel}» شماره دارای سابقه تماس یافت نشد.`}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                        روی دکمه «اسکن همه شماره‌های بازه» یا «بروزرسانی صفحه فعلی» کلیک کنید.
                    </p>
                </div>
            ) : (
                <>
                    {/* 3 Hero Hot Number Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {summary.hottestCustomer && (
                            <div className="rounded-2xl p-4 bg-gradient-to-br from-rose-50 via-orange-50/70 to-amber-50 dark:from-rose-950/60 dark:via-orange-950/30 dark:to-slate-900 border-2 border-rose-300 dark:border-rose-700 shadow-sm">
                                <div className="flex items-start justify-between gap-2">
                                    <div>
                                        <span className="inline-flex items-center gap-1 text-[11px] font-black text-rose-700 dark:text-rose-300">
                                            <Flame className="w-3.5 h-3.5 text-rose-500 fill-rose-500" />
                                            داغ‌ترین شماره بازه
                                        </span>
                                        <h4 className="text-base font-black text-slate-900 dark:text-white mt-0.5">
                                            {summary.hottestCustomer.user.FullName || 'بدون نام'}
                                        </h4>
                                        <div className="text-xs font-mono text-rose-600 dark:text-rose-300" dir="ltr">
                                            {summary.hottestCustomer.formattedPhone}
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => onViewCustomerDetails(summary.hottestCustomer!.user)}
                                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold shrink-0"
                                    >
                                        پرونده
                                    </button>
                                </div>
                                <div className="mt-3 pt-2.5 border-t border-rose-200/80 dark:border-rose-800/60 flex items-center justify-between text-[11px]">
                                    <span className="font-bold text-slate-700 dark:text-slate-200 font-mono">
                                        {summary.hottestCustomer.summary.totalTalkFormatted}
                                    </span>
                                    <span className="font-black text-rose-700 dark:text-rose-300 font-mono">
                                        {summary.hottestCustomer.summary.answeredCallsCount.toLocaleString('fa-IR')} تماس پاسخ‌داده
                                    </span>
                                </div>
                            </div>
                        )}

                        {summary.topTalkCustomer && (
                            <div className="rounded-2xl p-4 bg-gradient-to-br from-amber-50/90 to-yellow-50/70 dark:from-amber-950/50 dark:to-slate-900 border border-amber-200 dark:border-amber-800 shadow-sm">
                                <div className="flex items-start justify-between gap-2">
                                    <div>
                                        <span className="inline-flex items-center gap-1 text-[11px] font-black text-amber-700 dark:text-amber-300">
                                            <Clock className="w-3.5 h-3.5 text-amber-500" />
                                            بیشترین زمان مکالمه با مشتری
                                        </span>
                                        <h4 className="text-base font-black text-slate-900 dark:text-white mt-0.5">
                                            {summary.topTalkCustomer.user.FullName || 'بدون نام'}
                                        </h4>
                                        <div className="text-xs font-mono text-slate-600 dark:text-slate-300" dir="ltr">
                                            {summary.topTalkCustomer.formattedPhone}
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => onViewCustomerDetails(summary.topTalkCustomer!.user)}
                                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 text-[11px] font-bold shrink-0"
                                    >
                                        پرونده
                                    </button>
                                </div>
                                <div className="mt-3 pt-2.5 border-t border-amber-200/70 dark:border-amber-800/60 flex items-center justify-between text-[11px]">
                                    <span className="font-black text-amber-800 dark:text-amber-200 font-mono">
                                        {summary.topTalkCustomer.summary.totalTalkFormatted}
                                    </span>
                                    <span className="text-slate-500 dark:text-slate-400">
                                        {summary.topTalkCustomer.summary.responders.length.toLocaleString('fa-IR')} پاسخ‌دهنده
                                    </span>
                                </div>
                            </div>
                        )}

                        {summary.topCallsCustomer && (
                            <div className="rounded-2xl p-4 bg-gradient-to-br from-sky-50/90 to-indigo-50/70 dark:from-sky-950/50 dark:to-slate-900 border border-sky-200 dark:border-sky-800 shadow-sm">
                                <div className="flex items-start justify-between gap-2">
                                    <div>
                                        <span className="inline-flex items-center gap-1 text-[11px] font-black text-sky-700 dark:text-sky-300">
                                            <PhoneCall className="w-3.5 h-3.5 text-sky-500" />
                                            بیشترین تعداد تماس با مشتری
                                        </span>
                                        <h4 className="text-base font-black text-slate-900 dark:text-white mt-0.5">
                                            {summary.topCallsCustomer.user.FullName || 'بدون نام'}
                                        </h4>
                                        <div className="text-xs font-mono text-slate-600 dark:text-slate-300" dir="ltr">
                                            {summary.topCallsCustomer.formattedPhone}
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => onViewCustomerDetails(summary.topCallsCustomer!.user)}
                                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300 text-[11px] font-bold shrink-0"
                                    >
                                        پرونده
                                    </button>
                                </div>
                                <div className="mt-3 pt-2.5 border-t border-sky-200/70 dark:border-sky-800/60 flex items-center justify-between text-[11px]">
                                    <span className="font-black text-sky-800 dark:text-sky-200 font-mono">
                                        {summary.topCallsCustomer.summary.answeredCallsCount.toLocaleString('fa-IR')} پاسخ /{' '}
                                        {summary.topCallsCustomer.summary.totalCallAttempts.toLocaleString('fa-IR')} کل
                                    </span>
                                    <span className="text-slate-500 dark:text-slate-400">
                                        {summary.topCallsCustomer.summary.totalTalkFormatted}
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Toolbar */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                        <div className="relative flex-1 max-w-sm">
                            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="جستجوی نام مشتری، شماره، خودرو یا پاسخ‌دهنده..."
                                className="w-full pr-9 pl-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-rose-500/30"
                            />
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <div className="flex flex-wrap items-center gap-1">
                                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1 ml-1">
                                    <Award className="w-3.5 h-3.5 text-rose-500" />
                                    مرتب‌سازی:
                                </span>
                                {SORT_OPTIONS.map((opt) => (
                                    <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() => setSortBy(opt.value)}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition border ${
                                            sortBy === opt.value
                                                ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                                                : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                                        }`}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>

                            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none px-2">
                                <input
                                    type="checkbox"
                                    checked={onlyHotTier}
                                    onChange={(e) => setOnlyHotTier(e.target.checked)}
                                    className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500"
                                />
                                <span>فقط شماره‌های داغ ({hotOnlyCount.toLocaleString('fa-IR')})</span>
                            </label>
                        </div>
                    </div>

                    {/* Table */}
                    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                        <table className="w-full text-xs text-right">
                            <thead className="bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                                <tr>
                                    <th className="py-3 px-3 font-black whitespace-nowrap text-center">رتبه</th>
                                    <th className="py-3 px-3 font-black whitespace-nowrap">مشتری و شماره تماس</th>
                                    <th className="py-3 px-3 font-black whitespace-nowrap">شاخص داغی و برچسب</th>
                                    <th className="py-3 px-3 font-black whitespace-nowrap">تعداد تماس و زمان مکالمه</th>
                                    <th className="py-3 px-3 font-black min-w-[230px]">پاسخ‌دهندگان هم‌صحبت</th>
                                    <th className="py-3 px-3 font-black whitespace-nowrap text-center">عملیات</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                                {rows.map((item) => (
                                    <tr
                                        key={item.phone10}
                                        className={`hover:bg-slate-50/80 dark:hover:bg-slate-700/30 align-top ${
                                            item.hotLevel === 'blazing'
                                                ? 'bg-rose-50/30 dark:bg-rose-950/10'
                                                : item.isHotNumber
                                                ? 'bg-orange-50/20 dark:bg-orange-950/10'
                                                : ''
                                        }`}
                                    >
                                        <td className="py-3 px-3 text-center whitespace-nowrap font-mono font-black text-slate-700 dark:text-slate-200">
                                            #{item.rank.toLocaleString('fa-IR')}
                                        </td>

                                        <td className="py-3 px-3 whitespace-nowrap">
                                            <div className="font-black text-slate-800 dark:text-white">
                                                {item.user.FullName || 'بدون نام'}
                                            </div>
                                            <div className="font-mono text-[11px] text-sky-600 dark:text-sky-400 mt-0.5" dir="ltr">
                                                {item.formattedPhone}
                                            </div>
                                            {item.user.CarModel && (
                                                <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                                                    خودرو: {item.user.CarModel}
                                                </div>
                                            )}
                                        </td>

                                        <td className="py-3 px-3 whitespace-nowrap">
                                            <div className="space-y-1.5">
                                                <div className="flex items-center gap-1.5">
                                                    {renderLevelBadge(item)}
                                                    <span className="text-[10px] font-black font-mono text-rose-700 dark:text-rose-300">
                                                        {formatPercentFa(item.hotScore)}
                                                    </span>
                                                </div>
                                                <div className="w-32 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                                    <div
                                                        className={`h-full rounded-full ${
                                                            item.hotLevel === 'blazing'
                                                                ? 'bg-rose-500'
                                                                : item.isHotNumber
                                                                ? 'bg-orange-500'
                                                                : 'bg-slate-400'
                                                        }`}
                                                        style={{ width: `${Math.min(100, item.hotScore)}%` }}
                                                    />
                                                </div>
                                                {item.hotBadges.length > 0 && (
                                                    <div className="flex flex-wrap gap-1 max-w-[200px]">
                                                        {item.hotBadges.map((badge) => (
                                                            <span
                                                                key={badge}
                                                                className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800 text-[10px] font-bold"
                                                            >
                                                                {badge}
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        </td>

                                        <td className="py-3 px-3 whitespace-nowrap">
                                            <div className="space-y-1">
                                                <div className="font-bold text-emerald-700 dark:text-emerald-300 font-mono flex items-center gap-1">
                                                    <Clock className="w-3.5 h-3.5 shrink-0" />
                                                    {item.summary.totalTalkFormatted}
                                                </div>
                                                <div className="text-[11px] font-bold text-sky-700 dark:text-sky-300 font-mono flex items-center gap-1">
                                                    <PhoneCall className="w-3 h-3 shrink-0" />
                                                    {item.summary.answeredCallsCount.toLocaleString('fa-IR')} پاسخ /{' '}
                                                    {item.summary.totalCallAttempts.toLocaleString('fa-IR')} کل تماس
                                                </div>
                                            </div>
                                        </td>

                                        <td className="py-3 px-3">
                                            {item.summary.responders.length === 0 ? (
                                                <span className="text-slate-400">بدون مکالمه پاسخ‌داده‌شده</span>
                                            ) : (
                                                <div className="flex flex-wrap gap-1">
                                                    {item.summary.responders.map((r) => (
                                                        <span
                                                            key={r.key}
                                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                                                        >
                                                            <Users className="w-3 h-3 text-sky-500" />
                                                            <span>{r.name}</span>
                                                            <span className="font-mono text-[10px] text-sky-600 dark:text-sky-300">
                                                                ({formatPercentFa(r.callSharePercent)})
                                                            </span>
                                                        </span>
                                                    ))}
                                                </div>
                                            )}
                                        </td>

                                        <td className="py-3 px-3 text-center whitespace-nowrap">
                                            <button
                                                type="button"
                                                onClick={() => onViewCustomerDetails(item.user)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 dark:bg-slate-700 dark:hover:bg-rose-900/40 text-slate-700 dark:text-slate-200 hover:text-rose-700 text-[11px] font-bold transition"
                                            >
                                                <Eye className="w-3.5 h-3.5" />
                                                <span>پرونده</span>
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </div>
    );
};

export default HotNumbersPanelView;

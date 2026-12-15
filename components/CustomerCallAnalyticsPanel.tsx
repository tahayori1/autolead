import React, { useEffect, useMemo, useState } from 'react';
import {
    PhoneCall,
    RefreshCw,
    Download,
    Search,
    Clock,
    Trophy,
    Hourglass,
    Users,
    Eye,
    X,
    Loader2,
    Calendar,
    ArrowUpDown,
    Crown,
    Flame,
} from 'lucide-react';
import type { User, StaffUser, TelephonyCallLog, CrmCallLog } from '../types';
import PersianDatePicker from './PersianDatePicker';
import PeriodResponderChampionView from './PeriodResponderChampionView';
import HotNumbersPanelView from './HotNumbersPanelView';
import PeakHoursAndOffHoursView from './PeakHoursAndOffHoursView';
import {
    CrmDatePreset,
    CustomerCallAnalyticsSummary,
    analyzeHotCustomerNumbers,
    analyzeHourlyAndOffHoursCalls,
    analyzePeriodResponders,
    analyzePeriodRespondersTrend,
    formatPercentFa,
    getResponderAliases,
    normalizePhone10,
    resolveCrmDateRange,
} from '../utils/customerCallAnalytics';

export type AnalyticsPanelSortBy =
    | 'default'
    | 'talk_desc'
    | 'talk_asc'
    | 'responders_desc'
    | 'responders_asc'
    | 'wait_desc'
    | 'longest_desc'
    | 'calls_desc';

interface CustomerCallAnalyticsPanelProps {
    users: User[];
    allFilteredUsers?: User[];
    analyticsByPhone10: Record<string, CustomerCallAnalyticsSummary>;
    telephonyLogsByPhone10?: Record<string, TelephonyCallLog[]>;
    crmCallLogs?: CrmCallLog[];
    loadingPhone10Set: Set<string>;
    isBatchLoading: boolean;
    batchProgress: { done: number; total: number };
    onLoadPageAnalytics: () => void;
    onLoadAllFilteredAnalytics?: () => void;
    onLoadSingleAnalytics: (phone: string) => void;
    onViewCustomerDetails: (user: User) => void;
    onClose?: () => void;
    staffUsers?: StaffUser[];
    datePreset?: CrmDatePreset;
    dateFrom?: string;
    dateTo?: string;
    activeDateRangeLabel?: string;
    onDateFilterChange?: (patch: { datePreset: CrmDatePreset; dateFrom?: string; dateTo?: string }) => void;
    onAliasesChanged?: () => void;
    initialViewMode?: 'customers' | 'responders' | 'hot_numbers' | 'peak_hours';
}

const DATE_PRESETS: { value: CrmDatePreset; label: string }[] = [
    { value: 'all', label: 'همه زمان‌ها' },
    { value: 'today', label: 'امروز' },
    { value: 'yesterday', label: 'دیروز' },
    { value: 'last_7_days', label: 'هفته اخیر' },
    { value: 'last_30_days', label: 'ماه اخیر' },
    { value: 'custom', label: 'بازه دلخواه' },
];

export const CustomerCallAnalyticsPanel: React.FC<CustomerCallAnalyticsPanelProps> = ({
    users,
    allFilteredUsers,
    analyticsByPhone10,
    telephonyLogsByPhone10 = {},
    crmCallLogs = [],
    loadingPhone10Set,
    isBatchLoading,
    batchProgress,
    onLoadPageAnalytics,
    onLoadAllFilteredAnalytics,
    onLoadSingleAnalytics,
    onViewCustomerDetails,
    onClose,
    staffUsers = [],
    datePreset = 'all',
    dateFrom = '',
    dateTo = '',
    activeDateRangeLabel,
    onDateFilterChange,
    onAliasesChanged,
    initialViewMode = 'responders',
}) => {
    const [viewMode, setViewMode] = useState<'customers' | 'responders' | 'hot_numbers' | 'peak_hours'>(initialViewMode);
    const [searchQuery, setSearchQuery] = useState('');
    const [onlyWithCalls, setOnlyWithCalls] = useState(false);
    const [sortBy, setSortBy] = useState<AnalyticsPanelSortBy>('default');
    const [aliasTick, setAliasTick] = useState(0);

    useEffect(() => {
        setViewMode(initialViewMode);
    }, [initialViewMode]);

    useEffect(() => {
        const handleAliasUpdate = () => setAliasTick((v) => v + 1);
        window.addEventListener('voip_responder_aliases_updated', handleAliasUpdate);
        return () => window.removeEventListener('voip_responder_aliases_updated', handleAliasUpdate);
    }, []);

    const resolvedDateRange = useMemo(
        () => resolveCrmDateRange(datePreset, dateFrom, dateTo),
        [datePreset, dateFrom, dateTo]
    );

    const periodRespondersSummary = useMemo(() => {
        const scopeUsers = allFilteredUsers && allFilteredUsers.length > 0 ? allFilteredUsers : users;
        return analyzePeriodResponders(
            scopeUsers,
            telephonyLogsByPhone10,
            staffUsers,
            getResponderAliases(),
            crmCallLogs,
            resolvedDateRange,
            datePreset
        );
    }, [allFilteredUsers, users, telephonyLogsByPhone10, staffUsers, crmCallLogs, resolvedDateRange, datePreset, aliasTick]);

    const periodTrendSummary = useMemo(() => {
        const scopeUsers = allFilteredUsers && allFilteredUsers.length > 0 ? allFilteredUsers : users;
        return analyzePeriodRespondersTrend(
            scopeUsers,
            telephonyLogsByPhone10,
            staffUsers,
            getResponderAliases(),
            crmCallLogs,
            resolvedDateRange,
            datePreset
        );
    }, [allFilteredUsers, users, telephonyLogsByPhone10, staffUsers, crmCallLogs, resolvedDateRange, datePreset, aliasTick]);

    const hotNumbersSummary = useMemo(() => {
        const scopeUsers = allFilteredUsers && allFilteredUsers.length > 0 ? allFilteredUsers : users;
        return analyzeHotCustomerNumbers(scopeUsers, analyticsByPhone10, resolvedDateRange);
    }, [allFilteredUsers, users, analyticsByPhone10, resolvedDateRange]);

    const hourlyAndOffHoursSummary = useMemo(() => {
        const scopeUsers = allFilteredUsers && allFilteredUsers.length > 0 ? allFilteredUsers : users;
        return analyzeHourlyAndOffHoursCalls(
            scopeUsers,
            telephonyLogsByPhone10,
            staffUsers,
            getResponderAliases(),
            crmCallLogs,
            resolvedDateRange
        );
    }, [allFilteredUsers, users, telephonyLogsByPhone10, staffUsers, crmCallLogs, resolvedDateRange, aliasTick]);

    const rows = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const filtered = users
            .map((user) => {
                const phone10 = normalizePhone10(user.Number);
                const summary = phone10 ? analyticsByPhone10[phone10] : undefined;
                return { user, phone10, summary };
            })
            .filter(({ user, summary }) => {
                if (onlyWithCalls && (!summary || summary.totalCallAttempts === 0)) {
                    return false;
                }
                if (!q) return true;
                const matchesUser =
                    (user.FullName || '').toLowerCase().includes(q) ||
                    (user.Number || '').toLowerCase().includes(q);
                const matchesResponder = Boolean(
                    summary?.responders.some(
                        (r) =>
                            r.name.toLowerCase().includes(q) ||
                            r.rawFormatted.toLowerCase().includes(q)
                    )
                );
                return matchesUser || matchesResponder;
            });

        if (sortBy === 'default') return filtered;

        return [...filtered].sort((a, b) => {
            const hasA = Boolean(a.summary);
            const hasB = Boolean(b.summary);
            if (hasA !== hasB) return hasA ? -1 : 1;
            if (!a.summary || !b.summary) return 0;

            switch (sortBy) {
                case 'talk_desc':
                    return b.summary.totalTalkSeconds - a.summary.totalTalkSeconds;
                case 'talk_asc':
                    return a.summary.totalTalkSeconds - b.summary.totalTalkSeconds;
                case 'responders_desc': {
                    const diff = b.summary.responders.length - a.summary.responders.length;
                    return diff !== 0 ? diff : b.summary.totalTalkSeconds - a.summary.totalTalkSeconds;
                }
                case 'responders_asc': {
                    const diff = a.summary.responders.length - b.summary.responders.length;
                    return diff !== 0 ? diff : a.summary.totalTalkSeconds - b.summary.totalTalkSeconds;
                }
                case 'wait_desc':
                    return b.summary.totalQueueWaitSeconds - a.summary.totalQueueWaitSeconds;
                case 'longest_desc':
                    return (b.summary.longestCall?.durationSeconds || 0) - (a.summary.longestCall?.durationSeconds || 0);
                case 'calls_desc':
                    return b.summary.answeredCallsCount - a.summary.answeredCallsCount;
                default:
                    return 0;
            }
        });
    }, [users, analyticsByPhone10, searchQuery, onlyWithCalls, sortBy]);

    const loadedCount = useMemo(() => {
        return users.filter((u) => {
            const p = normalizePhone10(u.Number);
            return p && Boolean(analyticsByPhone10[p]);
        }).length;
    }, [users, analyticsByPhone10]);

    const aggregateStats = useMemo(() => {
        let totalTalkSec = 0;
        let totalWaitSec = 0;
        let totalAnswered = 0;
        let withCallsCount = 0;
        users.forEach((u) => {
            const p = normalizePhone10(u.Number);
            const s = p ? analyticsByPhone10[p] : undefined;
            if (s) {
                totalTalkSec += s.totalTalkSeconds;
                totalWaitSec += s.totalQueueWaitSeconds;
                totalAnswered += s.answeredCallsCount;
                if (s.totalCallAttempts > 0) withCallsCount += 1;
            }
        });
        return {
            withCallsCount,
            totalAnswered,
            totalTalkMinutes: Math.floor(totalTalkSec / 60),
            totalTalkRemainderSec: totalTalkSec % 60,
            totalWaitMinutes: Math.floor(totalWaitSec / 60),
            totalWaitRemainderSec: totalWaitSec % 60,
        };
    }, [users, analyticsByPhone10]);

    const handleExportCsv = () => {
        const headers = [
            'نام مشتری',
            'شماره تماس',
            'کل تماس‌ها',
            'تماس پاسخ داده شده',
            'پاسخ‌دهندگان و سهم درصدی',
            'مجموع زمان مکالمه (دقیقه و ثانیه)',
            'مجموع مکالمه (ثانیه)',
            'طولانی‌ترین مکالمه با',
            'مدت طولانی‌ترین مکالمه',
            'مجموع زمان انتظار در صف',
            'انتظار در صف (ثانیه)',
        ];

        const escapeCsv = (val: any) => {
            const s = val === null || val === undefined ? '' : String(val);
            if (s.includes(',') || s.includes('"') || s.includes('\n')) {
                return `"${s.replace(/"/g, '""')}"`;
            }
            return s;
        };

        const csvLines = [
            headers.join(','),
            ...rows
                .filter((r) => r.summary)
                .map(({ user, summary }) => {
                    const s = summary!;
                    const respondersText =
                        s.responders.length > 0
                            ? s.responders
                                  .map(
                                      (r) =>
                                          `${r.name} (${r.callSharePercent}% | ${r.answeredCallsCount} تماس | ${r.totalTalkFormatted})`
                                  )
                                  .join(' ؛ ')
                            : 'بدون مکالمه';
                    return [
                        user.FullName || 'بدون نام',
                        s.formattedPhone,
                        s.totalCallAttempts,
                        s.answeredCallsCount,
                        respondersText,
                        s.totalTalkFormatted,
                        s.totalTalkSeconds,
                        s.longestCall ? s.longestCall.responderName : '-',
                        s.longestCall ? s.longestCall.durationFormatted : '-',
                        s.totalQueueWaitFormatted,
                        s.totalQueueWaitSeconds,
                    ]
                        .map(escapeCsv)
                        .join(',');
                }),
        ];

        const blob = new Blob(['\uFEFF' + csvLines.join('\n')], {
            type: 'text/csv;charset=utf-8;',
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `customer_call_analytics_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    return (
        <div
            className="bg-white dark:bg-slate-800 rounded-2xl shadow-md border border-sky-200 dark:border-sky-900/60 p-4 sm:p-5 mb-6 space-y-4"
            dir="rtl"
        >
            {/* Panel Header */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-700">
                <div className="flex items-start gap-3">
                    <div className="p-2.5 rounded-xl bg-sky-100 dark:bg-sky-950/70 text-sky-600 dark:text-sky-400 shrink-0">
                        <PhoneCall className="w-5 h-5" />
                    </div>
                    <div>
                        <h3 className="text-sm sm:text-base font-black text-slate-800 dark:text-white">
                            تحلیل مکالمات تلفنی به تفکیک هر شماره تماس (سانترال VoIP)
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            مشاهده پاسخ‌دهندگان با نام کامل، سهم درصدی هر پاسخ‌دهنده، مجموع زمان مکالمه، طولانی‌ترین مکالمه و زمان انتظار در صف ({loadedCount.toLocaleString('fa-IR')} از {users.length.toLocaleString('fa-IR')} شماره بارگذاری شده)
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={onLoadPageAnalytics}
                        disabled={isBatchLoading || users.length === 0}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-60"
                    >
                        {isBatchLoading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                            <RefreshCw className="w-4 h-4" />
                        )}
                        <span>
                            {isBatchLoading
                                ? `در حال دریافت (${batchProgress.done.toLocaleString('fa-IR')} از ${batchProgress.total.toLocaleString('fa-IR')})...`
                                : 'دریافت آمار مکالمات (دسته جدید)'}
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={handleExportCsv}
                        disabled={loadedCount === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                    >
                        <Download className="w-4 h-4" />
                        <span>خروجی اکسل/CSV</span>
                    </button>

                    {onClose && (
                        <button
                            type="button"
                            onClick={onClose}
                            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-600 dark:text-slate-300 transition"
                            title="بستن پنل آمار مکالمات"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    )}
                </div>
            </div>

            {/* Aggregate Summary Strip */}
            {loadedCount > 0 && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">شماره‌های دارای تماس</span>
                        <div className="text-base font-black text-slate-800 dark:text-white mt-0.5 font-mono">
                            {aggregateStats.withCallsCount.toLocaleString('fa-IR')} <span className="text-xs font-normal">از {loadedCount.toLocaleString('fa-IR')}</span>
                        </div>
                    </div>
                    <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50">
                        <span className="text-[11px] text-emerald-700 dark:text-emerald-300">کل مکالمات پاسخ‌داده‌شده</span>
                        <div className="text-base font-black text-emerald-800 dark:text-emerald-100 mt-0.5 font-mono">
                            {aggregateStats.totalAnswered.toLocaleString('fa-IR')} تماس
                        </div>
                    </div>
                    <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/50">
                        <span className="text-[11px] text-indigo-700 dark:text-indigo-300">مجموع مکالمات بارگذاری‌شده</span>
                        <div className="text-sm sm:text-base font-black text-indigo-900 dark:text-indigo-100 mt-0.5 font-mono">
                            {aggregateStats.totalTalkMinutes.toLocaleString('fa-IR')} دقیقه و {aggregateStats.totalTalkRemainderSec.toLocaleString('fa-IR')} ثانیه
                        </div>
                    </div>
                    <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50">
                        <span className="text-[11px] text-amber-700 dark:text-amber-300">مجموع انتظار صف</span>
                        <div className="text-sm sm:text-base font-black text-amber-900 dark:text-amber-100 mt-0.5 font-mono">
                            {aggregateStats.totalWaitMinutes.toLocaleString('fa-IR')} دقیقه و {aggregateStats.totalWaitRemainderSec.toLocaleString('fa-IR')} ثانیه
                        </div>
                    </div>
                </div>
            )}

            {/* Date Range Sync Bar (Connected to CRM Date Filter) */}
            {onDateFilterChange && (
                <div className="bg-slate-50/90 dark:bg-slate-900/50 rounded-xl p-3 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 text-xs font-black text-slate-700 dark:text-slate-200 ml-1">
                                <Calendar className="w-4 h-4 text-sky-500" />
                                <span>بازه زمانی تحلیل مکالمات (VoIP و CRM):</span>
                            </span>
                            {DATE_PRESETS.map((preset) => {
                                const isActive = datePreset === preset.value;
                                return (
                                    <button
                                        key={preset.value}
                                        type="button"
                                        onClick={() =>
                                            onDateFilterChange({
                                                datePreset: preset.value,
                                                dateFrom: preset.value === 'custom' ? dateFrom : '',
                                                dateTo: preset.value === 'custom' ? dateTo : '',
                                            })
                                        }
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition border ${
                                            isActive
                                                ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                                        }`}
                                    >
                                        {preset.label}
                                    </button>
                                );
                            })}
                        </div>

                        {activeDateRangeLabel && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px] font-bold">
                                بازه فعال: {activeDateRangeLabel}
                            </span>
                        )}
                    </div>

                    {datePreset === 'custom' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 pt-1 items-end">
                            <div>
                                <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                                    از تاریخ:
                                </label>
                                <PersianDatePicker
                                    value={dateFrom}
                                    onChange={(val) =>
                                        onDateFilterChange({
                                            datePreset: 'custom',
                                            dateFrom: val,
                                            dateTo,
                                        })
                                    }
                                    placeholder="انتخاب تاریخ شروع"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                                    تا تاریخ:
                                </label>
                                <PersianDatePicker
                                    value={dateTo}
                                    onChange={(val) =>
                                        onDateFilterChange({
                                            datePreset: 'custom',
                                            dateFrom,
                                            dateTo: val,
                                        })
                                    }
                                    placeholder="انتخاب تاریخ پایان"
                                />
                            </div>
                            {(dateFrom || dateTo) && (
                                <button
                                    type="button"
                                    onClick={() =>
                                        onDateFilterChange({
                                            datePreset: 'all',
                                            dateFrom: '',
                                            dateTo: '',
                                        })
                                    }
                                    className="px-3 py-2 rounded-lg text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition w-fit"
                                >
                                    حذف بازه تاریخی
                                </button>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Segmented Mode Switcher: Responder Champion vs Hot Numbers vs Customer Breakdown */}
            <div className="flex flex-wrap items-center gap-2 bg-slate-100 dark:bg-slate-900/70 p-1.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80">
                <button
                    type="button"
                    onClick={() => setViewMode('responders')}
                    className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-black transition-all ${
                        viewMode === 'responders'
                            ? 'bg-amber-500 text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                    }`}
                >
                    <Crown className="w-4 h-4" />
                    <span>قهرمان بازه و سهم پاسخ‌دهندگان</span>
                    {periodRespondersSummary.responders.length > 0 && (
                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                            viewMode === 'responders'
                                ? 'bg-white/25 text-white'
                                : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                        }`}>
                            {periodRespondersSummary.responders.length.toLocaleString('fa-IR')} نفر
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => setViewMode('hot_numbers')}
                    className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-black transition-all ${
                        viewMode === 'hot_numbers'
                            ? 'bg-rose-600 text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                    }`}
                >
                    <Flame className="w-4 h-4" />
                    <span>شماره‌های داغ</span>
                    {hotNumbersSummary.hotNumbers.filter((h) => h.isHotNumber).length > 0 && (
                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                            viewMode === 'hot_numbers'
                                ? 'bg-white/25 text-white'
                                : 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                        }`}>
                            {hotNumbersSummary.hotNumbers.filter((h) => h.isHotNumber).length.toLocaleString('fa-IR')} شماره
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => setViewMode('peak_hours')}
                    className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-black transition-all ${
                        viewMode === 'peak_hours'
                            ? 'bg-indigo-600 text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                    }`}
                >
                    <Clock className="w-4 h-4" />
                    <span>ساعات شلوغی و خارج از وقت کاری</span>
                    {hourlyAndOffHoursSummary.offHoursTotalCalls > 0 && (
                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                            viewMode === 'peak_hours'
                                ? 'bg-white/25 text-white'
                                : 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                        }`}>
                            {hourlyAndOffHoursSummary.offHoursTotalCalls.toLocaleString('fa-IR')} خارج از وقت
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => setViewMode('customers')}
                    className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-black transition-all ${
                        viewMode === 'customers'
                            ? 'bg-sky-600 text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                    }`}
                >
                    <PhoneCall className="w-4 h-4" />
                    <span>جزئیات به تفکیک هر شماره تماس</span>
                </button>
            </div>

            {viewMode === 'responders' ? (
                <PeriodResponderChampionView
                    summary={periodRespondersSummary}
                    trendSummary={periodTrendSummary}
                    isBatchLoading={isBatchLoading}
                    batchProgress={batchProgress}
                    onLoadAllFilteredAnalytics={onLoadAllFilteredAnalytics}
                    onLoadPageAnalytics={onLoadPageAnalytics}
                    onAliasesChanged={onAliasesChanged}
                    onSelectMultiDayPreset={
                        onDateFilterChange
                            ? (preset) =>
                                  onDateFilterChange({
                                      datePreset: preset,
                                      dateFrom: '',
                                      dateTo: '',
                                  })
                            : undefined
                    }
                />
            ) : viewMode === 'hot_numbers' ? (
                <HotNumbersPanelView
                    summary={hotNumbersSummary}
                    isBatchLoading={isBatchLoading}
                    batchProgress={batchProgress}
                    onLoadAllFilteredAnalytics={onLoadAllFilteredAnalytics}
                    onLoadPageAnalytics={onLoadPageAnalytics}
                    onViewCustomerDetails={onViewCustomerDetails}
                />
            ) : viewMode === 'peak_hours' ? (
                <PeakHoursAndOffHoursView
                    summary={hourlyAndOffHoursSummary}
                    totalDistinctPhonesInScope={periodRespondersSummary.totalDistinctPhonesInScope}
                    loadedDistinctPhonesCount={periodRespondersSummary.loadedDistinctPhonesCount}
                    isBatchLoading={isBatchLoading}
                    batchProgress={batchProgress}
                    onLoadAllFilteredAnalytics={onLoadAllFilteredAnalytics}
                    onLoadPageAnalytics={onLoadPageAnalytics}
                />
            ) : (
                <>
            {/* Filter & Sort Toolbar */}
            <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5">
                <div className="relative flex-1 max-w-md">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="جستجو بر اساس شماره تماس، نام مشتری یا نام پاسخ‌دهنده..."
                        className="w-full pr-9 pl-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500/30"
                    />
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                    {/* Sort Selector */}
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                        <ArrowUpDown className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">مرتب‌سازی:</span>
                        <select
                            value={sortBy}
                            onChange={(e) => setSortBy(e.target.value as AnalyticsPanelSortBy)}
                            className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 outline-none cursor-pointer"
                        >
                            <option value="default" className="dark:bg-slate-800">ترتیب فعلی لیست</option>
                            <option value="talk_desc" className="dark:bg-slate-800">بیشترین زمان مکالمه</option>
                            <option value="talk_asc" className="dark:bg-slate-800">کمترین زمان مکالمه</option>
                            <option value="responders_desc" className="dark:bg-slate-800">بیشترین تعداد افراد پاسخ‌دهنده</option>
                            <option value="responders_asc" className="dark:bg-slate-800">کمترین تعداد افراد پاسخ‌دهنده</option>
                            <option value="longest_desc" className="dark:bg-slate-800">طولانی‌ترین تک‌مکالمه</option>
                            <option value="calls_desc" className="dark:bg-slate-800">بیشترین تعداد تماس پاسخ‌داده‌شده</option>
                            <option value="wait_desc" className="dark:bg-slate-800">بیشترین زمان انتظار در صف</option>
                        </select>
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={onlyWithCalls}
                            onChange={(e) => setOnlyWithCalls(e.target.checked)}
                            className="w-4 h-4 rounded text-sky-600 focus:ring-sky-500"
                        />
                        <span>فقط شماره‌های دارای سابقه تماس</span>
                    </label>
                </div>
            </div>

            {/* Data Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                <table className="w-full text-xs text-right">
                    <thead className="bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                        <tr>
                            <th className="py-3 px-3 font-black whitespace-nowrap">شماره تماس / مشتری</th>
                            <th className="py-3 px-3 font-black min-w-[260px]">پاسخ‌دهندگان (نام) و سهم هر کدام (٪)</th>
                            <th className="py-3 px-3 font-black whitespace-nowrap">مجموع زمان مکالمه</th>
                            <th className="py-3 px-3 font-black whitespace-nowrap">طولانی‌ترین مکالمه با</th>
                            <th className="py-3 px-3 font-black whitespace-nowrap">مجموع انتظار در صف</th>
                            <th className="py-3 px-3 font-black whitespace-nowrap text-center">عملیات</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                        {rows.length === 0 ? (
                            <tr>
                                <td colSpan={6} className="py-8 text-center text-slate-400">
                                    موردی یافت نشد.
                                </td>
                            </tr>
                        ) : (
                            rows.map(({ user, phone10, summary }) => {
                                const isLoadingRow = phone10 ? loadingPhone10Set.has(phone10) : false;

                                return (
                                    <tr key={user.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-700/30 align-top">
                                        {/* Customer & Phone */}
                                        <td className="py-3 px-3 whitespace-nowrap">
                                            <div className="font-bold text-slate-800 dark:text-slate-100">
                                                {user.FullName || 'بدون نام'}
                                            </div>
                                            <div className="font-mono text-[11px] text-sky-600 dark:text-sky-400 mt-0.5" dir="ltr">
                                                {summary ? summary.formattedPhone : user.Number}
                                            </div>
                                            {summary && (
                                                <div className="text-[10px] text-slate-400 mt-0.5">
                                                    {summary.answeredCallsCount.toLocaleString('fa-IR')} پاسخ / {summary.totalCallAttempts.toLocaleString('fa-IR')} کل تماس
                                                </div>
                                            )}
                                        </td>

                                        {/* Responders & Percentage */}
                                        <td className="py-3 px-3">
                                            {isLoadingRow ? (
                                                <span className="inline-flex items-center gap-1 text-slate-400">
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
                                                    در حال دریافت...
                                                </span>
                                            ) : !summary ? (
                                                <button
                                                    type="button"
                                                    onClick={() => onLoadSingleAnalytics(user.Number)}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 font-bold text-[11px]"
                                                >
                                                    <PhoneCall className="w-3 h-3" />
                                                    دریافت آمار تماس
                                                </button>
                                            ) : summary.responders.length === 0 ? (
                                                <span className="text-slate-400">
                                                    {summary.totalCallAttempts > 0
                                                        ? 'بدون تماس پاسخ‌داده‌شده'
                                                        : 'سابقه تماس ثبت نشده'}
                                                </span>
                                            ) : (
                                                <div className="flex flex-col gap-1.5">
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/70 text-[10px] font-black">
                                                            <Users className="w-3 h-3" />
                                                            {summary.responders.length.toLocaleString('fa-IR')} نفر پاسخ‌دهنده
                                                        </span>
                                                    </div>
                                                    {summary.responders.map((r) => (
                                                        <div
                                                            key={r.key}
                                                            className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-900/60 px-2.5 py-1 rounded-lg border border-slate-200/70 dark:border-slate-700/70"
                                                        >
                                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                                <Users className="w-3 h-3 text-sky-500 shrink-0" />
                                                                <span className="font-bold text-slate-800 dark:text-slate-100">
                                                                    {r.name}
                                                                </span>
                                                                {r.isNameResolved && r.rawFormatted && r.rawFormatted !== r.name && (
                                                                    <span className="text-[10px] font-mono text-slate-400" dir="ltr">
                                                                        ({r.rawFormatted})
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="flex items-center gap-1.5 shrink-0">
                                                                <span className="text-[10px] text-slate-500 font-mono">
                                                                    {r.answeredCallsCount.toLocaleString('fa-IR')} تماس • {r.totalTalkFormatted}
                                                                </span>
                                                                <span className="px-1.5 py-0.5 rounded-md bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-200 font-black font-mono text-[10px]">
                                                                    {formatPercentFa(r.callSharePercent)}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </td>

                                        {/* Total Talk Time */}
                                        <td className="py-3 px-3 whitespace-nowrap">
                                            {summary ? (
                                                <span className="inline-flex items-center gap-1 font-bold font-mono text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 rounded-lg border border-emerald-200/60 dark:border-emerald-800/50">
                                                    <Clock className="w-3.5 h-3.5 shrink-0" />
                                                    {summary.totalTalkFormatted}
                                                </span>
                                            ) : (
                                                <span className="text-slate-300 dark:text-slate-600">-</span>
                                            )}
                                        </td>

                                        {/* Longest Call */}
                                        <td className="py-3 px-3 whitespace-nowrap">
                                            {summary ? (
                                                summary.longestCall ? (
                                                    <div className="flex flex-col gap-0.5">
                                                        <span className="inline-flex items-center gap-1 font-bold text-indigo-700 dark:text-indigo-300">
                                                            <Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                                            {summary.longestCall.responderName}
                                                        </span>
                                                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                                            {summary.longestCall.durationFormatted}
                                                        </span>
                                                    </div>
                                                ) : (
                                                    <span className="text-slate-400">-</span>
                                                )
                                            ) : (
                                                <span className="text-slate-300 dark:text-slate-600">-</span>
                                            )}
                                        </td>

                                        {/* Total Queue Wait */}
                                        <td className="py-3 px-3 whitespace-nowrap">
                                            {summary ? (
                                                <span className="inline-flex items-center gap-1 font-bold font-mono text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2 py-1 rounded-lg border border-amber-200/60 dark:border-amber-800/50">
                                                    <Hourglass className="w-3.5 h-3.5 shrink-0" />
                                                    {summary.totalQueueWaitFormatted}
                                                </span>
                                            ) : (
                                                <span className="text-slate-300 dark:text-slate-600">-</span>
                                            )}
                                        </td>

                                        {/* Actions */}
                                        <td className="py-3 px-3 whitespace-nowrap text-center">
                                            <div className="inline-flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => onViewCustomerDetails(user)}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-sky-50 dark:bg-slate-700 dark:hover:bg-sky-900/40 text-slate-700 dark:text-slate-200 hover:text-sky-700 text-[11px] font-bold transition"
                                                    title="مشاهده پرونده و جزئیات تماس‌ها"
                                                >
                                                    <Eye className="w-3.5 h-3.5" />
                                                    <span>پرونده</span>
                                                </button>
                                                {summary && (
                                                    <button
                                                        type="button"
                                                        onClick={() => onLoadSingleAnalytics(user.Number)}
                                                        disabled={isLoadingRow}
                                                        className="p-1.5 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-900/30 transition"
                                                        title="بروزرسانی آمار این شماره"
                                                    >
                                                        <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRow ? 'animate-spin' : ''}`} />
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>
                </>
            )}
        </div>
    );
};

export default CustomerCallAnalyticsPanel;

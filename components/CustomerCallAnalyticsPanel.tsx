import React, { useMemo, useState } from 'react';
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
    CheckCircle2,
    Loader2,
} from 'lucide-react';
import type { User, StaffUser } from '../types';
import {
    CustomerCallAnalyticsSummary,
    formatPercentFa,
    normalizePhone10,
} from '../utils/customerCallAnalytics';

interface CustomerCallAnalyticsPanelProps {
    users: User[];
    analyticsByPhone10: Record<string, CustomerCallAnalyticsSummary>;
    loadingPhone10Set: Set<string>;
    isBatchLoading: boolean;
    batchProgress: { done: number; total: number };
    onLoadPageAnalytics: () => void;
    onLoadSingleAnalytics: (phone: string) => void;
    onViewCustomerDetails: (user: User) => void;
    onClose: () => void;
    staffUsers?: StaffUser[];
}

export const CustomerCallAnalyticsPanel: React.FC<CustomerCallAnalyticsPanelProps> = ({
    users,
    analyticsByPhone10,
    loadingPhone10Set,
    isBatchLoading,
    batchProgress,
    onLoadPageAnalytics,
    onLoadSingleAnalytics,
    onViewCustomerDetails,
    onClose,
}) => {
    const [searchQuery, setSearchQuery] = useState('');
    const [onlyWithCalls, setOnlyWithCalls] = useState(false);

    const rows = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return users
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
    }, [users, analyticsByPhone10, searchQuery, onlyWithCalls]);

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
                            مشاهده پاسخ‌دهندگان با نام کامل، سهم درصدی هر پاسخ‌دهنده، مجموع زمان مکالمه، طولانی‌ترین مکالمه و زمان انتظار در صف برای مشتریان صفحه فعلی ({loadedCount.toLocaleString('fa-IR')} از {users.length.toLocaleString('fa-IR')} شماره بارگذاری شده)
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
                                : 'دریافت آمار مکالمات این صفحه'}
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

                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-600 dark:text-slate-300 transition"
                        title="بستن پنل آمار مکالمات"
                    >
                        <X className="w-4 h-4" />
                    </button>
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

            {/* Filter Toolbar */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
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
        </div>
    );
};

export default CustomerCallAnalyticsPanel;

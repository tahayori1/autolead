import React, { useState } from 'react';
import {
    PhoneCall,
    Clock,
    Users,
    Trophy,
    Hourglass,
    RefreshCw,
    Headphones,
    Edit2,
    Check,
    X,
    Percent,
    Phone,
} from 'lucide-react';
import type { StaffUser } from '../types';
import {
    CustomerCallAnalyticsSummary,
    formatPercentFa,
    saveResponderAlias,
} from '../utils/customerCallAnalytics';

interface CustomerCallAnalyticsCardProps {
    summary: CustomerCallAnalyticsSummary;
    customerName?: string | null;
    isLoading?: boolean;
    onRefresh?: () => void;
    staffUsers?: StaffUser[];
    onAliasesChanged?: () => void;
    compact?: boolean;
}

const BAR_COLORS = [
    'bg-sky-500',
    'bg-emerald-500',
    'bg-indigo-500',
    'bg-amber-500',
    'bg-purple-500',
    'bg-rose-500',
];

const formatJalaliDateTime = (dateStr?: string) => {
    if (!dateStr) return '';
    try {
        const parsed = new Date(dateStr.replace(' ', 'T'));
        if (isNaN(parsed.getTime())) return dateStr;
        return new Intl.DateTimeFormat('fa-IR', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        }).format(parsed);
    } catch {
        return dateStr;
    }
};

export const CustomerCallAnalyticsCard: React.FC<CustomerCallAnalyticsCardProps> = ({
    summary,
    customerName,
    isLoading = false,
    onRefresh,
    staffUsers = [],
    onAliasesChanged,
    compact = false,
}) => {
    const [editingResponderKey, setEditingResponderKey] = useState<string | null>(null);
    const [aliasInput, setAliasInput] = useState<string>('');

    const handleStartEditAlias = (rawIdentifier: string, currentName: string, isResolved: boolean) => {
        setEditingResponderKey(rawIdentifier);
        setAliasInput(isResolved ? currentName : '');
    };

    const handleSaveAlias = (rawIdentifier: string) => {
        if (!aliasInput.trim()) return;
        saveResponderAlias(rawIdentifier, aliasInput.trim());
        setEditingResponderKey(null);
        setAliasInput('');
        if (onAliasesChanged) onAliasesChanged();
    };

    const staffNameOptions = Array.from(
        new Set(
            staffUsers
                .map((s) => (s.fullName || s.full_name || s.username || '').trim())
                .filter(Boolean)
        )
    );

    return (
        <div
            className={`bg-white dark:bg-slate-900 rounded-2xl border border-sky-200/80 dark:border-sky-900/50 shadow-sm overflow-hidden ${
                compact ? 'p-3 space-y-3' : 'p-4 space-y-4'
            }`}
            dir="rtl"
        >
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2 flex-wrap">
                    <span className="p-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 border border-sky-200/70 dark:border-sky-800/70">
                        <PhoneCall className="w-4 h-4" />
                    </span>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="text-xs sm:text-sm font-black text-slate-800 dark:text-white">
                                آمار و تحلیل مکالمات سانترال (VoIP)
                            </h4>
                            <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-mono text-[11px] font-bold"
                                dir="ltr"
                            >
                                <Phone className="w-3 h-3 text-sky-500" />
                                {summary.formattedPhone}
                            </span>
                            {customerName && (
                                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                    ({customerName})
                                </span>
                            )}
                            {summary.activeDateRangeLabel && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[10px] font-bold">
                                    بازه: {summary.activeDateRangeLabel}
                                </span>
                            )}
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                            کل تماس‌های ثبت‌شده: <strong>{summary.totalCallAttempts.toLocaleString('fa-IR')}</strong> تماس
                            {' • '}
                            پاسخ‌داده‌شده: <strong className="text-emerald-600 dark:text-emerald-400">{summary.answeredCallsCount.toLocaleString('fa-IR')}</strong>
                            {' • '}
                            بی‌پاسخ: <strong className="text-amber-600 dark:text-amber-400">{summary.unansweredCallsCount.toLocaleString('fa-IR')}</strong>
                        </p>
                    </div>
                </div>

                {onRefresh && (
                    <button
                        type="button"
                        onClick={onRefresh}
                        disabled={isLoading}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 dark:hover:bg-sky-900/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[11px] font-bold transition disabled:opacity-50"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                        <span>بروزرسانی</span>
                    </button>
                )}
            </div>

            {isLoading && summary.rawRecordsCount === 0 && !summary.totalRecordsBeforeDateFilter ? (
                <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin text-sky-500" />
                    <span>در حال دریافت و تحلیل مکالمات شماره {summary.formattedPhone}...</span>
                </div>
            ) : summary.totalCallAttempts === 0 ? (
                <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/40 rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
                    {summary.activeDateRangeLabel ? (
                        <span>
                            برای شماره <span className="font-mono font-bold" dir="ltr">{summary.formattedPhone}</span> در بازه زمانی «<strong>{summary.activeDateRangeLabel}</strong>» مکالمه‌ای ثبت نشده است
                            {summary.totalRecordsBeforeDateFilter && summary.totalRecordsBeforeDateFilter > 0
                                ? ` (مجموع رکوردها در کل تاریخ: ${summary.totalRecordsBeforeDateFilter.toLocaleString('fa-IR')}).`
                                : '.'}
                        </span>
                    ) : (
                        <span>
                            هیچ سابقه مکالمه‌ای برای شماره <span className="font-mono font-bold" dir="ltr">{summary.formattedPhone}</span> در سانترال یافت نشد.
                        </span>
                    )}
                </div>
            ) : (
                <>
                    {/* Top KPI Metrics Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {/* Total Talk Time */}
                        <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-800/50 flex flex-col justify-between">
                            <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                <span>مجموع زمان مکالمه</span>
                            </div>
                            <div className="mt-1.5 text-sm font-black text-emerald-900 dark:text-emerald-100 font-mono">
                                {summary.totalTalkFormatted}
                            </div>
                            <span className="text-[10px] text-emerald-700/80 dark:text-emerald-300/80 mt-0.5">
                                در {summary.answeredCallsCount.toLocaleString('fa-IR')} مکالمه پاسخ‌داده‌شده
                            </span>
                        </div>

                        {/* Longest Call */}
                        <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/25 border border-indigo-200/80 dark:border-indigo-800/50 flex flex-col justify-between">
                            <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                                <Trophy className="w-3.5 h-3.5 shrink-0" />
                                <span>طولانی‌ترین مکالمه</span>
                            </div>
                            {summary.longestCall ? (
                                <>
                                    <div className="mt-1.5 text-xs sm:text-sm font-black text-indigo-950 dark:text-indigo-100">
                                        با: {summary.longestCall.responderName}
                                    </div>
                                    <div className="flex items-center justify-between gap-2 mt-0.5 text-[10px] text-indigo-700 dark:text-indigo-300">
                                        <span className="font-mono font-bold">{summary.longestCall.durationFormatted}</span>
                                        {summary.longestCall.callTime && (
                                            <span className="font-mono opacity-80" dir="ltr">
                                                {formatJalaliDateTime(summary.longestCall.callTime)}
                                            </span>
                                        )}
                                    </div>
                                </>
                            ) : (
                                <div className="mt-1.5 text-xs font-bold text-slate-400">
                                    مکالمه پاسخ‌داده‌شده‌ای ثبت نشده
                                </div>
                            )}
                        </div>

                        {/* Total Queue Wait Time */}
                        <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/50 flex flex-col justify-between">
                            <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                                <Hourglass className="w-3.5 h-3.5 shrink-0" />
                                <span>مجموع زمان انتظار در صف</span>
                            </div>
                            <div className="mt-1.5 text-sm font-black text-amber-950 dark:text-amber-100 font-mono">
                                {summary.totalQueueWaitFormatted}
                            </div>
                            <span className="text-[10px] text-amber-700/80 dark:text-amber-300/80 mt-0.5">
                                در مجموع {summary.totalCallAttempts.toLocaleString('fa-IR')} تماس ورودی/خروجی
                            </span>
                        </div>
                    </div>

                    {/* Responders Share Breakdown */}
                    <div className="bg-slate-50/80 dark:bg-slate-800/40 rounded-xl p-3 border border-slate-200/70 dark:border-slate-700/60 space-y-2.5">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-black text-slate-700 dark:text-slate-200">
                                <Users className="w-4 h-4 text-sky-500" />
                                <span>پاسخ‌دهندگان تماس و سهم هر کدام (٪)</span>
                            </div>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                {summary.responders.length > 0
                                    ? `${summary.responders.length.toLocaleString('fa-IR')} پاسخ‌دهنده در مکالمات این شماره`
                                    : 'بدون مکالمه پاسخ‌داده‌شده'}
                            </span>
                        </div>

                        {summary.responders.length === 0 ? (
                            <p className="text-xs text-slate-400 py-2 text-center">
                                هنوز هیچ پاسخ‌دهنده‌ای مکالمه بالای ۵ ثانیه با این شماره نداشته است.
                            </p>
                        ) : (
                            <div className="space-y-2">
                                {summary.responders.map((resp, idx) => {
                                    const barColor = BAR_COLORS[idx % BAR_COLORS.length];
                                    const isEditing = editingResponderKey === resp.rawIdentifier && resp.rawIdentifier !== '';

                                    return (
                                        <div
                                            key={resp.key}
                                            className="bg-white dark:bg-slate-900/80 rounded-xl p-2.5 border border-slate-200/80 dark:border-slate-700/70 space-y-1.5"
                                        >
                                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-800 dark:text-slate-100">
                                                        <Headphones className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                                                        <span>{resp.name}</span>
                                                    </span>

                                                    {resp.isNameResolved && resp.rawFormatted && resp.rawFormatted !== resp.name && (
                                                        <span
                                                            className="text-[10px] font-mono text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded"
                                                            dir="ltr"
                                                        >
                                                            {resp.rawFormatted}
                                                        </span>
                                                    )}

                                                    {!resp.isNameResolved && resp.rawIdentifier && (
                                                        <span className="text-[10px] text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 rounded border border-amber-200/70 dark:border-amber-800/60">
                                                            شماره خط/داخلی (نام ثبت نشده)
                                                        </span>
                                                    )}

                                                    {resp.rawIdentifier && !isEditing && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleStartEditAlias(resp.rawIdentifier, resp.name, resp.isNameResolved)}
                                                            className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                                                            title="تعیین یا ویرایش نام پاسخ‌دهنده برای این خط"
                                                        >
                                                            <Edit2 className="w-3 h-3" />
                                                            <span>{resp.isNameResolved ? 'ویرایش نام' : 'تعیین نام'}</span>
                                                        </button>
                                                    )}
                                                </div>

                                                <div className="flex items-center gap-2 text-xs">
                                                    <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                                                        {resp.answeredCallsCount.toLocaleString('fa-IR')} تماس • {resp.totalTalkFormatted}
                                                    </span>
                                                    <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-200 font-black font-mono text-xs border border-sky-200 dark:border-sky-800">
                                                        <Percent className="w-3 h-3" />
                                                        {formatPercentFa(resp.callSharePercent)}
                                                    </span>
                                                </div>
                                            </div>

                                            {/* Inline Alias Assignment */}
                                            {isEditing && (
                                                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                                    <input
                                                        type="text"
                                                        list={`staff-alias-list-${resp.key}`}
                                                        value={aliasInput}
                                                        onChange={(e) => setAliasInput(e.target.value)}
                                                        placeholder="نام و نام خانوادگی کارشناس پاسخ‌دهنده..."
                                                        className="flex-1 min-w-[160px] px-2.5 py-1 text-xs rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-white outline-none"
                                                    />
                                                    <datalist id={`staff-alias-list-${resp.key}`}>
                                                        {staffNameOptions.map((n) => (
                                                            <option key={n} value={n} />
                                                        ))}
                                                    </datalist>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleSaveAlias(resp.rawIdentifier)}
                                                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1"
                                                    >
                                                        <Check className="w-3 h-3" />
                                                        ذخیره نام
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setEditingResponderKey(null)}
                                                        className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold inline-flex items-center gap-1"
                                                    >
                                                        <X className="w-3 h-3" />
                                                        لغو
                                                    </button>
                                                </div>
                                            )}

                                            {/* Progress Bar */}
                                            <div className="flex items-center gap-2">
                                                <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                                    <div
                                                        className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                                                        style={{ width: `${Math.min(100, Math.max(2, resp.callSharePercent))}%` }}
                                                    />
                                                </div>
                                                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono shrink-0">
                                                    سهم زمان مکالمه: {formatPercentFa(resp.durationSharePercent)}
                                                </span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </>
            )}
        </div>
    );
};

export default CustomerCallAnalyticsCard;

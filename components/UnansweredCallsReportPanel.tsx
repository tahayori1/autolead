import React, { useMemo, useState } from 'react';
import {
    AlertTriangle,
    ArrowDownLeft,
    ArrowUpRight,
    BarChart3,
    Briefcase,
    CheckCircle2,
    Clock,
    Download,
    Eye,
    Flame,
    Headphones,
    Hourglass,
    Layers,
    Loader2,
    Moon,
    Phone,
    PhoneIncoming,
    PhoneMissed,
    PhoneOutgoing,
    RefreshCw,
    Search,
    Sunrise,
    Sunset,
    Users,
} from 'lucide-react';
import {
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    Legend,
    Pie,
    PieChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';
import type { User } from '../types';
import { LeadStatus } from '../types';
import {
    DateRangeMs,
    NormalizedReportCallLog,
    UnansweredCallsAnalyticsSummary,
    analyzeUnansweredCalls,
    formatMinutesSeconds,
    isTimestampInDateRange,
} from '../utils/customerCallAnalytics';

interface UnansweredCallsReportPanelProps {
    normalizedCallLogs: NormalizedReportCallLog[];
    users: User[];
    dateRange?: DateRangeMs | null;
    loadedVoipPhonesCount: number;
    totalVoipScopeCount: number;
    isBatchLoading: boolean;
    batchProgress: { done: number; total: number };
    onLoadNextVoipBatch: () => void;
    onLoadAllVoip: () => void;
    onViewCustomerDetails: (
        user: User,
        initialTab?: 'COMBINED_HISTORY' | 'EDIT_LEAD' | 'BEHAVIOR_RATING' | 'SURVEYS'
    ) => void;
    onShowToast?: (message: string, type?: 'success' | 'error') => void;
}

const formatWaitSecFa = (sec: number): string => {
    if (!sec || sec <= 0) return '۰ ثانیه';
    if (sec < 60) return `${sec.toLocaleString('fa-IR')} ثانیه`;
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return rem > 0
        ? `${mins.toLocaleString('fa-IR')} دقیقه و ${rem.toLocaleString('fa-IR')} ثانیه`
        : `${mins.toLocaleString('fa-IR')} دقیقه`;
};

const getLeadStatusLabelFa = (status?: string): string => {
    switch (status) {
        case LeadStatus.NEW:
            return 'جدید';
        case LeadStatus.CONTACTED:
            return 'تماس گرفته شده';
        case LeadStatus.NO_ANSWER:
            return 'پاسخ نداد';
        case LeadStatus.MEETING:
            return 'جلسه حضوری';
        case LeadStatus.NEGOTIATION:
            return 'در حال مذاکره';
        case LeadStatus.WON:
            return 'موفق (خرید)';
        case LeadStatus.LOST:
            return 'ناموفق';
        default:
            return 'نامشخص';
    }
};

const CustomChartTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
        return (
            <div className="bg-slate-900 text-white px-3 py-2.5 rounded-xl shadow-xl border border-slate-700 text-xs font-bold space-y-1">
                {label !== undefined && <p className="text-slate-300 border-b border-slate-700 pb-1">{label}</p>}
                {payload.map((entry: any, idx: number) => (
                    <p key={idx} style={{ color: entry.color || entry.fill || '#fff' }}>
                        {entry.name}: {Number(entry.value || 0).toLocaleString('fa-IR')}
                    </p>
                ))}
            </div>
        );
    }
    return null;
};

export const UnansweredCallsReportPanel: React.FC<UnansweredCallsReportPanelProps> = ({
    normalizedCallLogs,
    users,
    dateRange = null,
    loadedVoipPhonesCount,
    totalVoipScopeCount,
    isBatchLoading,
    batchProgress,
    onLoadNextVoipBatch,
    onLoadAllVoip,
    onViewCustomerDetails,
    onShowToast,
}) => {
    const [detailView, setDetailView] = useState<'calls' | 'customers' | 'crmLeads'>('calls');
    const [followUpFilter, setFollowUpFilter] = useState<'all' | 'pending' | 'followed_up'>('all');
    const [directionFilter, setDirectionFilter] = useState<'all' | 'INBOUND' | 'OUTBOUND'>('all');
    const [statusFilter, setStatusFilter] = useState<'all' | 'NO_ANSWER' | 'MISSED' | 'BUSY' | 'REJECTED'>('all');
    const [workHoursFilter, setWorkHoursFilter] = useState<'all' | 'working_hours' | 'off_hours' | 'before_work' | 'after_work'>('all');
    const [selectedHourFilter, setSelectedHourFilter] = useState<number | null>(null);
    const [responderFilter, setResponderFilter] = useState<string>('');
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [visibleCount, setVisibleCount] = useState<number>(50);

    const summary = useMemo<UnansweredCallsAnalyticsSummary>(
        () => analyzeUnansweredCalls(normalizedCallLogs, users, dateRange),
        [normalizedCallLogs, users, dateRange]
    );

    const crmNoAnswerLeads = useMemo(() => {
        const list = users.filter((u) => (u.leadStatus || LeadStatus.NEW) === LeadStatus.NO_ANSWER);
        if (!dateRange || (dateRange.startMs === null && dateRange.endMs === null)) return list;
        return list.filter((u) => isTimestampInDateRange(u.RegisterTime || u.createdAt, dateRange));
    }, [users, dateRange]);

    const availableResponders = useMemo(
        () => summary.responderBreakdown.map((r) => r.name).filter(Boolean),
        [summary.responderBreakdown]
    );

    const filteredCalls = useMemo(() => {
        let list = summary.calls;
        if (followUpFilter === 'pending') list = list.filter((c) => !c.followedUpLater);
        else if (followUpFilter === 'followed_up') list = list.filter((c) => c.followedUpLater);

        if (directionFilter !== 'all') list = list.filter((c) => c.callType === directionFilter);
        if (statusFilter !== 'all') list = list.filter((c) => c.callStatus === statusFilter);
        if (workHoursFilter === 'working_hours') list = list.filter((c) => c.workPeriodType === 'working_hours');
        else if (workHoursFilter === 'off_hours') list = list.filter((c) => c.isOffHours);
        else if (workHoursFilter === 'before_work') list = list.filter((c) => c.workPeriodType === 'before_work');
        else if (workHoursFilter === 'after_work') list = list.filter((c) => c.workPeriodType === 'after_work');

        if (selectedHourFilter !== null) list = list.filter((c) => c.hour === selectedHourFilter);
        if (responderFilter) list = list.filter((c) => (c.agentName?.trim() || 'سیستم خودکار') === responderFilter);

        if (searchQuery.trim()) {
            const q = searchQuery.trim().toLowerCase();
            list = list.filter(
                (c) =>
                    c.customerName.toLowerCase().includes(q) ||
                    c.customerNumber.toLowerCase().includes(q) ||
                    c.customerFormatted.toLowerCase().includes(q) ||
                    c.agentName.toLowerCase().includes(q) ||
                    c.queueName.toLowerCase().includes(q) ||
                    c.causeLabelFa.toLowerCase().includes(q) ||
                    (c.matchedUser?.CarModel || '').toLowerCase().includes(q)
            );
        }
        return list;
    }, [
        summary.calls,
        followUpFilter,
        directionFilter,
        statusFilter,
        workHoursFilter,
        selectedHourFilter,
        responderFilter,
        searchQuery,
    ]);

    const filteredCustomers = useMemo(() => {
        let list = summary.customerSummaries;
        if (followUpFilter === 'pending') list = list.filter((c) => c.pendingFollowUpCount > 0);
        else if (followUpFilter === 'followed_up') list = list.filter((c) => c.pendingFollowUpCount === 0);

        if (directionFilter === 'INBOUND') list = list.filter((c) => c.inboundUnanswered > 0);
        else if (directionFilter === 'OUTBOUND') list = list.filter((c) => c.outboundUnanswered > 0);

        if (responderFilter) list = list.filter((c) => c.lastAgentName === responderFilter);

        if (searchQuery.trim()) {
            const q = searchQuery.trim().toLowerCase();
            list = list.filter(
                (c) =>
                    c.customerName.toLowerCase().includes(q) ||
                    c.customerFormatted.toLowerCase().includes(q) ||
                    c.phone10.toLowerCase().includes(q) ||
                    c.carModel.toLowerCase().includes(q) ||
                    c.lastAgentName.toLowerCase().includes(q) ||
                    c.lastQueueName.toLowerCase().includes(q)
            );
        }
        return list;
    }, [summary.customerSummaries, followUpFilter, directionFilter, responderFilter, searchQuery]);

    const filteredCrmLeads = useMemo(() => {
        if (!searchQuery.trim()) return crmNoAnswerLeads;
        const q = searchQuery.trim().toLowerCase();
        return crmNoAnswerLeads.filter(
            (u) =>
                (u.FullName || '').toLowerCase().includes(q) ||
                (u.Number || '').toLowerCase().includes(q) ||
                (u.CarModel || '').toLowerCase().includes(q) ||
                (u.Province || '').toLowerCase().includes(q)
        );
    }, [crmNoAnswerLeads, searchQuery]);

    const handleExportCsv = () => {
        const headers = [
            'جهت تماس',
            'نام مشتری',
            'شماره تماس',
            'خودرو',
            'کارشناس / داخلی',
            'صف',
            'علت / وضعیت',
            'انتظار صف (ثانیه)',
            'وضعیت ساعت کاری نمایندگی',
            'وضعیت پیگیری بعدی',
            'تاریخ و زمان',
        ];
        const esc = (v: any) => {
            const s = v === null || v === undefined ? '' : String(v);
            return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
        };
        const rows = filteredCalls.map((c) =>
            [
                c.callType === 'INBOUND' ? 'ورودی از مشتری' : 'خروجی به مشتری',
                c.customerName || c.matchedUser?.FullName || 'ناشناس',
                c.customerFormatted,
                c.matchedUser?.CarModel || '-',
                c.agentName,
                c.queueName || 'مستقیم',
                c.causeLabelFa,
                c.waitSec,
                c.workPeriodType === 'working_hours'
                    ? 'ساعت کاری نمایندگی (۰۸:۳۰ تا ۲۰)'
                    : c.workPeriodType === 'before_work'
                    ? 'خارج از وقت (قبل ۰۸:۳۰)'
                    : c.workPeriodType === 'after_work'
                    ? 'خارج از وقت (بعد ۲۰:۰۰)'
                    : 'بدون ساعت دقیق',
                c.followedUpLater
                    ? `پاسخ داده شده (${c.followUpCall?.agentName || ''} - ${c.followUpCall?.dateDisplay || ''})`
                    : 'نیازمند پیگیری فوری',
                c.dateDisplay,
            ]
                .map(esc)
                .join(',')
        );
        const blob = new Blob(['\uFEFF' + [headers.join(','), ...rows].join('\n')], {
            type: 'text/csv;charset=utf-8;',
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `unanswered_calls_report_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        onShowToast?.('گزارش تماس‌های بی‌پاسخ در فایل CSV دانلود شد', 'success');
    };

    // Show full 24h profile whenever there's activity, or 06..23 window
    const hourlyChartData = useMemo(() => {
        return summary.hourlyBreakdown.filter((h) => (h.hour >= 6 && h.hour <= 23) || h.total > 0);
    }, [summary.hourlyBreakdown]);

    const verdictText = useMemo(() => {
        if (summary.totalUnanswered === 0) {
            return 'در بازه انتخاب‌شده تماس بی‌پاسخی ثبت نشده است.';
        }
        if (summary.callsWithTimeCount === 0) {
            return 'ساعت دقیق برای تماس‌های این بازه ثبت نشده است تا تفکیک ساعتی و وقت کاری محاسبه شود.';
        }
        const majorityOutside = summary.offHoursUnansweredCount > summary.workingHoursUnansweredCount;
        const shareText = majorityOutside
            ? `بیشتر تماس‌های بی‌پاسخ (${summary.offHoursPercent.toLocaleString('fa-IR')}٪ — ${summary.offHoursUnansweredCount.toLocaleString('fa-IR')} از ${summary.callsWithTimeCount.toLocaleString('fa-IR')} تماس) خارج از ساعات کاری نمایندگی (قبل ۰۸:۳۰ یا بعد ۲۰:۰۰) بوده است.`
            : `بیشتر تماس‌های بی‌پاسخ (${summary.workingHoursPercent.toLocaleString('fa-IR')}٪ — ${summary.workingHoursUnansweredCount.toLocaleString('fa-IR')} از ${summary.callsWithTimeCount.toLocaleString('fa-IR')} تماس) در ساعات کاری نمایندگی (۰۸:۳۰ تا ۲۰:۰۰) رخ داده است و ${summary.offHoursPercent.toLocaleString('fa-IR')}٪ خارج از ساعات کاری بوده است.`;

        const peakText = summary.peakUnansweredHour
            ? ` بیشترین تراکم تماس بی‌پاسخ در بازه ساعت ${summary.peakUnansweredHour.rangeLabel} با ${summary.peakUnansweredHour.total.toLocaleString('fa-IR')} تماس (${summary.peakUnansweredHour.sharePercent.toLocaleString('fa-IR')}٪ کل بی‌پاسخ‌ها) ثبت شده است.`
            : '';

        return shareText + peakText;
    }, [summary]);

    return (
        <div className="space-y-6">
            {/* VoIP Loader & Quick Action Banner */}
            <div className="bg-gradient-to-l from-rose-50 via-amber-50/50 to-white dark:from-slate-800 dark:to-slate-800/90 border border-rose-200/80 dark:border-slate-700 rounded-[24px] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                    <div className="p-2.5 rounded-xl bg-rose-600 text-white shrink-0 shadow-sm">
                        <PhoneMissed className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="text-sm font-black text-slate-800 dark:text-white">
                                پایش و تحلیل جامع تماس‌های بی‌پاسخ (VoIP + CRM)
                            </h4>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300">
                                بازه فعال: {summary.periodLabel}
                            </span>
                        </div>
                        <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                            {loadedVoipPhonesCount > 0
                                ? `اطلاعات VoIP برای ${loadedVoipPhonesCount.toLocaleString('fa-IR')} شماره مشتری از ${totalVoipScopeCount.toLocaleString('fa-IR')} مشتری بارگذاری شده و با لاگ‌های CRM ترکیب شده است.`
                                : 'برای تحلیل کامل تماس‌های بی‌پاسخ VoIP مشتریان، روی دکمه‌های بارگذاری کلیک کنید.'}
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={onLoadNextVoipBatch}
                        disabled={isBatchLoading || totalVoipScopeCount === 0}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-sm transition disabled:opacity-60 cursor-pointer"
                    >
                        {isBatchLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                        <span>
                            {isBatchLoading
                                ? `در حال دریافت (${batchProgress.done.toLocaleString('fa-IR')} از ${batchProgress.total.toLocaleString('fa-IR')})...`
                                : 'دریافت ۵۰ مشتری VoIP جدید'}
                        </span>
                    </button>

                    {loadedVoipPhonesCount < totalVoipScopeCount && (
                        <button
                            type="button"
                            onClick={onLoadAllVoip}
                            disabled={isBatchLoading || totalVoipScopeCount === 0}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-sm transition disabled:opacity-60 cursor-pointer"
                        >
                            <Phone className="w-3.5 h-3.5" />
                            <span>دریافت همه مشتریان ({totalVoipScopeCount.toLocaleString('fa-IR')})</span>
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={handleExportCsv}
                        disabled={filteredCalls.length === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-sm transition disabled:opacity-50 cursor-pointer"
                    >
                        <Download className="w-4 h-4" />
                        <span>خروجی CSV</span>
                    </button>
                </div>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                <div className="bg-white dark:bg-slate-800 p-5 rounded-[24px] shadow-sm border border-slate-100 dark:border-slate-700">
                    <div className="flex items-start justify-between">
                        <div>
                            <p className="text-xs font-bold text-slate-400">کل تماس‌های بی‌پاسخ</p>
                            <h3 className="text-3xl font-black text-rose-600 dark:text-rose-400 font-mono mt-1">
                                {summary.totalUnanswered.toLocaleString('fa-IR')}
                            </h3>
                        </div>
                        <div className="p-2.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400">
                            <PhoneMissed className="w-5 h-5" />
                        </div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-bold">
                        <span className="px-2 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
                            ورودی: {summary.inboundUnansweredCount.toLocaleString('fa-IR')}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300">
                            خروجی: {summary.outboundUnansweredCount.toLocaleString('fa-IR')}
                        </span>
                        {summary.totalCallsInPeriod > 0 && (
                            <span className="text-slate-400">
                                ({summary.unansweredRatePercent.toLocaleString('fa-IR')}٪ کل تماس‌ها)
                            </span>
                        )}
                    </div>
                </div>

                <div className="bg-white dark:bg-slate-800 p-5 rounded-[24px] shadow-sm border border-amber-200/80 dark:border-amber-900/50">
                    <div className="flex items-start justify-between">
                        <div>
                            <p className="text-xs font-bold text-amber-600 dark:text-amber-400">نیازمند پیگیری فوری</p>
                            <h3 className="text-3xl font-black text-slate-800 dark:text-white font-mono mt-1">
                                {summary.pendingFollowUpCount.toLocaleString('fa-IR')}
                            </h3>
                        </div>
                        <div className="p-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400">
                            <AlertTriangle className="w-5 h-5" />
                        </div>
                    </div>
                    <p className="mt-3 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        مربوط به{' '}
                        <span className="text-amber-600 dark:text-amber-400 font-black">
                            {summary.uniquePendingCustomersCount.toLocaleString('fa-IR')}
                        </span>{' '}
                        مشتری یکتا بدون تماس موفق بعدی
                    </p>
                </div>

                <div className="bg-white dark:bg-slate-800 p-5 rounded-[24px] shadow-sm border border-emerald-200/70 dark:border-emerald-900/40">
                    <div className="flex items-start justify-between">
                        <div>
                            <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400">پیگیری‌شده در تماس بعدی</p>
                            <h3 className="text-3xl font-black text-emerald-600 dark:text-emerald-400 font-mono mt-1">
                                {summary.followedUpCount.toLocaleString('fa-IR')}
                            </h3>
                        </div>
                        <div className="p-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="w-5 h-5" />
                        </div>
                    </div>
                    <p className="mt-3 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        نرخ بازیابی (پاسخ بعدی):{' '}
                        <span className="text-emerald-600 dark:text-emerald-400 font-black font-mono">
                            {summary.recoveryRatePercent.toLocaleString('fa-IR')}٪
                        </span>
                    </p>
                </div>

                <div className="bg-white dark:bg-slate-800 p-5 rounded-[24px] shadow-sm border border-violet-200/70 dark:border-violet-900/40">
                    <div className="flex items-start justify-between">
                        <div>
                            <p className="text-xs font-bold text-violet-600 dark:text-violet-400">بی‌پاسخ خارج از وقت کاری</p>
                            <h3 className="text-3xl font-black text-violet-600 dark:text-violet-400 font-mono mt-1">
                                {summary.offHoursUnansweredCount.toLocaleString('fa-IR')}
                            </h3>
                        </div>
                        <div className="p-2.5 rounded-2xl bg-violet-50 dark:bg-violet-950/40 text-violet-600 dark:text-violet-400">
                            <Moon className="w-5 h-5" />
                        </div>
                    </div>
                    <p className="mt-3 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-black text-violet-600 dark:text-violet-300">
                            {summary.offHoursPercent.toLocaleString('fa-IR')}٪
                        </span>{' '}
                        خارج از ساعات ۰۸:۳۰ تا ۲۰:۰۰ • انتظار صف: {formatWaitSecFa(summary.avgWaitSec)}
                    </p>
                </div>
            </div>

            {/* Dedicated Working Hours vs Outside Working Hours & Peak Hours Analysis Card */}
            <div className="bg-white dark:bg-slate-800 rounded-[28px] p-6 shadow-sm border border-slate-100 dark:border-slate-700 space-y-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div>
                        <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
                            <Briefcase className="w-5 h-5 text-indigo-500" />
                            تحلیل زمان وقوع تماس‌های بی‌پاسخ (ساعات کاری نمایندگی و اوج بی‌پاسخی)
                        </h3>
                        <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                            {verdictText}
                        </p>
                    </div>
                    <span className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 text-[11px] font-black shrink-0 self-start">
                        ساعات کاری نمایندگی: ۰۸:۳۰ تا ۲۰:۰۰
                    </span>
                </div>

                {/* Working Hours vs Off-Hours Comparison + Shift Breakdown */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Left: Inside Working Hours vs Outside Working Hours */}
                    <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-900/40 border border-slate-200/70 dark:border-slate-700/70 space-y-4">
                        <div className="flex items-center justify-between text-xs font-black">
                            <span className="text-slate-700 dark:text-slate-200">
                                مقایسه درون ساعات کاری و خارج از ساعات کاری
                            </span>
                            <span className="text-[11px] text-slate-400 font-bold">
                                مبنا: {summary.callsWithTimeCount.toLocaleString('fa-IR')} تماس دارای ساعت دقیق
                            </span>
                        </div>

                        {/* Split progress bar */}
                        <div className="w-full h-4 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-700 flex">
                            {summary.workingHoursPercent > 0 && (
                                <div
                                    className="bg-amber-500 h-full transition-all"
                                    style={{ width: `${summary.workingHoursPercent}%` }}
                                    title={`درون ساعات کاری: ${summary.workingHoursPercent}٪`}
                                />
                            )}
                            {summary.beforeWorkPercent > 0 && (
                                <div
                                    className="bg-sky-500 h-full transition-all"
                                    style={{ width: `${summary.beforeWorkPercent}%` }}
                                    title={`قبل از ۰۸:۳۰: ${summary.beforeWorkPercent}٪`}
                                />
                            )}
                            {summary.afterWorkPercent > 0 && (
                                <div
                                    className="bg-violet-600 h-full transition-all"
                                    style={{ width: `${summary.afterWorkPercent}%` }}
                                    title={`بعد از ۲۰:۰۰: ${summary.afterWorkPercent}٪`}
                                />
                            )}
                        </div>

                        {/* 3 Breakdown Cards */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <button
                                type="button"
                                onClick={() => {
                                    setWorkHoursFilter((prev) => (prev === 'working_hours' ? 'all' : 'working_hours'));
                                    setSelectedHourFilter(null);
                                    setDetailView('calls');
                                    setVisibleCount(50);
                                }}
                                className={`text-right p-3 rounded-xl border transition cursor-pointer ${
                                    workHoursFilter === 'working_hours'
                                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-400 ring-2 ring-amber-400/30'
                                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-amber-300'
                                }`}
                            >
                                <div className="flex items-center justify-between text-[11px] font-black text-amber-700 dark:text-amber-300">
                                    <span>ساعات کاری</span>
                                    <Briefcase className="w-3.5 h-3.5" />
                                </div>
                                <div className="mt-1.5 text-xl font-black font-mono text-slate-800 dark:text-white">
                                    {summary.workingHoursUnansweredCount.toLocaleString('fa-IR')}
                                    <span className="text-xs text-amber-600 dark:text-amber-400 mr-1.5">
                                        ({summary.workingHoursPercent.toLocaleString('fa-IR')}٪)
                                    </span>
                                </div>
                                <div className="text-[10px] text-slate-400 font-bold mt-1">
                                    ۰۸:۳۰ تا ۲۰:۰۰ • ورودی: {summary.workingHoursInboundCount.toLocaleString('fa-IR')}
                                </div>
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setWorkHoursFilter((prev) => (prev === 'before_work' ? 'all' : 'before_work'));
                                    setSelectedHourFilter(null);
                                    setDetailView('calls');
                                    setVisibleCount(50);
                                }}
                                className={`text-right p-3 rounded-xl border transition cursor-pointer ${
                                    workHoursFilter === 'before_work'
                                        ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-400 ring-2 ring-sky-400/30'
                                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-sky-300'
                                }`}
                            >
                                <div className="flex items-center justify-between text-[11px] font-black text-sky-700 dark:text-sky-300">
                                    <span>قبل از شروع کار</span>
                                    <Sunrise className="w-3.5 h-3.5" />
                                </div>
                                <div className="mt-1.5 text-xl font-black font-mono text-slate-800 dark:text-white">
                                    {summary.beforeWorkUnansweredCount.toLocaleString('fa-IR')}
                                    <span className="text-xs text-sky-600 dark:text-sky-400 mr-1.5">
                                        ({summary.beforeWorkPercent.toLocaleString('fa-IR')}٪)
                                    </span>
                                </div>
                                <div className="text-[10px] text-slate-400 font-bold mt-1">
                                    ۰۰:۰۰ تا ۰۸:۳۰ (خارج از وقت)
                                </div>
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setWorkHoursFilter((prev) => (prev === 'after_work' ? 'all' : 'after_work'));
                                    setSelectedHourFilter(null);
                                    setDetailView('calls');
                                    setVisibleCount(50);
                                }}
                                className={`text-right p-3 rounded-xl border transition cursor-pointer ${
                                    workHoursFilter === 'after_work'
                                        ? 'bg-violet-50 dark:bg-violet-950/40 border-violet-400 ring-2 ring-violet-400/30'
                                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-violet-300'
                                }`}
                            >
                                <div className="flex items-center justify-between text-[11px] font-black text-violet-700 dark:text-violet-300">
                                    <span>پس از پایان کار</span>
                                    <Sunset className="w-3.5 h-3.5" />
                                </div>
                                <div className="mt-1.5 text-xl font-black font-mono text-slate-800 dark:text-white">
                                    {summary.afterWorkUnansweredCount.toLocaleString('fa-IR')}
                                    <span className="text-xs text-violet-600 dark:text-violet-400 mr-1.5">
                                        ({summary.afterWorkPercent.toLocaleString('fa-IR')}٪)
                                    </span>
                                </div>
                                <div className="text-[10px] text-slate-400 font-bold mt-1">
                                    ۲۰:۰۰ تا ۲۴:۰۰ (خارج از وقت)
                                </div>
                            </button>
                        </div>

                        {/* Shift Breakdown Bars */}
                        <div className="space-y-2 pt-1">
                            <p className="text-[11px] font-black text-slate-600 dark:text-slate-300">
                                توزیع تماس‌های بی‌پاسخ در نوبت‌های روز:
                            </p>
                            {summary.shiftBreakdown.map((shift) => (
                                <div key={shift.id} className="space-y-1">
                                    <div className="flex items-center justify-between text-[11px] font-bold">
                                        <div className="flex items-center gap-1.5">
                                            <span
                                                className={`w-2 h-2 rounded-full ${
                                                    shift.isOffHours ? 'bg-violet-500' : 'bg-amber-500'
                                                }`}
                                            />
                                            <span className="text-slate-700 dark:text-slate-200">{shift.label}</span>
                                            <span className="text-[10px] text-slate-400 font-mono">({shift.timeRange})</span>
                                        </div>
                                        <div className="flex items-center gap-2 font-mono">
                                            <span className="text-slate-800 dark:text-white font-black">
                                                {shift.total.toLocaleString('fa-IR')} تماس
                                            </span>
                                            <span className="text-[10px] text-slate-400">
                                                ({shift.sharePercent.toLocaleString('fa-IR')}٪)
                                            </span>
                                        </div>
                                    </div>
                                    <div className="w-full h-1.5 rounded-full bg-slate-200/70 dark:bg-slate-700 overflow-hidden">
                                        <div
                                            className={`h-full rounded-full ${
                                                shift.isOffHours ? 'bg-violet-500' : 'bg-amber-500'
                                            }`}
                                            style={{ width: `${shift.sharePercent}%` }}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Right: Top Peak Hours Ranking */}
                    <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-900/40 border border-slate-200/70 dark:border-slate-700/70 space-y-4">
                        <div className="flex items-center justify-between text-xs font-black">
                            <span className="text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                                <Flame className="w-4 h-4 text-rose-500" />
                                پرتکرارترین ساعات تماس‌های بی‌پاسخ
                            </span>
                            {selectedHourFilter !== null && (
                                <button
                                    type="button"
                                    onClick={() => setSelectedHourFilter(null)}
                                    className="text-[10px] px-2 py-0.5 rounded-lg bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 font-black cursor-pointer"
                                >
                                    حذف فیلتر ساعت ✕
                                </button>
                            )}
                        </div>

                        {/* Peak Working vs Peak Off-Hours Summary */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-amber-200/70 dark:border-amber-800/40">
                                <div className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                    اوج بی‌پاسخی در ساعات کاری
                                </div>
                                {summary.peakWorkingHour ? (
                                    <>
                                        <div className="text-sm font-black text-slate-800 dark:text-white mt-1">
                                            {summary.peakWorkingHour.rangeLabel}
                                        </div>
                                        <div className="text-[11px] font-bold text-slate-500 mt-0.5">
                                            {summary.peakWorkingHour.total.toLocaleString('fa-IR')} تماس ({summary.peakWorkingHour.sharePercent.toLocaleString('fa-IR')}٪)
                                        </div>
                                    </>
                                ) : (
                                    <div className="text-xs text-slate-400 font-bold mt-1">ثبت نشده</div>
                                )}
                            </div>

                            <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-violet-200/70 dark:border-violet-800/40">
                                <div className="text-[10px] font-bold text-violet-600 dark:text-violet-400">
                                    اوج بی‌پاسخی خارج از وقت کاری
                                </div>
                                {summary.peakOffHoursHour ? (
                                    <>
                                        <div className="text-sm font-black text-slate-800 dark:text-white mt-1">
                                            {summary.peakOffHoursHour.rangeLabel}
                                        </div>
                                        <div className="text-[11px] font-bold text-slate-500 mt-0.5">
                                            {summary.peakOffHoursHour.total.toLocaleString('fa-IR')} تماس ({summary.peakOffHoursHour.sharePercent.toLocaleString('fa-IR')}٪)
                                        </div>
                                    </>
                                ) : (
                                    <div className="text-xs text-slate-400 font-bold mt-1">ثبت نشده</div>
                                )}
                            </div>
                        </div>

                        {/* Top 6 Peak Hour Slots List */}
                        {summary.topUnansweredHours.length === 0 ? (
                            <div className="py-8 text-center text-xs text-slate-400 font-bold">
                                ساعتی با تماس بی‌پاسخ در این بازه ثبت نشده است.
                            </div>
                        ) : (
                            <div className="space-y-2">
                                {summary.topUnansweredHours.map((slot, idx) => {
                                    const isSelected = selectedHourFilter === slot.hour;
                                    return (
                                        <button
                                            key={slot.hour}
                                            type="button"
                                            onClick={() => {
                                                setSelectedHourFilter(isSelected ? null : slot.hour);
                                                setDetailView('calls');
                                                setVisibleCount(50);
                                            }}
                                            className={`w-full text-right p-2.5 rounded-xl border transition flex items-center justify-between gap-2 cursor-pointer ${
                                                isSelected
                                                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-400 ring-2 ring-rose-400/30'
                                                    : 'bg-white dark:bg-slate-800 border-slate-200/80 dark:border-slate-700 hover:border-rose-300'
                                            }`}
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <span
                                                    className={`w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-black font-mono shrink-0 ${
                                                        idx === 0
                                                            ? 'bg-rose-600 text-white'
                                                            : idx === 1
                                                            ? 'bg-amber-500 text-white'
                                                            : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                                    }`}
                                                >
                                                    {(idx + 1).toLocaleString('fa-IR')}
                                                </span>
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                        <span className="text-xs font-black text-slate-800 dark:text-white">
                                                            ساعت {slot.rangeLabel}
                                                        </span>
                                                        <span
                                                            className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                                                                slot.isOffHoursBucket
                                                                    ? 'bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300'
                                                                    : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                                                            }`}
                                                        >
                                                            {slot.isOffHoursBucket ? 'خارج از وقت کاری' : 'ساعت کاری'}
                                                        </span>
                                                    </div>
                                                    <div className="text-[10px] text-slate-400 font-bold mt-0.5">
                                                        ورودی: {slot.inbound.toLocaleString('fa-IR')} | خروجی: {slot.outbound.toLocaleString('fa-IR')} | منتظر پیگیری: {slot.pending.toLocaleString('fa-IR')}
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="text-left shrink-0 font-mono">
                                                <div className="text-sm font-black text-rose-600 dark:text-rose-400">
                                                    {slot.total.toLocaleString('fa-IR')}
                                                </div>
                                                <div className="text-[10px] text-slate-400 font-bold">
                                                    {slot.sharePercent.toLocaleString('fa-IR')}٪
                                                </div>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Charts Row */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Hourly Distribution Chart */}
                <div className="lg:col-span-2 bg-white dark:bg-slate-800 p-6 rounded-[28px] shadow-sm border border-slate-100 dark:border-slate-700">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
                        <div>
                            <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
                                <BarChart3 className="w-5 h-5 text-rose-500" />
                                نمودار ساعتی تماس‌های بی‌پاسخ (ورودی و خروجی)
                            </h3>
                            <p className="text-[11px] text-slate-400 font-bold mt-0.5">
                                مقایسه تماس‌های بی‌پاسخ ورودی (از دست رفته مشتری) و خروجی در ساعات مختلف شبانه‌روز
                            </p>
                        </div>
                        {summary.peakUnansweredHour && (
                            <span className="px-3 py-1 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-black border border-rose-200/70 dark:border-rose-800/50 self-start">
                                اوج بی‌پاسخی: {summary.peakUnansweredHour.rangeLabel} ({summary.peakUnansweredHour.total.toLocaleString('fa-IR')} تماس)
                            </span>
                        )}
                    </div>

                    <div className="h-[260px] w-full">
                        {hourlyChartData.some((h) => h.total > 0) ? (
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={hourlyChartData} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#94a3b8' }} allowDecimals={false} />
                                    <Tooltip content={<CustomChartTooltip />} cursor={{ fill: 'rgba(244,63,94,0.06)' }} />
                                    <Legend wrapperStyle={{ fontSize: '11px', fontWeight: 700 }} />
                                    <Bar dataKey="inbound" name="ورودی از دست رفته" stackId="a" fill="#f43f5e" radius={[0, 0, 0, 0]} />
                                    <Bar dataKey="outbound" name="خروجی بدون پاسخ" stackId="a" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer>
                        ) : (
                            <div className="h-full flex items-center justify-center text-xs text-slate-400 font-bold">
                                داده‌ای برای نمایش نمودار ساعتی در این بازه وجود ندارد.
                            </div>
                        )}
                    </div>
                </div>

                {/* Status / Cause Donut */}
                <div className="bg-white dark:bg-slate-800 p-6 rounded-[28px] shadow-sm border border-slate-100 dark:border-slate-700 flex flex-col justify-between">
                    <div>
                        <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
                            <Layers className="w-5 h-5 text-amber-500" />
                            تفکیک وضعیت بی‌پاسخ‌ها
                        </h3>
                        <p className="text-[11px] text-slate-400 font-bold mt-0.5">
                            علت قطع یا عدم برقراری مکالمه
                        </p>
                    </div>

                    <div className="h-[200px] w-full my-2">
                        {summary.statusBreakdown.length > 0 ? (
                            <ResponsiveContainer width="100%" height="100%">
                                <PieChart>
                                    <Pie
                                        data={summary.statusBreakdown}
                                        dataKey="count"
                                        nameKey="label"
                                        cx="50%"
                                        cy="50%"
                                        innerRadius={48}
                                        outerRadius={78}
                                        paddingAngle={4}
                                    >
                                        {summary.statusBreakdown.map((item) => (
                                            <Cell key={item.status} fill={item.color} />
                                        ))}
                                    </Pie>
                                    <Tooltip content={<CustomChartTooltip />} />
                                </PieChart>
                            </ResponsiveContainer>
                        ) : (
                            <div className="h-full flex items-center justify-center text-xs text-slate-400 font-bold">
                                بدون مورد بی‌پاسخ
                            </div>
                        )}
                    </div>

                    <div className="space-y-1.5">
                        {summary.statusBreakdown.map((s) => (
                            <div key={s.status} className="flex items-center justify-between text-xs font-bold px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900/50">
                                <div className="flex items-center gap-2">
                                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                                    <span className="text-slate-700 dark:text-slate-200">{s.label}</span>
                                </div>
                                <span className="font-mono font-black text-slate-800 dark:text-white">
                                    {s.count.toLocaleString('fa-IR')}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Queue & Extension Breakdown */}
            {(summary.queueBreakdown.length > 0 || summary.responderBreakdown.length > 0) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="bg-white dark:bg-slate-800 p-5 rounded-[24px] shadow-sm border border-slate-100 dark:border-slate-700">
                        <h4 className="text-sm font-black text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                            <Headphones className="w-4 h-4 text-sky-500" />
                            بی‌پاسخی به تفکیک صف تماس (Queue)
                        </h4>
                        <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                            {summary.queueBreakdown.slice(0, 8).map((q) => (
                                <div
                                    key={q.name}
                                    className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/40 text-xs"
                                >
                                    <div className="min-w-0">
                                        <p className="font-black text-slate-800 dark:text-white truncate">{q.name}</p>
                                        <p className="text-[10px] text-slate-400 font-bold mt-0.5">
                                            ورودی: {q.inbound.toLocaleString('fa-IR')} | خروجی: {q.outbound.toLocaleString('fa-IR')}
                                            {q.avgWaitSec > 0 && ` • میانگین انتظار: ${formatWaitSecFa(q.avgWaitSec)}`}
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        {q.pending > 0 && (
                                            <span className="px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 text-[10px] font-black">
                                                {q.pending.toLocaleString('fa-IR')} بی‌پاسخ باز
                                            </span>
                                        )}
                                        <span className="px-2.5 py-1 rounded-lg bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 font-mono font-black">
                                            {q.total.toLocaleString('fa-IR')}
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="bg-white dark:bg-slate-800 p-5 rounded-[24px] shadow-sm border border-slate-100 dark:border-slate-700">
                        <h4 className="text-sm font-black text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                            <Users className="w-4 h-4 text-indigo-500" />
                            بی‌پاسخی به تفکیک داخلی / کارشناس
                        </h4>
                        <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                            {summary.responderBreakdown.slice(0, 8).map((r) => (
                                <div
                                    key={r.name}
                                    className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/40 text-xs"
                                >
                                    <div className="min-w-0">
                                        <p className="font-black text-slate-800 dark:text-white truncate">{r.name}</p>
                                        <p className="text-[10px] text-slate-400 font-bold mt-0.5">
                                            ورودی از دست رفته: {r.inbound.toLocaleString('fa-IR')} | خروجی بی‌پاسخ: {r.outbound.toLocaleString('fa-IR')}
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        {r.pending > 0 && (
                                            <span className="px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 text-[10px] font-black">
                                                {r.pending.toLocaleString('fa-IR')} منتظر پیگیری
                                            </span>
                                        )}
                                        <span className="px-2.5 py-1 rounded-lg bg-slate-200/80 dark:bg-slate-700 text-slate-800 dark:text-white font-mono font-black">
                                            {r.total.toLocaleString('fa-IR')}
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* Main Interactive Table & Filters Card */}
            <div className="bg-white dark:bg-slate-800 rounded-[32px] p-6 shadow-sm border border-slate-100 dark:border-slate-700 space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div>
                        <h3 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
                            <PhoneMissed className="w-5 h-5 text-rose-500" />
                            جزئیات تماس‌ها و صف پیگیری مشتریان بی‌پاسخ
                        </h3>
                        <p className="text-xs text-slate-400 font-bold mt-0.5">
                            تشخیص خودکار تماس‌هایی که پس از بی‌پاسخی هنوز مکالمه موفقی برای آن‌ها ثبت نشده است
                        </p>
                    </div>

                    {/* View Switcher */}
                    <div className="flex flex-wrap gap-1.5 bg-slate-100 dark:bg-slate-900/60 p-1 rounded-xl self-start">
                        {[
                            {
                                id: 'calls',
                                label: 'لیست تماس‌های بی‌پاسخ',
                                count: summary.totalUnanswered,
                            },
                            {
                                id: 'customers',
                                label: 'صف مشتریان (تجمیعی)',
                                count: summary.uniqueCustomersCount,
                            },
                            {
                                id: 'crmLeads',
                                label: 'وضعیت «پاسخ نداد» در CRM',
                                count: crmNoAnswerLeads.length,
                            },
                        ].map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => {
                                    setDetailView(tab.id as any);
                                    setVisibleCount(50);
                                }}
                                className={`px-3 py-1.5 rounded-lg text-xs font-black transition flex items-center gap-1.5 cursor-pointer ${
                                    detailView === tab.id
                                        ? 'bg-rose-600 text-white shadow-sm'
                                        : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800'
                                }`}
                            >
                                <span>{tab.label}</span>
                                <span
                                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                                        detailView === tab.id
                                            ? 'bg-white/20 text-white'
                                            : 'bg-white dark:bg-slate-800 text-slate-500'
                                    }`}
                                >
                                    {tab.count.toLocaleString('fa-IR')}
                                </span>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Filters Bar */}
                <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-700/60">
                    <div className="relative flex-1 min-w-[220px]">
                        <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => {
                                setSearchQuery(e.target.value);
                                setVisibleCount(50);
                            }}
                            placeholder="جستجوی نام مشتری، شماره، خودرو، صف یا کارشناس..."
                            className="w-full pl-3 pr-9 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-rose-500/20 text-slate-800 dark:text-slate-200"
                        />
                    </div>

                    {detailView !== 'crmLeads' && (
                        <>
                            <select
                                value={followUpFilter}
                                onChange={(e) => {
                                    setFollowUpFilter(e.target.value as any);
                                    setVisibleCount(50);
                                }}
                                className="px-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl outline-none text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                                <option value="all">همه وضعیت‌های پیگیری</option>
                                <option value="pending">⚠️ نیازمند پیگیری فوری</option>
                                <option value="followed_up">✅ پیگیری‌شده در تماس بعدی</option>
                            </select>

                            <select
                                value={directionFilter}
                                onChange={(e) => {
                                    setDirectionFilter(e.target.value as any);
                                    setVisibleCount(50);
                                }}
                                className="px-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl outline-none text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                                <option value="all">همه جهت‌ها</option>
                                <option value="INBOUND">📥 ورودی از مشتری (از دست رفته)</option>
                                <option value="OUTBOUND">📤 خروجی به مشتری (پاسخ نداد)</option>
                            </select>

                            {detailView === 'calls' && (
                                <>
                                    <select
                                        value={statusFilter}
                                        onChange={(e) => {
                                            setStatusFilter(e.target.value as any);
                                            setVisibleCount(50);
                                        }}
                                        className="px-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl outline-none text-slate-700 dark:text-slate-200 cursor-pointer"
                                    >
                                        <option value="all">همه وضعیت‌های تماس</option>
                                        <option value="NO_ANSWER">بدون پاسخ</option>
                                        <option value="MISSED">از دست رفته</option>
                                        <option value="BUSY">مشغول</option>
                                        <option value="REJECTED">رد شده</option>
                                    </select>

                                    <select
                                        value={workHoursFilter}
                                        onChange={(e) => {
                                            setWorkHoursFilter(e.target.value as any);
                                            setVisibleCount(50);
                                        }}
                                        className="px-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl outline-none text-slate-700 dark:text-slate-200 cursor-pointer"
                                    >
                                        <option value="all">همه ساعات</option>
                                        <option value="working_hours">🏢 فقط ساعات کاری (۰۸:۳۰ تا ۲۰:۰۰)</option>
                                        <option value="off_hours">🌙 کل خارج از وقت کاری</option>
                                        <option value="before_work">🌅 فقط قبل از ۰۸:۳۰</option>
                                        <option value="after_work">🌃 فقط بعد از ۲۰:۰۰</option>
                                    </select>
                                </>
                            )}

                            <select
                                value={responderFilter}
                                onChange={(e) => {
                                    setResponderFilter(e.target.value);
                                    setVisibleCount(50);
                                }}
                                className="px-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl outline-none text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                                <option value="">همه داخلی‌ها / کارشناسان</option>
                                {availableResponders.map((r) => (
                                    <option key={r} value={r}>
                                        {r}
                                    </option>
                                ))}
                            </select>
                        </>
                    )}
                </div>

                {/* View 1: Individual Unanswered Calls Table */}
                {detailView === 'calls' && (
                    <>
                        <div className="overflow-x-auto">
                            <table className="w-full text-right text-xs">
                                <thead>
                                    <tr className="border-b border-slate-100 dark:border-slate-700 text-slate-400 font-bold">
                                        <th className="py-3 px-3">جهت</th>
                                        <th className="py-3 px-3">مشتری و شماره</th>
                                        <th className="py-3 px-3">داخلی / کارشناس</th>
                                        <th className="py-3 px-3">علت / صف</th>
                                        <th className="py-3 px-3">انتظار صف</th>
                                        <th className="py-3 px-3">وضعیت پیگیری بعدی</th>
                                        <th className="py-3 px-3">زمان و ساعت کاری</th>
                                        <th className="py-3 px-3 text-left">عملیات</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                                    {filteredCalls.length === 0 ? (
                                        <tr>
                                            <td colSpan={8} className="py-12 text-center text-slate-400 font-bold">
                                                {isBatchLoading
                                                    ? 'در حال بارگذاری تماس‌های VoIP...'
                                                    : 'تماس بی‌پاسخی با فیلترهای انتخاب‌شده یافت نشد.'}
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredCalls.slice(0, visibleCount).map((call, idx) => (
                                            <tr key={call.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-700/20 transition-colors">
                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <span
                                                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-black ${
                                                            call.callType === 'INBOUND'
                                                                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400'
                                                                : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                                                        }`}
                                                    >
                                                        {call.callType === 'INBOUND' ? (
                                                            <PhoneIncoming className="w-3 h-3" />
                                                        ) : (
                                                            <PhoneOutgoing className="w-3 h-3" />
                                                        )}
                                                        {call.callType === 'INBOUND' ? 'ورودی از دست رفته' : 'خروجی بی‌پاسخ'}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-3">
                                                    <div className="font-bold text-slate-800 dark:text-white">
                                                        {call.customerName || call.matchedUser?.FullName || 'مشتری ناشناس'}
                                                    </div>
                                                    <div className="font-mono text-[11px] text-slate-400 mt-0.5" dir="ltr">
                                                        {call.customerFormatted}
                                                    </div>
                                                    {call.matchedUser?.CarModel && (
                                                        <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-[10px] text-slate-600 dark:text-slate-300 font-bold">
                                                            {call.matchedUser.CarModel}
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-3 font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                                    {call.agentName}
                                                </td>
                                                <td className="py-3 px-3">
                                                    <span className="inline-block px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-[10px] font-black">
                                                        {call.causeLabelFa}
                                                    </span>
                                                    {call.queueName && (
                                                        <div className="text-[10px] text-slate-400 font-bold mt-1">
                                                            صف: {call.queueName}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="py-3 px-3 whitespace-nowrap font-bold text-slate-600 dark:text-slate-300">
                                                    {call.waitSec > 0 ? formatWaitSecFa(call.waitSec) : '-'}
                                                </td>
                                                <td className="py-3 px-3">
                                                    {call.followedUpLater && call.followUpCall ? (
                                                        <div className="space-y-0.5">
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-black">
                                                                <CheckCircle2 className="w-3 h-3" />
                                                                پاسخ داده شد
                                                            </span>
                                                            <div className="text-[10px] text-slate-400 font-bold">
                                                                توسط {call.followUpCall.agentName} ({formatMinutesSeconds(call.followUpCall.durationSec)})
                                                            </div>
                                                            <div className="text-[10px] text-slate-400 font-mono">
                                                                {call.followUpCall.dateDisplay}
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[10px] font-black">
                                                            <AlertTriangle className="w-3 h-3" />
                                                            نیازمند پیگیری فوری
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <div className="font-mono text-[11px] text-slate-500">{call.dateDisplay}</div>
                                                    {call.workPeriodType === 'before_work' && (
                                                        <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/50 text-[9px] text-sky-700 dark:text-sky-300 font-black">
                                                            <Sunrise className="w-2.5 h-2.5" />
                                                            خارج از وقت (قبل ۸:۳۰)
                                                        </span>
                                                    )}
                                                    {call.workPeriodType === 'after_work' && (
                                                        <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded bg-violet-50 dark:bg-violet-950/50 text-[9px] text-violet-700 dark:text-violet-300 font-black">
                                                            <Sunset className="w-2.5 h-2.5" />
                                                            خارج از وقت (بعد ۲۰:۰۰)
                                                        </span>
                                                    )}
                                                    {call.workPeriodType === 'working_hours' && (
                                                        <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-[9px] text-amber-700 dark:text-amber-300 font-black">
                                                            <Briefcase className="w-2.5 h-2.5" />
                                                            درون ساعت کاری
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-3 text-left whitespace-nowrap">
                                                    {call.matchedUser ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => onViewCustomerDetails(call.matchedUser!)}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-rose-50 dark:bg-slate-700 dark:hover:bg-rose-950/40 text-slate-700 dark:text-slate-200 hover:text-rose-700 text-[11px] font-bold transition cursor-pointer"
                                                        >
                                                            <Eye className="w-3.5 h-3.5" />
                                                            <span>پرونده</span>
                                                        </button>
                                                    ) : (
                                                        <span className="text-[10px] text-slate-400">بدون پرونده</span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                        {filteredCalls.length > visibleCount && (
                            <div className="pt-3 border-t border-slate-100 dark:border-slate-700 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 font-bold">
                                <span>
                                    نمایش {Math.min(visibleCount, filteredCalls.length).toLocaleString('fa-IR')} از {filteredCalls.length.toLocaleString('fa-IR')} تماس بی‌پاسخ
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setVisibleCount((v) => v + 50)}
                                    className="px-4 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-black transition cursor-pointer"
                                >
                                    نمایش ۵۰ تماس بیشتر
                                </button>
                            </div>
                        )}
                    </>
                )}

                {/* View 2: Grouped Customers Queue */}
                {detailView === 'customers' && (
                    <>
                        <div className="overflow-x-auto">
                            <table className="w-full text-right text-xs">
                                <thead>
                                    <tr className="border-b border-slate-100 dark:border-slate-700 text-slate-400 font-bold">
                                        <th className="py-3 px-3">مشتری و خودرو</th>
                                        <th className="py-3 px-3">تعداد بی‌پاسخی</th>
                                        <th className="py-3 px-3">تفکیک ورودی / خروجی</th>
                                        <th className="py-3 px-3">حداکثر انتظار صف</th>
                                        <th className="py-3 px-3">آخرین وضعیت پیگیری</th>
                                        <th className="py-3 px-3">آخرین تماس بی‌پاسخ</th>
                                        <th className="py-3 px-3 text-left">عملیات</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                                    {filteredCustomers.length === 0 ? (
                                        <tr>
                                            <td colSpan={7} className="py-12 text-center text-slate-400 font-bold">
                                                مشتری با تماس بی‌پاسخ مطابق این فیلتر یافت نشد.
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredCustomers.slice(0, visibleCount).map((cust) => (
                                            <tr key={cust.key} className="hover:bg-slate-50 dark:hover:bg-slate-700/20 transition-colors">
                                                <td className="py-3 px-3">
                                                    <div className="font-bold text-slate-800 dark:text-white">{cust.customerName}</div>
                                                    <div className="font-mono text-[11px] text-slate-400 mt-0.5" dir="ltr">
                                                        {cust.customerFormatted}
                                                    </div>
                                                    {cust.carModel && cust.carModel !== '-' && (
                                                        <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-[10px] text-slate-600 dark:text-slate-300 font-bold">
                                                            {cust.carModel}
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-3 font-mono">
                                                    <span className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-black">
                                                        {cust.totalUnanswered.toLocaleString('fa-IR')} بار
                                                    </span>
                                                </td>
                                                <td className="py-3 px-3">
                                                    <div className="flex items-center gap-1.5 text-[11px] font-bold">
                                                        <span className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400">
                                                            <ArrowDownLeft className="w-3 h-3" />
                                                            ورودی: {cust.inboundUnanswered.toLocaleString('fa-IR')}
                                                        </span>
                                                        <span className="text-slate-300">|</span>
                                                        <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
                                                            <ArrowUpRight className="w-3 h-3" />
                                                            خروجی: {cust.outboundUnanswered.toLocaleString('fa-IR')}
                                                        </span>
                                                    </div>
                                                </td>
                                                <td className="py-3 px-3 whitespace-nowrap font-bold text-slate-600 dark:text-slate-300">
                                                    {cust.maxWaitSec > 0 ? formatWaitSecFa(cust.maxWaitSec) : '-'}
                                                </td>
                                                <td className="py-3 px-3">
                                                    {cust.pendingFollowUpCount > 0 ? (
                                                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[10px] font-black">
                                                            <AlertTriangle className="w-3 h-3" />
                                                            {cust.pendingFollowUpCount.toLocaleString('fa-IR')} مورد در انتظار پیگیری
                                                        </span>
                                                    ) : (
                                                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-black">
                                                            <CheckCircle2 className="w-3 h-3" />
                                                            پیگیری کامل شده
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-3">
                                                    <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                                                        {cust.latestUnansweredAt}
                                                    </div>
                                                    <div className="text-[10px] text-slate-400 font-bold mt-0.5">
                                                        {cust.lastAgentName} • {cust.lastCauseLabelFa}
                                                    </div>
                                                </td>
                                                <td className="py-3 px-3 text-left whitespace-nowrap">
                                                    {cust.matchedUser ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => onViewCustomerDetails(cust.matchedUser!)}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[11px] font-bold transition cursor-pointer"
                                                        >
                                                            <Eye className="w-3.5 h-3.5" />
                                                            <span>پرونده و پیگیری</span>
                                                        </button>
                                                    ) : (
                                                        <span className="text-[10px] text-slate-400">شماره ثبت‌نشده</span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                        {filteredCustomers.length > visibleCount && (
                            <div className="pt-3 border-t border-slate-100 dark:border-slate-700 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 font-bold">
                                <span>
                                    نمایش {Math.min(visibleCount, filteredCustomers.length).toLocaleString('fa-IR')} از {filteredCustomers.length.toLocaleString('fa-IR')} مشتری
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setVisibleCount((v) => v + 50)}
                                    className="px-4 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-black transition cursor-pointer"
                                >
                                    نمایش ۵۰ مشتری بیشتر
                                </button>
                            </div>
                        )}
                    </>
                )}

                {/* View 3: CRM Leads with Status NO_ANSWER */}
                {detailView === 'crmLeads' && (
                    <>
                        <div className="overflow-x-auto">
                            <table className="w-full text-right text-xs">
                                <thead>
                                    <tr className="border-b border-slate-100 dark:border-slate-700 text-slate-400 font-bold">
                                        <th className="py-3 px-3">نام و شماره سرنخ</th>
                                        <th className="py-3 px-3">خودرو درخواستی</th>
                                        <th className="py-3 px-3">استان / منبع</th>
                                        <th className="py-3 px-3">وضعیت CRM</th>
                                        <th className="py-3 px-3">تاریخ ثبت</th>
                                        <th className="py-3 px-3 text-left">عملیات</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                                    {filteredCrmLeads.length === 0 ? (
                                        <tr>
                                            <td colSpan={6} className="py-12 text-center text-slate-400 font-bold">
                                                سرنخی با وضعیت «پاسخ نداد» در این بازه زمانی یافت نشد.
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredCrmLeads.slice(0, visibleCount).map((lead) => (
                                            <tr key={lead.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/20 transition-colors">
                                                <td className="py-3 px-3">
                                                    <div className="font-bold text-slate-800 dark:text-white">
                                                        {lead.FullName || 'بدون نام'}
                                                    </div>
                                                    <div className="font-mono text-[11px] text-slate-400 mt-0.5" dir="ltr">
                                                        {lead.Number}
                                                    </div>
                                                </td>
                                                <td className="py-3 px-3 font-bold text-slate-700 dark:text-slate-200">
                                                    {lead.CarModel || '-'}
                                                </td>
                                                <td className="py-3 px-3 text-slate-500 font-bold">
                                                    {lead.Province || '-'}
                                                    {lead.reference ? ` • ${lead.reference}` : ''}
                                                </td>
                                                <td className="py-3 px-3">
                                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-[10px] font-black">
                                                        <Clock className="w-3 h-3" />
                                                        {getLeadStatusLabelFa(lead.leadStatus)}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-3 font-mono text-[11px] text-slate-500">
                                                    {lead.RegisterTime || lead.createdAt || '-'}
                                                </td>
                                                <td className="py-3 px-3 text-left whitespace-nowrap">
                                                    <button
                                                        type="button"
                                                        onClick={() => onViewCustomerDetails(lead)}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[11px] font-bold transition cursor-pointer"
                                                    >
                                                        <Eye className="w-3.5 h-3.5" />
                                                        <span>پرونده</span>
                                                    </button>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                        {filteredCrmLeads.length > visibleCount && (
                            <div className="pt-3 border-t border-slate-100 dark:border-slate-700 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 font-bold">
                                <span>
                                    نمایش {Math.min(visibleCount, filteredCrmLeads.length).toLocaleString('fa-IR')} از {filteredCrmLeads.length.toLocaleString('fa-IR')} سرنخ
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setVisibleCount((v) => v + 50)}
                                    className="px-4 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-black transition cursor-pointer"
                                >
                                    نمایش ۵۰ مورد بیشتر
                                </button>
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
};

export default UnansweredCallsReportPanel;

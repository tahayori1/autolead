import React, { useMemo, useState } from 'react';
import {
    AlertTriangle,
    Award,
    BarChart3,
    Calendar,
    Car,
    Check,
    CheckCircle2,
    ClipboardCheck,
    Copy,
    Download,
    Eye,
    Filter,
    Globe,
    Loader2,
    MessageSquare,
    RefreshCw,
    Search,
    Sliders,
    ThumbsDown,
    ThumbsUp,
    TrendingUp,
    UserCheck,
    Users,
    X,
} from 'lucide-react';
import type { CustomerJournal, User } from '../types';
import {
    ComprehensiveSurveyReport,
    SurveyedCustomerReportRow,
    analyzeComprehensiveSurveys,
} from '../utils/customerSurveyAnalytics';
import { DateRangeMs } from '../utils/customerCallAnalytics';
import { QuestionnaireSettingsModal } from './QuestionnaireSettingsModal';

interface CustomerSurveyReportPanelProps {
    users: User[];
    allFilteredUsers?: User[];
    customerJournals: CustomerJournal[];
    dateRange?: DateRangeMs | null;
    activeDateRangeLabel?: string;
    isLoadingJournals?: boolean;
    isSurveyFilterActive?: boolean;
    onApplySurveyFilter?: (mode: 'all' | 'has_survey' | 'no_survey') => void;
    onRefreshJournals?: () => void;
    onOpenCustomerSurvey: (user: User) => void;
    onClose?: () => void;
}

export const CustomerSurveyReportPanel: React.FC<CustomerSurveyReportPanelProps> = ({
    users,
    allFilteredUsers,
    customerJournals,
    dateRange,
    activeDateRangeLabel,
    isLoadingJournals = false,
    isSurveyFilterActive = false,
    onApplySurveyFilter,
    onRefreshJournals,
    onOpenCustomerSurvey,
    onClose,
}) => {
    const [activeSubTab, setActiveSubTab] = useState<'all' | 'overview' | 'customers'>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [categoryFilter, setCategoryFilter] = useState<
        'all' | 'delivery' | 'registration' | 'custom' | 'attention'
    >('all');
    const [copiedSummary, setCopiedSummary] = useState(false);
    const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);

    const scopeUsers = useMemo(
        () => (allFilteredUsers && allFilteredUsers.length > 0 ? allFilteredUsers : users),
        [allFilteredUsers, users]
    );

    const report: ComprehensiveSurveyReport = useMemo(
        () => analyzeComprehensiveSurveys(scopeUsers, customerJournals, dateRange),
        [scopeUsers, customerJournals, dateRange]
    );

    const filteredRows = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return report.customerRows.filter((row) => {
            if (categoryFilter === 'delivery' && !row.profile.hasDeliverySurvey) return false;
            if (categoryFilter === 'registration' && !row.profile.hasRegistrationSurvey) return false;
            if (categoryFilter === 'custom' && !row.profile.hasCustomSurvey) return false;
            if (categoryFilter === 'attention' && !row.needsAttention) return false;
            if (!q) return true;
            return (
                (row.user.FullName || '').toLowerCase().includes(q) ||
                (row.user.Number || '').toLowerCase().includes(q) ||
                (row.user.CarModel || '').toLowerCase().includes(q) ||
                row.latestComment.toLowerCase().includes(q) ||
                row.latestAuthor.toLowerCase().includes(q)
            );
        });
    }, [report.customerRows, categoryFilter, searchQuery]);

    const handleCopyExecutiveReport = () => {
        const lines: string[] = [
            `📊 گزارش جامع نتایج نظرسنجی مشتریان (CRM)`,
            `بازه زمانی: ${report.periodLabel}`,
            `کل مشتریان در محدوده: ${report.totalCustomersInScope.toLocaleString('fa-IR')} نفر`,
            `مشتریان نظرسنجی‌شده: ${report.surveyedCustomersCount.toLocaleString('fa-IR')} نفر (${report.coveragePercent.toLocaleString('fa-IR')}٪ پوشش)`,
            `تعداد کل فرم‌های نظرسنجی: ${report.totalSurveysCount.toLocaleString('fa-IR')} مورد (تحویل: ${report.deliverySurveysCount.toLocaleString('fa-IR')} | خرید/ثبت‌نام: ${report.registrationSurveysCount.toLocaleString('fa-IR')})`,
        ];

        if (report.deliverySummary) {
            lines.push(
                ``,
                `🚗 شاخص رضایت تحویل خودرو (CSI): ${report.deliverySummary.overallAvgScore} از ۱۰ (${report.deliverySummary.overallCsiPercent}٪) — ${report.deliverySummary.satisfactionLevel}`,
                ...report.deliverySummary.dimensions.map(
                    (d) => `• ${d.title}: ${d.avgScore} از ۱۰ (${d.percent}٪)`
                )
            );
        }

        if (report.registrationSummary) {
            lines.push(
                ``,
                `📝 خلاصه نظرسنجی ثبت‌نام و خرید (${report.registrationSummary.count.toLocaleString('fa-IR')} مورد):`,
                `• رضایت از برخورد پرسنل: ${report.registrationSummary.satisfactionRatePercent.toLocaleString('fa-IR')}٪ (${report.registrationSummary.satisfiedCount.toLocaleString('fa-IR')} راضی / ${report.registrationSummary.unsatisfiedCount.toLocaleString('fa-IR')} ناراضی)`,
                `• نحوه ثبت‌نام: ${report.registrationSummary.internetCount.toLocaleString('fa-IR')} اینترنتی | ${report.registrationSummary.presenceCount.toLocaleString('fa-IR')} حضوری`,
                `• دریافت مشاوره قبل از ثبت‌نام: ${report.registrationSummary.consultationYesCount.toLocaleString('fa-IR')} بله | ${report.registrationSummary.consultationNoCount.toLocaleString('fa-IR')} خیر`
            );
        }

        navigator.clipboard?.writeText(lines.join('\n')).then(() => {
            setCopiedSummary(true);
            setTimeout(() => setCopiedSummary(false), 2500);
        });
    };

    const handleExportCsv = () => {
        const escapeCsv = (val: unknown) => {
            const s = val === null || val === undefined ? '' : String(val);
            if (s.includes(',') || s.includes('"') || s.includes('\n')) {
                return `"${s.replace(/"/g, '""')}"`;
            }
            return s;
        };

        const headers = [
            'نام مشتری',
            'شماره تماس',
            'مدل خودرو',
            'تعداد کل نظرسنجی',
            'نظرسنجی تحویل',
            'نمره CSI تحویل (از ۱۰)',
            'درصد CSI تحویل',
            'نظرسنجی ثبت‌نام/خرید',
            'رضایت خرید',
            'نیازمند پیگیری',
            'ثبت‌کننده آخرین نظرسنجی',
            'تاریخ آخرین نظرسنجی',
            'توضیحات / دیدگاه مشتری',
        ];

        const csvRows = filteredRows.map((row) =>
            [
                row.user.FullName || 'بدون نام',
                row.user.Number || '',
                row.user.CarModel || '',
                row.profile.totalSurveys,
                row.profile.hasDeliverySurvey ? 'دارد' : 'ندارد',
                row.deliveryAvgScore ?? '',
                row.deliveryCsiPercent !== null ? `${row.deliveryCsiPercent}%` : '',
                row.profile.hasRegistrationSurvey ? 'دارد' : 'ندارد',
                row.regSatisfied === 'yes'
                    ? 'راضی'
                    : row.regSatisfied === 'no'
                    ? 'ناراضی'
                    : '-',
                row.needsAttention ? 'بله' : 'خیر',
                row.latestAuthor,
                row.latestDate,
                row.latestComment,
            ]
                .map(escapeCsv)
                .join(',')
        );

        const csvContent = '\uFEFF' + [headers.join(','), ...csvRows].join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `crm_survey_report_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    const renderRowStatusBadges = (row: SurveyedCustomerReportRow) => (
        <div className="flex flex-wrap items-center gap-1.5">
            {row.profile.hasDeliverySurvey && (
                <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border ${
                        row.deliveryAvgScore !== null && row.deliveryAvgScore >= 8
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : row.deliveryAvgScore !== null && row.deliveryAvgScore >= 6
                            ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                            : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                    }`}
                >
                    <Award className="w-3 h-3" />
                    <span>
                        تحویل
                        {row.deliveryAvgScore !== null
                            ? `: ${row.deliveryAvgScore}/۱۰ (${row.deliveryCsiPercent}٪)`
                            : ''}
                    </span>
                </span>
            )}
            {row.profile.hasRegistrationSurvey && (
                <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border ${
                        row.regSatisfied === 'no'
                            ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                            : 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                    }`}
                >
                    {row.regSatisfied === 'no' ? (
                        <ThumbsDown className="w-3 h-3" />
                    ) : (
                        <ThumbsUp className="w-3 h-3" />
                    )}
                    <span>
                        خرید
                        {row.regSatisfied === 'yes'
                            ? ': راضی'
                            : row.regSatisfied === 'no'
                            ? ': ناراضی'
                            : ''}
                    </span>
                </span>
            )}
            {row.profile.hasCustomSurvey && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800">
                    <ClipboardCheck className="w-3 h-3" />
                    <span>
                        سفارشی
                        {row.customAvgScore !== null ? `: ${row.customAvgScore}/۱۰` : ''}
                    </span>
                </span>
            )}
            {row.needsAttention && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black bg-rose-600 text-white">
                    <AlertTriangle className="w-3 h-3" />
                    <span>نیازمند پیگیری</span>
                </span>
            )}
        </div>
    );

    return (
        <section className="mb-6 bg-white dark:bg-slate-800 rounded-2xl border border-emerald-200/80 dark:border-emerald-800/50 shadow-sm overflow-hidden animate-fadeIn">
            {/* Header Bar */}
            <div className="p-4 sm:p-5 bg-gradient-to-l from-emerald-50/80 via-white to-teal-50/70 dark:from-emerald-950/30 dark:via-slate-800 dark:to-slate-900 border-b border-slate-200/80 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-sm shrink-0">
                        <ClipboardCheck className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-black text-slate-800 dark:text-white">
                                گزارش جامع نتایج نظرسنجی مشتریان
                            </h3>
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                <Calendar className="w-3 h-3" />
                                <span>{activeDateRangeLabel || report.periodLabel}</span>
                            </span>
                            {isLoadingJournals && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300">
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                    <span>در حال همگام‌سازی...</span>
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            تجمیع شاخص‌های رضایت تحویل خودرو (CSI) و نظرسنجی خرید و ثبت‌نام برای مشتریان جاری
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {onApplySurveyFilter && (
                        <button
                            type="button"
                            onClick={() =>
                                onApplySurveyFilter(isSurveyFilterActive ? 'all' : 'has_survey')
                            }
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 cursor-pointer ${
                                isSurveyFilterActive
                                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                    : 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-50'
                            }`}
                            title="اعمال یا لغو فیلتر مشتریان دارای نظرسنجی در جدول CRM"
                        >
                            <Filter className="w-3.5 h-3.5" />
                            <span>
                                {isSurveyFilterActive
                                    ? 'نمایش همه مشتریان در جدول'
                                    : 'فیلتر مشتریان نظرسنجی‌شده در جدول'}
                            </span>
                        </button>
                    )}

                    {onRefreshJournals && (
                        <button
                            type="button"
                            onClick={onRefreshJournals}
                            disabled={isLoadingJournals}
                            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600 hover:bg-slate-50 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                            <RefreshCw
                                className={`w-3.5 h-3.5 ${isLoadingJournals ? 'animate-spin' : ''}`}
                            />
                            <span>بروزرسانی</span>
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={handleCopyExecutiveReport}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 transition flex items-center gap-1.5 cursor-pointer"
                    >
                        {copiedSummary ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                            <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedSummary ? 'کپی شد' : 'کپی گزارش خلاصه'}</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setIsSettingsModalOpen(true)}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 hover:bg-purple-100 transition flex items-center gap-1.5 cursor-pointer"
                        title="تنظیم پرسشنامه‌ها و مقیاس امتیازدهی ۰ تا ۱۰"
                    >
                        <Sliders className="w-3.5 h-3.5" />
                        <span>تنظیمات پرسشنامه (۰ تا ۱۰)</span>
                    </button>

                    <button
                        type="button"
                        onClick={handleExportCsv}
                        disabled={filteredRows.length === 0}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-900 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                        <Download className="w-3.5 h-3.5" />
                        <span>خروجی اکسل</span>
                    </button>

                    {onClose && (
                        <button
                            type="button"
                            onClick={onClose}
                            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer"
                            title="بستن پنل گزارش"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    )}
                </div>
            </div>

            {/* Top 4 KPI Cards */}
            <div className="p-4 sm:p-5 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-700/80">
                        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-bold">
                            <span>مشتریان نظرسنجی‌شده</span>
                            <Users className="w-4 h-4 text-emerald-600" />
                        </div>
                        <div className="mt-2 flex items-baseline gap-2">
                            <span className="text-2xl font-black text-slate-800 dark:text-white font-mono">
                                {report.surveyedCustomersCount.toLocaleString('fa-IR')}
                            </span>
                            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                                از {report.totalCustomersInScope.toLocaleString('fa-IR')} نفر (
                                {report.coveragePercent.toLocaleString('fa-IR')}٪ پوشش)
                            </span>
                        </div>
                        <div className="mt-2 w-full bg-slate-200 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden">
                            <div
                                className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                                style={{ width: `${Math.min(100, Math.max(0, report.coveragePercent))}%` }}
                            />
                        </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-700/80">
                        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-bold">
                            <span>کل فرم‌های ثبت‌شده</span>
                            <ClipboardCheck className="w-4 h-4 text-sky-600" />
                        </div>
                        <div className="mt-2 flex items-baseline gap-2">
                            <span className="text-2xl font-black text-slate-800 dark:text-white font-mono">
                                {report.totalSurveysCount.toLocaleString('fa-IR')}
                            </span>
                            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                تحویل: {report.deliverySurveysCount.toLocaleString('fa-IR')} • خرید:{' '}
                                {report.registrationSurveysCount.toLocaleString('fa-IR')}
                                {report.customSurveysCount > 0 && ` • سفارشی: ${report.customSurveysCount.toLocaleString('fa-IR')}`}
                            </span>
                        </div>
                        <p className="mt-2 text-[11px] text-slate-400 font-medium">
                            فاقد نظرسنجی در بازه:{' '}
                            <span className="font-mono font-bold text-slate-600 dark:text-slate-300">
                                {report.unsurveyedCustomersCount.toLocaleString('fa-IR')}
                            </span>{' '}
                            مشتری
                            {report.customAvgScore !== null && (
                                <span className="mr-2 text-purple-600 dark:text-purple-300 font-bold">
                                    • میانگین سفارشی: {report.customAvgScore.toLocaleString('fa-IR')}/۱۰
                                </span>
                            )}
                        </p>
                    </div>

                    <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-50/80 to-teal-50/50 dark:from-emerald-950/30 dark:to-teal-950/20 border border-emerald-200/80 dark:border-emerald-800/60">
                        <div className="flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-300 font-bold">
                            <span>شاخص کل رضایت تحویل (CSI)</span>
                            <Award className="w-4 h-4 text-emerald-600" />
                        </div>
                        {report.deliverySummary ? (
                            <>
                                <div className="mt-2 flex items-baseline gap-2">
                                    <span className="text-2xl font-black text-emerald-700 dark:text-emerald-300 font-mono">
                                        {report.deliverySummary.overallAvgScore.toLocaleString('fa-IR')}
                                    </span>
                                    <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                                        از ۱۰ ({report.deliverySummary.overallCsiPercent.toLocaleString('fa-IR')}٪)
                                    </span>
                                </div>
                                <p className="mt-1.5 text-[11px] font-bold text-emerald-700/80 dark:text-emerald-300/80 truncate">
                                    {report.deliverySummary.satisfactionLevel}
                                </p>
                            </>
                        ) : (
                            <p className="mt-3 text-xs text-slate-400">
                                هنوز نظرسنجی تحویل ثبت نشده است
                            </p>
                        )}
                    </div>

                    <div className="p-4 rounded-2xl bg-gradient-to-br from-sky-50/80 to-indigo-50/50 dark:from-sky-950/30 dark:to-indigo-950/20 border border-sky-200/80 dark:border-sky-800/60">
                        <div className="flex items-center justify-between text-xs text-sky-700 dark:text-sky-300 font-bold">
                            <span>رضایت ثبت‌نام / پیگیری</span>
                            <ThumbsUp className="w-4 h-4 text-sky-600" />
                        </div>
                        {report.registrationSummary ? (
                            <>
                                <div className="mt-2 flex items-baseline gap-2">
                                    <span className="text-2xl font-black text-sky-700 dark:text-sky-300 font-mono">
                                        {report.registrationSummary.satisfactionRatePercent.toLocaleString('fa-IR')}٪
                                    </span>
                                    <span className="text-xs font-bold text-sky-600 dark:text-sky-400">
                                        ({report.registrationSummary.satisfiedCount.toLocaleString('fa-IR')} راضی از{' '}
                                        {(
                                            report.registrationSummary.satisfiedCount +
                                            report.registrationSummary.unsatisfiedCount
                                        ).toLocaleString('fa-IR')}
                                        )
                                    </span>
                                </div>
                                <p className="mt-1.5 text-[11px] font-bold text-rose-600 dark:text-rose-400">
                                    موارد نیازمند توجه/ناراضی:{' '}
                                    {report.attentionCount.toLocaleString('fa-IR')} مشتری
                                </p>
                            </>
                        ) : (
                            <>
                                <p className="mt-2 text-xs text-slate-400">
                                    بدون نظرسنجی ثبت‌نام در این بازه
                                </p>
                                {report.attentionCount > 0 && (
                                    <p className="mt-1.5 text-[11px] font-bold text-rose-600 dark:text-rose-400">
                                        موارد نیازمند توجه: {report.attentionCount.toLocaleString('fa-IR')} مشتری
                                    </p>
                                )}
                            </>
                        )}
                    </div>
                </div>

                {/* Sub-tabs */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-700/80 pb-3">
                    <div className="inline-flex flex-wrap bg-slate-100 dark:bg-slate-900/70 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700/80 gap-1">
                        <button
                            type="button"
                            onClick={() => setActiveSubTab('all')}
                            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                                activeSubTab === 'all'
                                    ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                            }`}
                        >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            <span>نمای کامل (تحلیل + لیست مشتریان)</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveSubTab('overview')}
                            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                                activeSubTab === 'overview'
                                    ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                            }`}
                        >
                            <BarChart3 className="w-3.5 h-3.5" />
                            <span>فقط شاخص‌ها و نمودارها</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveSubTab('customers')}
                            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                                activeSubTab === 'customers'
                                    ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                            }`}
                        >
                            <Users className="w-3.5 h-3.5" />
                            <span>فقط لیست مشتریان نظرسنجی‌شده</span>
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                                {report.customerRows.length.toLocaleString('fa-IR')}
                            </span>
                        </button>
                    </div>
                </div>

                {/* Content */}
                {report.totalSurveysCount === 0 ? (
                    <div className="py-12 text-center space-y-2 bg-slate-50/70 dark:bg-slate-900/40 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700">
                        <ClipboardCheck className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                        <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                            هنوز نظرسنجی‌ای برای مشتریان این محدوده ثبت نشده است
                        </p>
                        <p className="text-xs text-slate-400">
                            از طریق پنجره جزئیات هر مشتری (تب نظرسنجی مشتریان) می‌توانید نظرسنجی خرید یا تحویل خودرو را ثبت کنید.
                        </p>
                    </div>
                ) : (
                    <div className="space-y-6">
                        {(activeSubTab === 'all' || activeSubTab === 'overview') && (
                    <div className="space-y-5">
                        {/* Grid: Delivery CSI + Registration Survey Breakdown */}
                        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                            {/* Left/Start: Delivery CSI 6 Dimensions */}
                            <div className="rounded-2xl bg-slate-50/70 dark:bg-slate-900/40 border border-slate-200/80 dark:border-slate-700/80 p-4 space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/70 dark:border-slate-700/70">
                                    <div className="flex items-center gap-2">
                                        <TrendingUp className="w-4 h-4 text-emerald-600" />
                                        <h4 className="text-sm font-black text-slate-800 dark:text-white">
                                            تحلیل ۶ شاخص نظرسنجی تحویل خودرو (CSI)
                                        </h4>
                                    </div>
                                    {report.deliverySummary && (
                                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                                            {report.deliverySummary.count.toLocaleString('fa-IR')} نظرسنجی تحویل
                                        </span>
                                    )}
                                </div>

                                {report.deliverySummary ? (
                                    <>
                                        {/* Best & Weakest Highlights */}
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                            {report.deliverySummary.bestDimension && (
                                                <div className="p-3 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/50">
                                                    <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 block">
                                                        بالاترین امتیاز (نقطه قوت)
                                                    </span>
                                                    <div className="mt-1 flex items-center justify-between gap-2">
                                                        <span className="text-xs font-black text-slate-800 dark:text-white">
                                                            {report.deliverySummary.bestDimension.shortTitle}
                                                        </span>
                                                        <span className="text-xs font-black font-mono text-emerald-700 dark:text-emerald-300">
                                                            {report.deliverySummary.bestDimension.avgScore.toLocaleString('fa-IR')} / ۱۰
                                                        </span>
                                                    </div>
                                                </div>
                                            )}
                                            {report.deliverySummary.weakestDimension && (
                                                <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50">
                                                    <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 block">
                                                        نیازمند بهبود بیشتر
                                                    </span>
                                                    <div className="mt-1 flex items-center justify-between gap-2">
                                                        <span className="text-xs font-black text-slate-800 dark:text-white">
                                                            {report.deliverySummary.weakestDimension.shortTitle}
                                                        </span>
                                                        <span className="text-xs font-black font-mono text-amber-700 dark:text-amber-300">
                                                            {report.deliverySummary.weakestDimension.avgScore.toLocaleString('fa-IR')} / ۱۰
                                                        </span>
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* 6 Dimension Bars */}
                                        <div className="space-y-2.5">
                                            {report.deliverySummary.dimensions.map((dim) => {
                                                const barColor =
                                                    dim.avgScore >= 8
                                                        ? 'bg-emerald-500'
                                                        : dim.avgScore >= 6
                                                        ? 'bg-amber-500'
                                                        : 'bg-rose-500';
                                                const badgeColor =
                                                    dim.avgScore >= 8
                                                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                                        : dim.avgScore >= 6
                                                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                                                        : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300';
                                                return (
                                                    <div
                                                        key={dim.id}
                                                        className="p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 space-y-1.5"
                                                    >
                                                        <div className="flex items-center justify-between gap-2 text-xs">
                                                            <span className="font-bold text-slate-700 dark:text-slate-200">
                                                                {dim.title}
                                                            </span>
                                                            <div className="flex items-center gap-2 shrink-0">
                                                                <span className="font-black font-mono text-slate-800 dark:text-white">
                                                                    {dim.avgScore.toLocaleString('fa-IR')} از ۱۰
                                                                </span>
                                                                <span
                                                                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold font-mono ${badgeColor}`}
                                                                >
                                                                    {dim.percent.toLocaleString('fa-IR')}٪
                                                                </span>
                                                            </div>
                                                        </div>
                                                        <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden">
                                                            <div
                                                                className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                                                                style={{
                                                                    width: `${Math.min(100, Math.max(4, dim.percent))}%`,
                                                                }}
                                                            />
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        {/* Score Distribution */}
                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-center">
                                            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50">
                                                <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 block">
                                                    عالی (۹ تا ۱۰)
                                                </span>
                                                <span className="text-base font-black font-mono text-emerald-800 dark:text-emerald-200">
                                                    {report.deliverySummary.distribution.excellentCount.toLocaleString('fa-IR')}
                                                </span>
                                            </div>
                                            <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800/50">
                                                <span className="text-[10px] font-bold text-sky-700 dark:text-sky-300 block">
                                                    خوب (۷ تا ۸.۹)
                                                </span>
                                                <span className="text-base font-black font-mono text-sky-800 dark:text-sky-200">
                                                    {report.deliverySummary.distribution.goodCount.toLocaleString('fa-IR')}
                                                </span>
                                            </div>
                                            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50">
                                                <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300 block">
                                                    متوسط (۵ تا ۶.۹)
                                                </span>
                                                <span className="text-base font-black font-mono text-amber-800 dark:text-amber-200">
                                                    {report.deliverySummary.distribution.mediumCount.toLocaleString('fa-IR')}
                                                </span>
                                            </div>
                                            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/50">
                                                <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300 block">
                                                    ضعیف (زیر ۵)
                                                </span>
                                                <span className="text-base font-black font-mono text-rose-800 dark:text-rose-200">
                                                    {report.deliverySummary.distribution.weakCount.toLocaleString('fa-IR')}
                                                </span>
                                            </div>
                                        </div>
                                    </>
                                ) : (
                                    <div className="py-10 text-center text-xs text-slate-400">
                                        هنوز نظرسنجی تحویل خودرو در این محدوده ثبت نشده است.
                                    </div>
                                )}
                            </div>

                            {/* Right/End: Registration / Purchase Survey Analytics */}
                            <div className="rounded-2xl bg-slate-50/70 dark:bg-slate-900/40 border border-slate-200/80 dark:border-slate-700/80 p-4 space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/70 dark:border-slate-700/70">
                                    <div className="flex items-center gap-2">
                                        <CheckCircle2 className="w-4 h-4 text-sky-600" />
                                        <h4 className="text-sm font-black text-slate-800 dark:text-white">
                                            تحلیل نظرسنجی ثبت‌نام و خرید خودرو
                                        </h4>
                                    </div>
                                    {report.registrationSummary && (
                                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300">
                                            {report.registrationSummary.count.toLocaleString('fa-IR')} نظرسنجی خرید
                                        </span>
                                    )}
                                </div>

                                {report.registrationSummary ? (
                                    <div className="space-y-4">
                                        {/* 3 Mini Metric Groups */}
                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                            <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
                                                <span className="text-[10px] font-bold text-slate-400 block">
                                                    روش ثبت‌نام
                                                </span>
                                                <div className="mt-1.5 space-y-1 text-xs">
                                                    <div className="flex justify-between">
                                                        <span className="text-slate-600 dark:text-slate-300">اینترنتی:</span>
                                                        <span className="font-black font-mono text-sky-600">
                                                            {report.registrationSummary.internetCount.toLocaleString('fa-IR')}
                                                        </span>
                                                    </div>
                                                    <div className="flex justify-between">
                                                        <span className="text-slate-600 dark:text-slate-300">حضوری:</span>
                                                        <span className="font-black font-mono text-indigo-600">
                                                            {report.registrationSummary.presenceCount.toLocaleString('fa-IR')}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
                                                <span className="text-[10px] font-bold text-slate-400 block">
                                                    مشاوره قبل از خرید
                                                </span>
                                                <div className="mt-1.5 space-y-1 text-xs">
                                                    <div className="flex justify-between">
                                                        <span className="text-slate-600 dark:text-slate-300">دریافت مشاوره:</span>
                                                        <span className="font-black font-mono text-emerald-600">
                                                            {report.registrationSummary.consultationYesCount.toLocaleString('fa-IR')}
                                                        </span>
                                                    </div>
                                                    <div className="flex justify-between">
                                                        <span className="text-slate-600 dark:text-slate-300">ثبت‌نام مستقیم:</span>
                                                        <span className="font-black font-mono text-slate-500">
                                                            {report.registrationSummary.consultationNoCount.toLocaleString('fa-IR')}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
                                                <span className="text-[10px] font-bold text-slate-400 block">
                                                    رضایت از برخورد و مراحل
                                                </span>
                                                <div className="mt-1.5 space-y-1 text-xs">
                                                    <div className="flex justify-between">
                                                        <span className="text-emerald-600 font-bold">راضی:</span>
                                                        <span className="font-black font-mono text-emerald-600">
                                                            {report.registrationSummary.satisfiedCount.toLocaleString('fa-IR')}
                                                        </span>
                                                    </div>
                                                    <div className="flex justify-between">
                                                        <span className="text-rose-600 font-bold">ناراضی:</span>
                                                        <span className="font-black font-mono text-rose-600">
                                                            {report.registrationSummary.unsatisfiedCount.toLocaleString('fa-IR')}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Acquisition Channels */}
                                        {report.registrationSummary.channels.length > 0 && (
                                            <div className="space-y-2">
                                                <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-700 dark:text-slate-200">
                                                    <Globe className="w-3.5 h-3.5 text-indigo-500" />
                                                    <span>نحوه آشنایی مشتریان با نمایندگی</span>
                                                </span>
                                                <div className="space-y-1.5 max-h-44 overflow-y-auto pl-1">
                                                    {report.registrationSummary.channels.map((ch) => (
                                                        <div
                                                            key={ch.channel}
                                                            className="p-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-3 text-xs"
                                                        >
                                                            <span className="font-bold text-slate-700 dark:text-slate-200 truncate">
                                                                {ch.channel}
                                                            </span>
                                                            <div className="flex items-center gap-2 shrink-0">
                                                                <span className="font-mono font-black text-slate-800 dark:text-white">
                                                                    {ch.count.toLocaleString('fa-IR')} نفر
                                                                </span>
                                                                <span className="px-1.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold font-mono">
                                                                    {ch.percent.toLocaleString('fa-IR')}٪
                                                                </span>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {/* Document Staff Breakdown */}
                                        {report.registrationSummary.staffBreakdown.length > 0 && (
                                            <div className="space-y-2">
                                                <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-700 dark:text-slate-200">
                                                    <UserCheck className="w-3.5 h-3.5 text-emerald-500" />
                                                    <span>عملکرد کارشناسان تکمیل مدارک در نظرسنجی</span>
                                                </span>
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pl-1">
                                                    {report.registrationSummary.staffBreakdown.map((st) => (
                                                        <div
                                                            key={st.staffName}
                                                            className="p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-2 text-xs"
                                                        >
                                                            <div className="min-w-0">
                                                                <p className="font-bold text-slate-800 dark:text-white truncate">
                                                                    {st.staffName}
                                                                </p>
                                                                <p className="text-[10px] text-slate-400">
                                                                    {st.totalHandled.toLocaleString('fa-IR')} پرونده
                                                                </p>
                                                            </div>
                                                            <span
                                                                className={`px-2 py-0.5 rounded-lg text-[10px] font-black font-mono shrink-0 ${
                                                                    st.satisfactionRate >= 80
                                                                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                                                        : st.satisfactionRate >= 50
                                                                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                                                                        : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                                                }`}
                                                            >
                                                                {st.satisfactionRate.toLocaleString('fa-IR')}٪ رضایت
                                                            </span>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <div className="py-10 text-center text-xs text-slate-400">
                                        هنوز نظرسنجی ثبت‌نام و خرید در این محدوده ثبت نشده است.
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Car Model Breakdown */}
                        {report.carModelBreakdown.length > 0 && (
                            <div className="rounded-2xl bg-slate-50/70 dark:bg-slate-900/40 border border-slate-200/80 dark:border-slate-700/80 p-4 space-y-3">
                                <div className="flex items-center gap-2">
                                    <Car className="w-4 h-4 text-sky-600" />
                                    <h4 className="text-sm font-black text-slate-800 dark:text-white">
                                        نتایج نظرسنجی به تفکیک مدل خودرو
                                    </h4>
                                </div>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-xs text-right">
                                        <thead>
                                            <tr className="text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-700">
                                                <th className="py-2 px-3 font-bold">مدل خودرو</th>
                                                <th className="py-2 px-3 font-bold">مشتریان نظرسنجی‌شده</th>
                                                <th className="py-2 px-3 font-bold">کل فرم‌ها</th>
                                                <th className="py-2 px-3 font-bold">میانگین CSI تحویل</th>
                                                <th className="py-2 px-3 font-bold">نرخ رضایت خرید</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/60">
                                            {report.carModelBreakdown.map((item) => (
                                                <tr
                                                    key={item.carModel}
                                                    className="hover:bg-white/80 dark:hover:bg-slate-800/70 transition-colors"
                                                >
                                                    <td className="py-2.5 px-3 font-black text-slate-800 dark:text-white">
                                                        {item.carModel}
                                                    </td>
                                                    <td className="py-2.5 px-3 font-mono font-bold text-slate-600 dark:text-slate-300">
                                                        {item.surveyedCustomers.toLocaleString('fa-IR')} نفر
                                                    </td>
                                                    <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">
                                                        {item.totalSurveys.toLocaleString('fa-IR')} مورد
                                                    </td>
                                                    <td className="py-2.5 px-3">
                                                        {item.avgDeliveryScore !== null ? (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-mono font-bold">
                                                                {item.avgDeliveryScore.toLocaleString('fa-IR')} / ۱۰ ({item.deliveryCsiPercent?.toLocaleString('fa-IR')}٪)
                                                            </span>
                                                        ) : (
                                                            <span className="text-slate-400">-</span>
                                                        )}
                                                    </td>
                                                    <td className="py-2.5 px-3">
                                                        {item.regSatisfactionPercent !== null ? (
                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 font-mono font-bold">
                                                                {item.regSatisfactionPercent.toLocaleString('fa-IR')}٪
                                                            </span>
                                                        ) : (
                                                            <span className="text-slate-400">-</span>
                                                        )}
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

                        {(activeSubTab === 'all' || activeSubTab === 'customers') && (
                    /* Surveyed Customers Table & Individual Results */
                    <div className="space-y-3 pt-2 border-t border-slate-200/80 dark:border-slate-700/80">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <Users className="w-4 h-4 text-emerald-600" />
                                <h4 className="text-sm font-black text-slate-800 dark:text-white">
                                    لیست مشتریان نظرسنجی‌شده و نتایج نظرسنجی تک‌تک افراد
                                </h4>
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                                    {filteredRows.length.toLocaleString('fa-IR')} نفر
                                </span>
                            </div>
                        </div>

                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                            <div className="relative flex-1 max-w-md">
                                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="جستجو در نام مشتری، شماره، خودرو یا متن نظر..."
                                    className="w-full pr-9 pl-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-emerald-500"
                                />
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                                {([
                                    { id: 'all', label: 'همه' },
                                    { id: 'delivery', label: 'تحویل خودرو' },
                                    { id: 'registration', label: 'ثبت‌نام / خرید' },
                                    ...(report.customSurveysCount > 0 ? [{ id: 'custom' as const, label: `سفارشی (${report.customSurveysCount.toLocaleString('fa-IR')})` }] : []),
                                    { id: 'attention', label: `نیازمند پیگیری (${report.attentionCount.toLocaleString('fa-IR')})` },
                                ] as const).map((tab) => (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => setCategoryFilter(tab.id)}
                                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                                            categoryFilter === tab.id
                                                ? tab.id === 'attention'
                                                    ? 'bg-rose-600 text-white border-rose-600'
                                                    : 'bg-emerald-600 text-white border-emerald-600'
                                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50'
                                        }`}
                                    >
                                        {tab.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {filteredRows.length === 0 ? (
                            <div className="py-10 text-center text-xs text-slate-400 bg-slate-50 dark:bg-slate-900/40 rounded-2xl border border-slate-200/70 dark:border-slate-700/70">
                                موردی با این فیلتر یافت نشد.
                            </div>
                        ) : (
                            <div className="overflow-x-auto rounded-2xl border border-slate-200/80 dark:border-slate-700/80">
                                <table className="w-full text-xs text-right">
                                    <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                                        <tr>
                                            <th className="py-2.5 px-3 font-bold">مشتری</th>
                                            <th className="py-2.5 px-3 font-bold">خودرو</th>
                                            <th className="py-2.5 px-3 font-bold min-w-[320px]">نتایج جزئی نظرسنجی فرد</th>
                                            <th className="py-2.5 px-3 font-bold">دیدگاه / توضیحات</th>
                                            <th className="py-2.5 px-3 font-bold">ثبت‌کننده و تاریخ</th>
                                            <th className="py-2.5 px-3 font-bold text-left">عملیات</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-700/70 bg-white dark:bg-slate-800">
                                        {filteredRows.map((row) => (
                                            <tr
                                                key={row.user.id}
                                                className="hover:bg-slate-50/80 dark:hover:bg-slate-700/40 transition-colors align-top"
                                            >
                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <div className="font-bold text-slate-800 dark:text-white">
                                                        {row.user.FullName || 'بدون نام'}
                                                    </div>
                                                    <div className="font-mono text-[11px] text-slate-400 mt-0.5" dir="ltr">
                                                        {row.user.Number}
                                                    </div>
                                                    <div className="mt-1 text-[10px] text-emerald-700 dark:text-emerald-300 font-bold">
                                                        {row.profile.totalSurveys.toLocaleString('fa-IR')} فرم نظرسنجی
                                                    </div>
                                                </td>
                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-[11px]">
                                                        {row.user.CarModel || '-'}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-3 space-y-2">
                                                    {renderRowStatusBadges(row)}
                                                    <div className="space-y-1.5">
                                                        {row.profile.records.map((rec, recIdx) => {
                                                            if (rec.category === 'delivery' && rec.delivery) {
                                                                const d = rec.delivery;
                                                                const scoreItems = [
                                                                    { label: 'سرعت', val: d.q1Speed, raw: d.rawScores?.[0] },
                                                                    { label: 'فرایند تحویل', val: d.q2Process, raw: d.rawScores?.[1] },
                                                                    { label: 'برخورد پرسنل', val: d.q3Staff, raw: d.rawScores?.[2] },
                                                                    { label: 'سلامت خودرو', val: d.q4Quality, raw: d.rawScores?.[3] },
                                                                    { label: 'اطلاع‌رسانی', val: d.q5Info, raw: d.rawScores?.[4] },
                                                                    { label: 'امکانات رفاهی', val: d.q6Facilities, raw: d.rawScores?.[5] },
                                                                ].filter((x) => (x.raw !== undefined ? x.raw !== null : x.val > 0));
                                                                return (
                                                                    <div
                                                                        key={rec.journalId || recIdx}
                                                                        className="p-2 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-800/40 text-[11px] space-y-1"
                                                                    >
                                                                        <div className="flex items-center justify-between gap-2 font-bold text-emerald-800 dark:text-emerald-300">
                                                                            <span>🚗 نظرسنجی تحویل خودرو</span>
                                                                            <span className="font-mono">
                                                                                میانگین: {d.averageScore.toLocaleString('fa-IR')}/۱۰ ({d.csiPercentage.toLocaleString('fa-IR')}٪)
                                                                            </span>
                                                                        </div>
                                                                        {scoreItems.length > 0 && (
                                                                            <div className="flex flex-wrap gap-1">
                                                                                {scoreItems.map((item) => (
                                                                                    <span
                                                                                        key={item.label}
                                                                                        className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-emerald-200/70 dark:border-emerald-800/50 text-[10px] text-slate-700 dark:text-slate-200 font-bold"
                                                                                    >
                                                                                        {item.label}: <span className="font-mono text-emerald-700 dark:text-emerald-300">{item.val.toLocaleString('fa-IR')}</span>
                                                                                    </span>
                                                                                ))}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                );
                                                            }
                                                            if (rec.category === 'registration' && rec.registration) {
                                                                const r = rec.registration;
                                                                return (
                                                                    <div
                                                                        key={rec.journalId || recIdx}
                                                                        className="p-2 rounded-xl bg-sky-50/60 dark:bg-sky-950/20 border border-sky-200/70 dark:border-sky-800/40 text-[11px] flex flex-wrap gap-1.5"
                                                                    >
                                                                        <span className="font-bold text-sky-800 dark:text-sky-300 w-full">
                                                                            📝 نظرسنجی خرید و ثبت‌نام
                                                                        </span>
                                                                        {r.regType !== 'unknown' && (
                                                                            <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-sky-200/70 dark:border-sky-800/50 text-[10px]">
                                                                                ثبت‌نام: <b>{r.regType === 'internet' ? 'اینترنتی' : 'حضوری'}</b>
                                                                            </span>
                                                                        )}
                                                                        {r.acquisitionChannel && (
                                                                            <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-sky-200/70 dark:border-sky-800/50 text-[10px]">
                                                                                آشنایی: <b>{r.acquisitionChannel}</b>
                                                                            </span>
                                                                        )}
                                                                        {r.receivedConsultation !== 'unknown' && (
                                                                            <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-sky-200/70 dark:border-sky-800/50 text-[10px]">
                                                                                مشاوره: <b>{r.receivedConsultation === 'yes' ? 'دریافت کرده' : 'خیر'}</b>
                                                                            </span>
                                                                        )}
                                                                        {r.documentStaffName && (
                                                                            <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-sky-200/70 dark:border-sky-800/50 text-[10px]">
                                                                                مسئول مدارک: <b>{r.documentStaffName}</b>
                                                                            </span>
                                                                        )}
                                                                        {r.satisfiedWithStaff !== 'unknown' && (
                                                                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                                                                r.satisfiedWithStaff === 'yes'
                                                                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                                                                    : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                                                            }`}>
                                                                                رضایت: {r.satisfiedWithStaff === 'yes' ? 'راضی' : 'ناراضی'}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                );
                                                            }
                                                            if (rec.category === 'custom' && rec.custom) {
                                                                const c = rec.custom;
                                                                return (
                                                                    <div
                                                                        key={rec.journalId || recIdx}
                                                                        className="p-2 rounded-xl bg-purple-50/60 dark:bg-purple-950/20 border border-purple-200/70 dark:border-purple-800/40 text-[11px] space-y-1"
                                                                    >
                                                                        <div className="flex items-center justify-between gap-2 font-bold text-purple-800 dark:text-purple-300">
                                                                            <span>📋 {c.templateTitle}</span>
                                                                            {c.averageScore !== null && (
                                                                                <span className="font-mono">
                                                                                    میانگین: {c.averageScore.toLocaleString('fa-IR')}/۱۰ ({c.csiPercentage?.toLocaleString('fa-IR')}٪)
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        {c.answers.length > 0 && (
                                                                            <div className="flex flex-wrap gap-1">
                                                                                {c.answers.slice(0, 4).map((ans, aIdx) => (
                                                                                    <span
                                                                                        key={aIdx}
                                                                                        className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-purple-200/70 dark:border-purple-800/50 text-[10px] text-slate-700 dark:text-slate-200 font-bold"
                                                                                    >
                                                                                        {ans.question}: <span className="font-mono text-purple-700 dark:text-purple-300">{ans.answer}</span>
                                                                                    </span>
                                                                                ))}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                );
                                                            }
                                                            return (
                                                                <div
                                                                    key={rec.journalId || recIdx}
                                                                    className="p-2 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2"
                                                                >
                                                                    {rec.rawContent}
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </td>
                                                <td className="py-3 px-3 max-w-xs">
                                                    {row.latestComment ? (
                                                        <div className="flex items-start gap-1.5 text-slate-600 dark:text-slate-300">
                                                            <MessageSquare className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                                                            <span className="leading-relaxed">
                                                                {row.latestComment}
                                                            </span>
                                                        </div>
                                                    ) : (
                                                        <span className="text-slate-400 text-[11px]">
                                                            بدون توضیح تکمیلی
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-3 whitespace-nowrap">
                                                    <div className="font-bold text-slate-700 dark:text-slate-200">
                                                        {row.latestAuthor}
                                                    </div>
                                                    <div className="text-[10px] text-slate-400 font-mono">
                                                        {row.latestDate || '-'}
                                                    </div>
                                                </td>
                                                <td className="py-3 px-3 text-left whitespace-nowrap">
                                                    <button
                                                        type="button"
                                                        onClick={() => onOpenCustomerSurvey(row.user)}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold transition cursor-pointer"
                                                    >
                                                        <Eye className="w-3.5 h-3.5" />
                                                        <span>مشاهده کامل</span>
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                        )}
                    </div>
                )}
            </div>
            <QuestionnaireSettingsModal
                isOpen={isSettingsModalOpen}
                onClose={() => setIsSettingsModalOpen(false)}
                onSaved={() => onRefreshJournals?.()}
            />
        </section>
    );
};

export default CustomerSurveyReportPanel;

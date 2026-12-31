import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    Cell,
    PieChart,
    Pie,
} from 'recharts';
import {
    Users,
    PhoneCall,
    PhoneIncoming,
    PhoneOutgoing,
    PhoneMissed,
    Calendar,
    FileText,
    Clock,
    TrendingUp,
    TrendingDown,
    Download,
    RefreshCw,
    Search,
    ArrowRight,
    Briefcase,
    ShoppingBag,
    AlertCircle,
    ChevronUp,
    ChevronDown,
} from 'lucide-react';
import PersianDatePicker from '../components/PersianDatePicker';
import {
    fetchStaffAnalyticsOverview,
    fetchStaffAnalyticsDetail,
    type StaffAnalyticsOverviewResponse,
    type StaffOverviewRow,
    type StaffDetailResponse,
} from '../services/staffAnalyticsClient';

type DatePreset = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'all' | 'custom';
type SortKey = 'profit' | 'deals' | 'calls' | 'talkMinutes' | 'meetings' | 'journals' | 'activityHours' | 'leaves';
type DetailTab = 'timeline' | 'calls' | 'crm' | 'sections' | 'sales' | 'attendance';

const CHART_COLORS = ['#0284c7', '#059669', '#d97706', '#6366f1', '#e11d48', '#0d9488'];

const pad2 = (n: number) => String(n).padStart(2, '0');

const formatTehranDateIso = (date: Date): string => {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Tehran',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
};

const resolvePresetRange = (preset: DatePreset): { from: string; to: string } => {
    const now = new Date();
    const today = formatTehranDateIso(now);
    if (preset === 'all') return { from: '', to: '' };
    if (preset === 'today') return { from: today, to: today };
    if (preset === 'yesterday') {
        const y = new Date(now.getTime() - 86_400_000);
        const yIso = formatTehranDateIso(y);
        return { from: yIso, to: yIso };
    }
    if (preset === '7d') {
        const start = new Date(now.getTime() - 6 * 86_400_000);
        return { from: formatTehranDateIso(start), to: today };
    }
    if (preset === '30d') {
        const start = new Date(now.getTime() - 29 * 86_400_000);
        return { from: formatTehranDateIso(start), to: today };
    }
    if (preset === 'month') {
        // Approximate current Persian month start using fa-IR Intl parts
        try {
            const pParts = new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
                timeZone: 'Asia/Tehran',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            }).formatToParts(now);
            const jy = pParts.find((p) => p.type === 'year')?.value || '1405';
            const jm = pParts.find((p) => p.type === 'month')?.value || '01';
            return { from: `${jy}/${jm}/01`, to: today };
        } catch {
            const start = new Date(now.getTime() - 29 * 86_400_000);
            return { from: formatTehranDateIso(start), to: today };
        }
    }
    return { from: '', to: '' };
};

const fmtNum = (n?: number | null): string => {
    if (n === undefined || n === null || !Number.isFinite(n)) return '۰';
    return Math.round(n).toLocaleString('fa-IR');
};

const fmtMoney = (n?: number | null): string => {
    if (n === undefined || n === null || !Number.isFinite(n)) return '۰ ریال';
    const abs = Math.abs(Math.round(n));
    const sign = n < 0 ? '-' : '';
    if (abs >= 10_000_000_000) {
        return `${sign}${(abs / 10_000_000_000).toFixed(2).replace('.', '/')} م.ت`;
    }
    if (abs >= 10_000_000) {
        return `${sign}${Math.round(abs / 10_000_000).toLocaleString('fa-IR')} م.ت`;
    }
    return `${sign}${abs.toLocaleString('fa-IR')} ریال`;
};

const fmtMinutesToHm = (mins?: number | null): string => {
    const m = Math.max(0, Math.round(mins || 0));
    const h = Math.floor(m / 60);
    const rem = m % 60;
    if (h === 0) return `${rem.toLocaleString('fa-IR')} د`;
    return `${h.toLocaleString('fa-IR')}:${pad2(rem)}`;
};

const fmtDurationSec = (sec?: number | null): string => {
    const s = Math.max(0, Math.round(sec || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    if (m === 0) return `${rem.toLocaleString('fa-IR')} ثانیه`;
    return `${m.toLocaleString('fa-IR')}:${pad2(rem)} د`;
};

const TIMELINE_LABELS: Record<string, string> = {
    call: 'تماس تلفنی',
    meeting: 'ملاقات حضوری',
    journal: 'گزارش CRM',
    activity: 'فعالیت ثبت‌شده',
    sale: 'فروش',
    order: 'سفارش',
    leave: 'مرخصی',
    overtime: 'اضافه‌کاری',
    advance: 'مساعده',
};

const exportCsvFile = (rows: StaffOverviewRow[], canViewProfit: boolean, dateLabel: string) => {
    const headers = [
        'نام کامل',
        'نام کاربری',
        'واحد',
        'تماس کل',
        'تماس پاسخ‌داده‌شده',
        'تماس بی‌پاسخ',
        'دقایق مکالمه',
        'ملاقات حضوری',
        'گزارش CRM',
        'سرنخ ارجاع‌شده',
        'ساعت فعالیت',
        'روز کاری (تردد)',
        'مرخصی‌ها',
        'اضافه‌کاری (ساعت)',
        'تعداد فروش',
        'انواع فروش',
        'حجم فروش (ریال)',
        ...(canViewProfit ? ['سود ناخالص (ریال)', 'کمیسیون (ریال)'] : []),
    ];

    const escape = (val: unknown) => {
        const s = String(val ?? '').replace(/"/g, '""');
        return `"${s}"`;
    };

    const lines = [headers.map(escape).join(',')];
    for (const r of rows) {
        const cats = Object.values(r.sales.byCategory)
            .map((c) => `${c.label}:${c.count}`)
            .join(' | ');
        const line = [
            r.fullName,
            r.username,
            r.department,
            r.calls.total,
            r.calls.answered,
            r.calls.unanswered,
            r.calls.talkMinutes,
            r.meetings.total,
            r.crm.journalsCount,
            r.crm.leadsAssigned,
            r.activity.totalHours,
            r.attendance.workDaysCount,
            r.requests.leaveCount,
            r.requests.overtimeHours,
            r.sales.dealsCount,
            cats || '—',
            r.sales.salesVolume,
            ...(canViewProfit ? [r.sales.grossProfit ?? 0, r.sales.commissionTotal ?? 0] : []),
        ];
        lines.push(line.map(escape).join(','));
    }

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `staff-analytics-${dateLabel}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
};

export const StaffAnalyticsPage: React.FC = () => {
    const [preset, setPreset] = useState<DatePreset>('30d');
    const [customFrom, setCustomFrom] = useState('');
    const [customTo, setCustomTo] = useState('');
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedDepartment, setSelectedDepartment] = useState('ALL');
    const [sortKey, setSortKey] = useState<SortKey>('profit');
    const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');

    const [overview, setOverview] = useState<StaffAnalyticsOverviewResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [selectedUsername, setSelectedUsername] = useState<string>('');
    const [detail, setDetail] = useState<StaffDetailResponse | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState<string | null>(null);
    const [detailTab, setDetailTab] = useState<DetailTab>('timeline');

    const effectiveRange = useMemo(() => {
        if (preset === 'custom') {
            return { from: customFrom.trim(), to: customTo.trim() };
        }
        return resolvePresetRange(preset);
    }, [preset, customFrom, customTo]);

    const loadOverview = useCallback(
        async (isManualRefresh = false) => {
            if (isManualRefresh) setRefreshing(true);
            else setLoading(true);
            setError(null);
            try {
                const res = await fetchStaffAnalyticsOverview({
                    dateFrom: effectiveRange.from || undefined,
                    dateTo: effectiveRange.to || undefined,
                    refresh: isManualRefresh,
                });
                setOverview(res);
                if (!res.canViewProfit && sortKey === 'profit') {
                    setSortKey('deals');
                }
            } catch (e: any) {
                setError(e?.message || 'خطا در بارگذاری داده‌های عملکرد پرسنل');
            } finally {
                setLoading(false);
                setRefreshing(false);
            }
        },
        [effectiveRange.from, effectiveRange.to, sortKey]
    );

    useEffect(() => {
        loadOverview(false);
    }, [effectiveRange.from, effectiveRange.to]);

    const loadDetail = useCallback(
        async (username: string) => {
            if (!username) {
                setDetail(null);
                return;
            }
            setDetailLoading(true);
            setDetailError(null);
            try {
                const res = await fetchStaffAnalyticsDetail(username, {
                    dateFrom: effectiveRange.from || undefined,
                    dateTo: effectiveRange.to || undefined,
                });
                setDetail(res);
            } catch (e: any) {
                setDetailError(e?.message || 'خطا در دریافت جزئیات این پرسنل');
                setDetail(null);
            } finally {
                setDetailLoading(false);
            }
        },
        [effectiveRange.from, effectiveRange.to]
    );

    useEffect(() => {
        if (selectedUsername) {
            loadDetail(selectedUsername);
        } else {
            setDetail(null);
        }
    }, [selectedUsername, loadDetail]);

    const departments = useMemo(() => {
        const set = new Set<string>();
        overview?.staff.forEach((s) => {
            if (s.department) set.add(s.department);
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b, 'fa'));
    }, [overview]);

    const filteredStaff = useMemo(() => {
        if (!overview) return [];
        const q = searchQuery.trim().toLowerCase();
        const list = overview.staff.filter((s) => {
            if (selectedDepartment !== 'ALL' && s.department !== selectedDepartment) return false;
            if (!q) return true;
            return (
                s.fullName.toLowerCase().includes(q) ||
                s.username.toLowerCase().includes(q) ||
                s.department.toLowerCase().includes(q) ||
                s.positionTitle.toLowerCase().includes(q)
            );
        });
        const getVal = (s: StaffOverviewRow): number => {
            switch (sortKey) {
                case 'profit':
                    return s.sales.grossProfit ?? 0;
                case 'deals':
                    return s.sales.dealsCount;
                case 'calls':
                    return s.calls.answered;
                case 'talkMinutes':
                    return s.calls.talkMinutes;
                case 'meetings':
                    return s.meetings.total;
                case 'journals':
                    return s.crm.journalsCount;
                case 'activityHours':
                    return s.activity.totalHours;
                case 'leaves':
                    return s.requests.leaveCount;
                default:
                    return 0;
            }
        };
        return [...list].sort((a, b) => (sortDir === 'desc' ? getVal(b) - getVal(a) : getVal(a) - getVal(b)));
    }, [overview, searchQuery, selectedDepartment, sortKey, sortDir]);

    const selectedSummaryRow = useMemo(
        () => overview?.staff.find((s) => s.username === selectedUsername) || null,
        [overview, selectedUsername]
    );

    const toggleSort = (key: SortKey) => {
        if (sortKey === key) setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
        else {
            setSortKey(key);
            setSortDir('desc');
        }
    };

    const renderSortArrow = (key: SortKey) => {
        if (sortKey !== key) return null;
        return sortDir === 'desc' ? (
            <ChevronDown className="w-3.5 h-3.5 inline mr-0.5" />
        ) : (
            <ChevronUp className="w-3.5 h-3.5 inline mr-0.5" />
        );
    };

    const chartData = useMemo(() => {
        if (!overview) return [];
        const pool = overview.topPerformers.slice(0, 8);
        return pool.map((p) => ({
            name: p.fullName.length > 14 ? `${p.fullName.slice(0, 14)}…` : p.fullName,
            value: overview.canViewProfit ? Math.round((p.grossProfit || 0) / 10_000_000) : p.dealsCount,
            rawProfit: p.grossProfit || 0,
            deals: p.dealsCount,
        }));
    }, [overview]);

    const selectedCategoryChart = useMemo(() => {
        if (!selectedSummaryRow) return [];
        return Object.entries(selectedSummaryRow.sales.byCategory).map(([key, val], idx) => ({
            name: val.label || key,
            value: val.count,
            volume: val.volume,
            profit: val.grossProfit ?? 0,
            color: CHART_COLORS[idx % CHART_COLORS.length],
        }));
    }, [selectedSummaryRow]);

    const selectedSectionsChart = useMemo(() => {
        if (!selectedSummaryRow) return [];
        return selectedSummaryRow.activity.sections.map((sec) => ({
            name: sec.name.length > 18 ? `${sec.name.slice(0, 18)}…` : sec.name,
            minutes: sec.minutes,
            count: sec.count,
        }));
    }, [selectedSummaryRow]);

    const presetOptions: Array<{ key: DatePreset; label: string }> = [
        { key: 'today', label: 'امروز' },
        { key: 'yesterday', label: 'دیروز' },
        { key: '7d', label: '۷ روز' },
        { key: '30d', label: '۳۰ روز' },
        { key: 'month', label: 'ماه جاری' },
        { key: 'all', label: 'همه' },
        { key: 'custom', label: 'دلخواه' },
    ];

    const dateRangeLabel = effectiveRange.from || effectiveRange.to
        ? `${effectiveRange.from || 'ابتدا'} تا ${effectiveRange.to || 'اکنون'}`
        : 'تمام بازه زمانی';

    return (
        <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6" dir="rtl">
            {/* Header */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
                <div className="min-w-0">
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
                        رصد عملکرد و سودآوری پرسنل
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                        گزارش یکپارچه تماس‌ها، ملاقات‌های حضوری، CRM، فعالیت‌ها، حضور و غیاب، مرخصی و سودآوری فروش
                        <span className="mx-2" aria-hidden="true">·</span>
                        <span className="tabular-nums">{dateRangeLabel}</span>
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={() => loadOverview(true)}
                        disabled={refreshing || loading}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                        بروزرسانی
                    </button>
                    {overview && overview.staff.length > 0 && (
                        <button
                            type="button"
                            onClick={() =>
                                exportCsvFile(
                                    filteredStaff,
                                    overview.canViewProfit,
                                    preset === 'custom' ? 'custom' : preset
                                )
                            }
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-sky-600 text-white hover:bg-slate-800 dark:hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
                        >
                            <Download className="w-3.5 h-3.5" />
                            خروجی CSV
                        </button>
                    )}
                </div>
            </div>

            {/* Filters Bar */}
            <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    {/* Date Presets Segmented Control */}
                    <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 overflow-x-auto max-w-full">
                        {presetOptions.map((opt) => (
                            <button
                                key={opt.key}
                                type="button"
                                onClick={() => setPreset(opt.key)}
                                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[34px] ${
                                    preset === opt.key
                                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>

                    {/* Employee Quick Selector & Department */}
                    <div className="flex flex-wrap items-center gap-2">
                        <select
                            aria-label="انتخاب سریع پرسنل"
                            value={selectedUsername}
                            onChange={(e) => {
                                setSelectedUsername(e.target.value);
                                setDetailTab('timeline');
                            }}
                            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 min-h-[40px] min-w-[190px]"
                        >
                            <option value="">نمای کلی همه پرسنل</option>
                            {(overview?.staff || []).map((s) => (
                                <option key={s.username} value={s.username}>
                                    {s.fullName} — {s.department}
                                </option>
                            ))}
                        </select>

                        {!selectedUsername && (
                            <>
                                <select
                                    aria-label="فیلتر واحد سازمانی"
                                    value={selectedDepartment}
                                    onChange={(e) => setSelectedDepartment(e.target.value)}
                                    className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 min-h-[40px]"
                                >
                                    <option value="ALL">همه واحدها</option>
                                    {departments.map((d) => (
                                        <option key={d} value={d}>
                                            {d}
                                        </option>
                                    ))}
                                </select>
                                <div className="relative">
                                    <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        type="text"
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        placeholder="جستجوی نام پرسنل..."
                                        className="pr-8 pl-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 min-h-[40px] w-48 sm:w-56"
                                    />
                                </div>
                            </>
                        )}
                    </div>
                </div>

                {/* Custom Date Picker Row */}
                {preset === 'custom' && (
                    <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
                        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                            <span className="shrink-0 font-medium">از تاریخ:</span>
                            <div className="w-40">
                                <PersianDatePicker
                                    value={customFrom}
                                    onChange={(val) => setCustomFrom(val)}
                                    placeholder="مثلاً 1405/09/01"
                                />
                            </div>
                        </div>
                        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                            <span className="shrink-0 font-medium">تا تاریخ:</span>
                            <div className="w-40">
                                <PersianDatePicker
                                    value={customTo}
                                    onChange={(val) => setCustomTo(val)}
                                    placeholder="مثلاً 1405/10/10"
                                />
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Error State */}
            {error && (
                <div className="flex items-center gap-2.5 p-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-sm">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {/* Loading Skeleton */}
            {loading && !overview && (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 lg:grid-cols-6 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900 divide-x divide-x-reverse divide-slate-200 dark:divide-slate-800">
                        {Array.from({ length: 6 }).map((_, i) => (
                            <div key={i} className="p-4 space-y-2 animate-pulse">
                                <div className="h-3 w-20 bg-slate-200 dark:bg-slate-800 rounded" />
                                <div className="h-6 w-16 bg-slate-200 dark:bg-slate-800 rounded" />
                            </div>
                        ))}
                    </div>
                    <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
                </div>
            )}

            {/* ===================== INDIVIDUAL 360° VIEW ===================== */}
            {overview && selectedUsername && selectedSummaryRow && (
                <div className="space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                        <div className="space-y-1 min-w-0">
                            <button
                                type="button"
                                onClick={() => setSelectedUsername('')}
                                className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline mb-1"
                            >
                                <ArrowRight className="w-3.5 h-3.5" />
                                بازگشت به لیست همه پرسنل
                            </button>
                            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white truncate">
                                {selectedSummaryRow.fullName}
                            </h2>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                                <span>{selectedSummaryRow.positionTitle}</span>
                                <span aria-hidden="true">·</span>
                                <span>{selectedSummaryRow.department}</span>
                                {selectedSummaryRow.mobile && (
                                    <>
                                        <span aria-hidden="true">·</span>
                                        <span className="tabular-nums font-mono" dir="ltr">
                                            {selectedSummaryRow.mobile}
                                        </span>
                                    </>
                                )}
                                {selectedSummaryRow.lastActiveAt && (
                                    <>
                                        <span aria-hidden="true">·</span>
                                        <span className="tabular-nums">
                                            آخرین فعالیت: {selectedSummaryRow.lastActiveAt}
                                        </span>
                                    </>
                                )}
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-sm shrink-0">
                            <div className="text-right">
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">مکالمه تلفنی</div>
                                <div className="font-bold tabular-nums text-slate-900 dark:text-white">
                                    {fmtNum(selectedSummaryRow.calls.talkMinutes)} دقیقه
                                </div>
                            </div>
                            <div className="h-8 w-px bg-slate-200 dark:bg-slate-800" />
                            <div className="text-right">
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">فروش</div>
                                <div className="font-bold tabular-nums text-slate-900 dark:text-white">
                                    {selectedSummaryRow.sales.dealsCount.toLocaleString('fa-IR')} معامله
                                </div>
                            </div>
                            {overview.canViewProfit && (
                                <>
                                    <div className="h-8 w-px bg-slate-200 dark:bg-slate-800" />
                                    <div className="text-right">
                                        <div className="text-[11px] text-slate-500 dark:text-slate-400">سودآوری</div>
                                        <div
                                            className={`font-bold tabular-nums ${
                                                (selectedSummaryRow.sales.grossProfit ?? 0) >= 0
                                                    ? 'text-emerald-600 dark:text-emerald-400'
                                                    : 'text-rose-600 dark:text-rose-400'
                                            }`}
                                        >
                                            {fmtMoney(selectedSummaryRow.sales.grossProfit)}
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>
                    </div>

                    {/* Individual KPI Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900 divide-y sm:divide-y-0 divide-x-0 sm:divide-x sm:divide-x-reverse divide-slate-200 dark:divide-slate-800">
                        <div className="p-4">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">تماس پاسخ / کل</div>
                            <div className="text-lg font-bold tabular-nums text-slate-900 dark:text-white mt-1">
                                {fmtNum(selectedSummaryRow.calls.answered)}
                                <span className="text-xs font-normal text-slate-400 mr-1">
                                    / {fmtNum(selectedSummaryRow.calls.total)}
                                </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                میانگین {fmtDurationSec(selectedSummaryRow.calls.avgTalkSeconds)}
                            </div>
                        </div>
                        <div className="p-4">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">ملاقات حضوری</div>
                            <div className="text-lg font-bold tabular-nums text-slate-900 dark:text-white mt-1">
                                {fmtNum(selectedSummaryRow.meetings.total)}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                {selectedSummaryRow.meetings.total > 0 ? 'ثبت شده در CRM' : 'بدون ملاقات'}
                            </div>
                        </div>
                        <div className="p-4">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">گزارش CRM</div>
                            <div className="text-lg font-bold tabular-nums text-slate-900 dark:text-white mt-1">
                                {fmtNum(selectedSummaryRow.crm.journalsCount)}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                سرنخ: {fmtNum(selectedSummaryRow.crm.leadsAssigned)}
                            </div>
                        </div>
                        <div className="p-4">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">فعالیت ثبت‌شده</div>
                            <div className="text-lg font-bold tabular-nums text-slate-900 dark:text-white mt-1">
                                {selectedSummaryRow.activity.totalHours.toLocaleString('fa-IR')} ساعت
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                {fmtNum(selectedSummaryRow.activity.logsCount)} گزارش
                            </div>
                        </div>
                        <div className="p-4">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">کارکرد / مرخصی</div>
                            <div className="text-lg font-bold tabular-nums text-slate-900 dark:text-white mt-1">
                                {selectedSummaryRow.attendance.hasTimesheet
                                    ? `${fmtNum(selectedSummaryRow.attendance.workDaysCount)} روز`
                                    : '—'}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                درخواست مرخصی: {fmtNum(selectedSummaryRow.requests.leaveCount)}
                            </div>
                        </div>
                        <div className="p-4">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">حجم فروش</div>
                            <div className="text-base font-bold tabular-nums text-slate-900 dark:text-white mt-1 truncate">
                                {fmtMoney(selectedSummaryRow.sales.salesVolume)}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                سفارشات: {fmtNum(selectedSummaryRow.sales.ordersCount)}
                            </div>
                        </div>
                    </div>

                    {/* Detail Tabs */}
                    <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
                        {(
                            [
                                { id: 'timeline', label: 'خط زمانی' },
                                { id: 'calls', label: `تماس‌ها (${fmtNum(selectedSummaryRow.calls.total)})` },
                                {
                                    id: 'crm',
                                    label: `ملاقات و CRM (${fmtNum(
                                        selectedSummaryRow.meetings.total + selectedSummaryRow.crm.journalsCount
                                    )})`,
                                },
                                { id: 'sections', label: 'بخش‌های فعالیت' },
                                { id: 'sales', label: `فروش و سودآوری (${selectedSummaryRow.sales.dealsCount.toLocaleString('fa-IR')})` },
                                {
                                    id: 'attendance',
                                    label: `حضور و درخواست‌ها (${fmtNum(
                                        selectedSummaryRow.requests.leaveCount +
                                            selectedSummaryRow.requests.overtimeCount +
                                            selectedSummaryRow.requests.advanceCount
                                    )})`,
                                },
                            ] as Array<{ id: DetailTab; label: string }>
                        ).map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setDetailTab(tab.id)}
                                className={`px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                                    detailTab === tab.id
                                        ? 'border-sky-600 text-sky-700 dark:text-sky-400 dark:border-sky-400'
                                        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>

                    {/* Detail Tab Content */}
                    {detailLoading ? (
                        <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 animate-pulse">
                            {Array.from({ length: 5 }).map((_, i) => (
                                <div key={i} className="h-10 bg-slate-100 dark:bg-slate-800 rounded" />
                            ))}
                        </div>
                    ) : detailError ? (
                        <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-sm">
                            {detailError}
                        </div>
                    ) : detail ? (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                            {/* TIMELINE */}
                            {detailTab === 'timeline' && (
                                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {detail.timeline.length === 0 ? (
                                        <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                                            در این بازه زمانی رویدادی برای این کارمند ثبت نشده است.
                                        </div>
                                    ) : (
                                        detail.timeline.map((ev) => (
                                            <div key={ev.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                                <div className="min-w-0">
                                                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                                        {ev.title}
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                                        <span>{TIMELINE_LABELS[ev.type] || ev.type}</span>
                                                        <span aria-hidden="true">·</span>
                                                        <span className="truncate max-w-xl">{ev.subtitle}</span>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                                                    {ev.meta && <span>{ev.meta}</span>}
                                                    {ev.status && <span>{ev.status}</span>}
                                                    <span className="font-mono">{ev.date}</span>
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>
                            )}

                            {/* CALLS */}
                            {detailTab === 'calls' && (
                                <div className="overflow-x-auto">
                                    {detail.calls.length === 0 ? (
                                        <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                                            هیچ تماس تلفنی در این بازه زمانی یافت نشد.
                                        </div>
                                    ) : (
                                        <table className="w-full text-right text-xs">
                                            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                                                <tr>
                                                    <th className="px-4 py-3 font-medium">نوع تماس</th>
                                                    <th className="px-4 py-3 font-medium">شماره مشتری</th>
                                                    <th className="px-4 py-3 font-medium">وضعیت</th>
                                                    <th className="px-4 py-3 font-medium">مدت مکالمه</th>
                                                    <th className="px-4 py-3 font-medium">زمان</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                {detail.calls.map((c) => (
                                                    <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                                        <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                                            {c.direction === 'outbound' ? (
                                                                <span className="inline-flex items-center gap-1.5">
                                                                    <PhoneOutgoing className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                                                                    خروجی
                                                                </span>
                                                            ) : (
                                                                <span className="inline-flex items-center gap-1.5">
                                                                    <PhoneIncoming className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                                                    ورودی
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-2.5 font-mono tabular-nums text-slate-800 dark:text-slate-200" dir="ltr">
                                                            {c.customerPhone || '—'}
                                                        </td>
                                                        <td className="px-4 py-2.5 whitespace-nowrap">
                                                            {c.answered ? (
                                                                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                                                    پاسخ داده شده
                                                                </span>
                                                            ) : (
                                                                <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-medium">
                                                                    <PhoneMissed className="w-3.5 h-3.5" />
                                                                    بی‌پاسخ
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-2.5 tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                                            {fmtDurationSec(c.durationSec)}
                                                        </td>
                                                        <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap" dir="ltr">
                                                            {c.time || '—'}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    )}
                                </div>
                            )}

                            {/* MEETINGS & CRM */}
                            {detailTab === 'crm' && (
                                <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-3 flex items-center gap-2">
                                            <Calendar className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                                            ملاقات‌های حضوری ({fmtNum(detail.meetings.length)})
                                        </h3>
                                        {detail.meetings.length === 0 ? (
                                            <p className="text-xs text-slate-500 dark:text-slate-400 py-6">
                                                ملاقات حضوری در این بازه ثبت نشده است.
                                            </p>
                                        ) : (
                                            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                                                {detail.meetings.map((m) => (
                                                    <div key={m.id} className="p-3 space-y-1">
                                                        <div className="flex items-center justify-between gap-2 text-xs">
                                                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                                                                {m.stage}
                                                            </span>
                                                            <span className="text-slate-500 dark:text-slate-400 tabular-nums font-mono">
                                                                {m.date} {m.time}
                                                            </span>
                                                        </div>
                                                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                                            {m.notes || m.location || 'بدون یادداشت'}
                                                        </p>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    <div>
                                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-3 flex items-center gap-2">
                                            <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                            گزارش‌های ثبت‌شده در CRM ({fmtNum(detail.journals.length)})
                                        </h3>
                                        {detail.journals.length === 0 ? (
                                            <p className="text-xs text-slate-500 dark:text-slate-400 py-6">
                                                گزارشی در CRM در این بازه ثبت نشده است.
                                            </p>
                                        ) : (
                                            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                                                {detail.journals.map((j) => (
                                                    <div key={j.id} className="p-3 space-y-1">
                                                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                                            <span>{j.customerId ? `پرونده مشتری #${j.customerId}` : 'گزارش CRM'}</span>
                                                            <span className="tabular-nums font-mono">{j.createdAt.slice(0, 16)}</span>
                                                        </div>
                                                        <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                                                            {j.content}
                                                        </p>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* ACTIVITY SECTIONS */}
                            {detailTab === 'sections' && (
                                <div className="p-5 space-y-6">
                                    {selectedSectionsChart.length > 0 && (
                                        <div className="h-64">
                                            <ResponsiveContainer width="100%" height="100%">
                                                <BarChart data={selectedSectionsChart} layout="vertical" margin={{ top: 4, right: 16, left: 16, bottom: 4 }}>
                                                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                                                    <XAxis type="number" tick={{ fontSize: 11 }} />
                                                    <YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 11 }} />
                                                    <Tooltip
                                                        formatter={(v: any) => [`${fmtNum(Number(v))} دقیقه`, 'مدت فعالیت']}
                                                    />
                                                    <Bar dataKey="minutes" fill="#0284c7" radius={[0, 4, 4, 0]} />
                                                </BarChart>
                                            </ResponsiveContainer>
                                        </div>
                                    )}
                                    {detail.activities.length === 0 ? (
                                        <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-6">
                                            گزارش فعالیت دستی در ماژول مدیریت فعالیت‌ها ثبت نشده است.
                                        </p>
                                    ) : (
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-right text-xs">
                                                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                                                    <tr>
                                                        <th className="px-4 py-2.5 font-medium">عنوان فعالیت</th>
                                                        <th className="px-4 py-2.5 font-medium">بخش / دپارتمان</th>
                                                        <th className="px-4 py-2.5 font-medium">مدت</th>
                                                        <th className="px-4 py-2.5 font-medium">تاریخ</th>
                                                        <th className="px-4 py-2.5 font-medium">وضعیت</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                    {detail.activities.map((a) => (
                                                        <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                                            <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-slate-100">
                                                                {a.title}
                                                            </td>
                                                            <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{a.section}</td>
                                                            <td className="px-4 py-2.5 tabular-nums">{fmtMinutesToHm(a.minutes)}</td>
                                                            <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">{a.date}</td>
                                                            <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{a.status || '—'}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* SALES & PROFITABILITY */}
                            {detailTab === 'sales' && (
                                <div className="p-5 space-y-6">
                                    {selectedCategoryChart.length > 0 && (
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
                                            <div className="h-56">
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <PieChart>
                                                        <Pie
                                                            data={selectedCategoryChart}
                                                            dataKey="value"
                                                            nameKey="name"
                                                            innerRadius={50}
                                                            outerRadius={80}
                                                            paddingAngle={2}
                                                        >
                                                            {selectedCategoryChart.map((entry, idx) => (
                                                                <Cell key={idx} fill={entry.color} />
                                                            ))}
                                                        </Pie>
                                                        <Tooltip
                                                            formatter={(v: any, _name: any, item: any) => [
                                                                `${v} معامله (${fmtMoney(item?.payload?.volume)})`,
                                                                item?.payload?.name,
                                                            ]}
                                                        />
                                                    </PieChart>
                                                </ResponsiveContainer>
                                            </div>
                                            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                                                {selectedCategoryChart.map((cat) => (
                                                    <div key={cat.name} className="px-4 py-2.5 flex items-center justify-between text-xs">
                                                        <span className="font-medium text-slate-800 dark:text-slate-200 flex items-center gap-2">
                                                            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: cat.color }} />
                                                            {cat.name}
                                                        </span>
                                                        <span className="tabular-nums text-slate-600 dark:text-slate-300">
                                                            {cat.value.toLocaleString('fa-IR')} فروش · {fmtMoney(cat.volume)}
                                                            {overview.canViewProfit && ` · سود: ${fmtMoney(cat.profit)}`}
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    <div className="overflow-x-auto">
                                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-3 flex items-center gap-2">
                                            <ShoppingBag className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                                            جزئیات معاملات فروش ({fmtNum(detail.deals.length)})
                                        </h3>
                                        {detail.deals.length === 0 ? (
                                            <p className="text-xs text-slate-500 dark:text-slate-400 py-6">
                                                معامله فروشی در این بازه زمانی برای این پرسنل ثبت نشده است.
                                            </p>
                                        ) : (
                                            <table className="w-full text-right text-xs">
                                                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                                                    <tr>
                                                        <th className="px-4 py-2.5 font-medium">خودرو</th>
                                                        <th className="px-4 py-2.5 font-medium">نوع فروش</th>
                                                        <th className="px-4 py-2.5 font-medium">خریدار</th>
                                                        <th className="px-4 py-2.5 font-medium">مبلغ معامله</th>
                                                        {overview.canViewProfit && (
                                                            <>
                                                                <th className="px-4 py-2.5 font-medium">سود ناخالص</th>
                                                                <th className="px-4 py-2.5 font-medium">کمیسیون</th>
                                                            </>
                                                        )}
                                                        <th className="px-4 py-2.5 font-medium">تاریخ</th>
                                                        <th className="px-4 py-2.5 font-medium">وضعیت</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                    {detail.deals.map((d) => (
                                                        <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                                            <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                                                                {d.carModel}
                                                                {d.isShared && (
                                                                    <span className="text-[11px] text-slate-400 mr-1">(مشترک)</span>
                                                                )}
                                                            </td>
                                                            <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{d.categoryLabel}</td>
                                                            <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{d.buyerName || '—'}</td>
                                                            <td className="px-4 py-2.5 tabular-nums whitespace-nowrap">{fmtMoney(d.salePrice)}</td>
                                                            {overview.canViewProfit && (
                                                                <>
                                                                    <td
                                                                        className={`px-4 py-2.5 tabular-nums font-medium whitespace-nowrap ${
                                                                            (d.grossProfit ?? 0) >= 0
                                                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                                                : 'text-rose-600 dark:text-rose-400'
                                                                        }`}
                                                                    >
                                                                        {fmtMoney(d.grossProfit)}
                                                                    </td>
                                                                    <td className="px-4 py-2.5 tabular-nums whitespace-nowrap">
                                                                        {fmtMoney(d.commissionAmount)}
                                                                    </td>
                                                                </>
                                                            )}
                                                            <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                                                {d.dealDate || '—'}
                                                            </td>
                                                            <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                                                {d.paymentStatus}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* ATTENDANCE & REQUESTS */}
                            {detailTab === 'attendance' && (
                                <div className="p-5 space-y-6">
                                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
                                        <div>
                                            <div className="text-[11px] text-slate-500 dark:text-slate-400">روز کاری</div>
                                            <div className="text-base font-bold tabular-nums mt-0.5">
                                                {fmtNum(selectedSummaryRow.attendance.workDaysCount)}
                                            </div>
                                        </div>
                                        <div>
                                            <div className="text-[11px] text-slate-500 dark:text-slate-400">روز مرخصی (تردد)</div>
                                            <div className="text-base font-bold tabular-nums mt-0.5">
                                                {fmtNum(selectedSummaryRow.attendance.leaveDaysCount)}
                                            </div>
                                        </div>
                                        <div>
                                            <div className="text-[11px] text-slate-500 dark:text-slate-400">کارکرد نهایی</div>
                                            <div className="text-base font-bold tabular-nums mt-0.5">
                                                {fmtMinutesToHm(selectedSummaryRow.attendance.workMinutes)}
                                            </div>
                                        </div>
                                        <div>
                                            <div className="text-[11px] text-slate-500 dark:text-slate-400">اضافه‌کار</div>
                                            <div className="text-base font-bold tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                                                +{fmtMinutesToHm(selectedSummaryRow.attendance.overtimeMinutes)}
                                            </div>
                                        </div>
                                        <div>
                                            <div className="text-[11px] text-slate-500 dark:text-slate-400">کسری کار</div>
                                            <div className="text-base font-bold tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
                                                -{fmtMinutesToHm(selectedSummaryRow.attendance.deficitMinutes)}
                                            </div>
                                        </div>
                                        <div>
                                            <div className="text-[11px] text-slate-500 dark:text-slate-400">تأخیر غیرمجاز</div>
                                            <div className="text-base font-bold tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
                                                {fmtMinutesToHm(selectedSummaryRow.attendance.unauthorizedDelayMinutes)}
                                            </div>
                                        </div>
                                    </div>

                                    <div>
                                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-3 flex items-center gap-2">
                                            <Briefcase className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                                            درخواست‌های مرخصی، اضافه‌کاری و مساعده ({fmtNum(detail.requests.length)})
                                        </h3>
                                        {detail.requests.length === 0 ? (
                                            <p className="text-xs text-slate-500 dark:text-slate-400 py-6">
                                                درخواستی در این بازه زمانی ثبت نشده است.
                                            </p>
                                        ) : (
                                            <div className="overflow-x-auto">
                                                <table className="w-full text-right text-xs">
                                                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                                                        <tr>
                                                            <th className="px-4 py-2.5 font-medium">نوع درخواست</th>
                                                            <th className="px-4 py-2.5 font-medium">تاریخ</th>
                                                            <th className="px-4 py-2.5 font-medium">مقدار / ساعت</th>
                                                            <th className="px-4 py-2.5 font-medium">وضعیت</th>
                                                            <th className="px-4 py-2.5 font-medium">توضیحات</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                        {detail.requests.map((req) => (
                                                            <tr key={req.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                                                <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                                                    {req.kindLabel}
                                                                </td>
                                                                <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                                                    {req.date || '—'}
                                                                    {req.endDate && req.endDate !== req.date ? ` تا ${req.endDate}` : ''}
                                                                </td>
                                                                <td className="px-4 py-2.5 tabular-nums whitespace-nowrap">
                                                                    {req.kind === 'advance'
                                                                        ? fmtMoney(req.amount)
                                                                        : req.hours
                                                                          ? `${req.hours.toLocaleString('fa-IR')} ساعت`
                                                                          : '—'}
                                                                </td>
                                                                <td className="px-4 py-2.5 whitespace-nowrap">
                                                                    <span
                                                                        className={
                                                                            req.statusKey === 'approved'
                                                                                ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                                                                : req.statusKey === 'rejected'
                                                                                  ? 'text-rose-600 dark:text-rose-400 font-medium'
                                                                                  : 'text-amber-700 dark:text-amber-400 font-medium'
                                                                        }
                                                                    >
                                                                        {req.status}
                                                                    </span>
                                                                </td>
                                                                <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300 max-w-md truncate">
                                                                    {req.reason || '—'}
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : null}
                </div>
            )}

            {/* ===================== TEAM OVERVIEW ===================== */}
            {overview && !selectedUsername && (
                <div className="space-y-6">
                    {/* Single-Elevation Summary Strip */}
                    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900 divide-y md:divide-y-0 divide-x-0 md:divide-x md:divide-x-reverse divide-slate-200 dark:divide-slate-800">
                        <div className="p-4">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                <Users className="w-3.5 h-3.5" />
                                پرسنل فعال
                            </div>
                            <div className="text-xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
                                {fmtNum(overview.totals.activeStaffCount)}
                                <span className="text-xs font-normal text-slate-400 mr-1">
                                    / {fmtNum(overview.totals.staffCount)}
                                </span>
                            </div>
                        </div>
                        <div className="p-4">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                <PhoneCall className="w-3.5 h-3.5" />
                                مکالمه تلفنی
                            </div>
                            <div className="text-xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
                                {fmtNum(overview.totals.talkMinutes)} د
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                {fmtNum(overview.totals.answeredCalls)} تماس پاسخ
                            </div>
                        </div>
                        <div className="p-4">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5" />
                                ملاقات و CRM
                            </div>
                            <div className="text-xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
                                {fmtNum(overview.totals.totalMeetings)}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                {fmtNum(overview.totals.totalJournals)} گزارش CRM
                            </div>
                        </div>
                        <div className="p-4">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5" />
                                فعالیت و مرخصی
                            </div>
                            <div className="text-xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
                                {overview.totals.totalActivityHours.toLocaleString('fa-IR')} س
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                {fmtNum(overview.totals.totalLeaveCount)} درخواست مرخصی
                            </div>
                        </div>
                        <div className="p-4">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                <ShoppingBag className="w-3.5 h-3.5" />
                                فروش کل
                            </div>
                            <div className="text-xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
                                {overview.totals.totalDeals.toLocaleString('fa-IR')}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                {fmtMoney(overview.totals.totalSalesVolume)}
                            </div>
                        </div>
                        <div className="p-4">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {overview.canViewProfit ? 'سود ناخالص کل' : 'سفارشات ثبت‌شده'}
                            </div>
                            <div
                                className={`text-lg font-bold tabular-nums mt-1 ${
                                    overview.canViewProfit
                                        ? (overview.totals.totalGrossProfit ?? 0) >= 0
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : 'text-rose-600 dark:text-rose-400'
                                        : 'text-slate-900 dark:text-white'
                                }`}
                            >
                                {overview.canViewProfit
                                    ? fmtMoney(overview.totals.totalGrossProfit)
                                    : fmtNum(overview.totals.totalOrders)}
                            </div>
                        </div>
                    </div>

                    {/* Top vs Lowest Profitable + Chart */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                        {/* Most Profitable */}
                        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col">
                            <div className="flex items-center justify-between mb-3">
                                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                    <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                    {overview.canViewProfit ? 'سودآورترین پرسنل' : 'پرفروش‌ترین پرسنل'}
                                </h2>
                            </div>
                            {overview.topPerformers.length === 0 ? (
                                <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                                    فروشی در این بازه زمانی ثبت نشده است.
                                </p>
                            ) : (
                                <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
                                    {overview.topPerformers.map((p, idx) => (
                                        <button
                                            key={p.username}
                                            type="button"
                                            onClick={() => {
                                                setSelectedUsername(p.username);
                                                setDetailTab('sales');
                                            }}
                                            className="w-full py-2.5 flex items-center justify-between gap-3 text-right hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors rounded px-1"
                                        >
                                            <div className="min-w-0">
                                                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                                    <span className="text-slate-400 tabular-nums ml-1.5">{idx + 1}.</span>
                                                    {p.fullName}
                                                </div>
                                                <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                                    {p.department} · {p.dealsCount.toLocaleString('fa-IR')} فروش
                                                </div>
                                            </div>
                                            <span className="text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
                                                {overview.canViewProfit
                                                    ? fmtMoney(p.grossProfit)
                                                    : fmtMoney(p.salesVolume)}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Least Profitable */}
                        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col">
                            <div className="flex items-center justify-between mb-3">
                                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                    <TrendingDown className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                                    {overview.canViewProfit ? 'کم‌سودترین پرسنل (دارای فروش)' : 'کمترین فروش (دارای فروش)'}
                                </h2>
                            </div>
                            {overview.lowestPerformers.length === 0 ? (
                                <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                                    داده‌ای برای مقایسه در این بازه موجود نیست.
                                </p>
                            ) : (
                                <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
                                    {overview.lowestPerformers.map((p, idx) => (
                                        <button
                                            key={p.username}
                                            type="button"
                                            onClick={() => {
                                                setSelectedUsername(p.username);
                                                setDetailTab('sales');
                                            }}
                                            className="w-full py-2.5 flex items-center justify-between gap-3 text-right hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors rounded px-1"
                                        >
                                            <div className="min-w-0">
                                                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                                    <span className="text-slate-400 tabular-nums ml-1.5">{idx + 1}.</span>
                                                    {p.fullName}
                                                </div>
                                                <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                                    {p.department} · {p.dealsCount.toLocaleString('fa-IR')} فروش
                                                </div>
                                            </div>
                                            <span
                                                className={`text-xs font-bold tabular-nums whitespace-nowrap shrink-0 ${
                                                    overview.canViewProfit && (p.grossProfit || 0) < 0
                                                        ? 'text-rose-600 dark:text-rose-400'
                                                        : 'text-slate-700 dark:text-slate-300'
                                                }`}
                                            >
                                                {overview.canViewProfit
                                                    ? fmtMoney(p.grossProfit)
                                                    : fmtMoney(p.salesVolume)}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Comparison Chart */}
                        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col">
                            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
                                {overview.canViewProfit ? 'نمودار سودآوری (میلیون تومان)' : 'نمودار تعداد فروش'}
                            </h2>
                            {chartData.length === 0 ? (
                                <div className="flex-1 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 py-8">
                                    داده‌ای برای رسم نمودار وجود ندارد.
                                </div>
                            ) : (
                                <div className="h-56 flex-1 min-h-[210px]">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={chartData} margin={{ top: 6, right: 6, left: -12, bottom: 20 }}>
                                            <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                                            <XAxis dataKey="name" tick={{ fontSize: 10 }} angle={-20} textAnchor="end" height={45} />
                                            <YAxis tick={{ fontSize: 10 }} />
                                            <Tooltip
                                                formatter={(value: any, _n: any, item: any) =>
                                                    overview.canViewProfit
                                                        ? [fmtMoney(item?.payload?.rawProfit), 'سود ناخالص']
                                                        : [`${value} فروش`, 'تعداد']
                                                }
                                            />
                                            <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                                                {chartData.map((entry, idx) => (
                                                    <Cell
                                                        key={idx}
                                                        fill={entry.value < 0 ? '#e11d48' : '#0284c7'}
                                                    />
                                                ))}
                                            </Bar>
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Full Team Comparison Table */}
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                مقایسه کامل پرسنل ({fmtNum(filteredStaff.length)})
                            </h2>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                برای مشاهده ریز تماس‌ها، ملاقات‌ها و خط زمانی روی نام هر کارمند کلیک کنید
                            </span>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-right text-xs">
                                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                                    <tr>
                                        <th className="px-4 py-3 font-medium whitespace-nowrap">پرسنل</th>
                                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                                            <button type="button" onClick={() => toggleSort('calls')} className="hover:text-slate-900 dark:hover:text-white">
                                                تماس پاسخ {renderSortArrow('calls')}
                                            </button>
                                        </th>
                                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                                            <button type="button" onClick={() => toggleSort('talkMinutes')} className="hover:text-slate-900 dark:hover:text-white">
                                                دقیقه مکالمه {renderSortArrow('talkMinutes')}
                                            </button>
                                        </th>
                                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                                            <button type="button" onClick={() => toggleSort('meetings')} className="hover:text-slate-900 dark:hover:text-white">
                                                ملاقات {renderSortArrow('meetings')}
                                            </button>
                                        </th>
                                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                                            <button type="button" onClick={() => toggleSort('journals')} className="hover:text-slate-900 dark:hover:text-white">
                                                گزارش CRM {renderSortArrow('journals')}
                                            </button>
                                        </th>
                                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                                            <button type="button" onClick={() => toggleSort('activityHours')} className="hover:text-slate-900 dark:hover:text-white">
                                                بخش‌ها / ساعت {renderSortArrow('activityHours')}
                                            </button>
                                        </th>
                                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                                            <button type="button" onClick={() => toggleSort('leaves')} className="hover:text-slate-900 dark:hover:text-white">
                                                مرخصی / تردد {renderSortArrow('leaves')}
                                            </button>
                                        </th>
                                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                                            <button type="button" onClick={() => toggleSort('deals')} className="hover:text-slate-900 dark:hover:text-white">
                                                فروش و نوع {renderSortArrow('deals')}
                                            </button>
                                        </th>
                                        {overview.canViewProfit && (
                                            <th className="px-4 py-3 font-medium whitespace-nowrap">
                                                <button type="button" onClick={() => toggleSort('profit')} className="hover:text-slate-900 dark:hover:text-white">
                                                    سود ناخالص {renderSortArrow('profit')}
                                                </button>
                                            </th>
                                        )}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {filteredStaff.length === 0 ? (
                                        <tr>
                                            <td
                                                colSpan={overview.canViewProfit ? 9 : 8}
                                                className="px-4 py-10 text-center text-slate-500 dark:text-slate-400"
                                            >
                                                پرسنلی با این فیلتر یافت نشد.
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredStaff.map((s) => {
                                            const catSummary = Object.values(s.sales.byCategory)
                                                .map((c) => `${c.label} (${c.count.toLocaleString('fa-IR')})`)
                                                .join(' · ');
                                            const topSection = s.activity.sections[0]?.name || '—';
                                            return (
                                                <tr
                                                    key={s.username}
                                                    onClick={() => {
                                                        setSelectedUsername(s.username);
                                                        setDetailTab('timeline');
                                                    }}
                                                    className="cursor-pointer hover:bg-sky-50/50 dark:hover:bg-slate-800/60 transition-colors"
                                                >
                                                    <td className="px-4 py-3">
                                                        <div className="font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                                            {s.fullName}
                                                        </div>
                                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                                            {s.department} · {s.positionTitle}
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-3 tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-200">
                                                        {fmtNum(s.calls.answered)}
                                                        <span className="text-slate-400 text-[11px] mr-1">
                                                            / {fmtNum(s.calls.total)}
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-3 tabular-nums whitespace-nowrap font-medium text-slate-800 dark:text-slate-200">
                                                        {s.calls.talkMinutes.toLocaleString('fa-IR')} د
                                                    </td>
                                                    <td className="px-3 py-3 tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-200">
                                                        {fmtNum(s.meetings.total)}
                                                    </td>
                                                    <td className="px-3 py-3 tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-200">
                                                        {fmtNum(s.crm.journalsCount)}
                                                    </td>
                                                    <td className="px-3 py-3 max-w-[180px]">
                                                        <div className="tabular-nums text-slate-800 dark:text-slate-200">
                                                            {s.activity.totalHours.toLocaleString('fa-IR')} ساعت
                                                        </div>
                                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                                            {topSection}
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-3 whitespace-nowrap">
                                                        <div className="tabular-nums text-slate-800 dark:text-slate-200">
                                                            مرخصی: {fmtNum(s.requests.leaveCount)}
                                                        </div>
                                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                                            {s.attendance.hasTimesheet
                                                                ? `${fmtNum(s.attendance.workDaysCount)} روز کاری`
                                                                : 'بدون تردد'}
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-3 max-w-[200px]">
                                                        <div className="tabular-nums font-medium text-slate-900 dark:text-slate-100">
                                                            {s.sales.dealsCount.toLocaleString('fa-IR')} معامله
                                                        </div>
                                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                                            {catSummary || '—'}
                                                        </div>
                                                    </td>
                                                    {overview.canViewProfit && (
                                                        <td
                                                            className={`px-4 py-3 tabular-nums font-bold whitespace-nowrap ${
                                                                (s.sales.grossProfit ?? 0) > 0
                                                                    ? 'text-emerald-600 dark:text-emerald-400'
                                                                    : (s.sales.grossProfit ?? 0) < 0
                                                                      ? 'text-rose-600 dark:text-rose-400'
                                                                      : 'text-slate-400'
                                                            }`}
                                                        >
                                                            {fmtMoney(s.sales.grossProfit)}
                                                        </td>
                                                    )}
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default StaffAnalyticsPage;

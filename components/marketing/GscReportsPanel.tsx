import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Globe,
    Upload,
    FileSpreadsheet,
    Trash2,
    MousePointerClick,
    Eye,
    Percent,
    Award,
    TrendingUp,
    TrendingDown,
    Search,
    FileText,
    Calendar,
    Smartphone,
    MapPin,
    SlidersHorizontal,
    Check,
    X,
    Info,
    AlertTriangle,
    Filter,
} from 'lucide-react';
import {
    ResponsiveContainer,
    AreaChart,
    Area,
    XAxis,
    YAxis,
    Tooltip as RechartsTooltip,
    CartesianGrid,
    PieChart,
    Pie,
    Cell,
} from 'recharts';
import type { GscReportUpload, MyProfile } from '../../types';
import {
    GSC_REPORTS_UPDATED_EVENT,
    addGscReport,
    clearAllGscReports,
    deleteGscReport,
    detectGscSpikeDates,
    exportGscReportToExcel,
    getGscReports,
    parseGscFiles,
    translateGscDevice,
} from '../../utils/gscReportsStore';
import { GscMetricsTable } from './GscMetricsTable';

interface GscReportsPanelProps {
    loggedInUser: MyProfile | null;
}

type GscSubTab = 'queries' | 'pages' | 'dates' | 'devicesCountries' | 'filters';

const DEVICE_COLORS = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b'];

export const GscReportsPanel: React.FC<GscReportsPanelProps> = ({ loggedInUser }) => {
    const [reports, setReports] = useState<GscReportUpload[]>(() => getGscReports());
    const [selectedReportId, setSelectedReportId] = useState<string>(() => getGscReports()[0]?.id || '');
    const [subTab, setSubTab] = useState<GscSubTab>('queries');
    const [chartGranularity, setChartGranularity] = useState<'daily' | 'monthly'>('monthly');
    const [excludeSpikes, setExcludeSpikes] = useState(false);
    const [spikeSensitivity, setSpikeSensitivity] = useState<5 | 10>(5);
    const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<
        { mode: 'single'; report: GscReportUpload } | { mode: 'all' } | null
    >(null);
    const [isDragging, setIsDragging] = useState(false);
    const [isParsing, setIsParsing] = useState(false);
    const [toast, setToast] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

    // Upload preview modal state
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [pendingUpload, setPendingUpload] = useState<Omit<GscReportUpload, 'id' | 'uploadedAt'> | null>(null);
    const [uploadTitle, setUploadTitle] = useState('');
    const [uploadSiteUrl, setUploadSiteUrl] = useState('');
    const [uploadDateRange, setUploadDateRange] = useState('');
    const [uploadNotes, setUploadNotes] = useState('');

    const showToast = useCallback((text: string, type: 'success' | 'error' = 'success') => {
        setToast({ text, type });
        setTimeout(() => setToast(null), 3500);
    }, []);

    const reload = useCallback(() => {
        const list = getGscReports();
        setReports(list);
        setSelectedReportId((prev) => {
            if (prev && list.some((r) => r.id === prev)) return prev;
            return list[0]?.id || '';
        });
    }, []);

    useEffect(() => {
        window.addEventListener(GSC_REPORTS_UPDATED_EVENT, reload);
        return () => window.removeEventListener(GSC_REPORTS_UPDATED_EVENT, reload);
    }, [reload]);

    const activeReport = useMemo(
        () => reports.find((r) => r.id === selectedReportId) || reports[0] || null,
        [reports, selectedReportId]
    );

    const previousReport = useMemo(() => {
        if (!activeReport || reports.length < 2) return null;
        const idx = reports.findIndex((r) => r.id === activeReport.id);
        return idx >= 0 && idx + 1 < reports.length ? reports[idx + 1] : null;
    }, [reports, activeReport]);

    const processSelectedFiles = async (files: File[]) => {
        if (!files || files.length === 0) return;
        setIsParsing(true);
        try {
            const parsed = await parseGscFiles(files);
            const totalRowsCount =
                parsed.queries.length +
                parsed.pages.length +
                parsed.dates.length +
                parsed.devices.length +
                parsed.countries.length +
                parsed.searchAppearances.length;

            if (totalRowsCount === 0) {
                showToast('هیچ داده معتبری از Google Search Console در فایل‌های انتخاب‌شده یافت نشد.', 'error');
                return;
            }

            setPendingUpload(parsed);
            setUploadTitle(parsed.title);
            setUploadSiteUrl(parsed.siteUrl || '');
            setUploadDateRange(parsed.dateRangeLabel || '');
            setUploadNotes('');
        } catch (err: any) {
            console.error(err);
            showToast(err?.message || 'خطا در خواندن فایل خروجی Search Console.', 'error');
        } finally {
            setIsParsing(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files ? Array.from(e.target.files) : [];
        if (files.length > 0) processSelectedFiles(files);
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsDragging(false);
        const files = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
        if (files.length > 0) processSelectedFiles(files);
    };

    const handleConfirmUpload = (e: React.FormEvent) => {
        e.preventDefault();
        if (!pendingUpload) return;

        const saved = addGscReport({
            ...pendingUpload,
            title: uploadTitle.trim() || pendingUpload.title,
            siteUrl: uploadSiteUrl.trim() || pendingUpload.siteUrl,
            dateRangeLabel: uploadDateRange.trim() || pendingUpload.dateRangeLabel,
            notes: uploadNotes.trim(),
            uploadedAt: new Date().toISOString(),
            uploadedBy: loggedInUser?.full_name || loggedInUser?.username || 'کاربر',
        });

        setPendingUpload(null);
        setSelectedReportId(saved.id);
        reload();
        showToast('گزارش اکسل Google Search Console با موفقیت در اتولید ثبت و تحلیل شد.');
    };

    const confirmDeleteAction = () => {
        if (!deleteConfirmTarget) return;
        if (deleteConfirmTarget.mode === 'single') {
            deleteGscReport(deleteConfirmTarget.report.id);
            reload();
            showToast(`گزارش «${deleteConfirmTarget.report.title}» حذف شد.`);
        } else {
            clearAllGscReports();
            reload();
            showToast('تمامی گزارش‌های Google Search Console پاک شدند.');
        }
        setDeleteConfirmTarget(null);
    };

    const computeDeltaPct = (curr: number, prev: number | undefined): number | null => {
        if (prev === undefined || prev === 0) return null;
        return Math.round(((curr - prev) / prev) * 1000) / 10;
    };

    const clicksDelta = computeDeltaPct(activeReport?.totals.clicks ?? 0, previousReport?.totals.clicks);
    const impressionsDelta = computeDeltaPct(activeReport?.totals.impressions ?? 0, previousReport?.totals.impressions);

    const deviceChartData = useMemo(() => {
        if (!activeReport) return [];
        return activeReport.devices.map((d) => ({
            name: translateGscDevice(d.label),
            clicks: d.clicks,
            impressions: d.impressions,
        }));
    }, [activeReport]);

    const spikeDetection = useMemo(
        () => detectGscSpikeDates(activeReport?.dates ?? [], spikeSensitivity),
        [activeReport, spikeSensitivity]
    );

    const filteredChartDates = useMemo(() => {
        if (!activeReport) return [];
        if (!excludeSpikes || spikeDetection.spikeDates.size === 0) {
            return activeReport.dates;
        }
        return activeReport.dates.filter((d) => !spikeDetection.spikeDates.has(d.date));
    }, [activeReport, excludeSpikes, spikeDetection]);

    const trendChartData = useMemo(() => {
        if (!activeReport) return [];
        const dates = filteredChartDates;
        if (chartGranularity === 'daily' || dates.length <= 45) {
            return dates;
        }
        const byMonth = new Map<string, { date: string; clicks: number; impressions: number }>();
        dates.forEach((d) => {
            const monthKey = /^\d{4}-\d{2}/.test(d.date) ? d.date.slice(0, 7) : d.date;
            const prev = byMonth.get(monthKey) || { date: monthKey, clicks: 0, impressions: 0 };
            prev.clicks += d.clicks;
            prev.impressions += d.impressions;
            byMonth.set(monthKey, prev);
        });
        return Array.from(byMonth.values()).sort((a, b) => a.date.localeCompare(b.date));
    }, [activeReport, filteredChartDates, chartGranularity]);

    const seoAnomalies = useMemo(() => {
        if (!activeReport) return [];
        const warnings: string[] = [];

        if (activeReport.dates.length >= 10) {
            const sortedImp = [...activeReport.dates].map((d) => d.impressions).sort((a, b) => a - b);
            const medianImp = sortedImp[Math.floor(sortedImp.length / 2)] || 0;
            const maxDay = activeReport.dates.reduce((best, cur) => (cur.impressions > best.impressions ? cur : best), activeReport.dates[0]);
            if (medianImp > 0 && maxDay.impressions > medianImp * 10) {
                warnings.push(
                    `جهش غیرعادی ترافیک در تاریخ ${maxDay.date} با ${maxDay.impressions.toLocaleString('fa-IR')} نمایش و ${maxDay.clicks.toLocaleString('fa-IR')} کلیک (بیش از ۱۰ برابر میانه روزانه).`
                );
            }
        }

        if (activeReport.countries.length > 0 && activeReport.totals.impressions > 0) {
            const foreignTop = activeReport.countries
                .filter((c) => c.label.toLowerCase() !== 'iran' && c.label.toLowerCase() !== 'ایران')
                .sort((a, b) => b.impressions - a.impressions)[0];
            if (foreignTop && foreignTop.impressions / activeReport.totals.impressions >= 0.15) {
                const share = Math.round((foreignTop.impressions / activeReport.totals.impressions) * 100);
                warnings.push(
                    `${share.toLocaleString('fa-IR')}٪ از کل نمایش‌های سایت از کشور «${foreignTop.label}» (${foreignTop.clicks.toLocaleString('fa-IR')} کلیک) ثبت شده است؛ پیشنهاد می‌شود کلمات کلیدی و امنیت ایندکس صفحات را بررسی کنید.`
                );
            }
        }

        return warnings;
    }, [activeReport]);

    const renderDeltaBadge = (delta: number | null) => {
        if (delta === null) return null;
        const isUp = delta >= 0;
        return (
            <span
                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold ${
                    isUp
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                }`}
            >
                {isUp ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                <span>
                    {isUp ? '+' : ''}
                    {delta.toLocaleString('fa-IR')}٪
                </span>
            </span>
        );
    };

    return (
        <div className="space-y-6">
            {toast && (
                <div
                    className={`fixed top-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl shadow-xl flex items-center gap-2 text-xs font-bold border ${
                        toast.type === 'error'
                            ? 'bg-rose-900 text-white border-rose-700'
                            : 'bg-slate-900 text-white border-slate-700'
                    }`}
                >
                    <Check className="w-4 h-4 text-emerald-400" />
                    <span>{toast.text}</span>
                </div>
            )}

            {/* Header & Upload Action */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h2 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
                        <Globe className="w-5 h-5 text-emerald-500" />
                        <span>گزارش آمار بازدید Google Search Console</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                            فاز اول: درون‌ریزی فایل ZIP / Excel / CSV
                        </span>
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        فایل <span className="font-mono font-bold">ZIP</span> خروجی Google Search Console (شامل Chart.csv، Queries.csv، Pages.csv و...) یا فایل‌های <span className="font-mono font-bold">CSV / Excel</span> را آپلود کنید تا تمام آمار به‌صورت یکپارچه تحلیل شود.
                    </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept=".zip,.xlsx,.xls,.csv"
                        multiple
                        onChange={handleFileInput}
                        className="hidden"
                    />
                    <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isParsing}
                        className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition flex items-center gap-2 shadow-md shadow-indigo-500/20 disabled:opacity-50"
                    >
                        <Upload className="w-4 h-4" />
                        <span>{isParsing ? 'در حال پردازش فایل...' : 'آپلود خروجی Search Console (.zip / .xlsx / .csv)'}</span>
                    </button>

                    {activeReport && (
                        <>
                            <button
                                type="button"
                                onClick={() => exportGscReportToExcel(activeReport)}
                                className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold hover:bg-emerald-100 transition flex items-center gap-1.5"
                            >
                                <FileSpreadsheet className="w-4 h-4" />
                                <span>خروجی اکسل تحلیلی</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setDeleteConfirmTarget({ mode: 'single', report: activeReport })}
                                className="px-3 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 transition text-xs font-bold flex items-center gap-1.5"
                            >
                                <Trash2 className="w-4 h-4" />
                                <span>حذف گزارش</span>
                            </button>
                            {reports.length > 1 && (
                                <button
                                    type="button"
                                    onClick={() => setDeleteConfirmTarget({ mode: 'all' })}
                                    className="px-3 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white transition text-xs font-bold flex items-center gap-1.5 shadow-sm"
                                >
                                    <Trash2 className="w-4 h-4" />
                                    <span>پاک کردن همه ({reports.length.toLocaleString('fa-IR')})</span>
                                </button>
                            )}
                        </>
                    )}
                </div>
            </div>

            {/* Drag & Drop Upload Box (Full if empty, compact bar if reports exist) */}
            <div
                onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`cursor-pointer rounded-3xl border-2 border-dashed transition-all ${
                    isDragging
                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                        : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/60 hover:border-indigo-400'
                } ${activeReport ? 'px-5 py-3 flex flex-wrap items-center justify-between gap-3' : 'p-10 text-center space-y-3'}`}
            >
                {activeReport ? (
                    <>
                        <div className="flex items-center gap-2.5 text-xs">
                            <FileSpreadsheet className="w-4 h-4 text-indigo-500 shrink-0" />
                            <span className="font-bold text-slate-700 dark:text-slate-200">
                                برای افزودن دوره جدید، فایل ZIP خروجی Search Console یا فایل‌های CSV / Excel را اینجا بکشید و رها کنید یا کلیک کنید.
                            </span>
                        </div>
                        {reports.length > 0 && (
                            <div
                                className="flex items-center gap-2"
                                onClick={(e) => e.stopPropagation()}
                            >
                                <span className="text-[11px] font-bold text-slate-500">گزارش فعال:</span>
                                <select
                                    value={activeReport.id}
                                    onChange={(e) => setSelectedReportId(e.target.value)}
                                    className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none dark:text-white"
                                >
                                    {reports.map((r) => (
                                        <option key={r.id} value={r.id}>
                                            {r.title} {r.dateRangeLabel ? `(${r.dateRangeLabel})` : ''}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}
                    </>
                ) : (
                    <>
                        <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                            <FileSpreadsheet className="w-7 h-7" />
                        </div>
                        <h3 className="text-sm font-black text-slate-800 dark:text-white">
                            هنوز گزارش Google Search Console آپلود نشده است
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl mx-auto leading-relaxed">
                            در پنل Google Search Console وارد بخش Performance شوید و خروجی <span className="font-mono font-bold">Export → Download CSV (.zip)</span> یا <span className="font-mono font-bold">Excel (.xlsx)</span> را دریافت کرده و فایل <span className="font-mono font-bold">.zip</span> (یا فایل‌های <span className="font-mono font-bold">Chart.csv, Queries.csv, Pages.csv...</span> به‌صورت یکجا) را اینجا رها کنید.
                        </p>
                    </>
                )}
            </div>

            {/* Active Report Dashboard */}
            {activeReport && (
                <>
                    {/* Metadata strip */}
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/70 text-xs">
                        <div className="flex items-center gap-3 flex-wrap">
                            <span className="font-black text-indigo-700 dark:text-indigo-300">{activeReport.title}</span>
                            {activeReport.siteUrl && (
                                <span className="font-mono text-[11px] px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-slate-600 dark:text-slate-300" dir="ltr">
                                    {activeReport.siteUrl}
                                </span>
                            )}
                            {activeReport.dateRangeLabel && (
                                <span className="inline-flex items-center gap-1 font-bold text-slate-600 dark:text-slate-300">
                                    <Calendar className="w-3.5 h-3.5 text-indigo-500" />
                                    {activeReport.dateRangeLabel}
                                </span>
                            )}
                        </div>
                        <span className="text-[11px] text-slate-500 font-mono">
                            فایل: {activeReport.fileName} • ثبت توسط {activeReport.uploadedBy || 'کاربر'}
                        </span>
                    </div>

                    {/* 4 Core GSC KPI Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-3">
                            <div className="p-3 bg-indigo-50 dark:bg-indigo-950/60 rounded-xl text-indigo-600 dark:text-indigo-400">
                                <MousePointerClick className="w-6 h-6" />
                            </div>
                            <div className="flex-1">
                                <span className="text-[11px] font-bold text-slate-400 block">مجموع کلیک‌ها (Total Clicks)</span>
                                <div className="flex items-center gap-2 mt-0.5">
                                    <span className="text-xl font-black text-indigo-600 dark:text-indigo-400 font-mono">
                                        {activeReport.totals.clicks.toLocaleString('fa-IR')}
                                    </span>
                                    {renderDeltaBadge(clicksDelta)}
                                </div>
                            </div>
                        </div>

                        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-3">
                            <div className="p-3 bg-sky-50 dark:bg-sky-950/60 rounded-xl text-sky-600 dark:text-sky-400">
                                <Eye className="w-6 h-6" />
                            </div>
                            <div className="flex-1">
                                <span className="text-[11px] font-bold text-slate-400 block">نمایش در جستجو (Impressions)</span>
                                <div className="flex items-center gap-2 mt-0.5">
                                    <span className="text-xl font-black text-sky-600 dark:text-sky-400 font-mono">
                                        {activeReport.totals.impressions.toLocaleString('fa-IR')}
                                    </span>
                                    {renderDeltaBadge(impressionsDelta)}
                                </div>
                            </div>
                        </div>

                        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-3">
                            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 rounded-xl text-emerald-600 dark:text-emerald-400">
                                <Percent className="w-6 h-6" />
                            </div>
                            <div>
                                <span className="text-[11px] font-bold text-slate-400 block">میانگین نرخ کلیک (Avg CTR)</span>
                                <span className="text-xl font-black text-emerald-600 dark:text-emerald-400 font-mono mt-0.5 block">
                                    {activeReport.totals.avgCtr.toLocaleString('fa-IR')}٪
                                </span>
                            </div>
                        </div>

                        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-3">
                            <div className="p-3 bg-amber-50 dark:bg-amber-950/60 rounded-xl text-amber-600 dark:text-amber-400">
                                <Award className="w-6 h-6" />
                            </div>
                            <div>
                                <span className="text-[11px] font-bold text-slate-400 block">میانگین جایگاه (Avg Position)</span>
                                <span className="text-xl font-black text-amber-600 dark:text-amber-400 font-mono mt-0.5 block">
                                    {activeReport.totals.avgPosition.toLocaleString('fa-IR')}
                                </span>
                            </div>
                        </div>
                    </div>

                    {seoAnomalies.length > 0 && (
                        <div className="p-4 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1.5 flex-1 min-w-[240px]">
                                <div className="flex items-center gap-2 text-xs font-black text-amber-800 dark:text-amber-300">
                                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                                    <span>تحلیل سلامت ترافیک و ناهنجاری‌های سئو (بر اساس داده‌های فایل)</span>
                                </div>
                                <ul className="list-disc list-inside space-y-1 text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed">
                                    {seoAnomalies.map((w, idx) => (
                                        <li key={idx}>{w}</li>
                                    ))}
                                </ul>
                            </div>
                            {spikeDetection.spikeDates.size > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setExcludeSpikes((v) => !v)}
                                    className={`px-3 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shrink-0 border ${
                                        excludeSpikes
                                            ? 'bg-emerald-600 text-white border-emerald-600'
                                            : 'bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-700 hover:bg-amber-100'
                                    }`}
                                >
                                    <Filter className="w-3.5 h-3.5" />
                                    <span>
                                        {excludeSpikes
                                            ? `حذف جهش‌ها فعال (${spikeDetection.spikeDates.size.toLocaleString('fa-IR')} روز)`
                                            : `حذف ${spikeDetection.spikeDates.size.toLocaleString('fa-IR')} روز جهش از نمودار`}
                                    </span>
                                </button>
                            )}
                        </div>
                    )}

                    {/* Charts Row */}
                    {(trendChartData.length > 0 || deviceChartData.length > 0) && (
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                            {trendChartData.length > 0 && (
                                <div
                                    className={`bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm ${
                                        deviceChartData.length > 0 ? 'lg:col-span-8' : 'lg:col-span-12'
                                    }`}
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                        <div>
                                            <h3 className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-2">
                                                <Calendar className="w-4 h-4 text-indigo-500" />
                                                <span>روند کلیک‌ها و نمایش در گوگل</span>
                                            </h3>
                                            {excludeSpikes && spikeDetection.spikeDates.size > 0 && (
                                                <p className="text-[10px] font-bold text-amber-600 dark:text-amber-400 mt-1">
                                                    {spikeDetection.spikeDates.size.toLocaleString('fa-IR')} روز دارای جهش غیرعادی ({Array.from(spikeDetection.spikeDates).slice(0, 4).join('، ')}{spikeDetection.spikeDates.size > 4 ? ' و...' : ''}) از نمودار حذف شد.
                                                </p>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-2 flex-wrap">
                                            {spikeDetection.spikeDates.size > 0 && (
                                                <div className="flex items-center gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => setExcludeSpikes((v) => !v)}
                                                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition flex items-center gap-1 ${
                                                            excludeSpikes
                                                                ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                                                                : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-400'
                                                        }`}
                                                        title="حذف خودکار روزهایی که کلیک یا نمایش آنها چند برابر میانه معمول است تا نمودار خوانا بماند"
                                                    >
                                                        <Filter className="w-3 h-3" />
                                                        <span>
                                                            {excludeSpikes
                                                                ? `جهش‌ها حذف شد (${spikeDetection.spikeDates.size.toLocaleString('fa-IR')})`
                                                                : `حذف جهش‌های غیرعادی (${spikeDetection.spikeDates.size.toLocaleString('fa-IR')})`}
                                                        </span>
                                                    </button>
                                                    {excludeSpikes && (
                                                        <select
                                                            value={spikeSensitivity}
                                                            onChange={(e) => setSpikeSensitivity(Number(e.target.value) as 5 | 10)}
                                                            aria-label="حساسیت تشخیص جهش"
                                                            className="px-2 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[10px] font-bold text-amber-800 dark:text-amber-300 outline-none"
                                                        >
                                                            <option value={5}>بیش از ۵× میانه</option>
                                                            <option value={10}>فقط شدید (&gt;۱۰× میانه)</option>
                                                        </select>
                                                    )}
                                                </div>
                                            )}

                                            {activeReport.dates.length > 45 && (
                                                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl text-[11px] font-bold">
                                                    <button
                                                        type="button"
                                                        onClick={() => setChartGranularity('monthly')}
                                                        className={`px-2.5 py-1 rounded-lg transition ${
                                                            chartGranularity === 'monthly'
                                                                ? 'bg-white dark:bg-slate-900 text-indigo-600 shadow-xs'
                                                                : 'text-slate-500'
                                                        }`}
                                                    >
                                                        ماهانه
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setChartGranularity('daily')}
                                                        className={`px-2.5 py-1 rounded-lg transition ${
                                                            chartGranularity === 'daily'
                                                                ? 'bg-white dark:bg-slate-900 text-indigo-600 shadow-xs'
                                                                : 'text-slate-500'
                                                        }`}
                                                    >
                                                        روزانه ({filteredChartDates.length.toLocaleString('fa-IR')})
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                    <div className="h-64 w-full" dir="ltr">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <AreaChart data={trendChartData}>
                                                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                                                <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                                                <YAxis yAxisId="left" tick={{ fontSize: 10 }} />
                                                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10 }} />
                                                <RechartsTooltip />
                                                <Area
                                                    yAxisId="left"
                                                    type="monotone"
                                                    dataKey="clicks"
                                                    name="کلیک"
                                                    stroke="#4f46e5"
                                                    fill="#6366f1"
                                                    fillOpacity={0.2}
                                                    strokeWidth={2}
                                                />
                                                <Area
                                                    yAxisId="right"
                                                    type="monotone"
                                                    dataKey="impressions"
                                                    name="نمایش"
                                                    stroke="#0ea5e9"
                                                    fill="#38bdf8"
                                                    fillOpacity={0.12}
                                                    strokeWidth={2}
                                                />
                                            </AreaChart>
                                        </ResponsiveContainer>
                                    </div>
                                </div>
                            )}

                            {deviceChartData.length > 0 && (
                                <div
                                    className={`bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm ${
                                        activeReport.dates.length > 0 ? 'lg:col-span-4' : 'lg:col-span-12'
                                    }`}
                                >
                                    <h3 className="text-xs font-black text-slate-800 dark:text-white mb-3 flex items-center gap-2">
                                        <Smartphone className="w-4 h-4 text-sky-500" />
                                        <span>سهم دستگاه‌ها (بر اساس کلیک)</span>
                                    </h3>
                                    <div className="h-44 w-full" dir="ltr">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <PieChart>
                                                <Pie
                                                    data={deviceChartData}
                                                    dataKey="clicks"
                                                    nameKey="name"
                                                    cx="50%"
                                                    cy="50%"
                                                    innerRadius={38}
                                                    outerRadius={66}
                                                    paddingAngle={3}
                                                >
                                                    {deviceChartData.map((_, i) => (
                                                        <Cell key={i} fill={DEVICE_COLORS[i % DEVICE_COLORS.length]} />
                                                    ))}
                                                </Pie>
                                                <RechartsTooltip />
                                            </PieChart>
                                        </ResponsiveContainer>
                                    </div>
                                    <div className="space-y-1.5 mt-2">
                                        {deviceChartData.map((d, i) => (
                                            <div key={d.name} className="flex items-center justify-between text-xs">
                                                <div className="flex items-center gap-2">
                                                    <span
                                                        className="w-2.5 h-2.5 rounded-full"
                                                        style={{ backgroundColor: DEVICE_COLORS[i % DEVICE_COLORS.length] }}
                                                    />
                                                    <span className="font-bold text-slate-700 dark:text-slate-200">{d.name}</span>
                                                </div>
                                                <span className="font-mono font-bold text-slate-600 dark:text-slate-400">
                                                    {d.clicks.toLocaleString('fa-IR')} کلیک
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Sub-Tabs for GSC Sheets */}
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                        {[
                            { id: 'queries' as const, label: 'کلمات کلیدی (Queries)', count: activeReport.queries.length, icon: Search },
                            { id: 'pages' as const, label: 'صفحات برتر (Pages)', count: activeReport.pages.length, icon: FileText },
                            { id: 'dates' as const, label: 'آمار روزانه (Dates)', count: activeReport.dates.length, icon: Calendar },
                            {
                                id: 'devicesCountries' as const,
                                label: 'دستگاه‌ها و کشورها',
                                count: activeReport.devices.length + activeReport.countries.length,
                                icon: MapPin,
                            },
                            {
                                id: 'filters' as const,
                                label: 'ظاهر جستجو و فیلترها',
                                count: activeReport.searchAppearances.length + activeReport.filters.length,
                                icon: SlidersHorizontal,
                            },
                        ].map((tab) => {
                            const Icon = tab.icon;
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setSubTab(tab.id)}
                                    className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition flex items-center gap-2 border ${
                                        subTab === tab.id
                                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-md shadow-indigo-500/20'
                                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50'
                                    }`}
                                >
                                    <Icon className="w-3.5 h-3.5" />
                                    <span>{tab.label}</span>
                                    <span
                                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
                                            subTab === tab.id
                                                ? 'bg-white/20 text-white'
                                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                        }`}
                                    >
                                        {tab.count.toLocaleString('fa-IR')}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    {subTab === 'queries' && (
                        <GscMetricsTable
                            rows={activeReport.queries}
                            kind="queries"
                            labelHeader="عبارت جستجو (Query)"
                            totalClicksBase={activeReport.totals.clicks}
                        />
                    )}

                    {subTab === 'pages' && (
                        <GscMetricsTable
                            rows={activeReport.pages}
                            kind="pages"
                            labelHeader="آدرس صفحه (Page URL)"
                            totalClicksBase={activeReport.totals.clicks}
                        />
                    )}

                    {subTab === 'dates' && (
                        <GscMetricsTable
                            rows={activeReport.dates.map((d) => ({
                                label: d.date,
                                clicks: d.clicks,
                                impressions: d.impressions,
                                ctr: d.ctr,
                                position: d.position,
                            }))}
                            kind="dates"
                            labelHeader="تاریخ (Date)"
                            totalClicksBase={activeReport.totals.clicks}
                        />
                    )}

                    {subTab === 'devicesCountries' && (
                        <div className="space-y-5">
                            <GscMetricsTable
                                rows={activeReport.devices}
                                kind="devices"
                                labelHeader="دستگاه (Device)"
                                totalClicksBase={activeReport.totals.clicks}
                            />
                            <GscMetricsTable
                                rows={activeReport.countries}
                                kind="countries"
                                labelHeader="کشور (Country)"
                                totalClicksBase={activeReport.totals.clicks}
                            />
                        </div>
                    )}

                    {subTab === 'filters' && (
                        <div className="space-y-5">
                            {activeReport.searchAppearances.length > 0 && (
                                <GscMetricsTable
                                    rows={activeReport.searchAppearances}
                                    kind="searchAppearances"
                                    labelHeader="ظاهر جستجو (Search Appearance)"
                                    totalClicksBase={activeReport.totals.clicks}
                                />
                            )}
                            <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
                                <h4 className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-2">
                                    <Info className="w-4 h-4 text-indigo-500" />
                                    <span>فیلترها و مشخصات خروجی اکسل</span>
                                </h4>
                                {activeReport.filters.length > 0 ? (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                                        {activeReport.filters.map((f, i) => (
                                            <div
                                                key={i}
                                                className="p-3 rounded-xl bg-slate-50 dark:bg-slate-850 border border-slate-200/70 dark:border-slate-800"
                                            >
                                                <span className="text-[10px] text-slate-400 block font-bold">{f.filter}</span>
                                                <span className="font-bold text-slate-800 dark:text-white mt-0.5 block">
                                                    {f.value || '-'}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="text-xs text-slate-400">برگه Filters در فایل اکسل آپلودشده موجود نبود.</p>
                                )}
                                {activeReport.notes && (
                                    <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                                        <span className="font-bold">یادداشت: </span>
                                        {activeReport.notes}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </>
            )}

            {/* Upload Preview & Confirm Modal */}
            {pendingUpload && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-900 w-full max-w-xl rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
                        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                                    <FileSpreadsheet className="w-4.5 h-4.5 text-emerald-500" />
                                    <span>تایید و ثبت فایل اکسل Google Search Console</span>
                                </h3>
                                <p className="text-[11px] text-slate-400 mt-0.5 font-mono">{pendingUpload.fileName}</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setPendingUpload(null)}
                                className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <form onSubmit={handleConfirmUpload} className="p-6 space-y-4 overflow-y-auto text-xs">
                            {/* Summary stats detected */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                <div className="p-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800">
                                    <span className="text-[10px] text-slate-500 block">کلیک</span>
                                    <span className="font-mono font-black text-sm text-indigo-700 dark:text-indigo-300">
                                        {pendingUpload.totals.clicks.toLocaleString('fa-IR')}
                                    </span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800">
                                    <span className="text-[10px] text-slate-500 block">نمایش</span>
                                    <span className="font-mono font-black text-sm text-sky-700 dark:text-sky-300">
                                        {pendingUpload.totals.impressions.toLocaleString('fa-IR')}
                                    </span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800">
                                    <span className="text-[10px] text-slate-500 block">CTR</span>
                                    <span className="font-mono font-black text-sm text-emerald-700 dark:text-emerald-300">
                                        {pendingUpload.totals.avgCtr.toLocaleString('fa-IR')}٪
                                    </span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800">
                                    <span className="text-[10px] text-slate-500 block">جایگاه</span>
                                    <span className="font-mono font-black text-sm text-amber-700 dark:text-amber-300">
                                        {pendingUpload.totals.avgPosition.toLocaleString('fa-IR')}
                                    </span>
                                </div>
                            </div>

                            <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                                <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                                    کلمات کلیدی: {pendingUpload.queries.length.toLocaleString('fa-IR')}
                                </span>
                                <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                                    صفحات: {pendingUpload.pages.length.toLocaleString('fa-IR')}
                                </span>
                                <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                                    روزها: {pendingUpload.dates.length.toLocaleString('fa-IR')}
                                </span>
                                <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                                    دستگاه‌ها: {pendingUpload.devices.length.toLocaleString('fa-IR')}
                                </span>
                                <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                                    کشورها: {pendingUpload.countries.length.toLocaleString('fa-IR')}
                                </span>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                                    عنوان گزارش در اتولید <span className="text-rose-500">*</span>
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={uploadTitle}
                                    onChange={(e) => setUploadTitle(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold outline-none dark:text-white"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">دامنه وب‌سایت</label>
                                    <input
                                        type="text"
                                        dir="ltr"
                                        value={uploadSiteUrl}
                                        onChange={(e) => setUploadSiteUrl(e.target.value)}
                                        placeholder="https://hoseinikhodro.com"
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-left outline-none dark:text-white"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">بازه زمانی گزارش</label>
                                    <input
                                        type="text"
                                        value={uploadDateRange}
                                        onChange={(e) => setUploadDateRange(e.target.value)}
                                        placeholder="مثال: ۳ ماه گذشته / آذر ۱۴۰۵"
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold outline-none dark:text-white"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">یادداشت (اختیاری)</label>
                                <textarea
                                    rows={2}
                                    value={uploadNotes}
                                    onChange={(e) => setUploadNotes(e.target.value)}
                                    placeholder="توضیحات تکمیلی درباره این دوره..."
                                    className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none resize-none dark:text-white"
                                />
                            </div>

                            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setPendingUpload(null)}
                                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
                                >
                                    انصراف
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2 rounded-xl bg-indigo-600 text-white font-bold hover:bg-indigo-700 transition shadow-md shadow-indigo-500/20"
                                >
                                    تایید و ذخیره گزارش
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* In-App Delete Confirmation Modal */}
            {deleteConfirmTarget && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
                        <div className="flex items-center gap-3">
                            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600">
                                <Trash2 className="w-5 h-5" />
                            </div>
                            <div>
                                <h3 className="text-sm font-black text-slate-800 dark:text-white">
                                    {deleteConfirmTarget.mode === 'single'
                                        ? 'حذف گزارش Search Console'
                                        : 'پاک کردن همه گزارش‌های Search Console'}
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    {deleteConfirmTarget.mode === 'single'
                                        ? `آیا از حذف گزارش «${deleteConfirmTarget.report.title}» اطمینان دارید؟`
                                        : `آیا مطمئن هستید که می‌خواهید هر ${reports.length.toLocaleString('fa-IR')} گزارش ذخیره‌شده را برای همیشه پاک کنید؟`}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                            <button
                                type="button"
                                onClick={() => setDeleteConfirmTarget(null)}
                                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
                            >
                                انصراف
                            </button>
                            <button
                                type="button"
                                onClick={confirmDeleteAction}
                                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold transition shadow-md shadow-rose-500/20"
                            >
                                {deleteConfirmTarget.mode === 'single' ? 'تایید و حذف گزارش' : 'پاک کردن همه'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

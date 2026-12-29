import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { MyProfile } from '../types';
import type { DocumentPaperSize } from '../types/bankLetter';
import type { LeasingCase, LeasingFormId } from '../types/leasing';
import {
    LEASING_CASES_UPDATED_EVENT,
    LEASING_FORM_CATEGORIES,
    LEASING_FORMS_LIST,
    type LeasingFormCategory,
    createDefaultLeasingCase,
    deleteLeasingCaseAsync,
    formatLeasingFormText,
    getPersonFullName,
    getSavedLeasingCases,
    refreshLeasingCasesFromMysql,
    saveOrUpdateLeasingCaseAsync
} from '../services/leasingService';
import { buildLeasingHtmlDocument } from '../services/leasingHtmlPrintBuilder';
import type { DocumentPrintDesignSettings } from '../types/printDesign';
import { loadPrintDesign, savePrintDesign } from '../services/printDesignService';
import { printHtmlString } from '../services/documentPrintService';
import { toPersianDigits, formatCurrencyWithCommas } from '../services/bankLetterValidation';
import { LeasingCaseEditor } from '../components/leasing/LeasingCaseEditor';
import { LeasingPrintPreviewModal } from '../components/leasing/LeasingPrintPreviewModal';
import { PrintDesignPanel } from '../components/common/PrintDesignPanel';
import {
    AuditHistoryModal,
    AuditWorkspaceStrip,
    type AuditScopeFilter,
    canUserDeleteRecord,
    collectUniqueAuditUsers,
    didUserCreateRecord,
    didUserEditRecord,
    formatAuditDateTimeFa,
    getCreatedTimestamp,
    getCreatorLabel,
    getEditorLabel,
    getUpdatedTimestamp,
    isUserInvolvedInRecord,
    normalizeAuditUsername
} from '../components/common/AuditHistoryBadgeModal';
import Toast from '../components/Toast';
import {
    FileSpreadsheet,
    Printer,
    Eye,
    Save,
    RotateCcw,
    Archive,
    Layers,
    Copy,
    Check,
    Trash2,
    FolderOpen,
    Search,
    SlidersHorizontal,
    History,
    RefreshCw,
    LayoutGrid,
    Table2,
    UserPlus,
    Edit3,
    Loader2,
    ArrowUpDown,
    Filter
} from 'lucide-react';

interface LeasingPageProps {
    isAdmin?: boolean;
    loggedInUser?: MyProfile | null;
}

type LeasingSortKey =
    | 'updated_desc'
    | 'updated_asc'
    | 'created_desc'
    | 'created_asc'
    | 'buyer_asc'
    | 'amount_desc';

type LeasingStatusFilter = 'all' | 'ACTIVE' | 'COMPLETED' | 'DRAFT' | 'ARCHIVED';

const LEASING_STATUS_META: Record<
    NonNullable<LeasingCase['status']>,
    { label: string; className: string }
> = {
    DRAFT: {
        label: 'پیش‌نویس',
        className: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700'
    },
    ACTIVE: {
        label: 'در جریان',
        className: 'bg-sky-50 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300 border-sky-200 dark:border-sky-800'
    },
    COMPLETED: {
        label: 'تکمیل‌شده',
        className: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
    },
    ARCHIVED: {
        label: 'بایگانی',
        className: 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300 border-amber-200 dark:border-amber-800'
    }
};

const getLeasingDisplayName = (item: LeasingCase): string => {
    const buyerName = getPersonFullName(item.buyer);
    if (buyerName) return buyerName;
    if (item.legalBuyer?.isActive && item.legalBuyer.companyName) return item.legalBuyer.companyName;
    return 'بدون نام';
};

const LeasingPage: React.FC<LeasingPageProps> = ({ isAdmin = false, loggedInUser = null }) => {
    const currentUsername = loggedInUser?.username || '';
    const [leasingCase, setLeasingCase] = useState<LeasingCase>(() => createDefaultLeasingCase());
    const [activeForm, setActiveForm] = useState<LeasingFormId>('PRE_REGISTRATION');
    const [activeCategoryFilter, setActiveCategoryFilter] = useState<LeasingFormCategory | 'all'>('all');
    const [paperSize, setPaperSize] = useState<DocumentPaperSize>('A4');
    const [viewMode, setViewMode] = useState<'workspace' | 'archive'>('workspace');

    const [savedCases, setSavedCases] = useState<LeasingCase[]>(() => getSavedLeasingCases());
    const [archiveSearch, setArchiveSearch] = useState('');
    const [scopeFilter, setScopeFilter] = useState<AuditScopeFilter>('all');
    const [userFilter, setUserFilter] = useState<string>('all');
    const [statusFilter, setStatusFilter] = useState<LeasingStatusFilter>('all');
    const [sortKey, setSortKey] = useState<LeasingSortKey>('updated_desc');
    const [archiveLayout, setArchiveLayout] = useState<'table' | 'cards'>('table');

    const [isRefreshing, setIsRefreshing] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [isDeletingId, setIsDeletingId] = useState<string | null>(null);
    const [pendingDeleteItem, setPendingDeleteItem] = useState<LeasingCase | null>(null);
    const [historyTarget, setHistoryTarget] = useState<LeasingCase | null>(null);

    const [isPreviewOpen, setIsPreviewOpen] = useState(false);
    const [previewInitialForms, setPreviewInitialForms] = useState<LeasingFormId[]>(['PRE_REGISTRATION']);
    const [printDesign, setPrintDesign] = useState<DocumentPrintDesignSettings>(() =>
        loadPrintDesign('leasing', 'A4')
    );
    const [showDesignPanel, setShowDesignPanel] = useState(false);

    const [copiedText, setCopiedText] = useState(false);
    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
    const [isDirectPrinting, setIsDirectPrinting] = useState(false);

    const syncFromMysql = useCallback(async (silent = false) => {
        try {
            if (!silent) setIsRefreshing(true);
            const rows = await refreshLeasingCasesFromMysql();
            setSavedCases(rows);
            if (!silent) {
                setToast({
                    message: `لیست بایگانی لیزینگ بروزرسانی شد (${toPersianDigits(rows.length)} پرونده).`,
                    type: 'info'
                });
            }
        } catch (err: any) {
            if (!silent) {
                setToast({
                    message: err?.message || 'خطا در دریافت پرونده‌های لیزینگ از دیتابیس.',
                    type: 'error'
                });
            }
        } finally {
            if (!silent) setIsRefreshing(false);
        }
    }, []);

    useEffect(() => {
        const handleUpdated = () => setSavedCases(getSavedLeasingCases());
        window.addEventListener(LEASING_CASES_UPDATED_EVENT, handleUpdated);
        void syncFromMysql(true);
        return () => window.removeEventListener(LEASING_CASES_UPDATED_EVENT, handleUpdated);
    }, [syncFromMysql]);

    const handlePrintDesignChange = (next: DocumentPrintDesignSettings) => {
        setPrintDesign(next);
        savePrintDesign('leasing', next);
    };

    const activeFormMeta = useMemo(
        () => LEASING_FORMS_LIST.find((f) => f.id === activeForm) || LEASING_FORMS_LIST[0],
        [activeForm]
    );

    const visibleFormsList = useMemo(() => {
        if (activeCategoryFilter === 'all') return LEASING_FORMS_LIST;
        return LEASING_FORMS_LIST.filter((f) => f.category === activeCategoryFilter);
    }, [activeCategoryFilter]);

    const livePreviewHtml = useMemo(() => {
        const html = buildLeasingHtmlDocument(leasingCase, [activeForm], {
            paperSize,
            showWatermark: printDesign.showWatermark,
            forStandaloneDownload: false,
            design: printDesign
        });
        return html.replace(
            '</head>',
            `<style>@media screen { body { padding: 14px 8px; } #paginated-pages-root, #doc-sources-vault { zoom: 0.86; } .sheet-page, .doc-source-unit { margin-bottom: 12px; } }</style>\n</head>`
        );
    }, [leasingCase, activeForm, paperSize, printDesign]);

    const handleSaveDossier = async () => {
        try {
            setIsSaving(true);
            const { list, saved } = await saveOrUpdateLeasingCaseAsync(leasingCase);
            setSavedCases(list);
            setLeasingCase(saved);
            setToast({
                message: `پرونده «${getLeasingDisplayName(saved)}» با ثبت اطلاعات کاربر در دیتابیس ذخیره شد.`,
                type: 'success'
            });
        } catch (err: any) {
            setToast({
                message: err?.message || 'خطا در ذخیره پرونده لیزینگ.',
                type: 'error'
            });
        } finally {
            setIsSaving(false);
        }
    };

    const handleNewDossier = () => {
        setLeasingCase(createDefaultLeasingCase());
        setToast({ message: 'پرونده جدید آماده ثبت اطلاعات شد.', type: 'info' });
    };

    const handleCopyFormText = async () => {
        try {
            const txt = formatLeasingFormText(leasingCase, activeForm);
            await navigator.clipboard.writeText(txt);
            setCopiedText(true);
            setTimeout(() => setCopiedText(false), 2000);
            setToast({ message: `متن ${activeFormMeta.title} کپی شد.`, type: 'success' });
        } catch {
            setToast({ message: 'خطا در کپی متن به حافظه.', type: 'error' });
        }
    };

    const handleDirectPrintSingle = async () => {
        try {
            setIsDirectPrinting(true);
            const html = buildLeasingHtmlDocument(leasingCase, [activeForm], {
                paperSize,
                showWatermark: printDesign.showWatermark,
                forStandaloneDownload: false,
                design: printDesign
            });
            await printHtmlString(html);
        } finally {
            setIsDirectPrinting(false);
        }
    };

    const openSinglePreview = () => {
        setPreviewInitialForms([activeForm]);
        setIsPreviewOpen(true);
    };

    const openBatchPreview = () => {
        setPreviewInitialForms([
            'PRE_REGISTRATION',
            'INSTALLMENT_CONTRACT',
            'ARTICLE_36_FORM',
            'POA_PLATE_MORTGAGE',
            'CUSTOMER_FINAL_INFO',
            'GUARANTOR_FINAL_INFO'
        ]);
        setIsPreviewOpen(true);
    };

    const handleLoadArchiveCase = (item: LeasingCase) => {
        setLeasingCase(item);
        setViewMode('workspace');
        setToast({
            message: `پرونده ${getLeasingDisplayName(item) || item.contractNumber} بارگذاری شد.`,
            type: 'info'
        });
    };

    const confirmDeleteArchiveCase = async () => {
        if (!pendingDeleteItem) return;
        const targetId = pendingDeleteItem.id;
        try {
            setIsDeletingId(targetId);
            const next = await deleteLeasingCaseAsync(targetId);
            setSavedCases(next);
            if (leasingCase.id === targetId) {
                setLeasingCase(createDefaultLeasingCase());
            }
            setToast({ message: 'پرونده با موفقیت از بایگانی حذف شد.', type: 'info' });
            setPendingDeleteItem(null);
        } catch (err: any) {
            setToast({
                message: err?.message || 'شما مجاز به حذف این پرونده نیستید.',
                type: 'error'
            });
        } finally {
            setIsDeletingId(null);
        }
    };

    const uniqueUsers = useMemo(() => collectUniqueAuditUsers(savedCases), [savedCases]);

    const archiveStats = useMemo(() => {
        const createdByMe = savedCases.filter((c) => didUserCreateRecord(c, currentUsername)).length;
        const editedByMe = savedCases.filter((c) => didUserEditRecord(c, currentUsername)).length;
        const totalCash = savedCases.reduce((sum, c) => sum + Number(c.cashPriceRials || 0), 0);
        return {
            total: savedCases.length,
            createdByMe,
            editedByMe,
            totalCash
        };
    }, [savedCases, currentUsername]);

    const filteredArchive = useMemo(() => {
        const q = archiveSearch.trim().toLowerCase();
        const filtered = savedCases.filter((item) => {
            if (scopeFilter === 'mine' && !isUserInvolvedInRecord(item, currentUsername)) return false;
            if (scopeFilter === 'created_by_me' && !didUserCreateRecord(item, currentUsername)) return false;
            if (scopeFilter === 'edited_by_me' && !didUserEditRecord(item, currentUsername)) return false;

            if (userFilter !== 'all' && !isUserInvolvedInRecord(item, userFilter)) return false;

            const itemStatus = item.status || 'ACTIVE';
            if (statusFilter !== 'all' && itemStatus !== statusFilter) return false;

            if (!q) return true;
            const name = getLeasingDisplayName(item).toLowerCase();
            const creator = getCreatorLabel(item).toLowerCase();
            const editor = getEditorLabel(item).toLowerCase();
            return (
                name.includes(q) ||
                String(item.buyer?.nationalCode || '').includes(q) ||
                String(item.contractNumber || '').toLowerCase().includes(q) ||
                String(item.carModel || '').toLowerCase().includes(q) ||
                String(item.chassisNumber || '').toLowerCase().includes(q) ||
                creator.includes(q) ||
                editor.includes(q) ||
                normalizeAuditUsername(item.created_by).includes(q) ||
                normalizeAuditUsername(item.updated_by).includes(q)
            );
        });

        return [...filtered].sort((a, b) => {
            switch (sortKey) {
                case 'updated_asc':
                    return getUpdatedTimestamp(a) - getUpdatedTimestamp(b);
                case 'created_desc':
                    return getCreatedTimestamp(b) - getCreatedTimestamp(a);
                case 'created_asc':
                    return getCreatedTimestamp(a) - getCreatedTimestamp(b);
                case 'buyer_asc':
                    return getLeasingDisplayName(a).localeCompare(getLeasingDisplayName(b), 'fa');
                case 'amount_desc':
                    return Number(b.cashPriceRials || 0) - Number(a.cashPriceRials || 0);
                case 'updated_desc':
                default:
                    return getUpdatedTimestamp(b) - getUpdatedTimestamp(a);
            }
        });
    }, [savedCases, archiveSearch, scopeFilter, userFilter, statusFilter, sortKey, currentUsername]);

    const buyerName = getLeasingDisplayName(leasingCase);
    const activeStatus = leasingCase.status || 'ACTIVE';

    return (
        <div className="p-3 sm:p-6 max-w-7xl mx-auto space-y-4 font-vazir pb-20" dir="rtl">
            {/* Top Header */}
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-rose-600 to-slate-900 text-white flex items-center justify-center shadow-md shadow-rose-500/20 shrink-0">
                        <FileSpreadsheet className="w-6 h-6" />
                    </div>
                    <div>
                        <h1 className="text-base sm:text-xl font-black text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                            <span>بخش لیزینگ (شرکت واسپاری کرمان موتور)</span>
                            <span className="px-2 py-0.5 text-[10px] rounded-lg bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                                ۱۶ فرم کامل kmc-leasing.ir
                            </span>
                        </h1>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            ورود یک‌باره اطلاعات پرونده — ثبت خودکار کاربر ایجادکننده و ویرایش‌کننده همراه با بایگانی مرتب و تاریخچه تغییرات
                        </p>
                    </div>
                </div>

                {/* Action Toolbar */}
                <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                        <button
                            type="button"
                            onClick={() => setViewMode('workspace')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                                viewMode === 'workspace'
                                    ? 'bg-white dark:bg-slate-700 text-sky-700 dark:text-white shadow-xs'
                                    : 'text-slate-500'
                            }`}
                        >
                            تدوین و صدور فرم‌ها
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('archive')}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                                viewMode === 'archive'
                                    ? 'bg-white dark:bg-slate-700 text-sky-700 dark:text-white shadow-xs'
                                    : 'text-slate-500'
                            }`}
                        >
                            <Archive className="w-3.5 h-3.5" />
                            <span>بایگانی ({toPersianDigits(savedCases.length)})</span>
                        </button>
                    </div>

                    {viewMode === 'workspace' && (
                        <>
                            <select
                                value={activeStatus}
                                onChange={(e) =>
                                    setLeasingCase((prev) => ({
                                        ...prev,
                                        status: e.target.value as LeasingCase['status']
                                    }))
                                }
                                className="px-2.5 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                                title="وضعیت پرونده"
                            >
                                <option value="DRAFT">وضعیت: پیش‌نویس</option>
                                <option value="ACTIVE">وضعیت: در جریان</option>
                                <option value="COMPLETED">وضعیت: تکمیل‌شده</option>
                                <option value="ARCHIVED">وضعیت: بایگانی</option>
                            </select>

                            <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                                {(['A4', 'A5'] as DocumentPaperSize[]).map((sz) => (
                                    <button
                                        key={sz}
                                        type="button"
                                        onClick={() => setPaperSize(sz)}
                                        className={`px-2.5 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                                            paperSize === sz
                                                ? 'bg-sky-600 text-white shadow-xs'
                                                : 'text-slate-500 hover:text-slate-800'
                                        }`}
                                    >
                                        {sz}
                                    </button>
                                ))}
                            </div>

                            <button
                                type="button"
                                onClick={handleSaveDossier}
                                disabled={isSaving}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-xs cursor-pointer disabled:opacity-60"
                            >
                                {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                                <span>{isSaving ? 'در حال ذخیره...' : 'ذخیره پرونده'}</span>
                            </button>

                            <button
                                type="button"
                                onClick={openBatchPreview}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black shadow-xs cursor-pointer"
                            >
                                <Layers className="w-4 h-4" />
                                <span>چاپ دسته‌ای</span>
                            </button>

                            <button
                                type="button"
                                onClick={handleNewDossier}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                            >
                                <RotateCcw className="w-4 h-4" />
                                <span>جدید</span>
                            </button>
                        </>
                    )}
                </div>
            </div>

            {viewMode === 'archive' ? (
                <div className="space-y-4">
                    {/* KPI Summary */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
                            <div className="text-[11px] font-bold text-slate-500">کل پرونده‌های قابل مشاهده</div>
                            <div className="text-xl font-black text-slate-900 dark:text-white mt-1">
                                {toPersianDigits(archiveStats.total)} پرونده
                            </div>
                        </div>
                        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-emerald-200/70 dark:border-emerald-900/50 p-4">
                            <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">ایجاد شده توسط من</div>
                            <div className="text-xl font-black text-emerald-700 dark:text-emerald-300 mt-1">
                                {toPersianDigits(archiveStats.createdByMe)} پرونده
                            </div>
                        </div>
                        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-sky-200/70 dark:border-sky-900/50 p-4">
                            <div className="text-[11px] font-bold text-sky-700 dark:text-sky-300">ویرایش شده توسط من</div>
                            <div className="text-xl font-black text-sky-700 dark:text-sky-300 mt-1">
                                {toPersianDigits(archiveStats.editedByMe)} پرونده
                            </div>
                        </div>
                        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
                            <div className="text-[11px] font-bold text-slate-500">مجموع مبلغ نقدی پرونده‌ها</div>
                            <div className="text-sm sm:text-base font-black text-slate-900 dark:text-white mt-1.5">
                                {toPersianDigits(formatCurrencyWithCommas(archiveStats.totalCash))} ریال
                            </div>
                        </div>
                    </div>

                    {/* Organized Archive Panel */}
                    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <h2 className="text-sm font-black text-slate-800 dark:text-white">
                                    بایگانی مرتب پرونده‌های لیزینگ ({toPersianDigits(filteredArchive.length)} از {toPersianDigits(savedCases.length)})
                                </h2>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                    {isAdmin
                                        ? 'نمای مدیریت: مشاهده تمامی پرونده‌ها همراه با فیلتر کاربر ثبت‌کننده و ویرایش‌کننده'
                                        : 'نمای کاربری: نمایش پرونده‌هایی که شما ایجاد یا ویرایش کرده‌اید'}
                                </p>
                            </div>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => void syncFromMysql(false)}
                                    disabled={isRefreshing}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer disabled:opacity-60"
                                >
                                    <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                                    <span>بروزرسانی</span>
                                </button>
                                <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                                    <button
                                        type="button"
                                        onClick={() => setArchiveLayout('table')}
                                        className={`p-1.5 rounded-lg cursor-pointer ${
                                            archiveLayout === 'table'
                                                ? 'bg-white dark:bg-slate-700 text-sky-600 shadow-xs'
                                                : 'text-slate-400'
                                        }`}
                                        title="نمای جدولی"
                                    >
                                        <Table2 className="w-4 h-4" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setArchiveLayout('cards')}
                                        className={`p-1.5 rounded-lg cursor-pointer ${
                                            archiveLayout === 'cards'
                                                ? 'bg-white dark:bg-slate-700 text-sky-600 shadow-xs'
                                                : 'text-slate-400'
                                        }`}
                                        title="نمای کارتی"
                                    >
                                        <LayoutGrid className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* Filter & Sort Controls */}
                        <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                            <div className="flex flex-wrap items-center gap-1.5">
                                <Filter className="w-3.5 h-3.5 text-slate-400 ml-1" />
                                {(
                                    [
                                        { id: 'all', label: isAdmin ? 'همه پرونده‌ها' : 'همه پرونده‌های من' },
                                        { id: 'mine', label: 'ایجاد یا ویرایش توسط من' },
                                        { id: 'created_by_me', label: 'ایجاد شده توسط من' },
                                        { id: 'edited_by_me', label: 'ویرایش شده توسط من' }
                                    ] as { id: AuditScopeFilter; label: string }[]
                                ).map((tab) => (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => setScopeFilter(tab.id)}
                                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                                            scopeFilter === tab.id
                                                ? 'bg-slate-900 text-white dark:bg-sky-600 shadow-xs'
                                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                                        }`}
                                    >
                                        {tab.label}
                                    </button>
                                ))}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                                <div className="relative">
                                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                                    <input
                                        type="text"
                                        value={archiveSearch}
                                        onChange={(e) => setArchiveSearch(e.target.value)}
                                        placeholder="جستجو خریدار، کد ملی، قرارداد، کاربر..."
                                        className="w-full pr-9 pl-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                                    />
                                </div>

                                <select
                                    value={userFilter}
                                    onChange={(e) => setUserFilter(e.target.value)}
                                    className="px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                                >
                                    <option value="all">همه کاربران (ثبت/ویرایش)</option>
                                    {uniqueUsers.map((u) => (
                                        <option key={u.username} value={u.username}>
                                            {u.fullName} ({u.username})
                                        </option>
                                    ))}
                                </select>

                                <select
                                    value={statusFilter}
                                    onChange={(e) => setStatusFilter(e.target.value as LeasingStatusFilter)}
                                    className="px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                                >
                                    <option value="all">همه وضعیت‌ها</option>
                                    <option value="ACTIVE">در جریان</option>
                                    <option value="COMPLETED">تکمیل‌شده</option>
                                    <option value="DRAFT">پیش‌نویس</option>
                                    <option value="ARCHIVED">بایگانی</option>
                                </select>

                                <div className="relative flex items-center">
                                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute right-3 pointer-events-none" />
                                    <select
                                        value={sortKey}
                                        onChange={(e) => setSortKey(e.target.value as LeasingSortKey)}
                                        className="w-full pr-9 pl-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                                    >
                                        <option value="updated_desc">مرتب‌سازی: جدیدترین ویرایش</option>
                                        <option value="updated_asc">مرتب‌سازی: قدیمی‌ترین ویرایش</option>
                                        <option value="created_desc">مرتب‌سازی: جدیدترین ثبت</option>
                                        <option value="created_asc">مرتب‌سازی: قدیمی‌ترین ثبت</option>
                                        <option value="buyer_asc">مرتب‌سازی: نام خریدار</option>
                                        <option value="amount_desc">مرتب‌سازی: بیشترین مبلغ</option>
                                    </select>
                                </div>
                            </div>
                        </div>

                        {filteredArchive.length === 0 ? (
                            <div className="text-center py-12 text-slate-400 text-xs bg-slate-50/70 dark:bg-slate-800/30 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700">
                                پرونده‌ای مطابق فیلتر انتخابی یافت نشد.
                            </div>
                        ) : archiveLayout === 'table' ? (
                            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                                <table className="w-full text-xs text-right">
                                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-black">
                                        <tr>
                                            <th className="py-3 px-3 whitespace-nowrap">قرارداد / تاریخ</th>
                                            <th className="py-3 px-3 whitespace-nowrap">خریدار و کد ملی</th>
                                            <th className="py-3 px-3 whitespace-nowrap">خودرو</th>
                                            <th className="py-3 px-3 whitespace-nowrap">مبلغ نقدی</th>
                                            <th className="py-3 px-3 whitespace-nowrap">وضعیت</th>
                                            <th className="py-3 px-3 whitespace-nowrap">ایجادکننده</th>
                                            <th className="py-3 px-3 whitespace-nowrap">آخرین ویرایش</th>
                                            <th className="py-3 px-3 whitespace-nowrap text-center">عملیات</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {filteredArchive.map((item) => {
                                            const st = LEASING_STATUS_META[item.status || 'ACTIVE'];
                                            const canDelete = canUserDeleteRecord(item, currentUsername, isAdmin);
                                            return (
                                                <tr
                                                    key={item.id}
                                                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                                                >
                                                    <td className="py-3 px-3 whitespace-nowrap">
                                                        <div className="font-mono font-bold text-slate-900 dark:text-white">
                                                            {item.contractNumber || '—'}
                                                        </div>
                                                        <div className="text-[11px] text-slate-400">
                                                            {toPersianDigits(item.contractDate || '—')}
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-3 whitespace-nowrap">
                                                        <div className="font-black text-slate-900 dark:text-white">
                                                            {getLeasingDisplayName(item)}
                                                        </div>
                                                        <div className="text-[11px] text-slate-500 font-mono">
                                                            {toPersianDigits(item.buyer?.nationalCode || '—')}
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-3 whitespace-nowrap">
                                                        <span className="font-bold text-slate-700 dark:text-slate-200">
                                                            {item.carModel || '—'}
                                                        </span>
                                                        {item.chassisNumber && (
                                                            <div className="text-[10.5px] text-slate-400 font-mono">
                                                                {item.chassisNumber}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-3 px-3 whitespace-nowrap font-bold text-emerald-700 dark:text-emerald-400">
                                                        {item.cashPriceRials > 0
                                                            ? `${toPersianDigits(formatCurrencyWithCommas(item.cashPriceRials))} ریال`
                                                            : '—'}
                                                    </td>
                                                    <td className="py-3 px-3 whitespace-nowrap">
                                                        <span className={`inline-flex px-2 py-0.5 rounded-lg text-[10.5px] font-bold border ${st.className}`}>
                                                            {st.label}
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-3 whitespace-nowrap">
                                                        <div className="flex items-center gap-1 font-bold text-slate-800 dark:text-slate-100">
                                                            <UserPlus className="w-3 h-3 text-emerald-600 shrink-0" />
                                                            <span>{getCreatorLabel(item)}</span>
                                                        </div>
                                                        <div className="text-[10.5px] text-slate-400 font-mono">
                                                            {formatAuditDateTimeFa(item.created_at || item.createdAt)}
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-3 whitespace-nowrap">
                                                        <div className="flex items-center gap-1 font-bold text-slate-800 dark:text-slate-100">
                                                            <Edit3 className="w-3 h-3 text-sky-600 shrink-0" />
                                                            <span>{getEditorLabel(item)}</span>
                                                        </div>
                                                        <div className="text-[10.5px] text-slate-400 font-mono">
                                                            {formatAuditDateTimeFa(item.updated_at || item.updatedAt)}
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-3 whitespace-nowrap">
                                                        <div className="flex items-center justify-center gap-1">
                                                            <button
                                                                type="button"
                                                                onClick={() => handleLoadArchiveCase(item)}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold cursor-pointer"
                                                            >
                                                                <FolderOpen className="w-3.5 h-3.5" />
                                                                <span>باز کردن</span>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setHistoryTarget(item)}
                                                                className="p-1.5 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                                                                title="تاریخچه ثبت و ویرایش"
                                                            >
                                                                <History className="w-4 h-4" />
                                                            </button>
                                                            {canDelete && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setPendingDeleteItem(item)}
                                                                    className="p-1.5 rounded-xl text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 cursor-pointer"
                                                                    title="حذف پرونده"
                                                                >
                                                                    <Trash2 className="w-4 h-4" />
                                                                </button>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                                {filteredArchive.map((item) => {
                                    const st = LEASING_STATUS_META[item.status || 'ACTIVE'];
                                    const canDelete = canUserDeleteRecord(item, currentUsername, isAdmin);
                                    return (
                                        <div
                                            key={item.id}
                                            className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col justify-between gap-3"
                                        >
                                            <div className="space-y-2">
                                                <div className="flex items-start justify-between gap-2">
                                                    <div>
                                                        <div className="text-sm font-black text-slate-900 dark:text-white">
                                                            {getLeasingDisplayName(item)}
                                                        </div>
                                                        <div className="text-[11px] text-slate-500 font-mono">
                                                            کد ملی: {toPersianDigits(item.buyer?.nationalCode || '—')}
                                                        </div>
                                                    </div>
                                                    <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border ${st.className}`}>
                                                        {st.label}
                                                    </span>
                                                </div>

                                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                                                    <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold">
                                                        {item.carModel || '—'}
                                                    </span>
                                                    <span className="font-mono">قرارداد: {item.contractNumber || '—'}</span>
                                                </div>

                                                {item.cashPriceRials > 0 && (
                                                    <div className="text-xs text-emerald-700 dark:text-emerald-400 font-bold">
                                                        ثمن معامله: {toPersianDigits(formatCurrencyWithCommas(item.cashPriceRials))} ریال
                                                    </div>
                                                )}

                                                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/70 space-y-1 text-[11px]">
                                                    <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                                                        <span className="inline-flex items-center gap-1">
                                                            <UserPlus className="w-3 h-3 text-emerald-600" />
                                                            <span>ثبت‌کننده: <strong className="text-slate-900 dark:text-white">{getCreatorLabel(item)}</strong></span>
                                                        </span>
                                                        <span className="text-[10px] text-slate-400 font-mono">
                                                            {formatAuditDateTimeFa(item.created_at || item.createdAt)}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                                                        <span className="inline-flex items-center gap-1">
                                                            <Edit3 className="w-3 h-3 text-sky-600" />
                                                            <span>آخرین ویرایش: <strong className="text-slate-900 dark:text-white">{getEditorLabel(item)}</strong></span>
                                                        </span>
                                                        <span className="text-[10px] text-slate-400 font-mono">
                                                            {formatAuditDateTimeFa(item.updated_at || item.updatedAt)}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-700">
                                                <div className="flex items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleLoadArchiveCase(item)}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold cursor-pointer"
                                                    >
                                                        <FolderOpen className="w-3.5 h-3.5" />
                                                        <span>باز کردن</span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setHistoryTarget(item)}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                                                    >
                                                        <History className="w-3.5 h-3.5" />
                                                        <span>تاریخچه</span>
                                                    </button>
                                                </div>
                                                {canDelete && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setPendingDeleteItem(item)}
                                                        className="p-1.5 rounded-xl text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 cursor-pointer"
                                                        title="حذف پرونده"
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            ) : (
                <>
                    {/* Active Record Audit Strip */}
                    <AuditWorkspaceStrip
                        record={leasingCase}
                        onOpenHistory={() => setHistoryTarget(leasingCase)}
                        statusBadge={
                            <span
                                className={`px-2 py-0.5 rounded-lg text-[10.5px] font-bold border ${LEASING_STATUS_META[activeStatus].className}`}
                            >
                                {LEASING_STATUS_META[activeStatus].label}
                            </span>
                        }
                    />

                    {/* Category Filter + 16-Form Switcher Bar */}
                    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-3 shadow-xs space-y-2.5">
                        <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-slate-100 dark:border-slate-800">
                            <button
                                type="button"
                                onClick={() => setActiveCategoryFilter('all')}
                                className={`px-3 py-1 rounded-xl text-xs font-black cursor-pointer transition-all ${
                                    activeCategoryFilter === 'all'
                                        ? 'bg-slate-900 text-white dark:bg-sky-600'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                }`}
                            >
                                همه فرم‌ها (۱۶)
                            </button>
                            {LEASING_FORM_CATEGORIES.map((cat) => (
                                <button
                                    key={cat.id}
                                    type="button"
                                    onClick={() => setActiveCategoryFilter(cat.id)}
                                    className={`px-3 py-1 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                                        activeCategoryFilter === cat.id
                                            ? 'bg-slate-900 text-white dark:bg-sky-600'
                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                    }`}
                                >
                                    {cat.label}
                                </button>
                            ))}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                            {visibleFormsList.map((f) => {
                                const active = activeForm === f.id;
                                return (
                                    <button
                                        key={f.id}
                                        type="button"
                                        onClick={() => setActiveForm(f.id)}
                                        className={`p-2 rounded-2xl border text-right transition-all cursor-pointer flex flex-col justify-between gap-1 ${
                                            active
                                                ? 'bg-gradient-to-br from-sky-600 to-indigo-700 text-white border-sky-600 shadow-md shadow-sky-500/20'
                                                : 'bg-slate-50 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-sky-400'
                                        }`}
                                    >
                                        <div className="text-[11px] font-black leading-snug">{f.shortTitle}</div>
                                        <div className={`text-[9.5px] font-bold ${active ? 'text-sky-100' : 'text-slate-400'}`}>
                                            {f.badge}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Unified Single-Entry Editor */}
                    <LeasingCaseEditor leasingCase={leasingCase} onChange={setLeasingCase} activeForm={activeForm} />

                    {/* Live RTL HTML + CSS WYSIWYG Preview Box */}
                    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                        <div className="bg-slate-900 text-white px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <div className="text-xs sm:text-sm font-black flex flex-wrap items-center gap-2">
                                    <span>پیش‌نمایش زنده فرم انتخابی: {activeFormMeta.title}</span>
                                    {buyerName !== 'بدون نام' && (
                                        <span className="px-2 py-0.5 rounded-lg bg-sky-500/20 text-sky-300 text-[11px]">
                                            {buyerName}
                                        </span>
                                    )}
                                </div>
                                <div className="text-[11px] text-slate-400 mt-0.5">{activeFormMeta.description}</div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setShowDesignPanel((s) => !s)}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-all ${
                                        showDesignPanel
                                            ? 'bg-sky-600 text-white border-sky-500 shadow-xs'
                                            : 'bg-slate-800 hover:bg-slate-700 text-sky-200 border-slate-700'
                                    }`}
                                >
                                    <SlidersHorizontal className="w-3.5 h-3.5" />
                                    <span>فونت، هدر، فوتر و واترمارک</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={handleCopyFormText}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold cursor-pointer"
                                >
                                    {copiedText ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                                    <span>{copiedText ? 'کپی شد' : 'کپی متن'}</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={openSinglePreview}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-black cursor-pointer"
                                >
                                    <Eye className="w-4 h-4" />
                                    <span>پیش‌نمایش کامل / انتخاب فرم‌ها</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={handleDirectPrintSingle}
                                    disabled={isDirectPrinting}
                                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer disabled:opacity-60"
                                >
                                    <Printer className="w-4 h-4" />
                                    <span>{isDirectPrinting ? 'در حال چاپ...' : `چاپ همین فرم (${paperSize})`}</span>
                                </button>
                            </div>
                        </div>

                        {showDesignPanel && (
                            <PrintDesignPanel
                                variant="leasing"
                                paperSize={paperSize}
                                value={printDesign}
                                onChange={handlePrintDesignChange}
                                onClose={() => setShowDesignPanel(false)}
                            />
                        )}

                        <div className="bg-slate-200 dark:bg-slate-950 p-2 sm:p-4">
                            <iframe
                                title={`پیش‌نمایش ${activeFormMeta.title}`}
                                srcDoc={livePreviewHtml}
                                className="w-full h-[680px] sm:h-[820px] rounded-2xl bg-slate-200 border border-slate-300 dark:border-slate-800 shadow-inner"
                            />
                        </div>
                    </div>
                </>
            )}

            <LeasingPrintPreviewModal
                isOpen={isPreviewOpen}
                onClose={() => setIsPreviewOpen(false)}
                leasingCase={leasingCase}
                initialForms={previewInitialForms}
                paperSize={paperSize}
                onPaperSizeChange={setPaperSize}
                design={printDesign}
                onDesignChange={handlePrintDesignChange}
            />

            <AuditHistoryModal
                isOpen={Boolean(historyTarget)}
                onClose={() => setHistoryTarget(null)}
                title="تاریخچه ثبت و ویرایش پرونده لیزینگ"
                subtitle={
                    historyTarget
                        ? `${getLeasingDisplayName(historyTarget)} — قرارداد ${historyTarget.contractNumber || '—'}`
                        : ''
                }
                record={historyTarget}
            />

            {pendingDeleteItem && (
                <div
                    className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 font-vazir"
                    dir="rtl"
                    onClick={() => !isDeletingId && setPendingDeleteItem(null)}
                >
                    <div
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 max-w-sm w-full space-y-4 shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <h3 className="text-sm font-black text-slate-900 dark:text-white">حذف پرونده لیزینگ</h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            آیا از حذف پرونده «{getLeasingDisplayName(pendingDeleteItem)}» (قرارداد{' '}
                            {pendingDeleteItem.contractNumber || '—'}) اطمینان دارید؟
                        </p>
                        <div className="flex items-center justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setPendingDeleteItem(null)}
                                disabled={Boolean(isDeletingId)}
                                className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                            >
                                انصراف
                            </button>
                            <button
                                type="button"
                                onClick={() => void confirmDeleteArchiveCase()}
                                disabled={Boolean(isDeletingId)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer disabled:opacity-60"
                            >
                                {isDeletingId && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                <span>حذف قطعی</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {toast && (
                <Toast
                    message={toast.message}
                    type={toast.type}
                    onClose={() => setToast(null)}
                />
            )}
        </div>
    );
};

export default LeasingPage;

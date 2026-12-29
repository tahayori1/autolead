import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { MyProfile } from '../types';
import type {
    BankLetter,
    CarPeaceContract,
    DocumentCaseFormId,
    DocumentDossier,
    DocumentPaperSize,
    FreeBillOfSale,
    PreContractForm,
    RemittanceApprovalForm,
    SavedBankAccount
} from '../types/bankLetter';
import {
    DOCUMENT_DOSSIERS_UPDATED_EVENT,
    DOCUMENT_FORMS_LIST,
    createDefaultDocumentDossier,
    deleteDocumentDossierAsync,
    dossierToOfficialPayload,
    exportDossierFormToWord,
    formatDossierFormText,
    getSavedDocumentDossiers,
    importLegacyBankLetterToDossier,
    importLegacyFreeBillToDossier,
    importLegacyPeaceContractToDossier,
    importLegacyPreContractToDossier,
    importLegacyRemittanceToDossier,
    refreshDocumentDossiersFromMysql,
    saveOrUpdateDocumentDossierAsync
} from '../services/documentDossierService';
import {
    addOrUpdateBankAccount,
    deleteBankAccount,
    deleteBankLetter,
    getSavedBankAccounts,
    getSavedBankLetters
} from '../services/bankLetterService';
import {
    deletePeaceContract,
    getSavedPeaceContracts
} from '../services/peaceContractService';
import {
    deleteFreeBill,
    deletePreContract,
    deleteRemittanceApproval,
    getSavedFreeBills,
    getSavedPreContracts,
    getSavedRemittanceApprovals
} from '../services/additionalFormsService';
import { buildOfficialDocumentHtml } from '../services/officialHtmlPrintBuilder';
import type { DocumentPrintDesignSettings } from '../types/printDesign';
import { loadPrintDesign, savePrintDesign } from '../services/printDesignService';
import { printHtmlString } from '../services/documentPrintService';
import { formatCurrencyWithCommas, toPersianDigits } from '../services/bankLetterValidation';
import { DocumentDossierEditor } from '../components/bankLetter/DocumentDossierEditor';
import { DocumentsBatchPreviewModal } from '../components/bankLetter/DocumentsBatchPreviewModal';
import { SavedAccountsModal } from '../components/bankLetter/SavedAccountsModal';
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
    Archive,
    ArrowUpDown,
    Building2,
    Check,
    Copy,
    Edit3,
    Eye,
    FileDown,
    FileSignature,
    Filter,
    FolderOpen,
    History,
    Layers,
    LayoutGrid,
    Loader2,
    Printer,
    RefreshCw,
    RotateCcw,
    Save,
    Search,
    SlidersHorizontal,
    Table2,
    Trash2,
    UserPlus
} from 'lucide-react';

interface BankLetterPageProps {
    isAdmin?: boolean;
    loggedInUser?: MyProfile | null;
}

type DossierSortKey =
    | 'updated_desc'
    | 'updated_asc'
    | 'created_desc'
    | 'created_asc'
    | 'customer_asc'
    | 'amount_desc';

type DossierStatusFilter = 'all' | 'COMPLETED' | 'DRAFT';

const DOSSIER_STATUS_META: Record<
    DocumentDossier['status'],
    { label: string; className: string }
> = {
    DRAFT: {
        label: 'پیش‌نویس',
        className: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700'
    },
    COMPLETED: {
        label: 'تکمیل‌شده',
        className: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
    }
};

const BankLetterPage: React.FC<BankLetterPageProps> = ({ isAdmin = false, loggedInUser = null }) => {
    const currentUsername = loggedInUser?.username || '';
    const [savedAccounts, setSavedAccounts] = useState<SavedBankAccount[]>(() => getSavedBankAccounts());
    const defaultAccount = useMemo(
        () => savedAccounts.find((a) => a.isDefault) || savedAccounts[0],
        [savedAccounts]
    );

    const [dossier, setDossier] = useState<DocumentDossier>(() =>
        createDefaultDocumentDossier(getSavedBankAccounts().find((a) => a.isDefault) || getSavedBankAccounts()[0])
    );
    const [activeForm, setActiveForm] = useState<DocumentCaseFormId>('PEACE_CONTRACT');
    const [paperSize, setPaperSize] = useState<DocumentPaperSize>('A4');
    const [viewMode, setViewMode] = useState<'workspace' | 'archive'>('workspace');

    const [savedDossiers, setSavedDossiers] = useState<DocumentDossier[]>(() => getSavedDocumentDossiers());
    const [archiveSearch, setArchiveSearch] = useState('');
    const [scopeFilter, setScopeFilter] = useState<AuditScopeFilter>('all');
    const [userFilter, setUserFilter] = useState<string>('all');
    const [statusFilter, setStatusFilter] = useState<DossierStatusFilter>('all');
    const [sortKey, setSortKey] = useState<DossierSortKey>('updated_desc');
    const [archiveLayout, setArchiveLayout] = useState<'table' | 'cards'>('table');

    const [isRefreshing, setIsRefreshing] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [isDeletingId, setIsDeletingId] = useState<string | null>(null);
    const [pendingDeleteItem, setPendingDeleteItem] = useState<DocumentDossier | null>(null);
    const [historyTarget, setHistoryTarget] = useState<DocumentDossier | null>(null);

    // Legacy single-doc archives
    const [legacyContracts, setLegacyContracts] = useState<CarPeaceContract[]>([]);
    const [legacyLetters, setLegacyLetters] = useState<BankLetter[]>([]);
    const [legacyPreContracts, setLegacyPreContracts] = useState<PreContractForm[]>([]);
    const [legacyRemittances, setLegacyRemittances] = useState<RemittanceApprovalForm[]>([]);
    const [legacyFreeBills, setLegacyFreeBills] = useState<FreeBillOfSale[]>([]);
    const [showLegacySection, setShowLegacySection] = useState(false);

    // Modals & UI feedback
    const [isAccountsModalOpen, setIsAccountsModalOpen] = useState(false);
    const [isPreviewOpen, setIsPreviewOpen] = useState(false);
    const [previewInitialForms, setPreviewInitialForms] = useState<DocumentCaseFormId[]>(['PEACE_CONTRACT']);
    const [printDesign, setPrintDesign] = useState<DocumentPrintDesignSettings>(() =>
        loadPrintDesign('official', 'A4')
    );
    const [showDesignPanel, setShowDesignPanel] = useState(false);
    const [copiedText, setCopiedText] = useState(false);
    const [isDirectPrinting, setIsDirectPrinting] = useState(false);
    const [isExportingWord, setIsExportingWord] = useState(false);
    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

    const loadLegacyArchives = useCallback(() => {
        setLegacyContracts(getSavedPeaceContracts());
        setLegacyLetters(getSavedBankLetters());
        setLegacyPreContracts(getSavedPreContracts());
        setLegacyRemittances(getSavedRemittanceApprovals());
        setLegacyFreeBills(getSavedFreeBills());
    }, []);

    const syncFromMysql = useCallback(async (silent = false) => {
        try {
            if (!silent) setIsRefreshing(true);
            const rows = await refreshDocumentDossiersFromMysql();
            setSavedDossiers(rows);
            if (!silent) {
                setToast({
                    message: `لیست اسناد و قراردادها بروزرسانی شد (${toPersianDigits(rows.length)} پرونده).`,
                    type: 'info'
                });
            }
        } catch (err: any) {
            if (!silent) {
                setToast({
                    message: err?.message || 'خطا در دریافت پرونده‌ها از دیتابیس.',
                    type: 'error'
                });
            }
        } finally {
            if (!silent) setIsRefreshing(false);
        }
    }, []);

    useEffect(() => {
        loadLegacyArchives();
        const onDossiersUpdated = () => setSavedDossiers(getSavedDocumentDossiers());
        const onLegacyUpdated = () => loadLegacyArchives();
        const onAccountsUpdated = () => setSavedAccounts(getSavedBankAccounts());

        window.addEventListener(DOCUMENT_DOSSIERS_UPDATED_EVENT, onDossiersUpdated);
        window.addEventListener('autolead_legacy_docs_updated', onLegacyUpdated);
        window.addEventListener('autolead_saved_bank_accounts_updated', onAccountsUpdated);

        void syncFromMysql(true);
        return () => {
            window.removeEventListener(DOCUMENT_DOSSIERS_UPDATED_EVENT, onDossiersUpdated);
            window.removeEventListener('autolead_legacy_docs_updated', onLegacyUpdated);
            window.removeEventListener('autolead_saved_bank_accounts_updated', onAccountsUpdated);
        };
    }, [loadLegacyArchives, syncFromMysql]);

    const handlePrintDesignChange = (next: DocumentPrintDesignSettings) => {
        setPrintDesign(next);
        savePrintDesign('official', next);
    };

    const totalLegacyCount =
        legacyContracts.length +
        legacyLetters.length +
        legacyPreContracts.length +
        legacyRemittances.length +
        legacyFreeBills.length;

    const activeFormMeta = useMemo(
        () => DOCUMENT_FORMS_LIST.find((f) => f.id === activeForm) || DOCUMENT_FORMS_LIST[0],
        [activeForm]
    );

    const livePreviewHtml = useMemo(() => {
        const payload = dossierToOfficialPayload(dossier, activeForm);
        const html = buildOfficialDocumentHtml(payload, {
            paperSize,
            showWatermark: printDesign.showWatermark,
            forStandaloneDownload: false,
            design: printDesign
        });
        return html.replace(
            '</head>',
            `<style>@media screen { body { padding: 14px 8px; } #paginated-pages-root, #doc-sources-vault { zoom: 0.88; } .sheet-page, .doc-source-unit { margin-bottom: 12px; } }</style>\n</head>`
        );
    }, [dossier, activeForm, paperSize, printDesign]);

    const handleSaveDossier = async () => {
        if (!dossier.customerName.trim()) {
            setToast({ message: 'لطفاً نام و نام خانوادگی مشتری / خریدار را وارد نمایید.', type: 'error' });
            return;
        }
        try {
            setIsSaving(true);
            const { list, saved } = await saveOrUpdateDocumentDossierAsync({
                ...dossier,
                status: dossier.status === 'DRAFT' ? 'DRAFT' : 'COMPLETED'
            });
            setSavedDossiers(list);
            setDossier(saved);
            setToast({
                message: `پرونده اسناد «${saved.customerName}» با ثبت اطلاعات کاربر در دیتابیس ذخیره شد.`,
                type: 'success'
            });
        } catch (err: any) {
            setToast({
                message: err?.message || 'خطا در ذخیره پرونده اسناد.',
                type: 'error'
            });
        } finally {
            setIsSaving(false);
        }
    };

    const handleNewDossier = () => {
        setDossier(createDefaultDocumentDossier(defaultAccount));
        setToast({ message: 'پرونده جدید آماده ورود یک‌باره اطلاعات شد.', type: 'info' });
    };

    const handleCopyFormText = async () => {
        try {
            const txt = formatDossierFormText(dossier, activeForm);
            await navigator.clipboard.writeText(txt);
            setCopiedText(true);
            setTimeout(() => setCopiedText(false), 2200);
            setToast({ message: `متن ${activeFormMeta.title} کپی شد.`, type: 'success' });
        } catch {
            setToast({ message: 'خطا در کپی متن به حافظه', type: 'error' });
        }
    };

    const handleExportWord = async () => {
        try {
            setIsExportingWord(true);
            await exportDossierFormToWord(dossier, activeForm, paperSize);
            setToast({ message: `فایل Word (${paperSize}) ${activeFormMeta.title} دانلود شد.`, type: 'success' });
        } catch (err) {
            console.error('Word export error:', err);
            setToast({ message: 'خطا در ایجاد فایل Word', type: 'error' });
        } finally {
            setIsExportingWord(false);
        }
    };

    const handleDirectPrintSingle = async () => {
        try {
            setIsDirectPrinting(true);
            const payload = dossierToOfficialPayload(dossier, activeForm);
            const html = buildOfficialDocumentHtml(payload, {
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
        setPreviewInitialForms(DOCUMENT_FORMS_LIST.map((f) => f.id));
        setIsPreviewOpen(true);
    };

    const handleLoadArchiveDossier = (item: DocumentDossier) => {
        setDossier(item);
        setViewMode('workspace');
        setToast({
            message: `پرونده ${item.customerName || item.dossierNumber} بارگذاری شد.`,
            type: 'info'
        });
    };

    const confirmDeleteArchiveDossier = async () => {
        if (!pendingDeleteItem) return;
        const targetId = pendingDeleteItem.id;
        try {
            setIsDeletingId(targetId);
            const nextList = await deleteDocumentDossierAsync(targetId);
            setSavedDossiers(nextList);
            if (dossier.id === targetId) {
                setDossier(createDefaultDocumentDossier(defaultAccount));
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

    const handleSaveAccount = (acc: Omit<SavedBankAccount, 'id'> & { id?: string }) => {
        const updated = addOrUpdateBankAccount(acc);
        setSavedAccounts(updated);
        setToast({ message: 'حساب بانکی با موفقیت ذخیره شد.', type: 'success' });
    };

    const handleDeleteAccount = (id: string) => {
        setSavedAccounts(deleteBankAccount(id));
        setToast({ message: 'حساب بانکی حذف شد.', type: 'info' });
    };

    const uniqueUsers = useMemo(() => collectUniqueAuditUsers(savedDossiers), [savedDossiers]);

    const archiveStats = useMemo(() => {
        const createdByMe = savedDossiers.filter((d) => didUserCreateRecord(d, currentUsername)).length;
        const editedByMe = savedDossiers.filter((d) => didUserEditRecord(d, currentUsername)).length;
        const completedCount = savedDossiers.filter((d) => d.status === 'COMPLETED').length;
        return {
            total: savedDossiers.length,
            createdByMe,
            editedByMe,
            completedCount
        };
    }, [savedDossiers, currentUsername]);

    const filteredDossiers = useMemo(() => {
        const q = archiveSearch.trim().toLowerCase();
        const filtered = savedDossiers.filter((d) => {
            if (scopeFilter === 'mine' && !isUserInvolvedInRecord(d, currentUsername)) return false;
            if (scopeFilter === 'created_by_me' && !didUserCreateRecord(d, currentUsername)) return false;
            if (scopeFilter === 'edited_by_me' && !didUserEditRecord(d, currentUsername)) return false;

            if (userFilter !== 'all' && !isUserInvolvedInRecord(d, userFilter)) return false;
            if (statusFilter !== 'all' && d.status !== statusFilter) return false;

            if (!q) return true;
            const creator = getCreatorLabel(d).toLowerCase();
            const editor = getEditorLabel(d).toLowerCase();
            return (
                String(d.customerName || '').toLowerCase().includes(q) ||
                String(d.customerNationalCode || '').includes(q) ||
                String(d.dossierNumber || '').toLowerCase().includes(q) ||
                String(d.carModel || '').toLowerCase().includes(q) ||
                String(d.chassisNumber || '').toLowerCase().includes(q) ||
                creator.includes(q) ||
                editor.includes(q) ||
                normalizeAuditUsername(d.created_by).includes(q) ||
                normalizeAuditUsername(d.updated_by).includes(q)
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
                case 'customer_asc':
                    return String(a.customerName || '').localeCompare(String(b.customerName || ''), 'fa');
                case 'amount_desc':
                    return Number(b.totalAmountRials || 0) - Number(a.totalAmountRials || 0);
                case 'updated_desc':
                default:
                    return getUpdatedTimestamp(b) - getUpdatedTimestamp(a);
            }
        });
    }, [savedDossiers, archiveSearch, scopeFilter, userFilter, statusFilter, sortKey, currentUsername]);

    return (
        <div className="p-3 sm:p-6 max-w-7xl mx-auto space-y-4 font-vazir pb-24" dir="rtl">
            {/* Top Header */}
            <div className="no-print bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-600 via-orange-600 to-blue-700 text-white flex items-center justify-center shadow-md shrink-0">
                        <FileSignature className="w-6 h-6" />
                    </div>
                    <div>
                        <h1 className="text-base sm:text-xl font-black text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                            <span>اسناد و قراردادها</span>
                            <span className="px-2.5 py-0.5 text-[10.5px] rounded-lg bg-amber-50 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                ۵ سند یکپارچه — ورود یک‌باره بدون تکرار
                            </span>
                        </h1>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            قرارداد صلح، نامه بانک، پیش‌قرارداد، تایید حواله و قولنامه آزاد — ثبت خودکار کاربر ایجادکننده و ویرایش‌کننده همراه با بایگانی مرتب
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
                            تدوین و صدور اسناد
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
                            <span>بایگانی ({toPersianDigits(savedDossiers.length)})</span>
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={() => setIsAccountsModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-xs font-bold cursor-pointer"
                    >
                        <Building2 className="w-4 h-4" />
                        <span>حساب‌های شرکتی ({toPersianDigits(savedAccounts.length)})</span>
                    </button>

                    {viewMode === 'workspace' && (
                        <>
                            <select
                                value={dossier.status}
                                onChange={(e) =>
                                    setDossier((prev) => ({
                                        ...prev,
                                        status: e.target.value as DocumentDossier['status']
                                    }))
                                }
                                className="px-2.5 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                                title="وضعیت پرونده"
                            >
                                <option value="COMPLETED">وضعیت: تکمیل‌شده</option>
                                <option value="DRAFT">وضعیت: پیش‌نویس</option>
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
                            <div className="text-[11px] font-bold text-slate-500">پرونده‌های تکمیل‌شده</div>
                            <div className="text-xl font-black text-slate-900 dark:text-white mt-1">
                                {toPersianDigits(archiveStats.completedCount)} پرونده
                            </div>
                        </div>
                    </div>

                    {/* Organized Archive Panel */}
                    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <h2 className="text-sm font-black text-slate-800 dark:text-white">
                                    بایگانی مرتب پرونده‌های اسناد و قراردادها ({toPersianDigits(filteredDossiers.length)} از {toPersianDigits(savedDossiers.length)})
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
                                        placeholder="جستجو مشتری، کد ملی، خودرو، کاربر..."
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
                                    onChange={(e) => setStatusFilter(e.target.value as DossierStatusFilter)}
                                    className="px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                                >
                                    <option value="all">همه وضعیت‌ها</option>
                                    <option value="COMPLETED">تکمیل‌شده</option>
                                    <option value="DRAFT">پیش‌نویس</option>
                                </select>

                                <div className="relative flex items-center">
                                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute right-3 pointer-events-none" />
                                    <select
                                        value={sortKey}
                                        onChange={(e) => setSortKey(e.target.value as DossierSortKey)}
                                        className="w-full pr-9 pl-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                                    >
                                        <option value="updated_desc">مرتب‌سازی: جدیدترین ویرایش</option>
                                        <option value="updated_asc">مرتب‌سازی: قدیمی‌ترین ویرایش</option>
                                        <option value="created_desc">مرتب‌سازی: جدیدترین ثبت</option>
                                        <option value="created_asc">مرتب‌سازی: قدیمی‌ترین ثبت</option>
                                        <option value="customer_asc">مرتب‌سازی: نام مشتری</option>
                                        <option value="amount_desc">مرتب‌سازی: بیشترین مبلغ</option>
                                    </select>
                                </div>
                            </div>
                        </div>

                        {filteredDossiers.length === 0 ? (
                            <div className="text-center py-12 text-slate-400 text-xs bg-slate-50/70 dark:bg-slate-800/30 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700">
                                پرونده‌ای مطابق فیلتر انتخابی یافت نشد.
                            </div>
                        ) : archiveLayout === 'table' ? (
                            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                                <table className="w-full text-xs text-right">
                                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-black">
                                        <tr>
                                            <th className="py-3 px-3 whitespace-nowrap">پرونده / تاریخ</th>
                                            <th className="py-3 px-3 whitespace-nowrap">مشتری و کد ملی</th>
                                            <th className="py-3 px-3 whitespace-nowrap">خودرو</th>
                                            <th className="py-3 px-3 whitespace-nowrap">ثمن معامله</th>
                                            <th className="py-3 px-3 whitespace-nowrap">وضعیت</th>
                                            <th className="py-3 px-3 whitespace-nowrap">ایجادکننده</th>
                                            <th className="py-3 px-3 whitespace-nowrap">آخرین ویرایش</th>
                                            <th className="py-3 px-3 whitespace-nowrap text-center">عملیات</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {filteredDossiers.map((item) => {
                                            const st = DOSSIER_STATUS_META[item.status || 'COMPLETED'];
                                            const canDelete = canUserDeleteRecord(item, currentUsername, isAdmin);
                                            return (
                                                <tr
                                                    key={item.id}
                                                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                                                >
                                                    <td className="py-3 px-3 whitespace-nowrap">
                                                        <div className="font-mono font-bold text-slate-900 dark:text-white">
                                                            {item.dossierNumber || '—'}
                                                        </div>
                                                        <div className="text-[11px] text-slate-400">
                                                            {toPersianDigits(item.dossierDate || '—')}
                                                        </div>
                                                    </td>
                                                    <td className="py-3 px-3 whitespace-nowrap">
                                                        <div className="font-black text-slate-900 dark:text-white">
                                                            {item.customerTitle} {item.customerName || 'بدون نام'}
                                                        </div>
                                                        <div className="text-[11px] text-slate-500 font-mono">
                                                            {toPersianDigits(item.customerNationalCode || '—')}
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
                                                        {item.totalAmountRials > 0
                                                            ? `${toPersianDigits(formatCurrencyWithCommas(item.totalAmountRials))} ریال`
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
                                                                onClick={() => handleLoadArchiveDossier(item)}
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
                                {filteredDossiers.map((item) => {
                                    const st = DOSSIER_STATUS_META[item.status || 'COMPLETED'];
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
                                                            {item.customerTitle} {item.customerName || 'بدون نام'}
                                                        </div>
                                                        <div className="text-[11px] text-slate-500 font-mono">
                                                            کد ملی: {toPersianDigits(item.customerNationalCode || '—')}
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
                                                    <span className="font-mono">پرونده: {item.dossierNumber}</span>
                                                </div>

                                                {item.totalAmountRials > 0 && (
                                                    <div className="text-xs text-emerald-700 dark:text-emerald-400 font-bold">
                                                        ثمن معامله: {toPersianDigits(formatCurrencyWithCommas(item.totalAmountRials))} ریال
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
                                                        onClick={() => handleLoadArchiveDossier(item)}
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

                    {/* Legacy Individual Archives Import Drawer */}
                    {totalLegacyCount > 0 && (
                        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2 text-xs font-black text-slate-700 dark:text-slate-200">
                                    <History className="w-4 h-4 text-amber-600" />
                                    <span>سوابق قبلی اسناد تکی ({toPersianDigits(totalLegacyCount)} سند قابل انتقال به پرونده یکپارچه)</span>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setShowLegacySection((v) => !v)}
                                    className="px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                                >
                                    {showLegacySection ? 'بستن لیست' : 'مشاهده و انتقال به پرونده یکپارچه'}
                                </button>
                            </div>

                            {showLegacySection && (
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                                    {legacyContracts.map((c: any) => (
                                        <div key={c.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="font-black text-amber-700 truncate">قرارداد صلح: {c.releaseeName || 'بدون نام'}</div>
                                                <div className="text-[11px] text-slate-500">{c.contractNumber} | {c.carModel}</div>
                                                {(c.created_by_name || c.created_by) && (
                                                    <div className="text-[10.5px] text-slate-400">ثبت: {c.created_by_name || c.created_by}</div>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setDossier(importLegacyPeaceContractToDossier(c, defaultAccount));
                                                        setActiveForm('PEACE_CONTRACT');
                                                        setViewMode('workspace');
                                                        setToast({ message: 'به پرونده یکپارچه منتقل شد.', type: 'success' });
                                                    }}
                                                    className="px-2.5 py-1 rounded-lg bg-sky-600 text-white text-[11px] font-bold cursor-pointer"
                                                >
                                                    انتقال
                                                </button>
                                                {canUserDeleteRecord(c, currentUsername, isAdmin) && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setLegacyContracts(deletePeaceContract(c.id))}
                                                        className="p-1 text-rose-500 cursor-pointer"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                    {legacyLetters.map((l: any) => (
                                        <div key={l.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="font-black text-blue-700 truncate">نامه بانک: {l.customerName || 'بدون نام'}</div>
                                                <div className="text-[11px] text-slate-500">{l.letterNumber} | {l.carModel}</div>
                                                {(l.created_by_name || l.created_by) && (
                                                    <div className="text-[10.5px] text-slate-400">ثبت: {l.created_by_name || l.created_by}</div>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setDossier(importLegacyBankLetterToDossier(l, defaultAccount));
                                                        setActiveForm('BANK_LETTER');
                                                        setViewMode('workspace');
                                                        setToast({ message: 'به پرونده یکپارچه منتقل شد.', type: 'success' });
                                                    }}
                                                    className="px-2.5 py-1 rounded-lg bg-sky-600 text-white text-[11px] font-bold cursor-pointer"
                                                >
                                                    انتقال
                                                </button>
                                                {canUserDeleteRecord(l, currentUsername, isAdmin) && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setLegacyLetters(deleteBankLetter(l.id))}
                                                        className="p-1 text-rose-500 cursor-pointer"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                    {legacyPreContracts.map((p: any) => (
                                        <div key={p.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="font-black text-violet-700 truncate">پیش قرارداد: {p.buyerName || 'بدون نام'}</div>
                                                <div className="text-[11px] text-slate-500">{p.contractNumber} | {p.carModel}</div>
                                                {(p.created_by_name || p.created_by) && (
                                                    <div className="text-[10.5px] text-slate-400">ثبت: {p.created_by_name || p.created_by}</div>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setDossier(importLegacyPreContractToDossier(p, defaultAccount));
                                                        setActiveForm('PRE_CONTRACT');
                                                        setViewMode('workspace');
                                                        setToast({ message: 'به پرونده یکپارچه منتقل شد.', type: 'success' });
                                                    }}
                                                    className="px-2.5 py-1 rounded-lg bg-sky-600 text-white text-[11px] font-bold cursor-pointer"
                                                >
                                                    انتقال
                                                </button>
                                                {canUserDeleteRecord(p, currentUsername, isAdmin) && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setLegacyPreContracts(deletePreContract(p.id))}
                                                        className="p-1 text-rose-500 cursor-pointer"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                    {legacyRemittances.map((r: any) => (
                                        <div key={r.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="font-black text-emerald-700 truncate">تایید حواله: {r.customerName || 'بدون نام'}</div>
                                                <div className="text-[11px] text-slate-500">{r.formNumber} | {r.carModel}</div>
                                                {(r.created_by_name || r.created_by) && (
                                                    <div className="text-[10.5px] text-slate-400">ثبت: {r.created_by_name || r.created_by}</div>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setDossier(importLegacyRemittanceToDossier(r, defaultAccount));
                                                        setActiveForm('REMITTANCE_APPROVAL');
                                                        setViewMode('workspace');
                                                        setToast({ message: 'به پرونده یکپارچه منتقل شد.', type: 'success' });
                                                    }}
                                                    className="px-2.5 py-1 rounded-lg bg-sky-600 text-white text-[11px] font-bold cursor-pointer"
                                                >
                                                    انتقال
                                                </button>
                                                {canUserDeleteRecord(r, currentUsername, isAdmin) && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setLegacyRemittances(deleteRemittanceApproval(r.id))}
                                                        className="p-1 text-rose-500 cursor-pointer"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                    {legacyFreeBills.map((f: any) => (
                                        <div key={f.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="font-black text-teal-700 truncate">قولنامه آزاد: {f.buyerName || f.sellerName || 'بدون نام'}</div>
                                                <div className="text-[11px] text-slate-500">{f.contractNumber} | {f.carModel}</div>
                                                {(f.created_by_name || f.created_by) && (
                                                    <div className="text-[10.5px] text-slate-400">ثبت: {f.created_by_name || f.created_by}</div>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setDossier(importLegacyFreeBillToDossier(f, defaultAccount));
                                                        setActiveForm('FREE_BILL_OF_SALE');
                                                        setViewMode('workspace');
                                                        setToast({ message: 'به پرونده یکپارچه منتقل شد.', type: 'success' });
                                                    }}
                                                    className="px-2.5 py-1 rounded-lg bg-sky-600 text-white text-[11px] font-bold cursor-pointer"
                                                >
                                                    انتقال
                                                </button>
                                                {canUserDeleteRecord(f, currentUsername, isAdmin) && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setLegacyFreeBills(deleteFreeBill(f.id))}
                                                        className="p-1 text-rose-500 cursor-pointer"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            ) : (
                <>
                    {/* Active Record Audit Strip */}
                    <AuditWorkspaceStrip
                        record={dossier}
                        onOpenHistory={() => setHistoryTarget(dossier)}
                        statusBadge={
                            <span
                                className={`px-2 py-0.5 rounded-lg text-[10.5px] font-bold border ${DOSSIER_STATUS_META[dossier.status || 'DRAFT'].className}`}
                            >
                                {DOSSIER_STATUS_META[dossier.status || 'DRAFT'].label}
                            </span>
                        }
                    />

                    {/* 5-Document Quick Switcher Bar */}
                    <div className="no-print bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-3 shadow-xs">
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                            {DOCUMENT_FORMS_LIST.map((f) => {
                                const active = activeForm === f.id;
                                return (
                                    <button
                                        key={f.id}
                                        type="button"
                                        onClick={() => setActiveForm(f.id)}
                                        className={`p-3 rounded-2xl border text-right transition-all cursor-pointer flex flex-col justify-between gap-1 ${
                                            active
                                                ? `bg-gradient-to-br ${f.accentClass} text-white border-transparent shadow-md`
                                                : 'bg-slate-50 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-sky-400'
                                        }`}
                                    >
                                        <div className="text-xs font-black leading-snug">{f.shortTitle}</div>
                                        <div
                                            className={`text-[10px] font-bold ${
                                                active ? 'text-white/85' : 'text-slate-400'
                                            }`}
                                        >
                                            {f.badge}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Unified Single-Entry Editor */}
                    <DocumentDossierEditor
                        dossier={dossier}
                        onChange={setDossier}
                        activeForm={activeForm}
                        savedAccounts={savedAccounts}
                        onOpenAccountsModal={() => setIsAccountsModalOpen(true)}
                    />

                    {/* Live RTL HTML + CSS WYSIWYG Preview Box */}
                    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                        <div className="bg-slate-900 text-white px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <div className="text-xs sm:text-sm font-black flex flex-wrap items-center gap-2">
                                    <span>پیش‌نمایش زنده سند: {activeFormMeta.title}</span>
                                    {dossier.customerName && (
                                        <span className="px-2 py-0.5 rounded-lg bg-sky-500/20 text-sky-300 text-[11px]">
                                            {dossier.customerTitle} {dossier.customerName}
                                        </span>
                                    )}
                                </div>
                                <div className="text-[11px] text-slate-400 mt-0.5">
                                    {activeFormMeta.description} • تکرار خودکار سربرگ و پاورقی در تمام صفحات هنگام چاپ
                                </div>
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
                                    onClick={handleExportWord}
                                    disabled={isExportingWord}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-900/60 hover:bg-indigo-800 text-indigo-200 border border-indigo-700 text-xs font-bold cursor-pointer disabled:opacity-60"
                                >
                                    {isExportingWord ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />}
                                    <span>Word ({paperSize})</span>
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
                                variant="official"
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

            {/* Modals */}
            <DocumentsBatchPreviewModal
                isOpen={isPreviewOpen}
                onClose={() => setIsPreviewOpen(false)}
                dossier={dossier}
                initialForms={previewInitialForms}
                paperSize={paperSize}
                onPaperSizeChange={setPaperSize}
                design={printDesign}
                onDesignChange={handlePrintDesignChange}
            />

            <SavedAccountsModal
                isOpen={isAccountsModalOpen}
                onClose={() => setIsAccountsModalOpen(false)}
                accounts={savedAccounts}
                onSaveAccount={handleSaveAccount}
                onDeleteAccount={handleDeleteAccount}
            />

            <AuditHistoryModal
                isOpen={Boolean(historyTarget)}
                onClose={() => setHistoryTarget(null)}
                title="تاریخچه ثبت و ویرایش پرونده اسناد و قراردادها"
                subtitle={
                    historyTarget
                        ? `${historyTarget.customerTitle} ${historyTarget.customerName || 'بدون نام'} — پرونده ${historyTarget.dossierNumber || '—'}`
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
                        <h3 className="text-sm font-black text-slate-900 dark:text-white">حذف پرونده اسناد و قراردادها</h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            آیا از حذف پرونده «{pendingDeleteItem.customerName || 'بدون نام'}» (شماره{' '}
                            {pendingDeleteItem.dossierNumber || '—'}) اطمینان دارید؟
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
                                onClick={() => void confirmDeleteArchiveDossier()}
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

export default BankLetterPage;
